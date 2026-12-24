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
use mackalid::{rewrite_gtk4_css, themed_name, Variant};

const INTERFACE: &str = "org.gnome.desktop.interface";
const USER_THEME: &str = "org.gnome.shell.extensions.user-theme";

struct Helper {
    interface: gio::Settings,
    user_theme: Option<gio::Settings>,
    dry_run: bool,
}

impl Helper {
    fn new(dry_run: bool) -> Option<Helper> {
        let source = gio::SettingsSchemaSource::default()?;
        source.lookup(INTERFACE, true)?;
        let user_theme = source.lookup(USER_THEME, true).map(|_| gio::Settings::new(USER_THEME));
        Some(Helper { interface: gio::Settings::new(INTERFACE), user_theme, dry_run })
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

    fn apply(&self) {
        let variant = self.variant();
        self.switch_css(variant);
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

fn gtk4_css_path() -> PathBuf {
    glib::user_config_dir().join("gtk-4.0").join("gtk.css")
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
