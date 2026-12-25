// Desktop Widgets manager: mounts macOS-style translucent widgets onto
// Main.layoutManager._backgroundGroup (strictly behind all app windows, right over
// the wallpaper), drives one shared 1-second tick + one shared WeatherService,
// persists custom drag positions, and updates live when GSettings or wallpaper change.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {WeatherService} from './weather.js';
import {
    AnalogClockWidget, CalendarWidget, SunWidget, WeatherWidget, WorldClocksWidget,
    SQ_H, SQ_W, WIDE_H, WIDE_W, WIDGET_GAP,
} from './cards.js';

const WATCH_KEYS = [
    'widget-world-clocks',
    'widget-weather',
    'widget-sun',
    'widget-clock',
    'widget-calendar',
    'widgets-positions',
];

export class DesktopWidgets {
    constructor(settings) {
        this._settings = settings;
        this._widgets = new Map();
        this._tickId = 0;
        this._wpTimer = 0;
        this._savingPos = false;

        this._layer = new Clutter.Actor({
            name: 'mackali-desktop-widgets',
            reactive: false,
            layout_manager: new Clutter.FixedLayout(),
        });
        Main.layoutManager._backgroundGroup.add_child(this._layer);

        this._weatherService = new WeatherService(settings);

        this._sigIds = WATCH_KEYS.map(key =>
            settings.connect(`changed::${key}`, () => {
                if (key === 'widgets-positions' && this._savingPos)
                    return;
                this._rebuild();
            }),
        );
        this._citiesId = settings.connect('changed::widgets-world-cities', () => {
            this._widgets.get('world-clocks')?.reloadCities?.();
        });

        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._layoutAll());

        // Keep blurred wallpaper slices fresh on Light/Dark or wallpaper changes
        this._bgSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._ifaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._wpIds = [
            [this._bgSettings, this._bgSettings.connect('changed::picture-uri', () => this._scheduleWallpaperRefresh())],
            [this._bgSettings, this._bgSettings.connect('changed::picture-uri-dark', () => this._scheduleWallpaperRefresh())],
            [this._ifaceSettings, this._ifaceSettings.connect('changed::color-scheme', () => this._scheduleWallpaperRefresh())],
        ];

        this._rebuild();

        // Single shared 1-second tick for clocks, solar arc, and midnight calendar rollover
        this._tickId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            if (!Main.sessionMode.isLocked) {
                for (const w of this._widgets.values())
                    w.tick?.();
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _getPrimaryBackgroundActor() {
        const idx = Main.layoutManager.primaryIndex ?? 0;
        const mgr = Main.layoutManager._bgManagers?.[idx];
        return mgr?.backgroundActor ?? null;
    }

    _scheduleWallpaperRefresh() {
        if (this._wpTimer)
            GLib.source_remove(this._wpTimer);
        this._wpTimer = GLib.timeout_add(GLib.PRIORITY_LOW, 450, () => {
            this._wpTimer = 0;
            for (const w of this._widgets.values())
                w.refreshWallpaper?.();
            return GLib.SOURCE_REMOVE;
        });
    }

    _defaultPositions() {
        const m = Main.layoutManager.primaryMonitor ?? {x: 0, y: 0, width: 1920, height: 1080};
        const topY = m.y + (Main.panel.height || 24) + 28;
        const rightMargin = Math.min(40, Math.max(20, Math.round(m.width * 0.025)));
        const row1Right = m.x + m.width - rightMargin;
        const weatherX = row1Right - WIDE_W;
        const worldX = weatherX - WIDGET_GAP - WIDE_W;
        const row2Y = topY + WIDE_H + WIDGET_GAP;

        // Exact 2-row macOS grid matching the reference layout:
        // Row 1: [ World Clocks (368) ]  gap  [ Weather (368) ]
        // Row 2:        [ Sunset (176) ] gap [ Clock (176) ] gap [ Calendar (176) ]
        const calX = row1Right - SQ_W;
        const clockX = calX - WIDGET_GAP - SQ_W;
        const sunX = clockX - WIDGET_GAP - SQ_W;

        return {
            'world-clocks': [Math.max(m.x + 16, worldX), topY],
            'weather': [Math.max(m.x + 16, weatherX), topY],
            'sun': [Math.max(m.x + 16, sunX), row2Y],
            'clock': [Math.max(m.x + 16, clockX), row2Y],
            'calendar': [Math.max(m.x + 16, calX), row2Y],
        };
    }

    _savedPositions() {
        try {
            const raw = this._settings.get_string('widgets-positions') || '{}';
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
            return {};
        }
    }

    _savePosition(id, x, y) {
        const pos = this._savedPositions();
        pos[id] = [Math.round(x), Math.round(y)];
        this._savingPos = true;
        try {
            this._settings.set_string('widgets-positions', JSON.stringify(pos));
        } finally {
            this._savingPos = false;
        }
    }

    _rebuild() {
        for (const w of this._widgets.values())
            w.destroy();
        this._widgets.clear();
        this._layer.destroy_all_children();

        const commonOpts = {
            settings: this._settings,
            weatherService: this._weatherService,
            isLocked: () => this._settings.get_boolean('widgets-locked'),
            onMoved: (id, x, y) => this._savePosition(id, x, y),
            getBackgroundActor: () => this._getPrimaryBackgroundActor(),
        };

        const spec = [
            ['widget-world-clocks', 'world-clocks', () => new WorldClocksWidget(commonOpts)],
            ['widget-weather', 'weather', () => new WeatherWidget(commonOpts)],
            ['widget-sun', 'sun', () => new SunWidget(commonOpts)],
            ['widget-clock', 'clock', () => new AnalogClockWidget(commonOpts)],
            ['widget-calendar', 'calendar', () => new CalendarWidget(commonOpts)],
        ];

        for (const [key, id, factory] of spec) {
            if (!this._settings.get_boolean(key))
                continue;
            try {
                const card = factory();
                this._widgets.set(id, card);
                this._layer.add_child(card.actor);
            } catch (e) {
                console.error(`macKali widgets: failed to build ${id}: ${e.message}`);
            }
        }
        this._layoutAll();
    }

    _layoutAll() {
        const defaults = this._defaultPositions();
        const saved = this._savedPositions();
        const m = Main.layoutManager.primaryMonitor ?? {x: 0, y: 0, width: 1920, height: 1080};
        const minY = m.y + (Main.panel.height || 24) + 8;

        for (const [id, card] of this._widgets) {
            const pair = Array.isArray(saved[id]) && saved[id].length === 2 ? saved[id] : defaults[id];
            if (!pair)
                continue;
            const x = Math.max(m.x + 8, Math.min(m.x + m.width - card.width - 8, Number(pair[0]) || 0));
            const y = Math.max(minY, Math.min(m.y + m.height - card.height - 8, Number(pair[1]) || minY));
            card.setPosition(x, y);
        }
    }

    destroy() {
        if (this._tickId)
            GLib.source_remove(this._tickId);
        if (this._wpTimer)
            GLib.source_remove(this._wpTimer);
        this._tickId = this._wpTimer = 0;

        for (const id of this._sigIds)
            this._settings.disconnect(id);
        this._sigIds = [];
        if (this._citiesId)
            this._settings.disconnect(this._citiesId);
        this._citiesId = 0;
        if (this._monitorsId)
            Main.layoutManager.disconnect(this._monitorsId);
        this._monitorsId = 0;

        for (const [s, id] of this._wpIds) {
            try {
                s.disconnect(id);
            } catch {}
        }
        this._wpIds = [];
        this._bgSettings = this._ifaceSettings = null;

        for (const w of this._widgets.values())
            w.destroy();
        this._widgets.clear();

        this._weatherService?.destroy();
        this._weatherService = null;

        this._layer?.destroy();
        this._layer = null;
    }
}
