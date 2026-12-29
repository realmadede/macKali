// Live macOS Tahoe Liquid Glass for top-bar PopupMenus (macKali Logo menu,
// Active App menu, and AppIndicator tray menus like Telegram / Proton VPN).
// Clones global.window_group inside a menu-sized cropped blur slot so open app
// windows, desktop widgets, and wallpaper all refract live through the same
// squircle 3D LiquidGlassEffect used by desktop widgets — at 0% idle cost.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    LiquidGlassEffect,
    SHADOW_PAD,
    stageScaleFactor,
    systemFontFamily,
} from './widgets/glass.js';

// Match Control Center Battery / Wi-Fi MenuGlass material:
// pure crystal glass (zero dark mud), 1.5x saturation, crisp 16px blur, 22px squircle corners.
const POPUP_RADIUS = 22;
const MENU_BLUR_RADIUS = 16;
const MENU_SATURATION = 1.5;
const DARK_TINT = [1.0, 1.0, 1.0, 0.04];
const LIGHT_TINT = [1.0, 1.0, 1.0, 0.16];

const SKIP_SOURCE_CLASSES = [
    'cc-panel-button',
    'cc-battery-indicator',
    'cc-siri-panel-button',
    'cc-spotlight-panel-button',
    'cc-quick-toggle-panel-button',
];

const SKIP_BOX_CLASSES = [
    'cc-menu',
    'cc-bubbles',
    'cc-status-menu',
    'cc-panel',
    'cc-siri-menu-box',
    'mac-nc',
    'arcmenu-menu',
];

function isDarkScheme(iface) {
    try {
        const s = iface || new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        return s.get_string('color-scheme') !== 'prefer-light';
    } catch {
        return true;
    }
}

function menuRootInUiGroup(actor) {
    let cur = actor;
    while (cur && cur.get_parent() && cur.get_parent() !== Main.uiGroup)
        cur = cur.get_parent();
    return cur && cur.get_parent() === Main.uiGroup ? cur : null;
}

export class PanelMenuGlass {
    constructor() {
        this._hooked = new Map(); // menu -> {openId, destroyId, active}
        this._origAddMenu = null;
        this._iface = null;
        try {
            this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        } catch {}
        this._origRemoveMenu = null;
        this._scanIdleId = 0;

        if (!LiquidGlassEffect)
            return;

        this._patchMenuManager();
        this._scanExisting();
        // Catch menus added asynchronously right after shell startup (e.g. AppIndicators)
        this._scanIdleId = GLib.timeout_add(GLib.PRIORITY_LOW, 1200, () => {
            this._scanIdleId = 0;
            this._scanExisting();
            return GLib.SOURCE_REMOVE;
        });
    }

    _patchMenuManager() {
        const mgr = Main.panel?.menuManager;
        if (!mgr || typeof mgr.addMenu !== 'function')
            return;

        this._origAddMenu = mgr.addMenu;
        this._origRemoveMenu = mgr.removeMenu;
        const self = this;

        mgr.addMenu = function (menu, position) {
            const ret = self._origAddMenu.call(this, menu, position);
            try {
                self._hookMenu(menu);
            } catch {}
            return ret;
        };

        if (typeof mgr.removeMenu === 'function') {
            mgr.removeMenu = function (menu) {
                try {
                    self._unhookMenu(menu);
                } catch {}
                return self._origRemoveMenu.call(this, menu);
            };
        }
    }

    _scanExisting() {
        const mgr = Main.panel?.menuManager;
        const list = mgr?._menus;
        if (Array.isArray(list)) {
            for (const entry of list) {
                const menu = entry?.menu ?? entry;
                if (menu)
                    this._hookMenu(menu);
            }
        }
        // Also check statusArea directly in case a PanelMenu.Button wasn't in _menus yet
        const statusArea = Main.panel?.statusArea;
        if (statusArea) {
            for (const btn of Object.values(statusArea)) {
                if (btn?.menu)
                    this._hookMenu(btn.menu);
            }
        }
    }

    _shouldGlassMenu(menu) {
        if (!menu || !menu.actor || !menu.box)
            return false;

        // Skip GNOME's Quick Settings & Date/Notification Center (handled by Control Center)
        if (menu === Main.panel?.statusArea?.quickSettings?.menu ||
            menu === Main.panel?.statusArea?.dateMenu?.menu)
            return false;

        const src = menu.sourceActor;
        if (src?.has_style_class_name) {
            for (const cls of SKIP_SOURCE_CLASSES) {
                if (src.has_style_class_name(cls))
                    return false;
            }
        }
        if (menu.actor.has_style_class_name) {
            if (menu.actor.has_style_class_name('arcmenu-menu') ||
                menu.actor.has_style_class_name('cc-menu-popup') ||
                menu.actor.has_style_class_name('quick-settings'))
                return false;
        }
        if (menu.box.has_style_class_name) {
            for (const cls of SKIP_BOX_CLASSES) {
                if (menu.box.has_style_class_name(cls))
                    return false;
            }
        }
        return true;
    }

    _hookMenu(menu) {
        if (!menu || this._hooked.has(menu) || !this._shouldGlassMenu(menu))
            return;

        const rec = {
            menu,
            openId: 0,
            destroyId: 0,
            active: null,
        };
        rec.openId = menu.connect('open-state-changed', (_m, open) => {
            if (open)
                this._attachGlass(rec);
            else
                this._detachGlass(rec);
        });
        rec.destroyId = menu.connect('destroy', () => {
            this._unhookMenu(menu);
        });
        this._hooked.set(menu, rec);

        if (menu.isOpen)
            this._attachGlass(rec);
    }

    _unhookMenu(menu) {
        const rec = this._hooked.get(menu);
        if (!rec)
            return;
        this._hooked.delete(menu);
        this._detachGlass(rec);
        try {
            if (rec.openId)
                menu.disconnect(rec.openId);
        } catch {}
        try {
            if (rec.destroyId)
                menu.disconnect(rec.destroyId);
        } catch {}
    }

    _attachGlass(rec) {
        this._detachGlass(rec);
        const {menu} = rec;
        if (!menu?.actor || !menu?.box || !this._shouldGlassMenu(menu))
            return;

        const root = menuRootInUiGroup(menu.actor);
        if (!root)
            return;

        const dark = isDarkScheme(this._iface);
        const fontFam = systemFontFamily();
        menu.actor.add_style_class_name('mackali-panel-glass-popup');
        menu.box.add_style_class_name('mackali-panel-glass-content');
        menu.box.add_style_class_name(dark ? 'mackali-panel-glass-dark' : 'mackali-panel-glass-light');
        rec._prevBoxStyle = menu.box.style ?? null;
        menu.box.style = `font-family: "${fontFam}", "SF Pro Text", sans-serif;`;

        const container = new Clutter.Actor({
            name: 'mackali-panel-menu-glass',
            reactive: false,
            visible: false,
            width: 1,
            height: 1,
            clip_to_allocation: false,
            layout_manager: new Clutter.FixedLayout(),
        });

        const blurHost = new Clutter.Actor({
            layout_manager: new Clutter.FixedLayout(),
            clip_to_allocation: true,
            x: -SHADOW_PAD,
            y: -SHADOW_PAD,
            width: 1 + SHADOW_PAD * 2,
            height: 1 + SHADOW_PAD * 2,
            reactive: false,
        });

        const cropSlot = new Clutter.Actor({
            layout_manager: new Clutter.FixedLayout(),
            clip_to_allocation: true,
            x: 0,
            y: 0,
            width: 1 + SHADOW_PAD * 2,
            height: 1 + SHADOW_PAD * 2,
            reactive: false,
        });

        const clone = new Clutter.Clone({
            source: global.window_group,
            reactive: false,
        });
        cropSlot.add_child(clone);
        cropSlot.add_effect(new Shell.BlurEffect({
            mode: Shell.BlurMode.ACTOR,
            radius: MENU_BLUR_RADIUS,
            brightness: 1.0,
        }));
        blurHost.add_child(cropSlot);

        const effect = new LiquidGlassEffect();
        blurHost.add_effect(effect);
        container.add_child(blurHost);

        Main.uiGroup.insert_child_below(container, root);

        const state = {
            container,
            blurHost,
            cropSlot,
            clone,
            effect,
            dark,
            lastKey: '',
            sigIds: [],
            idleId: 0,
        };
        rec.active = state;

        const sync = () => {
            if (!rec.active || !menu?.box || !menu?.actor)
                return;
            if (!menu.actor.visible) {
                state.container.visible = false;
                return;
            }
            const [bx, by] = menu.box.get_transformed_position();
            const [bw, bh] = menu.box.get_transformed_size();
            const w = Math.round(bw);
            const h = Math.round(bh);
            if (w < 8 || h < 8)
                return;

            const tx = Math.round(bx);
            const ty = Math.round(by);
            const hostW = w + SHADOW_PAD * 2;
            const hostH = h + SHADOW_PAD * 2;
            const scale = stageScaleFactor();
            const stW = global.stage.width;
            const stH = global.stage.height;

            state.container.visible = true;
            state.container.opacity = menu.actor.opacity;
            state.container.set_position(tx, ty);
            state.container.set_size(w, h);

            state.clone.set_size(stW, stH);
            state.clone.set_position(-(tx - SHADOW_PAD), -(ty - SHADOW_PAD));

            const shapeKey = `${w}x${h}@${scale}`;
            if (shapeKey !== state.lastKey) {
                state.lastKey = shapeKey;
                state.blurHost.set_size(hostW, hostH);
                state.cropSlot.set_size(hostW, hostH);
                state.effect.setShape(
                    hostW, hostH,
                    w, h,
                    POPUP_RADIUS,
                    scale,
                    state.dark ? DARK_TINT : LIGHT_TINT,
                    0.0,
                    MENU_SATURATION);
            }
        };

        state.sigIds = [
            [menu.box, menu.box.connect('notify::allocation', sync)],
            [menu.actor, menu.actor.connect('notify::allocation', sync)],
            [menu.actor, menu.actor.connect('notify::opacity', sync)],
            [menu.actor, menu.actor.connect('notify::visible', sync)],
            [menu.actor, menu.actor.connect('notify::translation-y', sync)],
            [menu.actor, menu.actor.connect('notify::translation-x', sync)],
        ];

        // Immediate + post-layout pass to catch initial BoxPointer placement
        sync();
        state.idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            state.idleId = 0;
            sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    _detachGlass(rec) {
        const {menu, active} = rec;
        rec.active = null;
        if (active) {
            if (active.idleId)
                GLib.source_remove(active.idleId);
            for (const [obj, id] of active.sigIds) {
                try {
                    obj.disconnect(id);
                } catch {}
            }
            try {
                active.container.destroy();
            } catch {}
        }
        try {
            menu?.actor?.remove_style_class_name('mackali-panel-glass-popup');
            menu?.box?.remove_style_class_name('mackali-panel-glass-content');
            menu?.box?.remove_style_class_name('mackali-panel-glass-dark');
            menu?.box?.remove_style_class_name('mackali-panel-glass-light');
            if (menu?.box && rec._prevBoxStyle !== undefined)
                menu.box.style = rec._prevBoxStyle;
        } catch {}
    }

    destroy() {
        if (this._scanIdleId) {
            GLib.source_remove(this._scanIdleId);
            this._scanIdleId = 0;
        }
        const mgr = Main.panel?.menuManager;
        if (mgr && this._origAddMenu) {
            mgr.addMenu = this._origAddMenu;
            this._origAddMenu = null;
        }
        if (mgr && this._origRemoveMenu) {
            mgr.removeMenu = this._origRemoveMenu;
            this._origRemoveMenu = null;
        }
        for (const menu of [...this._hooked.keys()])
            this._unhookMenu(menu);
        this._hooked.clear();
        this._iface = null;
    }
}
