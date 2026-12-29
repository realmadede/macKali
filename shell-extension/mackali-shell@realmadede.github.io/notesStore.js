// Shared async offline Markdown Notes store for macKali Shell
// Used by both Dynamic Island Quick Notes (island/tabs.js) and Desktop Notes Widget (widgets/notes.js).
// Reads and writes plain UTF-8 .md files in ~/.local/share/macKali/notes/ (100% async Gio.File, EGO-compliant).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

export function notesDirPath() {
    return GLib.build_filenamev([GLib.get_user_data_dir(), 'macKali', 'notes']);
}

export function stripMd(line) {
    return line
        .trim()
        .replace(/^(- \[[ xX]\]\s+|[-*]\s+|#{1,3}\s+)/, '')
        .trim();
}

export function parseMarkdownNote(fileName, content, mtime) {
    let title = '';
    let folder = 'General';
    let pinned = false;
    let trashed = false;
    let updated = mtime || Math.floor(Date.now() / 1000);
    let body = content;

    if (content.startsWith('---\n')) {
        const endIdx = content.indexOf('\n---\n', 4);
        if (endIdx >= 0) {
            const header = content.slice(4, endIdx);
            body = content.slice(endIdx + 5);
            for (const line of header.split('\n')) {
                const colon = line.indexOf(':');
                if (colon <= 0)
                    continue;
                const k = line.slice(0, colon).trim();
                const v = line.slice(colon + 1).trim();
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

    let displayTitle = title.trim();
    if (!displayTitle) {
        const first = body.split('\n').map(l => l.trim()).find(Boolean) || '';
        displayTitle = stripMd(first) || 'Untitled Note';
    }

    const lines = body.split('\n');
    const previewLines = [];
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const trimmed = raw.trim();
        if (!trimmed)
            continue;
        if (!title.trim() && previewLines.length === 0 && stripMd(trimmed) === displayTitle)
            continue;
        const m = raw.match(/^\s*- \[([ xX])\]\s+(.*)$/);
        if (m)
            previewLines.push({kind: 'check', checked: m[1].toLowerCase() === 'x', text: m[2].trim(), lineIndex: i});
        else
            previewLines.push({kind: 'text', text: stripMd(trimmed), lineIndex: i});
        if (previewLines.length >= 6)
            break;
    }

    return {fileName, title, displayTitle, folder, pinned, trashed, updated, body, previewLines};
}

export function serializeMarkdownNote(note) {
    const nowTs = note.updated || Math.floor(Date.now() / 1000);
    return [
        '---',
        `title: ${(note.title || '').replace(/[\r\n]/g, ' ').trim()}`,
        `folder: ${(note.folder || 'General').replace(/[\r\n]/g, ' ').trim()}`,
        `pinned: ${note.pinned ? 'true' : 'false'}`,
        `trashed: ${note.trashed ? 'true' : 'false'}`,
        `updated: ${nowTs}`,
        '---',
        note.body || '',
    ].join('\n');
}

export function sortNotes(notes) {
    notes.sort((a, b) => {
        if (a.pinned !== b.pinned)
            return a.pinned ? -1 : 1;
        if (a.updated !== b.updated)
            return b.updated - a.updated;
        return a.fileName.localeCompare(b.fileName);
    });
    return notes;
}

export function ensureNotesDirAsync(cancel, onDone) {
    const dir = Gio.File.new_for_path(notesDirPath());
    dir.make_directory_with_parents_async(GLib.PRIORITY_DEFAULT, cancel, (f, res) => {
        try {
            f.make_directory_with_parents_finish(res);
        } catch {}
        if (!cancel?.is_cancelled())
            onDone?.(dir);
    });
}

export function listNotesAsync(cancel, onDone) {
    const dir = Gio.File.new_for_path(notesDirPath());
    dir.enumerate_children_async(
        'standard::name,standard::type,time::modified',
        Gio.FileQueryInfoFlags.NONE,
        GLib.PRIORITY_DEFAULT,
        cancel,
        (f, res) => {
            let enumerator;
            try {
                enumerator = f.enumerate_children_finish(res);
            } catch {
                if (!cancel?.is_cancelled())
                    onDone([]);
                return;
            }
            const mdFiles = [];
            const nextBatch = () => {
                enumerator.next_files_async(32, GLib.PRIORITY_DEFAULT, cancel, (en, r) => {
                    let infos;
                    try {
                        infos = en.next_files_finish(r);
                    } catch {
                        infos = [];
                    }
                    if (!infos || infos.length === 0) {
                        try {
                            en.close_async(GLib.PRIORITY_DEFAULT, null, null);
                        } catch {}
                        if (!cancel?.is_cancelled())
                            readNoteFiles(dir, mdFiles, cancel, onDone);
                        return;
                    }
                    for (const info of infos) {
                        const name = info.get_name();
                        if (name && name.endsWith('.md') && !name.startsWith('.'))
                            mdFiles.push({name, mtime: info.get_attribute_uint64('time::modified')});
                    }
                    nextBatch();
                });
            };
            nextBatch();
        },
    );
}

function readNoteFiles(dir, mdFiles, cancel, onDone) {
    if (mdFiles.length === 0) {
        onDone([]);
        return;
    }
    const parsed = [];
    let pending = mdFiles.length;
    const finishOne = () => {
        pending -= 1;
        if (pending > 0 || cancel?.is_cancelled())
            return;
        onDone(sortNotes(parsed));
    };
    for (const item of mdFiles) {
        const file = dir.get_child(item.name);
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

export function saveNoteAsync(note, cancel, onDone) {
    ensureNotesDirAsync(cancel, dir => {
        const file = dir.get_child(note.fileName);
        const payload = serializeMarkdownNote(note);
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
                    if (!cancel?.is_cancelled())
                        onDone?.(note);
                },
            );
        } catch {
            if (!cancel?.is_cancelled())
                onDone?.(note);
        }
    });
}

export function createQuickNoteAsync(text, cancel, onDone) {
    const clean = (text || '').trim();
    if (!clean)
        return;
    const nowTs = Math.floor(Date.now() / 1000);
    const rand = Math.random().toString(36).slice(2, 6);
    const lines = clean.split('\n');
    const first = lines[0].trim();
    const rest = lines.slice(1).join('\n');
    const note = {
        fileName: `note-${nowTs}-island-${rand}.md`,
        title: first.length <= 72 ? first : first.slice(0, 69) + '…',
        folder: 'Quick Notes',
        pinned: false,
        trashed: false,
        updated: nowTs,
        body: first.length <= 72 ? rest : clean,
    };
    saveNoteAsync(note, cancel, onDone);
}

export function trashNoteAsync(note, cancel, onDone) {
    const updated = {
        ...note,
        trashed: true,
        pinned: false,
        updated: Math.floor(Date.now() / 1000),
    };
    saveNoteAsync(updated, cancel, onDone);
}

export function openNotesApp(args = []) {
    const homeBin = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'mackali-notes']);
    const bin = GLib.file_test(homeBin, GLib.FileTest.IS_EXECUTABLE)
        ? homeBin
        : GLib.find_program_in_path('mackali-notes');
    if (bin) {
        try {
            Gio.Subprocess.new([bin, ...args], Gio.SubprocessFlags.NONE);
            return true;
        } catch {}
    }
    try {
        const app = Gio.DesktopAppInfo.new('io.github.realmadede.macKali.Notes.desktop');
        if (app) {
            app.launch([], null);
            return true;
        }
    } catch {}
    return false;
}
