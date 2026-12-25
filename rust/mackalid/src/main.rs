//! mackalid: macKali's background helper (systemd user service).
//!
//! When GNOME's light/dark setting changes it switches the MacTahoe GTK and shell themes, the
//! macKali icon overlay and the libadwaita stylesheet import to the matching variant. It only
//! changes values that already belong to macKali's theme families.
//!
//! Usage: mackalid            run until stopped (the service)
//!        mackalid --once     apply once for the current setting and exit
//!        mackalid --dry-run  print what would change and exit

use std::path::PathBuf;

use gio::prelude::*;
use mackalid::{
    parse_terminal_mode, rewrite_gtk4_css, rewrite_settings_ini_theme, rewrite_terminal_gtk3_css,
    terminal_palette, terminal_variant, themed_name, Variant, TERMINAL_PROFILE_UUID,
};

const INTERFACE: &str = "org.gnome.desktop.interface";
const USER_THEME: &str = "org.gnome.shell.extensions.user-theme";
const USER_THEME_UUID: &str = "user-theme@gnome-shell-extensions.gcampax.github.com";
const TERMINAL_PROFILE_SCHEMA: &str = "org.gnome.Terminal.Legacy.Profile";
const TERMINAL_SETTINGS_SCHEMA: &str = "org.gnome.Terminal.Legacy.Settings";

fn lookup_user_theme(default_source: &gio::SettingsSchemaSource) -> Option<gio::Settings> {
    if let Some(schema) = default_source.lookup(USER_THEME, true) {
        return Some(gio::Settings::new_full(&schema, None::<&gio::SettingsBackend>, None));
    }
    let user_schemas = glib::user_data_dir()
        .join("gnome-shell/extensions")
        .join(USER_THEME_UUID)
        .join("schemas");
    if user_schemas.is_dir() {
        if let Ok(src) = gio::SettingsSchemaSource::from_directory(&user_schemas, Some(default_source), false) {
            if let Some(schema) = src.lookup(USER_THEME, false) {
                return Some(gio::Settings::new_full(&schema, None::<&gio::SettingsBackend>, None));
            }
        }
    }
    None
}

struct Helper {
    interface: gio::Settings,
    user_theme: Option<gio::Settings>,
    terminal_profile: Option<gio::Settings>,
    terminal_settings: Option<gio::Settings>,
    dry_run: bool,
}

impl Helper {
    fn new(dry_run: bool) -> Option<Helper> {
        let source = gio::SettingsSchemaSource::default()?;
        source.lookup(INTERFACE, true)?;
        let user_theme = lookup_user_theme(&source);
        let terminal_profile = source.lookup(TERMINAL_PROFILE_SCHEMA, true).map(|_| {
            gio::Settings::with_path(
                TERMINAL_PROFILE_SCHEMA,
                &format!("/org/gnome/terminal/legacy/profiles:/:{TERMINAL_PROFILE_UUID}/"),
            )
        });
        let terminal_settings = source
            .lookup(TERMINAL_SETTINGS_SCHEMA, true)
            .map(|_| gio::Settings::new(TERMINAL_SETTINGS_SCHEMA));
        Some(Helper {
            interface: gio::Settings::new(INTERFACE),
            user_theme,
            terminal_profile,
            terminal_settings,
            dry_run,
        })
    }

    fn variant(&self) -> Variant {
        Variant::from_color_scheme(&self.interface.string("color-scheme"))
    }

    fn switch_key(&self, settings: &gio::Settings, key: &str, variant: Variant) {
        let current = settings.string(key);
        if let Some(next) = themed_name(&current, variant) {
            if self.dry_run {
                println!("{key}: {current} -> {next}");
            } else if let Err(e) = settings.set_string(key, &next) {
                eprintln!("mackalid: cannot set {key}: {e}");
            }
        }
    }

    fn switch_css(&self, variant: Variant) {
        let path = gtk4_css_path();
        let Ok(content) = std::fs::read_to_string(&path) else { return };
        if let Some(next) = rewrite_gtk4_css(&content, variant) {
            if self.dry_run {
                println!("{}: import mackali/{}/gtk.css", path.display(), variant.title());
                return;
            }
            // Write next to the file, then rename, so apps never read a half-written stylesheet
            let tmp = path.with_extension("css.mackalid");
            if let Err(e) = std::fs::write(&tmp, next).and_then(|_| std::fs::rename(&tmp, &path)) {
                eprintln!("mackalid: cannot update {}: {e}", path.display());
            }
        }
    }

    fn switch_terminal(&self, variant: Variant) {
        let Some(ref term) = self.terminal_profile else { return };
        let conf_path = terminal_conf_path();
        let Ok(content) = std::fs::read_to_string(&conf_path) else { return };
        let mode = parse_terminal_mode(&content);
        let Some(target) = terminal_variant(mode, variant) else { return };
        let pal = terminal_palette(target);
        let gtk3_path = gtk3_css_path();
        let gtk3_next = std::fs::read_to_string(&gtk3_path)
            .ok()
            .and_then(|c| rewrite_terminal_gtk3_css(&c, target));
        let chrome_matches = self
            .terminal_settings
            .as_ref()
            .map(|ts| ts.string("theme-variant") == pal.theme_variant)
            .unwrap_or(true);
        if term.string("background-color") == pal.background
            && term.string("foreground-color") == pal.foreground
            && chrome_matches
            && gtk3_next.is_none()
        {
            return;
        }
        if self.dry_run {
            println!("gnome-terminal (macKali): switch palette to {}", target.title());
            return;
        }
        let _ = term.set_string("background-color", pal.background);
        let _ = term.set_string("foreground-color", pal.foreground);
        let _ = term.set_string("bold-color", pal.bold);
        let _ = term.set_string("cursor-background-color", pal.cursor_bg);
        let _ = term.set_string("cursor-foreground-color", pal.cursor_fg);
        if let Some(schema) = term.settings_schema() {
            if schema.has_key("use-transparent-background") {
                let _ = term.set_boolean("use-transparent-background", true);
            }
            if schema.has_key("background-transparency-percent") {
                let _ = term.set_int("background-transparency-percent", pal.transparency_percent);
            }
        }
        let _ = term.set_strv("palette", pal.palette);
        if let Some(ref ts) = self.terminal_settings {
            let _ = ts.set_string("theme-variant", pal.theme_variant);
        }
        if let Some(next_css) = gtk3_next {
            let tmp = gtk3_path.with_extension("css.mackalid");
            if let Err(e) = std::fs::write(&tmp, next_css).and_then(|_| std::fs::rename(&tmp, &gtk3_path)) {
                eprintln!("mackalid: cannot update {}: {e}", gtk3_path.display());
            }
        }
    }

    fn switch_settings_ini(&self, variant: Variant) {
        for ver in ["gtk-3.0", "gtk-4.0"] {
            let path = glib::user_config_dir().join(ver).join("settings.ini");
            let Ok(content) = std::fs::read_to_string(&path) else { continue };
            if let Some(next) = rewrite_settings_ini_theme(&content, variant) {
                if self.dry_run {
                    println!("{}: switch gtk-theme-name to {}", path.display(), variant.title());
                    continue;
                }
                let tmp = path.with_extension("ini.mackalid");
                if let Err(e) = std::fs::write(&tmp, next).and_then(|_| std::fs::rename(&tmp, &path)) {
                    eprintln!("mackalid: cannot update {}: {e}", path.display());
                }
            }
        }
    }

    fn apply(&self) {
        let variant = self.variant();
        self.switch_css(variant);
        self.switch_settings_ini(variant);
        self.switch_terminal(variant);
        self.switch_key(&self.interface, "gtk-theme", variant);
        self.switch_key(&self.interface, "icon-theme", variant);
        if let Some(user_theme) = &self.user_theme {
            self.switch_key(user_theme, "name", variant);
        }
        if !self.dry_run {
            gio::Settings::sync();
        }
    }
}

fn gtk3_css_path() -> PathBuf {
    glib::user_config_dir().join("gtk-3.0").join("gtk.css")
}

fn gtk4_css_path() -> PathBuf {
    glib::user_config_dir().join("gtk-4.0").join("gtk.css")
}

fn terminal_conf_path() -> PathBuf {
    glib::user_config_dir().join("macKali").join("terminal-profile.conf")
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let dry_run = args.iter().any(|a| a == "--dry-run");
    let once = dry_run || args.iter().any(|a| a == "--once");
    if args.iter().any(|a| a == "-h" || a == "--help") {
        println!("mackalid [--once | --dry-run]: follow GNOME light/dark for macKali themes");
        return;
    }

    let Some(helper) = Helper::new(dry_run) else {
        eprintln!("mackalid: GNOME interface settings are not available");
        std::process::exit(1);
    };
    helper.apply();
    if once {
        return;
    }

    let main_loop = glib::MainLoop::new(None, false);
    let helper = std::rc::Rc::new(helper);
    let h = helper.clone();
    helper.interface.connect_changed(Some("color-scheme"), move |_, _| h.apply());

    let ml = main_loop.clone();
    glib::unix_signal_add_local(libc_sigterm(), move || {
        ml.quit();
        glib::ControlFlow::Break
    });
    main_loop.run();
}

// SIGTERM without pulling in the libc crate
const fn libc_sigterm() -> i32 {
    15
}
