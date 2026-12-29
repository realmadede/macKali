// macKali GNOME Shell Extension Preferences (GTK4 + Libadwaita)
// Standalone preferences window for extensions.gnome.org users without macKali Settings.
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const DEFAULT_WORLD_CITIES = [
    'Cupertino|America/Los_Angeles',
    'Tokyo|Asia/Tokyo',
    'Sydney|Australia/Sydney',
    'Paris|Europe/Paris',
];

function addSwitch(group, settings, key, title, subtitle = null) {
    const row = new Adw.SwitchRow({
        title,
        subtitle: subtitle ?? '',
    });
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
    return row;
}

function addCombo(group, settings, key, title, subtitle, options) {
    const labels = options.map(o => o[0]);
    const values = options.map(o => o[1]);
    const row = new Adw.ComboRow({
        title,
        subtitle: subtitle ?? '',
        model: Gtk.StringList.new(labels),
    });

    const syncFromSettings = () => {
        const cur = settings.get_string(key);
        const idx = values.indexOf(cur);
        if (idx >= 0 && row.selected !== idx)
            row.selected = idx;
    };
    syncFromSettings();

    row.connect('notify::selected', () => {
        const val = values[row.selected];
        if (val !== undefined && settings.get_string(key) !== val)
            settings.set_string(key, val);
    });
    const sigId = settings.connect(`changed::${key}`, syncFromSettings);
    row.connect('destroy', () => settings.disconnect(sigId));

    group.add(row);
    return row;
}

function formatAccel(accel) {
    if (!accel)
        return _('Disabled');
    const [ok, keyval, mods] = Gtk.accelerator_parse(accel);
    if (ok && keyval)
        return Gtk.accelerator_get_label(keyval, mods);
    return accel;
}

function isModifierOnly(keyval) {
    return [
        Gdk.KEY_Shift_L, Gdk.KEY_Shift_R,
        Gdk.KEY_Control_L, Gdk.KEY_Control_R,
        Gdk.KEY_Alt_L, Gdk.KEY_Alt_R,
        Gdk.KEY_Super_L, Gdk.KEY_Super_R,
        Gdk.KEY_Meta_L, Gdk.KEY_Meta_R,
        Gdk.KEY_Hyper_L, Gdk.KEY_Hyper_R,
        Gdk.KEY_ISO_Level3_Shift, Gdk.KEY_Caps_Lock,
    ].includes(keyval);
}

function addShortcutRow(group, window, settings, key, title, subtitle = null) {
    const row = new Adw.ActionRow({
        title,
        subtitle: subtitle ?? '',
    });
    const label = new Gtk.ShortcutLabel({
        accelerator: settings.get_strv(key)[0] ?? '',
        disabled_text: _('Disabled'),
        valign: Gtk.Align.CENTER,
    });
    const btn = new Gtk.Button({
        label: _('Set…'),
        valign: Gtk.Align.CENTER,
    });

    const sync = () => {
        const cur = settings.get_strv(key)[0] ?? '';
        label.set_accelerator(cur);
        btn.tooltip_text = formatAccel(cur);
    };
    sync();

    btn.connect('clicked', () => {
        const dlg = new Adw.Window({
            transient_for: window,
            modal: true,
            default_width: 360,
            default_height: 170,
            resizable: false,
            title,
        });
        const box = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 12,
            margin_top: 24,
            margin_bottom: 24,
            margin_start: 24,
            margin_end: 24,
            valign: Gtk.Align.CENTER,
        });
        const heading = new Gtk.Label({
            label: _('Press a new key combination'),
            css_classes: ['title-4'],
        });
        const hint = new Gtk.Label({
            label: _('Press Backspace to disable, or Escape to cancel.'),
            css_classes: ['dim-label'],
            wrap: true,
            justify: Gtk.Justification.CENTER,
        });
        box.append(heading);
        box.append(hint);
        dlg.set_content(box);

        const controller = new Gtk.EventControllerKey();
        controller.connect('key-pressed', (_ctrl, keyval, _keycode, state) => {
            const mask = state & Gtk.accelerator_get_default_mod_mask();
            if (mask === 0 && keyval === Gdk.KEY_Escape) {
                dlg.close();
                return Gdk.EVENT_STOP;
            }
            if (mask === 0 && keyval === Gdk.KEY_BackSpace) {
                settings.set_strv(key, []);
                dlg.close();
                return Gdk.EVENT_STOP;
            }
            if (isModifierOnly(keyval))
                return Gdk.EVENT_PROPAGATE;
            if (!Gtk.accelerator_valid(keyval, mask) || mask === 0)
                return Gdk.EVENT_STOP;
            const accel = Gtk.accelerator_name(keyval, mask);
            if (accel)
                settings.set_strv(key, [accel]);
            dlg.close();
            return Gdk.EVENT_STOP;
        });
        dlg.add_controller(controller);
        dlg.present();
    });

    const sigId = settings.connect(`changed::${key}`, sync);
    row.connect('destroy', () => settings.disconnect(sigId));

    row.add_suffix(label);
    row.add_suffix(btn);
    group.add(row);
    return row;
}

export default class MacKaliPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(680, 740);
        window.set_search_enabled(true);

        // -----------------------------------------------------------------
        // Page 1: Menu Bar
        // -----------------------------------------------------------------
        const menuPage = new Adw.PreferencesPage({
            title: _('Menu Bar'),
            icon_name: 'view-more-horizontal-symbolic',
        });

        const barGroup = new Adw.PreferencesGroup({
            title: _('Top Bar'),
        });
        addSwitch(barGroup, settings, 'show-logo-menu', _('Logo menu'));
        addSwitch(barGroup, settings, 'show-app-menu', _('Focused app menu'));
        addSwitch(barGroup, settings, 'hide-activities', _('Hide Activities button'));
        addSwitch(barGroup, settings, 'cc-icon-last', _('Control Center on far right'));
        addSwitch(barGroup, settings, 'menu-bar-autohide', _('Auto-hide menu bar'));

        const desktopNameRow = new Adw.EntryRow({
            title: _('Desktop app label'),
            text: settings.get_string('desktop-app-name'),
            show_apply_button: true,
        });
        desktopNameRow.connect('apply', () => {
            const val = desktopNameRow.text.trim() || 'Files';
            settings.set_string('desktop-app-name', val);
        });
        const nameSigId = settings.connect('changed::desktop-app-name', () => {
            const cur = settings.get_string('desktop-app-name');
            if (desktopNameRow.text !== cur)
                desktopNameRow.text = cur;
        });
        desktopNameRow.connect('destroy', () => settings.disconnect(nameSigId));
        barGroup.add(desktopNameRow);
        menuPage.add(barGroup);

        // Logo icon picker (makes standalone installs feel native on any Linux distro)
        const logoGroup = new Adw.PreferencesGroup({
            title: _('Logo Icon'),
        });
        addCombo(logoGroup, settings, 'logo-icon-style', _('Icon style'), null, [
                [_('macKali logo'), 'auto'],
                [_('Distribution logo'), 'distro'],
                [_('Custom SVG / PNG'), 'custom'],
            ]);

        const customIconRow = new Adw.ActionRow({
            title: _('Custom icon file'),
            subtitle: settings.get_string('logo-custom-icon') || _('No file selected'),
        });
        const pickBtn = new Gtk.Button({
            label: _('Choose…'),
            valign: Gtk.Align.CENTER,
        });
        const clearBtn = new Gtk.Button({
            icon_name: 'edit-clear-symbolic',
            tooltip_text: _('Clear custom icon'),
            valign: Gtk.Align.CENTER,
        });
        const syncCustomRow = () => {
            const path = settings.get_string('logo-custom-icon') || '';
            const isCustom = settings.get_string('logo-icon-style') === 'custom';
            customIconRow.subtitle = path || _('No file selected');
            customIconRow.sensitive = isCustom;
            clearBtn.sensitive = Boolean(path);
        };
        syncCustomRow();
        pickBtn.connect('clicked', () => {
            const dialog = new Gtk.FileDialog({title: _('Select Logo Icon')});
            const filter = new Gtk.FileFilter();
            filter.set_name(_('Icons (SVG, PNG)'));
            filter.add_mime_type('image/svg+xml');
            filter.add_mime_type('image/png');
            const filters = Gio.ListStore.new(Gtk.FileFilter.$gtype);
            filters.append(filter);
            dialog.set_filters(filters);
            dialog.open(window, null, (dlg, res) => {
                try {
                    const file = dlg.open_finish(res);
                    const path = file?.get_path();
                    if (path)
                        settings.set_string('logo-custom-icon', path);
                } catch {}
            });
        });
        clearBtn.connect('clicked', () => settings.set_string('logo-custom-icon', ''));
        const logoSigIds = [
            settings.connect('changed::logo-icon-style', syncCustomRow),
            settings.connect('changed::logo-custom-icon', syncCustomRow),
        ];
        customIconRow.connect('destroy', () => logoSigIds.forEach(id => settings.disconnect(id)));
        customIconRow.add_suffix(pickBtn);
        customIconRow.add_suffix(clearBtn);
        logoGroup.add(customIconRow);
        menuPage.add(logoGroup);

        const compatGroup = new Adw.PreferencesGroup({
            title: _('Optional Extension Compatibility'),
        });
        addSwitch(compatGroup, settings, 'blur-theme-sync', _('Sync Blur My Shell on Light/Dark change'));
        addSwitch(compatGroup, settings, 'panel-glyph-tune', _('Compact Control Center glyph sizing'));
        menuPage.add(compatGroup);

        window.add(menuPage);

        // -----------------------------------------------------------------
        // Page 2: Dynamic Island
        // -----------------------------------------------------------------
        const islandPage = new Adw.PreferencesPage({
            title: _('Dynamic Island'),
            icon_name: 'media-record-symbolic',
        });

        const islandGeneral = new Adw.PreferencesGroup({
            title: _('Dynamic Island'),
        });
        addSwitch(islandGeneral, settings, 'island-enabled', _('Enable Dynamic Island'));
        addSwitch(islandGeneral, settings, 'island-idle-pill', _('Show when idle'));
        addCombo(islandGeneral, settings, 'island-monitor', _('Expanded card monitor'), null, [
                [_('Primary monitor'), 'primary'],
                [_('Active monitor'), 'active'],
            ]);
        islandPage.add(islandGeneral);

        const shortcutGroup = new Adw.PreferencesGroup({
            title: _('Keyboard Shortcuts'),
        });
        addShortcutRow(shortcutGroup, window, settings, 'island-toggle-shortcut',
            _('Toggle Dynamic Island'));
        addShortcutRow(shortcutGroup, window, settings, 'island-clipboard-shortcut',
            _('Open Clipboard history'));
        islandPage.add(shortcutGroup);

        const islandTabs = new Adw.PreferencesGroup({
            title: _('Tabs'),
        });
        addSwitch(islandTabs, settings, 'island-calendar', _('Calendar &amp; reminders'));
        addSwitch(islandTabs, settings, 'island-notes', _('Quick Notes'));
        addSwitch(islandTabs, settings, 'island-clipboard', _('Clipboard history'));

        const clipSizeRow = new Adw.SpinRow({
            title: _('Clipboard history limit'),
            adjustment: new Gtk.Adjustment({
                lower: 5,
                upper: 50,
                step_increment: 1,
                page_increment: 5,
                value: settings.get_int('island-clipboard-size'),
            }),
        });
        settings.bind('island-clipboard-size', clipSizeRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        islandTabs.add(clipSizeRow);

        addSwitch(islandTabs, settings, 'island-system', _('System monitor'));
        addSwitch(islandTabs, settings, 'island-files', _('Recent &amp; Downloads files'));
        addSwitch(islandTabs, settings, 'island-focus', _('Focus (Do Not Disturb)'));
        islandPage.add(islandTabs);

        const islandActivities = new Adw.PreferencesGroup({
            title: _('Activities'),
        });
        addSwitch(islandActivities, settings, 'island-recording', _('Screen recording'));
        addSwitch(islandActivities, settings, 'island-audio', _('Audio output &amp; mic mute'));
        addSwitch(islandActivities, settings, 'island-timer', _('Timer'));
        addSwitch(islandActivities, settings, 'island-vpn', _('VPN and tunnels'));
        addSwitch(islandActivities, settings, 'island-listeners', _('Active listeners'));
        addSwitch(islandActivities, settings, 'island-proxy', _('Proxy and proxychains'));
        addSwitch(islandActivities, settings, 'island-tmux', _('tmux sessions'));
        addSwitch(islandActivities, settings, 'island-media', _('Now playing'));
        addSwitch(islandActivities, settings, 'island-osd', _('Volume and brightness'));
        addSwitch(islandActivities, settings, 'island-downloads', _('Downloads'));
        addSwitch(islandActivities, settings, 'island-screenshots', _('Screenshots'));
        addSwitch(islandActivities, settings, 'island-keyboard', _('Caps Lock and keyboard layout'));
        addSwitch(islandActivities, settings, 'island-devices', _('Connected devices'));
        addSwitch(islandActivities, settings, 'island-battery', _('Battery'));
        addSwitch(islandActivities, settings, 'island-updates', _('Update alerts'));
        addSwitch(islandActivities, settings, 'island-notifications', _('Notifications'));
        islandPage.add(islandActivities);

        window.add(islandPage);

        // -----------------------------------------------------------------
        // Page 3: Desktop Widgets
        // -----------------------------------------------------------------
        const widgetsPage = new Adw.PreferencesPage({
            title: _('Widgets'),
            icon_name: 'view-grid-symbolic',
        });

        const widgetsMain = new Adw.PreferencesGroup({
            title: _('Desktop Widgets'),
        });
        addSwitch(widgetsMain, settings, 'widgets-enabled', _('Desktop widgets'));
        addSwitch(widgetsMain, settings, 'widgets-locked', _('Lock positions'));
        addCombo(widgetsMain, settings, 'widgets-alignment', _('Position'), null, [
            [_('Right'), 'right'],
            [_('Left'), 'left'],
            [_('Center'), 'center'],
        ]);
        if (settings.settings_schema?.has_key('widgets-style')) {
            addCombo(widgetsMain, settings, 'widgets-style', _('Widget style'),
                _('Automatically fade into calm frosted monochrome when an app window is focused'), [
                    [_('Automatic (macOS)'), 'auto'],
                    [_('Always full color'), 'color'],
                    [_('Always monochrome'), 'monochrome'],
                ]);
        }
        addCombo(widgetsMain, settings, 'widgets-monitor', _('Display on'), null, [
            [_('Primary monitor'), 'primary'],
            [_('All monitors'), 'all'],
        ]);
        addShortcutRow(widgetsMain, window, settings, 'widgets-toggle-shortcut',
            _('Toggle Desktop Widgets'));

        const resetRow = new Adw.ActionRow({
            title: _('Reset layout'),
        });
        const resetBtn = new Gtk.Button({
            label: _('Reset'),
            valign: Gtk.Align.CENTER,
        });
        resetBtn.connect('clicked', () => {
            settings.set_string('widgets-positions', '{}');
            settings.set_int('widgets-reset-seq', settings.get_int('widgets-reset-seq') + 1);
        });
        resetRow.add_suffix(resetBtn);
        widgetsMain.add(resetRow);
        widgetsPage.add(widgetsMain);

        const widgetsShow = new Adw.PreferencesGroup({
            title: _('Show'),
        });
        addSwitch(widgetsShow, settings, 'widget-world-clocks', _('World clocks'));
        addSwitch(widgetsShow, settings, 'widget-weather', _('Weather'));
        addSwitch(widgetsShow, settings, 'widget-sun', _('Sunset &amp; sunrise'));
        addSwitch(widgetsShow, settings, 'widget-clock', _('Analog clock'));
        addSwitch(widgetsShow, settings, 'widget-calendar', _('Calendar'));
        if (settings.settings_schema?.has_key('widget-notes'))
            addSwitch(widgetsShow, settings, 'widget-notes', _('Notes'));
        widgetsPage.add(widgetsShow);

        // Customizable 4-city World Clocks editor
        const citiesGroup = new Adw.PreferencesGroup({
            title: _('World Clocks Cities'),
            description: _('City | IANA Timezone'),
        });
        const cityRows = [];
        const loadCities = () => {
            const raw = settings.get_strv('widgets-world-cities');
            const list = DEFAULT_WORLD_CITIES.map((def, i) => raw[i] || def);
            for (let i = 0; i < 4; i++) {
                if (cityRows[i] && cityRows[i].text !== list[i])
                    cityRows[i].text = list[i];
            }
        };
        const saveCityAt = index => {
            const entry = cityRows[index].text.trim();
            const parts = entry.split('|');
            if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
                cityRows[index].add_css_class('error');
                return;
            }
            const tzId = parts[1].trim();
            if (!GLib.TimeZone.new_identifier(tzId)) {
                cityRows[index].add_css_class('error');
                return;
            }
            cityRows[index].remove_css_class('error');
            const cur = settings.get_strv('widgets-world-cities');
            const next = DEFAULT_WORLD_CITIES.map((def, i) => cur[i] || def);
            next[index] = `${parts[0].trim()}|${tzId}`;
            settings.set_strv('widgets-world-cities', next);
        };
        for (let i = 0; i < 4; i++) {
            const row = new Adw.EntryRow({
                title: `${_('City')} ${i + 1}`,
                show_apply_button: true,
            });
            row.connect('apply', () => saveCityAt(i));
            row.connect('changed', () => row.remove_css_class('error'));
            cityRows.push(row);
            citiesGroup.add(row);
        }
        loadCities();
        const citiesSigId = settings.connect('changed::widgets-world-cities', loadCities);
        citiesGroup.connect('destroy', () => settings.disconnect(citiesSigId));

        const resetCitiesRow = new Adw.ActionRow({
            title: _('Reset world cities'),
        });
        const resetCitiesBtn = new Gtk.Button({
            label: _('Defaults'),
            valign: Gtk.Align.CENTER,
        });
        resetCitiesBtn.connect('clicked', () => settings.set_strv('widgets-world-cities', DEFAULT_WORLD_CITIES));
        resetCitiesRow.add_suffix(resetCitiesBtn);
        citiesGroup.add(resetCitiesRow);
        widgetsPage.add(citiesGroup);

        const weatherGroup = new Adw.PreferencesGroup({
            title: _('Weather'),
        });
        const cityRow = new Adw.EntryRow({
            title: _('City (empty = automatic)'),
            text: settings.get_string('widgets-weather-city'),
            show_apply_button: true,
        });
        cityRow.connect('apply', () => {
            settings.set_string('widgets-weather-city', cityRow.text.trim());
        });
        const citySigId = settings.connect('changed::widgets-weather-city', () => {
            const cur = settings.get_string('widgets-weather-city');
            if (cityRow.text !== cur)
                cityRow.text = cur;
        });
        cityRow.connect('destroy', () => settings.disconnect(citySigId));
        weatherGroup.add(cityRow);

        addCombo(weatherGroup, settings, 'widgets-weather-unit', _('Temperature unit'), null, [
            [_('Celsius (°C)'), 'celsius'],
            [_('Fahrenheit (°F)'), 'fahrenheit'],
        ]);
        addCombo(weatherGroup, settings, 'widgets-weather-effect', _('Weather animation'), null, [
            [_('Automatic (live weather)'), 'auto'],
            [_('Snow'), 'snow'],
            [_('Rain'), 'rain'],
            [_('Drizzle'), 'drizzle'],
            [_('Clear'), 'clear'],
            [_('Cloudy'), 'cloudy'],
            [_('Storm'), 'thunderstorm'],
        ]);
        widgetsPage.add(weatherGroup);

        const gravityGroup = new Adw.PreferencesGroup({
            title: _('Gravity'),
        });
        addSwitch(gravityGroup, settings, 'widgets-gravity', _('Gravity mode'));

        const strengthRow = new Adw.SpinRow({
            title: _('Gravity strength'),
            digits: 1,
            adjustment: new Gtk.Adjustment({
                lower: 0.2,
                upper: 2.5,
                step_increment: 0.1,
                page_increment: 0.5,
                value: settings.get_double('widgets-gravity-strength'),
            }),
        });
        settings.bind('widgets-gravity-strength', strengthRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        gravityGroup.add(strengthRow);

        const angleValues = [0, 90, 180, 270];
        const angleRow = new Adw.ComboRow({
            title: _('Gravity direction'),
            model: Gtk.StringList.new([_('Down (0°)'), _('Left (90°)'), _('Up (180°)'), _('Right (270°)')]),
        });
        const syncAngle = () => {
            const idx = angleValues.indexOf(settings.get_int('widgets-gravity-angle'));
            if (idx >= 0 && angleRow.selected !== idx)
                angleRow.selected = idx;
        };
        syncAngle();
        angleRow.connect('notify::selected', () => {
            const deg = angleValues[angleRow.selected];
            if (deg !== undefined && settings.get_int('widgets-gravity-angle') !== deg)
                settings.set_int('widgets-gravity-angle', deg);
        });
        const angleSigId = settings.connect('changed::widgets-gravity-angle', syncAngle);
        angleRow.connect('destroy', () => settings.disconnect(angleSigId));
        gravityGroup.add(angleRow);

        widgetsPage.add(gravityGroup);

        const notesGroup = new Adw.PreferencesGroup({title: _('Notes Widget')});
        const notesSizeVals = ['small', 'medium'];
        const notesSizeRow = new Adw.ComboRow({
            title: _('Notes widget size'),
            model: Gtk.StringList.new([_('Small (1×1)'), _('Medium (2×1)')]),
        });
        const syncNotesSize = () => {
            const idx = notesSizeVals.indexOf(settings.get_string('widgets-notes-size'));
            if (idx >= 0 && notesSizeRow.selected !== idx)
                notesSizeRow.selected = idx;
        };
        syncNotesSize();
        notesSizeRow.connect('notify::selected', () => {
            const v = notesSizeVals[notesSizeRow.selected];
            if (v && settings.get_string('widgets-notes-size') !== v)
                settings.set_string('widgets-notes-size', v);
        });
        const notesSizeSig = settings.connect('changed::widgets-notes-size', syncNotesSize);
        notesSizeRow.connect('destroy', () => settings.disconnect(notesSizeSig));
        notesGroup.add(notesSizeRow);

        const notesModeVals = ['pinned', 'list'];
        const notesModeRow = new Adw.ComboRow({
            title: _('Notes display mode'),
            model: Gtk.StringList.new([_('Pinned note / checklist'), _('Recent notes list')]),
        });
        const syncNotesMode = () => {
            const idx = notesModeVals.indexOf(settings.get_string('widgets-notes-mode'));
            if (idx >= 0 && notesModeRow.selected !== idx)
                notesModeRow.selected = idx;
        };
        syncNotesMode();
        notesModeRow.connect('notify::selected', () => {
            const v = notesModeVals[notesModeRow.selected];
            if (v && settings.get_string('widgets-notes-mode') !== v)
                settings.set_string('widgets-notes-mode', v);
        });
        const notesModeSig = settings.connect('changed::widgets-notes-mode', syncNotesMode);
        notesModeRow.connect('destroy', () => settings.disconnect(notesModeSig));
        notesGroup.add(notesModeRow);
        widgetsPage.add(notesGroup);

        const hotGroup = new Adw.PreferencesGroup({
            title: _('Hot Corners'),
            description: _('Trigger quick actions by moving the pointer to a screen corner.'),
        });
        const hotVals = ['none', 'overview', 'quick-note', 'show-desktop', 'clipboard', 'lock', 'settings'];
        const hotLabels = [
            _('Off'),
            _('Activities Overview'),
            _('New Quick Note'),
            _('Show Desktop'),
            _('Clipboard History'),
            _('Lock Screen'),
            _('macKali Settings'),
        ];
        for (const [key, title] of [
            ['hot-corner-tl', _('Top-left corner')],
            ['hot-corner-tr', _('Top-right corner')],
            ['hot-corner-bl', _('Bottom-left corner')],
            ['hot-corner-br', _('Bottom-right corner')],
        ]) {
            const row = new Adw.ComboRow({
                title,
                model: Gtk.StringList.new(hotLabels),
            });
            const syncHot = () => {
                const idx = hotVals.indexOf(settings.get_string(key));
                if (idx >= 0 && row.selected !== idx)
                    row.selected = idx;
            };
            syncHot();
            row.connect('notify::selected', () => {
                const v = hotVals[row.selected];
                if (v && settings.get_string(key) !== v)
                    settings.set_string(key, v);
            });
            const sig = settings.connect(`changed::${key}`, syncHot);
            row.connect('destroy', () => settings.disconnect(sig));
            hotGroup.add(row);
        }
        widgetsPage.add(hotGroup);

        window.add(widgetsPage);
    }
}
