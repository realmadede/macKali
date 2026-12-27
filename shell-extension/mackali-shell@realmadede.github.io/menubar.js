// macKali menu bar: the logo menu (the "Apple menu") and the focused app's name and menu.
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

const appSystem = () => Shell.AppSystem.get_default();

function launchFirst(desktopIds, fallbackArgv = null) {
    for (const id of desktopIds) {
        const app = appSystem().lookup_app(id);
        if (app) {
            app.activate();
            return true;
        }
    }
    if (fallbackArgv) {
        try {
            Gio.Subprocess.new(fallbackArgv, Gio.SubprocessFlags.NONE);
            return true;
        } catch (e) {
            console.warn(`macKali: could not run ${fallbackArgv.join(' ')}: ${e.message}`);
        }
    }
    return false;
}

// Real windows of an app on this workspace set (skips transient helpers)
function appWindows(app) {
    return app.get_windows().filter(w => !w.skip_taskbar);
}

export const LogoMenu = GObject.registerClass(
class MacKaliLogoMenu extends PanelMenu.Button {
    _init(settings = null, openPrefs = null, extDir = null) {
        super._init(0.0, 'macKali Logo Menu', false);
        this.add_style_class_name('mackali-logo-button');
        this._settings = settings;
        this._openPrefs = openPrefs;
        this._extDir = extDir;
        this._iconSigIds = [];

        this._icon = new St.Icon({
            icon_name: 'mackali-logo-symbolic',
            fallback_icon_name: 'start-here-symbolic',
            style_class: 'system-status-icon mackali-logo-icon',
        });
        this.add_child(this._icon);

        if (this._settings) {
            this._iconSigIds = [
                this._settings.connect('changed::logo-icon-style', () => this._syncIcon()),
                this._settings.connect('changed::logo-custom-icon', () => this._syncIcon()),
            ];
        }
        this._syncIcon();

        this._actions = SystemActions.getDefault();
        this._build();
    }

    _syncIcon() {
        const style = this._settings?.get_string('logo-icon-style') || 'auto';
        const custom = (this._settings?.get_string('logo-custom-icon') || '').trim();
        this._icon.gicon = null;
        if (style === 'custom' && custom) {
            const file = Gio.File.new_for_path(custom);
            if (file.query_exists(null)) {
                const isSymbolic = custom.endsWith('-symbolic.svg');
                this._setFullColor(!isSymbolic);
                this._icon.gicon = new Gio.FileIcon({file});
                return;
            }
        }
        if (style === 'distro') {
            this._applyDistroLogo();
            return;
        }
        // Default ('auto', macKali brand logo): full-color blue GNOME + silver-white Apple emblem
        const colorBrand = this._extDir?.get_child('icons')?.get_child('mackali-brand.svg');
        if (colorBrand?.query_exists(null)) {
            this._setFullColor(true);
            this._icon.gicon = new Gio.FileIcon({file: colorBrand});
            return;
        }
        const brandFile = this._extDir?.get_child('icons')?.get_child('mackali-brand-symbolic.svg');
        if (brandFile?.query_exists(null)) {
            this._setFullColor(false);
            this._icon.gicon = new Gio.FileIcon({file: brandFile});
            return;
        }
        this._setFullColor(false);
        this._icon.icon_name = 'mackali-logo-symbolic';
        this._icon.fallback_icon_name = 'distributor-logo-symbolic';
    }

    _applyDistroLogo() {
        const osId = (GLib.get_os_info('ID') || '').trim().toLowerCase();
        const osLogo = (GLib.get_os_info('LOGO') || '').trim();

        // On Kali, use macKali's extracted Kali dragon symbolic icon when available
        if (osId === 'kali') {
            this._setFullColor(false);
            this._icon.icon_name = 'mackali-logo-symbolic';
            this._icon.fallback_icon_name = 'distributor-logo-symbolic';
            return;
        }

        // Look up the actual OS distro logo file directly so third-party icon themes
        // (e.g. MacTahoe-dark) cannot replace Fedora's or Ubuntu's logo with a blank/generic icon.
        const names = [];
        if (osLogo) names.push(osLogo);
        if (osId) {
            names.push(`${osId}-logo-icon`, `${osId}-logo`, `${osId}-logo-small`, `distributor-logo-${osId}`);
        }
        const dirs = [
            '/usr/share/icons/hicolor/scalable/apps',
            '/usr/share/icons/hicolor/48x48/apps',
            '/usr/share/icons/Yaru/scalable/apps',
            '/usr/share/icons/Yaru/48x48/apps',
            '/usr/share/icons/Adwaita/scalable/apps',
            '/usr/share/pixmaps',
        ];
        const exts = ['.svg', '.png'];
        for (const dir of dirs) {
            for (const name of names) {
                for (const ext of exts) {
                    const f = Gio.File.new_for_path(`${dir}/${name}${ext}`);
                    if (f.query_exists(null)) {
                        this._setFullColor(!name.endsWith('-symbolic'));
                        this._icon.gicon = new Gio.FileIcon({file: f});
                        return;
                    }
                }
            }
        }

        // Fallback to icon theme lookup using os-release LOGO name, then generic distributor-logo
        this._setFullColor(Boolean(osLogo && !osLogo.endsWith('-symbolic')));
        this._icon.icon_name = osLogo || 'distributor-logo-symbolic';
        this._icon.fallback_icon_name = 'distributor-logo-symbolic';
    }

    _setFullColor(fullColor) {
        if (fullColor) {
            this._icon.remove_style_class_name('system-status-icon');
            this._icon.add_style_class_name('mackali-logo-color');
        } else {
            this._icon.remove_style_class_name('mackali-logo-color');
            this._icon.add_style_class_name('system-status-icon');
        }
    }

    _item(label, callback) {
        const item = new PopupMenu.PopupMenuItem(label);
        item.connect('activate', () => callback());
        this.menu.addMenuItem(item);
        return item;
    }

    _separator() {
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    }

    _build() {
        this._item(_('About This Computer'), () =>
            launchFirst(['gnome-about-panel.desktop'], ['gnome-control-center', 'system', 'about']));
        this._separator();
        this._item(_('System Settings…'), () =>
            launchFirst(['org.gnome.Settings.desktop'], ['gnome-control-center']));
        const mackaliSettings = 'io.github.realmadede.macKali.Settings.desktop';
        if (appSystem().lookup_app(mackaliSettings))
            this._item(_('macKali Settings…'), () => launchFirst([mackaliSettings]));
        else if (this._openPrefs)
            this._item(_('Extension Settings…'), () => this._openPrefs?.());
        const stores = ['org.gnome.Software.desktop', 'io.github.kolunmi.Bazaar.desktop', 'synaptic.desktop'];
        if (stores.some(id => appSystem().lookup_app(id)))
            this._item(_('App Store…'), () => launchFirst(stores));
        this._separator();

        // Force Quit: a submenu listing running apps, like macOS's Force Quit window
        this._forceQuit = new PopupMenu.PopupSubMenuMenuItem(_('Force Quit'));
        this.menu.addMenuItem(this._forceQuit);
        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._fillForceQuit();
        });
        this._separator();

        this._item(_('Sleep'), () => this._actions.activateSuspend());
        this._item(_('Restart…'), () => this._actions.activateRestart());
        this._item(_('Shut Down…'), () => this._actions.activatePowerOff());
        this._separator();
        this._item(_('Lock Screen'), () => this._actions.activateLockScreen());
        this._item(_('Log Out…'), () => this._actions.activateLogout());
    }

    _fillForceQuit() {
        const sub = this._forceQuit.menu;
        sub.removeAll();
        const running = appSystem().get_running().filter(app => appWindows(app).length > 0);
        if (running.length === 0) {
            const empty = new PopupMenu.PopupMenuItem(_('No apps running'));
            empty.setSensitive(false);
            sub.addMenuItem(empty);
            return;
        }
        for (const app of running) {
            const item = new PopupMenu.PopupImageMenuItem(app.get_name(), app.get_icon());
            // Meta.Window.kill() ends the client process, like macOS Force Quit
            item.connect('activate', () => appWindows(app).forEach(w => w.kill()));
            sub.addMenuItem(item);
        }
    }

    destroy() {
        if (this._settings) {
            for (const id of this._iconSigIds)
                this._settings.disconnect(id);
        }
        this._iconSigIds = [];
        this._settings = null;
        this._openPrefs = null;
        this._extDir = null;
        this._actions = null;
        super.destroy();
    }
});

export const AppMenu = GObject.registerClass(
class MacKaliAppMenu extends PanelMenu.Button {
    _init(settings) {
        super._init(0.0, 'macKali App Menu', false);
        this.add_style_class_name('mackali-app-button');
        this._settings = settings;

        this._label = new St.Label({
            style_class: 'mackali-app-name',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(this._label);

        this._tracker = Shell.WindowTracker.get_default();
        this._focusId = this._tracker.connect('notify::focus-app', () => this._sync());
        this._overviewIds = [
            Main.overview.connect('showing', () => this._sync()),
            Main.overview.connect('hidden', () => this._sync()),
        ];
        this._settingsId = this._settings.connect('changed::desktop-app-name', () => this._sync());

        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._buildMenu();
        });
        this._sync();
    }

    _focusedApp() {
        return Main.overview.visible ? null : this._tracker.focus_app;
    }

    _sync() {
        const app = this._focusedApp();
        this._label.text = app ? app.get_name() : this._settings.get_string('desktop-app-name');
    }

    _buildMenu() {
        this.menu.removeAll();
        const app = this._focusedApp();
        const add = (label, cb, sensitive = true) => {
            const item = new PopupMenu.PopupMenuItem(label);
            item.setSensitive(sensitive);
            item.connect('activate', () => cb());
            this.menu.addMenuItem(item);
        };

        if (!app) {
            // Desktop focused: behave like Finder
            add(_('New Window'), () => launchFirst(['org.gnome.Nautilus.desktop'], ['nautilus', '--new-window']));
            return;
        }

        const name = app.get_name();
        add(_('New Window'), () => app.open_new_window(-1), app.can_open_new_window());
        add(`${_('Hide')} ${name}`, () => appWindows(app).forEach(w => w.minimize()));
        add(_('Hide Others'), () => {
            for (const other of appSystem().get_running()) {
                if (other !== app)
                    appWindows(other).forEach(w => w.minimize());
            }
        });
        add(_('Show All'), () => {
            for (const other of appSystem().get_running())
                appWindows(other).forEach(w => w.unminimize());
        });
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        add(`${_('Quit')} ${name}`, () => app.request_quit());
    }

    destroy() {
        if (this._focusId)
            this._tracker.disconnect(this._focusId);
        this._focusId = 0;
        this._overviewIds?.forEach(id => Main.overview.disconnect(id));
        this._overviewIds = [];
        if (this._settingsId)
            this._settings.disconnect(this._settingsId);
        this._settingsId = 0;
        super.destroy();
    }
});
