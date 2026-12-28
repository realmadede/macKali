// More Dynamic Island activities: listener connections (Kali), downloads, screenshots,
// Caps Lock / keyboard layout, and headphones and other devices connecting.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Volume from 'resource:///org/gnome/shell/ui/status/volume.js';
import {getInputSourceManager} from 'resource:///org/gnome/shell/ui/status/keyboard.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Activity} from './island.js';
import {formatRate} from './tabs.js';

const PRIORITY = {listener: 90, proxy: 75, download: 45, tmux: 38, screenshot: 35, update: 32};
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

function enumerateFilesAsync(path, attrs, flags, cancellable = null) {
    return new Promise(resolve => {
        try {
            const dir = Gio.File.new_for_path(path);
            dir.enumerate_children_async(attrs, flags, GLib.PRIORITY_LOW, cancellable, (d, res) => {
                let enumerator;
                try {
                    enumerator = d.enumerate_children_finish(res);
                } catch {
                    resolve([]);
                    return;
                }
                const items = [];
                const nextBatch = () => {
                    enumerator.next_files_async(64, GLib.PRIORITY_LOW, cancellable, (en, r) => {
                        let batch;
                        try {
                            batch = en.next_files_finish(r);
                        } catch {
                            en.close_async(GLib.PRIORITY_LOW, null, () => {});
                            resolve(items);
                            return;
                        }
                        if (!batch || batch.length === 0) {
                            en.close_async(GLib.PRIORITY_LOW, null, () => {});
                            resolve(items);
                            return;
                        }
                        for (const info of batch)
                            items.push(info);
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

function currentUid() {
    try {
        return new Gio.Credentials().get_unix_user();
    } catch {
        return 0;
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
        l.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
        l.x_expand = true;
        l.x_align = Clutter.ActorAlign.START;
    }
    return l;
}

function icon(name, style = 'mackali-island-icon') {
    return new St.Icon({icon_name: name, style_class: style, y_align: Clutter.ActorAlign.CENTER});
}

function textButton(text, callback) {
    const b = new St.Button({style_class: 'mackali-island-chip', label: text, can_focus: true});
    b.connect('clicked', () => callback());
    return b;
}

function openUri(uri) {
    try {
        Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
    } catch (e) {
        console.error(`macKali island: cannot open ${uri}: ${e.message}`);
    }
}

// ---------------------------------------------------------------------------
// Listener connections: when a netcat / socat / pwncat / Metasploit listener gets a connection
// (a reverse shell calling back), the pill shows the port and the peer. Reads /proc/net/tcp.
// ---------------------------------------------------------------------------
const LISTENER_PROGRAMS = new Set(['nc', 'ncat', 'netcat', 'nc.openbsd', 'nc.traditional',
    'socat', 'pwncat', 'pwncat-cs', 'msfconsole', 'ruby', 'penelope']);
const TCP_LISTEN = '0A', TCP_ESTABLISHED = '01';

function parseAddress(hex, v6) {
    if (!hex || !hex.includes(':'))
        return null;
    const [ip, port] = hex.split(':');
    const p = parseInt(port, 16);
    if (!ip || Number.isNaN(p))
        return null;
    if (!v6) {
        const octets = ip.match(/../g);
        if (!octets || octets.length !== 4)
            return null;
        return {ip: octets.reverse().map(x => parseInt(x, 16)).join('.'), port: p};
    }
    const groups32 = ip.match(/.{8}/g);
    if (!groups32 || groups32.length !== 4)
        return null;
    const words = groups32.map(w => w.match(/../g).reverse().join(''));
    const full = words.join('');
    if (full.startsWith('00000000000000000000ffff')) {
        const b = full.slice(24).match(/../g)?.map(x => parseInt(x, 16));
        if (!b || b.length !== 4)
            return null;
        return {ip: b.join('.'), port: p};
    }
    const parts = full.match(/.{4}/g);
    if (!parts)
        return null;
    return {ip: parts.map(g => g.replace(/^0+(?=.)/, '')).join(':'), port: p};
}

async function tcpSocketsAsync(cancellable) {
    const out = [];
    const [tcp4, tcp6] = await Promise.all([
        readTextAsync('/proc/net/tcp', cancellable),
        readTextAsync('/proc/net/tcp6', cancellable),
    ]);
    for (const [text, v6] of [[tcp4, false], [tcp6, true]]) {
        for (const line of text.split('\n').slice(1)) {
            const f = line.trim().split(/\s+/);
            if (f.length < 10)
                continue;
            const local = parseAddress(f[1], v6);
            const remote = parseAddress(f[2], v6);
            if (!local || !remote)
                continue;
            out.push({local, remote, state: f[3], inode: f[9]});
        }
    }
    return out;
}

// Socket inodes owned by listener programs (only looked up when the set of listening ports changes)
async function listenerInodesAsync(cancellable) {
    const inodes = new Map();
    const entries = await enumerateFilesAsync('/proc', 'standard::name', Gio.FileQueryInfoFlags.NONE, cancellable);
    if (cancellable?.is_cancelled())
        return inodes;
    const pids = entries.map(info => info.get_name()).filter(name => /^\d+$/.test(name));
    const matches = [];
    for (let i = 0; i < pids.length; i += 32) {
        if (cancellable?.is_cancelled())
            return inodes;
        const batch = pids.slice(i, i + 32);
        const comms = await Promise.all(batch.map(pid => readTextAsync(`/proc/${pid}/comm`, cancellable)));
        for (let j = 0; j < batch.length; j++) {
            const comm = comms[j].trim();
            if (LISTENER_PROGRAMS.has(comm))
                matches.push([batch[j], comm]);
        }
    }
    for (const [pid, comm] of matches) {
        if (cancellable?.is_cancelled())
            return inodes;
        const fds = await enumerateFilesAsync(
            `/proc/${pid}/fd`,
            'standard::name,standard::symlink-target',
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
            cancellable,
        );
        for (const fd of fds) {
            const m = fd.get_symlink_target()?.match(/^socket:\[(\d+)\]$/);
            if (m)
                inodes.set(m[1], comm === 'ruby' ? 'msfconsole' : comm);
        }
    }
    return inodes;
}

export class ListenerActivity extends Activity {
    constructor() {
        super('island-listeners', PRIORITY.listener);
        this._conns = [];
        this._listeners = new Map(); // port -> program
        this._listenKey = '';
        this._busy = false;
        this._cancel = null;
        this.expanded = () => this._card();
    }

    start() {
        this._cancel = new Gio.Cancellable();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
            this._poll();
            return GLib.SOURCE_CONTINUE;
        });
        this._poll();
    }

    stop() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._cancel?.cancel();
        this._cancel = null;
        this._busy = false;
        this._conns = [];
    }

    async _poll() {
        if (this._busy || !this._cancel)
            return;
        const cancel = this._cancel;
        this._busy = true;
        try {
            const sockets = await tcpSocketsAsync(cancel);
            if (cancel.is_cancelled() || !this.enabled || !this.island)
                return;
            const listening = sockets.filter(s => s.state === TCP_LISTEN);
            const key = listening.map(s => `${s.local.port}/${s.inode}`).sort().join(',');
            if (key !== this._listenKey) {
                this._listenKey = key;
                const owned = listening.length ? await listenerInodesAsync(cancel) : new Map();
                if (cancel.is_cancelled() || !this.enabled || !this.island)
                    return;
                for (const sock of listening) {
                    if (owned.has(sock.inode))
                        this._listeners.set(sock.local.port, owned.get(sock.inode));
                }
            }
            for (const port of [...this._listeners.keys()]) {
                if (!sockets.some(sock => sock.local.port === port && (sock.state === TCP_LISTEN || sock.state === TCP_ESTABLISHED)))
                    this._listeners.delete(port);
            }
            const conns = sockets.filter(s => s.state === TCP_ESTABLISHED && this._listeners.has(s.local.port))
                .map(s => ({port: s.local.port, peer: s.remote.ip, program: this._listeners.get(s.local.port), id: `${s.local.port}-${s.remote.ip}:${s.remote.port}`}));
            const known = new Set(this._conns.map(c => c.id));
            const fresh = conns.some(c => !known.has(c.id));
            const changed = conns.length !== this._conns.length || fresh;
            this._conns = conns;
            if (changed)
                this.changed();
            if (fresh)
                this.island?.flash(this, 4500);
        } catch (e) {
            if (!cancel.is_cancelled())
                console.warn(`macKali island: listener poll error: ${e.message}`);
        } finally {
            if (this._cancel === cancel)
                this._busy = false;
        }
    }

    isActive() {
        return this._conns.length > 0;
    }

    bubbleIcon() {
        return icon('network-transmit-receive-symbolic');
    }

    compact() {
        const c = this._conns[0];
        return box([
            icon('network-transmit-receive-symbolic', 'mackali-island-icon mackali-island-ok'),
            label(`:${c.port} ← ${c.peer}`, 'mackali-island-text'),
            ...(this._conns.length > 1 ? [label(`+${this._conns.length - 1}`, 'mackali-island-subtitle')] : []),
        ]);
    }

    _card() {
        const col = box([label('Listener connections', 'mackali-island-title')], 'mackali-island-tab-body', true);
        for (const c of this._conns) {
            col.add_child(box([
                icon('network-transmit-receive-symbolic', 'mackali-island-icon mackali-island-ok'),
                label(`${c.peer} → port ${c.port}`, 'mackali-island-text', true),
                label(c.program, 'mackali-island-subtitle'),
            ], 'mackali-island-row'));
        }
        return col;
    }
}

// ---------------------------------------------------------------------------
// Downloads: Firefox (.part) and Chrome (.crdownload) write a temporary file while downloading.
// The pill shows the name and speed; when it finishes it shows "Downloaded" with Open.
// ---------------------------------------------------------------------------
const PARTIAL = /\.(part|crdownload)$/;

function downloadsDir() {
    const path = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) ??
        GLib.build_filenamev([GLib.get_home_dir(), 'Downloads']);
    return GLib.file_test(path, GLib.FileTest.IS_DIR) && path !== GLib.get_home_dir() ? path : null;
}

export class DownloadActivity extends Activity {
    constructor() {
        super('island-downloads', PRIORITY.download);
        this._active = new Map(); // partial name -> {final, size, rate}
        this._done = null;
        this.expanded = () => this._card();
    }

    start() {
        const path = downloadsDir();
        if (!path)
            return;
        this._dir = Gio.File.new_for_path(path);
        this._cancellable = new Gio.Cancellable();
        try {
            this._monitor = this._dir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
            this._monitorId = this._monitor.connect('changed', (_m, file, other, event) => this._onEvent(file, other, event));
        } catch (e) {
            console.warn(`macKali island: cannot watch Downloads (${e.message})`);
            this._monitor = null;
        }
    }

    stop() {
        this._cancellable?.cancel();
        this._cancellable = null;
        this._monitor?.disconnect(this._monitorId);
        this._monitor?.cancel();
        this._monitor = null;
        this._stopTimers();
        this._active.clear();
        this._done = null;
    }

    _stopTimers() {
        if (this._poll)
            GLib.source_remove(this._poll);
        if (this._doneTimer)
            GLib.source_remove(this._doneTimer);
        this._poll = this._doneTimer = 0;
    }

    _onEvent(file, other, event) {
        const name = file.get_basename();
        const E = Gio.FileMonitorEvent;
        if (PARTIAL.test(name) && (event === E.CREATED || event === E.MOVED_IN) && !this._active.has(name)) {
            this._active.set(name, {final: name.replace(PARTIAL, ''), size: 0, rate: 0});
            this._startPolling();
            this.changed();
        } else if (PARTIAL.test(name) && (event === E.DELETED || event === E.RENAMED || event === E.MOVED_OUT)) {
            const d = this._active.get(name);
            this._active.delete(name);
            // Chrome renames name.crdownload -> name; Firefox deletes name.part after writing name
            const final = event === E.RENAMED && other ? other.get_basename() : d?.final;
            if (final && this._dir && this._cancellable) {
                const cancellable = this._cancellable;
                this._dir.get_child(final).query_info_async('standard::name', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, cancellable, (f, res) => {
                    if (cancellable.is_cancelled() || !this.enabled || !this.island)
                        return;
                    try {
                        f.query_info_finish(res);
                        this._finished(final);
                    } catch {
                        this.changed();
                    }
                });
            } else {
                this.changed();
            }
        }
    }

    _startPolling() {
        if (this._poll)
            return;
        this._poll = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            if (!this._dir || !this._cancellable)
                return GLib.SOURCE_REMOVE;
            for (const [name, d] of [...this._active.entries()]) {
                const child = this._dir.get_child(name);
                const cancellable = this._cancellable;
                child.query_info_async('standard::size', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, cancellable, (f, res) => {
                    if (cancellable.is_cancelled() || !this._active.has(name))
                        return;
                    try {
                        const size = f.query_info_finish(res).get_size();
                        d.rate = Math.max(0, size - d.size);
                        d.size = size;
                        this.island?.refresh(this);
                    } catch {
                        this._active.delete(name);
                        if (this._active.size === 0)
                            this.changed();
                    }
                });
            }
            if (this._active.size === 0) {
                this._poll = 0;
                this.changed();
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _finished(final) {
        this._done = final;
        if (this._doneTimer)
            GLib.source_remove(this._doneTimer);
        this._doneTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 6, () => {
            const island = this.island;
            if (island?._card && island._activeTab?.id === 'now' && island._current === this)
                return GLib.SOURCE_CONTINUE;
            this._doneTimer = 0;
            this._done = null;
            this.changed();
            return GLib.SOURCE_REMOVE;
        });
        this.changed();
        if (this._active.size === 0)
            this.island?.flash(this, 6000);
    }

    isActive() {
        return this._active.size > 0 || Boolean(this._done);
    }

    bubbleIcon() {
        return icon('folder-download-symbolic');
    }

    compact() {
        if (this._active.size === 0)
            return box([icon('object-select-symbolic', 'mackali-island-icon mackali-island-ok'), label('Downloaded', 'mackali-island-text')]);
        const [d] = this._active.values();
        return box([
            icon('folder-download-symbolic', 'mackali-island-icon'),
            label(d.final.length > 22 ? `${d.final.slice(0, 20)}…` : d.final, 'mackali-island-text'),
            label(d.rate ? formatRate(d.rate) : '…', 'mackali-island-subtitle'),
        ]);
    }

    _card() {
        const col = box([label('Downloads', 'mackali-island-title')], 'mackali-island-tab-body', true);
        for (const d of this._active.values()) {
            col.add_child(box([
                icon('folder-download-symbolic'),
                label(d.final, 'mackali-island-text', true),
                label(`${(d.size / 1e6).toFixed(1)} MB · ${formatRate(d.rate)}`, 'mackali-island-subtitle'),
            ], 'mackali-island-row'));
        }
        if (this._done) {
            const file = this._dir.get_child(this._done);
            col.add_child(box([
                icon('object-select-symbolic', 'mackali-island-icon mackali-island-ok'),
                label(this._done, 'mackali-island-text', true),
                textButton('Open', () => {
                    openUri(file.get_uri());
                    this.island?.closeCard();
                }),
                textButton('Show', () => {
                    openUri(this._dir.get_uri());
                    this.island?.closeCard();
                }),
            ], 'mackali-island-row'));
        }
        return col;
    }
}

// ---------------------------------------------------------------------------
// Screenshots: flashes the pill for saved AND clipboard-only screenshots,
// shows a 16:9 preview + Open / Show in Files in the expanded card.
// ---------------------------------------------------------------------------
const SCREENSHOT_DIR_NAMES = [
    'Screenshots', 'Screenshot',
    'Capturas de pantalla', 'Captures d’écran', "Captures d'écran",
    'Bildschirmfotos', 'Schermate', 'Capturas de tela', 'Capturas de ecrã',
    'Schermafdrukken', 'Zrzuty ekranu', 'Снимки экрана',
    'スクリーンショット', '截图', '스크린샷',
    'Ekran Görüntüleri', 'Skärmbilder', 'Skjermbilder',
];
const SCREENSHOT_FILE_RE = /\.(png|jpe?g|webp)$/i;
const SCREENSHOT_NOTIF_RE = /screenshot|screen\s*capture|captura|capture d.écran|bildschirmfoto/i;
const SCREENCAST_NOTIF_RE = /screencast|screen\s*record|recording|grabaci[oó]n|enregistrement|bildschirmaufnahme|registrazione|grava[cç][aã]o|opname|запись/i;

function picturesDirPath() {
    return GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ??
        GLib.build_filenamev([GLib.get_home_dir(), 'Pictures']);
}

function customScreenshotDir() {
    try {
        const src = Gio.SettingsSchemaSource.get_default();
        if (!src?.lookup('org.gnome.gnome-screenshot', true))
            return null;
        const raw = new Gio.Settings({schema_id: 'org.gnome.gnome-screenshot'})
            .get_string('auto-save-directory').trim();
        if (!raw)
            return null;
        const path = raw.startsWith('file://') ? Gio.File.new_for_uri(raw).get_path() : raw;
        return path && GLib.file_test(path, GLib.FileTest.IS_DIR) ? path : null;
    } catch {
        return null;
    }
}

function screenshotsDir() {
    const custom = customScreenshotDir();
    if (custom)
        return custom;
    const pictures = picturesDirPath();
    // GNOME saves into a translated "Screenshots" folder; use the one that exists
    for (const name of SCREENSHOT_DIR_NAMES) {
        const path = GLib.build_filenamev([pictures, name]);
        if (GLib.file_test(path, GLib.FileTest.IS_DIR))
            return path;
    }
    return null;
}

export class ScreenshotActivity extends Activity {
    constructor() {
        super('island-screenshots', PRIORITY.screenshot);
        this._file = null;
        this._clipboardOnly = false;
        this._dir = null;
        this._monitor = null;
        this._monitorId = 0;
        this._parentMonitor = null;
        this._parentMonitorId = 0;
        this._homeMonitor = null;
        this._homeMonitorId = 0;
        this._trayId = 0;
        this._traySources = new Map();
        this._timer = 0;
        this._debounceTimer = 0;
        this._trayCheckTimer = 0;
        this._pendingFile = null;
        this._lastFileKey = '';
        this._lastFileAt = 0;
        this._cancel = null;
        this.expanded = () => this._card();
    }

    start() {
        this._cancel = new Gio.Cancellable();
        this._watchTrayForCaptures();
        const existing = screenshotsDir();
        if (existing) {
            this._watchDir(existing);
            return;
        }
        // Never create directories in the user's home on enable; wait passively until GNOME creates Screenshots
        const pictures = picturesDirPath();
        if (GLib.file_test(pictures, GLib.FileTest.IS_DIR)) {
            this._watchPicturesParent(pictures);
        } else {
            this._watchHomeForPictures(pictures);
        }
    }

    _watchHomeForPictures(picturesPath) {
        const home = GLib.get_home_dir();
        const wantName = GLib.path_get_basename(picturesPath);
        try {
            this._homeMonitor = Gio.File.new_for_path(home).monitor_directory(Gio.FileMonitorFlags.NONE, null);
            this._homeMonitorId = this._homeMonitor.connect('changed', (_m, file, _other, event) => {
                if (event !== Gio.FileMonitorEvent.CREATED || !file)
                    return;
                if (file.get_basename() === wantName) {
                    this._stopHomeMonitor();
                    const found = screenshotsDir();
                    if (found) {
                        this._watchDir(found);
                        this._scanRecentInDir(found);
                    } else {
                        this._watchPicturesParent(picturesPath);
                    }
                }
            });
        } catch {
            this._homeMonitor = null;
        }
    }

    _watchPicturesParent(picturesPath) {
        if (this._parentMonitor)
            return;
        try {
            this._parentMonitor = Gio.File.new_for_path(picturesPath).monitor_directory(Gio.FileMonitorFlags.NONE, null);
            this._parentMonitorId = this._parentMonitor.connect('changed', (_m, file, _other, event) => {
                if (event !== Gio.FileMonitorEvent.CREATED || !file)
                    return;
                const name = file.get_basename();
                if (SCREENSHOT_DIR_NAMES.includes(name) || /screen/i.test(name)) {
                    const p = file.get_path();
                    if (p && GLib.file_test(p, GLib.FileTest.IS_DIR)) {
                        this._stopParentMonitor();
                        this._watchDir(p);
                        // Catch the first screenshot that caused GNOME to create this folder
                        this._scanRecentInDir(p);
                    }
                }
            });
        } catch {
            this._parentMonitor = null;
        }
    }

    _watchTrayForCaptures() {
        try {
            this._trayId = Main.messageTray.connect('source-added', (_t, src) => this._watchTraySource(src));
            Main.messageTray.getSources().forEach(src => this._watchTraySource(src));
        } catch {
            this._trayId = 0;
        }
    }

    _watchTraySource(source) {
        if (!source || this._traySources.has(source))
            return;
        const onNotif = (_s, n) => {
            const title = `${source.title ?? ''} ${n?.title ?? ''} ${n?.body ?? ''}`;
            if (!SCREENSHOT_NOTIF_RE.test(title) || SCREENCAST_NOTIF_RE.test(title))
                return;
            // Give the filesystem monitor ~220ms to pick up a saved file first;
            // if none arrives, show a clipboard-only capture confirmation.
            const firedAt = GLib.get_monotonic_time();
            if (this._trayCheckTimer)
                GLib.source_remove(this._trayCheckTimer);
            this._trayCheckTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 220, () => {
                this._trayCheckTimer = 0;
                if (!this.enabled || !this.island)
                    return GLib.SOURCE_REMOVE;
                if (this._file && (GLib.get_monotonic_time() - this._lastFileAt) < 1500000)
                    return GLib.SOURCE_REMOVE;
                const dirPath = this._dir?.get_path?.() ?? screenshotsDir();
                if (dirPath && !this._monitor) {
                    this._stopHomeMonitor();
                    this._stopParentMonitor();
                    this._watchDir(dirPath);
                }
                if (dirPath) {
                    this._scanRecentInDir(dirPath, firedAt, true);
                } else {
                    this._showClipboard();
                }
                return GLib.SOURCE_REMOVE;
            });
        };
        const ids = [];
        try {
            ids.push(source.connect('notification-request-banner', onNotif));
        } catch {}
        try {
            ids.push(source.connect('destroy', () => this._traySources.delete(source)));
        } catch {}
        this._traySources.set(source, ids);
    }

    async _scanRecentInDir(dirPath, refUs = GLib.get_monotonic_time(), fallbackClipboard = false) {
        if (!this._cancel || !dirPath)
            return;
        const cancel = this._cancel;
        const entries = await enumerateFilesAsync(
            dirPath,
            'standard::name,time::modified,time::modified-usec',
            Gio.FileQueryInfoFlags.NONE,
            cancel,
        );
        if (cancel.is_cancelled() || !this.enabled || !this.island)
            return;
        const nowSec = GLib.get_real_time() / GLib.USEC_PER_SEC;
        let newest = null;
        let newestMtime = 0;
        for (const info of entries) {
            const name = info.get_name();
            if (!SCREENSHOT_FILE_RE.test(name))
                continue;
            const mtime = info.get_attribute_uint64('time::modified') +
                info.get_attribute_uint32('time::modified-usec') / 1e6;
            if ((nowSec - mtime) <= 6 && mtime > newestMtime) {
                newestMtime = mtime;
                newest = name;
            }
        }
        if (newest) {
            this._scheduleFileShow(Gio.File.new_for_path(GLib.build_filenamev([dirPath, newest])));
        } else if (fallbackClipboard && (GLib.get_monotonic_time() - this._lastFileAt) > 1500000) {
            this._showClipboard();
        }
    }

    _watchDir(path) {
        if (!path || this._monitor)
            return;
        this._dir = Gio.File.new_for_path(path);
        try {
            this._monitor = this._dir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
            this._monitorId = this._monitor.connect('changed', (_m, file, other, event) => {
                const E = Gio.FileMonitorEvent;
                const target = event === E.RENAMED ? other : file;
                if ((event === E.CREATED || event === E.CHANGES_DONE_HINT ||
                     event === E.RENAMED || event === E.MOVED_IN) &&
                    target && SCREENSHOT_FILE_RE.test(target.get_basename()))
                    this._scheduleFileShow(target);
            });
        } catch (e) {
            console.warn(`macKali island: cannot watch Screenshots (${e.message})`);
            this._monitor = null;
        }
    }

    _scheduleFileShow(file) {
        // Debounce 180ms so CREATED + CHANGES_DONE_HINT coalesce and the PNG finishes flushing
        this._pendingFile = file;
        if (this._trayCheckTimer)
            GLib.source_remove(this._trayCheckTimer);
        this._trayCheckTimer = 0;
        if (this._debounceTimer)
            GLib.source_remove(this._debounceTimer);
        this._debounceTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 180, () => {
            this._debounceTimer = 0;
            const target = this._pendingFile;
            this._pendingFile = null;
            if (!target || !this.enabled || !this.island)
                return GLib.SOURCE_REMOVE;
            const key = target.get_path() ?? target.get_uri();
            const now = GLib.get_monotonic_time();
            if (key === this._lastFileKey && (now - this._lastFileAt) < 1500000)
                return GLib.SOURCE_REMOVE;
            this._lastFileKey = key;
            this._lastFileAt = now;
            this._showFile(target);
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopHomeMonitor() {
        if (this._homeMonitor && this._homeMonitorId)
            this._homeMonitor.disconnect(this._homeMonitorId);
        this._homeMonitor?.cancel();
        this._homeMonitor = null;
        this._homeMonitorId = 0;
    }

    _stopParentMonitor() {
        if (this._parentMonitor && this._parentMonitorId)
            this._parentMonitor.disconnect(this._parentMonitorId);
        this._parentMonitor?.cancel();
        this._parentMonitor = null;
        this._parentMonitorId = 0;
    }

    stop() {
        this._cancel?.cancel();
        this._cancel = null;
        this._stopHomeMonitor();
        this._stopParentMonitor();
        if (this._trayId) {
            try {
                Main.messageTray.disconnect(this._trayId);
            } catch {}
        }
        this._trayId = 0;
        for (const [src, ids] of this._traySources) {
            for (const id of ids) {
                try {
                    src.disconnect(id);
                } catch {}
            }
        }
        this._traySources.clear();
        if (this._monitor && this._monitorId)
            this._monitor.disconnect(this._monitorId);
        this._monitor?.cancel();
        this._monitor = null;
        this._monitorId = 0;
        if (this._trayCheckTimer)
            GLib.source_remove(this._trayCheckTimer);
        this._trayCheckTimer = 0;
        if (this._debounceTimer)
            GLib.source_remove(this._debounceTimer);
        this._debounceTimer = 0;
        this._pendingFile = null;
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._file = null;
        this._clipboardOnly = false;
    }

    _armExpire() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 6, () => {
            // Still open in the card (Open / Show in Files): wait until it closes
            const island = this.island;
            if (island?._card && island._activeTab?.id === 'now' && island._current === this)
                return GLib.SOURCE_CONTINUE;
            this._timer = 0;
            this._file = null;
            this._clipboardOnly = false;
            this.changed();
            return GLib.SOURCE_REMOVE;
        });
    }

    _showFile(file) {
        this._file = file;
        this._clipboardOnly = false;
        this._armExpire();
        this.changed();
        this.island?.flash(this, 6000);
    }

    _showClipboard() {
        this._file = null;
        this._clipboardOnly = true;
        this._armExpire();
        this.changed();
        this.island?.flash(this, 4000);
    }

    isActive() {
        return Boolean(this._file || this._clipboardOnly);
    }

    bubbleIcon() {
        return icon('camera-photo-symbolic', 'mackali-island-ok');
    }

    _preview() {
        if (!this._file)
            return icon('camera-photo-symbolic', 'mackali-island-icon mackali-island-ok');
        const uri = this._file.get_uri().replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        return new St.Widget({
            style_class: 'mackali-island-shot-preview',
            style: `background-image: url("${uri}"); background-size: cover; background-position: center;`,
            y_align: Clutter.ActorAlign.CENTER,
        });
    }

    compact() {
        const text = this._file ? _('Screenshot saved') : _('Screenshot copied');
        return box([
            icon('camera-photo-symbolic', 'mackali-island-icon mackali-island-ok'),
            label(text, 'mackali-island-text'),
        ]);
    }

    _card() {
        const file = this._file;
        if (!file) {
            return box([
                icon('camera-photo-symbolic', 'mackali-island-icon mackali-island-ok'),
                box([
                    label(_('Screenshot copied'), 'mackali-island-title'),
                    label(_('Ready to paste from clipboard'), 'mackali-island-subtitle', true),
                ], 'mackali-island-card-col', true),
            ], 'mackali-island-card-row');
        }
        const parentDir = file.get_parent?.() ?? this._dir;
        const buttons = [
            textButton(_('Open'), () => {
                openUri(file.get_uri());
                this.island?.closeCard();
            }),
        ];
        if (parentDir) {
            buttons.push(textButton(_('Show in Files'), () => {
                openUri(parentDir.get_uri());
                this.island?.closeCard();
            }));
        }
        return box([
            this._preview(),
            box([
                label(_('Screenshot saved'), 'mackali-island-title'),
                label(file.get_basename(), 'mackali-island-subtitle', true),
                box(buttons, 'mackali-island-controls'),
            ], 'mackali-island-card-col', true),
        ], 'mackali-island-card-row');
    }
}

// ---------------------------------------------------------------------------
// Keyboard: a short flash for Caps Lock on/off and for a keyboard layout switch
// ---------------------------------------------------------------------------
export class KeyboardActivity extends Activity {
    constructor() {
        super('island-keyboard', 0);
        this._text = '';
        this._iconName = 'input-keyboard-symbolic';
    }

    start() {
        const backend = global.stage.get_context?.().get_backend() ?? Clutter.get_default_backend();
        this._keymap = backend?.get_default_seat?.()?.get_keymap?.() ?? null;
        if (this._keymap) {
            this._caps = this._keymap.get_caps_lock_state();
            this._keymapId = this._keymap.connect('state-changed', () => {
                const caps = this._keymap.get_caps_lock_state();
                if (caps === this._caps)
                    return;
                this._caps = caps;
                this._flash(caps ? 'Caps Lock on' : 'Caps Lock off', caps ? 'go-up-symbolic' : 'input-keyboard-symbolic');
            });
        }
        this._sources = getInputSourceManager();
        this._sourceId = this._sources.connect('current-source-changed', (_m, old) => {
            const src = this._sources.currentSource;
            // old is null on start-up and when the list is reloaded: only real switches flash
            if (src && old && src !== old)
                this._flash(src.displayName, 'input-keyboard-symbolic');
        });
    }

    stop() {
        if (this._keymapId && this._keymap)
            this._keymap.disconnect(this._keymapId);
        if (this._sourceId && this._sources)
            this._sources.disconnect(this._sourceId);
        this._keymapId = this._sourceId = 0;
        this._keymap = this._sources = null;
    }

    _flash(text, iconName) {
        this._text = text;
        this._iconName = iconName;
        this.island?.flash(this, 1400);
    }

    compact() {
        return box([icon(this._iconName), label(this._text, 'mackali-island-text')]);
    }
}

// ---------------------------------------------------------------------------
// Devices: headphones, speakers, mice and keyboards with a battery (UPower) flash when they
// connect, with their charge, and when they disconnect.
// ---------------------------------------------------------------------------
const UPOWER_DEVICE_IFACE = `<node><interface name="org.freedesktop.UPower.Device">
<property name="Model" type="s" access="read"/>
<property name="NativePath" type="s" access="read"/>
<property name="Type" type="u" access="read"/>
<property name="Percentage" type="d" access="read"/>
</interface></node>`;
const DeviceProxy = Gio.DBusProxy.makeProxyWrapper(UPOWER_DEVICE_IFACE);
// UPower device types worth announcing
const DEVICE_KINDS = {
    5: ['Mouse', 'input-mouse-symbolic'],
    6: ['Keyboard', 'input-keyboard-symbolic'],
    12: ['Controller', 'input-gaming-symbolic'],
    17: ['Headset', 'audio-headset-symbolic'],
    18: ['Speakers', 'audio-speakers-symbolic'],
    19: ['Headphones', 'audio-headphones-symbolic'],
    21: ['Audio device', 'audio-speakers-symbolic'],
};

function audioIconForDevice(dev) {
    const raw = `${dev?.icon_name ?? dev?.get_icon_name?.() ?? ''} ${dev?.description ?? dev?.get_description?.() ?? ''}`.toLowerCase();
    if (raw.includes('headset'))
        return 'audio-headset-symbolic';
    if (raw.includes('headphone') || raw.includes('earbud') || raw.includes('airpod'))
        return 'audio-headphones-symbolic';
    return 'audio-speakers-symbolic';
}

export class DeviceActivity extends Activity {
    constructor() {
        super('island-devices', 0);
        this._gen = 0;
        this._text = '';
        this._iconName = 'bluetooth-active-symbolic';
        this._names = new Map(); // UPower object path -> [name, icon]
        this._audioControl = null;
        this._audioIds = [];
        this._audioOutputs = new Map(); // Gvc UI device id -> [name, icon]
        this._audioReady = false;
        this._audioWarmupTimer = 0;
        this._lastFlashName = '';
        this._lastFlashAt = 0;
    }

    start() {
        const gen = ++this._gen;
        this._bus = Gio.DBus.system;
        const sub = (member, cb) => this._bus.signal_subscribe('org.freedesktop.UPower', 'org.freedesktop.UPower',
            member, '/org/freedesktop/UPower', null, Gio.DBusSignalFlags.NONE, (...args) => cb(args[5].deep_unpack()[0]));
        this._addedId = sub('DeviceAdded', path => this._added(path, true));
        this._removedId = sub('DeviceRemoved', path => this._removed(path));
        // Learn the devices already connected, without announcing them
        this._bus.call('org.freedesktop.UPower', '/org/freedesktop/UPower', 'org.freedesktop.UPower',
            'EnumerateDevices', null, null, Gio.DBusCallFlags.NONE, -1, null, (bus, res) => {
                if (gen !== this._gen || !this.enabled || !this.island)
                    return;
                try {
                    const [paths] = bus.call_finish(res).deep_unpack();
                    paths.forEach(p => this._added(p, false));
                } catch {
                    // UPower missing: nothing to watch
                }
            });

        // Also watch PipeWire/PulseAudio outputs (wired/USB/non-battery Bluetooth audio)
        try {
            this._audioControl = Volume.getMixerControl();
            if (this._audioControl) {
                this._audioReady = false;
                this._seedAudioOutputs();
                this._audioIds = [
                    this._audioControl.connect('output-added', (_c, id) => this._onAudioOutputAdded(id)),
                    this._audioControl.connect('output-removed', (_c, id) => this._onAudioOutputRemoved(id)),
                ];
                this._audioWarmupTimer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 2, () => {
                    this._audioWarmupTimer = 0;
                    this._audioReady = true;
                    return GLib.SOURCE_REMOVE;
                });
            }
        } catch {
            this._audioControl = null;
        }
    }

    stop() {
        this._gen++;
        if (this._addedId)
            this._bus.signal_unsubscribe(this._addedId);
        if (this._removedId)
            this._bus.signal_unsubscribe(this._removedId);
        this._addedId = this._removedId = 0;
        this._names.clear();
        if (this._audioWarmupTimer)
            GLib.source_remove(this._audioWarmupTimer);
        this._audioWarmupTimer = 0;
        if (this._audioControl) {
            for (const id of this._audioIds) {
                try {
                    this._audioControl.disconnect(id);
                } catch {}
            }
        }
        this._audioIds = [];
        this._audioControl = null;
        this._audioOutputs.clear();
        this._audioReady = false;
    }

    _seedAudioOutputs() {
        if (!this._audioControl)
            return;
        try {
            for (const s of this._audioControl.get_sinks()) {
                const dev = this._audioControl.lookup_device_from_stream(s);
                if (!dev)
                    continue;
                const id = dev.get_id();
                const name = dev.get_description?.() || dev.description || 'Audio device';
                this._audioOutputs.set(id, [name, audioIconForDevice(dev)]);
            }
        } catch {}
    }

    _onAudioOutputAdded(id) {
        if (!this._audioControl || !this.enabled || !this.island)
            return;
        let dev = null;
        try {
            dev = this._audioControl.lookup_output_id(id);
        } catch {}
        if (!dev)
            return;
        const name = (dev.get_description?.() || dev.description || '').trim();
        if (!name || /dummy|built-in|internal|hdmi|displayport/i.test(name))
            return;
        const iconName = audioIconForDevice(dev);
        const alreadyKnown = this._audioOutputs.has(id);
        this._audioOutputs.set(id, [name, iconName]);
        if (this._audioReady && !alreadyKnown)
            this._flash(`${name} connected`, iconName, name);
    }

    _onAudioOutputRemoved(id) {
        const known = this._audioOutputs.get(id);
        this._audioOutputs.delete(id);
        if (this._audioReady && known)
            this._flash(`${known[0]} disconnected`, known[1], known[0]);
    }

    _added(path, announce) {
        const gen = this._gen;
        new DeviceProxy(this._bus, 'org.freedesktop.UPower', path, (proxy, error) => {
            if (error || gen !== this._gen || !this.enabled || !this.island)
                return;
            const kind = DEVICE_KINDS[proxy.Type];
            if (!kind)
                return;
            const name = proxy.Model || kind[0];
            this._names.set(path, [name, kind[1]]);
            if (announce) {
                const pct = proxy.Percentage > 0 ? `  ${Math.round(proxy.Percentage)}%` : '';
                this._flash(`${name} connected${pct}`, kind[1], name, true);
            }
        });
    }

    _removed(path) {
        const known = this._names.get(path);
        this._names.delete(path);
        if (known)
            this._flash(`${known[0]} disconnected`, known[1], known[0], true);
    }

    _flash(text, iconName, dedupName = '', preferBattery = false) {
        const now = GLib.get_monotonic_time();
        const key = dedupName.toLowerCase();
        // Avoid double-flashing when Bluetooth headphones trigger both PipeWire and UPower;
        // still allow a UPower update with battery % to upgrade a plain audio flash.
        if (!preferBattery && key && key === this._lastFlashName && (now - this._lastFlashAt) < 3000000)
            return;
        if (key) {
            this._lastFlashName = key;
            this._lastFlashAt = now;
        }
        this._text = text;
        this._iconName = iconName;
        this.island?.flash(this, 2500);
    }

    compact() {
        return box([icon(this._iconName), label(this._text, 'mackali-island-text')]);
    }
}

// ---------------------------------------------------------------------------
// Proxy & proxychains: shows when GNOME manual HTTP/HTTPS/SOCKS proxy is active
// (e.g. Burp Suite / ZAP / SSH SOCKS tunnel) or a proxychains process is running.
// Uses pure async GIO /proc reads (/proc/<pid>/comm, cmdline, maps — never environ)
// so no shell subprocess is spawned and secret environment variables are never read.
// ---------------------------------------------------------------------------
function proxychainsTargetFromCmdline(cmdlineText, comm, isWrapper) {
    const args = cmdlineText.split('\0').filter(Boolean);
    if (args.length === 0)
        return comm;
    if (!isWrapper)
        return GLib.path_get_basename(args[0]) || comm;
    let skip = false;
    for (let i = 1; i < args.length; i++) {
        const arg = args[i];
        if (skip) {
            skip = false;
            continue;
        }
        if (arg === '-f') {
            skip = true;
            continue;
        }
        if (arg.startsWith('-'))
            continue;
        return GLib.path_get_basename(arg) || comm;
    }
    return comm;
}

async function scanProxychainsAsync(uid, cancellable) {
    const entries = await enumerateFilesAsync('/proc', 'standard::name,unix::uid', Gio.FileQueryInfoFlags.NONE, cancellable);
    if (cancellable?.is_cancelled())
        return [];
    const pids = [];
    for (const info of entries) {
        const name = info.get_name();
        if (/^\d+$/.test(name) && info.get_attribute_uint32('unix::uid') === uid)
            pids.push(name);
    }
    const byTarget = new Map();
    for (let i = 0; i < pids.length; i += 24) {
        if (cancellable?.is_cancelled())
            return [];
        const batch = pids.slice(i, i + 24);
        const results = await Promise.all(batch.map(async pid => {
            const comm = (await readTextAsync(`/proc/${pid}/comm`, cancellable)).trim();
            if (!comm)
                return null;
            const isWrapper = comm === 'proxychains' || comm === 'proxychains4';
            if (!isWrapper) {
                const maps = await readTextAsync(`/proc/${pid}/maps`, cancellable);
                if (!maps.includes('libproxychains'))
                    return null;
            }
            const cmdline = await readTextAsync(`/proc/${pid}/cmdline`, cancellable);
            const target = proxychainsTargetFromCmdline(cmdline, comm, isWrapper);
            return {pid, target};
        }));
        for (const item of results) {
            if (item && item.target && !byTarget.has(item.target))
                byTarget.set(item.target, item);
        }
    }
    return [...byTarget.values()]
        .sort((a, b) => a.target.localeCompare(b.target))
        .slice(0, 4);
}

export class ProxyActivity extends Activity {
    constructor() {
        super('island-proxy', PRIORITY.proxy);
        this._manual = [];
        this._chains = [];
        this._uid = 0;
        this._timer = 0;
        this._scanBusy = false;
        this._scanCancel = null;
        this._settings = [];
        this._sigIds = [];
        this.expanded = () => this._card();
    }

    start() {
        this._uid = currentUid();
        try {
            const root = new Gio.Settings({schema_id: 'org.gnome.system.proxy'});
            const http = new Gio.Settings({schema_id: 'org.gnome.system.proxy.http'});
            const https = new Gio.Settings({schema_id: 'org.gnome.system.proxy.https'});
            const socks = new Gio.Settings({schema_id: 'org.gnome.system.proxy.socks'});
            this._proxyRoot = root;
            this._proxyKids = {http, https, socks};
            for (const s of [root, http, https, socks]) {
                this._settings.push(s);
                this._sigIds.push([s, s.connect('changed', () => this._poll())]);
            }
        } catch {
            this._proxyRoot = null;
            this._proxyKids = null;
        }
        this._poll();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 4, () => {
            this._poll();
            return GLib.SOURCE_CONTINUE;
        });
    }

    stop() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._scanCancel?.cancel();
        this._scanCancel = null;
        this._scanBusy = false;
        for (const [s, id] of this._sigIds) {
            try {
                s.disconnect(id);
            } catch {}
        }
        this._sigIds = [];
        this._settings = [];
        this._proxyRoot = null;
        this._proxyKids = null;
        this._manual = [];
        this._chains = [];
    }

    _readManual() {
        if (!this._proxyRoot || this._proxyRoot.get_string('mode') !== 'manual')
            return [];
        const entries = [];
        for (const [scheme, key] of [['http', 'http'], ['https', 'https'], ['socks5', 'socks']]) {
            const s = this._proxyKids?.[key];
            if (!s)
                continue;
            const host = s.get_string('host').trim();
            const port = s.get_int('port');
            if (host && port > 0)
                entries.push({scheme, host, port, url: `${scheme}://${host}:${port}`});
        }
        return entries;
    }

    _applyState(manual, chains) {
        const key = list => JSON.stringify(list);
        if (key(manual) === key(this._manual) && key(chains) === key(this._chains))
            return;
        const wasActive = this.isActive();
        this._manual = manual;
        this._chains = chains;
        if (wasActive && this.isActive())
            this.island?.refresh(this);
        else
            this.changed();
    }

    async _poll() {
        const manual = this._readManual();
        if (JSON.stringify(manual) !== JSON.stringify(this._manual))
            this._applyState(manual, this._chains);
        if (!GLib.find_program_in_path('proxychains4') && !GLib.find_program_in_path('proxychains'))
            return;
        if (this._scanBusy)
            return;
        this._scanBusy = true;
        const cancel = new Gio.Cancellable();
        this._scanCancel = cancel;
        try {
            const chains = await scanProxychainsAsync(this._uid, cancel);
            if (cancel.is_cancelled() || !this.enabled || !this.island)
                return;
            this._applyState(this._readManual(), chains);
        } catch {
            // ignore transient /proc read races
        } finally {
            if (this._scanCancel === cancel)
                this._scanBusy = false;
        }
    }

    isActive() {
        return this._manual.length > 0 || this._chains.length > 0;
    }

    bubbleIcon() {
        return icon('network-transmit-receive-symbolic', 'mackali-island-warn');
    }

    compact() {
        let text = 'Proxy';
        if (this._chains.length > 0) {
            text = this._chains.length === 1
                ? `proxychains ${this._chains[0].target}`
                : `proxychains (${this._chains.length})`;
        } else if (this._manual.length > 0) {
            const p = this._manual[0];
            text = p.scheme === 'socks5' ? `SOCKS :${p.port}` : `PROXY :${p.port}`;
        }
        return box([
            icon('network-transmit-receive-symbolic', 'mackali-island-icon mackali-island-warn'),
            label(text, 'mackali-island-text'),
        ]);
    }

    _card() {
        const rows = [label('Proxy & proxychains', 'mackali-island-title')];
        for (const p of this._manual) {
            const copyBtn = textButton('Copy', () => {
                St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, p.url);
                this.island?.closeCard();
            });
            rows.push(box([
                label(p.url, 'mackali-island-subtitle', true),
                copyBtn,
            ], 'mackali-island-list-row'));
        }
        if (this._manual.length > 0 && this._proxyRoot) {
            rows.push(box([
                textButton('Disable system proxy', () => {
                    try {
                        this._proxyRoot?.set_string('mode', 'none');
                    } catch {}
                    this._poll();
                    this.island?.closeCard();
                }),
            ], 'mackali-island-controls'));
        }
        for (const c of this._chains) {
            rows.push(box([
                icon('utilities-terminal-symbolic'),
                label(`proxychains → ${c.target} (PID ${c.pid})`, 'mackali-island-subtitle', true),
            ], 'mackali-island-list-row'));
        }
        return box(rows, 'mackali-island-card-col', true);
    }
}

// ---------------------------------------------------------------------------
// tmux sessions: detects active user tmux server sockets under /tmp/tmux-<uid>/
// without spawning subprocesses when tmux is idle, and lets you attach in GNOME Terminal.
// ---------------------------------------------------------------------------
async function hasTmuxSocketAsync(uid, cancellable) {
    const base = GLib.getenv('TMUX_TMPDIR') || '/tmp';
    const path = `${base}/tmux-${uid}`;
    const entries = await enumerateFilesAsync(path, 'standard::name', Gio.FileQueryInfoFlags.NONE, cancellable);
    return entries.length > 0;
}

export class TmuxActivity extends Activity {
    constructor() {
        super('island-tmux', PRIORITY.tmux);
        this._sessions = [];
        this._uid = 0;
        this._timer = 0;
        this._killId = 0;
        this._busy = false;
        this.expanded = () => this._card();
    }

    start() {
        this._uid = currentUid();
        this._poll();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 5, () => {
            this._poll();
            return GLib.SOURCE_CONTINUE;
        });
    }

    stop() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        if (this._killId)
            GLib.source_remove(this._killId);
        this._killId = 0;
        this._tmuxCancel?.cancel();
        this._tmuxCancel = null;
        this._sessions = [];
        this._busy = false;
    }

    async _poll() {
        if (this._busy)
            return;
        this._busy = true;
        const cancel = new Gio.Cancellable();
        this._tmuxCancel = cancel;
        const hasSocket = await hasTmuxSocketAsync(this._uid, cancel);
        if (cancel.is_cancelled() || this._tmuxCancel !== cancel || !this.enabled || !this.island) {
            if (this._tmuxCancel === cancel)
                this._busy = false;
            return;
        }
        if (!hasSocket) {
            this._busy = false;
            if (this._sessions.length > 0) {
                this._sessions = [];
                this.changed();
            }
            return;
        }
        if (this._killId)
            GLib.source_remove(this._killId);
        this._killId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 4, () => {
            this._killId = 0;
            cancel.cancel();
            return GLib.SOURCE_REMOVE;
        });
        try {
            const proc = Gio.Subprocess.new(
                ['tmux', 'list-sessions', '-F', '#{session_name}\t#{session_windows}\t#{session_attached}'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
            );
            proc.communicate_utf8_async(null, cancel, (p, res) => {
                if (cancel.is_cancelled() || this._tmuxCancel !== cancel || !this.enabled || !this.island) {
                    if (this._tmuxCancel === cancel) {
                        if (this._killId) {
                            GLib.source_remove(this._killId);
                            this._killId = 0;
                        }
                        this._busy = false;
                    }
                    return;
                }
                if (this._killId) {
                    GLib.source_remove(this._killId);
                    this._killId = 0;
                }
                this._busy = false;
                let next = [];
                try {
                    const [, stdout] = p.communicate_utf8_finish(res);
                    if (p.get_successful() && stdout) {
                        next = stdout.trim().split('\n').filter(Boolean).slice(0, 6).map(line => {
                            const [name, wins, attached] = line.split('\t');
                            return {name: name || '0', wins: Number(wins) || 1, attached: attached === '1'};
                        });
                    }
                } catch {
                    next = [];
                }
                if (JSON.stringify(next) !== JSON.stringify(this._sessions)) {
                    const wasActive = this.isActive();
                    this._sessions = next;
                    if (wasActive && this.isActive())
                        this.island?.refresh(this);
                    else
                        this.changed();
                }
            });
        } catch {
            if (this._killId) {
                GLib.source_remove(this._killId);
                this._killId = 0;
            }
            this._busy = false;
        }
    }

    isActive() {
        return this._sessions.length > 0;
    }

    bubbleIcon() {
        return icon('utilities-terminal-symbolic', 'mackali-island-ok');
    }

    compact() {
        const count = this._sessions.length;
        const text = count === 1 ? `tmux ${this._sessions[0].name}` : `tmux (${count})`;
        return box([
            icon('utilities-terminal-symbolic', 'mackali-island-icon mackali-island-ok'),
            label(text, 'mackali-island-text'),
        ]);
    }

    _attach(sessionName) {
        const target = `=${sessionName}`;
        const candidates = [
            ['gnome-terminal', '--', 'tmux', 'attach-session', '-t', target],
            ['kgx', '--', 'tmux', 'attach-session', '-t', target],
            ['qterminal', '-e', 'tmux', 'attach-session', '-t', target],
            ['x-terminal-emulator', '-e', 'tmux', 'attach-session', '-t', target],
        ];
        const argv = candidates.find(cmd => GLib.find_program_in_path(cmd[0]));
        if (argv) {
            try {
                Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
            } catch (e) {
                console.error(`macKali island: cannot attach tmux ${sessionName}: ${e.message}`);
            }
        }
        this.island?.closeCard();
    }

    _card() {
        const rows = [label('tmux sessions', 'mackali-island-title')];
        for (const s of this._sessions) {
            const meta = `${s.name}  ·  ${s.wins}w${s.attached ? '  ·  attached' : ''}`;
            rows.push(box([
                label(meta, 'mackali-island-subtitle', true),
                textButton('Attach', () => this._attach(s.name)),
            ], 'mackali-island-list-row'));
        }
        return box(rows, 'mackali-island-card-col', true);
    }
}

// ---------------------------------------------------------------------------
// macKali update alerts: watches ~/.config/macKali/update-check.conf (written by
// mackalid — zero network calls in the shell extension). Flashes the pill when a
// newer release appears and adds a one-click Update row to the Island Home card.
// ---------------------------------------------------------------------------
function parseStrictSemver(raw) {
    if (!raw || typeof raw !== 'string')
        return null;
    const m = raw.trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function isNewerSemver(current, latest) {
    const a = parseStrictSemver(current);
    const b = parseStrictSemver(latest);
    if (!a || !b)
        return false;
    for (let i = 0; i < 3; i++) {
        if (b[i] !== a[i])
            return b[i] > a[i];
    }
    return false;
}

export class UpdateActivity extends Activity {
    constructor(currentVersion = '0.0.0') {
        super('island-updates', PRIORITY.update);
        this._currentVersion = currentVersion;
        this._available = null;
        this._dismissed = null;
        this._flashed = null;
        this._monitor = null;
        this._monitorId = 0;
        this._readCancel = null;
        this._debounceId = 0;
        this.homeSection = () => this._section();
        this.onClick = () => this._activate();
    }

    start() {
        const dirPath = GLib.build_filenamev([GLib.get_user_config_dir(), 'macKali']);
        this._confFile = Gio.File.new_for_path(GLib.build_filenamev([dirPath, 'update-check.conf']));
        const dir = Gio.File.new_for_path(dirPath);
        const startCancel = new Gio.Cancellable();
        this._startCancel = startCancel;
        dir.query_info_async('standard::type', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, startCancel, (d, res) => {
            if (startCancel.is_cancelled() || !this.enabled || !this.island)
                return;
            try {
                if (d.query_info_finish(res).get_file_type() === Gio.FileType.DIRECTORY) {
                    this._monitor = d.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
                    this._monitorId = this._monitor.connect('changed', (_m, file, other) => {
                        const name = file?.get_basename?.() ?? '';
                        const otherName = other?.get_basename?.() ?? '';
                        if (name === 'update-check.conf' || otherName === 'update-check.conf')
                            this._scheduleRead();
                    });
                }
            } catch {
                // Standalone EGO install without macKali config directory: stay silent
                this._monitor = null;
            }
        });
        this._readAsync();
    }

    stop() {
        this._startCancel?.cancel();
        this._startCancel = null;
        if (this._debounceId)
            GLib.source_remove(this._debounceId);
        this._debounceId = 0;
        this._readCancel?.cancel();
        this._readCancel = null;
        if (this._monitor && this._monitorId) {
            try {
                this._monitor.disconnect(this._monitorId);
            } catch {}
        }
        this._monitor?.cancel();
        this._monitor = null;
        this._monitorId = 0;
        this._confFile = null;
        this._available = null;
    }

    _scheduleRead() {
        if (this._debounceId)
            GLib.source_remove(this._debounceId);
        this._debounceId = GLib.timeout_add(GLib.PRIORITY_LOW, 250, () => {
            this._debounceId = 0;
            this._readAsync();
            return GLib.SOURCE_REMOVE;
        });
    }

    _readAsync() {
        if (!this._confFile)
            return;
        this._readCancel?.cancel();
        const cancel = new Gio.Cancellable();
        this._readCancel = cancel;
        this._confFile.load_contents_async(cancel, (file, res) => {
            if (cancel.is_cancelled() || !this.enabled || !this.island)
                return;
            let text = '';
            try {
                const [ok, bytes] = file.load_contents_finish(res);
                if (ok)
                    text = decoder.decode(bytes);
            } catch {
                this._applyAvailable(null);
                return;
            }
            let enabled = true;
            let latest = '';
            for (const line of text.split('\n')) {
                const idx = line.indexOf('=');
                if (idx <= 0)
                    continue;
                const k = line.slice(0, idx).trim();
                const v = line.slice(idx + 1).trim();
                if (k === 'enabled')
                    enabled = v !== 'false' && v !== '0';
                else if (k === 'latest_version')
                    latest = v;
            }
            const next = enabled && latest && isNewerSemver(this._currentVersion, latest) ? latest : null;
            this._applyAvailable(next);
        });
    }

    _applyAvailable(version) {
        const effective = version && version !== this._dismissed ? version : null;
        if (effective === this._available)
            return;
        this._available = effective;
        if (effective && effective !== this._flashed) {
            this._flashed = effective;
            this.island?.flash(this, 5000);
        }
        this.changed();
    }

    _activate() {
        const ver = this._available;
        if (ver) {
            this._dismissed = ver;
            this._available = null;
            this.changed();
        }
        const homeBin = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'mackali-settings']);
        const prog = GLib.file_test(homeBin, GLib.FileTest.IS_EXECUTABLE)
            ? homeBin
            : GLib.find_program_in_path('mackali-settings');
        if (prog) {
            try {
                Gio.Subprocess.new([prog, '--page', 'general'], Gio.SubprocessFlags.NONE);
            } catch (e) {
                console.error(`macKali island: cannot launch mackali-settings: ${e.message}`);
            }
        }
        this.island?.closeCard();
    }

    compact() {
        const ver = this._available || '';
        return box([
            icon('software-update-available-symbolic', 'mackali-island-icon mackali-island-ok'),
            label(`${_('Update')} ${ver} ${_('available')}`, 'mackali-island-text'),
        ]);
    }

    _section() {
        if (!this._available)
            return null;
        const ver = this._available;
        const inner = box([
            icon('software-update-available-symbolic', 'mackali-island-icon mackali-island-ok'),
            label(`${_('Update')} ${ver} ${_('available')}`, 'mackali-island-title', true),
            icon('go-next-symbolic', 'mackali-island-subtitle'),
        ], 'mackali-island-card-row');
        inner.x_expand = true;
        const rowBtn = new St.Button({
            style_class: 'mackali-island-link-row',
            child: inner,
            x_expand: true,
            can_focus: true,
            accessible_name: `${_('Update')} ${ver} ${_('available')}`,
        });
        rowBtn.connect('clicked', () => this._activate());
        return rowBtn;
    }
}
