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
        this._idleId = settings.connect('changed::island-idle-pill', () => this.sync());

        Main.panel._centerBox.insert_child_at_index(this.pill, 0);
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

    _idleCardActivity() {
        return this._activities.find(a => a.enabled && a.idleExpanded) ?? null;
    }

    _pick() {
        if (this._flash)
            return this._flash;
        const active = this._activities.filter(a => a.enabled && a.isActive());
        active.sort((a, b) => b.priority - a.priority);
        return active[0] ?? null;
    }

    sync() {
        const next = this._pick();
        if (next !== this._current) {
            this._current?.onHide?.();
            this._current = next;
            this._slot.set_child(next ? next.compact() : null);
            next?.onShow?.();
            if (this._card && !next?.expanded)
                this.closeCard();
        }
        const idleVisible = this._settings.get_boolean('island-idle-pill');
        this.pill.visible = Boolean(next) || idleVisible;
        this.pill.reactive = Boolean(next ? next.expanded : this._idleCardActivity());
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
        const view = (this._current ?? this._idleCardActivity())?.expanded?.();
        if (!view)
            return;
        this._card = new St.BoxLayout({
            style_class: 'mackali-island-card',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            opacity: 0,
        });
        this._card.add_child(view);
        Main.layoutManager.addTopChrome(this._card);

        // Grow out of the pill: start at the pill's size and position, then open
        const [, py] = this.pill.get_transformed_position();
        const [, natW] = this._card.get_preferred_width(-1);
        const monitor = Main.layoutManager.primaryMonitor;
        const x = Math.round(monitor.x + (monitor.width - natW) / 2);
        const y = Math.round(py + this.pill.height + 6);
        this._card.set_position(x, y);
        this._card.set_pivot_point(0.5, 0);
        this._card.scale_x = Math.min(1, this.pill.width / Math.max(natW, 1));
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
                if (!this._card?.contains(source) && !this.pill.contains(source))
                    this.closeCard();
            }
            return Clutter.EVENT_PROPAGATE;
        });
    }

    closeCard() {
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
