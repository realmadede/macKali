//! Desktop-wide choices: which side the window buttons sit on, and which wallpaper pair is used.

use std::path::PathBuf;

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
            let tmp = path.with_extension("ini.mackali");
            if std::fs::write(&tmp, next).and_then(|_| std::fs::rename(&tmp, &path)).is_err() {
                eprintln!("mackali-settings: cannot update {}", path.display());
            }
        }
    }
}

/// Replace an existing gtk-decoration-layout line; files without one are left alone.
pub fn rewrite_decoration_layout(content: &str, layout: &str) -> Option<String> {
    let mut changed = false;
    let lines: Vec<String> = content
        .lines()
        .map(|line| {
            let key = line.split('=').next().unwrap_or("").trim();
            if key == "gtk-decoration-layout" {
                let next = format!("gtk-decoration-layout={layout}");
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

// ---------------------------------------------------------------------------- wallpapers

pub struct WallpaperPair {
    pub name: &'static str,
    pub light: String,
    pub dark: String,
}

fn backgrounds() -> PathBuf {
    glib::user_data_dir().join("backgrounds/macKali")
}

fn first_existing(candidates: &[PathBuf]) -> Option<String> {
    candidates.iter().find(|p| p.is_file()).map(|p| format!("file://{}", p.display()))
}

/// The pairs that are installed on this machine: macKali's own, and Apple's Tahoe
/// (4K day/night when you added them, else the smaller copies).
pub fn wallpaper_pairs() -> Vec<WallpaperPair> {
    let dir = backgrounds();
    let apple = dir.join("apple");
    let mut pairs = Vec::new();
    if let (Some(light), Some(dark)) = (
        first_existing(&[dir.join("macOS-macKali-Light.png")]),
        first_existing(&[dir.join("macOS-macKali-Dark.png")]),
    ) {
        pairs.push(WallpaperPair { name: "macKali", light, dark });
    }
    if let (Some(light), Some(dark)) = (
        first_existing(&[apple.join("tahoe-day.jpg"), apple.join("tahoe-claro.jpg")]),
        first_existing(&[apple.join("tahoe-night.jpg"), apple.join("tahoe-escuro.jpg")]),
    ) {
        pairs.push(WallpaperPair { name: "Tahoe", light, dark });
    }
    pairs
}

/// Apply a pair. Control Center re-applies its own light/dark wallpaper keys on every switch, so
/// they are set too, or it would put the previous wallpaper back.
pub fn set_wallpaper(background: &gio::Settings, pair: &WallpaperPair) {
    let set = |s: &gio::Settings, key: &str, value: &str| {
        if s.string(key) != value {
            let _ = s.set_string(key, value);
        }
    };
    set(background, "picture-uri", &pair.light);
    set(background, "picture-uri-dark", &pair.dark);
    if let Some(cc) = ext::settings("macos-control-center@keyunge.dev", "org.gnome.shell.extensions.macos-control-center") {
        set(&cc, "light-wallpaper", &pair.light);
        set(&cc, "dark-wallpaper", &pair.dark);
    }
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
}
