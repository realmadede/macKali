// More Dynamic Island activities: listener connections (Kali), downloads, screenshots,
// Caps Lock / keyboard layout, and headphones and other devices connecting.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getInputSourceManager} from 'resource:///org/gnome/shell/ui/status/keyboard.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Activity} from './island.js';
import {formatRate} from './tabs.js';

const PRIORITY = {listener: 90, proxy: 75, download: 45, tmux: 38, screenshot: 35, update: 32};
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

function tcpSockets() {
    const out = [];
    for (const [file, v6] of [['/proc/net/tcp', false], ['/proc/net/tcp6', true]]) {
        for (const line of readText(file).split('\n').slice(1)) {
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
function listenerInodes() {
    const inodes = new Map();
    let dir;
    try {
        dir = Gio.File.new_for_path('/proc').enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    } catch {
        return inodes;
    }
    let info;
    while ((info = dir.next_file(null))) {
        const pid = info.get_name();
        if (!/^\d+$/.test(pid))
            continue;
        const comm = readText(`/proc/${pid}/comm`).trim();
        if (!LISTENER_PROGRAMS.has(comm))
            continue;
        try {
            const fds = Gio.File.new_for_path(`/proc/${pid}/fd`).enumerate_children(
                'standard::name,standard::symlink-target', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
            let fd;
            while ((fd = fds.next_file(null))) {
                const m = fd.get_symlink_target()?.match(/^socket:\[(\d+)\]$/);
                if (m)
                    inodes.set(m[1], comm === 'ruby' ? 'msfconsole' : comm);
            }
            fds.close(null);
        } catch {
            continue; // another user's process, or it exited
        }
    }
    dir.close(null);
    return inodes;
}

export class ListenerActivity extends Activity {
    constructor() {
        super('island-listeners', PRIORITY.listener);
        this._conns = [];
        this._listeners = new Map(); // port -> program
        this._listenKey = '';
        this.expanded = () => this._card();
    }

    start() {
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
        this._conns = [];
    }

    _poll() {
        try {
            const sockets = tcpSockets();
            const listening = sockets.filter(s => s.state === TCP_LISTEN);
            const key = listening.map(s => `${s.local.port}/${s.inode}`).sort().join(',');
            if (key !== this._listenKey) {
                this._listenKey = key;
                const owned = listening.length ? listenerInodes() : new Map();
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
        } catch (e) {
            console.warn(`macKali island: listener poll error: ${e.message}`);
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
            if (final && this._dir.get_child(final).query_exists(null))
                this._finished(final);
            else
                this.changed();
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
            this._doneTimer = 0;
            this._done = null;
            this.changed();
            return GLib.SOURCE_REMOVE;
        });
        this.changed();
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
// Screenshots: a thumbnail in the pill for a few seconds after one is saved; click for Open.
// ---------------------------------------------------------------------------
function screenshotsDir() {
    const pictures = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ??
        GLib.build_filenamev([GLib.get_home_dir(), 'Pictures']);
    // GNOME saves into a translated "Screenshots" folder; use the one that exists
    for (const name of ['Screenshots', 'Screenshot', 'Capturas de pantalla', 'Captures d’écran', 'Bildschirmfotos']) {
        const path = GLib.build_filenamev([pictures, name]);
        if (GLib.file_test(path, GLib.FileTest.IS_DIR))
            return path;
    }
    return GLib.build_filenamev([pictures, 'Screenshots']);
}

export class ScreenshotActivity extends Activity {
    constructor() {
        super('island-screenshots', PRIORITY.screenshot);
        this._file = null;
        this.expanded = () => this._card();
    }

    start() {
        const path = screenshotsDir();
        if (!GLib.file_test(path, GLib.FileTest.IS_DIR))
            GLib.mkdir_with_parents(path, 0o755);
        this._dir = Gio.File.new_for_path(path);
        try {
            this._monitor = this._dir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
            // GNOME writes the file then closes it: show it once it is complete
            this._monitorId = this._monitor.connect('changed', (_m, file, other, event) => {
                const E = Gio.FileMonitorEvent;
                const target = event === E.RENAMED ? other : file;
                if ((event === E.CHANGES_DONE_HINT || event === E.RENAMED || event === E.MOVED_IN) &&
                    target && /\.(png|jpe?g|webp)$/i.test(target.get_basename()))
                    this._show(target);
            });
        } catch (e) {
            console.warn(`macKali island: cannot watch Screenshots (${e.message})`);
            this._monitor = null;
        }
    }

    stop() {
        this._monitor?.disconnect(this._monitorId);
        this._monitor?.cancel();
        this._monitor = null;
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._file = null;
    }

    _show(file) {
        this._file = file;
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 6, () => {
            // Still open in the card (Open / Show in Files): wait until it closes
            const island = this.island;
            if (island?._card && island._activeTab?.id === 'now' && island._current === this)
                return GLib.SOURCE_CONTINUE;
            this._timer = 0;
            this._file = null;
            this.changed();
            return GLib.SOURCE_REMOVE;
        });
        this.changed();
        this.island?.refresh(this);
    }

    isActive() {
        return Boolean(this._file);
    }

    _thumb(size) {
        return new St.Icon({gicon: new Gio.FileIcon({file: this._file}), icon_size: size, style_class: 'mackali-island-thumb'});
    }

    compact() {
        return box([this._thumb(16), label('Screenshot saved', 'mackali-island-text')]);
    }

    _card() {
        const file = this._file;
        if (!file)
            return box([label('Screenshot', 'mackali-island-title')], 'mackali-island-tab-body', true);
        return box([
            this._thumb(96),
            box([
                label('Screenshot saved', 'mackali-island-title'),
                label(file.get_basename(), 'mackali-island-subtitle', true),
                box([
                    textButton('Open', () => {
                        openUri(file.get_uri());
                        this.island?.closeCard();
                    }),
                    textButton('Show in Files', () => {
                        openUri(this._dir.get_uri());
                        this.island?.closeCard();
                    }),
                ], 'mackali-island-controls'),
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

export class DeviceActivity extends Activity {
    constructor() {
        super('island-devices', 0);
        this._text = '';
        this._iconName = 'bluetooth-active-symbolic';
        this._names = new Map(); // object path -> [name, icon] (so removal can say which)
    }

    start() {
        this._bus = Gio.DBus.system;
        const sub = (member, cb) => this._bus.signal_subscribe('org.freedesktop.UPower', 'org.freedesktop.UPower',
            member, '/org/freedesktop/UPower', null, Gio.DBusSignalFlags.NONE, (...args) => cb(args[5].deep_unpack()[0]));
        this._addedId = sub('DeviceAdded', path => this._added(path, true));
        this._removedId = sub('DeviceRemoved', path => this._removed(path));
        // Learn the devices already connected, without announcing them
        this._bus.call('org.freedesktop.UPower', '/org/freedesktop/UPower', 'org.freedesktop.UPower',
            'EnumerateDevices', null, null, Gio.DBusCallFlags.NONE, -1, null, (bus, res) => {
                try {
                    const [paths] = bus.call_finish(res).deep_unpack();
                    paths.forEach(p => this._added(p, false));
                } catch {
                    // UPower missing: nothing to watch
                }
            });
    }

    stop() {
        if (this._addedId)
            this._bus.signal_unsubscribe(this._addedId);
        if (this._removedId)
            this._bus.signal_unsubscribe(this._removedId);
        this._addedId = this._removedId = 0;
        this._names.clear();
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
                this._flash(`${name} connected${pct}`, kind[1]);
            }
        });
    }

    _removed(path) {
        const known = this._names.get(path);
        this._names.delete(path);
        if (known)
            this._flash(`${known[0]} disconnected`, known[1]);
    }

    _flash(text, iconName) {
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
// ---------------------------------------------------------------------------
// Off-thread /proc scan for proxychains processes so Mutter's main loop never takes
// mm->mmap_lock on /proc/<pid>/environ and secret env vars never enter SpiderMonkey's heap.
const PROXYCHAINS_SCAN_SH = `
uid="$1"
for p in /proc/[0-9]*; do
  [ -r "$p/comm" ] || continue
  [ "$(stat -c %u "$p" 2>/dev/null)" = "$uid" ] || continue
  comm="$(cat "$p/comm" 2>/dev/null || true)"
  wrapper=0
  if [ "$comm" = "proxychains" ] || [ "$comm" = "proxychains4" ]; then
    wrapper=1
  elif [ -r "$p/environ" ] && tr '\\0' '\\n' < "$p/environ" 2>/dev/null | grep -Fq 'libproxychains'; then
    wrapper=0
  else
    continue
  fi
  target="$comm"
  if [ -r "$p/cmdline" ]; then
    if [ "$wrapper" = "1" ]; then
      skip=0; idx=0
      while IFS= read -r arg; do
        idx=$((idx + 1))
        [ "$idx" -eq 1 ] && continue
        if [ "$skip" = "1" ]; then skip=0; continue; fi
        [ "$arg" = "-f" ] && { skip=1; continue; }
        case "$arg" in -*) continue ;; esac
        target="$(basename "$arg")"
        break
      done <<EOF
$(tr '\\0' '\\n' < "$p/cmdline" 2>/dev/null)
EOF
    else
      first="$(tr '\\0' '\\n' < "$p/cmdline" 2>/dev/null | head -n 1)"
      [ -n "$first" ] && target="$(basename "$first")"
    fi
  fi
  printf '%s\\t%s\\n' "\${p#/proc/}" "$target"
done
`;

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
        try {
            const status = readText('/proc/self/status');
            const m = status.match(/^Uid:\s+(\d+)/m);
            this._uid = m ? Number(m[1]) : 0;
        } catch {
            this._uid = 0;
        }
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

    _poll() {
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
        let killId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 3, () => {
            killId = 0;
            cancel.cancel();
            return GLib.SOURCE_REMOVE;
        });
        try {
            const proc = Gio.Subprocess.new(
                ['sh', '-c', PROXYCHAINS_SCAN_SH, '_', String(this._uid)],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
            );
            proc.communicate_utf8_async(null, cancel, (p, res) => {
                if (killId) {
                    GLib.source_remove(killId);
                    killId = 0;
                }
                this._scanBusy = false;
                if (cancel.is_cancelled() || !this.enabled || !this.island)
                    return;
                const byTarget = new Map();
                try {
                    const [, stdout] = p.communicate_utf8_finish(res);
                    for (const line of (stdout || '').split('\n')) {
                        const [pid, target] = line.split('\t');
                        if (pid && target && !byTarget.has(target))
                            byTarget.set(target, {pid, target});
                    }
                } catch {}
                const chains = [...byTarget.values()]
                    .sort((a, b) => a.target.localeCompare(b.target))
                    .slice(0, 4);
                this._applyState(this._readManual(), chains);
            });
        } catch {
            if (killId)
                GLib.source_remove(killId);
            this._scanBusy = false;
        }
    }

    isActive() {
        return this._manual.length > 0 || this._chains.length > 0;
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
function hasTmuxSocket(uid) {
    const base = GLib.getenv('TMUX_TMPDIR') || '/tmp';
    const path = `${base}/tmux-${uid}`;
    let dir;
    try {
        dir = Gio.File.new_for_path(path).enumerate_children(
            'standard::name', Gio.FileQueryInfoFlags.NONE, null);
    } catch {
        return false;
    }
    const found = dir.next_file(null) !== null;
    try {
        dir.close(null);
    } catch {}
    return found;
}

export class TmuxActivity extends Activity {
    constructor() {
        super('island-tmux', PRIORITY.tmux);
        this._sessions = [];
        this._uid = 0;
        this._timer = 0;
        this._busy = false;
        this.expanded = () => this._card();
    }

    start() {
        try {
            const status = readText('/proc/self/status');
            const m = status.match(/^Uid:\s+(\d+)/m);
            this._uid = m ? Number(m[1]) : 0;
        } catch {
            this._uid = 0;
        }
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
        this._tmuxCancel?.cancel();
        this._tmuxCancel = null;
        this._sessions = [];
        this._busy = false;
    }

    _poll() {
        if (this._busy)
            return;
        if (!hasTmuxSocket(this._uid)) {
            if (this._sessions.length > 0) {
                this._sessions = [];
                this.changed();
            }
            return;
        }
        this._busy = true;
        const cancel = new Gio.Cancellable();
        this._tmuxCancel = cancel;
        let killId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 4, () => {
            killId = 0;
            cancel.cancel();
            return GLib.SOURCE_REMOVE;
        });
        try {
            const proc = Gio.Subprocess.new(
                ['tmux', 'list-sessions', '-F', '#{session_name}\t#{session_windows}\t#{session_attached}'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
            );
            proc.communicate_utf8_async(null, cancel, (p, res) => {
                if (killId) {
                    GLib.source_remove(killId);
                    killId = 0;
                }
                this._busy = false;
                if (cancel.is_cancelled() || !this.enabled || !this.island)
                    return;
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
            if (killId)
                GLib.source_remove(killId);
            this._busy = false;
        }
    }

    isActive() {
        return this._sessions.length > 0;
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
        try {
            const dir = Gio.File.new_for_path(dirPath);
            if (dir.query_exists(null)) {
                this._monitor = dir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
                this._monitorId = this._monitor.connect('changed', (_m, file, other) => {
                    const name = file?.get_basename?.() ?? '';
                    const otherName = other?.get_basename?.() ?? '';
                    if (name === 'update-check.conf' || otherName === 'update-check.conf')
                        this._scheduleRead();
                });
            }
        } catch (e) {
            console.warn(`macKali island: cannot watch update-check.conf (${e.message})`);
            this._monitor = null;
        }
        this._readAsync();
    }

    stop() {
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
