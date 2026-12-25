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

const decoder = new TextDecoder();

function readText(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? decoder.decode(bytes) : '';
    } catch {
        return '';
    }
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
        this.cores = (readText('/proc/stat').match(/^cpu\d+ /gm) ?? []).length || 1;
    }

    _cpuTimes() {
        const f = readText('/proc/stat').split('\n')[0].trim().split(/\s+/).slice(1, 9).map(Number);
        const idle = f[3] + f[4];
        return {total: f.reduce((a, b) => a + b, 0), idle};
    }

    _isWholeDisk(name) {
        if (!this._wholeDisks.has(name))
            this._wholeDisks.set(name, GLib.file_test(`/sys/block/${name}/device`, GLib.FileTest.EXISTS));
        return this._wholeDisks.get(name);
    }

    _diskSectors() {
        let sectors = 0;
        for (const line of readText('/proc/diskstats').split('\n')) {
            const f = line.trim().split(/\s+/);
            if (f.length > 9 && this._isWholeDisk(f[2]))
                sectors += Number(f[5]) + Number(f[9]);
        }
        return sectors;
    }

    _netBytes() {
        let rx = 0, tx = 0;
        for (const line of readText('/proc/net/dev').split('\n').slice(2)) {
            const [iface, rest] = line.split(':');
            if (!rest || iface.trim() === 'lo')
                continue;
            const f = rest.trim().split(/\s+/).map(Number);
            rx += f[0];
            tx += f[8];
        }
        return {rx, tx};
    }

    _gpuBusy() {
        if (this._gpuPath === undefined) {
            this._gpuPath = null;
            for (let i = 0; i < 4; i++) {
                const path = `/sys/class/drm/card${i}/device/gpu_busy_percent`;
                if (GLib.file_test(path, GLib.FileTest.EXISTS)) {
                    this._gpuPath = path;
                    break;
                }
            }
        }
        if (!this._gpuPath)
            return null;
        const v = parseInt(readText(this._gpuPath), 10);
        return Number.isNaN(v) ? null : v;
    }

    sample() {
        const now = GLib.get_monotonic_time() / 1e6;
        const cpu = this._cpuTimes();
        const disk = this._diskSectors();
        const net = this._netBytes();
        const mem = {};
        for (const m of readText('/proc/meminfo').matchAll(/^(MemTotal|MemAvailable):\s+(\d+)/gm))
            mem[m[1]] = Number(m[2]) * 1024;

        const out = {
            memTotal: mem.MemTotal ?? 0,
            memUsed: (mem.MemTotal ?? 0) - (mem.MemAvailable ?? 0),
            gpu: this._gpuBusy(),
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
    busiest(count = 4) {
        const now = GLib.get_monotonic_time() / 1e6;
        // Too soon after the last reading: the rate would be noise (and the baseline is kept)
        if (this._procTime && now - this._procTime < 0.5)
            return [];
        const dt = this._procTime ? now - this._procTime : 0;
        const pageSize = 4096;
        const seen = new Map();
        const groups = new Map();
        let dir;
        try {
            dir = Gio.File.new_for_path('/proc').enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        } catch {
            return [];
        }
        let info;
        while ((info = dir.next_file(null))) {
            const pid = info.get_name();
            if (!/^\d+$/.test(pid))
                continue;
            const stat = readText(`/proc/${pid}/stat`);
            const close = stat.lastIndexOf(')');
            if (close < 0)
                continue;
            const name = stat.slice(stat.indexOf('(') + 1, close);
            const f = stat.slice(close + 2).split(' ');
            const ticks = Number(f[11]) + Number(f[12]);
            const rss = Number(f[21]) * pageSize;
            seen.set(pid, ticks);
            const prev = this._procs.get(pid);
            const g = groups.get(name) ?? {name, ticks: 0, rss: 0};
            g.ticks += prev === undefined ? 0 : ticks - prev;
            g.rss += rss;
            groups.set(name, g);
        }
        dir.close(null);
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
    const value = label('…', 'mackali-island-tile-value');
    const sub = label('', 'mackali-island-tile-sub');
    const t = box([label(title, 'mackali-island-tile-title'), value, sub], `mackali-island-tile ${style}`, true);
    t.x_expand = true;
    return {actor: t, value, sub};
}

function gb(bytes) {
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
        const net = tile('Network');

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
        this._sampler.busiest(); // first reading, so the list can show after one second
        const update = () => {
            const s = this._sampler.sample();
            const hist = this._sampler.cpuHistory;
            cpu.value.text = `${s.cpu}%`;
            if (hist.length) {
                const avg = Math.round(hist.reduce((a, b) => a + b, 0) / hist.length);
                cpu.sub.text = `Average ${avg}% · peak ${Math.max(...hist)}%`;
            }
            graph.queue_repaint();
            const ratio = s.memTotal ? s.memUsed / s.memTotal : 0;
            mem.value.text = gb(s.memUsed);
            mem.sub.text = `${Math.round(ratio * 100)}% of ${gb(s.memTotal)}`;
            if (bar.mapped && bar.width > 0)
                fill.width = Math.round(bar.width * ratio);
            gpu.value.text = s.gpu === null ? '—' : `${s.gpu}%`;
            gpu.sub.text = s.gpu === null ? 'Not reported' : '';
            disk.value.text = formatRate(s.disk);
            disk.sub.text = 'read + write';
            net.value.text = `↓ ${formatRate(s.rx)}`;
            net.sub.text = `↑ ${formatRate(s.tx)}`;
            // Processes are the costly part: every other second
            if (tick++ % 2 === 1) {
                const rows = this._sampler.busiest();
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
            return GLib.SOURCE_CONTINUE;
        };
        update();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, update);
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

export class ClipboardActivity extends Activity {
    constructor() {
        super('island-clipboard', 25);
        this.items = [];
        this.tab = {id: 'clipboard', icon: 'edit-paste-symbolic', title: 'Clipboard',
            build: () => this._view(), close: () => {}};
    }

    start() {
        const selection = global.display.get_selection();
        this._selectionId = selection.connect('owner-changed', (_sel, type, source) => {
            if (type !== Meta.SelectionType.SELECTION_CLIPBOARD || !source)
                return;
            const mimes = source.get_mimetypes();
            if (mimes.includes(SECRET_HINT))
                return;
            if (!mimes.some(m => m.startsWith('text/plain') || m === 'UTF8_STRING' || m === 'STRING'))
                return;
            St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_cb, text) => this._add(text));
        });
        this._modeId = Main.sessionMode.connect('updated', () => {
            if (Main.sessionMode.isLocked)
                this.clear();
        });
        try {
            Main.wm.removeKeybinding('island-clipboard-shortcut');
        } catch {}
        Main.wm.addKeybinding('island-clipboard-shortcut', this.island._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this.island?.openTab('clipboard'));
    }

    stop() {
        if (this._selectionId)
            global.display.get_selection().disconnect(this._selectionId);
        if (this._modeId)
            Main.sessionMode.disconnect(this._modeId);
        this._selectionId = this._modeId = 0;
        Main.wm.removeKeybinding('island-clipboard-shortcut');
        this.clear();
    }

    _add(text) {
        if (!text || !text.trim() || text.length > MAX_ITEM_CHARS)
            return;
        const limit = this.island?._settings.get_int('island-clipboard-size') ?? 10;
        this.items = [text, ...this.items.filter(t => t !== text)].slice(0, limit);
        this.island?.flash(this, 1200);
    }

    clear() {
        this.items = [];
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

// Lightweight menu bar clipboard trigger used when Dynamic Island is enabled
// with "Show when idle" turned off, so clipboard history stays one click away.
export const ClipboardLauncherButton = GObject.registerClass(
class ClipboardLauncherButton extends PanelMenu.Button {
    _init(onActivate) {
        super._init(0.5, 'Clipboard', true);
        this._onActivate = onActivate;
        this.add_style_class_name('mackali-clipboard-button cc-status-indicator');
        this.add_child(new St.Icon({
            icon_name: 'edit-paste-symbolic',
            fallback_icon_name: 'edit-copy-symbolic',
            style_class: 'system-status-icon mackali-clipboard-icon',
            icon_size: 14,
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this.connect('button-press-event', () => {
            this._onActivate?.();
            return Clutter.EVENT_STOP;
        });
    }
});

// Standalone menu bar clipboard menu when Dynamic Island is disabled but clipboard history is on.
// Shares the same privacy rules: memory-only, skips password manager secrets, clears on lock.
export const ClipboardMenuButton = GObject.registerClass(
class ClipboardMenuButton extends PanelMenu.Button {
    _init(settings) {
        super._init(0.5, 'Clipboard', false);
        this._settings = settings;
        this.items = [];
        this.add_style_class_name('mackali-clipboard-button cc-status-indicator');

        this.add_child(new St.Icon({
            icon_name: 'edit-paste-symbolic',
            fallback_icon_name: 'edit-copy-symbolic',
            style_class: 'system-status-icon mackali-clipboard-icon',
            icon_size: 14,
            y_align: Clutter.ActorAlign.CENTER,
        }));

        const selection = global.display.get_selection();
        this._selectionId = selection.connect('owner-changed', (_sel, type, source) => {
            if (type !== Meta.SelectionType.SELECTION_CLIPBOARD || !source)
                return;
            const mimes = source.get_mimetypes();
            if (mimes.includes(SECRET_HINT))
                return;
            if (!mimes.some(m => m.startsWith('text/plain') || m === 'UTF8_STRING' || m === 'STRING'))
                return;
            St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_cb, text) => this._add(text));
        });
        this._modeId = Main.sessionMode.connect('updated', () => {
            if (Main.sessionMode.isLocked)
                this.clear();
        });
        this._openId = this.menu.connect('open-state-changed', (_m, open) => {
            if (open)
                this._rebuildMenu();
        });
        try {
            Main.wm.removeKeybinding('island-clipboard-shortcut');
        } catch {}
        Main.wm.addKeybinding('island-clipboard-shortcut', this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this.menu.toggle());
        this._rebuildMenu();
    }

    _add(text) {
        if (!text || !text.trim() || text.length > MAX_ITEM_CHARS)
            return;
        const limit = this._settings.get_int('island-clipboard-size') ?? 10;
        this.items = [text, ...this.items.filter(t => t !== text)].slice(0, limit);
    }

    clear() {
        this.items = [];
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
        if (this._selectionId)
            global.display.get_selection().disconnect(this._selectionId);
        if (this._modeId)
            Main.sessionMode.disconnect(this._modeId);
        if (this._openId)
            this.menu.disconnect(this._openId);
        this._selectionId = this._modeId = this._openId = 0;
        Main.wm.removeKeybinding('island-clipboard-shortcut');
        this.items = [];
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

export class FilesTab extends Activity {
    constructor() {
        super('island-files', 0);
        this.tab = {id: 'files', icon: 'folder-symbolic', title: 'Files',
            build: () => this._view(), close: () => {}};
    }

    _recent(count) {
        const xbel = readText(GLib.build_filenamev([GLib.get_user_data_dir(), 'recently-used.xbel']));
        const out = [];
        for (const m of xbel.matchAll(/<bookmark\b([^>]*)>/g)) {
            const href = m[1].match(/href="([^"]+)"/)?.[1];
            const when = m[1].match(/(?:visited|modified)="([^"]+)"/)?.[1];
            if (href?.startsWith('file://'))
                out.push({uri: href.replace(/&amp;/g, '&'), when: Date.parse(when ?? '') || 0});
        }
        out.sort((a, b) => b.when - a.when);
        const files = [];
        for (const {uri} of out) {
            const file = Gio.File.new_for_uri(uri);
            try {
                const info = file.query_info(FILE_ATTRS, Gio.FileQueryInfoFlags.NONE, null);
                if (info.get_file_type() === Gio.FileType.REGULAR)
                    files.push([file, info]);
            } catch {
                continue; // deleted since
            }
            if (files.length >= count)
                break;
        }
        return files;
    }

    _downloads(count) {
        const path = downloadsDir();
        if (!path)
            return [];
        const dir = Gio.File.new_for_path(path);
        const files = [];
        try {
            const e = dir.enumerate_children(FILE_ATTRS, Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = e.next_file(null))) {
                const name = info.get_name();
                if (info.get_is_hidden() || /\.(part|crdownload|tmp)$/.test(name))
                    continue;
                files.push([dir.get_child(name), info]);
            }
            e.close(null);
        } catch {
            return [];
        }
        const mtime = i => i.get_modification_date_time()?.to_unix() ?? 0;
        return files.sort((a, b) => mtime(b[1]) - mtime(a[1])).slice(0, count);
    }

    _view() {
        const close = () => this.island?.closeCard();
        const section = (title, files, empty) => {
            const col = box([label(title, 'mackali-island-tile-title')], 'mackali-island-list', true);
            if (files.length === 0)
                col.add_child(emptyNote(empty));
            for (const [file, info] of files)
                col.add_child(fileRow(file, info, close));
            return col;
        };
        const downloads = downloadsDir();
        return box([
            section('Recent', this._recent(5), 'Files you open show up here.'),
            section('Downloads', this._downloads(4), 'Nothing downloaded yet.'),
            box([spacer(), textButton('Open Downloads', () => {
                if (downloads)
                    openUri(Gio.File.new_for_path(downloads).get_uri());
                close();
            })], 'mackali-island-row'),
        ], 'mackali-island-tab-body', true);
    }
}

// ---------------------------------------------------------------------------
// Calendar: GNOME's own event source (the clock menu's), so no second calendar client.
// The pill shows an event from 10 minutes before it starts until 2 minutes after.
// ---------------------------------------------------------------------------
const SOON_MS = 10 * 60 * 1000;
const STARTED_MS = 2 * 60 * 1000;

function hhmm(date) {
    return GLib.DateTime.new_from_unix_local(Math.floor(date.getTime() / 1000)).format('%H:%M');
}

function isAllDay(ev) {
    return ev.date.getHours() === 0 && ev.date.getMinutes() === 0 && ev.end - ev.date >= 24 * 3600 * 1000 - 60000;
}

export class CalendarActivity extends Activity {
    constructor() {
        super('island-calendar', 55);
        this._next = null;
        this.tab = {id: 'calendar', icon: 'x-office-calendar-symbolic', title: 'Calendar',
            build: () => this._view(), close: () => {}};
        this.expanded = () => this._view();
    }

    get _source() {
        return Main.panel.statusArea.dateMenu?._eventSource ?? null;
    }

    start() {
        this._sourceId = this._source?.connect('changed', () => this._check()) ?? 0;
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, () => {
            this._check();
            return GLib.SOURCE_CONTINUE;
        });
        this._check();
    }

    stop() {
        if (this._sourceId)
            this._source?.disconnect(this._sourceId);
        if (this._timer)
            GLib.source_remove(this._timer);
        this._sourceId = this._timer = 0;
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

    _view() {
        const list = box([], 'mackali-island-list', true);
        const source = this._source;
        if (!source || !source.hasCalendars) {
            list.add_child(emptyNote('No calendars yet. Add an account in Settings → Online Accounts, or events in GNOME Calendar.'));
        } else {
            const now = new Date();
            const endOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
            const events = this._events(now, endOfTomorrow);
            if (events.length === 0)
                list.add_child(emptyNote('Nothing more today or tomorrow.'));
            const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
            let heading = null;
            for (const ev of events.slice(0, 6)) {
                const day = ev.date < tomorrow ? 'Today' : 'Tomorrow';
                if (day !== heading) {
                    heading = day;
                    list.add_child(label(day, 'mackali-island-tile-title'));
                }
                list.add_child(box([
                    label(isAllDay(ev) ? 'All day' : hhmm(ev.date), 'mackali-island-subtitle mackali-island-col'),
                    label(ev.summary || 'Event', 'mackali-island-text', true),
                ], 'mackali-island-row'));
            }
        }
        return box([label('Calendar', 'mackali-island-title'), list], 'mackali-island-tab-body', true);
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
