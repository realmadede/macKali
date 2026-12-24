// macKali top bar behaviour: where the Control Center icon sits, and hiding the menu bar.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const CC_ROLE = 'macos-control-center@keyunge.dev';
const SLIDE_MS = 180;
const CHECK_MS = 300;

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
            const [, y] = global.get_pointer();
            const bottom = this._panelBox.y + this._panelBox.height;
            const needed = Main.overview.visible || Main.panel.menuManager.activeMenu ||
                this._isBusy() || y <= bottom + 2;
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
