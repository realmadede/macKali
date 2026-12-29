// macKali Shell: the macOS-style menu bar for Kali GNOME.
// Left: logo menu + focused app name/menu. Centre: Dynamic Island (M4). Right: Control Center.
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {LogoMenu, AppMenu} from './menubar.js';
import {Island} from './island/island.js';
import {ControlCenterLast, StandaloneClockRight, MenuBarAutohide, BlurThemeSync, PanelGlyphTuner} from './topbar.js';
import {
    RecordingActivity, OsdActivity, MediaActivity, VpnActivity,
    BatteryActivity, TimerActivity, AudioActivity, NotificationActivity,
} from './island/activities.js';
import {
    SystemTab, ClipboardStore, ClipboardActivity, ClipboardMenuButton,
    FilesTab, CalendarActivity, NotesTab, FocusActivity,
} from './island/tabs.js';
import {
    ListenerActivity, ProxyActivity, TmuxActivity, DownloadActivity, ScreenshotActivity, KeyboardActivity, DeviceActivity, UpdateActivity,
} from './island/extras.js';
import {DesktopWidgets} from './widgets/manager.js';
import {PanelMenuGlass} from './panelGlass.js';
import {HotCorners} from './hotcorners.js';

export default class MacKaliShell extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._settingsIds = [
            'show-logo-menu', 'show-app-menu', 'hide-activities',
            'island-enabled', 'island-idle-pill', 'island-clipboard',
            'widgets-enabled', 'widgets-monitor',
            'cc-icon-last', 'menu-bar-autohide',
            'blur-theme-sync', 'panel-glyph-tune',
        ].map(key => this._settings.connect(`changed::${key}`, () => this._rebuild()));
        this._bindHotkeys();
        this._rebuild();
    }

    _bindHotkeys() {
        const mode = Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP;
        try {
            Main.wm.removeKeybinding('island-toggle-shortcut');
        } catch {}
        Main.wm.addKeybinding('island-toggle-shortcut', this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT, mode, () => {
                if (this._island)
                    this._island.toggleExpanded();
            });
        try {
            Main.wm.removeKeybinding('widgets-toggle-shortcut');
        } catch {}
        Main.wm.addKeybinding('widgets-toggle-shortcut', this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT, mode, () => {
                this._settings.set_boolean('widgets-enabled', !this._settings.get_boolean('widgets-enabled'));
            });
    }

    _unbindHotkeys() {
        for (const key of ['island-toggle-shortcut', 'widgets-toggle-shortcut']) {
            try {
                Main.wm.removeKeybinding(key);
            } catch {}
        }
    }

    _rebuild() {
        this._teardown();
        const s = this._settings;

        if (s.get_boolean('hide-activities'))
            this._setActivitiesVisible(false);

        if (s.get_boolean('show-logo-menu')) {
            this._logo = new LogoMenu(s, () => this.openPreferences(), this.dir);
            Main.panel.addToStatusArea('mackali-logo', this._logo, 0, 'left');
        }
        if (s.get_boolean('show-app-menu')) {
            this._app = new AppMenu(s);
            Main.panel.addToStatusArea('mackali-app', this._app, this._logo ? 1 : 0, 'left');
        }
        const islandOn = s.get_boolean('island-enabled');
        const clipOn = s.get_boolean('island-clipboard');
        const showMenuClip = clipOn && (!islandOn || !s.get_boolean('island-idle-pill'));

        if (clipOn)
            this._clipboardStore = new ClipboardStore(s);

        if (islandOn) {
            this._island = new Island(s);
            const activities = [
                new RecordingActivity(), new VpnActivity(), new TimerActivity(), new AudioActivity(), new MediaActivity(),
                new BatteryActivity(), new NotificationActivity(), new OsdActivity(),
                new CalendarActivity(), new NotesTab(), new ClipboardActivity(this._clipboardStore, !showMenuClip), new FocusActivity(),
                new SystemTab(), new FilesTab(),
                new ListenerActivity(), new ProxyActivity(), new TmuxActivity(),
                new DownloadActivity(), new ScreenshotActivity(),
                new KeyboardActivity(), new DeviceActivity(),
                new UpdateActivity(this.metadata['version-name'] || '0.0.0'),
            ];
            for (const activity of activities) {
                try {
                    this._island.add(activity);
                } catch (e) {
                    console.error(`macKali: failed to start ${activity.settingsKey}: ${e.message}`);
                }
            }
        }
        if (showMenuClip) {
            // Standalone menu bar clipboard dropdown directly below the icon (never drops down the island)
            try {
                Main.panel.statusArea['mackali-clipboard']?.destroy();
            } catch {}
            this._clipboardMenu = new ClipboardMenuButton(s, this._clipboardStore, true);
            Main.panel.addToStatusArea('mackali-clipboard', this._clipboardMenu, 0, 'right');
        }
        // Optional extras must never take the menu bar and the island down with them
        try {
            if (islandOn)
                this._standaloneClock = new StandaloneClockRight();
        } catch (e) {
            console.error(`macKali Shell: standalone clock placement failed: ${e.message}`);
        }
        try {
            if (s.get_boolean('cc-icon-last'))
                this._ccLast = new ControlCenterLast();
        } catch (e) {
            console.error(`macKali Shell: Control Center placement failed: ${e.message}`);
        }
        try {
            // The island card hangs below the bar, so the bar stays while the card is open
            if (s.get_boolean('menu-bar-autohide'))
                this._autohide = new MenuBarAutohide(() => Boolean(this._island?._card));
        } catch (e) {
            console.error(`macKali Shell: menu bar auto-hide failed: ${e.message}`);
            MenuBarAutohide.restorePanel();
        }
        try {
            if (s.get_boolean('blur-theme-sync'))
                this._blurSync = new BlurThemeSync();
        } catch (e) {
            console.error(`macKali Shell: blur theme sync failed: ${e.message}`);
        }
        try {
            if (s.get_boolean('panel-glyph-tune'))
                this._glyphTuner = new PanelGlyphTuner();
        } catch (e) {
            console.error(`macKali Shell: panel glyph tuner failed: ${e.message}`);
        }
        try {
            if (s.get_boolean('widgets-enabled'))
                this._widgets = new DesktopWidgets(s, () => this.openPreferences());
        } catch (e) {
            console.error(`macKali Shell: desktop widgets failed: ${e.message}`);
        }
        try {
            this._panelGlass = new PanelMenuGlass();
        } catch (e) {
            console.error(`macKali Shell: panel menu glass failed: ${e.message}`);
        }
        try {
            this._hotCorners = new HotCorners(s, () => {
                if (this._island)
                    this._island.openTab?.('clipboard');
                else if (this._clipboardMenu)
                    this._clipboardMenu.menu?.toggle?.();
            });
        } catch (e) {
            console.error(`macKali Shell: hot corners failed: ${e.message}`);
        }
    }

    _setActivitiesVisible(visible) {
        const activities = Main.panel.statusArea.activities;
        if (activities)
            activities.container.visible = visible;
    }

    _teardown() {
        this._hotCorners?.destroy();
        this._hotCorners = null;
        this._panelGlass?.destroy();
        this._panelGlass = null;
        this._widgets?.destroy();
        this._widgets = null;
        this._glyphTuner?.destroy();
        this._blurSync?.destroy();
        this._autohide?.destroy();
        this._ccLast?.destroy();
        this._standaloneClock?.destroy();
        this._glyphTuner = this._blurSync = this._autohide = this._ccLast = this._standaloneClock = null;
        this._island?.destroy();
        this._clipboardMenu?.destroy();
        this._clipboardStore?.destroy();
        this._logo?.destroy();
        this._app?.destroy();
        this._logo = this._app = this._island = this._clipboardMenu = this._clipboardStore = null;
        this._setActivitiesVisible(true);
    }

    disable() {
        this._unbindHotkeys();
        this._settingsIds?.forEach(id => this._settings.disconnect(id));
        this._settingsIds = null;
        this._teardown();
        this._settings = null;
    }
}
