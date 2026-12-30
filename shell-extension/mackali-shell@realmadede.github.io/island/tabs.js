// Dynamic Island tabs: System, Clipboard, Files, Calendar and Focus.
// Each is an Activity (so it has an on/off key) that adds a tab to the island card; some also show
// in the pill (Copied flash, upcoming event, Focus on/off).
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {Activity} from './island.js';
import {
    createQuickNoteAsync,
    listNotesAsync,
    openNotesApp,
    trashNoteAsync,
} from '../notesStore.js';

const decoder = new TextDecoder();

function readTextAsync(path, cancellable = null) {
    return new Promise(resolve => {
        try {
            const file = Gio.File.new_for_path(path);
            file.load_contents_async(cancellable, (f, res) => {
                try {
                    const [ok, bytes] = f.load_contents_finish(res);
                    resolve(ok ? decoder.decode(bytes) : '');
                } catch {
                    resolve('');
                }
            });
        } catch {
            resolve('');
        }
    });
}

function enumerateNamesAsync(path, cancellable = null) {
    return new Promise(resolve => {
        try {
            const dir = Gio.File.new_for_path(path);
            dir.enumerate_children_async('standard::name', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, cancellable, (d, res) => {
                let enumerator;
                try {
                    enumerator = d.enumerate_children_finish(res);
                } catch {
                    resolve([]);
                    return;
                }
                const names = [];
                const nextBatch = () => {
                    enumerator.next_files_async(64, GLib.PRIORITY_LOW, cancellable, (en, r) => {
                        let batch;
                        try {
                            batch = en.next_files_finish(r);
                        } catch {
                            en.close_async(GLib.PRIORITY_LOW, null, () => {});
                            resolve(names);
                            return;
                        }
                        if (!batch || batch.length === 0) {
                            en.close_async(GLib.PRIORITY_LOW, null, () => {});
                            resolve(names);
                            return;
                        }
                        for (const info of batch)
                            names.push(info.get_name());
                        nextBatch();
                    });
                };
                nextBatch();
            });
        } catch {
            resolve([]);
        }
    });
}

function pathExistsAsync(path, cancellable = null) {
    return new Promise(resolve => {
        try {
            const file = Gio.File.new_for_path(path);
            file.query_info_async('standard::name', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, cancellable, (f, res) => {
                try {
                    f.query_info_finish(res);
                    resolve(true);
                } catch {
                    resolve(false);
                }
            });
        } catch {
            resolve(false);
        }
    });
}

function queryFsAsync(path, cancellable = null) {
    return new Promise(resolve => {
        try {
            const file = Gio.File.new_for_path(path);
            file.query_filesystem_info_async(
                'filesystem::size,filesystem::free,filesystem::used',
                GLib.PRIORITY_LOW,
                cancellable,
                (f, res) => {
                    try {
                        const info = f.query_filesystem_info_finish(res);
                        const total = info.get_attribute_uint64('filesystem::size');
                        const free = info.get_attribute_uint64('filesystem::free');
                        const used = info.has_attribute('filesystem::used')
                            ? info.get_attribute_uint64('filesystem::used')
                            : Math.max(0, total - free);
                        resolve({total, used, free});
                    } catch {
                        resolve({total: 0, used: 0, free: 0});
                    }
                },
            );
        } catch {
            resolve({total: 0, used: 0, free: 0});
        }
    });
}

function box(children, style = 'mackali-island-row', vertical = false) {
    const b = new St.BoxLayout({
        style_class: style,
        orientation: vertical ? Clutter.Orientation.VERTICAL : Clutter.Orientation.HORIZONTAL,
    });
    children.forEach(c => b.add_child(c));
    return b;
}

function label(text, style, ellipsize = false) {
    const l = new St.Label({text, style_class: style, y_align: Clutter.ActorAlign.CENTER});
    if (ellipsize) {
        // Long text: one line, cut with "…", starting at the left edge
        l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        l.x_expand = true;
        l.x_align = Clutter.ActorAlign.START;
    }
    return l;
}

function icon(name, style = 'mackali-island-icon') {
    return new St.Icon({icon_name: name, style_class: style, y_align: Clutter.ActorAlign.CENTER});
}

function spacer() {
    return new St.Widget({x_expand: true});
}

function textButton(text, callback, style = 'mackali-island-chip') {
    const b = new St.Button({style_class: style, label: text, can_focus: true});
    b.connect('clicked', () => callback());
    return b;
}

function emptyNote(text) {
    const l = label(text, 'mackali-island-subtitle mackali-island-empty');
    l.clutter_text.line_wrap = true;
    return l;
}

export function formatRate(bytesPerSecond) {
    const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
    let v = Math.max(0, bytesPerSecond), i = 0;
    while (v >= 1000 && i < units.length - 1) {
        v /= 1000;
        i++;
    }
    return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

// ---------------------------------------------------------------------------
// System: read straight from /proc and /sys, only while the tab is open
// ---------------------------------------------------------------------------
class SystemSampler {
    constructor() {
        this._last = null;
        this._procs = new Map();
        this._procTime = 0;
        this._wholeDisks = new Map();
        this.cpuHistory = [];
        this._gpuPath = undefined;
        this._fsInfo = {total: 0, used: 0, free: 0};
        this._fsTime = 0;
        this.cores = GLib.get_num_processors() || 1;
    }

    _parseCpuTimes(statText) {
        const first = (statText.split('\n')[0] || '').trim().split(/\s+/).slice(1, 9).map(Number);
        if (first.length < 5 || first.some(Number.isNaN))
            return {total: 0, idle: 0};
        const idle = first[3] + first[4];
        return {total: first.reduce((a, b) => a + b, 0), idle};
    }

    async _isWholeDiskAsync(name, cancellable) {
        if (!this._wholeDisks.has(name))
            this._wholeDisks.set(name, await pathExistsAsync(`/sys/block/${name}/device`, cancellable));
        return this._wholeDisks.get(name);
    }

    async _parseDiskSectorsAsync(diskText, cancellable) {
        let sectors = 0;
        for (const line of diskText.split('\n')) {
            const f = line.trim().split(/\s+/);
            if (f.length > 9 && await this._isWholeDiskAsync(f[2], cancellable))
                sectors += Number(f[5]) + Number(f[9]);
        }
        return sectors;
    }

    _parseNetBytes(netText) {
        let rx = 0, tx = 0;
        for (const line of netText.split('\n').slice(2)) {
            const [iface, rest] = line.split(':');
            if (!rest || iface.trim() === 'lo')
                continue;
            const f = rest.trim().split(/\s+/).map(Number);
            rx += f[0];
            tx += f[8];
        }
        return {rx, tx};
    }

    async _gpuBusyAsync(cancellable) {
        if (this._gpuPath === undefined) {
            this._gpuPath = null;
            for (let i = 0; i < 4; i++) {
                const path = `/sys/class/drm/card${i}/device/gpu_busy_percent`;
                if (await pathExistsAsync(path, cancellable)) {
                    this._gpuPath = path;
                    break;
                }
            }
        }
        if (!this._gpuPath)
            return null;
        const v = parseInt(await readTextAsync(this._gpuPath, cancellable), 10);
        return Number.isNaN(v) ? null : v;
    }

    async sampleAsync(cancellable) {
        const now = GLib.get_monotonic_time() / 1e6;
        const needFs = !this._fsTime || (now - this._fsTime >= 5);
        const [statText, diskText, netText, memText, gpu, fsInfo] = await Promise.all([
            readTextAsync('/proc/stat', cancellable),
            readTextAsync('/proc/diskstats', cancellable),
            readTextAsync('/proc/net/dev', cancellable),
            readTextAsync('/proc/meminfo', cancellable),
            this._gpuBusyAsync(cancellable),
            needFs ? queryFsAsync('/', cancellable) : Promise.resolve(this._fsInfo),
        ]);
        if (cancellable?.is_cancelled())
            return null;
        if (needFs && fsInfo && fsInfo.total > 0) {
            this._fsInfo = fsInfo;
            this._fsTime = now;
        }
        const cpu = this._parseCpuTimes(statText);
        const disk = await this._parseDiskSectorsAsync(diskText, cancellable);
        if (cancellable?.is_cancelled())
            return null;
        const net = this._parseNetBytes(netText);
        const mem = {};
        for (const m of memText.matchAll(/^(MemTotal|MemAvailable):\s+(\d+)/gm))
            mem[m[1]] = Number(m[2]) * 1024;

        const out = {
            memTotal: mem.MemTotal ?? 0,
            memUsed: (mem.MemTotal ?? 0) - (mem.MemAvailable ?? 0),
            diskTotal: this._fsInfo.total,
            diskUsed: this._fsInfo.used,
            diskFree: this._fsInfo.free,
            gpu,
            cpu: 0, disk: 0, rx: 0, tx: 0,
        };
        if (this._last) {
            const dt = Math.max(0.001, now - this._last.time);
            const dTotal = cpu.total - this._last.cpu.total;
            out.cpu = dTotal > 0 ? Math.round(100 * (1 - (cpu.idle - this._last.cpu.idle) / dTotal)) : 0;
            out.disk = (disk - this._last.disk) * 512 / dt;
            out.rx = (net.rx - this._last.net.rx) / dt;
            out.tx = (net.tx - this._last.net.tx) / dt;
            this.cpuHistory.push(out.cpu);
            if (this.cpuHistory.length > 60)
                this.cpuHistory.shift();
        }
        this._last = {time: now, cpu, disk, net};
        return out;
    }

    // Busiest programs by CPU since the last call, grouped by name (Chrome's many processes are one)
    async busiestAsync(count = 4, cancellable = null) {
        const now = GLib.get_monotonic_time() / 1e6;
        // Too soon after the last reading: the rate would be noise (and the baseline is kept)
        if (this._procTime && now - this._procTime < 0.5)
            return [];
        const dt = this._procTime ? now - this._procTime : 0;
        const pageSize = 4096;
        const seen = new Map();
        const groups = new Map();
        const names = await enumerateNamesAsync('/proc', cancellable);
        if (cancellable?.is_cancelled())
            return [];
        const pids = names.filter(name => /^\d+$/.test(name));
        for (let i = 0; i < pids.length; i += 32) {
            if (cancellable?.is_cancelled())
                return [];
            const batch = pids.slice(i, i + 32);
            const stats = await Promise.all(batch.map(pid => readTextAsync(`/proc/${pid}/stat`, cancellable)));
            for (let j = 0; j < batch.length; j++) {
                const pid = batch[j];
                const stat = stats[j];
                const close = stat.lastIndexOf(')');
                if (close < 0)
                    continue;
                const name = stat.slice(stat.indexOf('(') + 1, close);
                const f = stat.slice(close + 2).split(' ');
                if (f.length < 22)
                    continue;
                const ticks = Number(f[11]) + Number(f[12]);
                const rss = Number(f[21]) * pageSize;
                if (Number.isNaN(ticks) || Number.isNaN(rss))
                    continue;
                seen.set(pid, ticks);
                const prev = this._procs.get(pid);
                const g = groups.get(name) ?? {name, ticks: 0, rss: 0};
                g.ticks += prev === undefined ? 0 : Math.max(0, ticks - prev);
                g.rss += rss;
                groups.set(name, g);
            }
        }
        this._procs = seen;
        this._procTime = now;
        if (!dt)
            return [];
        return [...groups.values()]
            .map(g => ({name: g.name, cpu: (g.ticks / 100) / dt * 100 / this.cores, rss: g.rss}))
            .sort((a, b) => b.cpu - a.cpu || b.rss - a.rss)
            .slice(0, count);
    }
}

function tile(title, style = '') {
    const titleLabel = label(title, 'mackali-island-tile-title');
    const value = label('…', 'mackali-island-tile-value');
    const sub = label('', 'mackali-island-tile-sub');
    const t = box([titleLabel, value, sub], `mackali-island-tile ${style}`, true);
    t.x_expand = true;
    return {actor: t, title: titleLabel, value, sub};
}

function gb(bytes) {
    if (bytes >= 1e12)
        return `${(bytes / 1e12).toFixed(2)} TB`;
    return `${(bytes / 1e9).toFixed(1)} GB`;
}

export class SystemTab extends Activity {
    constructor() {
        super('island-system', 0);
        this.tab = {id: 'system', icon: 'utilities-system-monitor-symbolic', title: 'System',
            build: () => this._build(), close: () => this._close()};
    }

    _build() {
        this._sampler = new SystemSampler();
        const cpu = tile('CPU');
        const graph = new St.DrawingArea({style_class: 'mackali-island-graph', x_expand: true});
        graph.connect('repaint', area => this._drawGraph(area));
        cpu.actor.add_child(graph);
        const mem = tile('Memory');
        const bar = new St.Widget({style_class: 'mackali-island-level', x_expand: true});
        const fill = new St.Widget({style_class: 'mackali-island-level-fill'});
        bar.add_child(fill);
        mem.actor.add_child(bar);
        const gpu = tile('GPU');
        const disk = tile('Disk');
        disk.sub.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        const diskBar = new St.Widget({style_class: 'mackali-island-level', x_expand: true});
        const diskFill = new St.Widget({style_class: 'mackali-island-level-fill'});
        diskBar.add_child(diskFill);
        disk.actor.add_child(diskBar);
        const net = tile('Network');

        let memRatio = 0;
        let diskRatio = 0;
        const syncBar = (track, fillActor, ratio) => {
            if (track.mapped && track.width > 0)
                fillActor.width = Math.round(track.width * Math.max(0, Math.min(1, ratio)));
        };
        bar.connect('notify::width', () => syncBar(bar, fill, memRatio));
        diskBar.connect('notify::width', () => syncBar(diskBar, diskFill, diskRatio));

        const apps = box([], 'mackali-island-apps', true);
        const view = box([
            box([cpu.actor, mem.actor], 'mackali-island-tile-row'),
            box([gpu.actor, disk.actor, net.actor], 'mackali-island-tile-row'),
            box([label('Busiest apps', 'mackali-island-tile-title'), spacer(),
                label('CPU', 'mackali-island-tile-title mackali-island-col'),
                label('Memory', 'mackali-island-tile-title mackali-island-col')], 'mackali-island-row'),
            apps,
        ], 'mackali-island-system', true);

        let tick = 0;
        let busy = false;
        const cancel = new Gio.Cancellable();
        this._cancel = cancel;
        const sampler = this._sampler;
        sampler.busiestAsync(4, cancel).catch(() => {}); // baseline reading for the first update
        const update = async () => {
            if (busy || cancel.is_cancelled())
                return;
            busy = true;
            try {
                const s = await sampler.sampleAsync(cancel);
                if (!s || cancel.is_cancelled() || !view.get_stage())
                    return;
                const hist = sampler.cpuHistory;
                cpu.value.text = `${s.cpu}%`;
                if (hist.length) {
                    const avg = Math.round(hist.reduce((a, b) => a + b, 0) / hist.length);
                    cpu.sub.text = `Average ${avg}% · peak ${Math.max(...hist)}%`;
                }
                graph.queue_repaint();
                memRatio = s.memTotal ? s.memUsed / s.memTotal : 0;
                mem.value.text = gb(s.memUsed);
                mem.sub.text = `${Math.round(memRatio * 100)}% of ${gb(s.memTotal)}`;
                syncBar(bar, fill, memRatio);
                gpu.value.text = s.gpu === null ? '—' : `${s.gpu}%`;
                gpu.sub.text = s.gpu === null ? 'Not reported' : '';
                if (s.diskTotal > 0) {
                    diskRatio = Math.max(0, Math.min(1, s.diskUsed / s.diskTotal));
                    disk.title.text = s.disk >= 1024 ? `Disk · ${formatRate(s.disk)}` : 'Disk';
                    disk.value.text = gb(s.diskUsed);
                    disk.sub.text = `${Math.round(diskRatio * 100)}% · ${gb(s.diskFree)} free`;
                } else {
                    diskRatio = 0;
                    disk.title.text = 'Disk';
                    disk.value.text = formatRate(s.disk);
                    disk.sub.text = 'read + write';
                }
                syncBar(diskBar, diskFill, diskRatio);
                net.value.text = `↓ ${formatRate(s.rx)}`;
                net.sub.text = `↑ ${formatRate(s.tx)}`;
                // Processes are the costly part: every other second
                if (tick++ % 2 === 1) {
                    const rows = await sampler.busiestAsync(4, cancel);
                    if (cancel.is_cancelled() || !view.get_stage())
                        return;
                    if (rows.length) {
                        apps.destroy_all_children();
                        for (const r of rows) {
                            apps.add_child(box([
                                label(r.name, 'mackali-island-text', true), spacer(),
                                label(`${r.cpu.toFixed(1)}%`, 'mackali-island-subtitle mackali-island-col'),
                                label(gb(r.rss), 'mackali-island-subtitle mackali-island-col'),
                            ], 'mackali-island-row'));
                        }
                    }
                }
            } finally {
                busy = false;
            }
        };
        update();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
            update();
            return GLib.SOURCE_CONTINUE;
        });
        return view;
    }

    _drawGraph(area) {
        const hist = this._sampler?.cpuHistory ?? [];
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        if (hist.length > 1) {
            cr.setSourceRGBA(1, 1, 1, 0.75);
            cr.setLineWidth(1.5);
            hist.forEach((v, i) => {
                const x = (i / 59) * w;
                const y = h - 1 - (v / 100) * (h - 2);
                i === 0 ? cr.moveTo(x, y) : cr.lineTo(x, y);
            });
            cr.stroke();
        }
        cr.$dispose();
    }

    _close() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._cancel?.cancel();
        this._cancel = null;
        this._sampler = null;
    }

    stop() {
        this._close();
    }
}

// ---------------------------------------------------------------------------
// Clipboard: history in memory only (never written to disk), cleared when the screen locks.
// Copies that password managers mark as secret are skipped.
// ---------------------------------------------------------------------------
const SECRET_HINT = 'x-kde-passwordManagerHint';
const MAX_ITEM_CHARS = 100000;

// Shared in-memory clipboard history (never written to disk, cleared on screen lock).
// Owned by extension.js so both the Dynamic Island tab and the menu bar Clipboard dropdown
// read the exact same items with a single selection listener.
export class ClipboardStore {
    constructor(settings) {
        this._settings = settings;
        this.items = [];
        this._listeners = new Set();
        this._destroyed = false;
        const selection = global.display.get_selection();
        this._selectionId = selection.connect('owner-changed', (_sel, type, source) => {
            if (type !== Meta.SelectionType.SELECTION_CLIPBOARD || !source || Main.sessionMode.isLocked)
                return;
            const mimes = source.get_mimetypes();
            if (mimes.includes(SECRET_HINT))
                return;
            if (!mimes.some(m => m.startsWith('text/plain') || m === 'UTF8_STRING' || m === 'STRING'))
                return;
            St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_cb, text) => {
                if (!this._destroyed && !Main.sessionMode.isLocked)
                    this._add(text);
            });
        });
        this._modeId = Main.sessionMode.connect('updated', () => {
            if (Main.sessionMode.isLocked)
                this.clear();
        });
    }

    onAdded(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    }

    _add(text) {
        if (!text || !text.trim() || text.length > MAX_ITEM_CHARS)
            return;
        const limit = this._settings.get_int('island-clipboard-size') ?? 10;
        this.items = [text, ...this.items.filter(t => t !== text)].slice(0, limit);
        for (const fn of this._listeners)
            fn(text);
    }

    clear() {
        this.items = [];
    }

    destroy() {
        this._destroyed = true;
        if (this._selectionId)
            global.display.get_selection().disconnect(this._selectionId);
        if (this._modeId)
            Main.sessionMode.disconnect(this._modeId);
        this._selectionId = this._modeId = 0;
        this._listeners.clear();
        this.items = [];
    }
}

export class ClipboardActivity extends Activity {
    constructor(store = null, bindShortcut = true) {
        super('island-clipboard', 25);
        this._externalStore = store;
        this._store = store;
        this._bindShortcut = bindShortcut;
        this._unsub = null;
        this.tab = {id: 'clipboard', icon: 'edit-paste-symbolic', title: 'Clipboard',
            build: () => this._view(), close: () => {}};
    }

    get items() {
        return this._store?.items ?? [];
    }

    start() {
        if (!this._store)
            this._store = new ClipboardStore(this.island._settings);
        this._unsub = this._store.onAdded(() => this.island?.flash(this, 1200));
        if (this._bindShortcut) {
            try {
                Main.wm.removeKeybinding('island-clipboard-shortcut');
            } catch {}
            Main.wm.addKeybinding('island-clipboard-shortcut', this.island._settings,
                Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
                () => this.island?.openTab('clipboard'));
        }
    }

    stop() {
        this._unsub?.();
        this._unsub = null;
        if (this._bindShortcut) {
            try {
                Main.wm.removeKeybinding('island-clipboard-shortcut');
            } catch {}
        }
        if (!this._externalStore && this._store) {
            this._store.destroy();
            this._store = null;
        }
    }

    clear() {
        this._store?.clear();
    }

    compact() {
        return box([icon('edit-copy-symbolic'), label('Copied', 'mackali-island-text')]);
    }

    _view() {
        const list = box([], 'mackali-island-list', true);
        const fill = () => {
            list.destroy_all_children();
            if (this.items.length === 0) {
                list.add_child(emptyNote('Copy some text and it shows up here. Kept in memory only, cleared when the screen locks.'));
                return;
            }
            for (const text of this.items) {
                const preview = text.replace(/\s+/g, ' ').trim().slice(0, 120);
                const row = new St.Button({style_class: 'mackali-island-list-row', can_focus: true, x_expand: true});
                row.set_child(label(preview, 'mackali-island-text', true));
                row.connect('clicked', () => {
                    St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
                    this.island?.closeCard();
                });
                list.add_child(row);
            }
        };
        fill();
        return box([
            box([label('Clipboard', 'mackali-island-title'), spacer(),
                textButton('Clear', () => {
                    this.clear();
                    fill();
                })], 'mackali-island-row'),
            list,
        ], 'mackali-island-tab-body', true);
    }
}

// Standalone menu bar clipboard dropdown shown when Dynamic Island is off or its idle pill is hidden.
// Opens ONLY its own menu directly below the clipboard icon (never pulls down the Dynamic Island).
export const ClipboardMenuButton = GObject.registerClass(
class ClipboardMenuButton extends PanelMenu.Button {
    _init(settings, store = null, bindShortcut = true) {
        super._init(0.5, 'Clipboard', false);
        this._settings = settings;
        this._externalStore = store;
        this._store = store ?? new ClipboardStore(settings);
        this._bindShortcut = bindShortcut;
        this.add_style_class_name('mackali-clipboard-button cc-status-indicator');

        this.add_child(new St.Icon({
            icon_name: 'edit-paste-symbolic',
            fallback_icon_name: 'edit-copy-symbolic',
            style_class: 'system-status-icon mackali-clipboard-icon',
            icon_size: 14,
            y_align: Clutter.ActorAlign.CENTER,
        }));

        this._openId = this.menu.connect('open-state-changed', (_m, open) => {
            if (open)
                this._rebuildMenu();
        });
        if (this._bindShortcut) {
            try {
                Main.wm.removeKeybinding('island-clipboard-shortcut');
            } catch {}
            Main.wm.addKeybinding('island-clipboard-shortcut', this._settings,
                Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
                () => this.menu.toggle());
        }
        this._rebuildMenu();
    }

    get items() {
        return this._store?.items ?? [];
    }

    clear() {
        this._store?.clear();
        this._rebuildMenu();
    }

    _rebuildMenu() {
        this.menu.removeAll();
        if (this.items.length === 0) {
            const empty = new PopupMenu.PopupMenuItem('No copied text yet (cleared on lock)');
            empty.setSensitive(false);
            this.menu.addMenuItem(empty);
            return;
        }
        for (const text of this.items) {
            const preview = text.replace(/\s+/g, ' ').trim().slice(0, 72);
            const item = new PopupMenu.PopupMenuItem(preview);
            item.connect('activate', () => {
                St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
            });
            this.menu.addMenuItem(item);
        }
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const clearItem = new PopupMenu.PopupMenuItem('Clear Clipboard History');
        clearItem.connect('activate', () => this.clear());
        this.menu.addMenuItem(clearItem);
    }

    destroy() {
        if (this._openId)
            this.menu.disconnect(this._openId);
        this._openId = 0;
        if (this._bindShortcut) {
            try {
                Main.wm.removeKeybinding('island-clipboard-shortcut');
            } catch {}
        }
        if (!this._externalStore && this._store) {
            this._store.destroy();
            this._store = null;
        }
        super.destroy();
    }
});

// ---------------------------------------------------------------------------
// Files: recent files and the newest downloads. (GNOME does not let the shell receive file drags
// from Wayland apps, so a drop-on shelf is not possible; this is the useful part of one.)
// ---------------------------------------------------------------------------
function openUri(uri) {
    try {
        Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
    } catch (e) {
        console.error(`macKali island: cannot open ${uri}: ${e.message}`);
    }
}

function fileRow(file, info, onOpen) {
    const gicon = info?.get_symbolic_icon() ?? null;
    // Set one or the other: passing both at construction lets the empty one win
    const glyph = new St.Icon({style_class: 'mackali-island-icon', y_align: Clutter.ActorAlign.CENTER});
    if (gicon)
        glyph.gicon = gicon;
    else
        glyph.icon_name = 'text-x-generic-symbolic';
    const row = new St.Button({style_class: 'mackali-island-list-row', can_focus: true, x_expand: true});
    const content = box([glyph, label(info?.get_display_name() ?? file.get_basename(), 'mackali-island-text', true)], 'mackali-island-row');
    content.x_expand = true;
    row.set_child(content);
    row.connect('clicked', () => {
        openUri(file.get_uri());
        onOpen();
    });
    return row;
}

// The Downloads folder, also when user-dirs.dirs is missing (GLib then knows no Downloads folder)
function downloadsDir() {
    const path = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) ??
        GLib.build_filenamev([GLib.get_home_dir(), 'Downloads']);
    return GLib.file_test(path, GLib.FileTest.IS_DIR) && path !== GLib.get_home_dir() ? path : null;
}

const FILE_ATTRS = 'standard::display-name,standard::symbolic-icon,standard::is-hidden,standard::type,time::modified';

function unescapeXml(s) {
    return s
        .replace(/&amp;/g, '&')
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
}

export class FilesTab extends Activity {
    constructor() {
        super('island-files', 0);
        this._cancellable = null;
        this.tab = {id: 'files', icon: 'folder-symbolic', title: 'Files',
            build: () => this._view(), close: () => this._cancelLoad()};
    }

    _cancelLoad() {
        this._cancellable?.cancel();
        this._cancellable = null;
    }

    stop() {
        this._cancelLoad();
    }

    _queryInfoAsync(file, cancellable) {
        return new Promise((resolve, reject) => {
            file.query_info_async(FILE_ATTRS, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, cancellable, (f, res) => {
                try {
                    resolve(f.query_info_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    async _recentAsync(count, cancellable) {
        const xbelFile = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_data_dir(), 'recently-used.xbel']));
        let xbel = '';
        try {
            xbel = await new Promise((resolve, reject) => {
                xbelFile.load_contents_async(cancellable, (f, res) => {
                    try {
                        const [, bytes] = f.load_contents_finish(res);
                        resolve(decoder.decode(bytes));
                    } catch (e) {
                        reject(e);
                    }
                });
            });
        } catch {
            return [];
        }
        if (cancellable.is_cancelled())
            return [];
        const out = [];
        for (const m of xbel.matchAll(/<bookmark\b([^>]*)>/g)) {
            const href = m[1].match(/href="([^"]+)"/)?.[1];
            const when = m[1].match(/(?:visited|modified)="([^"]+)"/)?.[1];
            if (href?.startsWith('file://'))
                out.push({uri: unescapeXml(href), when: Date.parse(when ?? '') || 0});
        }
        out.sort((a, b) => b.when - a.when);
        const files = [];
        for (const {uri} of out.slice(0, 24)) {
            if (cancellable.is_cancelled())
                return files;
            const file = Gio.File.new_for_uri(uri);
            try {
                const info = await this._queryInfoAsync(file, cancellable);
                if (info.get_file_type() === Gio.FileType.REGULAR)
                    files.push([file, info]);
            } catch {
                continue;
            }
            if (files.length >= count)
                break;
        }
        return files;
    }

    async _downloadsAsync(count, cancellable) {
        const path = downloadsDir();
        if (!path)
            return [];
        const dir = Gio.File.new_for_path(path);
        const files = [];
        try {
            const enumerator = await new Promise((resolve, reject) => {
                dir.enumerate_children_async(FILE_ATTRS, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, cancellable, (d, res) => {
                    try {
                        resolve(d.enumerate_children_finish(res));
                    } catch (e) {
                        reject(e);
                    }
                });
            });
            while (!cancellable.is_cancelled()) {
                const infos = await new Promise((resolve, reject) => {
                    enumerator.next_files_async(32, GLib.PRIORITY_LOW, cancellable, (e, res) => {
                        try {
                            resolve(e.next_files_finish(res));
                        } catch (err) {
                            reject(err);
                        }
                    });
                });
                if (!infos || infos.length === 0)
                    break;
                for (const info of infos) {
                    const name = info.get_name();
                    if (info.get_is_hidden() || /\.(part|crdownload|tmp)$/.test(name))
                        continue;
                    files.push([dir.get_child(name), info]);
                }
            }
            enumerator.close_async(GLib.PRIORITY_LOW, null, null);
        } catch {
            return [];
        }
        const mtime = i => i.get_modification_date_time()?.to_unix() ?? 0;
        return files.sort((a, b) => mtime(b[1]) - mtime(a[1])).slice(0, count);
    }

    _view() {
        this._cancelLoad();
        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;
        const close = () => this.island?.closeCard();
        const section = (title, files, empty) => {
            const col = box([label(title, 'mackali-island-tile-title')], 'mackali-island-list', true);
            if (files.length === 0)
                col.add_child(emptyNote(empty));
            for (const [file, info] of files)
                col.add_child(fileRow(file, info, close));
            return col;
        };
        const root = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'mackali-island-tab-body',
        });
        root.add_child(emptyNote('Loading files…'));
        root.connect('destroy', () => cancellable.cancel());

        Promise.all([this._recentAsync(5, cancellable), this._downloadsAsync(4, cancellable)]).then(([recent, downloads]) => {
            if (cancellable.is_cancelled() || !root.get_stage())
                return;
            root.destroy_all_children();
            root.add_child(section('Recent', recent, 'Files you open show up here.'));
            root.add_child(section('Downloads', downloads, 'Nothing downloaded yet.'));
            const downloadsPath = downloadsDir();
            const findBin = names => {
                for (const name of names) {
                    const local = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', name]);
                    if (GLib.file_test(local, GLib.FileTest.IS_EXECUTABLE))
                        return local;
                    const found = GLib.find_program_in_path(name);
                    if (found)
                        return found;
                }
                return null;
            };
            const launch = (argv, labelName) => {
                try {
                    Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
                } catch (e) {
                    console.error(`macKali island: cannot launch ${labelName}: ${e.message}`);
                }
            };
            const rqsProg = findBin(['rquickshare']);
            const lsProg = findBin(['localsend', 'localsend_app']);
            const footer = [];
            if (rqsProg) {
                footer.push(textButton('Quick Share', () => {
                    launch([rqsProg], 'rquickshare');
                    close();
                }));
            }
            if (lsProg) {
                footer.push(textButton('LocalSend', () => {
                    launch([lsProg], 'localsend');
                    close();
                }));
            }
            if (!rqsProg && !lsProg) {
                footer.push(textButton('File Sharing', () => {
                    const settingsProg = findBin(['mackali-settings']);
                    if (settingsProg)
                        launch([settingsProg, '--page', 'general'], 'mackali-settings');
                    close();
                }));
            }
            footer.push(spacer());
            footer.push(textButton('Open Downloads', () => {
                if (downloadsPath)
                    openUri(Gio.File.new_for_path(downloadsPath).get_uri());
                close();
            }));
            root.add_child(box(footer, 'mackali-island-row'));
        }).catch(() => {});
        return root;
    }
}

// ---------------------------------------------------------------------------
// Calendar: interactive mini month grid + local reminders (stored in GSettings)
// + GNOME's synced Online Accounts / Evolution events when configured.
// The pill flashes an upcoming synced event from 10 minutes before until 2 minutes after.
// ---------------------------------------------------------------------------
const SOON_MS = 10 * 60 * 1000;
const STARTED_MS = 2 * 60 * 1000;
const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function hhmm(date) {
    return GLib.DateTime.new_from_unix_local(Math.floor(date.getTime() / 1000)).format('%H:%M');
}

function isAllDay(ev) {
    return ev.date.getHours() === 0 && ev.date.getMinutes() === 0 && ev.end - ev.date >= 24 * 3600 * 1000 - 60000;
}

function dateKey(year, month0, day) {
    return `${year}-${String(month0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isoWeekNumber(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

export class CalendarActivity extends Activity {
    constructor() {
        super('island-calendar', 55);
        this._next = null;
        this._reminders = {};
        const now = new Date();
        this._viewYear = now.getFullYear();
        this._viewMonth = now.getMonth();
        this._selectedKey = dateKey(now.getFullYear(), now.getMonth(), now.getDate());
        this.tab = {id: 'calendar', icon: 'x-office-calendar-symbolic', title: 'Calendar',
            build: () => this._view(), close: () => {}};
        this.expanded = () => this._view();
    }

    _loadReminders() {
        try {
            const raw = this.island?._settings?.get_string('island-calendar-reminders') || '{}';
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
            return {};
        }
    }

    _saveReminders() {
        try {
            this.island?._settings?.set_string('island-calendar-reminders', JSON.stringify(this._reminders));
        } catch (e) {
            console.warn(`macKali calendar: could not save reminders: ${e.message}`);
        }
    }

    get _source() {
        return Main.panel.statusArea.dateMenu?._eventSource ?? null;
    }

    start() {
        this._boundSource = this._source;
        this._sourceId = this._boundSource?.connect('changed', () => this._check()) ?? 0;
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, () => {
            this._check();
            return GLib.SOURCE_CONTINUE;
        });
        this._check();
    }

    stop() {
        if (this._sourceId && this._boundSource) {
            try {
                this._boundSource.disconnect(this._sourceId);
            } catch {}
        }
        if (this._timer)
            GLib.source_remove(this._timer);
        this._sourceId = this._timer = 0;
        this._boundSource = null;
        this._next = null;
    }

    _events(from, to) {
        try {
            return this._source?.getEvents(from, to) ?? [];
        } catch {
            return [];
        }
    }

    _check() {
        const now = Date.now();
        const soon = this._events(new Date(now - STARTED_MS), new Date(now + SOON_MS))
            .find(ev => !isAllDay(ev) && ev.date.getTime() > now - STARTED_MS && ev.date.getTime() <= now + SOON_MS);
        if (soon !== this._next) {
            this._next = soon ?? null;
            this.changed();
        } else if (this._next) {
            this.island?.refresh(this);
        }
    }

    isActive() {
        return Boolean(this._next);
    }

    compact() {
        const ev = this._next;
        const mins = Math.round((ev.date.getTime() - Date.now()) / 60000);
        const when = mins > 0 ? `in ${mins} min` : 'now';
        return box([
            icon('x-office-calendar-symbolic', 'mackali-island-icon mackali-island-warn'),
            label(ev.summary || 'Event', 'mackali-island-text', true),
            label(when, 'mackali-island-subtitle'),
        ]);
    }

    _selectedDateObj() {
        const [y, m, d] = this._selectedKey.split('-').map(Number);
        return new Date(y, (m || 1) - 1, d || 1);
    }

    _hasCalendarApp() {
        return Boolean(GLib.find_program_in_path('gnome-calendar'));
    }

    _addReminder(text) {
        const clean = text.trim();
        if (!clean)
            return;
        this._reminders[this._selectedKey] ??= [];
        this._reminders[this._selectedKey].push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            text: clean,
            done: false,
        });
        this._saveReminders();
    }

    _toggleReminder(key, id) {
        const items = this._reminders[key];
        if (!items)
            return;
        const item = items.find(r => r.id === id);
        if (item) {
            item.done = !item.done;
            this._saveReminders();
        }
    }

    _deleteReminder(key, id) {
        const items = this._reminders[key];
        if (!items)
            return;
        const next = items.filter(r => r.id !== id);
        if (next.length > 0)
            this._reminders[key] = next;
        else
            delete this._reminders[key];
        this._saveReminders();
    }

    _view() {
        this._reminders = this._loadReminders();
        const root = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'mackali-island-tab-body',
        });

        const rebuild = () => {
            this.island?.releaseKeyboard();
            root.destroy_all_children();
            const now = new Date();
            const todayKey = dateKey(now.getFullYear(), now.getMonth(), now.getDate());
            const week = isoWeekNumber(now);
            const todaySummary = `${DAY_SHORT[now.getDay()]}, ${MONTH_SHORT[now.getMonth()]} ${now.getDate()} · W${week}`;

            // Top header: Today summary + Today jump + optional Open Calendar
            const topRow = box([
                label(todaySummary, 'mackali-island-title'),
                spacer(),
            ], 'mackali-island-row');
            const isCurrentMonth = this._viewYear === now.getFullYear() && this._viewMonth === now.getMonth();
            if (!isCurrentMonth || this._selectedKey !== todayKey) {
                topRow.add_child(textButton('Today', () => {
                    this._viewYear = now.getFullYear();
                    this._viewMonth = now.getMonth();
                    this._selectedKey = todayKey;
                    rebuild();
                }));
            }
            if (this._hasCalendarApp()) {
                topRow.add_child(textButton('Open', () => {
                    try {
                        const app = Shell.AppSystem.get_default().lookup_app('org.gnome.Calendar.desktop');
                        if (app)
                            app.activate();
                        else
                            Gio.Subprocess.new(['gnome-calendar'], Gio.SubprocessFlags.NONE);
                    } catch {}
                    this.island?.closeCard();
                }));
            }
            root.add_child(topRow);

            // Month navigation bar
            const prevBtn = new St.Button({
                style_class: 'mackali-cal-nav',
                child: new St.Icon({icon_name: 'go-previous-symbolic', icon_size: 14}),
                can_focus: true,
            });
            prevBtn.connect('clicked', () => {
                if (this._viewMonth === 0) {
                    this._viewMonth = 11;
                    this._viewYear -= 1;
                } else {
                    this._viewMonth -= 1;
                }
                rebuild();
            });
            const nextBtn = new St.Button({
                style_class: 'mackali-cal-nav',
                child: new St.Icon({icon_name: 'go-next-symbolic', icon_size: 14}),
                can_focus: true,
            });
            nextBtn.connect('clicked', () => {
                if (this._viewMonth === 11) {
                    this._viewMonth = 0;
                    this._viewYear += 1;
                } else {
                    this._viewMonth += 1;
                }
                rebuild();
            });
            const monthLbl = label(`${MONTH_NAMES[this._viewMonth]} ${this._viewYear}`, 'mackali-cal-month');
            monthLbl.x_expand = true;
            monthLbl.x_align = Clutter.ActorAlign.CENTER;
            root.add_child(box([prevBtn, monthLbl, nextBtn], 'mackali-cal-header'));

            // Collect event dates in the viewed month for dot indicators
            const monthStart = new Date(this._viewYear, this._viewMonth, 1);
            const monthEnd = new Date(this._viewYear, this._viewMonth + 1, 1);
            const eventDays = new Set();
            if (this._source?.hasCalendars) {
                for (const ev of this._events(monthStart, monthEnd)) {
                    const d = ev.date;
                    eventDays.add(dateKey(d.getFullYear(), d.getMonth(), d.getDate()));
                }
            }

            // Homogeneous 7-column grid so S M T W T F S and every week align pixel-perfectly
            const gridLayout = new Clutter.GridLayout({
                column_homogeneous: true,
                column_spacing: 4,
                row_spacing: 3,
            });
            const calGrid = new St.Widget({
                style_class: 'mackali-cal-grid',
                x_expand: true,
                x_align: Clutter.ActorAlign.FILL,
                layout_manager: gridLayout,
            });
            ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach((d, col) => {
                const l = label(d, 'mackali-cal-dow');
                l.x_expand = true;
                l.x_align = Clutter.ActorAlign.CENTER;
                gridLayout.attach(l, col, 0, 1, 1);
            });

            const firstDow = monthStart.getDay();
            const daysInMonth = new Date(this._viewYear, this._viewMonth + 1, 0).getDate();
            let dayNum = 1;
            const totalWeeks = Math.ceil((firstDow + daysInMonth) / 7);
            for (let w = 0; w < totalWeeks; w++) {
                for (let col = 0; col < 7; col++) {
                    if ((w === 0 && col < firstDow) || dayNum > daysInMonth)
                        continue;
                    const dVal = dayNum;
                    const key = dateKey(this._viewYear, this._viewMonth, dVal);
                    const hasDot = Boolean(this._reminders[key]?.length) || eventDays.has(key);
                    const isToday = key === todayKey;
                    const isSel = key === this._selectedKey;
                    const isWknd = col === 0 || col === 6;

                    const cellCol = new St.BoxLayout({
                        orientation: Clutter.Orientation.VERTICAL,
                        x_align: Clutter.ActorAlign.CENTER,
                        y_align: Clutter.ActorAlign.CENTER,
                        style_class: 'mackali-cal-cell-inner',
                    });
                    const numLbl = label(String(dVal), `mackali-cal-day-num${isWknd && !isToday && !isSel ? ' mackali-cal-wknd' : ''}`);
                    numLbl.x_align = Clutter.ActorAlign.CENTER;
                    cellCol.add_child(numLbl);
                    const dot = new St.Widget({
                        style_class: `mackali-cal-dot${hasDot ? ' mackali-cal-dot-on' : ''}`,
                        x_align: Clutter.ActorAlign.CENTER,
                    });
                    cellCol.add_child(dot);

                    let btnClass = 'mackali-cal-day';
                    if (isToday)
                        btnClass += ' mackali-cal-today';
                    else if (isSel)
                        btnClass += ' mackali-cal-selected';
                    const btn = new St.Button({
                        style_class: btnClass,
                        child: cellCol,
                        x_expand: true,
                        x_align: Clutter.ActorAlign.FILL,
                        can_focus: true,
                    });
                    btn.connect('clicked', () => {
                        this._selectedKey = key;
                        rebuild();
                    });
                    gridLayout.attach(btn, col, w + 1, 1, 1);
                    dayNum++;
                }
            }
            root.add_child(calGrid);

            root.add_child(new St.Widget({style_class: 'mackali-island-separator mackali-cal-sep'}));

            // Selected day agenda (synced GNOME Calendar events + local reminders)
            const selDate = this._selectedDateObj();
            const selLabel = this._selectedKey === todayKey
                ? 'Today'
                : `${DAY_SHORT[selDate.getDay()]}, ${MONTH_SHORT[selDate.getMonth()]} ${selDate.getDate()}`;
            const agendaList = box([label(selLabel, 'mackali-island-tile-title')], 'mackali-cal-agenda', true);

            const dayStart = new Date(selDate.getFullYear(), selDate.getMonth(), selDate.getDate());
            const dayEnd = new Date(selDate.getFullYear(), selDate.getMonth(), selDate.getDate() + 1);
            const synced = this._source?.hasCalendars ? this._events(dayStart, dayEnd) : [];
            const localItems = this._reminders[this._selectedKey] ?? [];

            for (const ev of synced.slice(0, 4)) {
                agendaList.add_child(box([
                    label(isAllDay(ev) ? 'All day' : hhmm(ev.date), 'mackali-cal-time'),
                    label(ev.summary || 'Event', 'mackali-island-text', true),
                ], 'mackali-island-list-row'));
            }

            for (const r of localItems.slice(0, 5)) {
                const checkBtn = new St.Button({
                    style_class: 'mackali-cal-check',
                    child: new St.Icon({
                        icon_name: r.done ? 'object-select-symbolic' : 'radio-symbolic',
                        icon_size: 13,
                        style_class: r.done ? 'mackali-island-ok' : 'mackali-island-subtitle',
                    }),
                    can_focus: true,
                });
                checkBtn.connect('clicked', () => {
                    this._toggleReminder(this._selectedKey, r.id);
                    rebuild();
                });

                const txt = label(r.text, `mackali-island-text${r.done ? ' mackali-cal-done' : ''}`, true);
                const delBtn = new St.Button({
                    style_class: 'mackali-cal-del',
                    child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12}),
                    can_focus: true,
                });
                delBtn.connect('clicked', () => {
                    this._deleteReminder(this._selectedKey, r.id);
                    rebuild();
                });
                agendaList.add_child(box([checkBtn, txt, delBtn], 'mackali-island-list-row'));
            }

            if (synced.length === 0 && localItems.length === 0)
                agendaList.add_child(emptyNote('No events or reminders for this day.'));

            root.add_child(agendaList);

            // Quick local reminder input (acquires Wayland popup key grab on click so typing always works)
            const entry = new St.Entry({
                style_class: 'mackali-cal-entry',
                hint_text: `Add reminder for ${selLabel}…`,
                x_expand: true,
                can_focus: true,
                reactive: true,
            });
            entry.connect('button-press-event', () => {
                this.island?.acquireKeyboard(entry);
                return Clutter.EVENT_PROPAGATE;
            });
            const submit = () => {
                const val = entry.get_text();
                this.island?.releaseKeyboard();
                if (!val.trim())
                    return;
                this._addReminder(val);
                rebuild();
            };
            entry.clutter_text.connect('activate', submit);
            const addBtn = new St.Button({
                style_class: 'mackali-island-chip',
                child: new St.Icon({icon_name: 'list-add-symbolic', icon_size: 14}),
                can_focus: true,
            });
            addBtn.connect('clicked', submit);
            root.add_child(box([entry, addBtn], 'mackali-island-row'));
        };

        rebuild();
        return root;
    }
}

// ---------------------------------------------------------------------------
// Notes: unified with macKali Notes & Desktop Notes Widget (~/.local/share/macKali/notes/*.md).
// Uses async Gio.File via notesStore.js; migrates any legacy GSettings island-notes-items once.
// ---------------------------------------------------------------------------
export class NotesTab extends Activity {
    constructor() {
        super('island-notes', 0);
        this._notes = [];
        this._cancel = null;
        this._migrated = false;
        this.tab = {id: 'notes', icon: 'document-edit-symbolic', title: 'Notes',
            build: () => this._view(), close: () => {}};
    }

    stop() {
        if (this._cancel)
            this._cancel.cancel();
        this._cancel = null;
    }

    _migrateLegacyOnce(onDone) {
        if (this._migrated) {
            onDone();
            return;
        }
        this._migrated = true;
        let legacy = [];
        try {
            const raw = this.island?._settings?.get_string('island-notes-items') || '[]';
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed))
                legacy = parsed.filter(x => x && typeof x.text === 'string' && x.text.trim());
        } catch {}
        if (legacy.length === 0) {
            onDone();
            return;
        }
        try {
            this.island?._settings?.set_string('island-notes-items', '[]');
        } catch {}
        let left = legacy.length;
        for (const item of legacy.reverse()) {
            createQuickNoteAsync(item.text, this._cancel, () => {
                left -= 1;
                if (left <= 0)
                    onDone();
            });
        }
    }

    _view() {
        if (this._cancel)
            this._cancel.cancel();
        this._cancel = new Gio.Cancellable();
        const cancel = this._cancel;

        const root = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'mackali-island-tab-body',
        });
        let copiedId = null;
        let copyTimer = 0;

        const reload = () => {
            listNotesAsync(cancel, notes => {
                if (cancel.is_cancelled() || !root.get_stage())
                    return;
                this._notes = notes;
                rebuild();
            });
        };

        const rebuild = () => {
            this.island?.releaseKeyboard();
            root.destroy_all_children();
            const head = box([
                label('Notes', 'mackali-island-title'),
                spacer(),
                textButton('Open Notes', () => {
                    this.island?.collapse?.();
                    openNotesApp([]);
                }),
            ], 'mackali-island-row');
            root.add_child(head);

            const entry = new St.Entry({
                style_class: 'mackali-cal-entry',
                hint_text: 'Jot a quick note, IP, or command…',
                x_expand: true,
                can_focus: true,
                reactive: true,
            });
            entry.connect('button-press-event', () => {
                this.island?.acquireKeyboard(entry);
                return Clutter.EVENT_PROPAGATE;
            });
            const submit = () => {
                const val = entry.get_text();
                this.island?.releaseKeyboard();
                if (!val.trim())
                    return;
                entry.set_text('');
                createQuickNoteAsync(val, cancel, () => reload());
            };
            entry.clutter_text.connect('activate', submit);
            const addBtn = new St.Button({
                style_class: 'mackali-island-chip',
                child: new St.Icon({icon_name: 'list-add-symbolic', icon_size: 14}),
                can_focus: true,
            });
            addBtn.connect('clicked', submit);
            root.add_child(box([entry, addBtn], 'mackali-island-row'));

            const list = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                style_class: 'mackali-island-list',
            });
            if (this._notes.length === 0) {
                list.add_child(emptyNote('Synced with macKali Notes & Desktop Widget. Click any note to copy.'));
            } else {
                for (const note of this._notes.slice(0, 6)) {
                    const isCopied = copiedId === note.fileName;
                    const copyPayload = note.body.trim()
                        ? (note.title.trim() ? `${note.title.trim()}\n${note.body.trim()}` : note.body.trim())
                        : note.displayTitle;
                    const copyBtn = new St.Button({
                        style_class: 'mackali-notes-copy',
                        x_expand: true,
                        x_align: Clutter.ActorAlign.FILL,
                        can_focus: true,
                        child: box([
                            label(note.displayTitle, 'mackali-island-text', true),
                            label(isCopied ? 'Copied' : 'Copy', isCopied ? 'mackali-notes-copied' : 'mackali-notes-hint'),
                        ], 'mackali-notes-inner'),
                    });
                    copyBtn.connect('clicked', () => {
                        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, copyPayload);
                        copiedId = note.fileName;
                        if (copyTimer)
                            GLib.source_remove(copyTimer);
                        copyTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => {
                            copyTimer = 0;
                            copiedId = null;
                            if (root.get_stage())
                                rebuild();
                            return GLib.SOURCE_REMOVE;
                        });
                        rebuild();
                    });
                    const openBtn = new St.Button({
                        style_class: 'mackali-cal-del',
                        child: new St.Icon({icon_name: 'document-edit-symbolic', icon_size: 12}),
                        can_focus: true,
                    });
                    openBtn.connect('clicked', () => {
                        this.island?.collapse?.();
                        openNotesApp(['--open', note.fileName]);
                    });
                    const delBtn = new St.Button({
                        style_class: 'mackali-cal-del',
                        child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12}),
                        can_focus: true,
                    });
                    delBtn.connect('clicked', () => {
                        trashNoteAsync(note, cancel, () => reload());
                    });
                    list.add_child(box([copyBtn, openBtn, delBtn], 'mackali-island-list-row'));
                }
            }
            root.add_child(list);
        };

        root.connect('destroy', () => {
            cancel.cancel();
            if (copyTimer)
                GLib.source_remove(copyTimer);
            copyTimer = 0;
        });

        rebuild();
        this._migrateLegacyOnce(() => reload());
        return root;
    }
}

// ---------------------------------------------------------------------------
// Focus: GNOME's Do Not Disturb (the same switch as Control Center's Focus). The pill flashes a
// moon when it changes; the island's home has the switch.
// ---------------------------------------------------------------------------
export class FocusActivity extends Activity {
    constructor() {
        super('island-focus', 0);
        this.homeSection = () => this._section();
    }

    start() {
        this._notif = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        this._notifId = this._notif.connect('changed::show-banners', () => this.island?.flash(this, 1500));
    }

    stop() {
        if (this._notifId)
            this._notif.disconnect(this._notifId);
        this._notifId = 0;
        this._notif = null;
    }

    get on() {
        return this._notif ? !this._notif.get_boolean('show-banners') : false;
    }

    compact() {
        return box([
            icon('weather-clear-night-symbolic', 'mackali-island-icon mackali-island-focus'),
            label(this.on ? 'Focus on' : 'Focus off', 'mackali-island-text'),
        ]);
    }

    _section() {
        const chip = textButton(this.on ? 'On' : 'Off', () => {
            this._notif.set_boolean('show-banners', this.on);
            chip.label = this.on ? 'On' : 'Off';
            chip.checked = this.on;
        });
        chip.toggle_mode = false;
        chip.checked = this.on;
        return box([
            icon('weather-clear-night-symbolic', 'mackali-island-icon mackali-island-focus'),
            label('Focus', 'mackali-island-title'),
            label('Silences notification banners', 'mackali-island-subtitle'),
            spacer(), chip,
        ], 'mackali-island-card-row');
    }
}
