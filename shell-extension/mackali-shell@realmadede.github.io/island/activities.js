// Dynamic Island activities. Each reads its data inside the shell (no extra service).
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Activity} from './island.js';

// Priorities: higher wins the pill
const PRIORITY = {recording: 100, vpn: 80, timer: 60, media: 50, battery: 40, notification: 30};

function box(children, style = 'mackali-island-row') {
    const b = new St.BoxLayout({style_class: style, y_align: Clutter.ActorAlign.CENTER});
    children.forEach(c => b.add_child(c));
    return b;
}

function label(text, style) {
    return new St.Label({text, style_class: style, y_align: Clutter.ActorAlign.CENTER});
}

function icon(name, style = 'mackali-island-icon') {
    return new St.Icon({icon_name: name, style_class: style, y_align: Clutter.ActorAlign.CENTER});
}

function button(iconName, callback) {
    const glyph = new St.Icon({icon_name: iconName, icon_size: 16, style_class: 'mackali-island-button-icon'});
    const b = new St.Button({style_class: 'mackali-island-button', can_focus: true, child: glyph});
    b.connect('clicked', () => callback());
    return b;
}

// ---------------------------------------------------------------------------
// Screen recording (GNOME's screenshot UI screencast): red dot + timer, stop in the card
// ---------------------------------------------------------------------------
export class RecordingActivity extends Activity {
    constructor() {
        super('island-recording', PRIORITY.recording);
        this.expanded = () => box([
            icon('media-record-symbolic', 'mackali-island-icon mackali-island-record'),
            label('Screen recording', 'mackali-island-title'),
            this._timerLabel('mackali-island-subtitle'),
            button('media-playback-stop-symbolic', () => Main.screenshotUI.stopScreencast()),
        ], 'mackali-island-card-row');
    }

    start() {
        this._id = Main.screenshotUI.connect('notify::screencast-in-progress', () => this._sync());
        this._sync();
    }

    stop() {
        if (this._id)
            Main.screenshotUI.disconnect(this._id);
        this._id = 0;
        this._stopTimer();
    }

    _sync() {
        if (Main.screenshotUI.screencast_in_progress) {
            this._startedAt = GLib.get_monotonic_time();
            this._tick = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                this._labels?.forEach(l => (l.text = this._elapsed()));
                return GLib.SOURCE_CONTINUE;
            });
        } else {
            this._stopTimer();
        }
        this.changed();
    }

    _stopTimer() {
        if (this._tick)
            GLib.source_remove(this._tick);
        this._tick = 0;
        this._labels = [];
    }

    _elapsed() {
        const s = Math.floor((GLib.get_monotonic_time() - (this._startedAt ?? 0)) / GLib.USEC_PER_SEC);
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }

    _timerLabel(style) {
        const l = label(this._elapsed(), style);
        this._labels ??= [];
        this._labels.push(l);
        l.connect('destroy', () => (this._labels = this._labels?.filter(x => x !== l)));
        return l;
    }

    isActive() {
        return Main.screenshotUI.screencast_in_progress;
    }

    bubbleIcon() {
        return icon('media-record-symbolic', 'mackali-island-record');
    }

    compact() {
        return box([
            icon('media-record-symbolic', 'mackali-island-icon mackali-island-record'),
            this._timerLabel('mackali-island-text'),
        ]);
    }
}

// ---------------------------------------------------------------------------
// Volume / brightness / keyboard light: GNOME's OSD shown in the island instead
// ---------------------------------------------------------------------------
export class OsdActivity extends Activity {
    constructor() {
        super('island-osd', 0);
        this._icon = null;
        this._level = null;
        this._maxLevel = 1;
        this._text = null;
    }

    start() {
        const mgr = Main.osdWindowManager;
        this._orig = mgr._showOsdWindow;
        const self = this;
        mgr._showOsdWindow = function (monitorIndex, gicon, text, level, maxLevel) {
            // The island lives on the primary monitor; other monitors keep GNOME's popup
            if (monitorIndex !== Main.layoutManager.primaryIndex)
                return self._orig.call(this, monitorIndex, gicon, text, level, maxLevel);
            self._show(gicon, text, level, maxLevel);
            return undefined;
        };
    }

    stop() {
        if (this._orig)
            Main.osdWindowManager._showOsdWindow = this._orig;
        this._orig = null;
    }

    _show(gicon, text, level, maxLevel) {
        this._icon = gicon;
        this._text = text ?? null;
        this._level = typeof level === 'number' ? level : null;
        this._maxLevel = maxLevel > 0 ? maxLevel : 1;
        this.island?.flash(this, 1500);
        // Rebuild even if the OSD is already in the pill, so the bar follows the key presses
        this.island?.refresh(this);
    }

    compact() {
        const parts = [new St.Icon({gicon: this._icon, style_class: 'mackali-island-icon', y_align: Clutter.ActorAlign.CENTER})];
        if (this._level !== null) {
            const track = new St.Widget({style_class: 'mackali-island-level', y_align: Clutter.ActorAlign.CENTER});
            const fill = new St.Widget({style_class: 'mackali-island-level-fill'});
            track.add_child(fill);
            const width = 90;
            track.set_width(width);
            fill.set_width(Math.round(width * Math.min(1, this._level / this._maxLevel)));
            parts.push(track);
        } else if (this._text) {
            parts.push(label(this._text, 'mackali-island-text'));
        }
        return box(parts);
    }
}

// ---------------------------------------------------------------------------
// Media (MPRIS): artwork + bars while playing, full controls in the card
// ---------------------------------------------------------------------------
const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';
const PLAYER_IFACE = `<node><interface name="org.mpris.MediaPlayer2.Player">
  <method name="PlayPause"/><method name="Next"/><method name="Previous"/>
  <property name="PlaybackStatus" type="s" access="read"/>
  <property name="Metadata" type="a{sv}" access="read"/>
</interface></node>`;
const PlayerProxy = Gio.DBusProxy.makeProxyWrapper(PLAYER_IFACE);

export class MediaActivity extends Activity {
    constructor() {
        super('island-media', PRIORITY.media);
        this._players = new Map();
        this._bars = [];
        this.expanded = () => this._card();
    }

    start() {
        this._dbus = Gio.DBus.session;
        this._ownerId = this._dbus.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus',
            // arg0 namespace match takes the bare namespace (no trailing dot)
            'NameOwnerChanged', '/org/freedesktop/DBus', 'org.mpris.MediaPlayer2', Gio.DBusSignalFlags.MATCH_ARG0_NAMESPACE,
            (_c, _s, _p, _i, _sig, params) => {
                const [name, , newOwner] = params.deepUnpack();
                if (!name.startsWith(MPRIS_PREFIX))
                    return;
                if (newOwner)
                    this._addPlayer(name);
                else
                    this._removePlayer(name);
            });
        this._dbus.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListNames',
            null, null, Gio.DBusCallFlags.NONE, -1, null, (conn, res) => {
                try {
                    const [names] = conn.call_finish(res).deepUnpack();
                    names.filter(n => n.startsWith(MPRIS_PREFIX)).forEach(n => this._addPlayer(n));
                } catch (e) {
                    console.warn(`macKali island: cannot list MPRIS players: ${e.message}`);
                }
            });
    }

    stop() {
        if (this._ownerId)
            this._dbus.signal_unsubscribe(this._ownerId);
        this._ownerId = 0;
        for (const name of [...this._players.keys()])
            this._removePlayer(name);
        this._stopBars();
    }

    _addPlayer(name) {
        if (this._players.has(name))
            return;
        PlayerProxy(Gio.DBus.session, name, '/org/mpris/MediaPlayer2', (proxy, error) => {
            if (error || !this._ownerId)
                return;
            const id = proxy.connect('g-properties-changed', () => {
                if (proxy.PlaybackStatus === 'Playing')
                    this._recent = name;
                this.changed();
                this._refreshViews();
            });
            this._players.set(name, {proxy, id});
            if (proxy.PlaybackStatus === 'Playing')
                this._recent = name;
            this.changed();
        });
    }

    _removePlayer(name) {
        const p = this._players.get(name);
        if (!p)
            return;
        p.proxy.disconnect(p.id);
        this._players.delete(name);
        if (this._recent === name)
            this._recent = null;
        this.changed();
    }

    _player() {
        const playing = [...this._players.entries()].filter(([, p]) => p.proxy.PlaybackStatus === 'Playing');
        if (playing.length)
            return playing.find(([n]) => n === this._recent)?.[1] ?? playing[0][1];
        return this._recent ? this._players.get(this._recent) : null;
    }

    isActive() {
        return [...this._players.values()].some(p => p.proxy.PlaybackStatus === 'Playing');
    }

    bubbleIcon() {
        return this._art(14);
    }

    _meta() {
        const md = this._player()?.proxy.Metadata ?? {};
        const get = k => md[k]?.deepUnpack?.() ?? md[k];
        const artists = get('xesam:artist');
        return {
            title: get('xesam:title') || 'Not Playing',
            artist: Array.isArray(artists) ? artists.join(', ') : (artists ?? ''),
            art: get('mpris:artUrl') ?? '',
        };
    }

    _art(size) {
        const {art} = this._meta();
        const i = new St.Icon({style_class: 'mackali-island-art', icon_size: size, y_align: Clutter.ActorAlign.CENTER});
        if (art)
            i.gicon = new Gio.FileIcon({file: Gio.File.new_for_uri(art)});
        else
            i.icon_name = 'audio-x-generic-symbolic';
        return i;
    }

    compact() {
        this._stopBars();
        const bars = new St.BoxLayout({style_class: 'mackali-island-bars', y_align: Clutter.ActorAlign.CENTER});
        this._bars = [0, 1, 2, 3].map(() => {
            const bar = new St.Widget({style_class: 'mackali-island-bar', y_align: Clutter.ActorAlign.CENTER});
            bar.set_pivot_point(0.5, 0.5);
            bars.add_child(bar);
            return bar;
        });
        this._startBars();
        return box([this._art(16), new St.Widget({x_expand: true, width: 36}), bars]);
    }

    _startBars() {
        this._barTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 320, () => {
            const playing = this.isActive();
            for (const bar of this._bars) {
                bar.ease({
                    scale_y: playing ? 0.3 + Math.random() * 0.7 : 0.3,
                    duration: 300,
                    mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
                });
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _stopBars() {
        if (this._barTimer)
            GLib.source_remove(this._barTimer);
        this._barTimer = 0;
        this._bars = [];
    }

    onHide() {
        this._stopBars();
    }

    _card() {
        const {title, artist} = this._meta();
        const proxy = this._player()?.proxy;
        const playing = proxy?.PlaybackStatus === 'Playing';
        this._titleLabel = label(title, 'mackali-island-title');
        this._artistLabel = label(artist, 'mackali-island-subtitle');
        const text = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        text.add_child(this._titleLabel);
        text.add_child(this._artistLabel);
        this._playButton = button(playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic',
            () => proxy?.PlayPauseAsync().catch(() => {}));
        const controls = box([
            button('media-skip-backward-symbolic', () => proxy?.PreviousAsync().catch(() => {})),
            this._playButton,
            button('media-skip-forward-symbolic', () => proxy?.NextAsync().catch(() => {})),
        ], 'mackali-island-controls');
        return box([this._art(48), text, controls], 'mackali-island-card-row');
    }

    // Keep an open card in step with the player (track change, play/pause)
    _refreshViews() {
        if (!this._titleLabel || this._titleLabel.get_stage() === null)
            return;
        const {title, artist} = this._meta();
        this._titleLabel.text = title;
        this._artistLabel.text = artist;
        const playing = this._player()?.proxy.PlaybackStatus === 'Playing';
        this._playButton.child.icon_name = playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
    }
}

// ---------------------------------------------------------------------------
// VPN / tunnels (NetworkManager VPNs, WireGuard and plain tun/tap such as openvpn's tun0)
// ---------------------------------------------------------------------------
export class VpnActivity extends Activity {
    constructor() {
        super('island-vpn', PRIORITY.vpn);
        this._tunnels = [];
        this._event = null;
        this.expanded = () => this._card();
        // The tunnel list is also part of the card behind the idle pill
        this.homeSection = () => this._card();
    }

    async start() {
        try {
            const {default: NM} = await import('gi://NM');
            this._NM = NM;
            this._client = await new Promise((resolve, reject) => {
                NM.Client.new_async(null, (_o, res) => {
                    try {
                        resolve(NM.Client.new_finish(res));
                    } catch (e) {
                        reject(e);
                    }
                });
            });
        } catch (e) {
            console.warn(`macKali island: NetworkManager unavailable: ${e.message}`);
            return;
        }
        if (!this.island)
            return;
        this._clientIds = ['device-added', 'device-removed', 'active-connection-added', 'active-connection-removed']
            .map(sig => this._client.connect(sig, () => this._scheduleSync()));
        this._tunnels = this._scan();
        this._watchDevices();
    }

    stop() {
        // NM objects have their own disconnect() (it takes a device offline), so never call
        // obj.disconnect(id) on them: use GObject's signal API explicitly
        this._clientIds?.forEach(id => GObject.signal_handler_disconnect(this._client, id));
        this._clientIds = null;
        this._unwatchDevices();
        if (this._syncTimer)
            GLib.source_remove(this._syncTimer);
        this._syncTimer = 0;
        this._client = null;
    }

    _watchDevices() {
        this._unwatchDevices();
        this._deviceIds = this._client.get_devices().map(d => [d, d.connect('notify::ip4-config', () => this._scheduleSync())]);
    }

    _unwatchDevices() {
        this._deviceIds?.forEach(([d, id]) => GObject.signal_handler_disconnect(d, id));
        this._deviceIds = null;
    }

    _isTunnel(device) {
        const T = this._NM.DeviceType;
        return [T.TUN, T.WIREGUARD, T.IP_TUNNEL].includes(device.get_device_type()) ||
            /^(tun|tap|wg|ppp)\d*/.test(device.get_iface() ?? '');
    }

    _scan() {
        const out = [];
        for (const d of this._client?.get_devices() ?? []) {
            if (!this._isTunnel(d))
                continue;
            const addr = d.get_ip4_config()?.get_addresses()?.[0]?.get_address();
            if (addr)
                out.push({iface: d.get_iface(), ip: addr});
        }
        for (const ac of this._client?.get_active_connections() ?? []) {
            if (!ac.get_vpn?.())
                continue;
            const addr = ac.get_ip4_config()?.get_addresses()?.[0]?.get_address();
            if (addr && !out.some(t => t.ip === addr))
                out.push({iface: ac.get_id(), ip: addr});
        }
        return out;
    }

    // NetworkManager sends bursts of changes; settle before comparing
    _scheduleSync() {
        if (this._syncTimer)
            return;
        this._syncTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
            this._syncTimer = 0;
            this._watchDevices();
            const before = new Set(this._tunnels.map(t => `${t.iface} ${t.ip}`));
            const now = this._scan();
            const after = new Set(now.map(t => `${t.iface} ${t.ip}`));
            const added = now.find(t => !before.has(`${t.iface} ${t.ip}`));
            const removed = this._tunnels.find(t => !after.has(`${t.iface} ${t.ip}`));
            this._tunnels = now;
            if (added)
                this._event = {up: true, ...added};
            else if (removed)
                this._event = {up: false, ...removed};
            if (added || removed)
                this.island?.flash(this, 4000);
            this.changed();
            return GLib.SOURCE_REMOVE;
        });
    }

    isActive() {
        return false; // shown on connect/disconnect (flash) and kept on the right by Kali's VPN IP indicator
    }

    compact() {
        const e = this._event ?? (this._tunnels[0] ? {up: true, ...this._tunnels[0]} : null);
        if (!e)
            return box([icon('network-vpn-disabled-symbolic'), label('No VPN', 'mackali-island-text')]);
        return box([
            icon(e.up ? 'network-vpn-symbolic' : 'network-vpn-disabled-symbolic', `mackali-island-icon ${e.up ? 'mackali-island-ok' : 'mackali-island-warn'}`),
            label(e.up ? `${e.iface} ${e.ip}` : `${e.iface} disconnected`, 'mackali-island-text'),
        ]);
    }

    _card() {
        const col = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'mackali-island-card-col'});
        col.add_child(label('Tunnels', 'mackali-island-title'));
        if (this._tunnels.length === 0)
            col.add_child(label('No VPN connected', 'mackali-island-subtitle'));
        for (const t of this._tunnels) {
            const copy = button('edit-copy-symbolic', () => {
                St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, t.ip);
                Main.osdWindowManager.showAll(Gio.ThemedIcon.new('edit-copy-symbolic'), `Copied ${t.ip}`, null, null);
            });
            col.add_child(box([label(t.iface, 'mackali-island-subtitle'), label(t.ip, 'mackali-island-title'), copy], 'mackali-island-card-row'));
        }
        return col;
    }
}

// ---------------------------------------------------------------------------
// Battery (UPower display device): plugged in / unplugged / low, shown for a few seconds
// ---------------------------------------------------------------------------
const UPOWER_IFACE = `<node><interface name="org.freedesktop.UPower.Device">
  <property name="State" type="u" access="read"/>
  <property name="Percentage" type="d" access="read"/>
  <property name="IsPresent" type="b" access="read"/>
  <property name="IconName" type="s" access="read"/>
</interface></node>`;
const UPowerProxy = Gio.DBusProxy.makeProxyWrapper(UPOWER_IFACE);
const UP_CHARGING = 1, UP_DISCHARGING = 2, UP_FULL = 4;
const LOW_LEVELS = [20, 10, 5];

export class BatteryActivity extends Activity {
    constructor() {
        super('island-battery', PRIORITY.battery);
    }

    start() {
        new UPowerProxy(Gio.DBus.system, 'org.freedesktop.UPower', '/org/freedesktop/UPower/devices/DisplayDevice', (proxy, error) => {
            if (error || !this.island)
                return;
            this._proxy = proxy;
            this._lastState = proxy.State;
            this._warned = new Set(LOW_LEVELS.filter(l => proxy.Percentage <= l));
            this._id = proxy.connect('g-properties-changed', () => this._onChange());
        });
    }

    stop() {
        if (this._proxy && this._id)
            this._proxy.disconnect(this._id);
        this._proxy = null;
        this._id = 0;
    }

    _onChange() {
        const p = this._proxy;
        if (!p?.IsPresent)
            return;
        const pct = Math.round(p.Percentage);
        const charging = p.State === UP_CHARGING || p.State === UP_FULL;
        const wasCharging = this._lastState === UP_CHARGING || this._lastState === UP_FULL;
        let show = false;
        if (p.State !== this._lastState && (charging !== wasCharging))
            show = true;
        if (charging) {
            this._warned.clear();
        } else {
            for (const level of LOW_LEVELS) {
                if (pct <= level && !this._warned.has(level)) {
                    this._warned.add(level);
                    show = true;
                }
            }
        }
        this._lastState = p.State;
        if (show)
            this.island?.flash(this, 3500);
    }

    compact() {
        const p = this._proxy;
        const pct = Math.round(p?.Percentage ?? 0);
        const charging = p?.State === UP_CHARGING || p?.State === UP_FULL;
        const low = !charging && pct <= LOW_LEVELS[0];
        const style = charging ? 'mackali-island-ok' : (low ? 'mackali-island-low' : '');
        return box([
            label(charging ? 'Charging' : (low ? 'Low Battery' : 'On Battery'), 'mackali-island-text'),
            new St.Widget({width: 10}),
            label(`${pct}%`, `mackali-island-text ${style}`),
            icon(p?.IconName || 'battery-symbolic', `mackali-island-icon ${style}`),
        ]);
    }
}

// ---------------------------------------------------------------------------
// Timer: started from the island's home card, countdown in the pill, pause / cancel in the card
// ---------------------------------------------------------------------------
export class TimerActivity extends Activity {
    constructor() {
        super('island-timer', PRIORITY.timer);
        this._remaining = 0;
        this._running = false;
        this._labels = [];
        this.expanded = () => this._card();
        this.homeSection = () => this._quickStart();
    }

    stop() {
        this._cancel(false);
    }

    isActive() {
        return this._remaining > 0;
    }

    bubbleIcon() {
        return icon('alarm-symbolic', 'mackali-island-warn');
    }

    _format() {
        const s = Math.max(0, Math.ceil(this._remaining));
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        const mm = h ? String(m).padStart(2, '0') : String(m);
        return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
    }

    _timeLabel(style) {
        const l = label(this._format(), style);
        this._labels.push(l);
        l.connect('destroy', () => (this._labels = this._labels.filter(x => x !== l)));
        return l;
    }

    begin(seconds) {
        this._remaining = seconds;
        this._run();
        this.island?.closeCard();
        this.changed();
    }

    _run() {
        this._running = true;
        this._endAt = GLib.get_monotonic_time() + this._remaining * GLib.USEC_PER_SEC;
        this._tick ??= GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            if (this._running)
                this._remaining = (this._endAt - GLib.get_monotonic_time()) / GLib.USEC_PER_SEC;
            this._labels.forEach(l => (l.text = this._format()));
            if (this._remaining <= 0) {
                this._tick = 0;
                this._done();
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _pause() {
        this._running = false;
        this._remaining = (this._endAt - GLib.get_monotonic_time()) / GLib.USEC_PER_SEC;
    }

    _cancel(sync = true) {
        if (this._tick)
            GLib.source_remove(this._tick);
        this._tick = 0;
        this._remaining = 0;
        this._running = false;
        if (sync)
            this.changed();
    }

    _done() {
        this._remaining = 0;
        this._running = false;
        try {
            global.display.get_sound_player().play_from_theme('complete', 'Timer done', null);
        } catch (e) {
            // no sound theme: the visual flash is enough
        }
        this._finished = true;
        this.island?.flash(this, 5000);
        this.changed();
    }

    compact() {
        if (this._finished && this._remaining <= 0) {
            this._finished = false;
            return box([icon('alarm-symbolic', 'mackali-island-icon mackali-island-warn'), label('Timer done', 'mackali-island-text')]);
        }
        return box([icon('alarm-symbolic', 'mackali-island-icon mackali-island-warn'), this._timeLabel('mackali-island-text mackali-island-warn')]);
    }

    _card() {
        const pause = button(this._running ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic', () => {
            if (this._running)
                this._pause();
            else
                this._run();
            pause.child.icon_name = this._running ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        });
        // As on macOS and iPhone: the name on the left, the time and its controls on the right,
        // so the row fills the card instead of leaving its right half empty
        const row = box([
            icon('alarm-symbolic', 'mackali-island-icon mackali-island-warn'),
            label('Timer', 'mackali-island-title'),
            new St.Widget({x_expand: true}),
            this._timeLabel('mackali-island-big mackali-island-warn'),
            pause,
            button('window-close-symbolic', () => {
                this._cancel();
                this.island?.closeCard();
            }),
        ], 'mackali-island-card-row');
        row.x_expand = true;
        for (const b of row.get_children().slice(-2))
            b.add_style_class_name('mackali-island-round');
        return row;
    }

    _quickStart() {
        const row = box([icon('alarm-symbolic', 'mackali-island-icon mackali-island-warn'), label('Timer', 'mackali-island-title')], 'mackali-island-card-row');
        for (const min of [1, 5, 10, 25]) {
            const b = new St.Button({style_class: 'mackali-island-chip', label: `${min} min`, can_focus: true});
            b.connect('clicked', () => this.begin(min * 60));
            row.add_child(b);
        }
        return row;
    }
}

// ---------------------------------------------------------------------------
// Notifications (optional, off by default: Control Center already shows macOS banners)
// ---------------------------------------------------------------------------
export class NotificationActivity extends Activity {
    constructor() {
        super('island-notifications', PRIORITY.notification);
        this._sources = new Map();
    }

    start() {
        this._trayId = Main.messageTray.connect('source-added', (_t, source) => this._watch(source));
        Main.messageTray.getSources().forEach(src => this._watch(src));
    }

    stop() {
        if (this._trayId)
            Main.messageTray.disconnect(this._trayId);
        this._trayId = 0;
        for (const [src, ids] of this._sources)
            ids.forEach(id => src.disconnect(id));
        this._sources.clear();
    }

    _watch(source) {
        if (this._sources.has(source))
            return;
        const ids = [
            source.connect('notification-request-banner', (_s, n) => this._show(n)),
            source.connect('destroy', () => this._sources.delete(source)),
        ];
        this._sources.set(source, ids);
    }

    _show(notification) {
        this._notification = notification;
        this.island?.flash(this, 4000);
    }

    compact() {
        const n = this._notification;
        const gicon = n?.gicon ?? n?.source?.icon ?? null;
        const glyph = new St.Icon({gicon, icon_size: 14, fallback_icon_name: 'dialog-information-symbolic', y_align: Clutter.ActorAlign.CENTER});
        const title = label((n?.title ?? '').slice(0, 40), 'mackali-island-text');
        return box([glyph, title]);
    }
}
