// macKali Dynamic Island: a black pill in the centre of the menu bar that morphs to show
// what is happening (media, recording, VPN, volume...). Click to expand into a card.
//
// Activities register with the island and say when they are active. The island shows the
// highest-priority active one in the pill ("compact" view); clicking opens its "expanded"
// view in a card below the pill. Short-lived events (volume, VPN change) use flash().
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MORPH_MS = 280;
const IDLE_WIDTH = 120;
const PILL_HEIGHT = 20;
const HOVER_POLL_MS = 120;
const LEAVE_CLOSE_MS = 350;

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
        this.pill.connect('clicked', () => this.toggleExpanded());

        this._card = null;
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
        this.pill.set_width(IDLE_WIDTH);
        this.sync();
    }

    add(activity) {
        this._activities.push(activity);
        activity.attach(this);
        this.sync();
    }

    // Briefly show an activity's compact view regardless of priority (volume, VPN change...)
    flash(activity, ms = 1800) {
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
        const sections = this._homeSections();
        if (sections.length === 0)
            return null;
        const col = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'mackali-island-home'});
        sections.forEach((a, i) => {
            if (i > 0)
                col.add_child(new St.Widget({style_class: 'mackali-island-separator'}));
            col.add_child(a.homeSection());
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
        this.pill.visible = Boolean(next) || idleVisible;
        this.pill.reactive = Boolean(next?.expanded || this._homeSections().length ||
            this._activities.some(a => a.enabled && a.tab));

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
                opacity: second ? 255 : 0,
                scale_x: second ? 1 : 0.4,
                duration: MORPH_MS,
                mode: Clutter.AnimationMode.EASE_OUT_BACK,
                onStopped: () => (this.bubble.visible = Boolean(this._secondary)),
            });
        }
        this._morph();
    }

    // Animate the pill to the natural width of what it now shows
    _morph() {
        const child = this._slot.get_child();
        let target = IDLE_WIDTH;
        if (child) {
            const [, natural] = child.get_preferred_width(-1);
            const themeNode = this.pill.get_theme_node();
            target = Math.max(IDLE_WIDTH, Math.ceil(natural + themeNode.get_horizontal_padding() + 4));
        }
        this.pill.remove_transition('width');
        this.pill.ease({
            width: target,
            duration: MORPH_MS,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });
    }

    toggleExpanded() {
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

    // The Now tab: the pill's activity, or the home sections when nothing is happening
    _nowBuilder() {
        const current = this._current;
        if (current?.expanded)
            return () => current.expanded();
        if (this._homeSections().length)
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

    _showTab(id) {
        const tab = this._tabList.find(t => t.id === id) ?? this._tabList[0];
        if (tab.id === 'now')
            tab.build = this._nowBuilder() ?? tab.build;
        this._activeTab?.close();
        this._activeTab = tab;
        const view = tab.build();
        // Tabs fill the card's width (the card has a fixed width so it does not jump between tabs)
        view.x_expand = true;
        view.x_align = Clutter.ActorAlign.FILL;
        this._tabBody.set_child(view);
        for (const [tid, b] of this._tabButtons)
            b.checked = tid === tab.id;
        if (tab.id !== 'now')
            this._lastTab = tab.id;
    }

    _openCard(id) {
        this._tabList = this._tabs();
        if (this._tabList.length === 0)
            return;
        this._card = new St.BoxLayout({
            style_class: 'mackali-island-card',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            opacity: 0,
        });
        this._tabButtons = new Map();
        if (this._tabList.length > 1) {
            this._card.add_style_class_name('mackali-island-card-wide');
            const bar = new St.BoxLayout({style_class: 'mackali-island-tabs', x_align: Clutter.ActorAlign.CENTER});
            for (const t of this._tabList) {
                const b = new St.Button({
                    style_class: 'mackali-island-tab',
                    child: new St.Icon({icon_name: t.icon, icon_size: 16}),
                    accessible_name: t.title,
                    can_focus: true,
                });
                b.connect('clicked', () => this._showTab(t.id));
                this._tabButtons.set(t.id, b);
                bar.add_child(b);
            }
            this._card.add_child(bar);
        }
        this._tabBody = new St.Bin({x_expand: true, x_align: Clutter.ActorAlign.FILL});
        this._card.add_child(this._tabBody);
        const fallback = this._tabList.some(t => t.id === 'now') ? 'now' : this._lastTab;
        this._showTab(id ?? fallback);
        Main.layoutManager.addTopChrome(this._card);

        // Grow out of the pill (or cleanly below the top panel when island-idle-pill is off)
        const [, natW] = this._card.get_preferred_width(-1);
        const monitor = Main.layoutManager.primaryMonitor;
        const x = Math.round(monitor.x + (monitor.width - natW) / 2);
        let y;
        let startScaleX;
        if (this.pill.visible && this.pill.height > 0 && this.pill.width > 0) {
            const [, py] = this.pill.get_transformed_position();
            y = Math.round(py + this.pill.height + 6);
            startScaleX = Math.min(1, this.pill.width / Math.max(natW, 1));
        } else {
            const panelHeight = Main.panel.height || 24;
            y = Math.round(monitor.y + panelHeight + 6);
            startScaleX = 0.45;
        }
        this._card.set_position(x, y);
        this._card.set_pivot_point(0.5, 0);
        this._card.scale_x = startScaleX;
        this._card.scale_y = 0.3;
        this._card.ease({
            opacity: 255,
            scale_x: 1,
            scale_y: 1,
            duration: MORPH_MS,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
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
                const isClipBtn = source?.has_style_class_name?.('mackali-clipboard-button') ||
                    source?.get_parent?.()?.has_style_class_name?.('mackali-clipboard-button');
                if (!this._card?.contains(source) && !this.pill.contains(source) && !isClipBtn)
                    this.closeCard();
            }
            return Clutter.EVENT_PROPAGATE;
        });

        // Also close once the pointer leaves the pill and card (with a short grace period so
        // crossing the gap from the pill into the card never dismisses it).
        this._leftAt = 0;
        this._pointerEnteredCard = this._pointerInZone();
        this._hoverWatchId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOVER_POLL_MS, () => {
            if (!this._card) {
                this._hoverWatchId = 0;
                return GLib.SOURCE_REMOVE;
            }
            if (this._pointerInZone()) {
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
        const inActor = (actor, pad = 10) => {
            if (!actor || !actor.visible)
                return false;
            const [ax, ay] = actor.get_transformed_position();
            const [aw, ah] = actor.get_transformed_size();
            return px >= ax - pad && px <= ax + aw + pad && py >= ay - pad && py <= ay + ah + pad;
        };
        if (inActor(this.pill, 8) || inActor(this.bubble, 8) || inActor(this._card, 12))
            return true;
        // Vertical bridge between the pill and the card below it
        if (this._card) {
            const [cx, cy] = this._card.get_transformed_position();
            const [cw] = this._card.get_transformed_size();
            const [, py0] = this.pill.get_transformed_position();
            if (px >= cx - 12 && px <= cx + cw + 12 && py >= py0 && py <= cy + 12)
                return true;
        }
        return false;
    }

    closeCard() {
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
        const card = this._card;
        this._card = null;
        if (!card)
            return;
        card.ease({
            opacity: 0,
            scale_y: 0.3,
            duration: 160,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: () => card.destroy(),
        });
    }

    destroy() {
        this.closeCard();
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
