// Native macOS Tahoe Liquid Glass right-click context menu for Desktop Widgets
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {LiquidGlassEffect, SHADOW_PAD, stageScaleFactor, systemFontFamily} from './glass.js';

const WIDGET_SETTING_KEY = {
    'world-clocks': 'widget-world-clocks',
    'weather': 'widget-weather',
    'sun': 'widget-sun',
    'clock': 'widget-clock',
    'calendar': 'widget-calendar',
    'notes': 'widget-notes',
};

const MENU_RADIUS = 20;
const MENU_BLUR_RADIUS = 16;
const MENU_SATURATION = 1.5;
const MENU_GLASS_TINT = [1.0, 1.0, 1.0, 0.04];

export class WidgetContextMenu {
    constructor(settings, openPrefs = null) {
        this._settings = settings;
        this._openPrefs = openPrefs;
        this._backdrop = null;
        this._actor = null;
        this._grab = null;
        this._grabIdleId = 0;
        this._stageId = 0;
        this._bounds = null;
    }

    isOpen() {
        return this._backdrop !== null;
    }

    open(card, x, y) {
        this.close();
        if (!card || !this._settings)
            return;

        const fontFam = systemFontFamily();
        const box = new St.BoxLayout({
            style_class: 'mackali-widget-menu',
            style: `font-family: "${fontFam}", "SF Pro Text", sans-serif;`,
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
        });

        const header = new St.Label({
            text: card.title || _('Widget'),
            style_class: 'mackali-widget-menu-header',
        });
        box.add_child(header);

        const addSep = () => {
            box.add_child(new St.Widget({style_class: 'mackali-widget-menu-sep', x_expand: true}));
        };

        const addItem = (labelText, onClick, {checked = false, destructive = false} = {}) => {
            const row = new St.BoxLayout({
                style_class: 'mackali-widget-menu-row',
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            const check = new St.Label({
                text: checked ? '✓' : '',
                style_class: 'mackali-widget-menu-check',
                y_align: Clutter.ActorAlign.CENTER,
            });
            const lbl = new St.Label({
                text: labelText,
                style_class: destructive
                    ? 'mackali-widget-menu-label mackali-widget-menu-destructive'
                    : 'mackali-widget-menu-label',
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            row.add_child(check);
            row.add_child(lbl);
            const btn = new St.Button({
                style_class: 'mackali-widget-menu-item',
                child: row,
                x_expand: true,
                can_focus: true,
            });
            btn.connect('clicked', () => {
                this.close();
                onClick();
            });
            box.add_child(btn);
        };

        // Notes widget specific size & view mode options
        if ((card._baseId ?? card.id) === 'notes') {
            const hasSize = this._settings.settings_schema?.has_key('widgets-notes-size');
            const hasMode = this._settings.settings_schema?.has_key('widgets-notes-mode');
            if (hasSize || hasMode)
                addSep();
            if (hasMode) {
                const mode = this._settings.get_string('widgets-notes-mode') || 'list';
                addItem(_('Recent Notes List'), () => this._settings.set_string('widgets-notes-mode', 'list'), {checked: mode === 'list'});
                addItem(_('Pinned Note / Checklist'), () => this._settings.set_string('widgets-notes-mode', 'pinned'), {checked: mode === 'pinned'});
            }
            if (hasSize) {
                const sz = this._settings.get_string('widgets-notes-size') || 'small';
                addItem(_('Small (1×1)'), () => this._settings.set_string('widgets-notes-size', 'small'), {checked: sz === 'small'});
                addItem(_('Medium (2×1)'), () => this._settings.set_string('widgets-notes-size', 'medium'), {checked: sz === 'medium'});
            }
        }

        // Appearance style toggle
        const hasStyle = this._settings.settings_schema?.has_key('widgets-style');
        if (hasStyle) {
            const style = this._settings.get_string('widgets-style') || 'auto';
            addSep();
            addItem(_('Automatic Style'), () => this._settings.set_string('widgets-style', 'auto'), {checked: style === 'auto'});
            addItem(_('Always Full Color'), () => this._settings.set_string('widgets-style', 'color'), {checked: style === 'color'});
            addItem(_('Always Monochrome'), () => this._settings.set_string('widgets-style', 'monochrome'), {checked: style === 'monochrome'});
        }

        // Alignment quick switch
        const align = this._settings.get_string('widgets-alignment') || 'right';
        addSep();
        addItem(_('Align Left'), () => this._settings.set_string('widgets-alignment', 'left'), {checked: align === 'left'});
        addItem(_('Align Center'), () => this._settings.set_string('widgets-alignment', 'center'), {checked: align === 'center'});
        addItem(_('Align Right'), () => this._settings.set_string('widgets-alignment', 'right'), {checked: align === 'right'});

        // Position & settings actions
        addSep();
        const locked = this._settings.get_boolean('widgets-locked');
        addItem(_('Lock Positions'), () => this._settings.set_boolean('widgets-locked', !locked), {checked: locked});
        addItem(_('Reset Layout'), () => {
            this._settings.set_string('widgets-positions', '{}');
            this._settings.set_int('widgets-reset-seq', this._settings.get_int('widgets-reset-seq') + 1);
        });
        addItem(_('Widget Settings…'), () => this._launchWidgetSettings());

        const toggleKey = WIDGET_SETTING_KEY[card._baseId ?? card.id];
        if (toggleKey) {
            addSep();
            addItem(_('Hide Widget'), () => this._settings.set_boolean(toggleKey, false), {destructive: true});
        }

        // Full-screen transparent top-chrome click-catcher guarantees that any click
        // outside the menu (even over DING or Wayland app windows) dismisses it immediately.
        const backdrop = new St.Widget({
            name: 'mackali-widget-menu-backdrop',
            reactive: true,
            can_focus: true,
            x: 0,
            y: 0,
            width: global.stage.width,
            height: global.stage.height,
            layout_manager: new Clutter.FixedLayout(),
        });

        const container = new Clutter.Actor({
            name: 'mackali-widget-context-menu',
            reactive: true,
            clip_to_allocation: false,
            layout_manager: new Clutter.FixedLayout(),
        });
        container.add_child(box);
        backdrop.add_child(container);
        Main.layoutManager.addTopChrome(backdrop, {trackFullscreen: false});

        const [, natW] = box.get_preferred_width(-1);
        const [, natH] = box.get_preferred_height(natW);
        const menuW = Math.ceil(natW);
        const menuH = Math.ceil(natH);
        box.set_size(menuW, menuH);

        const monIdx = card._monitorIdx ?? Main.layoutManager.primaryIndex ?? 0;
        const mon = Main.layoutManager.monitors?.[monIdx] ?? Main.layoutManager.primaryMonitor;
        const pad = 10;
        const minX = (mon?.x ?? 0) + pad;
        const minY = (mon?.y ?? 0) + (Main.panel.height || 24) + pad;
        const maxX = (mon?.x ?? 0) + (mon?.width ?? 1920) - menuW - pad;
        const maxY = (mon?.y ?? 0) + (mon?.height ?? 1080) - menuH - pad;
        const tx = Math.round(Math.max(minX, Math.min(maxX, x)));
        const ty = Math.round(Math.max(minY, Math.min(maxY, y)));
        container.set_size(menuW, menuH);
        container.set_position(tx, ty);
        this._bounds = {x: tx, y: ty, w: menuW, h: menuH};

        // Attach the exact same LiquidGlassEffect backdrop using a cropped window_group
        // clone so widgets and wallpaper behind the menu refract live with zero lag.
        let glassReady = false;
        if (LiquidGlassEffect && mon) {
            try {
                const hostW = menuW + SHADOW_PAD * 2;
                const hostH = menuH + SHADOW_PAD * 2;
                const blurHost = new Clutter.Actor({
                    layout_manager: new Clutter.FixedLayout(),
                    clip_to_allocation: true,
                    x: -SHADOW_PAD,
                    y: -SHADOW_PAD,
                    width: hostW,
                    height: hostH,
                    reactive: false,
                });
                const cropSlot = new Clutter.Actor({
                    layout_manager: new Clutter.FixedLayout(),
                    clip_to_allocation: true,
                    x: 0,
                    y: 0,
                    width: hostW,
                    height: hostH,
                    reactive: false,
                });
                const clone = new Clutter.Clone({
                    source: global.window_group,
                    reactive: false,
                });
                clone.set_size(global.stage.width, global.stage.height);
                clone.set_position(-(tx - SHADOW_PAD), -(ty - SHADOW_PAD));
                cropSlot.add_child(clone);
                cropSlot.add_effect(new Shell.BlurEffect({
                    mode: Shell.BlurMode.ACTOR,
                    radius: MENU_BLUR_RADIUS,
                    brightness: 1.0,
                }));
                blurHost.add_child(cropSlot);

                const effect = new LiquidGlassEffect();
                effect.setShape(
                    hostW, hostH,
                    menuW, menuH,
                    MENU_RADIUS,
                    stageScaleFactor(),
                    MENU_GLASS_TINT,
                    0.0,
                    MENU_SATURATION);
                blurHost.add_effect(effect);
                container.insert_child_below(blurHost, box);
                glassReady = true;
            } catch (e) {
                console.error(`macKali widgets: menu glass fallback: ${e.message}`);
            }
        }
        if (!glassReady)
            box.add_style_class_name('mackali-widget-menu-fallback');

        this._backdrop = backdrop;
        this._actor = container;
        container.opacity = 0;
        container.ease({
            opacity: 255,
            duration: 130,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        // Clicking anywhere on the transparent full-screen backdrop outside the menu closes it
        backdrop.connect('button-press-event', (_a, ev) => {
            const [ex, ey] = ev.get_coords();
            const b = this._bounds;
            if (!b || ex < b.x || ex > b.x + b.w || ey < b.y || ey > b.y + b.h) {
                this.close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        backdrop.connect('key-press-event', (_a, ev) => {
            if (ev.get_key_symbol() === Clutter.KEY_Escape) {
                this.close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        // Defer POPUP modal grab by 1 tick so it runs cleanly after the right-click press finishes
        this._grabIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._grabIdleId = 0;
            if (!this._backdrop)
                return GLib.SOURCE_REMOVE;
            try {
                this._grab = Main.pushModal(this._backdrop, {actionMode: Shell.ActionMode.POPUP});
                this._backdrop.grab_key_focus();
            } catch {
                this._grab = null;
            }
            return GLib.SOURCE_REMOVE;
        });

        this._stageId = global.stage.connect('captured-event', (_stage, ev) => {
            if (!this._backdrop)
                return Clutter.EVENT_PROPAGATE;
            if (Main.sessionMode.isLocked) {
                this.close();
                return Clutter.EVENT_PROPAGATE;
            }
            const type = ev.type();
            if (type === Clutter.EventType.KEY_PRESS && ev.get_key_symbol() === Clutter.KEY_Escape) {
                this.close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
    }

    _launchWidgetSettings() {
        const homeBin = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'mackali-settings']);
        const prog = GLib.file_test(homeBin, GLib.FileTest.IS_EXECUTABLE)
            ? homeBin
            : GLib.find_program_in_path('mackali-settings');
        if (prog) {
            try {
                Gio.Subprocess.new([prog, '--page', 'widgets'], Gio.SubprocessFlags.NONE);
                return;
            } catch {}
        }
        try {
            this._openPrefs?.();
        } catch {}
    }

    close() {
        if (this._grabIdleId) {
            GLib.source_remove(this._grabIdleId);
            this._grabIdleId = 0;
        }
        if (this._stageId) {
            global.stage.disconnect(this._stageId);
            this._stageId = 0;
        }
        if (this._grab) {
            try {
                Main.popModal(this._grab);
            } catch {}
            this._grab = null;
        }
        if (this._backdrop) {
            try {
                Main.layoutManager.removeChrome(this._backdrop);
            } catch {}
            this._backdrop.destroy();
            this._backdrop = null;
            this._actor = null;
        }
        this._bounds = null;
    }

    destroy() {
        this.close();
        this._settings = null;
        this._openPrefs = null;
    }
}
