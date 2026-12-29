//! Local-only, zero-telemetry Markdown note store under ~/.local/share/macKali/notes/.
//! Every note is a plain UTF-8 .md file with minimal frontmatter, 0700 dir / 0600 file
//! permissions, and atomic temp-file + rename writes.

use std::collections::BTreeSet;
use std::fs;
use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static ID_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Note {
    pub file_name: String,
    pub title: String,
    pub folder: String,
    pub pinned: bool,
    pub trashed: bool,
    pub updated: i64,
    pub body: String,
}

impl Note {
    pub fn display_title(&self) -> String {
        let t = self.title.trim();
        if !t.is_empty() {
            return t.to_string();
        }
        for line in self.body.lines() {
            let s = strip_md_prefix(line);
            if !s.is_empty() {
                return s.chars().take(60).collect();
            }
        }
        "Untitled Note".to_string()
    }

    pub fn snippet(&self) -> String {
        for line in self.body.lines() {
            let s = strip_md_prefix(line);
            if !s.is_empty() {
                return s.chars().take(90).collect();
            }
        }
        "No additional text".to_string()
    }

    pub fn has_checklist(&self) -> bool {
        self.body.lines().any(|l| {
            let t = l.trim_start();
            t.starts_with("- [ ]") || t.starts_with("- [x]") || t.starts_with("- [X]")
        })
    }
}

fn strip_md_prefix(line: &str) -> String {
    let mut s = line.trim();
    for prefix in ["- [ ] ", "- [x] ", "- [X] ", "- ", "* ", "# ", "## ", "### "] {
        if let Some(rest) = s.strip_prefix(prefix) {
            s = rest.trim();
            break;
        }
    }
    if s.starts_with("```") {
        return String::new();
    }
    s.to_string()
}

pub fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn notes_dir() -> PathBuf {
    let base = std::env::var_os("XDG_DATA_HOME")
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            let home = std::env::var_os("HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("/tmp"));
            home.join(".local").join("share")
        });
    base.join("macKali").join("notes")
}

pub fn ensure_notes_dir() -> std::io::Result<PathBuf> {
    let dir = notes_dir();
    if !dir.exists() {
        fs::create_dir_all(&dir)?;
    }
    let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
    Ok(dir)
}

fn parse_note_file(path: &Path) -> Option<Note> {
    let file_name = path.file_name()?.to_string_lossy().to_string();
    if !file_name.ends_with(".md") || file_name.starts_with('.') {
        return None;
    }
    let content = fs::read_to_string(path).ok()?;
    let mtime = fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or_else(now_unix);

    let mut title = String::new();
    let mut folder = "General".to_string();
    let mut pinned = false;
    let mut trashed = false;
    let mut updated = mtime;
    let body;

    if let Some(rest) = content.strip_prefix("---\n") {
        if let Some(end_idx) = rest.find("\n---\n") {
            let header = &rest[..end_idx];
            body = rest[end_idx + 5..].to_string();
            for line in header.lines() {
                if let Some((k, v)) = line.split_once(':') {
                    let val = v.trim();
                    match k.trim() {
                        "title" => title = val.to_string(),
                        "folder" => {
                            if !val.is_empty() {
                                folder = val.to_string();
                            }
                        }
                        "pinned" => pinned = val == "true" || val == "1",
                        "trashed" => trashed = val == "true" || val == "1",
                        "updated" => {
                            if let Ok(ts) = val.parse::<i64>() {
                                updated = ts;
                            }
                        }
                        _ => {}
                    }
                }
            }
        } else {
            body = content;
        }
    } else {
        body = content;
    }

    Some(Note {
        file_name,
        title,
        folder,
        pinned,
        trashed,
        updated,
        body,
    })
}

pub fn list_notes() -> Vec<Note> {
    let dir = notes_dir();
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut notes: Vec<Note> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| parse_note_file(&e.path()))
        .collect();
    sort_notes(&mut notes);
    notes
}

pub fn sort_notes(notes: &mut [Note]) {
    notes.sort_by(|a, b| {
        b.pinned
            .cmp(&a.pinned)
            .then_with(|| b.updated.cmp(&a.updated))
            .then_with(|| a.file_name.cmp(&b.file_name))
    });
}

pub fn all_folders(notes: &[Note]) -> Vec<String> {
    let mut set = BTreeSet::new();
    set.insert("General".to_string());
    for n in notes {
        if !n.trashed && !n.folder.trim().is_empty() {
            set.insert(n.folder.trim().to_string());
        }
    }
    set.into_iter().collect()
}

pub fn create_note(folder: &str) -> std::io::Result<Note> {
    let dir = ensure_notes_dir()?;
    let ts = now_unix();
    let seq = ID_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let file_name = format!("note-{ts}-{pid}-{seq}.md");
    let clean_folder = if folder.trim().is_empty() {
        "General".to_string()
    } else {
        sanitize_meta(folder)
    };
    let note = Note {
        file_name,
        title: String::new(),
        folder: clean_folder,
        pinned: false,
        trashed: false,
        updated: ts,
        body: String::new(),
    };
    save_note_in(&dir, &note)?;
    Ok(note)
}

fn sanitize_meta(s: &str) -> String {
    s.replace(['\r', '\n'], " ").trim().to_string()
}

pub fn save_note(note: &Note) -> std::io::Result<()> {
    let dir = ensure_notes_dir()?;
    save_note_in(&dir, note)
}

fn save_note_in(dir: &Path, note: &Note) -> std::io::Result<()> {
    let target = dir.join(&note.file_name);
    let tmp = dir.join(format!(".{}.tmp.{}", note.file_name, std::process::id()));
    let mut payload = String::with_capacity(note.body.len() + 160);
    payload.push_str("---\n");
    payload.push_str(&format!("title: {}\n", sanitize_meta(&note.title)));
    payload.push_str(&format!("folder: {}\n", sanitize_meta(&note.folder)));
    payload.push_str(&format!("pinned: {}\n", if note.pinned { "true" } else { "false" }));
    payload.push_str(&format!("trashed: {}\n", if note.trashed { "true" } else { "false" }));
    payload.push_str(&format!("updated: {}\n", note.updated));
    payload.push_str("---\n");
    payload.push_str(&note.body);

    {
        use std::os::unix::fs::OpenOptionsExt;
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp)?;
        f.write_all(payload.as_bytes())?;
        f.sync_all()?;
    }
    fs::rename(&tmp, &target)?;
    let _ = fs::set_permissions(&target, fs::Permissions::from_mode(0o600));
    Ok(())
}

pub fn delete_note_permanently(file_name: &str) -> std::io::Result<()> {
    if file_name.contains('/') || file_name.contains("..") || !file_name.ends_with(".md") {
        return Ok(());
    }
    let path = notes_dir().join(file_name);
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn format_relative_time(ts: i64) -> String {
    let dt = gtk::glib::DateTime::from_unix_local(ts).ok();
    let now = gtk::glib::DateTime::now_local().ok();
    match (dt, now) {
        (Some(d), Some(n)) => {
            if d.year() == n.year() && d.day_of_year() == n.day_of_year() {
                d.format("%H:%M").map(|s| s.to_string()).unwrap_or_default()
            } else if d.year() == n.year() && d.day_of_year() + 1 == n.day_of_year() {
                "Yesterday".to_string()
            } else if d.year() == n.year() {
                d.format("%b %e").map(|s| s.to_string()).unwrap_or_default()
            } else {
                d.format("%Y-%m-%d").map(|s| s.to_string()).unwrap_or_default()
            }
        }
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_note_with_frontmatter_and_checklists() {
        let dir = std::env::temp_dir().join(format!("mackali-notes-test-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let note = Note {
            file_name: "note-test.md".to_string(),
            title: "Sprint Plan".to_string(),
            folder: "Work".to_string(),
            pinned: true,
            trashed: false,
            updated: 1_700_000_000,
            body: "- [ ] Ship v2.5.2\n- [x] Audit repo\n".to_string(),
        };
        save_note_in(&dir, &note).unwrap();
        let parsed = parse_note_file(&dir.join("note-test.md")).expect("parsed note");
        assert_eq!(parsed.title, "Sprint Plan");
        assert_eq!(parsed.folder, "Work");
        assert!(parsed.pinned);
        assert!(!parsed.trashed);
        assert!(parsed.has_checklist());
        assert_eq!(parsed.updated, 1_700_000_000);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sort_places_pinned_before_recent_and_collects_folders() {
        let mut notes = vec![
            Note {
                file_name: "a.md".into(),
                title: "Recent".into(),
                folder: "Ideas".into(),
                pinned: false,
                trashed: false,
                updated: 200,
                body: String::new(),
            },
            Note {
                file_name: "b.md".into(),
                title: "Pinned".into(),
                folder: "Work".into(),
                pinned: true,
                trashed: false,
                updated: 100,
                body: String::new(),
            },
        ];
        sort_notes(&mut notes);
        assert_eq!(notes[0].file_name, "b.md");
        assert_eq!(all_folders(&notes), vec!["General", "Ideas", "Work"]);
    }
}
