// macKali Dynamic Island: a black pill in the centre of the menu bar that morphs to show
// what is happening (media, recording, VPN, volume...). Click to expand into a card.
//
// Activities register with the island and say when they are active. The island shows the
// highest-priority active one in the pill ("compact" view); clicking opens its "expanded"
// view in a card below the pill. Short-lived events (volume, VPN change) use flash().
import Cairo from 'gi://cairo';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

const MORPH_MS = 240;
const IDLE_WIDTH = 104;
const COMPACT_MIN_WIDTH = 72;
const PILL_HEIGHT = 20;
const EAR_SIZE = 16;
const HOVER_OPEN_MS = 140;
const HOVER_POLL_MS = 120;
const LEAVE_CLOSE_MS = 350;

// Module-level session guard: shows startup "Hello" once per login/boot, never on unlock or settings rebuild
let greetedThisSession = false;

// Crisp macOS Tahoe icon emphasis (stays upright, no tilt/shake) when the glass pill lands on it
function pulseActiveIcon(glyph) {
    if (!glyph?.get_stage())
        return;
    glyph.remove_all_transitions();
    glyph.ease({
        scale_x: 1.07,
        scale_y: 1.07,
        duration: 80,
        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        onComplete: () => {
            if (!glyph.get_stage())
                return;
            glyph.ease({
                scale_x: 1.0,
                scale_y: 1.0,
                duration: 180,
                mode: Clutter.AnimationMode.EASE_OUT_BACK,
            });
        },
    });
}

// Concave MacBook-notch corner fillet joining the expanded island smoothly to the screen top edge
function makeNotchEar(side) {
    const ear = new St.DrawingArea({
        width: EAR_SIZE,
        height: EAR_SIZE,
        y_align: Clutter.ActorAlign.START,
    });
    ear.connect('repaint', area => {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        cr.setOperator(Cairo.Operator.CLEAR);
        cr.paint();
        cr.setOperator(Cairo.Operator.OVER);
        cr.setSourceRGB(0, 0, 0);
        if (side === 'left') {
            cr.moveTo(w, 0);
            cr.lineTo(w, h);
            cr.arcNegative(0, h, w, 0, -Math.PI / 2);
            cr.closePath();
        } else {
            cr.moveTo(0, 0);
            cr.lineTo(w, 0);
            cr.arcNegative(w, h, w, -Math.PI / 2, -Math.PI);
            cr.lineTo(0, h);
            cr.closePath();
        }
        cr.fill();
        cr.$dispose();
    });
    return ear;
}

export class Island {
    constructor(settings) {
        this._settings = settings;
        this._activities = [];
        this._current = null;
        this._flash = null;
        this._flashTimer = 0;

        this.pill = new St.Button({
            style_class: 'mackali-island',
            reactive: true,
            can_focus: true,
            track_hover: true,
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: 'Dynamic Island',
        });
        this._slot = new St.Bin({
            style_class: 'mackali-island-content',
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.pill.set_child(this._slot);
        this.pill.set_height(PILL_HEIGHT);
        this.pill.connect('clicked', () => {
            this._cancelHoverOpen();
            if (this._card) {
                this._suppressHoverUntilLeave = true;
                this.closeCard();
            } else if (this._current?.onClick) {
                this._current.onClick();
            } else {
                this._openCard(null);
            }
        });
        this.pill.connect('enter-event', () => {
            if (!this._card && !this._suppressHoverUntilLeave && this.pill.reactive)
                this._scheduleHoverOpen();
            return Clutter.EVENT_PROPAGATE;
        });
        this.pill.connect('leave-event', () => {
            this._cancelHoverOpen();
            this._suppressHoverUntilLeave = false;
            return Clutter.EVENT_PROPAGATE;
        });

        this._destroyed = false;
        this._card = null;
        this._cardWrap = null;
        this._closingWraps = new Set();
        this._grab = null;
        this._openScaleX = 0.35;
        this._openScaleY = 0.15;
        this._hoverOpenId = 0;
        this._suppressHoverUntilLeave = false;
        this._hoverWatchId = 0;
        this._leftAt = 0;
        this._pointerEnteredCard = false;
        this._idleId = settings.connect('changed::island-idle-pill', () => this.sync());

        // Second activity at once: a small bubble beside the pill, as on iPhone
        this.bubble = new St.Button({
            style_class: 'mackali-island mackali-island-bubble',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this.bubble.set_height(PILL_HEIGHT);
        this.bubble.connect('clicked', () => {
            // Swap: the bubble's activity takes the pill until the next change
            if (this._secondary) {
                this._preferred = this._secondary;
                this.sync();
            }
        });

        Main.panel._centerBox.insert_child_at_index(this.pill, 0);
        Main.panel._centerBox.insert_child_at_index(this.bubble, 1);
        this._targetWidth = IDLE_WIDTH;
        this.pill.set_width(IDLE_WIDTH);
        this.sync();

        this._greetTimer = 0;
        this._startupId = 0;
        if (!greetedThisSession) {
            greetedThisSession = true;
            const scheduleGreet = delayMs => {
                if (this._destroyed || this._greetTimer)
                    return;
                this._greetTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delayMs, () => {
                    this._greetTimer = 0;
                    if (this._destroyed || this._cardWrap)
                        return GLib.SOURCE_REMOVE;
                    this.flash({
                        compact: () => new St.Label({
                            text: _('Hello'),
                            style_class: 'mackali-island-text',
                            y_align: Clutter.ActorAlign.CENTER,
                        }),
                    }, 2800);
                    return GLib.SOURCE_REMOVE;
                });
            };
            if (Main.layoutManager?._startingUp) {
                this._startupId = Main.layoutManager.connect('startup-complete', () => {
                    if (this._startupId) {
                        Main.layoutManager.disconnect(this._startupId);
                        this._startupId = 0;
                    }
                    scheduleGreet(800);
                });
            } else {
                scheduleGreet(1200);
            }
        }
    }

    add(activity) {
        this._activities.push(activity);
        activity.attach(this);
        this.sync();
    }

    // Briefly show an activity's compact view regardless of priority (volume, VPN change...)
    flash(activity, ms = 1800) {
        const alreadyCurrent = this._current === activity;
        this._flash = activity;
        if (this._flashTimer)
            GLib.source_remove(this._flashTimer);
        this._flashTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._flashTimer = 0;
            this._flash = null;
            this.sync();
            return GLib.SOURCE_REMOVE;
        });
        this.sync();
        if (alreadyCurrent)
            this.refresh(activity);
    }

    // Redraw an activity's compact view if it is the one in the pill
    refresh(activity) {
        if (this._current !== activity)
            return;
        this._slot.set_child(activity.compact());
        this._morph();
    }

    // Sections shown when the idle pill is clicked (tunnels, timer quick starts...)
    _homeSections() {
        return this._activities.filter(a => a.enabled && a.homeSection);
    }

    _homeCard() {
        const built = this._homeSections()
            .map(a => a.homeSection())
            .filter(Boolean);
        if (built.length === 0)
            return null;
        const col = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'mackali-island-home'});
        built.forEach((section, i) => {
            if (i > 0)
                col.add_child(new St.Widget({style_class: 'mackali-island-separator'}));
            col.add_child(section);
        });
        return col;
    }

    _active() {
        const active = this._activities.filter(a => a.enabled && a.isActive());
        active.sort((a, b) => b.priority - a.priority);
        if (this._preferred && active.includes(this._preferred)) {
            active.splice(active.indexOf(this._preferred), 1);
            active.unshift(this._preferred);
        } else {
            this._preferred = null;
        }
        return active;
    }

    _pick() {
        const active = this._active();
        const main = this._flash ?? active[0] ?? null;
        this._secondary = active.find(a => a !== main && a.bubbleIcon) ?? null;
        return main;
    }

    sync() {
        const next = this._pick();
        if (next !== this._current) {
            this._current?.onHide?.();
            this._current = next;
            this._slot.set_child(next ? next.compact() : null);
            next?.onShow?.();
            // The Now tab shows the pill's activity, so it follows it; other tabs stay put
            if (this._card && this._activeTab?.id === 'now') {
                if (this._nowBuilder())
                    this._showTab('now');
                else
                    this.closeCard();
            }
        }
        const idleVisible = this._settings.get_boolean('island-idle-pill');
        const hasContent = Boolean(next?.expanded || this._homeSections().length ||
            this._activities.some(a => a.enabled && a.tab));
        const showPill = Boolean(next) || idleVisible;
        // When "Show when idle" is off and nothing is active, keep an invisible hover hot-zone
        // in the centre of the menu bar so moving the pointer there still opens the notch down.
        this.pill.visible = showPill || hasContent;
        if (showPill)
            this.pill.remove_style_class_name('mackali-island-ghost');
        else
            this.pill.add_style_class_name('mackali-island-ghost');
        if (!this._cardWrap)
            this.pill.opacity = 255;
        this.pill.reactive = hasContent;

        const second = this._secondary;
        if (second) {
            const glyph = second.bubbleIcon();
            glyph.add_style_class_name('mackali-island-icon');
            this.bubble.set_child(glyph);
        }
        if (Boolean(second) !== this.bubble.visible) {
            if (second) {
                this.bubble.opacity = 0;
                this.bubble.scale_x = 0.4;
                this.bubble.set_pivot_point(0, 0.5);
            }
            this.bubble.visible = true;
            this.bubble.remove_all_transitions();
            this.bubble.ease({
                opacity: second ? (this._cardWrap ? 0 : 255) : 0,
                scale_x: second ? 1 : 0.4,
                duration: MORPH_MS,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
                onStopped: () => {
                    if (!this._destroyed && this.bubble)
                        this.bubble.visible = Boolean(this._secondary);
                },
            });
        }
        this._morph();
    }

    // Animate the pill smoothly to the natural width of what it now shows (compact activities stay sleek)
    _morph() {
        const child = this._slot.get_child();
        let target = IDLE_WIDTH;
        if (child) {
            const [, natural] = child.get_preferred_width(-1);
            const themeNode = this.pill.get_theme_node();
            target = Math.max(COMPACT_MIN_WIDTH, Math.ceil(natural + themeNode.get_horizontal_padding() + 4));
        }
        if (target === this._targetWidth)
            return;
        this._targetWidth = target;
        this.pill.remove_transition('width');
        this.pill.ease({
            width: target,
            duration: 220,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        });
    }

    _scheduleHoverOpen() {
        if (this._hoverOpenId || this._card)
            return;
        this._hoverOpenId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOVER_OPEN_MS, () => {
            this._hoverOpenId = 0;
            if (!this._card && !this._suppressHoverUntilLeave && this.pill.hover && this.pill.reactive)
                this._openCard(null);
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelHoverOpen() {
        if (this._hoverOpenId) {
            GLib.source_remove(this._hoverOpenId);
            this._hoverOpenId = 0;
        }
    }

    toggleExpanded() {
        this._cancelHoverOpen();
        if (this._card) {
            this.closeCard();
            return;
        }
        this._openCard(null);
    }

    // Open the card on a given tab (the clipboard shortcut), toggle closed if already showing it
    openTab(id) {
        if (this._card) {
            if (this._activeTab?.id === id)
                this.closeCard();
            else
                this._showTab(id);
        } else {
            this._openCard(id);
        }
    }

    // The Now tab: active activity (with Home controls below a compact banner like Recording),
    // or the home sections when nothing is happening.
    _nowBuilder() {
        const current = this._current;
        const hasHome = this._homeSections().length > 0;
        if (current?.expanded) {
            if (current.showHomeBelow && hasHome) {
                return () => {
                    const col = new St.BoxLayout({
                        orientation: Clutter.Orientation.VERTICAL,
                        style_class: 'mackali-island-home',
                    });
                    col.add_child(current.expanded());
                    col.add_child(new St.Widget({style_class: 'mackali-island-separator'}));
                    col.add_child(this._homeCard());
                    return col;
                };
            }
            return () => current.expanded();
        }
        if (hasHome)
            return () => this._homeCard();
        return null;
    }

    _tabs() {
        const tabs = [];
        const now = this._nowBuilder();
        if (now)
            tabs.push({id: 'now', icon: 'go-home-symbolic', title: 'Now', build: now, close: () => {}});
        for (const a of this._activities) {
            if (a.enabled && a.tab)
                tabs.push(a.tab);
        }
        return tabs;
    }

    acquireKeyboard(widget) {
        if (!this._cardWrap)
            return;
        if (!this._grab) {
            try {
                this._grab = Main.pushModal(this._cardWrap, {actionMode: Shell.ActionMode.POPUP});
            } catch {
                this._grab = null;
            }
        }
        widget?.grab_key_focus?.();
    }

    releaseKeyboard() {
        if (this._grab) {
            try {
                Main.popModal(this._grab);
            } catch {}
            this._grab = null;
        }
    }

    _positionTabThumb(tabId, animate = true) {
        const thumb = this._tabThumb;
        const btn = this._tabButtons?.get(tabId);
        if (!thumb || !btn || !btn.get_stage())
            return;
        const alloc = btn.get_allocation_box();
        const targetW = Math.round(alloc.x2 - alloc.x1);
        const targetH = Math.round(alloc.y2 - alloc.y1);
        const targetX = Math.round(alloc.x1);
        const targetY = Math.round(alloc.y1);
        if (targetW <= 4 || targetH <= 4)
            return;

        if (!animate || !this._thumbPlaced) {
            thumb.remove_all_transitions();
            thumb.set_position(0, targetY);
            thumb.set_size(targetW, targetH);
            thumb.translation_x = targetX;
            thumb.scale_x = 1.0;
            thumb.scale_y = 1.0;
            thumb.opacity = 255;
            this._thumbPlaced = true;
            return;
        }

        const dist = Math.abs(targetX - thumb.translation_x);
        thumb.remove_all_transitions();
        thumb.set_position(0, targetY);
        thumb.set_size(targetW, targetH);
        if (dist <= 1) {
            // Re-clicking the active tab: subtle Liquid Glass press rebound, no horizontal shake
            thumb.translation_x = targetX;
            thumb.ease({
                scale_x: 1.05,
                scale_y: 0.94,
                duration: 75,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (!thumb.get_stage())
                        return;
                    thumb.ease({
                        scale_x: 1.0,
                        scale_y: 1.0,
                        duration: 210,
                        mode: Clutter.AnimationMode.EASE_OUT_BACK,
                    });
                },
            });
            return;
        }

        // Authentic macOS Tahoe sliding Liquid Glass pill: glides with damped spring + subtle liquid stretch
        const stretchX = Math.min(1.15, 1.05 + dist / 950);
        const squashY = Math.max(0.90, 1.0 - (stretchX - 1.0) * 0.65);
        thumb.ease({
            translation_x: targetX,
            duration: 270,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });
        thumb.ease({
            scale_x: stretchX,
            scale_y: squashY,
            duration: 90,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                if (!thumb.get_stage())
                    return;
                thumb.ease({
                    scale_x: 1.0,
                    scale_y: 1.0,
                    duration: 220,
                    mode: Clutter.AnimationMode.EASE_OUT_BACK,
                });
            },
        });
    }

    _scheduleThumbPlace() {
        if (this._thumbPlaced || this._thumbSyncId)
            return;
        this._thumbSyncId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._thumbSyncId = 0;
            if (!this._thumbPlaced && this._activeTab)
                this._positionTabThumb(this._activeTab.id, false);
            return GLib.SOURCE_REMOVE;
        });
    }

    _showTab(id, animateThumb = false) {
        this.releaseKeyboard();
        const tab = this._tabList.find(t => t.id === id) ?? this._tabList[0];
        if (tab.id === 'now')
            tab.build = this._nowBuilder() ?? tab.build;
        this._activeTab?.close();
        this._activeTab = tab;
        const view = tab.build();
        if (!view) {
            this.closeCard();
            return;
        }
        // Tabs fill the card's width (the card has a fixed width so it does not jump between tabs)
        view.x_expand = true;
        view.x_align = Clutter.ActorAlign.FILL;
        this._tabBody.set_child(view);
        if (animateThumb) {
            view.opacity = 0;
            view.translation_y = -3;
            view.ease({
                opacity: 255,
                translation_y: 0,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
        for (const [tid, b] of this._tabButtons)
            b.checked = tid === tab.id;
        this._positionTabThumb(tab.id, animateThumb);
        if (animateThumb)
            pulseActiveIcon(this._tabGlyphs?.get(tab.id));
        if (tab.id !== 'now')
            this._lastTab = tab.id;
    }

    _targetMonitor() {
        const mode = this._settings.get_string('island-monitor') || 'primary';
        if (mode === 'active')
            return Main.layoutManager.currentMonitor ?? Main.layoutManager.primaryMonitor;
        return Main.layoutManager.primaryMonitor;
    }

    _openCard(id) {
        const monitor = this._targetMonitor();
        if (!monitor)
            return;
        this._tabList = this._tabs();
        if (this._tabList.length === 0)
            return;

        const panelHeight = Math.round(Main.panel.height || 24);
        this._card = new St.BoxLayout({
            style_class: 'mackali-island-card',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
        });
        // Reserve clean headroom matching the top menu bar so tabs sit neatly below the bar line
        this._card.set_style(`padding-top: ${Math.max(10, panelHeight + 4)}px;`);

        this._tabButtons = new Map();
        this._tabGlyphs = new Map();
        this._tabThumb = null;
        this._thumbPlaced = false;
        this._thumbSyncId = 0;
        if (this._tabList.length > 1) {
            this._card.add_style_class_name('mackali-island-card-wide');
            const trackWrap = new St.Widget({
                style_class: 'mackali-island-tabs',
                layout_manager: new Clutter.BinLayout(),
                x_expand: true,
                x_align: Clutter.ActorAlign.FILL,
            });
            // FixedLayout overlay shares the exact content box as `bar` so (0, 0) matches button coordinates
            const thumbLayer = new St.Widget({
                layout_manager: new Clutter.FixedLayout(),
                reactive: false,
                x_expand: true,
                y_expand: true,
                x_align: Clutter.ActorAlign.FILL,
                y_align: Clutter.ActorAlign.FILL,
            });
            this._tabThumb = new St.Widget({
                style_class: 'mackali-island-tab-thumb',
                reactive: false,
                opacity: 0,
                pivot_point: new Graphene.Point({x: 0.5, y: 0.5}),
            });
            thumbLayer.add_child(this._tabThumb);
            const bar = new St.BoxLayout({
                style_class: 'mackali-island-tabs-row',
                x_expand: true,
                y_expand: true,
                x_align: Clutter.ActorAlign.FILL,
                y_align: Clutter.ActorAlign.FILL,
            });
            const setThumbPressed = pressed => {
                const thumb = this._tabThumb;
                if (!thumb?.get_stage() || !this._thumbPlaced)
                    return;
                if (pressed) {
                    thumb.add_style_class_name('mackali-island-tab-thumb-pressed');
                    thumb.ease({
                        scale_x: 1.04,
                        scale_y: 0.93,
                        duration: 70,
                        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                    });
                } else {
                    thumb.remove_style_class_name('mackali-island-tab-thumb-pressed');
                    thumb.ease({
                        scale_x: 1.0,
                        scale_y: 1.0,
                        duration: 180,
                        mode: Clutter.AnimationMode.EASE_OUT_BACK,
                    });
                }
            };
            for (const t of this._tabList) {
                const glyph = new St.Icon({
                    icon_name: t.icon,
                    icon_size: 16,
                    x_align: Clutter.ActorAlign.CENTER,
                    pivot_point: new Graphene.Point({x: 0.5, y: 0.5}),
                });
                const b = new St.Button({
                    style_class: 'mackali-island-tab',
                    child: glyph,
                    accessible_name: t.title,
                    x_expand: true,
                    can_focus: true,
                });
                b.connect('notify::allocation', () => this._scheduleThumbPlace());
                b.connect('button-press-event', () => {
                    setThumbPressed(true);
                    return Clutter.EVENT_PROPAGATE;
                });
                b.connect('button-release-event', () => {
                    setThumbPressed(false);
                    return Clutter.EVENT_PROPAGATE;
                });
                b.connect('leave-event', () => {
                    this._tabThumb?.remove_style_class_name('mackali-island-tab-thumb-pressed');
                    return Clutter.EVENT_PROPAGATE;
                });
                b.connect('clicked', () => {
                    this._tabThumb?.remove_style_class_name('mackali-island-tab-thumb-pressed');
                    this._showTab(t.id, true);
                });
                this._tabButtons.set(t.id, b);
                this._tabGlyphs.set(t.id, glyph);
                bar.add_child(b);
            }
            trackWrap.add_child(thumbLayer);
            trackWrap.add_child(bar);
            this._card.add_child(trackWrap);
        }
        this._tabBody = new St.Bin({x_expand: true, x_align: Clutter.ActorAlign.FILL});
        this._card.add_child(this._tabBody);
        const fallback = this._tabList.some(t => t.id === 'now') ? 'now' : this._lastTab;
        this._showTab(id ?? fallback);
        if (!this._card)
            return;

        // Wrap with concave top-left & top-right MacBook notch fillets flush against y = monitor.y
        this._cardWrap = new St.BoxLayout({
            style_class: 'mackali-island-notch-wrap',
            reactive: false,
            opacity: 0,
        });
        this._cardWrap.add_child(makeNotchEar('left'));
        this._cardWrap.add_child(this._card);
        this._cardWrap.add_child(makeNotchEar('right'));
        Main.layoutManager.addTopChrome(this._cardWrap);

        const [, natW] = this._cardWrap.get_preferred_width(-1);
        const [, natH] = this._cardWrap.get_preferred_height(natW);
        const x = Math.round(monitor.x + (monitor.width - natW) / 2);
        const y = monitor.y;

        const pillW = (this.pill.visible && this.pill.width > 0) ? this.pill.width : IDLE_WIDTH;
        this._openScaleX = Math.max(0.22, Math.min(1, pillW / Math.max(natW, 1)));
        this._openScaleY = Math.max(0.12, Math.min(0.5, panelHeight / Math.max(natH, 80)));

        // Hide the compact pill seamlessly while the notch stretches down from the top edge
        this.pill.remove_transition('opacity');
        this.pill.opacity = 0;
        if (this.bubble.visible)
            this.bubble.opacity = 0;

        this._cardWrap.set_position(x, y);
        this._cardWrap.set_pivot_point(0.5, 0);
        this._cardWrap.scale_x = this._openScaleX;
        this._cardWrap.scale_y = this._openScaleY;
        this._cardWrap.ease({
            opacity: 255,
            scale_x: 1,
            scale_y: 1,
            duration: MORPH_MS,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        });

        // Close on a click elsewhere or Escape
        this._stageId = global.stage.connect('captured-event', (_stage, event) => {
            const type = event.type();
            if (type === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
                this.closeCard();
                return Clutter.EVENT_STOP;
            }
            if (type === Clutter.EventType.BUTTON_PRESS || type === Clutter.EventType.TOUCH_BEGIN) {
                const source = global.stage.get_event_actor(event);
                if (!source || (!this._card?.contains(source) && !this.pill.contains(source)))
                    this.closeCard();
            }
            return Clutter.EVENT_PROPAGATE;
        });

        // Close once the pointer leaves the notch (paused while typing inside an entry like Calendar reminders)
        this._leftAt = 0;
        this._pointerEnteredCard = this._pointerInZone();
        this._hoverWatchId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOVER_POLL_MS, () => {
            if (!this._cardWrap) {
                this._hoverWatchId = 0;
                return GLib.SOURCE_REMOVE;
            }
            const focus = global.stage.get_key_focus();
            const typingInside = Boolean(this._grab) || (focus && this._card?.contains(focus) &&
                (focus instanceof St.Entry || focus instanceof Clutter.Text));
            if (typingInside || this._pointerInZone()) {
                this._pointerEnteredCard = true;
                this._leftAt = 0;
                return GLib.SOURCE_CONTINUE;
            }
            if (!this._pointerEnteredCard)
                return GLib.SOURCE_CONTINUE;
            const now = GLib.get_monotonic_time() / 1000;
            if (!this._leftAt) {
                this._leftAt = now;
                return GLib.SOURCE_CONTINUE;
            }
            if (now - this._leftAt >= LEAVE_CLOSE_MS) {
                this._hoverWatchId = 0;
                this.closeCard();
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _pointerInZone() {
        const [px, py] = global.get_pointer();
        const inActor = (actor, pad = 12) => {
            if (!actor || !actor.visible)
                return false;
            const [ax, ay] = actor.get_transformed_position();
            const [aw, ah] = actor.get_transformed_size();
            return px >= ax - pad && px <= ax + aw + pad && py >= ay - pad && py <= ay + ah + pad;
        };
        return inActor(this._card, 14) || inActor(this.pill, 8) || inActor(this.bubble, 8);
    }

    closeCard(immediate = false) {
        this._cancelHoverOpen();
        if (!immediate && this.pill?.hover)
            this._suppressHoverUntilLeave = true;
        this.releaseKeyboard();
        this._activeTab?.close();
        this._activeTab = null;
        if (this._hoverWatchId) {
            GLib.source_remove(this._hoverWatchId);
            this._hoverWatchId = 0;
        }
        this._leftAt = 0;
        this._pointerEnteredCard = false;
        if (this._stageId) {
            global.stage.disconnect(this._stageId);
            this._stageId = 0;
        }
        if (this._thumbSyncId) {
            GLib.source_remove(this._thumbSyncId);
            this._thumbSyncId = 0;
        }
        const wrap = this._cardWrap;
        const card = this._card;
        this._cardWrap = null;
        this._card = null;
        this._tabThumb = null;
        this._tabButtons = null;
        this._tabGlyphs = null;
        this._thumbPlaced = false;
        if (immediate && this._closingWraps?.size) {
            for (const oldWrap of this._closingWraps) {
                try {
                    oldWrap.remove_all_transitions();
                    oldWrap.destroy();
                } catch {}
            }
            this._closingWraps.clear();
        }
        if (!wrap) {
            if (card)
                card.destroy();
            if (!this._destroyed) {
                this.pill.opacity = 255;
                if (this.bubble.visible)
                    this.bubble.opacity = 255;
            }
            return;
        }
        if (immediate) {
            wrap.remove_all_transitions();
            wrap.destroy();
            if (!this._destroyed) {
                this.pill.opacity = 255;
                if (this.bubble.visible)
                    this.bubble.opacity = 255;
            }
            return;
        }
        this._closingWraps.add(wrap);
        wrap.ease({
            opacity: 0,
            scale_x: this._openScaleX,
            scale_y: this._openScaleY,
            duration: 170,
            mode: Clutter.AnimationMode.EASE_IN_CUBIC,
            onStopped: () => {
                this._closingWraps?.delete(wrap);
                wrap.destroy();
                if (!this._destroyed && !this._cardWrap) {
                    this.pill.opacity = 255;
                    if (this.bubble.visible)
                        this.bubble.opacity = 255;
                }
            },
        });
    }

    destroy() {
        this._destroyed = true;
        this.closeCard(true);
        if (this._startupId) {
            Main.layoutManager?.disconnect(this._startupId);
            this._startupId = 0;
        }
        if (this._greetTimer)
            GLib.source_remove(this._greetTimer);
        this._greetTimer = 0;
        if (this._flashTimer)
            GLib.source_remove(this._flashTimer);
        this._settings.disconnect(this._idleId);
        // One failing activity must not leave the others (e.g. the OSD hook) behind
        for (const a of this._activities) {
            try {
                a.detach();
            } catch (e) {
                console.error(`macKali island: could not stop ${a.settingsKey}: ${e}`);
            }
        }
        this._activities = [];
        this.pill.destroy();
        this.bubble.destroy();
    }
}

// Base class for island activities
export class Activity {
    constructor(settingsKey, priority) {
        this.settingsKey = settingsKey;
        this.priority = priority;
        this.island = null;
    }

    attach(island) {
        this.island = island;
        const s = island._settings;
        this.enabled = s.get_boolean(this.settingsKey);
        this._enabledId = s.connect(`changed::${this.settingsKey}`, () => {
            this.enabled = s.get_boolean(this.settingsKey);
            this.enabled ? this.start() : this.stop();
            island.sync();
        });
        if (this.enabled)
            this.start();
    }

    detach() {
        this.island?._settings.disconnect(this._enabledId);
        this.stop();
        this.island = null;
    }

    changed() {
        this.island?.sync();
    }

    start() {}
    stop() {}
    isActive() {
        return false;
    }

    compact() {
        return null;
    }
}
