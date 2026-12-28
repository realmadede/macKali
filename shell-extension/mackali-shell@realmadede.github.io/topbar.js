// macKali top bar behaviour: where the Control Center icon sits, hiding the menu bar,
// and refreshing Blur My Shell's cached overview/panel backgrounds on Light/Dark switch.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const CC_ROLE = 'macos-control-center@keyunge.dev';
const SLIDE_MS = 180;
const CHECK_MS = 300;

// Standalone clock placement: when Dynamic Island is enabled and macOS Control Center
// is NOT active, move GNOME's clock from _centerBox to _rightBox so the island has the
// center of the top bar to itself. Yields immediately if Control Center activates, and
// restores the clock to _centerBox on destroy().
export class StandaloneClockRight {
    constructor() {
        this._moved = false;
        this._idle = 0;
        this._rightBox = Main.panel._rightBox;
        this._centerBox = Main.panel._centerBox;
        this._boxIds = [
            this._rightBox.connect('child-added', () => this._schedule()),
            this._rightBox.connect('child-removed', () => this._schedule()),
            this._centerBox.connect('child-added', () => this._schedule()),
        ];
        this._modeId = Main.sessionMode.connect('updated', () => this._schedule());
        this._schedule();
    }

    _schedule() {
        if (this._idle)
            return;
        this._idle = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._idle = 0;
            this._sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    _sync() {
        if (Main.sessionMode.isLocked)
            return;
        // Yield whenever macOS Control Center is present (it owns top-right clock placement)
        if (Main.panel.statusArea[CC_ROLE]) {
            this._moved = false;
            return;
        }
        const clock = Main.panel.statusArea.dateMenu?.container;
        if (!clock)
            return;
        if (clock.get_parent() === this._centerBox) {
            this._centerBox.remove_child(clock);
            this._rightBox.insert_child_at_index(clock, 0);
            this._moved = true;
        }
    }

    destroy() {
        if (this._idle)
            GLib.source_remove(this._idle);
        this._idle = 0;
        for (const id of this._boxIds) {
            try {
                this._rightBox.disconnect(id);
            } catch {}
            try {
                this._centerBox.disconnect(id);
            } catch {}
        }
        this._boxIds = [];
        if (this._modeId)
            Main.sessionMode.disconnect(this._modeId);
        this._modeId = 0;
        if (this._moved && !Main.panel.statusArea[CC_ROLE]) {
            const clock = Main.panel.statusArea.dateMenu?.container;
            if (clock?.get_parent() === this._rightBox) {
                this._rightBox.remove_child(clock);
                this._centerBox.insert_child_at_index(clock, 0);
            }
        }
        this._moved = false;
    }
}

// Control Center puts its icon just left of the clock and re-applies that order (at idle priority)
// when an icon is added, removed, hovered, or the session changes. Because set_child_above_sibling
// reorders in place without firing child-added, we also watch child-removed, allocations and hover
// on the status box and actors, moving Control Center back to the far right on idle whenever it is
// no longer the last visible child.
export class ControlCenterLast {
    constructor() {
        this._box = Main.panel._rightBox;
        this._moving = false;
        this._timer = 0;
        this._idle = 0;
        this._watchedActors = new Map();
        this._boxIds = [
            this._box.connect('child-added', () => this._schedule()),
            this._box.connect('child-removed', () => this._schedule()),
            this._box.connect('notify::allocation', () => this._checkOrder()),
        ];
        this._modeId = Main.sessionMode.connect('updated', () => this._schedule());
        this._schedule();
    }

    _ccActor() {
        const cc = Main.panel.statusArea[CC_ROLE]?.container;
        return cc && cc.get_parent() === this._box ? cc : null;
    }

    _watchActor(actor) {
        if (!actor || this._watchedActors.has(actor))
            return;
        const ids = [
            actor.connect('notify::allocation', () => this._checkOrder()),
            actor.connect('enter-event', () => {
                this._checkOrder();
                return Clutter.EVENT_PROPAGATE;
            }),
            actor.connect('leave-event', () => {
                this._checkOrder();
                return Clutter.EVENT_PROPAGATE;
            }),
            actor.connect('destroy', () => this._watchedActors.delete(actor)),
        ];
        this._watchedActors.set(actor, ids);
    }

    _isLast(cc) {
        const children = this._box.get_children();
        return children.length > 0 && children[children.length - 1] === cc;
    }

    _checkOrder() {
        if (this._moving || Main.sessionMode.isLocked)
            return;
        const cc = this._ccActor();
        if (!cc)
            return;
        this._watchActor(cc);
        const clock = Main.panel.statusArea.dateMenu?.container;
        if (clock && clock.get_parent() === this._box)
            this._watchActor(clock);
        if (!this._isLast(cc))
            this._scheduleImmediate();
    }

    _scheduleImmediate() {
        if (this._idle)
            return;
        // PRIORITY_LOW runs right after Control Center's PRIORITY_DEFAULT_IDLE arrangement
        this._idle = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._idle = 0;
            this._apply();
            return GLib.SOURCE_REMOVE;
        });
    }

    _schedule() {
        this._scheduleImmediate();
        if (this._timer)
            return;
        this._timer = GLib.timeout_add(GLib.PRIORITY_LOW, 250, () => {
            this._timer = 0;
            this._apply();
            return GLib.SOURCE_REMOVE;
        });
    }

    _apply() {
        if (this._moving || Main.sessionMode.isLocked)
            return;
        const cc = this._ccActor();
        if (!cc)
            return;
        this._watchActor(cc);
        const clock = Main.panel.statusArea.dateMenu?.container;
        if (clock && clock.get_parent() === this._box)
            this._watchActor(clock);
        if (!this._isLast(cc)) {
            this._moving = true;
            try {
                this._box.set_child_above_sibling(cc, null);
            } finally {
                this._moving = false;
            }
        }
    }

    destroy() {
        if (this._timer)
            GLib.source_remove(this._timer);
        if (this._idle)
            GLib.source_remove(this._idle);
        this._timer = 0;
        this._idle = 0;
        for (const id of this._boxIds)
            this._box.disconnect(id);
        this._boxIds = [];
        for (const [actor, ids] of this._watchedActors) {
            for (const id of ids) {
                try {
                    actor.disconnect(id);
                } catch {}
            }
        }
        this._watchedActors.clear();
        Main.sessionMode.disconnect(this._modeId);
        // Give Control Center its own order back: the clock last
        const clock = Main.panel.statusArea.dateMenu?.container;
        if (clock?.get_parent() === this._box)
            this._box.set_child_above_sibling(clock, null);
    }
}

// "Automatically hide and show the menu bar", as on macOS: the bar slides up and stops reserving
// space; touching the top edge of the screen brings it back, and it stays while the pointer is on
// it, a menu is open or the overview is showing.
export class MenuBarAutohide {
    constructor(isBusy = () => false) {
        this._isBusy = isBusy;
        const lm = Main.layoutManager;
        this._panelBox = lm.panelBox;
        lm.untrackChrome(this._panelBox);
        // GNOME 50 knows only trackFullscreen and affectsStruts (input regions are always tracked)
        lm.trackChrome(this._panelBox, {affectsStruts: false, trackFullscreen: true});

        this._edge = new St.Widget({name: 'mackaliMenuBarEdge', reactive: true, height: 1});
        lm.addTopChrome(this._edge, {});
        this._placeEdge();
        this._edge.connect('enter-event', () => {
            this._show();
            return Clutter.EVENT_PROPAGATE;
        });
        this._monitorsId = lm.connect('monitors-changed', () => this._placeEdge());
        this._overviewIds = [
            Main.overview.connect('showing', () => this._show()),
            Main.overview.connect('hidden', () => this._watch()),
        ];
        this._hide();
    }

    _placeEdge() {
        const m = Main.layoutManager.primaryMonitor;
        if (!m)
            return;
        this._edge.set_position(m.x, m.y);
        this._edge.set_size(m.width, 1);
    }

    _show() {
        this._panelBox.remove_transition('translation-y');
        this._panelBox.ease({translation_y: 0, duration: SLIDE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        this._edge.hide();
        this._watch();
    }

    _hide() {
        if (this._panelBox.height <= 0) {
            this._watch();
            return;
        }
        this._panelBox.remove_transition('translation-y');
        this._panelBox.ease({
            translation_y: -this._panelBox.height,
            duration: SLIDE_MS,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
        });
        this._edge.show();
    }

    // While shown, check now and then whether the bar is still needed
    _watch() {
        if (this._watchId)
            return;
        this._watchId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, CHECK_MS, () => {
            const [x, y] = global.get_pointer();
            const m = Main.layoutManager.primaryMonitor;
            const onPrimaryBar = m
                ? (x >= m.x && x <= m.x + m.width && y >= m.y && y <= this._panelBox.y + this._panelBox.height + 2)
                : (y <= this._panelBox.y + this._panelBox.height + 2);
            const needed = Main.overview.visible || Main.panel.menuManager.activeMenu ||
                this._isBusy() || onPrimaryBar;
            if (needed)
                return GLib.SOURCE_CONTINUE;
            this._watchId = 0;
            this._hide();
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        if (this._watchId)
            GLib.source_remove(this._watchId);
        this._watchId = 0;
        this._overviewIds.forEach(id => Main.overview.disconnect(id));
        Main.layoutManager.disconnect(this._monitorsId);
        this._edge.destroy();
        MenuBarAutohide.restorePanel();
    }

    // The menu bar as GNOME sets it up: shown, and reserving its space at the top
    static restorePanel() {
        const lm = Main.layoutManager;
        lm.panelBox.remove_transition('translation-y');
        lm.panelBox.translation_y = 0;
        lm.untrackChrome(lm.panelBox);
        lm.trackChrome(lm.panelBox, {affectsStruts: true, trackFullscreen: true});
    }
}

// Blur My Shell caches blurred overview/panel wallpaper actors and does not always rebuild them
// when GNOME switches between picture-uri (Light) and picture-uri-dark (Dark) via color-scheme.
// Watching color-scheme and briefly nudging overview/panel blur forces Blur My Shell to redraw
// with the new wallpaper cleanly, without patching its internals.
export class BlurThemeSync {
    constructor() {
        this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._timer = 0;
        this._reEnableTimer = 0;
        this._pendingTargets = [];
        this._id = this._iface.connect('changed::color-scheme', () => this._schedule());
    }

    _blurSettings(sub) {
        const schemaId = `org.gnome.shell.extensions.blur-my-shell.${sub}`;
        const ext = Main.extensionManager?.lookup('blur-my-shell@aunetx');
        if (!ext?.dir)
            return null;
        const schemasDir = ext.dir.get_child('schemas');
        if (!schemasDir.query_exists(null))
            return null;
        try {
            const src = Gio.SettingsSchemaSource.new_from_directory(
                schemasDir.get_path(),
                Gio.SettingsSchemaSource.get_default(),
                false,
            );
            const schema = src.lookup(schemaId, false);
            return schema ? new Gio.Settings({settings_schema: schema}) : null;
        } catch {
            return null;
        }
    }

    _schedule() {
        if (this._timer)
            GLib.source_remove(this._timer);
        // Wait briefly for GNOME / Control Center to finish switching the wallpaper
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 350, () => {
            this._timer = 0;
            this._refreshBlur();
            return GLib.SOURCE_REMOVE;
        });
    }

    _refreshBlur() {
        const targets = [];
        for (const sub of ['overview', 'panel']) {
            const s = this._blurSettings(sub);
            if (!s || !s.get_boolean('blur'))
                continue;
            // Panel dynamic blur updates live; only static-blur panels need a refresh nudge
            if (sub === 'panel' && !s.get_boolean('static-blur'))
                continue;
            s.set_boolean('blur', false);
            targets.push(s);
        }
        if (targets.length === 0)
            return;
        if (this._reEnableTimer)
            GLib.source_remove(this._reEnableTimer);
        this._pendingTargets = targets;
        this._reEnableTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
            this._reEnableTimer = 0;
            for (const s of this._pendingTargets)
                s.set_boolean('blur', true);
            this._pendingTargets = [];
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        if (this._timer)
            GLib.source_remove(this._timer);
        if (this._reEnableTimer) {
            GLib.source_remove(this._reEnableTimer);
            // Restore any targets that were mid-toggle so Blur My Shell is never left off
            for (const s of this._pendingTargets) {
                try {
                    s.set_boolean('blur', true);
                } catch {}
            }
            this._pendingTargets = [];
        }
        this._timer = 0;
        this._reEnableTimer = 0;
        if (this._id)
            this._iface.disconnect(this._id);
        this._id = 0;
        this._iface = null;
    }
}

// Control Center's compact 24px bar inflates the Wi-Fi glyph to 105% (22x15) with
// clip_to_allocation=true, slicing the top pixel of the outer Wi-Fi arc, and stretches
// the battery capsule to 31x12 (2.55x). Re-tuning both glyphs at PRIORITY_LOW after
// Control Center's adaptive sizing pass keeps Wi-Fi unclipped and proportional to
// Spotlight/Control Center, and trims the battery capsule to a sleek macOS ratio.
const CC_WIFI_ROLE = `${CC_ROLE}-wifi`;
const CC_BATTERY_ROLE = `${CC_ROLE}-battery`;

const WIFI_BOX_W = 18;
const WIFI_BOX_H = 13;
const WIFI_ICON_SIZE = 21;

const BATTERY_BOX_W = 24;
const BATTERY_BOX_H = 10;
const BATTERY_ICON_SIZE = 28;

export class PanelGlyphTuner {
    constructor() {
        this._box = Main.panel._rightBox;
        this._tuning = false;
        this._idle = 0;
        this._timer = 0;
        this._watchedGlyphs = new Map();
        this._boxIds = [
            this._box.connect('child-added', () => this._schedule()),
            this._box.connect('child-removed', () => this._schedule()),
        ];
        this._panelIds = [
            Main.panel.connect('notify::height', () => this._schedule()),
            Main.panel.connect('style-changed', () => this._schedule()),
        ];
        this._modeId = Main.sessionMode.connect('updated', () => this._schedule());
        this._schedule();
    }

    _isCompact() {
        return Main.panel.has_style_class_name('macos-cc-panel') ||
            (Main.panel.height > 0 && Main.panel.height <= 28);
    }

    _watchGlyph(glyph) {
        if (!glyph || this._watchedGlyphs.has(glyph))
            return;
        const ids = [
            glyph.connect('notify::allocation', () => {
                if (!this._tuning)
                    this._scheduleImmediate();
            }),
            glyph.connect('destroy', () => this._watchedGlyphs.delete(glyph)),
        ];
        this._watchedGlyphs.set(glyph, ids);
    }

    _scheduleImmediate() {
        if (this._idle)
            return;
        this._idle = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._idle = 0;
            this._apply();
            return GLib.SOURCE_REMOVE;
        });
    }

    _schedule() {
        this._scheduleImmediate();
        if (this._timer)
            return;
        this._timer = GLib.timeout_add(GLib.PRIORITY_LOW, 300, () => {
            this._timer = 0;
            this._apply();
            return GLib.SOURCE_REMOVE;
        });
    }

    _apply() {
        if (this._tuning || Main.sessionMode.isLocked || !this._isCompact())
            return;
        this._tuning = true;
        try {
            const wifi = Main.panel.statusArea[CC_WIFI_ROLE];
            if (wifi && typeof wifi.setGlyphSize === 'function') {
                const glyph = wifi._glyph;
                if (glyph) {
                    this._watchGlyph(glyph);
                    if (glyph.clip_to_allocation)
                        glyph.clip_to_allocation = false;
                    if (glyph._boxWidth !== WIFI_BOX_W || glyph._boxHeight !== WIFI_BOX_H ||
                        glyph._iconSize !== WIFI_ICON_SIZE) {
                        wifi.setGlyphSize(WIFI_BOX_W, WIFI_BOX_H, WIFI_ICON_SIZE);
                    }
                }
            }

            const battery = Main.panel.statusArea[CC_BATTERY_ROLE];
            if (battery && typeof battery.setGlyphSize === 'function') {
                const glyph = battery._glyph;
                // Only trim legacy stretched battery glyphs (v6.x, where percentage sits
                // in a separate label outside the icon). Newer Control Center releases
                // (v14+, _stretch === false) draw the percentage inside the capsule SVG;
                // shrinking those to 24x10 makes the embedded digits unreadable.
                if (glyph && glyph._stretch === true) {
                    this._watchGlyph(glyph);
                    if (glyph._boxWidth !== BATTERY_BOX_W || glyph._boxHeight !== BATTERY_BOX_H ||
                        glyph._iconSize !== BATTERY_ICON_SIZE) {
                        battery.setGlyphSize(BATTERY_BOX_W, BATTERY_BOX_H, BATTERY_ICON_SIZE);
                    }
                }
            }
        } finally {
            this._tuning = false;
        }
    }

    destroy() {
        if (this._idle)
            GLib.source_remove(this._idle);
        if (this._timer)
            GLib.source_remove(this._timer);
        this._idle = 0;
        this._timer = 0;
        for (const id of this._boxIds)
            this._box.disconnect(id);
        this._boxIds = [];
        for (const id of this._panelIds)
            Main.panel.disconnect(id);
        this._panelIds = [];
        for (const [glyph, ids] of this._watchedGlyphs) {
            for (const id of ids) {
                try {
                    glyph.disconnect(id);
                } catch {}
            }
        }
        this._watchedGlyphs.clear();
        Main.sessionMode.disconnect(this._modeId);
        // Restore Wi-Fi glyph clipping default
        const wifi = Main.panel.statusArea[CC_WIFI_ROLE];
        if (wifi?._glyph) {
            try {
                wifi._glyph.clip_to_allocation = true;
            } catch {}
        }
    }
}
