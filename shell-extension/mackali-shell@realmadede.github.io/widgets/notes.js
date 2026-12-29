// macOS Tahoe Apple Notes Liquid Glass Desktop Widget (1x1 Small or 2x1 Medium)
// Iconic vivid Apple yellow header cap + white mini-notepad glyph + crystal-clear
// lined Liquid Glass body. 100% offline & EGO-compliant (async Gio.File + FileMonitor).
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';
import cairo from 'cairo';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {GlassWidgetCard, SQ_H, SQ_W, WIDE_H, WIDE_W, WIDGET_RADIUS} from './glass.js';
import {roundedRectPath} from './weather.js';

const HEADER_H = 38;
const LINE_PITCH = 21;
const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

function notesDirPath() {
    return GLib.build_filenamev([GLib.get_user_data_dir(), 'macKali', 'notes']);
}

function isLightScheme(iface) {
    try {
        const s = iface || new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        return s.get_string('color-scheme') === 'prefer-light';
    } catch {
        return false;
    }
}

function stripMd(line) {
    return line
        .trim()
        .replace(/^(- \[[ xX]\]\s+|[-*]\s+|#{1,3}\s+)/, '')
        .trim();
}

function parseMarkdownNote(fileName, content, mtime) {
    let title = '';
    let folder = 'General';
    let pinned = false;
    let trashed = false;
    let updated = mtime || 0;
    let body = content;

    if (content.startsWith('---\n')) {
        const end = content.indexOf('\n---\n', 4);
        if (end > 0) {
            const header = content.slice(4, end);
            body = content.slice(end + 5);
            for (const line of header.split('\n')) {
                const idx = line.indexOf(':');
                if (idx <= 0)
                    continue;
                const k = line.slice(0, idx).trim();
                const v = line.slice(idx + 1).trim();
                if (k === 'title')
                    title = v;
                else if (k === 'folder' && v)
                    folder = v;
                else if (k === 'pinned')
                    pinned = v === 'true' || v === '1';
                else if (k === 'trashed')
                    trashed = v === 'true' || v === '1';
                else if (k === 'updated') {
                    const n = parseInt(v, 10);
                    if (Number.isFinite(n))
                        updated = n;
                }
            }
        }
    }

    const bodyLines = body
        .split('\n')
        .map(l => l.trim())
        .filter(l => l.length > 0 && !l.startsWith('```'));

    let displayTitle = title.trim();
    let previewLines = bodyLines.map(stripMd).filter(Boolean);
    if (!displayTitle && previewLines.length > 0) {
        displayTitle = previewLines[0].slice(0, 48);
        previewLines = previewLines.slice(1);
    }
    if (!displayTitle)
        displayTitle = _('Untitled Note');

    const checklist = [];
    const rawLines = body.split('\n');
    for (let i = 0; i < rawLines.length; i++) {
        const m = rawLines[i].match(/^(\s*- \[)([ xX])(\]\s+)(.*)$/);
        if (m)
            checklist.push({lineIndex: i, done: m[2].toLowerCase() === 'x', text: m[4].trim()});
    }

    return {
        fileName,
        title,
        displayTitle,
        folder,
        pinned,
        trashed,
        updated,
        body,
        previewLines,
        snippet: previewLines[0] || _('No additional text'),
        checklist,
    };
}

function launchNotesApp(args = [], fallbackFilePath = null) {
    const homeBin = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'mackali-notes']);
    const prog = GLib.file_test(homeBin, GLib.FileTest.IS_EXECUTABLE)
        ? homeBin
        : GLib.find_program_in_path('mackali-notes');
    if (prog) {
        try {
            Gio.Subprocess.new([prog, ...args], Gio.SubprocessFlags.NONE);
            return;
        } catch (e) {
            console.error(`macKali widgets: cannot launch mackali-notes: ${e.message}`);
        }
    }
    if (fallbackFilePath) {
        try {
            Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(fallbackFilePath).get_uri(), null);
        } catch {}
    }
}

export class NotesWidget extends GlassWidgetCard {
    constructor(opts) {
        const isMedium = opts.size === 'medium';
        const width = isMedium ? WIDE_W : SQ_W;
        const height = isMedium ? WIDE_H : SQ_H;
        super({
            ...opts,
            id: 'notes',
            title: _('Notes'),
            width,
            height,
            styleClass: 'mackali-widget-notes',
        });
        this._settings = opts.settings;
        this._isMedium = isMedium;
        this._notes = [];
        this._dirPath = notesDirPath();
        this._monitor = null;
        this._monitorId = 0;
        this._parentMonitor = null;
        this._parentMonitorId = 0;
        this._reloadCancel = null;
        this._debounceId = 0;

        // Vivid Apple yellow cap + crystal-clear ruled notepad glass inside _blurHost
        // so our exact LiquidGlassEffect squircle, 3D rim, and auto-monochrome cover it cleanly.
        this._bgCanvas = new St.DrawingArea({width, height, reactive: false});
        this._bgCanvas.connect('repaint', area => this._drawBg(area));
        this.addBackdropOverlay(this._bgCanvas);

        const root = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'mackali-notes-fg',
            x_expand: true,
            y_expand: true,
        });

        // Header bar: macOS white rounded mini-notepad icon + bold dark "Notes" + "+" button
        const header = new St.BoxLayout({
            style_class: 'mackali-notes-header',
            height: HEADER_H,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const iconCanvas = new St.DrawingArea({
            width: 21,
            height: 21,
            y_align: Clutter.ActorAlign.CENTER,
            reactive: false,
        });
        iconCanvas.connect('repaint', area => this._drawHeaderIcon(area));

        this._headerTitle = new St.Label({
            text: _('Notes'),
            style_class: 'mackali-notes-header-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._headerTitle.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        const addBtn = new St.Button({
            style_class: 'mackali-notes-add-btn',
            label: '+',
            accessible_name: _('New Note'),
            y_align: Clutter.ActorAlign.CENTER,
            can_focus: true,
            reactive: true,
        });
        addBtn.connect('clicked', () => launchNotesApp(['--new']));

        header.add_child(iconCanvas);
        header.add_child(this._headerTitle);
        header.add_child(addBtn);
        root.add_child(header);

        // Crystal-clear ruled body area
        this._bodyBox = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'mackali-notes-body',
            x_expand: true,
            y_expand: true,
        });
        root.add_child(this._bodyBox);
        this.surface.add_child(root);

        this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._schemeId = this._iface.connect('changed::color-scheme', () => {
            this._bgCanvas?.queue_repaint();
            this._renderNotes();
        });

        this._modeId = this._settings.settings_schema?.has_key('widgets-notes-mode')
            ? this._settings.connect('changed::widgets-notes-mode', () => this._renderNotes())
            : 0;

        this._setupMonitor();
        this._loadNotesAsync();
    }

    _drawHeaderIcon(area) {
        const cr = area.get_context();
        const [sw, sh] = area.get_surface_size();
        cr.save();
        if (sw > 0 && sh > 0)
            cr.scale(sw / 21, sh / 21);

        // Classic macOS Notes white rounded square mini-icon
        roundedRectPath(cr, 1, 1, 19, 19, 5);
        cr.setSourceRGBA(1, 1, 1, 0.94);
        cr.fill();

        // Three neat horizontal notepad lines inside the white square
        cr.setSourceRGBA(0.32, 0.24, 0.04, 0.58);
        cr.setLineWidth(1.5);
        cr.setLineCap(cairo.LineCap.ROUND);
        for (const y of [6.5, 10.5, 14.5]) {
            cr.moveTo(5.2, y);
            cr.lineTo(15.8, y);
            cr.stroke();
        }
        cr.restore();
        cr.$dispose();
    }

    _drawBg(area) {
        const cr = area.get_context();
        const [sw, sh] = area.get_surface_size();
        const w = this.width;
        const h = this.height;
        const light = isLightScheme(this._iface);

        cr.save();
        if (sw > 0 && sh > 0)
            cr.scale(sw / w, sh / h);
        if (!this._clipEffect) {
            roundedRectPath(cr, 0, 0, w, h, WIDGET_RADIUS);
            cr.clip();
        }

        // Pure crystal-clear Tahoe Liquid Glass body (gentle top frost fading to transparent glass)
        const bodyGrad = new cairo.LinearGradient(0, HEADER_H, 0, h);
        if (light) {
            bodyGrad.addColorStopRGBA(0, 1.0, 1.0, 1.0, 0.34);
            bodyGrad.addColorStopRGBA(0.65, 1.0, 1.0, 1.0, 0.18);
            bodyGrad.addColorStopRGBA(1, 1.0, 1.0, 1.0, 0.08);
        } else {
            bodyGrad.addColorStopRGBA(0, 1.0, 1.0, 1.0, 0.14);
            bodyGrad.addColorStopRGBA(0.60, 0.96, 0.97, 1.0, 0.07);
            bodyGrad.addColorStopRGBA(1, 0.90, 0.93, 0.98, 0.03);
        }
        cr.setSource(bodyGrad);
        cr.rectangle(0, HEADER_H, w, h - HEADER_H);
        cr.fill();

        // Iconic subtle horizontal ruled notepad lines fading softly toward the bottom edge
        cr.setLineWidth(0.9);
        for (let y = HEADER_H + 26; y < h - 10; y += LINE_PITCH) {
            const fade = Math.max(0.18, 1.0 - (y - HEADER_H) / (h - HEADER_H) * 0.55);
            if (light)
                cr.setSourceRGBA(0.12, 0.10, 0.08, 0.10 * fade);
            else
                cr.setSourceRGBA(1.0, 1.0, 1.0, 0.15 * fade);
            cr.moveTo(12, y);
            cr.lineTo(w - 12, y);
            cr.stroke();
        }

        // Signature vivid macOS Apple Notes golden-yellow top cap
        const headGrad = new cairo.LinearGradient(0, 0, 0, HEADER_H);
        headGrad.addColorStopRGBA(0, 0.99, 0.82, 0.06, 0.94);
        headGrad.addColorStopRGBA(1, 0.93, 0.72, 0.02, 0.92);
        cr.setSource(headGrad);
        cr.rectangle(0, 0, w, HEADER_H);
        cr.fill();

        // Subtle crisp bottom edge seam under yellow cap
        cr.setSourceRGBA(0.45, 0.30, 0.0, 0.22);
        cr.setLineWidth(1.0);
        cr.moveTo(0, HEADER_H - 0.5);
        cr.lineTo(w, HEADER_H - 0.5);
        cr.stroke();

        cr.restore();
        cr.$dispose();
    }

    _setupMonitor() {
        const dir = Gio.File.new_for_path(this._dirPath);
        try {
            if (dir.query_exists(null)) {
                this._monitor = dir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
                this._monitorId = this._monitor.connect('changed', (_m, file, other) => {
                    const n1 = file?.get_basename?.() ?? '';
                    const n2 = other?.get_basename?.() ?? '';
                    if ((n1.endsWith('.md') && !n1.startsWith('.')) || (n2.endsWith('.md') && !n2.startsWith('.')))
                        this._scheduleReload();
                });
                return;
            }
            const parent = dir.get_parent();
            if (parent?.query_exists(null)) {
                this._parentMonitor = parent.monitor_directory(Gio.FileMonitorFlags.NONE, null);
                this._parentMonitorId = this._parentMonitor.connect('changed', (_m, file) => {
                    if (file?.get_basename?.() === 'notes') {
                        this._teardownParentMonitor();
                        this._setupMonitor();
                        this._scheduleReload();
                    }
                });
            }
        } catch {}
    }

    _teardownParentMonitor() {
        if (this._parentMonitor && this._parentMonitorId) {
            try {
                this._parentMonitor.disconnect(this._parentMonitorId);
            } catch {}
        }
        this._parentMonitor?.cancel();
        this._parentMonitor = null;
        this._parentMonitorId = 0;
    }

    _scheduleReload() {
        if (this._debounceId)
            GLib.source_remove(this._debounceId);
        this._debounceId = GLib.timeout_add(GLib.PRIORITY_LOW, 180, () => {
            this._debounceId = 0;
            this._loadNotesAsync();
            return GLib.SOURCE_REMOVE;
        });
    }

    _loadNotesAsync() {
        this._reloadCancel?.cancel();
        const cancel = new Gio.Cancellable();
        this._reloadCancel = cancel;

        const dir = Gio.File.new_for_path(this._dirPath);
        dir.enumerate_children_async(
            'standard::name,time::modified',
            Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_LOW,
            cancel,
            (d, res) => {
                if (cancel.is_cancelled() || !this.actor)
                    return;
                let enumerator;
                try {
                    enumerator = d.enumerate_children_finish(res);
                } catch {
                    this._notes = [];
                    this._renderNotes();
                    return;
                }
                const entries = [];
                const readBatch = () => {
                    if (cancel.is_cancelled() || !this.actor) {
                        enumerator.close_async(GLib.PRIORITY_LOW, null, () => {});
                        return;
                    }
                    enumerator.next_files_async(32, GLib.PRIORITY_LOW, cancel, (en, r) => {
                        let batch;
                        try {
                            batch = en.next_files_finish(r);
                        } catch {
                            en.close_async(GLib.PRIORITY_LOW, null, () => {});
                            this._readNoteFiles(entries, cancel);
                            return;
                        }
                        if (!batch || batch.length === 0) {
                            en.close_async(GLib.PRIORITY_LOW, null, () => {});
                            this._readNoteFiles(entries, cancel);
                            return;
                        }
                        for (const info of batch) {
                            const name = info.get_name();
                            if (name && name.endsWith('.md') && !name.startsWith('.')) {
                                const mtime = info.get_modification_date_time()?.to_unix() ?? 0;
                                entries.push({name, mtime});
                            }
                        }
                        readBatch();
                    });
                };
                readBatch();
            },
        );
    }

    _readNoteFiles(entries, cancel) {
        if (cancel.is_cancelled() || !this.actor)
            return;
        if (entries.length === 0) {
            this._notes = [];
            this._renderNotes();
            return;
        }
        entries.sort((a, b) => b.mtime - a.mtime);
        const slice = entries.slice(0, 24);
        const parsed = [];
        let remaining = slice.length;

        const finishOne = () => {
            remaining--;
            if (remaining > 0 || cancel.is_cancelled() || !this.actor)
                return;
            parsed.sort((a, b) => {
                if (a.pinned !== b.pinned)
                    return a.pinned ? -1 : 1;
                return (b.updated - a.updated) || a.fileName.localeCompare(b.fileName);
            });
            this._notes = parsed;
            this._renderNotes();
        };

        for (const item of slice) {
            const path = GLib.build_filenamev([this._dirPath, item.name]);
            const file = Gio.File.new_for_path(path);
            file.load_contents_async(cancel, (f, res) => {
                try {
                    const [ok, bytes] = f.load_contents_finish(res);
                    if (ok) {
                        const note = parseMarkdownNote(item.name, decoder.decode(bytes), item.mtime);
                        if (!note.trashed)
                            parsed.push(note);
                    }
                } catch {}
                finishOne();
            });
        }
    }

    _toggleChecklistItem(note, lineIndex) {
        const lines = note.body.split('\n');
        const line = lines[lineIndex];
        if (typeof line !== 'string')
            return;
        const m = line.match(/^(\s*- \[)([ xX])(\]\s+.*)$/);
        if (!m)
            return;
        const nextMark = m[2].toLowerCase() === 'x' ? ' ' : 'x';
        lines[lineIndex] = `${m[1]}${nextMark}${m[3]}`;
        const newBody = lines.join('\n');
        const nowTs = Math.floor(Date.now() / 1000);
        const payload = [
            '---',
            `title: ${(note.title || '').replace(/[\r\n]/g, ' ').trim()}`,
            `folder: ${(note.folder || 'General').replace(/[\r\n]/g, ' ').trim()}`,
            `pinned: ${note.pinned ? 'true' : 'false'}`,
            'trashed: false',
            `updated: ${nowTs}`,
            '---',
            newBody,
        ].join('\n');

        const path = GLib.build_filenamev([this._dirPath, note.fileName]);
        const file = Gio.File.new_for_path(path);
        const cancel = this._cancel;
        try {
            file.replace_contents_async(
                encoder.encode(payload),
                null,
                false,
                Gio.FileCreateFlags.PRIVATE,
                cancel,
                (f, res) => {
                    try {
                        f.replace_contents_finish(res);
                    } catch {}
                    if (!this.actor || cancel?.is_cancelled())
                        return;
                    this._scheduleReload();
                },
            );
        } catch {}
    }

    _renderNotes() {
        if (!this._bodyBox)
            return;
        this._bodyBox.destroy_all_children();
        const light = isLightScheme(this._iface);
        if (light) {
            this._bodyBox.add_style_class_name('mackali-notes-body-light');
            this._bodyBox.remove_style_class_name('mackali-notes-body-dark');
        } else {
            this._bodyBox.add_style_class_name('mackali-notes-body-dark');
            this._bodyBox.remove_style_class_name('mackali-notes-body-light');
        }

        const mode = this._settings.settings_schema?.has_key('widgets-notes-mode')
            ? (this._settings.get_string('widgets-notes-mode') || 'pinned')
            : 'pinned';

        this._headerTitle.text = _('Notes');

        if (this._notes.length === 0) {
            const emptyBtn = new St.Button({
                style_class: 'mackali-notes-empty-btn',
                x_expand: true,
                y_expand: false,
                x_align: Clutter.ActorAlign.FILL,
                y_align: Clutter.ActorAlign.START,
                can_focus: true,
                reactive: true,
            });
            const col = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                x_align: Clutter.ActorAlign.START,
                y_align: Clutter.ActorAlign.START,
                style_class: 'mackali-notes-empty-box',
                x_expand: true,
            });
            col.add_child(new St.Label({
                text: _('No Notes Yet'),
                style_class: 'mackali-notes-pinned-title',
                x_align: Clutter.ActorAlign.START,
            }));
            col.add_child(new St.Label({
                text: _('Click + to create one'),
                style_class: 'mackali-notes-pinned-line',
                x_align: Clutter.ActorAlign.START,
            }));
            emptyBtn.set_child(col);
            emptyBtn.connect('clicked', () => launchNotesApp(['--new']));
            this._bodyBox.add_child(emptyBtn);
            return;
        }

        // Default macOS Notes widget view: bold title on line 1 + ruled lines / clickable checklists
        if (mode !== 'list') {
            const top = this._notes[0];
            const path = GLib.build_filenamev([this._dirPath, top.fileName]);

            const titleBtn = new St.Button({
                style_class: 'mackali-notes-row-open',
                x_expand: true,
                x_align: Clutter.ActorAlign.FILL,
                y_align: Clutter.ActorAlign.START,
                can_focus: true,
                reactive: true,
            });
            const titleLbl = new St.Label({
                text: top.displayTitle,
                style_class: 'mackali-notes-pinned-title',
                x_expand: true,
                x_align: Clutter.ActorAlign.START,
            });
            titleLbl.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            titleBtn.set_child(titleLbl);
            titleBtn.connect('clicked', () => launchNotesApp(['--open', top.fileName], path));
            this._bodyBox.add_child(titleBtn);

            if (top.checklist.length > 0) {
                for (const item of top.checklist.slice(0, 4)) {
                    const row = new St.BoxLayout({
                        style_class: 'mackali-notes-check-row',
                        x_expand: true,
                        y_align: Clutter.ActorAlign.CENTER,
                    });
                    const checkBtn = new St.Button({
                        style_class: item.done ? 'mackali-notes-chk mackali-notes-chk-done' : 'mackali-notes-chk',
                        label: item.done ? '✓' : '○',
                        y_align: Clutter.ActorAlign.CENTER,
                        can_focus: true,
                        reactive: true,
                    });
                    checkBtn.connect('clicked', () => this._toggleChecklistItem(top, item.lineIndex));

                    const lbl = new St.Label({
                        text: item.text || _('Item'),
                        style_class: item.done ? 'mackali-notes-chk-text mackali-notes-chk-text-done' : 'mackali-notes-chk-text',
                        x_expand: true,
                        y_align: Clutter.ActorAlign.CENTER,
                    });
                    lbl.clutter_text.ellipsize = Pango.EllipsizeMode.END;
                    const openBtn = new St.Button({
                        style_class: 'mackali-notes-row-open',
                        child: lbl,
                        x_expand: true,
                        can_focus: true,
                        reactive: true,
                    });
                    openBtn.connect('clicked', () => launchNotesApp(['--open', top.fileName], path));
                    row.add_child(checkBtn);
                    row.add_child(openBtn);
                    this._bodyBox.add_child(row);
                }
            } else {
                const linesBox = new St.BoxLayout({
                    orientation: Clutter.Orientation.VERTICAL,
                    style_class: 'mackali-notes-lines-col',
                    x_expand: true,
                    x_align: Clutter.ActorAlign.FILL,
                    y_align: Clutter.ActorAlign.START,
                });
                const lines = top.previewLines.slice(0, 4);
                for (const lineText of lines) {
                    const l = new St.Label({
                        text: lineText,
                        style_class: 'mackali-notes-pinned-line',
                        x_expand: true,
                        x_align: Clutter.ActorAlign.START,
                    });
                    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
                    linesBox.add_child(l);
                }
                const openBtn = new St.Button({
                    style_class: 'mackali-notes-pinned-btn',
                    child: linesBox,
                    x_expand: true,
                    y_expand: false,
                    x_align: Clutter.ActorAlign.FILL,
                    y_align: Clutter.ActorAlign.START,
                    can_focus: true,
                    reactive: true,
                });
                openBtn.connect('clicked', () => launchNotesApp(['--open', top.fileName], path));
                this._bodyBox.add_child(openBtn);
            }
            return;
        }

        // Optional 'list' mode: top 3 recent notes (pinned first)
        const visible = this._notes.slice(0, 3);
        for (let i = 0; i < visible.length; i++) {
            const n = visible[i];
            const path = GLib.build_filenamev([this._dirPath, n.fileName]);
            const col = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                style_class: 'mackali-notes-item-col',
                x_expand: true,
            });
            const titleRow = new St.BoxLayout({x_expand: true, y_align: Clutter.ActorAlign.CENTER});
            if (n.pinned) {
                titleRow.add_child(new St.Label({
                    text: '● ',
                    style_class: 'mackali-notes-pin-dot',
                    y_align: Clutter.ActorAlign.CENTER,
                }));
            }
            const tLbl = new St.Label({
                text: n.displayTitle,
                style_class: 'mackali-notes-item-title',
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            tLbl.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            titleRow.add_child(tLbl);
            col.add_child(titleRow);

            const sLbl = new St.Label({
                text: n.snippet,
                style_class: 'mackali-notes-item-sub',
                x_expand: true,
            });
            sLbl.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            col.add_child(sLbl);

            const btn = new St.Button({
                style_class: 'mackali-notes-item-btn',
                child: col,
                x_expand: true,
                can_focus: true,
                reactive: true,
            });
            btn.connect('clicked', () => launchNotesApp(['--open', n.fileName], path));
            this._bodyBox.add_child(btn);
        }
    }

    destroy() {
        if (this._debounceId) {
            GLib.source_remove(this._debounceId);
            this._debounceId = 0;
        }
        this._reloadCancel?.cancel();
        this._reloadCancel = null;
        if (this._schemeId && this._iface) {
            try {
                this._iface.disconnect(this._schemeId);
            } catch {}
        }
        this._schemeId = 0;
        this._iface = null;
        if (this._modeId) {
            try {
                this._settings.disconnect(this._modeId);
            } catch {}
            this._modeId = 0;
        }
        if (this._monitor && this._monitorId) {
            try {
                this._monitor.disconnect(this._monitorId);
            } catch {}
        }
        this._monitor?.cancel();
        this._monitor = null;
        this._monitorId = 0;
        this._teardownParentMonitor();
        super.destroy();
    }
}
