// macKali Shell: the macOS-style menu bar for Kali GNOME.
// Left: logo menu + focused app name/menu. Centre: Dynamic Island (M4). Right: Control Center.
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {LogoMenu, AppMenu} from './menubar.js';
import {Island} from './island/island.js';
import {
    RecordingActivity, OsdActivity, MediaActivity, VpnActivity,
    BatteryActivity, TimerActivity, NotificationActivity,
} from './island/activities.js';

export default class MacKaliShell extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._settingsIds = ['show-logo-menu', 'show-app-menu', 'hide-activities', 'island-enabled']
            .map(key => this._settings.connect(`changed::${key}`, () => this._rebuild()));
        this._rebuild();
    }

    _rebuild() {
        this._teardown();
        const s = this._settings;

        if (s.get_boolean('hide-activities'))
            this._setActivitiesVisible(false);

        if (s.get_boolean('show-logo-menu')) {
            this._logo = new LogoMenu();
            Main.panel.addToStatusArea('mackali-logo', this._logo, 0, 'left');
        }
        if (s.get_boolean('show-app-menu')) {
            this._app = new AppMenu(s);
            Main.panel.addToStatusArea('mackali-app', this._app, this._logo ? 1 : 0, 'left');
        }
        if (s.get_boolean('island-enabled')) {
            this._island = new Island(s);
            const activities = [
                new RecordingActivity(), new VpnActivity(), new TimerActivity(), new MediaActivity(),
                new BatteryActivity(), new NotificationActivity(), new OsdActivity(),
            ];
            for (const activity of activities)
                this._island.add(activity);
        }
    }

    _setActivitiesVisible(visible) {
        const activities = Main.panel.statusArea.activities;
        if (activities)
            activities.container.visible = visible;
    }

    _teardown() {
        this._island?.destroy();
        this._logo?.destroy();
        this._app?.destroy();
        this._logo = this._app = this._island = null;
        this._setActivitiesVisible(true);
    }

    disable() {
        this._settingsIds?.forEach(id => this._settings.disconnect(id));
        this._settingsIds = null;
        this._teardown();
        this._settings = null;
    }
}
