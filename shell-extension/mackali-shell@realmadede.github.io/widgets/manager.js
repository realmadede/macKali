// Desktop Widgets manager: mounts macOS-style translucent widgets onto
// Main.layoutManager._backgroundGroup (strictly behind all app windows, right over
// the wallpaper), supports Left / Right / Center alignment, persists custom drag
// positions, and includes opt-in 2D gravity physics with collisions, throwing, and auto-sleep.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {WeatherService} from './weather.js';
import {
    AnalogClockWidget, CalendarWidget, NotesWidget, SunWidget, WeatherWidget, WorldClocksWidget,
    WidgetContextMenu,
    SQ_H, SQ_W, WIDE_H, WIDE_W, WIDGET_GAP,
} from './cards.js';

const REBUILD_KEYS = [
    'widget-world-clocks',
    'widget-weather',
    'widget-sun',
    'widget-clock',
    'widget-calendar',
    'widget-notes',
    'widgets-notes-size',
];

const PHYSICS_STEP_MS = 16; // ~60 fps while falling/bouncing; auto-sleeps at 0% CPU when settled
const BASE_GRAVITY = 650;   // px/s² at 1.0× (0.2× = 130 floaty moon, 2.5× = 1625 heavy)
const RESTITUTION_WALL = 0.34;
const RESTITUTION_PAIR = 0.25;
const FLOOR_FRICTION = 0.80;
const AIR_DRAG = 0.22;
const MAX_SPEED = 1800;
const DOCK_RESERVE = 86;

const DING_UUIDS = ['ding@rastersoft.com', 'gtk4-ding@smedius.gitlab.com'];
const DING_SCHEMAS = ['org.gnome.shell.extensions.ding', 'org.gnome.shell.extensions.gtk4-ding'];
const DING_CELL_WIDTH = {tiny: 84, small: 108, standard: 128, large: 156};
const DING_CELL_HEIGHT = {tiny: 84, small: 104, standard: 122, large: 148};

export class DesktopWidgets {
    constructor(settings, openPrefs = null) {
        this._settings = settings;
        this._contextMenu = new WidgetContextMenu(settings, openPrefs);
        this._widgets = new Map();
        this._bodies = new Map(); // id -> {x, y, vx, vy, w, h, mass, dragging}
        this._tickId = 0;
        this._physId = 0;
        this._lastPhysUs = 0;
        this._stillSec = 0;
        this._wpTimer = 0;
        this._savingPos = false;
        this._dingSettings = null;
        this._dingSigIds = [];
        this._extMgrId = 0;
        this._desktopPath = null;
        this._desktopMonitor = null;
        this._desktopMonitorId = 0;
        this._desktopCountCancel = null;
        this._desktopRefreshTimer = 0;
        this._desktopIconCount = 0;

        this._layer = new Clutter.Actor({
            name: 'mackali-desktop-widgets',
            reactive: false,
            layout_manager: new Clutter.FixedLayout(),
        });
        this._layer.add_constraint(new Clutter.BindConstraint({
            source: global.stage,
            coordinate: Clutter.BindCoordinate.SIZE,
        }));
        // Mount in global.window_group strictly above Meta.WindowType.DESKTOP windows
        // (such as Desktop Icons NG / DING) and strictly below all normal app windows,
        // so native Wayland pointer hit-testing reaches widgets for right-click & drag.
        global.window_group.add_child(this._layer);
        this._restackLayer();

        this._weatherService = new WeatherService(settings);

        this._sigIds = [
            ...REBUILD_KEYS
                .filter(key => settings.settings_schema?.has_key(key))
                .map(key => settings.connect(`changed::${key}`, () => {
                    this._clearSavedPositions();
                    this._rebuild(true);
                })),
            settings.connect('changed::widgets-positions', () => {
                if (!this._savingPos && !this._isGravity())
                    this._layoutAll(true);
            }),
            settings.connect('changed::widgets-alignment', () => this._onAlignmentChanged()),
            settings.connect('changed::widgets-reset-seq', () => this._onResetTriggered()),
            settings.connect('changed::widgets-gravity', () => this._onGravityToggled()),
            settings.connect('changed::widgets-gravity-strength', () => this._onGravityStrengthChanged()),
            settings.connect('changed::widgets-gravity-angle', () => this._onGravityAngleChanged()),
            settings.connect('changed::widgets-world-cities', () => {
                for (const w of this._widgets.values())
                    w.reloadCities?.();
            }),
        ];
        if (settings.settings_schema?.has_key('widgets-style')) {
            this._sigIds.push(settings.connect('changed::widgets-style', () => this._syncWidgetStyle(true)));
        }

        // Keep widget layer stacked right above DING desktop windows and below normal apps
        this._restackId = global.display.connect('restacked', () => this._restackLayer());
        this._wgChildAddedId = global.window_group.connect('child-added', (_g, child) => {
            if (child !== this._layer)
                this._restackLayer();
        });

        // macOS Sonoma/Tahoe focus-receding monochrome behavior
        this._focusWinId = global.display.connect('notify::focus-window', () => this._syncWidgetStyle(true));
        this._ovShowId = Main.overview.connect('showing', () => {
            this._contextMenu?.close();
            this._syncWidgetStyle(true);
        });
        this._ovHideId = Main.overview.connect('hidden', () => this._syncWidgetStyle(true));

        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => {
            const nextPrimary = Main.layoutManager.primaryIndex ?? 0;
            if (this._settings.get_string('widgets-monitor') === 'all' || nextPrimary !== this._primaryIdx) {
                this._rebuild();
                this._scheduleWallpaperRefresh();
                return;
            }
            this._scheduleWallpaperRefresh();
            if (this._isGravity())
                this._wakePhysics();
            else
                this._layoutAll(false);
        });

        // Keep blurred wallpaper slices fresh on Light/Dark or wallpaper changes
        this._bgSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._ifaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._wpIds = [
            [this._bgSettings, this._bgSettings.connect('changed::picture-uri', () => this._scheduleWallpaperRefresh())],
            [this._bgSettings, this._bgSettings.connect('changed::picture-uri-dark', () => this._scheduleWallpaperRefresh())],
            [this._ifaceSettings, this._ifaceSettings.connect('changed::color-scheme', () => this._scheduleWallpaperRefresh())],
        ];

        this._sensorProxy = null;
        this._sensorSigId = 0;
        this._sensorAngle = null;
        this._setupSensorProxy();
        this._setupDingWatcher();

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

    _isGravity() {
        return this._settings.get_boolean('widgets-gravity');
    }

    _gravityStrength() {
        const v = this._settings.get_double('widgets-gravity-strength');
        return Number.isFinite(v) ? Math.max(0.2, Math.min(2.5, v)) : 1.0;
    }

    _gravityAngle() {
        if (this._sensorAngle !== null)
            return this._sensorAngle;
        const raw = this._settings.get_int('widgets-gravity-angle');
        const norm = ((Math.round(raw / 90) * 90) % 360 + 360) % 360;
        return norm;
    }

    // Unit vector pointing in the direction widgets fall:
    // 0° = down (0, +1), 90° CW = left (-1, 0), 180° = up (0, -1), 270° CW = right (+1, 0)
    _gravityUnit() {
        switch (this._gravityAngle()) {
        case 90:
            return [-1, 0];
        case 180:
            return [0, -1];
        case 270:
            return [1, 0];
        default:
            return [0, 1];
        }
    }

    // Optional hardware accelerometer (iio-sensor-proxy) for 2-in-1 laptops; silently skipped if absent
    _setupSensorProxy() {
        try {
            Gio.DBusProxy.new_for_bus(
                Gio.BusType.SYSTEM,
                Gio.DBusProxyFlags.DO_NOT_AUTO_START,
                null,
                'net.hadess.SensorProxy',
                '/net/hadess/SensorProxy',
                'net.hadess.SensorProxy',
                null,
                (_obj, res) => {
                    try {
                        const proxy = Gio.DBusProxy.new_for_bus_finish(res);
                        if (!this._layer || !proxy.get_name_owner())
                            return;
                        const hasAccel = proxy.get_cached_property('HasAccelerometer')?.unpack();
                        if (!hasAccel)
                            return;
                        this._sensorProxy = proxy;
                        this._sensorSigId = proxy.connect('g-properties-changed', () => this._syncSensorOrientation());
                        proxy.call('ClaimAccelerometer', null, Gio.DBusCallFlags.NONE, -1, null, null);
                        this._syncSensorOrientation();
                    } catch {}
                },
            );
        } catch {}
    }

    _syncSensorOrientation() {
        if (!this._sensorProxy)
            return;
        const ori = this._sensorProxy.get_cached_property('AccelerometerOrientation')?.unpack();
        const map = {'normal': 0, 'left-up': 90, 'bottom-up': 180, 'right-up': 270};
        if (ori in map && map[ori] !== this._sensorAngle) {
            this._sensorAngle = map[ori];
            if (this._isGravity())
                this._wakePhysics();
        }
    }

    _targetMonitorIndices() {
        const mode = this._settings.get_string('widgets-monitor') || 'primary';
        const monitors = Main.layoutManager.monitors ?? [];
        if (mode === 'all' && monitors.length > 0)
            return monitors.map((_, i) => i);
        const primaryIdx = Main.layoutManager.primaryIndex ?? 0;
        return [primaryIdx];
    }

    _getBackgroundActor(idx = null) {
        const mIdx = idx ?? Main.layoutManager.primaryIndex ?? 0;
        const mgr = Main.layoutManager._bgManagers?.[mIdx];
        return mgr?.backgroundActor ?? null;
    }

    _scheduleWallpaperRefresh() {
        if (this._wpTimer)
            GLib.source_remove(this._wpTimer);
        // GNOME Shell's wallpaper crossfade lasts 1000ms (FADE_ANIMATION_TIME)
        this._wpTimer = GLib.timeout_add(GLib.PRIORITY_LOW, 1050, () => {
            this._wpTimer = 0;
            for (const w of this._widgets.values())
                w.refreshWallpaper?.();
            return GLib.SOURCE_REMOVE;
        });
    }

    // Read-only awareness of Desktop Icons NG (DING) so default widget layouts
    // leave room for occupied desktop icon columns without mutating DING settings.
    _isDingActive() {
        const mgr = Main.extensionManager;
        if (!mgr?.lookup)
            return false;
        for (const uuid of DING_UUIDS) {
            const ext = mgr.lookup(uuid);
            // ExtensionState: ACTIVE/ENABLED = 1, ACTIVATING = 7
            if (ext && (ext.state === 1 || ext.state === 7))
                return true;
        }
        return false;
    }

    _dingString(key, fallback) {
        try {
            const schema = this._dingSettings?.settings_schema;
            if (schema?.has_key(key))
                return this._dingSettings.get_string(key) || fallback;
        } catch {}
        return fallback;
    }

    _dingExtraIcons() {
        let extra = 0;
        const schema = this._dingSettings?.settings_schema;
        if (!schema)
            return extra;
        for (const key of ['show-home', 'show-trash']) {
            try {
                if (schema.has_key(key) && this._dingSettings.get_boolean(key))
                    extra++;
            } catch {}
        }
        return extra;
    }

    _setupDingWatcher() {
        try {
            const defaultSrc = Gio.SettingsSchemaSource.get_default();
            let foundSchema = null;
            for (const id of DING_SCHEMAS) {
                if (defaultSrc) {
                    foundSchema = defaultSrc.lookup(id, true);
                    if (foundSchema)
                        break;
                }
            }
            // Fallback for EGO-installed DING / gtk4-ding whose schema lives inside the extension dir
            if (!foundSchema && Main.extensionManager?.lookup) {
                for (const uuid of DING_UUIDS) {
                    const ext = Main.extensionManager.lookup(uuid);
                    const schemasDir = ext?.dir?.get_child('schemas');
                    if (schemasDir?.query_exists(null)) {
                        const extSrc = Gio.SettingsSchemaSource.new_from_directory(
                            schemasDir.get_path(), defaultSrc, false);
                        for (const id of DING_SCHEMAS) {
                            foundSchema = extSrc.lookup(id, false);
                            if (foundSchema)
                                break;
                        }
                        if (foundSchema)
                            break;
                    }
                }
            }
            if (foundSchema) {
                this._dingSettings = new Gio.Settings({settings_schema: foundSchema});
                for (const key of ['start-corner', 'icon-size', 'show-home', 'show-trash']) {
                    if (foundSchema.has_key(key)) {
                        this._dingSigIds.push(this._dingSettings.connect(`changed::${key}`, () => {
                            this._scheduleDesktopIconRefresh(true);
                        }));
                    }
                }
            }
        } catch {}

        try {
            if (Main.extensionManager?.connect) {
                this._extMgrId = Main.extensionManager.connect('extension-state-changed', (_mgr, ext) => {
                    if (ext?.uuid && DING_UUIDS.includes(ext.uuid))
                        this._scheduleDesktopIconRefresh(true);
                });
            }
        } catch {}

        const desktopPath = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP);
        if (desktopPath && desktopPath !== GLib.get_home_dir()) {
            this._desktopPath = desktopPath;
            try {
                const dir = Gio.File.new_for_path(desktopPath);
                this._desktopMonitor = dir.monitor_directory(Gio.FileMonitorFlags.NONE, null);
                this._desktopMonitorId = this._desktopMonitor.connect('changed', (_m, _f, _o, ev) => {
                    if (ev === Gio.FileMonitorEvent.CREATED ||
                        ev === Gio.FileMonitorEvent.DELETED ||
                        ev === Gio.FileMonitorEvent.MOVED_IN ||
                        ev === Gio.FileMonitorEvent.MOVED_OUT ||
                        ev === Gio.FileMonitorEvent.RENAMED) {
                        this._scheduleDesktopIconRefresh(false);
                    }
                });
            } catch {}
        }

        this._refreshDesktopIconCount(false);
    }

    _scheduleDesktopIconRefresh(forceRelayout = false) {
        if (this._desktopRefreshTimer)
            GLib.source_remove(this._desktopRefreshTimer);
        this._desktopRefreshTimer = GLib.timeout_add(GLib.PRIORITY_LOW, 180, () => {
            this._desktopRefreshTimer = 0;
            this._refreshDesktopIconCount(forceRelayout);
            return GLib.SOURCE_REMOVE;
        });
    }

    _applyDesktopIconCount(count, forceRelayout = false) {
        const changed = count !== this._desktopIconCount;
        this._desktopIconCount = count;
        if ((!changed && !forceRelayout) || !this._layer)
            return;
        if (this._isGravity())
            this._wakePhysics();
        else
            this._layoutAll(true);
    }

    _refreshDesktopIconCount(forceRelayout = false) {
        this._desktopCountCancel?.cancel();
        this._desktopCountCancel = new Gio.Cancellable();
        const cancel = this._desktopCountCancel;
        const extras = this._dingExtraIcons();

        if (!this._desktopPath || !this._isDingActive()) {
            this._applyDesktopIconCount(0, forceRelayout);
            return;
        }
        try {
            const dir = Gio.File.new_for_path(this._desktopPath);
            dir.enumerate_children_async(
                'standard::name,standard::is-hidden',
                Gio.FileQueryInfoFlags.NONE,
                GLib.PRIORITY_LOW,
                cancel,
                (d, res) => {
                    let enumerator;
                    try {
                        enumerator = d.enumerate_children_finish(res);
                    } catch {
                        if (!cancel.is_cancelled())
                            this._applyDesktopIconCount(extras, forceRelayout);
                        return;
                    }
                    let count = 0;
                    const nextBatch = () => {
                        if (cancel.is_cancelled()) {
                            enumerator.close_async(GLib.PRIORITY_LOW, null, () => {});
                            return;
                        }
                        enumerator.next_files_async(64, GLib.PRIORITY_LOW, cancel, (en, r) => {
                            let batch;
                            try {
                                batch = en.next_files_finish(r);
                            } catch {
                                en.close_async(GLib.PRIORITY_LOW, null, () => {});
                                if (!cancel.is_cancelled())
                                    this._applyDesktopIconCount(extras + count, forceRelayout);
                                return;
                            }
                            if (!batch || batch.length === 0) {
                                en.close_async(GLib.PRIORITY_LOW, null, () => {});
                                if (!cancel.is_cancelled())
                                    this._applyDesktopIconCount(extras + count, forceRelayout);
                                return;
                            }
                            for (const info of batch) {
                                const name = info.get_name();
                                if (!info.get_is_hidden() && name && !name.startsWith('.') && !name.endsWith('~'))
                                    count++;
                            }
                            nextBatch();
                        });
                    };
                    nextBatch();
                },
            );
        } catch {
            this._applyDesktopIconCount(extras, forceRelayout);
        }
    }

    _desktopIconInsets(m, isPrimary) {
        if (!isPrimary || !this._isDingActive() || this._desktopIconCount <= 0)
            return {left: 0, right: 0};
        const corner = this._dingString('start-corner', 'top-left');
        const sizeKey = this._dingString('icon-size', 'small');
        const cellW = DING_CELL_WIDTH[sizeKey] ?? 108;
        const cellH = DING_CELL_HEIGHT[sizeKey] ?? 104;
        const usableH = Math.max(cellH, m.height - (Main.panel.height || 24) - DOCK_RESERVE - 16);
        const rows = Math.max(1, Math.floor(usableH / cellH));
        const cols = Math.ceil(this._desktopIconCount / rows);
        const maxInset = Math.max(0, Math.round(m.width - (WIDE_W * 2 + WIDGET_GAP) - 48));
        const inset = Math.min(maxInset, cols * cellW + 12);
        if (corner.endsWith('left'))
            return {left: inset, right: 0};
        if (corner.endsWith('right'))
            return {left: 0, right: inset};
        return {left: 0, right: 0};
    }

    _restackLayer() {
        if (!this._layer || this._layer.get_parent() !== global.window_group)
            return;
        let anchor = Main.layoutManager._backgroundGroup;
        const children = global.window_group.get_children();
        for (const child of children) {
            if (child === this._layer)
                continue;
            const metaWin = child.meta_window ?? child.get_meta_window?.();
            if (metaWin && metaWin.window_type === Meta.WindowType.DESKTOP)
                anchor = child;
        }
        if (anchor && anchor.get_parent() === global.window_group) {
            const layerIdx = children.indexOf(this._layer);
            const anchorIdx = children.indexOf(anchor);
            if (layerIdx !== anchorIdx + 1)
                global.window_group.set_child_above_sibling(this._layer, anchor);
        } else if (children[0] !== this._layer) {
            global.window_group.set_child_at_index(this._layer, 0);
        }
    }

    _defaultPositions(monitor = null) {
        const m = monitor ?? Main.layoutManager.primaryMonitor ?? {x: 0, y: 0, width: 1920, height: 1080};
        const isPrimary = !monitor || monitor === Main.layoutManager.primaryMonitor;
        const compact = m.width <= 1440 || m.height <= 800;
        const topY = m.y + (isPrimary ? (Main.panel.height || 24) : 0) + (compact ? 18 : 28);
        const margin = compact
            ? Math.min(24, Math.max(14, Math.round(m.width * 0.018)))
            : Math.min(40, Math.max(20, Math.round(m.width * 0.025)));
        const insets = this._desktopIconInsets(m, isPrimary);
        const align = this._settings.get_string('widgets-alignment') || 'right';

        const minX = m.x + Math.max(8, insets.left);
        const maxRight = m.x + m.width - Math.max(8, insets.right);
        const maxBottom = m.y + m.height - (isPrimary ? DOCK_RESERVE : 16);
        const availW = Math.max(WIDE_W, maxRight - minX);
        const clampX = (x, w) => Math.max(minX, Math.min(Math.max(minX, maxRight - w), x));
        const clampY = (y, h) => Math.max(topY, Math.min(Math.max(topY, maxBottom - h), y));

        // Dynamic auto-packing grid: only enabled widgets consume slots so hiding
        // any widget never leaves an awkward gap or broken row.
        const notesMedium = this._settings.settings_schema?.has_key('widgets-notes-size') &&
            this._settings.get_string('widgets-notes-size') === 'medium';
        const catalog = [
            {id: 'world-clocks', key: 'widget-world-clocks', span: 2, w: WIDE_W, h: WIDE_H},
            {id: 'weather', key: 'widget-weather', span: 2, w: WIDE_W, h: WIDE_H},
            {id: 'sun', key: 'widget-sun', span: 1, w: SQ_W, h: SQ_H},
            {id: 'clock', key: 'widget-clock', span: 1, w: SQ_W, h: SQ_H},
            {id: 'calendar', key: 'widget-calendar', span: 1, w: SQ_W, h: SQ_H},
            {id: 'notes', key: 'widget-notes', span: notesMedium ? 2 : 1, w: notesMedium ? WIDE_W : SQ_W, h: notesMedium ? WIDE_H : SQ_H},
        ];
        const enabled = catalog.filter(item =>
            this._settings.settings_schema?.has_key(item.key) && this._settings.get_boolean(item.key));
        const wideCount = enabled.filter(item => item.span === 2).length;
        const sqCount = enabled.length - wideCount;

        // 2 wide -> 4-col grid (752px); 1 wide -> flush 2-col macOS sidebar (368px);
        // squares only -> compact 2-col block (or 1-col when just 1 square).
        let maxCols = wideCount >= 2 ? 4 : (wideCount === 1 ? 2 : (sqCount >= 2 ? 2 : 1));
        while (maxCols > 2 && (maxCols * SQ_W + (maxCols - 1) * WIDGET_GAP) > availW)
            maxCols -= 2;

        const rows = [];
        let curRow = [];
        let curCols = 0;
        for (const item of enabled) {
            if (curCols > 0 && curCols + item.span > maxCols) {
                rows.push({items: curRow, cols: curCols});
                curRow = [];
                curCols = 0;
            }
            curRow.push(item);
            curCols += item.span;
        }
        if (curRow.length > 0)
            rows.push({items: curRow, cols: curCols});

        const positions = {};
        const leftEdge = m.x + Math.max(margin, insets.left);
        const rightEdge = m.x + m.width - Math.max(margin, insets.right);

        for (let r = 0; r < rows.length; r++) {
            const {items, cols} = rows[r];
            const rowW = cols * SQ_W + (cols - 1) * WIDGET_GAP;
            const y = topY + r * (SQ_H + WIDGET_GAP);
            let startX;
            if (align === 'left') {
                startX = leftEdge;
            } else if (align === 'center') {
                startX = Math.max(minX, Math.min(maxRight - rowW, minX + Math.round((availW - rowW) / 2)));
            } else {
                startX = rightEdge - rowW;
            }

            let curX = startX;
            for (const item of items) {
                positions[item.id] = [clampX(curX, item.w), clampY(y, item.h)];
                curX += item.w + WIDGET_GAP;
            }
        }
        return positions;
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

    _clearSavedPositions() {
        this._savingPos = true;
        try {
            if (this._settings.get_string('widgets-positions') !== '{}')
                this._settings.set_string('widgets-positions', '{}');
        } finally {
            this._savingPos = false;
        }
    }

    _onAlignmentChanged() {
        this._clearSavedPositions();
        if (this._isGravity()) {
            this._layoutAll(false);
            this._initBodiesFromCards(true);
            this._wakePhysics();
        } else {
            this._layoutAll(true);
        }
    }

    _onResetTriggered() {
        this._clearSavedPositions();
        if (this._isGravity()) {
            // Re-drop widgets fresh from their aligned top grid
            this._stopPhysics();
            this._layoutAll(false);
            this._initBodiesFromCards(true);
            this._wakePhysics();
        } else {
            this._layoutAll(true);
        }
    }

    _onGravityToggled() {
        if (this._isGravity()) {
            this._initBodiesFromCards(true);
            this._wakePhysics();
        } else {
            this._stopPhysics();
            this._bodies.clear();
            this._layoutAll(true);
        }
    }

    _onGravityStrengthChanged() {
        if (!this._isGravity())
            return;
        // If already falling, new gravity applies immediately on the next frame;
        // if already settled, re-drop cleanly from the top grid so the new fall speed is obvious.
        const settled = !this._physId;
        if (settled) {
            this._layoutAll(false);
            this._initBodiesFromCards(true);
        }
        this._wakePhysics();
    }

    _onGravityAngleChanged() {
        this._sensorAngle = null;
        if (!this._isGravity())
            return;
        // Immediately pull widgets cleanly in the new 90-degree direction from wherever they sit
        const [ux, uy] = this._gravityUnit();
        for (const b of this._bodies.values()) {
            if (!b.dragging) {
                b.vx += ux * 20;
                b.vy += uy * 20;
            }
        }
        this._wakePhysics();
    }

    _shouldBeMonochrome() {
        const hasKey = this._settings.settings_schema?.has_key('widgets-style');
        const mode = hasKey ? (this._settings.get_string('widgets-style') || 'auto') : 'auto';
        if (mode === 'color')
            return false;
        if (mode === 'monochrome')
            return true;
        if (Main.overview.visible)
            return false;
        const win = global.display.focus_window;
        if (!win)
            return false;
        return win.window_type !== Meta.WindowType.DESKTOP && !win.is_skip_taskbar();
    }

    _syncWidgetStyle(animate = true) {
        const mono = this._shouldBeMonochrome();
        for (const w of this._widgets.values())
            w.setMonochrome?.(mono, animate);
    }

    _rebuild(animateReflow = false) {
        this._contextMenu?.close();
        this._stopPhysics();
        const prevCoords = new Map();
        if (animateReflow) {
            for (const [id, card] of this._widgets) {
                if (card?.actor)
                    prevCoords.set(id, [card.actor.x, card.actor.y]);
            }
        }
        for (const w of this._widgets.values())
            w.destroy();
        this._widgets.clear();
        this._bodies.clear();
        this._layer.destroy_all_children();

        const primaryIdx = Main.layoutManager.primaryIndex ?? 0;
        this._primaryIdx = primaryIdx;
        const indices = this._targetMonitorIndices();

        for (const monIdx of indices) {
            const commonOpts = {
                settings: this._settings,
                weatherService: this._weatherService,
                isLocked: () => this._settings.get_boolean('widgets-locked'),
                isGravity: () => this._isGravity(),
                onDragStart: keyId => this._onCardDragStart(keyId),
                onMoved: (keyId, x, y, vx, vy) => this._onCardMoved(keyId, x, y, vx, vy),
                onContextMenu: (card, x, y) => this._contextMenu?.open(card, x, y),
                getBackgroundActor: () => this._getBackgroundActor(monIdx),
                getMonitor: () => Main.layoutManager.monitors?.[monIdx] ?? Main.layoutManager.primaryMonitor,
            };

            const notesSize = this._settings.settings_schema?.has_key('widgets-notes-size')
                ? (this._settings.get_string('widgets-notes-size') || 'small')
                : 'small';
            const spec = [
                ['widget-world-clocks', 'world-clocks', opts => new WorldClocksWidget(opts)],
                ['widget-weather', 'weather', opts => new WeatherWidget(opts)],
                ['widget-sun', 'sun', opts => new SunWidget(opts)],
                ['widget-clock', 'clock', opts => new AnalogClockWidget(opts)],
                ['widget-calendar', 'calendar', opts => new CalendarWidget(opts)],
                ['widget-notes', 'notes', opts => new NotesWidget({...opts, size: notesSize})],
            ];

            for (const [key, baseId, factory] of spec) {
                if (!this._settings.settings_schema?.has_key(key) || !this._settings.get_boolean(key))
                    continue;
                const mapId = monIdx === primaryIdx ? baseId : `${monIdx}:${baseId}`;
                try {
                    const card = factory({...commonOpts, onDragStart: () => this._onCardDragStart(mapId),
                        onMoved: (_id, x, y, vx, vy) => this._onCardMoved(mapId, x, y, vx, vy)});
                    card._baseId = baseId;
                    card._monitorIdx = monIdx;
                    this._widgets.set(mapId, card);
                    this._layer.add_child(card.actor);
                } catch (e) {
                    console.error(`macKali widgets: failed to build ${mapId}: ${e.message}`);
                }
            }
        }
        this._restackLayer();
        if (animateReflow && prevCoords.size > 0 && !this._isGravity()) {
            for (const [id, card] of this._widgets) {
                const prev = prevCoords.get(id);
                if (prev)
                    card.setPosition(prev[0], prev[1], false);
            }
            this._layoutAll(true);
        } else {
            this._layoutAll(false);
        }
        this._syncWidgetStyle(false);
        if (this._isGravity()) {
            this._initBodiesFromCards(true);
            this._wakePhysics();
        }
    }

    _monitorForCard(card) {
        const monitors = Main.layoutManager.monitors ?? [];
        return monitors[card._monitorIdx] ?? Main.layoutManager.primaryMonitor ?? {x: 0, y: 0, width: 1920, height: 1080};
    }

    _layoutAll(animate = false) {
        const saved = this._savedPositions();
        const primaryIdx = Main.layoutManager.primaryIndex ?? 0;

        for (const [mapId, card] of this._widgets) {
            const m = this._monitorForCard(card);
            const defaults = this._defaultPositions(m);
            const baseId = card._baseId ?? mapId;
            const minY = m.y + (card._monitorIdx === primaryIdx ? (Main.panel.height || 24) : 0) + 8;
            const pair = Array.isArray(saved[mapId]) && saved[mapId].length === 2 ? saved[mapId] : defaults[baseId];
            if (!pair)
                continue;
            const x = Math.max(m.x + 8, Math.min(m.x + m.width - card.width - 8, Number(pair[0]) || 0));
            const y = Math.max(minY, Math.min(m.y + m.height - card.height - 8, Number(pair[1]) || minY));
            card.setPosition(x, y, animate);
        }
    }

    // -----------------------------------------------------------------------
    // 2D Gravity & Rigid-Body Collision Engine (auto-sleeps at 0% CPU)
    // -----------------------------------------------------------------------
    _initBodiesFromCards(nudge = false) {
        this._bodies.clear();
        let i = 0;
        for (const [id, card] of this._widgets) {
            // Very gentle horizontal variance so stacked cards settle naturally without flying apart
            const vx = nudge ? ((i % 2 === 0 ? -1 : 1) * (8 + (i * 5) % 16)) : 0;
            this._bodies.set(id, {
                id,
                card,
                x: card.actor.x,
                y: card.actor.y,
                vx,
                vy: 0,
                w: card.width,
                h: card.height,
                mass: card.width * card.height,
                dragging: false,
            });
            i++;
        }
    }

    _onCardDragStart(id) {
        if (!this._isGravity())
            return;
        const b = this._bodies.get(id);
        if (b) {
            b.dragging = true;
            b.vx = 0;
            b.vy = 0;
            this._wakePhysics();
        }
    }

    _resolveNonOverlapping(id, x, y) {
        const card = this._widgets.get(id);
        if (!card)
            return [x, y];
        const m = this._monitorForCard(card);
        const primaryIdx = Main.layoutManager.primaryIndex ?? 0;
        const minX = m.x + 8;
        const minY = m.y + (card._monitorIdx === primaryIdx ? (Main.panel.height || 24) : 0) + 8;
        const maxX = m.x + m.width - card.width - 8;
        const maxY = m.y + m.height - card.height - 8;
        const clamp = (cx, cy) => [
            Math.max(minX, Math.min(maxX, Math.round(cx / 8) * 8)),
            Math.max(minY, Math.min(maxY, Math.round(cy / 8) * 8)),
        ];

        const others = [];
        for (const [oid, ocard] of this._widgets) {
            if (oid === id || !ocard?.actor || ocard._monitorIdx !== card._monitorIdx)
                continue;
            others.push({x: ocard.actor.x, y: ocard.actor.y, w: ocard.width, h: ocard.height});
        }
        const overlapsAny = (cx, cy, pad = WIDGET_GAP) => {
            for (const o of others) {
                if (cx < o.x + o.w + pad && cx + card.width + pad > o.x &&
                    cy < o.y + o.h + pad && cy + card.height + pad > o.y)
                    return true;
            }
            return false;
        };

        let [nx, ny] = clamp(x, y);
        if (!overlapsAny(nx, ny, 4))
            return [nx, ny];

        // Push outward along nearest free slot (iterative depenetration, zero overlap)
        for (let iter = 0; iter < 12; iter++) {
            let moved = false;
            for (const o of others) {
                const ox = Math.min(nx + card.width, o.x + o.w) - Math.max(nx, o.x);
                const oy = Math.min(ny + card.height, o.y + o.h) - Math.max(ny, o.y);
                if (ox <= -WIDGET_GAP || oy <= -WIDGET_GAP)
                    continue;
                if (ox > -WIDGET_GAP && oy > -WIDGET_GAP && ox > 0 && oy > 0) {
                    const pushX = ox + WIDGET_GAP;
                    const pushY = oy + WIDGET_GAP;
                    if (pushX < pushY)
                        nx += (nx + card.width / 2 < o.x + o.w / 2) ? -pushX : pushX;
                    else
                        ny += (ny + card.height / 2 < o.y + o.h / 2) ? -pushY : pushY;
                    [nx, ny] = clamp(nx, ny);
                    moved = true;
                }
            }
            if (!moved)
                break;
        }
        if (!overlapsAny(nx, ny, 2))
            return [nx, ny];

        // Fallback: spiral search around target for nearest clean slot on monitor
        for (let r = 32; r <= 640; r += 32) {
            for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]]) {
                const [cx, cy] = clamp(x + dx, y + dy);
                if (!overlapsAny(cx, cy, WIDGET_GAP / 2))
                    return [cx, cy];
            }
        }
        return [nx, ny];
    }

    _onCardMoved(id, x, y, vx, vy) {
        if (this._isGravity()) {
            const b = this._bodies.get(id);
            if (b) {
                b.dragging = false;
                b.x = x;
                b.y = y;
                b.vx = vx;
                b.vy = vy;
                this._wakePhysics();
            }
        } else {
            const [fx, fy] = this._resolveNonOverlapping(id, x, y);
            const card = this._widgets.get(id);
            if (card && (Math.abs(fx - x) > 1 || Math.abs(fy - y) > 1))
                card.setPosition(fx, fy, true);
            this._savePosition(id, fx, fy);
        }
    }

    _wakePhysics() {
        this._stillSec = 0;
        if (this._physId || !this._isGravity() || this._bodies.size === 0)
            return;
        this._lastPhysUs = GLib.get_monotonic_time();
        this._physId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PHYSICS_STEP_MS, () => {
            if (!this._isGravity() || this._bodies.size === 0) {
                this._physId = 0;
                return GLib.SOURCE_REMOVE;
            }
            if (Main.sessionMode.isLocked) {
                this._lastPhysUs = GLib.get_monotonic_time();
                return GLib.SOURCE_CONTINUE;
            }
            const active = this._stepPhysics();
            if (!active) {
                this._physId = 0;
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _stopPhysics() {
        if (this._physId)
            GLib.source_remove(this._physId);
        this._physId = 0;
        this._stillSec = 0;
    }

    _stepPhysics() {
        const nowUs = GLib.get_monotonic_time();
        const dt = Math.min(0.032, Math.max(0.004, (nowUs - this._lastPhysUs) / 1e6));
        this._lastPhysUs = nowUs;

        const g = BASE_GRAVITY * this._gravityStrength();
        const [ux, uy] = this._gravityUnit();
        const gx = ux * g;
        const gy = uy * g;

        const list = [...this._bodies.values()];

        // 1. Record pre-step positions, integrate directional gravity, and sync dragged body
        for (const b of list) {
            b._px = b.x;
            b._py = b.y;
            if (b.dragging) {
                b.x = b.card.actor.x;
                b.y = b.card.actor.y;
                continue;
            }
            const damp = Math.max(0, 1 - AIR_DRAG * dt);
            b.vx = Math.min(MAX_SPEED, Math.max(-MAX_SPEED, (b.vx + gx * dt) * (ux === 0 ? damp : 1)));
            b.vy = Math.min(MAX_SPEED, Math.max(-MAX_SPEED, (b.vy + gy * dt) * (uy === 0 ? damp : 1)));
            b.x += b.vx * dt;
            b.y += b.vy * dt;
        }

        // 2. Pairwise AABB velocity impulses (single pass so energy strictly dissipates)
        for (let i = 0; i < list.length; i++) {
            const a = list[i];
            for (let j = i + 1; j < list.length; j++) {
                const b = list[j];
                if (a.card._monitorIdx !== b.card._monitorIdx)
                    continue;
                const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
                const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
                if (ox <= 0 || oy <= 0)
                    continue;

                const invA = a.dragging ? 0 : 1 / a.mass;
                const invB = b.dragging ? 0 : 1 / b.mass;
                const invSum = invA + invB;
                if (invSum === 0)
                    continue;

                if (oy < ox) {
                    // Normal ny points from A toward B (+1 if A is above B, -1 if A is below B)
                    const ny = (a.y + a.h / 2) < (b.y + b.h / 2) ? 1 : -1;
                    const rv = (b.vy - a.vy) * ny;
                    if (rv < 0) {
                        const e = Math.abs(rv) < 70 ? 0 : RESTITUTION_PAIR;
                        const imp = -(1 + e) * rv / invSum;
                        a.vy -= ny * imp * invA;
                        b.vy += ny * imp * invB;
                        // Damp relative sliding velocity when stacked
                        const relVx = b.vx - a.vx;
                        a.vx += relVx * 0.25 * (invA / invSum);
                        b.vx -= relVx * 0.25 * (invB / invSum);
                    }
                } else {
                    // Normal nx points from A toward B (+1 if A is left of B, -1 if A is right of B)
                    const nx = (a.x + a.w / 2) < (b.x + b.w / 2) ? 1 : -1;
                    const rv = (b.vx - a.vx) * nx;
                    if (rv < 0) {
                        const e = Math.abs(rv) < 70 ? 0 : RESTITUTION_PAIR;
                        const imp = -(1 + e) * rv / invSum;
                        a.vx -= nx * imp * invA;
                        b.vx += nx * imp * invB;
                    }
                }
            }
        }

        // 3. Positional depenetration + screen bounds (3 iterations for rock-solid stacking)
        for (let iter = 0; iter < 3; iter++) {
            for (let i = 0; i < list.length; i++) {
                const a = list[i];
                for (let j = i + 1; j < list.length; j++) {
                    const b = list[j];
                    if (a.card._monitorIdx !== b.card._monitorIdx)
                        continue;
                    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
                    const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
                    if (ox <= 0 || oy <= 0)
                        continue;

                    const invA = a.dragging ? 0 : 1 / a.mass;
                    const invB = b.dragging ? 0 : 1 / b.mass;
                    const invSum = invA + invB;
                    if (invSum === 0)
                        continue;

                    if (oy < ox) {
                        const ny = (a.y + a.h / 2) < (b.y + b.h / 2) ? 1 : -1;
                        a.y -= ny * oy * (invA / invSum);
                        b.y += ny * oy * (invB / invSum);
                    } else {
                        const nx = (a.x + a.w / 2) < (b.x + b.w / 2) ? 1 : -1;
                        a.x -= nx * ox * (invA / invSum);
                        b.x += nx * ox * (invB / invSum);
                    }
                }
            }

            // Screen walls & dock floor (per body's own monitor)
            const primaryIdx = Main.layoutManager.primaryIndex ?? 0;
            for (const b of list) {
                if (b.dragging)
                    continue;
                const bm = this._monitorForCard(b.card);
                const insets = this._desktopIconInsets(bm, b.card._monitorIdx === primaryIdx);
                let bMinX = bm.x + Math.max(8, insets.left);
                let bMaxX = bm.x + bm.width - Math.max(8, insets.right);
                if (bMaxX - bMinX < b.w) {
                    bMinX = bm.x + 8;
                    bMaxX = bm.x + bm.width - 8;
                }
                const bMinY = bm.y + (b.card._monitorIdx === primaryIdx ? (Main.panel.height || 24) : 0) + 8;
                const bFloorY = bm.y + bm.height - (b.card._monitorIdx === primaryIdx ? DOCK_RESERVE : 16);
                if (b.x < bMinX) {
                    b.x = bMinX;
                    if (b.vx < 0) {
                        b.vx = Math.abs(b.vx) < 75 ? 0 : -b.vx * RESTITUTION_WALL;
                        if (ux < 0) {
                            b.vy *= FLOOR_FRICTION;
                            if (Math.abs(b.vy) < 6)
                                b.vy = 0;
                        }
                    }
                } else if (b.x + b.w > bMaxX) {
                    b.x = bMaxX - b.w;
                    if (b.vx > 0) {
                        b.vx = b.vx < 75 ? 0 : -b.vx * RESTITUTION_WALL;
                        if (ux > 0) {
                            b.vy *= FLOOR_FRICTION;
                            if (Math.abs(b.vy) < 6)
                                b.vy = 0;
                        }
                    }
                }
                if (b.y < bMinY) {
                    b.y = bMinY;
                    if (b.vy < 0) {
                        b.vy = Math.abs(b.vy) < 75 ? 0 : -b.vy * RESTITUTION_WALL;
                        if (uy < 0) {
                            b.vx *= FLOOR_FRICTION;
                            if (Math.abs(b.vx) < 6)
                                b.vx = 0;
                        }
                    }
                } else if (b.y + b.h > bFloorY) {
                    b.y = bFloorY - b.h;
                    if (b.vy > 0) {
                        b.vy = b.vy < 75 ? 0 : -b.vy * RESTITUTION_WALL;
                        if (uy > 0) {
                            b.vx *= FLOOR_FRICTION;
                            if (Math.abs(b.vx) < 6)
                                b.vx = 0;
                        }
                    }
                }
            }
        }

        // 4. Apply positions, damp resting stack along gravity axis, & auto-sleep at 0% CPU
        let anyMoving = false;
        for (const b of list) {
            if (b.dragging) {
                anyMoving = true;
                continue;
            }
            const realVx = (b.x - b._px) / dt;
            const realVy = (b.y - b._py) / dt;
            const vAlong = b.vx * ux + b.vy * uy;
            const realAlong = realVx * ux + realVy * uy;
            if (vAlong > 0 && realAlong < vAlong * 0.35 && Math.abs(realAlong) < 12) {
                if (ux !== 0) {
                    b.vx = 0;
                    b.vy *= FLOOR_FRICTION;
                    if (Math.abs(b.vy) < 8)
                        b.vy = 0;
                } else {
                    b.vy = 0;
                    b.vx *= FLOOR_FRICTION;
                    if (Math.abs(b.vx) < 8)
                        b.vx = 0;
                }
            }
            b.card.setPosition(b.x, b.y, false);
            const vAfterAlong = b.vx * ux + b.vy * uy;
            const vPerp = ux !== 0 ? b.vy : b.vx;
            const realPerp = ux !== 0 ? realVy : realVx;
            const blockedRest = vAfterAlong === 0 && Math.abs(realAlong) < 4;
            if (!blockedRest || Math.abs(realPerp) > 10 || Math.abs(vPerp) > 8)
                anyMoving = true;
        }

        if (anyMoving) {
            this._stillSec = 0;
            return true;
        }
        this._stillSec += dt;
        return this._stillSec < 0.30;
    }

    destroy() {
        this._contextMenu?.destroy();
        this._contextMenu = null;
        if (this._restackId)
            global.display.disconnect(this._restackId);
        if (this._wgChildAddedId)
            global.window_group.disconnect(this._wgChildAddedId);
        this._restackId = this._wgChildAddedId = 0;
        if (this._focusWinId)
            global.display.disconnect(this._focusWinId);
        if (this._ovShowId)
            Main.overview.disconnect(this._ovShowId);
        if (this._ovHideId)
            Main.overview.disconnect(this._ovHideId);
        this._focusWinId = this._ovShowId = this._ovHideId = 0;

        this._stopPhysics();
        if (this._tickId)
            GLib.source_remove(this._tickId);
        if (this._wpTimer)
            GLib.source_remove(this._wpTimer);
        if (this._desktopRefreshTimer)
            GLib.source_remove(this._desktopRefreshTimer);
        this._tickId = this._wpTimer = this._desktopRefreshTimer = 0;

        this._desktopCountCancel?.cancel();
        this._desktopCountCancel = null;
        if (this._desktopMonitor) {
            if (this._desktopMonitorId)
                this._desktopMonitor.disconnect(this._desktopMonitorId);
            this._desktopMonitor.cancel();
            this._desktopMonitor = null;
            this._desktopMonitorId = 0;
        }
        if (this._dingSettings) {
            for (const id of this._dingSigIds) {
                try {
                    this._dingSettings.disconnect(id);
                } catch {}
            }
            this._dingSettings = null;
        }
        this._dingSigIds = [];
        if (this._extMgrId && Main.extensionManager) {
            try {
                Main.extensionManager.disconnect(this._extMgrId);
            } catch {}
        }
        this._extMgrId = 0;

        for (const id of this._sigIds)
            this._settings.disconnect(id);
        this._sigIds = [];
        if (this._monitorsId)
            Main.layoutManager.disconnect(this._monitorsId);
        this._monitorsId = 0;

        if (this._sensorProxy) {
            if (this._sensorSigId)
                this._sensorProxy.disconnect(this._sensorSigId);
            try {
                this._sensorProxy.call('ReleaseAccelerometer', null, Gio.DBusCallFlags.NONE, -1, null, null);
            } catch {}
            this._sensorProxy = null;
            this._sensorSigId = 0;
        }
        this._sensorAngle = null;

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
        this._bodies.clear();

        this._weatherService?.destroy();
        this._weatherService = null;

        this._layer?.destroy();
        this._layer = null;
    }
}
