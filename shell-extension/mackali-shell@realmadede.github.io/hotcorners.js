// macOS-style Hot Corners for macKali Shell
// Places 6x6px invisible reactive edge triggers at the 4 corners of the primary monitor.
// Default for all corners is 'none' (zero surprise behavior until configured in macKali Settings).
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {openNotesApp} from './notesStore.js';

const CORNER_SIZE = 6;
const DWELL_MS = 140;
const COOLDOWN_MS = 900;

const CORNERS = [
    {key: 'hot-corner-tl', rx: 0, ry: 0},
    {key: 'hot-corner-tr', rx: 1, ry: 0},
    {key: 'hot-corner-bl', rx: 0, ry: 1},
    {key: 'hot-corner-br', rx: 1, ry: 1},
];

function openSettingsApp() {
    const homeBin = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'mackali-settings']);
    const bin = GLib.file_test(homeBin, GLib.FileTest.IS_EXECUTABLE)
        ? homeBin
        : GLib.find_program_in_path('mackali-settings');
    if (bin) {
        try {
            Gio.Subprocess.new([bin], Gio.SubprocessFlags.NONE);
            return;
        } catch {}
    }
    try {
        Gio.DesktopAppInfo.new('io.github.realmadede.macKali.Settings.desktop')?.launch([], null);
    } catch {}
}

export class HotCorners {
    constructor(settings, onClipboard = null) {
        this._settings = settings;
        this._onClipboard = onClipboard;
        this._actors = new Map();
        this._dwellId = 0;
        this._lastFired = 0;
        this._sigIds = [];
        this._monId = Main.layoutManager.connect('monitors-changed', () => this._rebuild());
        for (const c of CORNERS) {
            if (settings.settings_schema.has_key(c.key)) {
                this._sigIds.push(settings.connect(`changed::${c.key}`, () => this._rebuild()));
            }
        }
        this._rebuild();
    }

    _clearActors() {
        if (this._dwellId) {
            GLib.source_remove(this._dwellId);
            this._dwellId = 0;
        }
        for (const actor of this._actors.values()) {
            try {
                Main.layoutManager.removeChrome(actor);
            } catch {}
            try {
                actor.destroy();
            } catch {}
        }
        this._actors.clear();
    }

    _rebuild() {
        this._clearActors();
        const mon = Main.layoutManager.primaryMonitor;
        if (!mon)
            return;

        for (const c of CORNERS) {
            if (!this._settings.settings_schema.has_key(c.key))
                continue;
            const action = this._settings.get_string(c.key) || 'none';
            if (action === 'none')
                continue;

            const x = c.rx === 0 ? mon.x : mon.x + mon.width - CORNER_SIZE;
            const y = c.ry === 0 ? mon.y : mon.y + mon.height - CORNER_SIZE;
            const trigger = new St.Widget({
                reactive: true,
                x,
                y,
                width: CORNER_SIZE,
                height: CORNER_SIZE,
            });
            trigger.connect('enter-event', () => {
                if (this._dwellId) {
                    GLib.source_remove(this._dwellId);
                    this._dwellId = 0;
                }
                this._dwellId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DWELL_MS, () => {
                    this._dwellId = 0;
                    const now = GLib.get_monotonic_time() / 1000;
                    if (now - this._lastFired >= COOLDOWN_MS) {
                        this._lastFired = now;
                        this._runAction(action);
                    }
                    return GLib.SOURCE_REMOVE;
                });
                return Clutter.EVENT_PROPAGATE;
            });
            trigger.connect('leave-event', () => {
                if (this._dwellId) {
                    GLib.source_remove(this._dwellId);
                    this._dwellId = 0;
                }
                return Clutter.EVENT_PROPAGATE;
            });
            Main.layoutManager.addChrome(trigger, {trackFullscreen: true});
            this._actors.set(c.key, trigger);
        }
    }

    _runAction(action) {
        if (Main.sessionMode.isLocked)
            return;
        switch (action) {
            case 'overview':
                Main.overview.toggle();
                break;
            case 'quick-note':
                openNotesApp(['--new']);
                break;
            case 'show-desktop': {
                const ws = global.workspace_manager?.get_active_workspace?.();
                const wins = (ws ? ws.list_windows() : []).filter(w =>
                    !w.is_skip_taskbar() &&
                    w.get_window_type() === Meta.WindowType.NORMAL);
                const anyVisible = wins.some(w => !w.minimized);
                for (const w of wins) {
                    if (anyVisible)
                        w.minimize();
                    else
                        w.unminimize();
                }
                break;
            }
            case 'clipboard':
                this._onClipboard?.();
                break;
            case 'lock':
                Main.screenShield?.lock?.(true);
                break;
            case 'settings':
                openSettingsApp();
                break;
            default:
                break;
        }
    }

    destroy() {
        this._clearActors();
        if (this._monId) {
            Main.layoutManager.disconnect(this._monId);
            this._monId = 0;
        }
        for (const id of this._sigIds)
            this._settings.disconnect(id);
        this._sigIds = [];
    }
}
