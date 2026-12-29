//! mackalid: macKali's background helper (systemd user service).
//!
//! When GNOME's light/dark setting changes it switches the MacTahoe GTK and shell themes, the
//! macKali icon overlay and the libadwaita stylesheet import to the matching variant. It only
//! changes values that already belong to macKali's theme families.
//!
//! Usage: mackalid                  run until stopped (the service)
//!        mackalid --once           apply once for the current setting and exit
//!        mackalid --dry-run        print what would change and exit
//!        mackalid --check-updates  check GitHub releases once and notify if newer

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::rc::Rc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use gio::prelude::*;
use glib::variant::ToVariant;
use mackalid::{
    extract_github_body, extract_github_tag, is_newer_version, parse_terminal_mode,
    parse_update_state, pending_notification, render_update_state, rewrite_gtk4_css,
    rewrite_settings_ini_theme, rewrite_terminal_gtk3_css, should_check_now,
    summarize_release_notes, terminal_palette, terminal_variant, themed_name, UpdateState, Variant,
    TERMINAL_PROFILE_UUID,
};

const INTERFACE: &str = "org.gnome.desktop.interface";
const BACKGROUND: &str = "org.gnome.desktop.background";
const GDM_BG_PNG: &str = "/usr/share/backgrounds/mackali/login-wallpaper.png";
const GDM_BG_NAME: &str = "/usr/share/backgrounds/mackali/login-wallpaper.name";
const USER_THEME: &str = "org.gnome.shell.extensions.user-theme";
const USER_THEME_UUID: &str = "user-theme@gnome-shell-extensions.gcampax.github.com";
const TERMINAL_PROFILE_SCHEMA: &str = "org.gnome.Terminal.Legacy.Profile";
const TERMINAL_SETTINGS_SCHEMA: &str = "org.gnome.Terminal.Legacy.Settings";
const GITHUB_LATEST_URL: &str = "https://api.github.com/repos/realmadede/macKali/releases/latest";
const UPDATE_CHECK_INTERVAL_SECS: u64 = 24 * 60 * 60;
const INITIAL_UPDATE_DELAY_SECS: u32 = 45;
const PERIODIC_POLL_SECS: u32 = 6 * 60 * 60;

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
    background: Option<gio::Settings>,
    user_theme: Option<gio::Settings>,
    terminal_profile: Option<gio::Settings>,
    terminal_settings: Option<gio::Settings>,
    dry_run: bool,
}

impl Helper {
    fn new(dry_run: bool) -> Option<Helper> {
        let source = gio::SettingsSchemaSource::default()?;
        source.lookup(INTERFACE, true)?;
        let background = source.lookup(BACKGROUND, true).map(|_| gio::Settings::new(BACKGROUND));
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
            background,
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
            if !write_atomic_pid(&path, &next) {
                eprintln!("mackalid: cannot update {}", path.display());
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
            if !write_atomic_pid(&gtk3_path, &next_css) {
                eprintln!("mackalid: cannot update {}", gtk3_path.display());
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
                if !write_atomic_pid(&path, &next) {
                    eprintln!("mackalid: cannot update {}", path.display());
                }
            }
        }
    }

    fn sync_gdm_wallpaper(&self) {
        if is_paused() {
            return;
        }
        let bg_dst = Path::new(GDM_BG_PNG);
        if !bg_dst.is_file() {
            return;
        }
        // Only auto-sync when the user owns/can write the login wallpaper directory (no sudo needed)
        let Some(bg_dir) = bg_dst.parent() else { return };
        let probe = bg_dir.join(format!(".mackalid-probe-{}", std::process::id()));
        if std::fs::write(&probe, b"").is_err() {
            return;
        }
        let _ = std::fs::remove_file(&probe);

        let Some(ref bg) = self.background else { return };
        let dark = self.interface.string("color-scheme") == "prefer-dark";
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
        let Some(src_path) = glib::filename_from_uri(&uri)
            .ok()
            .map(|(p, _)| p)
            .or_else(|| uri.strip_prefix("file://").map(PathBuf::from))
        else {
            return;
        };
        if !src_path.is_file() {
            return;
        }
        let Some(fname) = src_path.file_name().and_then(|n| n.to_str()) else { return };
        let synced = std::fs::read_to_string(GDM_BG_NAME)
            .ok()
            .map(|s| s.trim().to_string());
        if synced.as_deref() == Some(fname) {
            return;
        }
        if self.dry_run {
            println!("gdm login wallpaper: sync -> {fname}");
            return;
        }
        let bg_dir_owned = bg_dir.to_path_buf();
        let bg_dst_owned = bg_dst.to_path_buf();
        let fname_owned = fname.to_string();
        std::thread::spawn(move || {
            let tmp_png = bg_dir_owned.join(format!("login-wallpaper.{}.tmp", std::process::id()));
            let is_png = {
                use std::io::Read;
                std::fs::File::open(&src_path)
                    .ok()
                    .and_then(|mut f| {
                        let mut h = [0u8; 8];
                        f.read_exact(&mut h).ok().map(|_| h == *b"\x89PNG\r\n\x1a\n")
                    })
                    .unwrap_or(false)
            };
            let ok = if is_png {
                std::fs::copy(&src_path, &tmp_png).is_ok()
            } else {
                Command::new("python3")
                    .args([
                        "-I",
                        "-c",
                        "import sys; from PIL import Image; Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], format='PNG', compress_level=1)",
                    ])
                    .arg(&src_path)
                    .arg(&tmp_png)
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false)
                    || std::fs::copy(&src_path, &tmp_png).is_ok()
            };
            if !ok {
                let _ = std::fs::remove_file(&tmp_png);
                return;
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&tmp_png, std::fs::Permissions::from_mode(0o644));
            }
            if std::fs::rename(&tmp_png, &bg_dst_owned).is_ok() {
                let _ = write_atomic_pid(Path::new(GDM_BG_NAME), &format!("{fname_owned}\n"));
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = std::fs::set_permissions(GDM_BG_NAME, std::fs::Permissions::from_mode(0o644));
                }
            } else {
                let _ = std::fs::remove_file(&tmp_png);
            }
        });
    }

    fn apply(&self) {
        if is_paused() {
            if self.dry_run {
                println!("macKali is paused; skipping theme sync");
            }
            return;
        }
        let variant = self.variant();
        self.switch_css(variant);
        self.switch_settings_ini(variant);
        self.switch_terminal(variant);
        self.switch_key(&self.interface, "gtk-theme", variant);
        self.switch_key(&self.interface, "icon-theme", variant);
        if let Some(user_theme) = &self.user_theme {
            self.switch_key(user_theme, "name", variant);
        }
        self.sync_gdm_wallpaper();
        if !self.dry_run {
            gio::Settings::sync();
        }
    }
}

fn paused_flag_path() -> PathBuf {
    glib::user_config_dir().join("macKali").join("paused")
}

fn is_paused() -> bool {
    paused_flag_path().is_file()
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

fn update_state_path() -> PathBuf {
    glib::user_config_dir().join("macKali").join("update-check.conf")
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn read_update_state() -> UpdateState {
    std::fs::read_to_string(update_state_path())
        .map(|s| parse_update_state(&s))
        .unwrap_or_default()
}

fn write_atomic_pid(path: &Path, content: &str) -> bool {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("tmp");
    let tmp = path.with_extension(format!("{ext}.mackalid.{}.tmp", std::process::id()));
    if std::fs::write(&tmp, content).and_then(|_| std::fs::rename(&tmp, path)).is_err() {
        let _ = std::fs::remove_file(&tmp);
        return false;
    }
    true
}

fn write_update_state(state: &UpdateState) {
    let path = update_state_path();
    let _ = write_atomic_pid(&path, &render_update_state(state));
}

fn installed_version() -> String {
    let mut best = env!("CARGO_PKG_VERSION").to_string();
    let cfg_dir = glib::user_config_dir().join("macKali");
    for marker in ["install-root", "repo-path"] {
        if let Ok(repo) = std::fs::read_to_string(cfg_dir.join(marker)) {
            let ver_path = PathBuf::from(repo.trim()).join("VERSION");
            if let Ok(ver) = std::fs::read_to_string(ver_path) {
                let clean = ver.trim().to_string();
                if is_newer_version(&best, &clean) {
                    best = clean;
                }
            }
        }
    }
    best
}

fn fetch_latest_release() -> Option<(String, String)> {
    let ua = format!("macKali/{}", env!("CARGO_PKG_VERSION"));
    let out = Command::new("curl")
        .args([
            "-fsSL",
            "--max-time",
            "8",
            "-H",
            "Accept: application/vnd.github+json",
            "-H",
            &format!("User-Agent: {ua}"),
            GITHUB_LATEST_URL,
        ])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let body = String::from_utf8_lossy(&out.stdout);
    let tag = extract_github_tag(&body)?;
    let notes = extract_github_body(&body)
        .map(|b| summarize_release_notes(&b))
        .unwrap_or_default();
    Some((tag, notes))
}

/// Send a native GNOME desktop notification via `org.freedesktop.Notifications.Notify`.
/// Returns the notification ID so `ActionInvoked` can open macKali Settings when clicked.
fn send_update_notification(latest: &str, notes: &str) -> Option<u32> {
    let bus = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).ok()?;
    let summary = format!("macKali {latest} is available");
    let preview: String = notes.lines().take(2).collect::<Vec<_>>().join("\n");
    let body = if preview.is_empty() {
        "Open macKali Settings to review and install the update.".to_string()
    } else {
        format!("{preview}\nOpen macKali Settings to see what's new and update.")
    };
    let actions: Vec<&str> = vec!["update", "What's New…", "default", "Open macKali Settings"];
    let mut hints: HashMap<&str, glib::Variant> = HashMap::new();
    hints.insert("desktop-entry", "io.github.realmadede.macKali.Settings".to_variant());
    hints.insert("urgency", (1u8).to_variant());

    let params = (
        "macKali",
        0u32,
        "mackali-brand",
        summary.as_str(),
        body.as_str(),
        actions,
        hints,
        -1i32,
    )
        .to_variant();

    let reply = bus
        .call_sync(
            Some("org.freedesktop.Notifications"),
            "/org/freedesktop/Notifications",
            "org.freedesktop.Notifications",
            "Notify",
            Some(&params),
            Some(glib::VariantTy::new("(u)").ok()?),
            gio::DBusCallFlags::NONE,
            3000,
            gio::Cancellable::NONE,
        )
        .ok()?;
    reply.child_value(0).get::<u32>()
}

fn open_mackali_settings_general() {
    let bin = glib::home_dir().join(".local/bin/mackali-settings");
    let prog = if bin.is_file() {
        bin.into_os_string()
    } else {
        std::ffi::OsString::from("mackali-settings")
    };
    let _ = Command::new(prog).args(["--page", "general"]).spawn();
}

enum UpdateCheckResult {
    Available(String, String),
    UpToDate,
    Failed,
}

/// Runs on a background thread (never blocks GLib's main loop).
fn check_updates_worker(force: bool) -> UpdateCheckResult {
    let state = read_update_state();
    let now = now_unix_secs();
    if !force && !should_check_now(&state, now, UPDATE_CHECK_INTERVAL_SECS) {
        return match pending_notification(&state, &installed_version()) {
            Some(v) => UpdateCheckResult::Available(v, state.release_notes),
            None => UpdateCheckResult::UpToDate,
        };
    }
    if !state.enabled && !force {
        return UpdateCheckResult::UpToDate;
    }
    let Some((latest, notes)) = fetch_latest_release() else {
        // Offline or GitHub unreachable: retry later without spamming
        return UpdateCheckResult::Failed;
    };
    // Re-read before writing so user toggles made during curl are never clobbered
    let mut fresh = read_update_state();
    fresh.last_checked = now;
    fresh.latest_version = latest;
    fresh.release_notes = notes;
    write_update_state(&fresh);
    if force {
        let cur = installed_version();
        if is_newer_version(&cur, &fresh.latest_version) {
            return UpdateCheckResult::Available(fresh.latest_version, fresh.release_notes);
        }
        return UpdateCheckResult::UpToDate;
    }
    match pending_notification(&fresh, &installed_version()) {
        Some(v) => UpdateCheckResult::Available(v, fresh.release_notes),
        None => UpdateCheckResult::UpToDate,
    }
}

fn trigger_background_update_check(active_notif_id: Rc<RefCell<Option<u32>>>) {
    let (tx, rx) = std::sync::mpsc::channel::<UpdateCheckResult>();
    std::thread::spawn(move || {
        let _ = tx.send(check_updates_worker(false));
    });
    glib::timeout_add_local(Duration::from_millis(500), move || match rx.try_recv() {
        Ok(UpdateCheckResult::Available(latest, notes)) => {
            if let Some(id) = send_update_notification(&latest, &notes) {
                *active_notif_id.borrow_mut() = Some(id);
                let mut state = read_update_state();
                state.notified_version = latest;
                write_update_state(&state);
            }
            glib::ControlFlow::Break
        }
        Ok(UpdateCheckResult::UpToDate | UpdateCheckResult::Failed)
        | Err(std::sync::mpsc::TryRecvError::Disconnected) => glib::ControlFlow::Break,
        Err(std::sync::mpsc::TryRecvError::Empty) => glib::ControlFlow::Continue,
    });
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let dry_run = args.iter().any(|a| a == "--dry-run");
    let once = dry_run || args.iter().any(|a| a == "--once");
    let check_updates = args.iter().any(|a| a == "--check-updates");
    if args.iter().any(|a| a == "-h" || a == "--help") {
        println!("mackalid [--once | --dry-run | --check-updates]: follow GNOME light/dark and notify on macKali updates");
        return;
    }

    if check_updates {
        match check_updates_worker(true) {
            UpdateCheckResult::Available(latest, notes) => {
                println!("Update available: {latest}");
                if !notes.is_empty() {
                    println!("{notes}");
                }
                if send_update_notification(&latest, &notes).is_some() {
                    let mut state = read_update_state();
                    state.notified_version = latest;
                    write_update_state(&state);
                }
            }
            UpdateCheckResult::UpToDate => {
                println!("macKali {} is up to date.", installed_version());
            }
            UpdateCheckResult::Failed => {
                eprintln!("macKali update check failed (offline, curl missing, or GitHub unreachable).");
                std::process::exit(1);
            }
        }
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
    let helper = Rc::new(helper);
    let h = helper.clone();
    helper.interface.connect_changed(Some("color-scheme"), move |_, _| h.apply());
    if let Some(ref bg) = helper.background {
        // GLib requires an initial read before emitting changed signals
        let _ = bg.string("picture-uri");
        let _ = bg.string("picture-uri-dark");
        let h1 = helper.clone();
        bg.connect_changed(Some("picture-uri"), move |_, _| h1.sync_gdm_wallpaper());
        let h2 = helper.clone();
        bg.connect_changed(Some("picture-uri-dark"), move |_, _| h2.sync_gdm_wallpaper());
    }

    // Subscribe to GNOME notification action clicks so clicking "Update…" opens macKali Settings
    let active_notif_id: Rc<RefCell<Option<u32>>> = Rc::new(RefCell::new(None));
    let _notif_sub = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE)
        .ok()
        .map(|bus| {
            let notif_id_c = active_notif_id.clone();
            let sub_id = bus.subscribe_to_signal(
                Some("org.freedesktop.Notifications"),
                Some("org.freedesktop.Notifications"),
                Some("ActionInvoked"),
                Some("/org/freedesktop/Notifications"),
                None,
                gio::DBusSignalFlags::NONE,
                move |signal| {
                    if let Some((id, action)) = signal.parameters.get::<(u32, String)>() {
                        if *notif_id_c.borrow() == Some(id)
                            && (action == "update" || action == "default")
                        {
                            open_mackali_settings_general();
                        }
                    }
                },
            );
            (bus, sub_id)
        });

    // Check for new releases once shortly after login, then every 6 hours (rate-limited to 24h on disk)
    let id_initial = active_notif_id.clone();
    glib::timeout_add_seconds_local_once(INITIAL_UPDATE_DELAY_SECS, move || {
        trigger_background_update_check(id_initial);
    });
    let id_periodic = active_notif_id.clone();
    glib::timeout_add_seconds_local(PERIODIC_POLL_SECS, move || {
        trigger_background_update_check(id_periodic.clone());
        glib::ControlFlow::Continue
    });

    // Optional Auto Light/Dark (Sunrise → Sunset) appearance scheduler
    let last_auto_variant: Rc<RefCell<Option<mackalid::Variant>>> = Rc::new(RefCell::new(None));
    let auto_check = {
        let iface = helper.interface.clone();
        let last_v = last_auto_variant.clone();
        move || {
            let cfg_path = glib::user_config_dir().join("macKali").join("auto-appearance.conf");
            let Ok(text) = std::fs::read_to_string(&cfg_path) else {
                *last_v.borrow_mut() = None;
                return;
            };
            let cfg = mackalid::parse_auto_appearance(&text);
            if !cfg.enabled {
                *last_v.borrow_mut() = None;
                return;
            }
            let Ok(now) = glib::DateTime::now_local() else { return };
            let doy = now.day_of_year().max(1) as u32;
            let local_hour = now.hour() as f64 + (now.minute() as f64) / 60.0;
            let tz_hours = (now.utc_offset().as_seconds() as f64) / 3600.0;
            let want = mackalid::scheduled_variant(&cfg, doy, local_hour, tz_hours);
            let mut prev = last_v.borrow_mut();
            if *prev != Some(want) {
                *prev = Some(want);
                let target = match want {
                    mackalid::Variant::Light => "prefer-light",
                    mackalid::Variant::Dark => "prefer-dark",
                };
                if iface.string("color-scheme") != target {
                    let _ = iface.set_string("color-scheme", target);
                }
            }
        }
    };
    auto_check();
    glib::timeout_add_seconds_local(60, move || {
        auto_check();
        glib::ControlFlow::Continue
    });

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
