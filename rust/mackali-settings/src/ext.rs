//! GNOME Shell extension helpers: find an extension, open its own settings schema, turn it on/off.

use std::path::PathBuf;

use gtk::gio;
use gtk::glib;
use gtk::prelude::*;

pub const SHELL_UUID: &str = "mackali-shell@realmadede.github.io";
pub const BLUR_UUID: &str = "blur-my-shell@aunetx";

fn extension_dirs(uuid: &str) -> Vec<PathBuf> {
    let mut dirs = vec![glib::user_data_dir().join("gnome-shell/extensions").join(uuid)];
    for data in glib::system_data_dirs() {
        dirs.push(data.join("gnome-shell/extensions").join(uuid));
    }
    dirs
}

pub fn installed(uuid: &str) -> bool {
    extension_dirs(uuid).iter().any(|d| d.join("metadata.json").is_file())
}

/// Settings for a schema shipped inside an extension (falls back to system-wide schemas).
pub fn settings(uuid: &str, schema_id: &str) -> Option<gio::Settings> {
    let default = gio::SettingsSchemaSource::default();
    for dir in extension_dirs(uuid) {
        let schemas = dir.join("schemas");
        if !schemas.join("gschemas.compiled").is_file() {
            if schemas.is_dir() {
                if let Some(compiler) = glib::find_program_in_path("glib-compile-schemas") {
                    let _ = std::process::Command::new(compiler).arg(&schemas).status();
                }
            }
            if !schemas.join("gschemas.compiled").is_file() {
                continue;
            }
        }
        if let Ok(source) = gio::SettingsSchemaSource::from_directory(&schemas, default.as_ref(), false) {
            if let Some(schema) = source.lookup(schema_id, false) {
                return Some(gio::Settings::new_full(&schema, None::<&gio::SettingsBackend>, None));
            }
        }
    }
    system_settings(schema_id)
}

/// Settings for a system-wide schema, or None when it is not installed.
pub fn system_settings(schema_id: &str) -> Option<gio::Settings> {
    let schema = gio::SettingsSchemaSource::default()?.lookup(schema_id, true)?;
    Some(gio::Settings::new_full(&schema, None::<&gio::SettingsBackend>, None))
}

pub fn shell_settings() -> Option<gio::Settings> {
    system_settings("org.gnome.shell")
}

pub fn is_enabled(shell: &gio::Settings, uuid: &str) -> bool {
    shell.strv("enabled-extensions").iter().any(|u| u.as_str() == uuid)
}

/// Turn an extension on or off the same way GNOME's Extensions app does.
pub fn set_enabled(shell: &gio::Settings, uuid: &str, on: bool) {
    let list = |key: &str| -> Vec<String> { shell.strv(key).iter().map(|s| s.to_string()).collect() };
    let mut enabled = list("enabled-extensions");
    let mut disabled = list("disabled-extensions");
    let before = (enabled.clone(), disabled.clone());
    if on {
        if !enabled.iter().any(|u| u == uuid) {
            enabled.push(uuid.to_string());
        }
        disabled.retain(|u| u != uuid);
    } else {
        enabled.retain(|u| u != uuid);
        if !disabled.iter().any(|u| u == uuid) {
            disabled.push(uuid.to_string());
        }
    }
    if (enabled.clone(), disabled.clone()) == before {
        return;
    }
    let _ = shell.set_strv("enabled-extensions", as_refs(&enabled).as_slice());
    let _ = shell.set_strv("disabled-extensions", as_refs(&disabled).as_slice());
}

fn as_refs(v: &[String]) -> Vec<&str> {
    v.iter().map(String::as_str).collect()
}

/// Open an extension's own preferences window.
pub fn open_prefs(uuid: &str) {
    let args = [std::ffi::OsStr::new("gnome-extensions"), "prefs".as_ref(), uuid.as_ref()];
    if let Err(e) = gio::Subprocess::newv(&args, gio::SubprocessFlags::NONE) {
        eprintln!("mackali-settings: cannot open preferences for {uuid}: {e}");
    }
}
