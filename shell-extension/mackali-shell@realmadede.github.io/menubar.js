// macKali menu bar: the logo menu (the "Apple menu") and the focused app's name and menu.
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';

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
            GLib.spawn_async(null, fallbackArgv, null, GLib.SpawnFlags.SEARCH_PATH, null);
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
    _init() {
        super._init(0.0, 'macKali Logo Menu', false);
        this.add_style_class_name('mackali-logo-button');

        this._icon = new St.Icon({
            icon_name: 'mackali-logo-symbolic',
            fallback_icon_name: 'start-here-symbolic',
            style_class: 'system-status-icon mackali-logo-icon',
        });
        this.add_child(this._icon);

        this._actions = SystemActions.getDefault();
        this._build();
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
        this._item('About This Computer', () =>
            launchFirst(['gnome-about-panel.desktop'], ['gnome-control-center', 'system', 'about']));
        this._separator();
        this._item('System Settings…', () =>
            launchFirst(['org.gnome.Settings.desktop'], ['gnome-control-center']));
        const mackaliSettings = 'io.github.realmadede.macKali.Settings.desktop';
        if (appSystem().lookup_app(mackaliSettings))
            this._item('macKali Settings…', () => launchFirst([mackaliSettings]));
        const stores = ['org.gnome.Software.desktop', 'io.github.kolunmi.Bazaar.desktop', 'synaptic.desktop'];
        if (stores.some(id => appSystem().lookup_app(id)))
            this._item('App Store…', () => launchFirst(stores));
        this._separator();

        // Force Quit: a submenu listing running apps, like macOS's Force Quit window
        this._forceQuit = new PopupMenu.PopupSubMenuMenuItem('Force Quit');
        this.menu.addMenuItem(this._forceQuit);
        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._fillForceQuit();
        });
        this._separator();

        this._item('Sleep', () => this._actions.activateSuspend());
        this._item('Restart…', () => this._actions.activateRestart());
        this._item('Shut Down…', () => this._actions.activatePowerOff());
        this._separator();
        this._item('Lock Screen', () => this._actions.activateLockScreen());
        this._item('Log Out…', () => this._actions.activateLogout());
    }

    _fillForceQuit() {
        const sub = this._forceQuit.menu;
        sub.removeAll();
        const running = appSystem().get_running().filter(app => appWindows(app).length > 0);
        if (running.length === 0) {
            const empty = new PopupMenu.PopupMenuItem('No apps running');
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
            add('New Window', () => launchFirst(['org.gnome.Nautilus.desktop'], ['nautilus', '--new-window']));
            return;
        }

        const name = app.get_name();
        add('New Window', () => app.open_new_window(-1), app.can_open_new_window());
        add(`Hide ${name}`, () => appWindows(app).forEach(w => w.minimize()));
        add('Hide Others', () => {
            for (const other of appSystem().get_running()) {
                if (other !== app)
                    appWindows(other).forEach(w => w.minimize());
            }
        });
        add('Show All', () => {
            for (const other of appSystem().get_running())
                appWindows(other).forEach(w => w.unminimize());
        });
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        add(`Quit ${name}`, () => app.request_quit());
    }

    destroy() {
        this._tracker.disconnect(this._focusId);
        this._overviewIds.forEach(id => Main.overview.disconnect(id));
        this._settings.disconnect(this._settingsId);
        super.destroy();
    }
});
