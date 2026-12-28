// Dynamic Island activities. Each reads its data inside the shell (no extra service).
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gvc from 'gi://Gvc';
import Pango from 'gi://Pango';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Volume from 'resource:///org/gnome/shell/ui/status/volume.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Activity} from './island.js';

// Priorities: higher wins the pill
const PRIORITY = {recording: 100, vpn: 80, mic: 70, timer: 60, media: 50, battery: 40, notification: 30};

function box(children, style = 'mackali-island-row', vertical = false) {
    const b = new St.BoxLayout({
        style_class: style,
        orientation: vertical ? Clutter.Orientation.VERTICAL : Clutter.Orientation.HORIZONTAL,
        y_align: Clutter.ActorAlign.CENTER,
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

function button(iconName, callback) {
    const glyph = new St.Icon({icon_name: iconName, icon_size: 16, style_class: 'mackali-island-button-icon'});
    const b = new St.Button({style_class: 'mackali-island-button', can_focus: true, child: glyph});
    b.connect('clicked', () => callback());
    return b;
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

const SCREENCAST_DIR_NAMES = [
    'Screencasts', 'Screencast',
    'Grabaciones de pantalla', 'Enregistrements d’écran', "Enregistrements d'écran",
    'Bildschirmaufnahmen', 'Registrazioni schermo', 'Gravações de tela', 'Gravações de ecrã',
    'Schermopnamen', 'Nagrania ekranu', 'Записи экрана',
    'スクリーンキャスト', '录屏', '화면 녹화',
];
const SCREENCAST_FILE_RE = /\.(mp4|webm|mkv)$/i;

function screencastsDir() {
    const videos = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_VIDEOS) ??
        GLib.build_filenamev([GLib.get_home_dir(), 'Videos']);
    for (const name of SCREENCAST_DIR_NAMES) {
        const path = GLib.build_filenamev([videos, name]);
        if (GLib.file_test(path, GLib.FileTest.IS_DIR))
            return path;
    }
    return GLib.file_test(videos, GLib.FileTest.IS_DIR) ? videos : null;
}

function findNewestScreencastAsync(dirPath, cancellable) {
    return new Promise(resolve => {
        if (!dirPath) {
            resolve(null);
            return;
        }
        try {
            const dir = Gio.File.new_for_path(dirPath);
            dir.enumerate_children_async(
                'standard::name,time::modified,time::modified-usec',
                Gio.FileQueryInfoFlags.NONE,
                GLib.PRIORITY_LOW,
                cancellable,
                (d, res) => {
                    let enumerator;
                    try {
                        enumerator = d.enumerate_children_finish(res);
                    } catch {
                        resolve(null);
                        return;
                    }
                    const nowSec = GLib.get_real_time() / GLib.USEC_PER_SEC;
                    let newest = null;
                    let newestMtime = 0;
                    const nextBatch = () => {
                        enumerator.next_files_async(64, GLib.PRIORITY_LOW, cancellable, (en, r) => {
                            let batch;
                            try {
                                batch = en.next_files_finish(r);
                            } catch {
                                en.close_async(GLib.PRIORITY_LOW, null, () => {});
                                resolve(newest ? Gio.File.new_for_path(GLib.build_filenamev([dirPath, newest])) : null);
                                return;
                            }
                            if (!batch || batch.length === 0) {
                                en.close_async(GLib.PRIORITY_LOW, null, () => {});
                                resolve(newest ? Gio.File.new_for_path(GLib.build_filenamev([dirPath, newest])) : null);
                                return;
                            }
                            for (const info of batch) {
                                const name = info.get_name();
                                if (!SCREENCAST_FILE_RE.test(name))
                                    continue;
                                const mtime = info.get_attribute_uint64('time::modified') +
                                    info.get_attribute_uint32('time::modified-usec') / 1e6;
                                if ((nowSec - mtime) <= 12 && mtime > newestMtime) {
                                    newestMtime = mtime;
                                    newest = name;
                                }
                            }
                            nextBatch();
                        });
                    };
                    nextBatch();
                },
            );
        } catch {
            resolve(null);
        }
    });
}

// ---------------------------------------------------------------------------
// Screen recording (GNOME's screenshot UI screencast): red dot + timer while
// recording, then flashes "Recording saved" with Open / Show in Files on stop.
// ---------------------------------------------------------------------------
export class RecordingActivity extends Activity {
    constructor() {
        super('island-recording', PRIORITY.recording);
        this._wasRecording = false;
        this._savedNotice = false;
        this._savedFile = null;
        this._savedDuration = '';
        this._expireTimer = 0;
        this._findTimer = 0;
        this._cancel = null;
        // Keep Home sections (Tunnels / Timer / Focus) below the recording bar inside the expanded notch
        this.showHomeBelow = true;
        this.expanded = () => this._card();
    }

    start() {
        this._cancel = new Gio.Cancellable();
        this._wasRecording = Boolean(Main.screenshotUI.screencast_in_progress);
        this._id = Main.screenshotUI.connect('notify::screencast-in-progress', () => this._sync());
        this._sync(true);
    }

    stop() {
        if (this._id)
            Main.screenshotUI.disconnect(this._id);
        this._id = 0;
        this._stopTimer();
        this._clearSaved();
        this._cancel?.cancel();
        this._cancel = null;
        this._wasRecording = false;
    }

    _clearSaved() {
        if (this._expireTimer)
            GLib.source_remove(this._expireTimer);
        this._expireTimer = 0;
        if (this._findTimer)
            GLib.source_remove(this._findTimer);
        this._findTimer = 0;
        this._savedNotice = false;
        this._savedFile = null;
        this._savedDuration = '';
    }

    _armExpire() {
        if (this._expireTimer)
            GLib.source_remove(this._expireTimer);
        this._expireTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 6, () => {
            const island = this.island;
            if (island?._card && island._activeTab?.id === 'now' && island._current === this)
                return GLib.SOURCE_CONTINUE;
            this._expireTimer = 0;
            this._savedNotice = false;
            this._savedFile = null;
            this._savedDuration = '';
            this.changed();
            return GLib.SOURCE_REMOVE;
        });
    }

    async _locateSavedFile(retry = true) {
        const cancel = this._cancel;
        if (!cancel || cancel.is_cancelled() || !this._savedNotice)
            return;
        const dirPath = screencastsDir();
        const file = await findNewestScreencastAsync(dirPath, cancel);
        if (cancel.is_cancelled() || !this._savedNotice || Main.screenshotUI.screencast_in_progress)
            return;
        if (file) {
            this._savedFile = file;
            this.island?.refresh(this);
            return;
        }
        if (retry) {
            if (this._findTimer)
                GLib.source_remove(this._findTimer);
            this._findTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 450, () => {
                this._findTimer = 0;
                this._locateSavedFile(false);
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _sync(initial = false) {
        const recording = Boolean(Main.screenshotUI.screencast_in_progress);
        if (recording) {
            this._clearSaved();
            this._stopTimer();
            this._startedAt = GLib.get_monotonic_time();
            this._tick = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                this._labels?.forEach(l => (l.text = this._elapsed()));
                return GLib.SOURCE_CONTINUE;
            });
            this._wasRecording = true;
            this.changed();
            return;
        }
        const finished = !initial && this._wasRecording;
        this._wasRecording = false;
        this._stopTimer();
        if (finished) {
            this._savedDuration = this._startedAt ? this._elapsed() : '';
            this._savedNotice = true;
            this._savedFile = null;
            this._armExpire();
            this.changed();
            this.island?.flash(this, 6000);
            this._locateSavedFile(true);
            return;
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
        return Boolean(Main.screenshotUI.screencast_in_progress) || this._savedNotice;
    }

    bubbleIcon() {
        if (Main.screenshotUI.screencast_in_progress)
            return icon('media-record-symbolic', 'mackali-island-record');
        return icon('camera-video-symbolic', 'mackali-island-ok');
    }

    compact() {
        if (Main.screenshotUI.screencast_in_progress) {
            return box([
                icon('media-record-symbolic', 'mackali-island-icon mackali-island-record'),
                this._timerLabel('mackali-island-text'),
            ]);
        }
        return box([
            icon('camera-video-symbolic', 'mackali-island-icon mackali-island-ok'),
            label(_('Recording saved'), 'mackali-island-text'),
        ]);
    }

    _card() {
        if (Main.screenshotUI.screencast_in_progress) {
            const title = label(_('Screen recording'), 'mackali-island-title');
            title.x_expand = true;
            title.x_align = Clutter.ActorAlign.START;
            const stop = button('media-playback-stop-symbolic', () => Main.screenshotUI.stopScreencast());
            stop.add_style_class_name('mackali-island-stop');
            return box([
                icon('media-record-symbolic', 'mackali-island-icon mackali-island-record'),
                title,
                this._timerLabel('mackali-island-subtitle'),
                stop,
            ], 'mackali-island-card-row');
        }
        const file = this._savedFile;
        const dirPath = screencastsDir();
        const parentDir = file?.get_parent?.() ?? (dirPath ? Gio.File.new_for_path(dirPath) : null);
        const buttons = [];
        if (file) {
            buttons.push(textButton(_('Open'), () => {
                openUri(file.get_uri());
                this.island?.closeCard();
            }));
        }
        if (parentDir) {
            buttons.push(textButton(_('Show in Files'), () => {
                openUri(parentDir.get_uri());
                this.island?.closeCard();
            }));
        }
        const sub = file
            ? file.get_basename()
            : (this._savedDuration ? `${_('Saved to Screencasts')} · ${this._savedDuration}` : _('Saved to Screencasts'));
        const colChildren = [
            label(_('Recording saved'), 'mackali-island-title'),
            label(sub, 'mackali-island-subtitle', true),
        ];
        if (buttons.length)
            colChildren.push(box(buttons, 'mackali-island-controls'));
        return box([
            icon('camera-video-symbolic', 'mackali-island-icon mackali-island-ok'),
            box(colChildren, 'mackali-island-card-col', true),
        ], 'mackali-island-card-row');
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
            const mode = self.island?._settings?.get_string('island-monitor') || 'primary';
            const targetIdx = mode === 'active'
                ? global.display.get_current_monitor()
                : Main.layoutManager.primaryIndex;
            if (monitorIndex !== targetIdx)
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
    }

    compact() {
        const parts = [new St.Icon({gicon: this._icon, style_class: 'mackali-island-icon', y_align: Clutter.ActorAlign.CENTER})];
        if (this._level !== null) {
            const track = new St.Widget({style_class: 'mackali-island-level', y_align: Clutter.ActorAlign.CENTER});
            const fill = new St.Widget({style_class: 'mackali-island-level-fill'});
            track.add_child(fill);
            const width = 90;
            track.set_width(width);
            const ratio = Math.max(0, Math.min(1, this._level / this._maxLevel));
            fill.set_width(Math.round(width * ratio));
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
        this._pendingPlayers = new Set();
        this._gen = 0;
        this._bars = [];
        this._artCache = new Map();
        this._artFetching = new Set();
        this._artSession = null;
        this._artCancel = null;
        this.expanded = () => this._card();
    }

    start() {
        const gen = ++this._gen;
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
                if (gen !== this._gen || !this._ownerId)
                    return;
                try {
                    const [names] = conn.call_finish(res).deepUnpack();
                    names.filter(n => n.startsWith(MPRIS_PREFIX)).forEach(n => this._addPlayer(n));
                } catch (e) {
                    console.warn(`macKali island: cannot list MPRIS players: ${e.message}`);
                }
            });
    }

    stop() {
        this._gen++;
        this._pendingPlayers.clear();
        this._artCancel?.cancel();
        this._artCancel = null;
        try {
            this._artSession?.abort();
        } catch {}
        this._artSession = null;
        this._artFetching.clear();
        this._artCache.clear();
        if (this._ownerId)
            this._dbus.signal_unsubscribe(this._ownerId);
        this._ownerId = 0;
        for (const name of [...this._players.keys()])
            this._removePlayer(name);
        this._stopBars();
    }

    _addPlayer(name) {
        if (this._players.has(name) || this._pendingPlayers.has(name))
            return;
        const gen = this._gen;
        this._pendingPlayers.add(name);
        PlayerProxy(Gio.DBus.session, name, '/org/mpris/MediaPlayer2', (proxy, error) => {
            const stillPending = this._pendingPlayers.delete(name);
            if (error || !stillPending || gen !== this._gen || !this._ownerId || this._players.has(name))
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
        this._pendingPlayers.delete(name);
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

    _fetchRemoteArt(url) {
        if (!url.startsWith('https://') || this._artCache.has(url) || this._artFetching.has(url))
            return;
        this._artFetching.add(url);
        if (!this._artSession)
            this._artSession = new Soup.Session({timeout: 8});
        if (!this._artCancel)
            this._artCancel = new Gio.Cancellable();
        const cancel = this._artCancel;
        const gen = this._gen;
        try {
            const msg = Soup.Message.new('GET', url);
            msg.request_headers.append('User-Agent', 'macKali-GNOME-Extension/2.2');
            this._artSession.send_and_read_async(msg, GLib.PRIORITY_LOW, cancel, (sess, res) => {
                this._artFetching.delete(url);
                if (gen !== this._gen || cancel.is_cancelled())
                    return;
                try {
                    const bytes = sess.send_and_read_finish(res);
                    if (msg.get_status() !== Soup.Status.OK || !bytes)
                        return;
                    // Guard memory: ignore artwork larger than 1 MB
                    if (bytes.get_size() === 0 || bytes.get_size() > 1048576)
                        return;
                    if (this._artCache.size >= 8) {
                        const oldest = this._artCache.keys().next().value;
                        this._artCache.delete(oldest);
                    }
                    this._artCache.set(url, new Gio.BytesIcon({bytes}));
                    if (this.island?._current === this)
                        this.island.refresh(this);
                    if (this._artIcon && this._meta().art === url)
                        this._artIcon.gicon = this._artCache.get(url);
                } catch {}
            });
        } catch {
            this._artFetching.delete(url);
        }
    }

    _art(size) {
        const {art} = this._meta();
        const i = new St.Icon({
            style_class: 'mackali-island-art',
            icon_size: size,
            fallback_icon_name: 'audio-x-generic-symbolic',
            y_align: Clutter.ActorAlign.CENTER,
        });
        if (art && art.startsWith('file://')) {
            i.gicon = new Gio.FileIcon({file: Gio.File.new_for_uri(art)});
        } else if (art && art.startsWith('https://')) {
            const cached = this._artCache.get(art);
            if (cached) {
                i.gicon = cached;
            } else {
                i.icon_name = 'audio-x-generic-symbolic';
                this._fetchRemoteArt(art);
            }
        } else {
            i.icon_name = 'audio-x-generic-symbolic';
        }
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
        const playing = this._player()?.proxy?.PlaybackStatus === 'Playing';
        const titleLabel = label(title, 'mackali-island-title');
        const artistLabel = label(artist, 'mackali-island-subtitle');
        const text = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        text.add_child(titleLabel);
        text.add_child(artistLabel);
        const playButton = button(playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic',
            () => this._player()?.proxy?.PlayPauseAsync().catch(() => {}));
        const controls = box([
            button('media-skip-backward-symbolic', () => this._player()?.proxy?.PreviousAsync().catch(() => {})),
            playButton,
            button('media-skip-forward-symbolic', () => this._player()?.proxy?.NextAsync().catch(() => {})),
        ], 'mackali-island-controls');
        const artIcon = this._art(48);
        this._titleLabel = titleLabel;
        this._artistLabel = artistLabel;
        this._playButton = playButton;
        this._artIcon = artIcon;
        const row = box([artIcon, text, controls], 'mackali-island-card-row');
        row.connect('destroy', () => {
            if (this._artIcon === artIcon)
                this._artIcon = null;
            if (this._titleLabel === titleLabel)
                this._titleLabel = null;
            if (this._artistLabel === artistLabel)
                this._artistLabel = null;
            if (this._playButton === playButton)
                this._playButton = null;
        });
        return row;
    }

    // Keep an open card in step with the player (track change, play/pause)
    _refreshViews() {
        if (!this._titleLabel || !this._artistLabel || !this._playButton)
            return;
        const {title, artist, art} = this._meta();
        this._titleLabel.text = title;
        this._artistLabel.text = artist;
        if (this._artIcon) {
            if (art && art.startsWith('file://')) {
                this._artIcon.gicon = new Gio.FileIcon({file: Gio.File.new_for_uri(art)});
            } else if (art && art.startsWith('https://')) {
                const cached = this._artCache.get(art);
                if (cached)
                    this._artIcon.gicon = cached;
                else
                    this._fetchRemoteArt(art);
            } else {
                this._artIcon.gicon = null;
                this._artIcon.icon_name = 'audio-x-generic-symbolic';
            }
        }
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
        const gen = (this._gen = (this._gen ?? 0) + 1);
        let client;
        try {
            const {default: NM} = await import('gi://NM');
            this._NM = NM;
            client = await new Promise((resolve, reject) => {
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
        if (gen !== this._gen || !this.enabled || !this.island)
            return;
        this._client = client;
        this._clientIds = ['device-added', 'device-removed', 'active-connection-added', 'active-connection-removed']
            .map(sig => this._client.connect(sig, () => this._scheduleSync()));
        this._tunnels = this._scan();
        this._watchDevices();
    }

    stop() {
        this._gen = (this._gen ?? 0) + 1;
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
        this._deviceIds = [];
        for (const d of this._client.get_devices()) {
            this._deviceIds.push([d, d.connect('notify::ip4-config', () => this._scheduleSync())]);
            this._deviceIds.push([d, d.connect('notify::ip6-config', () => this._scheduleSync())]);
        }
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

    _tunnelAddress(obj) {
        return obj.get_ip4_config()?.get_addresses()?.[0]?.get_address() ??
            obj.get_ip6_config()?.get_addresses()?.[0]?.get_address() ??
            null;
    }

    _scan() {
        const out = [];
        for (const d of this._client?.get_devices() ?? []) {
            if (!this._isTunnel(d))
                continue;
            const addr = this._tunnelAddress(d);
            if (addr)
                out.push({iface: d.get_iface(), ip: addr});
        }
        for (const ac of this._client?.get_active_connections() ?? []) {
            if (!ac.get_vpn?.())
                continue;
            const addr = this._tunnelAddress(ac);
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
                const gicon = Gio.ThemedIcon.new('edit-copy-symbolic');
                if (typeof Main.osdWindowManager.showAll === 'function')
                    Main.osdWindowManager.showAll(gicon, `${_('Copied')} ${t.ip}`, null, null);
                else
                    Main.osdWindowManager.show?.(Main.layoutManager.primaryIndex, gicon, `${_('Copied')} ${t.ip}`, null, null);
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
        const gen = (this._gen = (this._gen ?? 0) + 1);
        new UPowerProxy(Gio.DBus.system, 'org.freedesktop.UPower', '/org/freedesktop/UPower/devices/DisplayDevice', (proxy, error) => {
            if (error || gen !== this._gen || !this.enabled || !this.island)
                return;
            this._proxy = proxy;
            this._lastState = proxy.State;
            this._warned = new Set(LOW_LEVELS.filter(l => proxy.Percentage <= l));
            this._id = proxy.connect('g-properties-changed', () => this._onChange());
        });
    }

    stop() {
        this._gen = (this._gen ?? 0) + 1;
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
        this._finished = false;
        this._doneTimer = 0;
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

    begin(seconds, modeLabel = null) {
        if (this._doneTimer) {
            GLib.source_remove(this._doneTimer);
            this._doneTimer = 0;
        }
        this._finished = false;
        this._remaining = seconds;
        this._modeLabel = modeLabel;
        this._run();
        this.island?.closeCard();
        this.changed();
    }

    _run() {
        this._running = true;
        this._endAt = GLib.get_monotonic_time() + this._remaining * GLib.USEC_PER_SEC;
        if (!this._tick) {
            this._tick = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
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
    }

    _pause() {
        this._running = false;
        this._remaining = Math.max(0, (this._endAt - GLib.get_monotonic_time()) / GLib.USEC_PER_SEC);
        if (this._tick) {
            GLib.source_remove(this._tick);
            this._tick = 0;
        }
        this._labels.forEach(l => (l.text = this._format()));
    }

    _cancel(sync = true) {
        if (this._tick)
            GLib.source_remove(this._tick);
        this._tick = 0;
        if (this._doneTimer)
            GLib.source_remove(this._doneTimer);
        this._doneTimer = 0;
        this._finished = false;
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
        if (this._doneTimer)
            GLib.source_remove(this._doneTimer);
        this._doneTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5200, () => {
            this._doneTimer = 0;
            this._finished = false;
            return GLib.SOURCE_REMOVE;
        });
        this.island?.flash(this, 5000);
        this.changed();
    }

    compact() {
        if (this._finished && this._remaining <= 0)
            return box([icon('alarm-symbolic', 'mackali-island-icon mackali-island-warn'), label('Timer done', 'mackali-island-text')]);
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
            label(this._modeLabel || _('Timer'), 'mackali-island-title'),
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
        const col = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'mackali-island-card-col',
            x_expand: true,
        });
        const row = box([
            icon('alarm-symbolic', 'mackali-island-icon mackali-island-warn'),
            label(_('Timer'), 'mackali-island-title'),
            new St.Widget({x_expand: true}),
        ], 'mackali-island-card-row');
        const controls = box([], 'mackali-island-timer-controls');
        const presets = [
            [5, '5m', null],
            [15, '15m', null],
            [25, '25m', _('Pomodoro')],
        ];
        for (const [min, text, tag] of presets) {
            const b = new St.Button({
                style_class: 'mackali-island-chip',
                label: text,
                accessible_name: tag ? `${tag} (${min} min)` : `${min} min`,
                can_focus: true,
            });
            b.connect('clicked', () => this.begin(min * 60, tag));
            controls.add_child(b);
        }
        const entry = new St.Entry({
            style_class: 'mackali-island-entry mackali-island-timer-entry',
            hint_text: _('min'),
            can_focus: true,
        });
        const startCustom = () => {
            const mins = Number(entry.get_text().trim());
            if (Number.isFinite(mins) && mins >= 1 && mins <= 720) {
                this.island?.releaseKeyboard();
                this.begin(Math.round(mins * 60), null);
            }
        };
        entry.connect('button-press-event', () => {
            this.island?.acquireKeyboard(entry);
            return Clutter.EVENT_PROPAGATE;
        });
        entry.clutter_text.connect('activate', startCustom);
        const goBtn = new St.Button({
            style_class: 'mackali-island-chip',
            label: '+',
            accessible_name: _('Start custom timer'),
            can_focus: true,
        });
        goBtn.connect('clicked', startCustom);
        controls.add_child(entry);
        controls.add_child(goBtn);
        row.add_child(controls);
        col.add_child(row);
        return col;
    }
}

// ---------------------------------------------------------------------------
// Quick Audio Output, Mic Mute controls & Live Mic/Call indicator (Gvc.MixerControl — zero polling)
// ---------------------------------------------------------------------------
const IGNORED_MIC_APPS = new Set([
    'org.gnome.Settings',
    'gnome-control-center',
    'org.pulseaudio.pavucontrol',
    'pavucontrol',
    'PulseAudio Volume Control',
    'gsd-media-keys',
]);

export class AudioActivity extends Activity {
    constructor() {
        super('island-audio', PRIORITY.mic);
        this._control = null;
        this._ctlIds = [];
        this._sinkId = 0;
        this._sourceId = 0;
        this._sink = null;
        this._source = null;
        this._outBtn = null;
        this._muteBtn = null;
        this._micBtn = null;
        this._micCardTitle = null;
        this._micCardIcon = null;
        this._micCardMuteBtn = null;
        this._micStreams = [];
        this._micStartedAt = 0;
        this._micTick = 0;
        this._micLabels = [];
        this.showHomeBelow = true;
        this.homeSection = () => this._section();
        this.expanded = () => this._micCard();
    }

    start() {
        try {
            this._control = Volume.getMixerControl();
        } catch {
            this._control = null;
            return;
        }
        if (!this._control)
            return;
        const bindStreams = () => {
            this._bindStreams();
            this._refreshUi();
            this._syncMicStreams();
        };
        this._ctlIds = [
            this._control.connect('state-changed', bindStreams),
            this._control.connect('default-sink-changed', bindStreams),
            this._control.connect('default-source-changed', bindStreams),
            this._control.connect('output-added', () => this._refreshUi()),
            this._control.connect('output-removed', () => this._refreshUi()),
            this._control.connect('active-output-update', () => this._refreshUi()),
            this._control.connect('stream-added', () => this._syncMicStreams()),
            this._control.connect('stream-removed', () => this._syncMicStreams()),
        ];
        this._bindStreams();
        this._syncMicStreams();
    }

    stop() {
        this._stopMicTimer();
        this._micStreams = [];
        this._micStartedAt = 0;
        this._unbindStreams();
        if (this._control) {
            for (const id of this._ctlIds) {
                try {
                    this._control.disconnect(id);
                } catch {}
            }
        }
        this._ctlIds = [];
        this._control = null;
        this._outBtn = this._muteBtn = this._micBtn = null;
        this._micCardTitle = this._micCardIcon = this._micCardMuteBtn = null;
    }

    _unbindStreams() {
        if (this._sink && this._sinkId) {
            try {
                this._sink.disconnect(this._sinkId);
            } catch {}
        }
        if (this._source && this._sourceId) {
            try {
                this._source.disconnect(this._sourceId);
            } catch {}
        }
        this._sink = this._source = null;
        this._sinkId = this._sourceId = 0;
    }

    _bindStreams() {
        this._unbindStreams();
        if (!this._control)
            return;
        try {
            this._sink = this._control.get_default_sink();
            if (this._sink)
                this._sinkId = this._sink.connect('notify::is-muted', () => this._refreshUi());
            this._source = this._control.get_default_source();
            if (this._source) {
                this._sourceId = this._source.connect('notify::is-muted', () => {
                    this._refreshUi();
                    if (this._micStreams.length > 0)
                        this.island?.refresh(this);
                });
            }
        } catch {}
    }

    _isRealMicStream(stream) {
        if (!(stream instanceof Gvc.MixerSourceOutput))
            return false;
        if (stream.is_event_stream)
            return false;
        const appId = stream.application_id || '';
        const name = stream.name || '';
        const desc = (stream.description || '').toLowerCase();
        if (IGNORED_MIC_APPS.has(appId) || IGNORED_MIC_APPS.has(name))
            return false;
        if (desc.includes('peak detect'))
            return false;
        return true;
    }

    _syncMicStreams() {
        if (!this._control)
            return;
        let next = [];
        try {
            next = this._control.get_source_outputs().filter(s => this._isRealMicStream(s));
        } catch {
            next = [];
        }
        const wasActive = this._micStreams.length > 0;
        const prevApp = this._micAppName();
        this._micStreams = next;
        const nowActive = next.length > 0;

        if (!wasActive && nowActive) {
            this._stopMicTimer();
            this._micStartedAt = GLib.get_monotonic_time();
            this._micTick = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                this._micLabels?.forEach(l => (l.text = this._micElapsed()));
                return GLib.SOURCE_CONTINUE;
            });
            this.changed();
        } else if (wasActive && !nowActive) {
            this._stopMicTimer();
            this._micStartedAt = 0;
            this.changed();
        } else if (nowActive && this._micAppName() !== prevApp) {
            this.island?.refresh(this);
        }
    }

    _stopMicTimer() {
        if (this._micTick)
            GLib.source_remove(this._micTick);
        this._micTick = 0;
        this._micLabels = [];
    }

    _micElapsed() {
        const s = Math.floor((GLib.get_monotonic_time() - (this._micStartedAt || GLib.get_monotonic_time())) / GLib.USEC_PER_SEC);
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }

    _micTimerLabel(style) {
        const l = label(this._micElapsed(), style);
        this._micLabels ??= [];
        this._micLabels.push(l);
        l.connect('destroy', () => (this._micLabels = this._micLabels?.filter(x => x !== l)));
        return l;
    }

    _micAppName() {
        const s = this._micStreams[0];
        if (!s)
            return _('Mic');
        const raw = (s.name || s.application_id || _('Mic')).replace(/^org\.[^.]+\./, '');
        return raw.length > 14 ? `${raw.slice(0, 12)}…` : raw;
    }

    isActive() {
        return this._micStreams.length > 0;
    }

    bubbleIcon() {
        const muted = Boolean(this._source?.is_muted);
        return icon(
            muted ? 'microphone-sensitivity-muted-symbolic' : 'audio-input-microphone-symbolic',
            muted ? 'mackali-island-record' : 'mackali-island-warn',
        );
    }

    compact() {
        const muted = Boolean(this._source?.is_muted);
        return box([
            icon(
                muted ? 'microphone-sensitivity-muted-symbolic' : 'audio-input-microphone-symbolic',
                `mackali-island-icon ${muted ? 'mackali-island-record' : 'mackali-island-warn'}`,
            ),
            label(this._micAppName(), 'mackali-island-text'),
            this._micTimerLabel('mackali-island-subtitle'),
        ]);
    }

    _micCard() {
        const muted = Boolean(this._source?.is_muted);
        const micIcon = icon(
            muted ? 'microphone-sensitivity-muted-symbolic' : 'audio-input-microphone-symbolic',
            `mackali-island-icon ${muted ? 'mackali-island-record' : 'mackali-island-warn'}`,
        );
        const title = label(
            muted ? `${this._micAppName()} · ${_('Mic muted')}` : `${this._micAppName()} · ${_('Mic active')}`,
            'mackali-island-title',
        );
        title.x_expand = true;
        title.x_align = Clutter.ActorAlign.START;
        const muteBtn = button(
            muted ? 'microphone-sensitivity-muted-symbolic' : 'audio-input-microphone-symbolic',
            () => {
                if (this._source) {
                    this._source.change_is_muted(!this._source.is_muted);
                    this._refreshUi();
                    this.island?.refresh(this);
                }
            },
        );
        if (muted)
            muteBtn.add_style_class_name('mackali-island-active-chip');
        this._micCardIcon = micIcon;
        this._micCardTitle = title;
        this._micCardMuteBtn = muteBtn;
        const row = box([
            micIcon,
            title,
            this._micTimerLabel('mackali-island-subtitle'),
            muteBtn,
        ], 'mackali-island-card-row');
        row.connect('destroy', () => {
            if (this._micCardIcon === micIcon)
                this._micCardIcon = null;
            if (this._micCardTitle === title)
                this._micCardTitle = null;
            if (this._micCardMuteBtn === muteBtn)
                this._micCardMuteBtn = null;
        });
        return row;
    }

    _outputs() {
        if (!this._control)
            return [];
        const out = [];
        // Gvc.MixerControl assigns incrementing UI device IDs; enumerate via get_sinks + lookup_output_id
        try {
            const seen = new Set();
            for (const s of this._control.get_sinks()) {
                const dev = this._control.lookup_device_from_stream(s);
                if (dev && !seen.has(dev.get_id())) {
                    seen.add(dev.get_id());
                    out.push(dev);
                }
            }
        } catch {}
        return out;
    }

    _cycleOutput() {
        if (!this._control)
            return;
        const devs = this._outputs();
        if (devs.length < 2)
            return;
        const curDev = this._sink ? this._control.lookup_device_from_stream(this._sink) : null;
        const curIdx = curDev ? devs.findIndex(d => d.get_id() === curDev.get_id()) : -1;
        const next = devs[(curIdx + 1) % devs.length];
        try {
            this._control.change_output(next);
        } catch {}
        this._refreshUi();
    }

    _activeOutputName() {
        try {
            if (this._sink && this._control) {
                const dev = this._control.lookup_device_from_stream(this._sink);
                const desc = dev?.get_description?.() || this._sink.get_description?.();
                if (desc)
                    return desc.length > 17 ? `${desc.slice(0, 15)}…` : desc;
            }
        } catch {}
        return _('Audio Output');
    }

    _refreshUi() {
        if (this._outBtn)
            this._outBtn.label = this._activeOutputName();
        if (this._muteBtn) {
            const muted = Boolean(this._sink?.is_muted);
            this._muteBtn.child.icon_name = muted ? 'audio-volume-muted-symbolic' : 'audio-volume-high-symbolic';
            if (muted)
                this._muteBtn.add_style_class_name('mackali-island-active-chip');
            else
                this._muteBtn.remove_style_class_name('mackali-island-active-chip');
        }
        if (this._micBtn) {
            const muted = Boolean(this._source?.is_muted);
            this._micBtn.child.icon_name = muted ? 'microphone-sensitivity-muted-symbolic' : 'audio-input-microphone-symbolic';
            if (muted)
                this._micBtn.add_style_class_name('mackali-island-active-chip');
            else
                this._micBtn.remove_style_class_name('mackali-island-active-chip');
        }
        if (this._micCardMuteBtn) {
            const muted = Boolean(this._source?.is_muted);
            this._micCardMuteBtn.child.icon_name = muted ? 'microphone-sensitivity-muted-symbolic' : 'audio-input-microphone-symbolic';
            if (muted)
                this._micCardMuteBtn.add_style_class_name('mackali-island-active-chip');
            else
                this._micCardMuteBtn.remove_style_class_name('mackali-island-active-chip');
            if (this._micCardTitle)
                this._micCardTitle.text = muted ? `${this._micAppName()} · ${_('Mic muted')}` : `${this._micAppName()} · ${_('Mic active')}`;
            if (this._micCardIcon) {
                this._micCardIcon.icon_name = muted ? 'microphone-sensitivity-muted-symbolic' : 'audio-input-microphone-symbolic';
                this._micCardIcon.style_class = `mackali-island-icon ${muted ? 'mackali-island-record' : 'mackali-island-warn'}`;
            }
        }
    }

    _section() {
        const outBtn = new St.Button({
            style_class: 'mackali-island-chip',
            label: this._activeOutputName(),
            accessible_name: _('Switch audio output'),
            can_focus: true,
        });
        outBtn.connect('clicked', () => this._cycleOutput());

        const muteBtn = button('audio-volume-high-symbolic', () => {
            if (this._sink) {
                this._sink.change_is_muted(!this._sink.is_muted);
                this._refreshUi();
            }
        });
        muteBtn.accessible_name = _('Toggle audio mute');

        const micBtn = button('audio-input-microphone-symbolic', () => {
            if (this._source) {
                this._source.change_is_muted(!this._source.is_muted);
                this._refreshUi();
            }
        });
        micBtn.accessible_name = _('Toggle microphone mute');

        this._outBtn = outBtn;
        this._muteBtn = muteBtn;
        this._micBtn = micBtn;
        this._refreshUi();

        const row = box([
            icon('audio-speakers-symbolic', 'mackali-island-icon'),
            label(_('Audio'), 'mackali-island-title'),
            new St.Widget({x_expand: true}),
            outBtn,
            muteBtn,
            micBtn,
        ], 'mackali-island-card-row');
        row.connect('destroy', () => {
            if (this._outBtn === outBtn)
                this._outBtn = null;
            if (this._muteBtn === muteBtn)
                this._muteBtn = null;
            if (this._micBtn === micBtn)
                this._micBtn = null;
        });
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
        this.onClick = () => this._activate();
    }

    _activate() {
        const n = this._notification;
        this._notification = null;
        if (n) {
            try {
                n.activate?.();
            } catch {}
        }
        this.changed();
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
        this._notification = null;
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
