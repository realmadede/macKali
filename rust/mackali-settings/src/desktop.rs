//! Desktop-wide helpers for macKali Settings: window buttons, wallpapers, theme family,
//! GTK4/libadwaita toggle, fonts & sounds, GDM login screen status, and script runner.

use std::path::{Path, PathBuf};
use std::process::Command;

use gtk::gio;
use gtk::glib;
use gtk::prelude::*;

use crate::ext;

// ---------------------------------------------------------------------------- window buttons

/// macOS order on the left (macKali's default), or mirrored on the right.
pub const LAYOUT_LEFT: &str = "close,minimize,maximize:";
pub const LAYOUT_RIGHT: &str = ":minimize,maximize,close";

/// True when the close button is on the left of the title.
pub fn buttons_on_left(layout: &str) -> bool {
    let left = layout.split(':').next().unwrap_or("");
    left.split(',').any(|b| b.trim() == "close")
}

/// Set the side for GNOME (mutter + GTK via the portal) and in the GTK settings.ini files macKali
/// wrote, so GTK3/GTK4 apps that read those files agree.
pub fn set_buttons_side(wm: &gio::Settings, left: bool) {
    let layout = if left { LAYOUT_LEFT } else { LAYOUT_RIGHT };
    if wm.string("button-layout") != layout {
        let _ = wm.set_string("button-layout", layout);
    }
    for version in ["gtk-3.0", "gtk-4.0"] {
        let path = glib::user_config_dir().join(version).join("settings.ini");
        let Ok(content) = std::fs::read_to_string(&path) else { continue };
        if let Some(next) = rewrite_decoration_layout(&content, layout) {
            write_atomic(&path, &next);
        }
    }
}

/// Replace an existing key=value line in an INI file; files without the key are left alone.
pub fn rewrite_ini_key(content: &str, target_key: &str, value: &str) -> Option<String> {
    let mut changed = false;
    let lines: Vec<String> = content
        .lines()
        .map(|line| {
            let key = line.split('=').next().unwrap_or("").trim();
            if key == target_key {
                let next = format!("{target_key}={value}");
                if line.trim() != next {
                    changed = true;
                }
                next
            } else {
                line.to_string()
            }
        })
        .collect();
    changed.then(|| {
        let mut out = lines.join("\n");
        if content.ends_with('\n') {
            out.push('\n');
        }
        out
    })
}

pub fn rewrite_decoration_layout(content: &str, layout: &str) -> Option<String> {
    rewrite_ini_key(content, "gtk-decoration-layout", layout)
}

fn write_atomic(path: &Path, content: &str) -> bool {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("tmp");
    let tmp = path.with_extension(format!("{ext}.mackali.{}.tmp", std::process::id()));
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if std::fs::write(&tmp, content).and_then(|_| std::fs::rename(&tmp, path)).is_err() {
        let _ = std::fs::remove_file(&tmp);
        eprintln!("mackali-settings: cannot update {}", path.display());
        return false;
    }
    true
}

// ---------------------------------------------------------------------------- GTK4 / libadwaita

pub const LIBADWAITA_BEGIN: &str = "/* === BEGIN MACKALI LIBADWAITA === */";
pub const LIBADWAITA_END: &str = "/* === END MACKALI LIBADWAITA === */";

pub fn gtk4_css_path() -> PathBuf {
    glib::user_config_dir().join("gtk-4.0/gtk.css")
}

/// True when the MacTahoe libadwaita CSS files exist on disk.
pub fn libadwaita_assets_installed() -> bool {
    let base = glib::user_config_dir().join("gtk-4.0/mackali");
    base.join("Dark/gtk.css").is_file() || base.join("Light/gtk.css").is_file()
}

pub fn gtk4_libadwaita_enabled_in(content: &str) -> bool {
    content.contains(LIBADWAITA_BEGIN) && content.contains(LIBADWAITA_END)
}

/// Add or remove ONLY macKali's libadwaita @import block while keeping traffic lights and user CSS.
pub fn rewrite_libadwaita_block(content: &str, enable: bool, dark: bool) -> Option<String> {
    let variant = if dark { "Dark" } else { "Light" };
    let block = format!(
        "{LIBADWAITA_BEGIN}\n@import url(\"mackali/{variant}/gtk.css\");\n{LIBADWAITA_END}\n"
    );
    let has_block = gtk4_libadwaita_enabled_in(content);
    if !enable {
        if !has_block {
            return None;
        }
        let start = content.find(LIBADWAITA_BEGIN)?;
        let end_marker = start + content[start..].find(LIBADWAITA_END)?;
        let mut after = end_marker + LIBADWAITA_END.len();
        if content[after..].starts_with('\n') {
            after += 1;
        }
        let mut out = String::new();
        out.push_str(&content[..start]);
        out.push_str(&content[after..]);
        Some(out.trim_start_matches('\n').to_string())
    } else {
        if has_block {
            return None;
        }
        let rest = content.trim_start_matches('\n');
        if rest.is_empty() {
            Some(block)
        } else {
            Some(format!("{block}\n{rest}"))
        }
    }
}

pub fn gtk4_libadwaita_is_enabled() -> bool {
    std::fs::read_to_string(gtk4_css_path())
        .map(|c| gtk4_libadwaita_enabled_in(&c))
        .unwrap_or(false)
}

pub fn set_gtk4_libadwaita_enabled(enable: bool, dark: bool) -> bool {
    let path = gtk4_css_path();
    let content = std::fs::read_to_string(&path).unwrap_or_default();
    let Some(next) = rewrite_libadwaita_block(&content, enable, dark) else {
        return true;
    };
    write_atomic(&path, &next)
}

// ---------------------------------------------------------------------------- Theme family (MacTahoe / WhiteSur)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThemeFamily {
    MacTahoe,
    WhiteSur,
}

impl ThemeFamily {
    pub fn label(self) -> &'static str {
        match self {
            ThemeFamily::MacTahoe => "MacTahoe",
            ThemeFamily::WhiteSur => "WhiteSur",
        }
    }

    pub fn gtk_name(self, dark: bool) -> &'static str {
        match (self, dark) {
            (ThemeFamily::MacTahoe, true) => "MacTahoe-Dark",
            (ThemeFamily::MacTahoe, false) => "MacTahoe-Light",
            (ThemeFamily::WhiteSur, true) => "WhiteSur-Dark",
            (ThemeFamily::WhiteSur, false) => "WhiteSur-Light",
        }
    }
}

fn theme_exists(name: &str) -> bool {
    let user = glib::user_data_dir().join("themes").join(name);
    if user.is_dir() {
        return true;
    }
    glib::system_data_dirs().iter().any(|d| d.join("themes").join(name).is_dir())
}

pub fn installed_theme_families() -> Vec<ThemeFamily> {
    let mut out = Vec::new();
    for fam in [ThemeFamily::MacTahoe, ThemeFamily::WhiteSur] {
        if theme_exists(fam.gtk_name(true)) || theme_exists(fam.gtk_name(false)) {
            out.push(fam);
        }
    }
    out
}

pub fn detect_theme_family(current_gtk: &str) -> Option<ThemeFamily> {
    if current_gtk.starts_with("MacTahoe") {
        Some(ThemeFamily::MacTahoe)
    } else if current_gtk.starts_with("WhiteSur") {
        Some(ThemeFamily::WhiteSur)
    } else {
        None
    }
}

pub fn apply_theme_family(iface: &gio::Settings, family: ThemeFamily) {
    let dark = iface.string("color-scheme") == "prefer-dark";
    let theme = family.gtk_name(dark);
    if iface.string("gtk-theme") != theme {
        let _ = iface.set_string("gtk-theme", theme);
    }
    if let Some(ut) = ext::settings(
        "user-theme@gnome-shell-extensions.gcampax.github.com",
        "org.gnome.shell.extensions.user-theme",
    ) {
        if ut.string("name") != theme {
            let _ = ut.set_string("name", theme);
        }
    }
    if let Some(cc) = ext::settings(
        "macos-control-center@keyunge.dev",
        "org.gnome.shell.extensions.macos-control-center",
    ) {
        let set_if = |k: &str, v: &str| {
            if cc.settings_schema().is_some_and(|sc| sc.has_key(k)) {
                let _ = cc.set_string(k, v);
            }
        };
        set_if("light-gtk-theme", family.gtk_name(false));
        set_if("dark-gtk-theme", family.gtk_name(true));
        set_if("light-shell-theme", family.gtk_name(false));
        set_if("dark-shell-theme", family.gtk_name(true));
    }
    for version in ["gtk-3.0", "gtk-4.0"] {
        let path = glib::user_config_dir().join(version).join("settings.ini");
        let Ok(content) = std::fs::read_to_string(&path) else { continue };
        if let Some(next) = rewrite_ini_key(&content, "gtk-theme-name", theme) {
            write_atomic(&path, &next);
        }
    }
}

// ---------------------------------------------------------------------------- wallpapers

pub struct WallpaperPair {
    pub name: String,
    pub light: String,
    pub dark: String,
    pub light_path: PathBuf,
    pub dark_path: PathBuf,
}

fn backgrounds() -> PathBuf {
    glib::user_data_dir().join("backgrounds/macKali")
}

fn first_existing_path(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|p| p.is_file()).cloned()
}

fn wallpaper_title_from_stem(stem: &str) -> String {
    let words: Vec<String> = stem
        .split(['-', '_', ' '])
        .filter(|w| !w.is_empty())
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
                None => String::new(),
            }
        })
        .collect();
    if words.is_empty() {
        "Wallpaper".to_string()
    } else {
        words.join(" ")
    }
}

/// The wallpapers installed on this machine: macKali's own pair, Apple's Tahoe
/// (4K day/night when available), plus any extra images placed in `backgrounds/macKali/apple/`
/// (such as `sequoia-floresta.jpg`).
pub fn wallpaper_pairs() -> Vec<WallpaperPair> {
    let dir = backgrounds();
    let apple = dir.join("apple");
    let mut pairs = Vec::new();
    let to_uri = |p: &Path| {
        glib::filename_to_uri(p, None)
            .map(|s| s.to_string())
            .unwrap_or_else(|_| format!("file://{}", p.display()))
    };
    if let (Some(light_path), Some(dark_path)) = (
        first_existing_path(&[dir.join("macOS-macKali-Light.png")]),
        first_existing_path(&[dir.join("macOS-macKali-Dark.png")]),
    ) {
        pairs.push(WallpaperPair {
            name: "macKali".to_string(),
            light: to_uri(&light_path),
            dark: to_uri(&dark_path),
            light_path,
            dark_path,
        });
    }
    if let Ok(entries) = std::fs::read_dir(&dir) {
        let mut bundled_extras: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_file())
            .filter(|p| {
                let ext = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.to_ascii_lowercase());
                matches!(ext.as_deref(), Some("jpg" | "jpeg" | "png" | "webp"))
            })
            .filter(|p| {
                let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
                !matches!(name, "macOS-macKali-Light.png" | "macOS-macKali-Dark.png")
                    && !name.starts_with("custom-wallpaper-")
                    && !name.starts_with("remote-wallpaper-")
            })
            .collect();
        bundled_extras.sort();
        for path in bundled_extras {
            let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("Wallpaper");
            let uri = to_uri(&path);
            pairs.push(WallpaperPair {
                name: wallpaper_title_from_stem(stem),
                light: uri.clone(),
                dark: uri,
                light_path: path.clone(),
                dark_path: path,
            });
        }
    }
    if let (Some(light_path), Some(dark_path)) = (
        first_existing_path(&[apple.join("tahoe-day.jpg"), apple.join("tahoe-claro.jpg")]),
        first_existing_path(&[apple.join("tahoe-night.jpg"), apple.join("tahoe-escuro.jpg")]),
    ) {
        pairs.push(WallpaperPair {
            name: "Tahoe".to_string(),
            light: to_uri(&light_path),
            dark: to_uri(&dark_path),
            light_path,
            dark_path,
        });
    }
    if let Ok(entries) = std::fs::read_dir(&apple) {
        let mut extras: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_file())
            .filter(|p| {
                let ext = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.to_ascii_lowercase());
                matches!(ext.as_deref(), Some("jpg" | "jpeg" | "png" | "webp"))
            })
            .filter(|p| {
                !matches!(
                    p.file_name().and_then(|n| n.to_str()),
                    Some("tahoe-day.jpg" | "tahoe-night.jpg" | "tahoe-claro.jpg" | "tahoe-escuro.jpg")
                )
            })
            .collect();
        extras.sort();
        for path in extras {
            let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("Wallpaper");
            let uri = to_uri(&path);
            pairs.push(WallpaperPair {
                name: wallpaper_title_from_stem(stem),
                light: uri.clone(),
                dark: uri,
                light_path: path.clone(),
                dark_path: path,
            });
        }
    }
    pairs
}

/// Apply a pair. Control Center re-applies its own light/dark wallpaper keys on every switch, so
/// they are set too, or it would put the previous wallpaper back.
pub fn set_wallpaper(background: &gio::Settings, pair: &WallpaperPair) {
    let set = |s: &gio::Settings, key: &str, value: &str| {
        if s.settings_schema().is_some_and(|sc| sc.has_key(key)) && s.string(key) != value {
            let _ = s.set_string(key, value);
        }
    };
    set(background, "picture-uri", &pair.light);
    set(background, "picture-uri-dark", &pair.dark);
    if let Some(ss) = ext::system_settings("org.gnome.desktop.screensaver") {
        set(&ss, "picture-uri", &pair.dark);
    }
    if let Some(cc) = ext::settings(
        "macos-control-center@keyunge.dev",
        "org.gnome.shell.extensions.macos-control-center",
    ) {
        set(&cc, "light-wallpaper", &pair.light);
        set(&cc, "dark-wallpaper", &pair.dark);
    }
}

pub fn set_custom_wallpaper(background: &gio::Settings, path: &Path) {
    let uri = glib::filename_to_uri(path, None)
        .map(|s| s.to_string())
        .unwrap_or_else(|_| format!("file://{}", path.display()));
    let pair = WallpaperPair {
        name: "Custom".to_string(),
        light: uri.clone(),
        dark: uri,
        light_path: path.to_path_buf(),
        dark_path: path.to_path_buf(),
    };
    set_wallpaper(background, &pair);
}

fn auto_appearance_conf_path() -> PathBuf {
    glib::user_config_dir().join("macKali").join("auto-appearance.conf")
}

pub fn auto_appearance_enabled() -> bool {
    let Ok(text) = std::fs::read_to_string(auto_appearance_conf_path()) else {
        return false;
    };
    text.lines().any(|l| {
        let t = l.trim();
        t == "enabled=true" || t == "enabled=1"
    })
}

pub fn set_auto_appearance_enabled(on: bool) {
    let path = auto_appearance_conf_path();
    let existing = std::fs::read_to_string(&path).unwrap_or_default();
    let mut kept: Vec<String> = existing
        .lines()
        .filter(|l| !l.trim().starts_with("enabled="))
        .map(|l| l.to_string())
        .collect();
    if kept.is_empty() {
        kept.push("light_hour=7".to_string());
        kept.push("dark_hour=19".to_string());
    }
    let mut out = format!("enabled={}\n", if on { "true" } else { "false" });
    for line in kept {
        if !line.trim().is_empty() {
            out.push_str(&line);
            out.push('\n');
        }
    }
    write_atomic(&path, &out);
}

const ACCENT_BEGIN: &str = "/* === BEGIN MACKALI ACCENT === */";
const ACCENT_END: &str = "/* === END MACKALI ACCENT === */";

pub fn accent_hex(name: &str) -> &'static str {
    match name {
        "teal" => "#2190a4",
        "green" => "#34c759",
        "yellow" => "#ffcc00",
        "orange" => "#ff9500",
        "red" => "#ff3b30",
        "pink" => "#ff2d55",
        "purple" => "#af52de",
        "slate" => "#8e8e93",
        _ => "#0088ff",
    }
}

pub fn accent_rgb(name: &str) -> (f64, f64, f64) {
    match name {
        "teal" => (0.129, 0.565, 0.643),
        "green" => (0.204, 0.780, 0.349),
        "yellow" => (1.000, 0.800, 0.000),
        "orange" => (1.000, 0.584, 0.000),
        "red" => (1.000, 0.231, 0.188),
        "pink" => (1.000, 0.176, 0.333),
        "purple" => (0.686, 0.322, 0.871),
        "slate" => (0.557, 0.557, 0.576),
        _ => (0.000, 0.533, 1.000),
    }
}

pub fn accent_css_rules(name: &str) -> String {
    let hex = accent_hex(name);
    let fg = if name == "yellow" { "#1d1d1f" } else { "#ffffff" };
    format!(
        "@define-color accent_bg_color {hex};\n\
         @define-color accent_color {hex};\n\
         @define-color accent_fg_color {fg};\n\
         @define-color theme_selected_bg_color {hex};\n\
         @define-color theme_selected_fg_color {fg};\n\
         .accent {{ color: {hex}; }}\n\
         switch:checked,\n\
         switch:checked:hover,\n\
         switch:checked:active {{\n\
           background-color: {hex};\n\
         }}\n\
         .navigation-sidebar > row:selected,\n\
         .navigation-sidebar > row:selected:hover,\n\
         .navigation-sidebar > row:selected:active,\n\
         popover > contents listview > row:selected,\n\
         popover > contents list > row:selected,\n\
         gridview > child:selected,\n\
         flowbox > flowboxchild:selected,\n\
         .view:selected,\n\
         .view:selected:focus {{\n\
           background-color: {hex};\n\
           color: {fg};\n\
         }}\n\
         button.suggested-action,\n\
         button.suggested-action:hover,\n\
         button.suggested-action:active,\n\
         button.suggested-action:checked {{\n\
           background-color: {hex};\n\
           color: {fg};\n\
         }}\n\
         button.suggested-action.flat {{ color: {hex}; }}\n\
         check:checked,\n\
         check:indeterminate,\n\
         radio:checked,\n\
         radio:indeterminate {{\n\
           background-color: {hex};\n\
           color: {fg};\n\
         }}\n\
         scale > trough > highlight,\n\
         scale > trough > highlight:hover,\n\
         scale > trough > highlight:active,\n\
         progressbar > trough > progress {{\n\
           background-color: {hex};\n\
         }}\n\
         entry:focus-within,\n\
         spinbutton > text:focus-within {{\n\
           box-shadow: inset 0 0 0 2px alpha({hex}, 0.72);\n\
         }}\n\
         spinbutton > text > selection,\n\
         entry > text > selection,\n\
         label > selection,\n\
         textview > text selection {{\n\
           background-color: alpha({hex}, 0.28);\n\
         }}\n"
    )
}

fn strip_marked_block(content: &str, begin: &str, end: &str) -> String {
    if let Some(start) = content.find(begin) {
        if let Some(rel_end) = content[start..].find(end) {
            let after = start + rel_end + end.len();
            let after = content[after..].strip_prefix('\n').map_or(after, |_| after + 1);
            return format!("{}{}", &content[..start], &content[after..]);
        }
    }
    content.to_string()
}

pub fn apply_accent_color_css(name: &str) {
    let gtk4 = glib::user_config_dir().join("gtk-4.0").join("gtk.css");
    let existing = std::fs::read_to_string(&gtk4).unwrap_or_default();
    let stripped = strip_marked_block(&existing, ACCENT_BEGIN, ACCENT_END);
    let mut out = stripped.trim_end().to_string();
    if !out.is_empty() {
        out.push_str("\n\n");
    }
    out.push_str(ACCENT_BEGIN);
    out.push('\n');
    out.push_str(&accent_css_rules(name));
    out.push_str(ACCENT_END);
    out.push('\n');
    write_atomic(&gtk4, &out);
}

// ---------------------------------------------------------------------------- Fonts & Sounds

fn installed_font_families() -> &'static [String] {
    static FAMILIES: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();
    FAMILIES.get_or_init(|| {
        Command::new("fc-list")
            .args([":", "family"])
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| {
                String::from_utf8_lossy(&o.stdout)
                    .lines()
                    .flat_map(|line| line.split(','))
                    .map(|p| p.trim().to_ascii_lowercase())
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default()
    })
}

pub fn font_installed(family: &str) -> bool {
    let want = family.to_ascii_lowercase();
    installed_font_families().iter().any(|f| f == &want)
}

pub fn apply_font_preset(iface: &gio::Settings, wm: Option<&gio::Settings>, apple: bool) {
    if apple {
        let _ = iface.set_string("font-name", "SF Pro Text 11");
        let _ = iface.set_string("document-font-name", "SF Pro Text 11");
        if font_installed("SF Mono") {
            let _ = iface.set_string("monospace-font-name", "SF Mono 11");
        }
        if let Some(wm) = wm {
            let _ = wm.set_string("titlebar-font", "SF Pro Display Bold 11");
        }
    } else {
        let ui = if font_installed("Inter") { "Inter 11" } else { "Cantarell 11" };
        let title = if font_installed("Inter") { "Inter Bold 11" } else { "Cantarell Bold 11" };
        let mono = if font_installed("JetBrains Mono") {
            "JetBrains Mono 11"
        } else {
            "Monospace 11"
        };
        let _ = iface.set_string("font-name", ui);
        let _ = iface.set_string("document-font-name", ui);
        let _ = iface.set_string("monospace-font-name", mono);
        if let Some(wm) = wm {
            let _ = wm.set_string("titlebar-font", title);
        }
    }
}

pub fn available_sound_themes(current: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut dirs = vec![glib::user_data_dir().join("sounds")];
    for d in glib::system_data_dirs() {
        dirs.push(d.join("sounds"));
    }
    for dir in dirs {
        let Ok(entries) = std::fs::read_dir(dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.join("index.theme").is_file() {
                if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                    if !found.iter().any(|x| x == name) {
                        found.push(name.to_string());
                    }
                }
            }
        }
    }
    if !current.is_empty() && !found.iter().any(|x| x == current) {
        found.push(current.to_string());
    }
    found.sort_by(|a, b| {
        let rank = |s: &str| match s {
            "macOS" => 0,
            "macKali" => 1,
            "freedesktop" => 2,
            _ => 3,
        };
        rank(a).cmp(&rank(b)).then_with(|| a.cmp(b))
    });
    found
}

fn macos_alerts_dir() -> PathBuf {
    glib::user_data_dir().join("sounds/macOS/alerts")
}

fn macos_stereo_dir() -> PathBuf {
    glib::user_data_dir().join("sounds/macOS/stereo")
}

fn alert_sound_conf_path() -> PathBuf {
    glib::user_config_dir().join("macKali/alert-sound")
}

/// Classic macOS alert tones found in `~/.local/share/sounds/macOS/alerts/`
/// (excludes single-purpose system SFX like trash/volume/mail sounds).
pub fn available_alert_sounds() -> Vec<String> {
    const SYSTEM_SFX: &[&str] = &[
        "drag_to_trash",
        "empty_trash",
        "move_to_trash",
        "mail-sent",
        "new-mail",
        "Media_Keys",
        "ReceivedMessage",
        "Screen_Capture",
        "Volume_Mount",
        "Volume_Unmount",
        "poof_item_off_dock",
        "Grab",
    ];
    let Ok(entries) = std::fs::read_dir(macos_alerts_dir()) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .filter(|p| {
            p.extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("wav"))
        })
        .filter_map(|p| p.file_stem().and_then(|s| s.to_str()).map(String::from))
        .filter(|stem| !SYSTEM_SFX.iter().any(|sfx| sfx.eq_ignore_ascii_case(stem)))
        .collect();
    names.sort_by(|a, b| {
        let rank = |s: &str| match s {
            "Tink" => 0,
            "Glass" => 1,
            "Pop" => 2,
            "Ping" => 3,
            "Hero" => 4,
            "Submarine" => 5,
            "Sosumi" => 6,
            _ => 10,
        };
        rank(a).cmp(&rank(b)).then_with(|| a.cmp(b))
    });
    names
}

pub fn current_alert_sound(available: &[String]) -> String {
    if let Ok(saved) = std::fs::read_to_string(alert_sound_conf_path()) {
        let s = saved.trim();
        if available.iter().any(|x| x == s) {
            return s.to_string();
        }
    }
    if available.iter().any(|x| x == "Tink") {
        "Tink".to_string()
    } else {
        available.first().cloned().unwrap_or_default()
    }
}

pub fn preview_alert_sound(name: &str) {
    let wav = macos_alerts_dir().join(format!("{name}.wav"));
    if !wav.is_file() {
        return;
    }
    if let Some(pw) = glib::find_program_in_path("pw-play") {
        let _ = Command::new(pw).arg(&wav).spawn();
    } else if let Some(pa) = glib::find_program_in_path("paplay") {
        let _ = Command::new(pa).arg(&wav).spawn();
    } else if let Some(cb) = glib::find_program_in_path("canberra-gtk-play") {
        let _ = Command::new(cb).arg("-f").arg(&wav).spawn();
    }
}

pub fn set_alert_sound(name: &str) -> bool {
    let src = macos_alerts_dir().join(format!("{name}.wav"));
    let stereo = macos_stereo_dir();
    if !src.is_file() || !stereo.is_dir() {
        return false;
    }
    for event in ["bell.wav", "bell-window-system.wav", "dialog-information.wav"] {
        let dest = stereo.join(event);
        let tmp = stereo.join(format!(".{event}.mackali"));
        if std::fs::copy(&src, &tmp).and_then(|_| std::fs::rename(&tmp, &dest)).is_err() {
            let _ = std::fs::remove_file(&tmp);
            return false;
        }
    }
    write_atomic(&alert_sound_conf_path(), &format!("{name}\n"));
    preview_alert_sound(name);
    true
}

// ---------------------------------------------------------------------------- Login Screen (GDM) & scripts

const GDM_GRESOURCE: &str = "/usr/share/gnome-shell/gnome-shell-theme.gresource";
const GDM_MARKER: &str = "/org/gnome/shell/theme/mackali-login.txt";

pub fn gdm_present() -> bool {
    glib::find_program_in_path("gdm3").is_some()
        || glib::find_program_in_path("gdm").is_some()
        || Path::new("/usr/sbin/gdm3").is_file()
        || Path::new("/usr/sbin/gdm").is_file()
}

pub fn gdm_theme_installed() -> bool {
    Command::new("gresource")
        .args(["list", GDM_GRESOURCE])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).lines().any(|l| l.trim() == GDM_MARKER))
        .unwrap_or(false)
}

const GDM_BG_PNG: &str = "/usr/share/backgrounds/mackali/login-wallpaper.png";
const GDM_BG_NAME: &str = "/usr/share/backgrounds/mackali/login-wallpaper.name";

/// Wallpaper filename currently synced to the macKali GDM login screen, if any.
/// Prefers the live-synced marker written by mackalid/gdm-provider, falling back to the gresource marker.
pub fn gdm_synced_wallpaper() -> Option<String> {
    if let Ok(raw) = std::fs::read_to_string(GDM_BG_NAME) {
        let name = raw.trim();
        if !name.is_empty() {
            return Some(name.to_string());
        }
    }
    let out = Command::new("gresource")
        .args(["extract", GDM_GRESOURCE, GDM_MARKER])
        .output()
        .ok()
        .filter(|o| o.status.success())?;
    let txt = String::from_utf8_lossy(&out.stdout);
    let idx = txt.find("wallpaper=")?;
    let val = txt[idx + "wallpaper=".len()..].lines().next().unwrap_or("").trim();
    (!val.is_empty()).then(|| val.to_string())
}

/// Active desktop wallpaper path respecting Light/Dark mode.
pub fn current_active_wallpaper_path() -> Option<PathBuf> {
    let bg = ext::system_settings("org.gnome.desktop.background")?;
    let dark = ext::system_settings("org.gnome.desktop.interface")
        .map(|i| i.string("color-scheme") == "prefer-dark")
        .unwrap_or(true);
    let mut uri = if dark {
        bg.string("picture-uri-dark").to_string()
    } else {
        bg.string("picture-uri").to_string()
    };
    if uri.is_empty() {
        uri = if dark {
            bg.string("picture-uri").to_string()
        } else {
            bg.string("picture-uri-dark").to_string()
        };
    }
    glib::filename_from_uri(&uri)
        .ok()
        .map(|(p, _)| p)
        .or_else(|| uri.strip_prefix("file://").map(PathBuf::from))
}

/// Basename of the user's current active GNOME desktop wallpaper (Light or Dark).
pub fn current_dark_wallpaper_name() -> Option<String> {
    let path = current_active_wallpaper_path()?;
    path.file_name().and_then(|n| n.to_str()).map(|s| s.to_string())
}

/// True when the login wallpaper directory is user-writable so wallpaper sync runs without sudo.
pub fn gdm_wallpaper_user_writable() -> bool {
    let bg_dst = Path::new(GDM_BG_PNG);
    let Some(dir) = bg_dst.parent() else { return false };
    if !bg_dst.is_file() {
        return false;
    }
    let probe = dir.join(format!(".mackali-settings-probe-{}", std::process::id()));
    if std::fs::write(&probe, b"").is_ok() {
        let _ = std::fs::remove_file(&probe);
        true
    } else {
        false
    }
}

fn is_png_file(path: &Path) -> bool {
    use std::io::Read;
    let Ok(mut f) = std::fs::File::open(path) else { return false };
    let mut header = [0u8; 8];
    f.read_exact(&mut header).is_ok() && header == *b"\x89PNG\r\n\x1a\n"
}

/// Write/convert `src` into /usr/share/backgrounds/mackali/login-wallpaper.png (safe to run on a worker thread).
fn write_gdm_wallpaper_file(src: &Path) -> Result<String, String> {
    if !src.is_file() {
        return Err(format!("Wallpaper file not found: {}", src.display()));
    }
    let fname = src
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid wallpaper filename.".to_string())?
        .to_string();
    let bg_dst = Path::new(GDM_BG_PNG);
    let dir = bg_dst.parent().ok_or_else(|| "Invalid login wallpaper path.".to_string())?;
    let tmp = dir.join(format!("login-wallpaper.{}.tmp", std::process::id()));
    if is_png_file(src) {
        std::fs::copy(src, &tmp).map_err(|e| format!("Failed to copy wallpaper: {e}"))?;
    } else {
        let converted = Command::new("python3")
            .args([
                "-I",
                "-c",
                "import sys; from PIL import Image; Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], format='PNG', compress_level=1)",
            ])
            .arg(src)
            .arg(&tmp)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !converted {
            std::fs::copy(src, &tmp).map_err(|e| format!("Failed to copy wallpaper: {e}"))?;
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o644));
    }
    std::fs::rename(&tmp, bg_dst).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("Failed to replace login wallpaper: {e}")
    })?;
    let _ = std::fs::write(GDM_BG_NAME, format!("{fname}\n"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(GDM_BG_NAME, std::fs::Permissions::from_mode(0o644));
    }
    Ok(fname)
}

/// Sync the active desktop wallpaper asynchronously on a background thread so the GTK UI never freezes.
pub fn sync_gdm_wallpaper_direct_async<F>(on_done: F)
where
    F: FnOnce(Result<String, String>) + 'static,
{
    let Some(src) = current_active_wallpaper_path() else {
        on_done(Err("No active desktop wallpaper found.".to_string()));
        return;
    };
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(write_gdm_wallpaper_file(&src));
    });
    let mut cb = Some(on_done);
    glib::timeout_add_local(std::time::Duration::from_millis(40), move || match rx.try_recv() {
        Ok(res) => {
            if let Some(f) = cb.take() {
                f(res);
            }
            glib::ControlFlow::Break
        }
        Err(std::sync::mpsc::TryRecvError::Empty) => glib::ControlFlow::Continue,
        Err(std::sync::mpsc::TryRecvError::Disconnected) => {
            if let Some(f) = cb.take() {
                f(Err("Wallpaper sync worker exited unexpectedly.".to_string()));
            }
            glib::ControlFlow::Break
        }
    });
}

/// True when the GDM login wallpaper PNG, dconf override, and Kali's hardcoded login background symlink are installed.
pub fn gdm_dconf_wallpaper_installed() -> bool {
    const BG: &str = "/usr/share/backgrounds/mackali/login-wallpaper.png";
    const KALI_BG: &str = "/usr/share/desktop-base/kali-theme/login/background-blurred";
    let bg_ok = Path::new(BG).is_file();
    let dconf_ok = if Path::new("/usr/share/gdm/dconf").is_dir() {
        Path::new("/usr/share/gdm/dconf/99-mackali-wallpaper").is_file()
    } else {
        Path::new("/etc/dconf/db/gdm.d/99-mackali-wallpaper").is_file()
    };
    let kali_ok = if Path::new(KALI_BG).exists() || Path::new(KALI_BG).symlink_metadata().is_ok() {
        std::fs::read_link(KALI_BG)
            .map(|p| p == Path::new(BG))
            .unwrap_or(false)
    } else {
        true
    };
    bg_ok && dconf_ok && kali_ok
}

pub fn apt_available() -> bool {
    glib::find_program_in_path("apt-get").is_some()
}

pub fn mackali_is_paused() -> bool {
    glib::user_config_dir().join("macKali/paused").is_file()
}

pub fn pkg_manager_available() -> bool {
    apt_available()
        || glib::find_program_in_path("dnf").is_some()
        || glib::find_program_in_path("pacman").is_some()
}

pub fn mactahoe_shell_installed() -> bool {
    glib::user_data_dir()
        .join("themes/MacTahoe-Dark/gnome-shell/gnome-shell.css")
        .is_file()
}

pub fn keyd_installed() -> bool {
    glib::find_program_in_path("keyd").is_some()
        || glib::find_program_in_path("keyd.rvaiya").is_some()
        || Path::new("/usr/bin/keyd").is_file()
        || Path::new("/usr/bin/keyd.rvaiya").is_file()
        || Path::new("/usr/local/bin/keyd").is_file()
        || Path::new("/usr/local/bin/keyd.rvaiya").is_file()
}

pub fn cmd_shortcuts_installed() -> bool {
    std::fs::read_to_string("/etc/keyd/mackali-cmd.conf")
        .map(|c| c.contains("macKali Cmd Shortcuts"))
        .unwrap_or(false)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TerminalProfileMode {
    Off,
    Follow,
    Dark,
}

impl TerminalProfileMode {
    pub fn index(self) -> u32 {
        match self {
            TerminalProfileMode::Off => 0,
            TerminalProfileMode::Follow => 1,
            TerminalProfileMode::Dark => 2,
        }
    }

    pub fn from_index(idx: u32) -> Self {
        match idx {
            1 => TerminalProfileMode::Follow,
            2 => TerminalProfileMode::Dark,
            _ => TerminalProfileMode::Off,
        }
    }
}

pub fn terminal_profile_mode() -> TerminalProfileMode {
    let path = glib::user_config_dir().join("macKali/terminal-profile.conf");
    let Ok(content) = std::fs::read_to_string(&path) else {
        return TerminalProfileMode::Off;
    };
    for line in content.lines() {
        if let Some(v) = line.trim().strip_prefix("mode=") {
            return match v.trim() {
                "follow" => TerminalProfileMode::Follow,
                "dark" => TerminalProfileMode::Dark,
                _ => TerminalProfileMode::Off,
            };
        }
    }
    TerminalProfileMode::Off
}

pub fn gnome_terminal_available() -> bool {
    glib::find_program_in_path("gnome-terminal").is_some()
}

pub fn find_notes_bin() -> Option<PathBuf> {
    let local = glib::home_dir().join(".local/bin/mackali-notes");
    if local.is_file() {
        return Some(local);
    }
    glib::find_program_in_path("mackali-notes")
}

pub fn find_rquickshare_bin() -> Option<PathBuf> {
    let local = glib::home_dir().join(".local/bin/rquickshare");
    if local.is_file() {
        return Some(local);
    }
    glib::find_program_in_path("rquickshare")
}

pub fn find_localsend_bin() -> Option<PathBuf> {
    for name in ["localsend", "localsend_app"] {
        let local = glib::home_dir().join(".local/bin").join(name);
        if local.is_file() {
            return Some(local);
        }
        if let Some(p) = glib::find_program_in_path(name) {
            return Some(p);
        }
    }
    None
}

/// Relaunch the newly installed mackali-settings binary after this single-instance process exits.
pub fn relaunch_settings_general() -> Result<(), String> {
    let local = glib::home_dir().join(".local/bin/mackali-settings");
    let prog = if local.is_file() {
        local
    } else {
        std::env::current_exe().map_err(|e| format!("Could not locate mackali-settings: {e}"))?
    };
    Command::new("sh")
        .args([
            "-c",
            "sleep 0.4 && exec \"$1\" --page general",
            "_",
            &prog.to_string_lossy(),
        ])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("Could not launch {}: {e}", prog.display()))?;
    Ok(())
}

/// Locate the macKali checkout/release directory from ~/.config/macKali/install-root,
/// falling back to the self-contained runtime copy in ~/.local/share/macKali/runtime
/// so macKali Settings keeps working even if the user deletes ~/Downloads/macKali.
pub fn install_root() -> Option<PathBuf> {
    let marker = glib::user_config_dir().join("macKali/install-root");
    if let Ok(raw) = std::fs::read_to_string(&marker) {
        let p = PathBuf::from(raw.trim());
        if p.join("scripts/install.sh").is_file() {
            return Some(p);
        }
    }
    let runtime = glib::user_data_dir().join("macKali/runtime");
    if runtime.join("scripts/install.sh").is_file() {
        return Some(runtime);
    }
    // Fallback when running directly from cargo build inside the repo
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors() {
            if ancestor.join("scripts/install.sh").is_file() {
                return Some(ancestor.to_path_buf());
            }
        }
    }
    None
}

pub fn find_script(rel: &str) -> Option<PathBuf> {
    let p = install_root()?.join(rel);
    p.is_file().then_some(p)
}

pub struct ScriptOutput {
    pub success: bool,
    pub text: String,
}

/// Strip ANSI escape codes from script output so it reads cleanly in a GTK dialog.
pub fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' && chars.peek() == Some(&'[') {
            chars.next();
            for ch in chars.by_ref() {
                if ('@'..='~').contains(&ch) {
                    break;
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// Run an arbitrary executable in a background thread and return combined output via callback.
pub fn run_command_async<F>(
    bin: PathBuf,
    args: Vec<String>,
    extra_env: Vec<(String, String)>,
    on_done: F,
) where
    F: FnOnce(ScriptOutput) + 'static,
{
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut cmd = Command::new(&bin);
        cmd.args(&args);
        for (k, v) in extra_env {
            cmd.env(k, v);
        }
        let result = match cmd.output() {
            Ok(out) => {
                let mut combined = String::from_utf8_lossy(&out.stdout).into_owned();
                let err = String::from_utf8_lossy(&out.stderr);
                if !err.is_empty() {
                    if !combined.is_empty() && !combined.ends_with('\n') {
                        combined.push('\n');
                    }
                    combined.push_str(&err);
                }
                let cleaned = strip_ansi(&combined).trim().to_string();
                ScriptOutput {
                    success: out.status.success(),
                    text: if cleaned.is_empty() {
                        if out.status.success() {
                            "Completed successfully.".to_string()
                        } else {
                            format!("Command exited with status {}.", out.status)
                        }
                    } else {
                        cleaned
                    },
                }
            }
            Err(e) => ScriptOutput {
                success: false,
                text: format!("Could not start {}: {e}", bin.display()),
            },
        };
        let _ = tx.send(result);
    });

    let mut on_done = Some(on_done);
    glib::timeout_add_local(std::time::Duration::from_millis(80), move || {
        match rx.try_recv() {
            Ok(res) => {
                if let Some(cb) = on_done.take() {
                    cb(res);
                }
                glib::ControlFlow::Break
            }
            Err(std::sync::mpsc::TryRecvError::Empty) => glib::ControlFlow::Continue,
            Err(std::sync::mpsc::TryRecvError::Disconnected) => glib::ControlFlow::Break,
        }
    });
}

/// Run a macKali Bash script in a background thread and return combined output via callback.
pub fn run_script_async<F>(
    script: PathBuf,
    args: Vec<String>,
    extra_env: Vec<(String, String)>,
    on_done: F,
) where
    F: FnOnce(ScriptOutput) + 'static,
{
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut cmd = Command::new("bash");
        cmd.arg(&script);
        cmd.args(&args);
        for (k, v) in extra_env {
            cmd.env(k, v);
        }
        let result = match cmd.output() {
            Ok(out) => {
                let mut combined = String::from_utf8_lossy(&out.stdout).into_owned();
                let err = String::from_utf8_lossy(&out.stderr);
                if !err.is_empty() {
                    if !combined.is_empty() && !combined.ends_with('\n') {
                        combined.push('\n');
                    }
                    combined.push_str(&err);
                }
                let cleaned = strip_ansi(&combined).trim().to_string();
                ScriptOutput {
                    success: out.status.success(),
                    text: if cleaned.is_empty() {
                        if out.status.success() {
                            "Completed successfully.".to_string()
                        } else {
                            format!("Command exited with status {}.", out.status)
                        }
                    } else {
                        cleaned
                    },
                }
            }
            Err(e) => ScriptOutput {
                success: false,
                text: format!("Could not start {}: {e}", script.display()),
            },
        };
        let _ = tx.send(result);
    });

    let mut on_done = Some(on_done);
    glib::timeout_add_local(std::time::Duration::from_millis(80), move || {
        match rx.try_recv() {
            Ok(res) => {
                if let Some(cb) = on_done.take() {
                    cb(res);
                }
                glib::ControlFlow::Break
            }
            Err(std::sync::mpsc::TryRecvError::Empty) => glib::ControlFlow::Continue,
            Err(std::sync::mpsc::TryRecvError::Disconnected) => glib::ControlFlow::Break,
        }
    });
}

// ---------------------------------------------------------------------------- Automatic update state

fn update_check_conf_path() -> PathBuf {
    glib::user_config_dir().join("macKali").join("update-check.conf")
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let s = raw.trim().strip_prefix('v').unwrap_or(raw.trim());
    let mut parts = s.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

fn read_update_conf() -> (bool, String, String, String, String) {
    let mut enabled = true;
    let mut last_checked = String::from("0");
    let mut latest = String::new();
    let mut notified = String::new();
    let mut notes = String::new();
    if let Ok(content) = std::fs::read_to_string(update_check_conf_path()) {
        for line in content.lines() {
            let Some((k, v)) = line.trim().split_once('=') else { continue };
            let val = v.trim();
            match k.trim() {
                "enabled" => enabled = val != "false" && val != "0",
                "last_checked" => last_checked = val.to_string(),
                "latest_version" => latest = val.to_string(),
                "notified_version" => notified = val.to_string(),
                "release_notes" => notes = val.replace("||", "\n"),
                _ => {}
            }
        }
    }
    (enabled, last_checked, latest, notified, notes)
}

pub fn auto_update_notify_enabled() -> bool {
    read_update_conf().0
}

pub fn set_auto_update_notify_enabled(enabled: bool) {
    let (_, last_checked, latest, notified, notes) = read_update_conf();
    let encoded_notes = notes.replace('\n', "||");
    let content = format!(
        "enabled={}\nlast_checked={last_checked}\nlatest_version={latest}\nnotified_version={notified}\nrelease_notes={encoded_notes}\n",
        if enabled { "true" } else { "false" }
    );
    write_atomic(&update_check_conf_path(), &content);
}

/// Highest installed macKali version across this binary, install-root/VERSION, and runtime/VERSION.
/// Prevents stale update prompts right after an in-place update before Settings is restarted.
pub fn installed_version() -> String {
    let mut best = env!("CARGO_PKG_VERSION").to_string();
    let mut best_sv = parse_semver(&best);
    let mut candidates = Vec::new();
    if let Some(root) = install_root() {
        candidates.push(root.join("VERSION"));
    }
    candidates.push(glib::user_data_dir().join("macKali/runtime/VERSION"));
    for ver_path in candidates {
        if let Ok(raw) = std::fs::read_to_string(ver_path) {
            let clean = raw.trim();
            if let Some(sv) = parse_semver(clean) {
                if best_sv.is_none_or(|b| sv > b) {
                    best = clean.trim_start_matches('v').to_string();
                    best_sv = Some(sv);
                }
            }
        }
    }
    best
}

/// Returns `Some("vX.Y.Z")` when `mackalid` recorded a GitHub release newer than the installed version.
pub fn pending_update_version() -> Option<String> {
    let (_, _, latest, _, _) = read_update_conf();
    let cur = parse_semver(&installed_version())?;
    let lat = parse_semver(&latest)?;
    (lat > cur).then_some(latest)
}

/// Returns plain-English "What's new" highlights for the pending release, if available.
pub fn pending_update_notes() -> Option<String> {
    let _ = pending_update_version()?;
    let (_, _, _, _, notes) = read_update_conf();
    let trimmed = notes.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

pub fn clear_pending_update_version() {
    let (enabled, last_checked, _, _, _) = read_update_conf();
    let content = format!(
        "enabled={}\nlast_checked={last_checked}\nlatest_version=\nnotified_version=\nrelease_notes=\n",
        if enabled { "true" } else { "false" }
    );
    write_atomic(&update_check_conf_path(), &content);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn side_is_read_from_the_close_button() {
        assert!(buttons_on_left(LAYOUT_LEFT));
        assert!(!buttons_on_left(LAYOUT_RIGHT));
        assert!(!buttons_on_left("appmenu:minimize,maximize,close"));
        assert!(buttons_on_left("close:"));
    }

    #[test]
    fn decoration_layout_line_is_rewritten_only_when_present() {
        let ini = "[Settings]\ngtk-theme-name=MacTahoe-Dark\ngtk-decoration-layout=close,minimize,maximize:\n";
        let out = rewrite_decoration_layout(ini, LAYOUT_RIGHT).unwrap();
        assert!(out.contains("gtk-decoration-layout=:minimize,maximize,close\n"));
        assert!(out.contains("gtk-theme-name=MacTahoe-Dark"));
        assert_eq!(rewrite_decoration_layout(&out, LAYOUT_RIGHT), None);
        assert_eq!(rewrite_decoration_layout("[Settings]\n", LAYOUT_RIGHT), None);
    }

    #[test]
    fn libadwaita_block_toggles_cleanly_preserving_user_css() {
        let user = "/* === BEGIN MACKALI TRAFFIC LIGHTS === */\nbutton {}\n/* === END MACKALI TRAFFIC LIGHTS === */\n";
        let on = rewrite_libadwaita_block(user, true, true).unwrap();
        assert!(gtk4_libadwaita_enabled_in(&on));
        assert!(on.contains("mackali/Dark/gtk.css"));
        assert!(on.contains("BEGIN MACKALI TRAFFIC LIGHTS"));
        assert_eq!(rewrite_libadwaita_block(&on, true, true), None);

        let off = rewrite_libadwaita_block(&on, false, true).unwrap();
        assert!(!gtk4_libadwaita_enabled_in(&off));
        assert!(off.contains("BEGIN MACKALI TRAFFIC LIGHTS"));
        assert_eq!(rewrite_libadwaita_block(&off, false, true), None);
    }

    #[test]
    fn ansi_codes_are_stripped() {
        assert_eq!(strip_ansi("\x1b[32mOK\x1b[0m done"), "OK done");
    }

    #[test]
    fn semver_helper_compares_strict_versions() {
        assert_eq!(parse_semver("v2.3.0"), Some((2, 3, 0)));
        assert_eq!(parse_semver("2.4.1"), Some((2, 4, 1)));
        assert_eq!(parse_semver("invalid"), None);
    }

    #[test]
    fn wallpaper_stem_formats_clean_title() {
        assert_eq!(wallpaper_title_from_stem("sequoia-floresta"), "Sequoia Floresta");
        assert_eq!(wallpaper_title_from_stem("sonoma_horizon"), "Sonoma Horizon");
    }
}
