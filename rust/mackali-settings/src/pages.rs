//! The pages of macKali Settings. Each row is bound straight to the GSettings key it controls,
//! and maintenance actions invoke macKali's scripts asynchronously.

use adw::prelude::*;
use gtk::{gio, glib};

use crate::desktop;
use crate::ext::{self, BLUR_UUID, SHELL_UUID};

pub struct Page {
    pub title: &'static str,
    pub icon: &'static str,
    pub widget: adw::PreferencesPage,
}

pub fn all() -> Vec<Page> {
    let shell = ext::shell_settings();
    let mackali = ext::settings(SHELL_UUID, "org.gnome.shell.extensions.mackali-shell");
    vec![
        appearance(shell.as_ref()),
        menu_bar(shell.as_ref(), mackali.as_ref()),
        island(mackali.as_ref()),
        dock(shell.as_ref()),
        animations(shell.as_ref()),
        fonts_and_sounds(),
        keyboard(),
        login_screen(),
        general(),
    ]
}

// ---------------------------------------------------------------------------- row helpers

fn group(title: &str, description: Option<&str>) -> adw::PreferencesGroup {
    let g = adw::PreferencesGroup::builder().title(title).build();
    if let Some(d) = description {
        g.set_description(Some(d));
    }
    g
}

fn page(title: &'static str, icon: &'static str, groups: &[adw::PreferencesGroup]) -> Page {
    let widget = adw::PreferencesPage::builder().title(title).icon_name(icon).build();
    for g in groups {
        widget.add(g);
    }
    Page { title, icon, widget }
}

fn switch(settings: &gio::Settings, key: &str, title: &str, subtitle: &str) -> adw::SwitchRow {
    let row = adw::SwitchRow::builder().title(title).subtitle(subtitle).build();
    settings.bind(key, &row, "active").build();
    row
}

fn info_row(title: &str, subtitle: &str) -> adw::ActionRow {
    adw::ActionRow::builder().title(title).subtitle(subtitle).build()
}

fn show_message(anchor: &impl IsA<gtk::Widget>, heading: &str, body: &str) {
    let dialog = adw::AlertDialog::builder().heading(heading).body(body).build();
    dialog.add_response("ok", "OK");
    dialog.set_default_response(Some("ok"));
    dialog.set_close_response("ok");
    dialog.present(Some(anchor));
}

/// On/off row for a whole GNOME Shell extension.
fn extension_switch(shell: Option<&gio::Settings>, uuid: &str, title: &str, subtitle: &str) -> adw::SwitchRow {
    let row = adw::SwitchRow::builder().title(title).subtitle(subtitle).build();
    let Some(shell) = shell.filter(|_| ext::installed(uuid)) else {
        row.set_sensitive(false);
        row.set_subtitle("Not installed. Run the macKali installer to add it.");
        return row;
    };
    row.set_active(ext::is_enabled(shell, uuid));
    {
        let row = row.clone();
        let uuid = uuid.to_string();
        shell.connect_changed(Some("enabled-extensions"), move |s, _| {
            let on = ext::is_enabled(s, &uuid);
            if row.is_active() != on {
                row.set_active(on);
            }
        });
    }
    let shell = shell.clone();
    let uuid = uuid.to_string();
    row.connect_active_notify(move |row| ext::set_enabled(&shell, &uuid, row.is_active()));
    row
}

/// Row with a button that opens an extension's own preferences.
fn prefs_row(uuid: &'static str, title: &str, subtitle: &str) -> adw::ActionRow {
    let row = adw::ActionRow::builder().title(title).subtitle(subtitle).build();
    let button = gtk::Button::builder()
        .icon_name("go-next-symbolic")
        .valign(gtk::Align::Center)
        .css_classes(["flat"])
        .tooltip_text("Open preferences")
        .build();
    button.connect_clicked(move |_| ext::open_prefs(uuid));
    row.add_suffix(&button);
    row.set_activatable_widget(Some(&button));
    row.set_sensitive(ext::installed(uuid));
    row
}

// ---------------------------------------------------------------------------- Appearance

const LIQUID: &str = "pipeline_liquid_glass";
const PLAIN: &str = "pipeline_default";
const GLASS_PARTS: [&str; 4] = ["panel", "overview", "appfolder", "popup"];

fn appearance(shell: Option<&gio::Settings>) -> Page {
    let look = group("Appearance", Some("Themes, icons and wallpaper follow light or dark automatically."));

    let iface = ext::system_settings("org.gnome.desktop.interface");
    if let Some(ref iface) = iface {
        let style = adw::ComboRow::builder()
            .title("Style")
            .model(&gtk::StringList::new(&["Light", "Dark"]))
            .build();
        let sync = {
            let style = style.clone();
            move |s: &gio::Settings| {
                let dark = s.string("color-scheme") == "prefer-dark";
                let want = u32::from(dark);
                if style.selected() != want {
                    style.set_selected(want);
                }
            }
        };
        sync(iface);
        iface.connect_changed(Some("color-scheme"), move |s, _| sync(s));
        {
            let iface = iface.clone();
            style.connect_selected_notify(move |row| {
                let scheme = if row.selected() == 1 { "prefer-dark" } else { "prefer-light" };
                if iface.string("color-scheme") != scheme {
                    let _ = iface.set_string("color-scheme", scheme);
                }
            });
        }
        look.add(&style);

        // Theme family switcher (MacTahoe / WhiteSur) when installed
        let families = desktop::installed_theme_families();
        if !families.is_empty() {
            let labels: Vec<&str> = families.iter().map(|f| f.label()).collect();
            let theme_row = adw::ComboRow::builder()
                .title("Theme family")
                .subtitle("GTK and GNOME Shell theme paired with light and dark mode")
                .model(&gtk::StringList::new(&labels))
                .build();
            if let Some(cur) = desktop::detect_theme_family(&iface.string("gtk-theme")) {
                if let Some(idx) = families.iter().position(|f| *f == cur) {
                    theme_row.set_selected(idx as u32);
                }
            }
            let iface = iface.clone();
            theme_row.connect_selected_notify(move |row| {
                if let Some(&fam) = families.get(row.selected() as usize) {
                    desktop::apply_theme_family(&iface, fam);
                }
            });
            look.add(&theme_row);
        }

        // One-click GTK4 / libadwaita CSS toggle (safety escape hatch after GNOME updates)
        let libadw = adw::SwitchRow::builder()
            .title("GTK4 / libadwaita theming")
            .subtitle("Apply MacTahoe styling to modern GTK4 apps (reopen apps to see changes)")
            .build();
        if desktop::libadwaita_assets_installed() {
            libadw.set_active(desktop::gtk4_libadwaita_is_enabled());
            let iface = iface.clone();
            libadw.connect_active_notify(move |row| {
                let dark = iface.string("color-scheme") == "prefer-dark";
                desktop::set_gtk4_libadwaita_enabled(row.is_active(), dark);
            });
        } else {
            libadw.set_sensitive(false);
            libadw.set_subtitle("MacTahoe libadwaita files are not installed.");
        }
        look.add(&libadw);
    }

    let glass = adw::SwitchRow::builder()
        .title("Liquid Glass")
        .subtitle("Refractive glass for the menu bar, overview and menus (uses more GPU)")
        .build();
    let parts: Vec<gio::Settings> = GLASS_PARTS
        .iter()
        .filter_map(|p| ext::settings(BLUR_UUID, &format!("org.gnome.shell.extensions.blur-my-shell.{p}")))
        .collect();
    if parts.len() == GLASS_PARTS.len() {
        glass.set_active(parts[0].string("pipeline") == LIQUID);
        {
            let glass = glass.clone();
            parts[0].connect_changed(Some("pipeline"), move |s, _| {
                let on = s.string("pipeline") == LIQUID;
                if glass.is_active() != on {
                    glass.set_active(on);
                }
            });
        }
        glass.connect_active_notify(move |row| {
            let value = if row.is_active() { LIQUID } else { PLAIN };
            for s in &parts {
                if s.string("pipeline") != value {
                    let _ = s.set_string("pipeline", value);
                }
            }
        });
    } else {
        glass.set_sensitive(false);
        glass.set_subtitle("Needs Blur My Shell, which the macKali installer adds.");
    }
    look.add(&glass);

    if let Some(background) = ext::system_settings("org.gnome.desktop.background") {
        let pairs = desktop::wallpaper_pairs();
        if !pairs.is_empty() {
            let names: Vec<&str> = pairs.iter().map(|p| p.name).collect();
            let wallpaper = adw::ComboRow::builder()
                .title("Wallpaper")
                .subtitle("Each wallpaper has a day and a night picture")
                .model(&gtk::StringList::new(&names))
                .build();
            let current = background.string("picture-uri");
            if let Some(i) = pairs.iter().position(|p| p.light == current.as_str()) {
                wallpaper.set_selected(i as u32);
            }
            wallpaper.connect_selected_notify(move |row| {
                if let Some(pair) = pairs.get(row.selected() as usize) {
                    desktop::set_wallpaper(&background, pair);
                }
            });
            look.add(&wallpaper);
        }
    }

    let windows = group("Windows", None);
    if let Some(wm) = ext::system_settings("org.gnome.desktop.wm.preferences") {
        let side = adw::ComboRow::builder()
            .title("Window buttons")
            .subtitle("Close, minimise and maximise: top left like macOS, or top right")
            .model(&gtk::StringList::new(&["Left", "Right"]))
            .build();
        let sync = {
            let side = side.clone();
            move |s: &gio::Settings| {
                let want = u32::from(!desktop::buttons_on_left(&s.string("button-layout")));
                if side.selected() != want {
                    side.set_selected(want);
                }
            }
        };
        sync(&wm);
        wm.connect_changed(Some("button-layout"), move |s, _| sync(s));
        side.connect_selected_notify(move |row| desktop::set_buttons_side(&wm, row.selected() == 0));
        windows.add(&side);
    }
    windows.add(&extension_switch(shell, "rounded-window-corners@fxgn", "Rounded corners", "macOS-style rounded corners on every window"));
    windows.add(&extension_switch(shell, BLUR_UUID, "Blur", "Frosted menu bar, overview and dock"));
    windows.add(&see_through_row());

    page("Appearance", "preferences-desktop-appearance-symbolic", &[look, windows])
}

/// App windows slightly see-through with blur behind (Blur My Shell's application blur, all apps).
fn see_through_row() -> adw::SwitchRow {
    let row = adw::SwitchRow::builder()
        .title("See-through windows")
        .subtitle("App windows let the wallpaper show through, blurred")
        .build();
    let Some(apps) = ext::settings(BLUR_UUID, "org.gnome.shell.extensions.blur-my-shell.applications") else {
        row.set_sensitive(false);
        row.set_subtitle("Needs Blur My Shell, which the macKali installer adds.");
        return row;
    };
    let on = |s: &gio::Settings| s.boolean("blur") && s.boolean("enable-all");
    row.set_active(on(&apps));
    for key in ["blur", "enable-all"] {
        let row = row.clone();
        apps.connect_changed(Some(key), move |s, _| {
            let now = on(s);
            if row.is_active() != now {
                row.set_active(now);
            }
        });
    }
    row.connect_active_notify(move |row| {
        let want = row.is_active();
        if on(&apps) != want {
            let _ = apps.set_boolean("enable-all", want);
            let _ = apps.set_boolean("blur", want);
        }
    });
    row
}

// ---------------------------------------------------------------------------- Menu bar

fn menu_bar(shell: Option<&gio::Settings>, mackali: Option<&gio::Settings>) -> Page {
    let bar = group("Menu Bar", Some("The logo menu and the name of the app you are using, at the top left."));
    match mackali {
        Some(s) => {
            bar.add(&switch(s, "show-logo-menu", "Logo menu", "About, System Settings, Force Quit, Sleep, Restart, Shut Down"));
            bar.add(&switch(s, "show-app-menu", "App name", "Bold name of the focused app, with New Window, Hide and Quit"));
            bar.add(&switch(s, "hide-activities", "Hide Activities", "Remove GNOME's Activities button"));
            bar.add(&switch(s, "menu-bar-autohide", "Automatically hide and show the menu bar", "It slides away; touch the top of the screen to bring it back"));
            bar.add(&switch(s, "cc-icon-last", "Control Center icon after the clock", "Off: just left of the clock, as on macOS"));
            let name = adw::EntryRow::builder().title("Name shown on the desktop").build();
            s.bind("desktop-app-name", &name, "text").build();
            bar.add(&name);
        }
        None => bar.add(&info_row("macKali Shell is not installed", "Run the macKali installer to add the menu bar.")),
    }

    let cc = group("Control Center", None);
    cc.add(&extension_switch(shell, "macos-control-center@keyunge.dev", "Control Center", "macOS Control Center, clock and notification banners"));
    cc.add(&prefs_row("macos-control-center@keyunge.dev", "Control Center settings", "Modules, clock format, banners"));

    page("Menu Bar", "view-app-grid-symbolic", &[bar, cc])
}

// ---------------------------------------------------------------------------- Dynamic Island

fn island(mackali: Option<&gio::Settings>) -> Page {
    let Some(s) = mackali else {
        let g = group("Dynamic Island", None);
        g.add(&info_row("macKali Shell is not installed", "Run the macKali installer to add the Dynamic Island."));
        return page("Dynamic Island", "media-record-symbolic", &[g]);
    };

    let main = group("Dynamic Island", Some("A black pill in the middle of the menu bar that grows to show what is happening. Click it for more; move away to close."));
    main.add(&switch(s, "island-enabled", "Dynamic Island", "Show the island in the menu bar"));
    main.add(&switch(s, "island-idle-pill", "Show when idle", "Keep the small pill visible when nothing is happening"));

    let shows = group("Shows", None);
    let rows = [
        ("island-recording", "Screen recording", "Red dot and timer, with a stop button"),
        ("island-vpn", "VPN and tunnels", "Tunnel name and IP when a VPN, WireGuard or tun0 connects"),
        ("island-media", "Now playing", "Artwork and controls for music and videos"),
        ("island-osd", "Volume and brightness", "Instead of GNOME's on-screen popup"),
        ("island-timer", "Timer", "Countdown started from the island"),
        ("island-battery", "Battery", "Charging, unplugged and low battery"),
        ("island-notifications", "Notifications", "Short preview (Control Center already shows banners)"),
        ("island-calendar", "Calendar", "Today's events, and a heads-up 10 minutes before one starts"),
        ("island-focus", "Focus", "Do Not Disturb switch, and a moon when it turns on or off"),
        ("island-listeners", "Listener connections", "When a netcat, socat, pwncat or Metasploit listener gets a connection"),
        ("island-downloads", "Downloads", "Firefox and Chrome downloads in progress, and when they finish"),
        ("island-screenshots", "Screenshots", "A thumbnail when a screenshot is saved, with Open"),
        ("island-keyboard", "Caps Lock and keyboard layout", "A short flash when they change"),
        ("island-devices", "Headphones and devices", "When headphones, speakers, mice or keyboards connect, with their battery"),
    ];
    for (key, title, subtitle) in rows {
        let row = switch(s, key, title, subtitle);
        s.bind("island-enabled", &row, "sensitive").get_only().build();
        shows.add(&row);
    }

    let tabs = group("Tabs & Clipboard", Some("Click the island to open tabs. Clipboard moves to the menu bar automatically if the island is off."));
    let sys_row = switch(s, "island-system", "System", "CPU, memory, GPU, disk, network and the busiest apps (measured only while open)");
    s.bind("island-enabled", &sys_row, "sensitive").get_only().build();
    tabs.add(&sys_row);

    // Clipboard remains available even when the Dynamic Island itself is turned off
    let clip_row = switch(
        s,
        "island-clipboard",
        "Clipboard history",
        "In memory only, cleared on lock (Super+Shift+V). Shows in the menu bar when the island is off",
    );
    tabs.add(&clip_row);

    let size = adw::SpinRow::with_range(5.0, 50.0, 1.0);
    size.set_title("Clipboard history size");
    size.set_subtitle("How many copies to keep");
    s.bind("island-clipboard-size", &size, "value").build();
    s.bind("island-clipboard", &size, "sensitive").get_only().build();
    tabs.add(&size);

    let files_row = switch(s, "island-files", "Files", "Recent files and the newest downloads");
    s.bind("island-enabled", &files_row, "sensitive").get_only().build();
    tabs.add(&files_row);

    page("Dynamic Island", "media-record-symbolic", &[main, shows, tabs])
}

// ---------------------------------------------------------------------------- Dock

fn dock(shell: Option<&gio::Settings>) -> Page {
    const GLIDEDOCK: &str = "glidedock@bquangthien25.github.io";
    let g = group("Dock", Some("GlideDock, with your own settings kept."));
    g.add(&extension_switch(shell, GLIDEDOCK, "Dock", "Magnifying dock at the bottom of the screen"));
    g.add(&prefs_row(GLIDEDOCK, "Dock settings", "Size, magnification, position, behaviour"));
    page("Dock", "user-desktop-symbolic", &[g])
}

// ---------------------------------------------------------------------------- Animations

fn animations(shell: Option<&gio::Settings>) -> Page {
    let g = group("Window Animations", Some("Changes apply right away."));
    g.add(&extension_switch(shell, "compiz-alike-magic-lamp-effect@hermes83.github.com", "Magic lamp", "Windows minimise into the dock like the genie effect"));
    g.add(&extension_switch(shell, "compiz-windows-effect@hermes83.github.com", "Wobbly windows", "Windows wobble while you move them"));
    g.add(&extension_switch(shell, "desktop-cube@schneegans.github.com", "Desktop cube", "Switch workspaces on a 3D cube"));
    page("Animations", "applications-graphics-symbolic", &[g])
}

// ---------------------------------------------------------------------------- Fonts & Sounds

fn fonts_and_sounds() -> Page {
    let fonts = group("Fonts", Some("Switch between Apple SF Pro / SF Mono and open fallback fonts."));
    if let Some(iface) = ext::system_settings("org.gnome.desktop.interface") {
        let wm = ext::system_settings("org.gnome.desktop.wm.preferences");
        let has_sf = desktop::font_installed("SF Pro Text");
        let preset = adw::ComboRow::builder()
            .title("Font set")
            .subtitle(if has_sf {
                "SF Pro Text / SF Mono installed locally"
            } else {
                "SF Pro not found locally; run apple-assets-provider.sh --install to add it"
            })
            .model(&gtk::StringList::new(&[
                if has_sf { "Apple SF Pro & SF Mono" } else { "Apple SF Pro (not installed)" },
                "Open fallback (Inter / Cantarell)",
            ]))
            .build();
        let current_font = iface.string("font-name");
        preset.set_selected(u32::from(!current_font.starts_with("SF Pro")));
        {
            let iface = iface.clone();
            let wm = wm.clone();
            preset.connect_selected_notify(move |row| {
                let want_apple = row.selected() == 0;
                if want_apple && !has_sf {
                    row.set_selected(1);
                    return;
                }
                desktop::apply_font_preset(&iface, wm.as_ref(), want_apple);
            });
        }
        fonts.add(&preset);

        let iface_info = info_row("Interface font", &iface.string("font-name"));
        {
            let row = iface_info.clone();
            iface.connect_changed(Some("font-name"), move |s, _| row.set_subtitle(&s.string("font-name")));
        }
        fonts.add(&iface_info);

        let mono_info = info_row("Monospace font", &iface.string("monospace-font-name"));
        {
            let row = mono_info.clone();
            iface.connect_changed(Some("monospace-font-name"), move |s, _| {
                row.set_subtitle(&s.string("monospace-font-name"));
            });
        }
        fonts.add(&mono_info);
    }

    let sounds = group("Sounds", Some("System alert and interface feedback sounds."));
    if let Some(snd) = ext::system_settings("org.gnome.desktop.sound") {
        sounds.add(&switch(&snd, "event-sounds", "Event sounds", "Play alert, screenshot, volume and device sounds"));
        sounds.add(&switch(&snd, "input-feedback-sounds", "Input feedback sounds", "Play subtle clicks on UI actions"));

        let current = snd.string("theme-name");
        let themes = desktop::available_sound_themes(&current);
        if !themes.is_empty() {
            let refs: Vec<&str> = themes.iter().map(String::as_str).collect();
            let row = adw::ComboRow::builder()
                .title("Sound theme")
                .subtitle("macOS (if imported), macKali (bundled open sounds), or freedesktop")
                .model(&gtk::StringList::new(&refs))
                .build();
            if let Some(idx) = themes.iter().position(|t| t == current.as_str()) {
                row.set_selected(idx as u32);
            }
            let snd_clone = snd.clone();
            let themes_clone = themes.clone();
            row.connect_selected_notify(move |r| {
                if let Some(name) = themes_clone.get(r.selected() as usize) {
                    if snd_clone.string("theme-name") != name.as_str() {
                        let _ = snd_clone.set_string("theme-name", name);
                    }
                }
            });
            sounds.add(&row);
        }
    } else {
        sounds.add(&info_row("Sound settings unavailable", "Schema org.gnome.desktop.sound was not found."));
    }

    page("Fonts & Sounds", "preferences-desktop-font-symbolic", &[fonts, sounds])
}

// ---------------------------------------------------------------------------- Keyboard (⌘ shortcuts)

fn keyboard() -> Page {
    let g = group(
        "macOS ⌘ Shortcuts (Opt-in)",
        Some("Use Super as Cmd (⌘C, ⌘V, ⌘W, ⌘T, ⌘Q, ⌘Tab, ⌘Space for Spotlight) via keyd. Tapping Super still opens Overview, and physical Ctrl+C stays intact for Kali terminals."),
    );

    let has_keyd = desktop::keyd_installed();
    let active = has_keyd && desktop::cmd_shortcuts_installed();
    let script = desktop::find_script("scripts/providers/cmd-shortcuts-provider.sh");
    let has_pkexec = glib::find_program_in_path("pkexec").is_some();

    let toggle = adw::SwitchRow::builder()
        .title("Super as ⌘ (Cmd)")
        .subtitle(if !has_keyd {
            "Needs keyd first: sudo apt install -y keyd"
        } else if !has_pkexec {
            "Use terminal: ./scripts/providers/cmd-shortcuts-provider.sh --install / --revert"
        } else if active {
            "Active via /etc/keyd/mackali-cmd.conf. Turn off to restore stock Kali shortcuts."
        } else {
            "Off (standard Kali shortcuts). Turn on to enable; asks for your password once."
        })
        .active(active)
        .build();
    toggle.set_sensitive(has_keyd && has_pkexec && script.is_some());

    if let Some(script_path) = script {
        let busy = std::rc::Rc::new(std::cell::Cell::new(false));
        toggle.connect_active_notify(move |row| {
            if busy.get() {
                return;
            }
            let want_on = row.is_active();
            if want_on == desktop::cmd_shortcuts_installed() {
                return;
            }
            busy.set(true);
            row.set_sensitive(false);
            let row_c = row.clone();
            let busy_c = busy.clone();
            let flag = if want_on { "--install" } else { "--revert" };
            desktop::run_script_async(
                script_path.clone(),
                vec![flag.to_string()],
                vec![("MACKALI_SUDO".to_string(), "pkexec".to_string())],
                move |res| {
                    let now_on = desktop::cmd_shortcuts_installed();
                    row_c.set_active(now_on);
                    row_c.set_subtitle(if now_on {
                        "Active via /etc/keyd/mackali-cmd.conf. Turn off to restore stock Kali shortcuts."
                    } else {
                        "Off (standard Kali shortcuts). Turn on to enable; asks for your password once."
                    });
                    row_c.set_sensitive(true);
                    busy_c.set(false);
                    show_message(
                        &row_c,
                        if res.success {
                            if now_on { "⌘ Shortcuts Enabled" } else { "⌘ Shortcuts Disabled" }
                        } else {
                            "⌘ Shortcuts Change Failed"
                        },
                        &res.text,
                    );
                },
            );
        });
    }
    g.add(&toggle);

    page("Keyboard", "input-keyboard-symbolic", &[g])
}

// ---------------------------------------------------------------------------- Login Screen (GDM)

fn login_screen() -> Page {
    let g = group(
        "Login Screen (GDM)",
        Some("Optional MacTahoe login screen with the macKali night wallpaper. Built as your user, then copied with one administrator prompt; fully reversible."),
    );

    let present = desktop::gdm_present();
    let installed = present && desktop::gdm_theme_installed();
    let has_shell_theme = desktop::mactahoe_shell_installed();
    let script = desktop::find_script("scripts/providers/gdm-provider.sh");
    let has_pkexec = glib::find_program_in_path("pkexec").is_some();

    let subtitle_for = |on: bool| -> &'static str {
        if !present {
            "GDM is not installed on this system"
        } else if !has_pkexec {
            "Use terminal: ./scripts/providers/gdm-provider.sh --install / --revert"
        } else if on {
            "Active (MacTahoe theme with macKali night wallpaper). Turn off to restore the stock login screen."
        } else if !has_shell_theme {
            "Install the MacTahoe shell theme first"
        } else {
            "Off (using stock Kali/GNOME login screen). Turn on to install; asks for your password once."
        }
    };

    let toggle = adw::SwitchRow::builder()
        .title("macKali Login Screen")
        .subtitle(subtitle_for(installed))
        .active(installed)
        .build();
    toggle.set_sensitive(present && has_pkexec && script.is_some() && (installed || has_shell_theme));

    if let Some(script_path) = script {
        let busy = std::rc::Rc::new(std::cell::Cell::new(false));
        toggle.connect_active_notify(move |row| {
            if busy.get() {
                return;
            }
            let want_on = row.is_active();
            let current = desktop::gdm_theme_installed();
            if want_on == current {
                return;
            }
            busy.set(true);
            row.set_sensitive(false);
            let row_c = row.clone();
            let busy_c = busy.clone();
            let flag = if want_on { "--install" } else { "--revert" };
            desktop::run_script_async(
                script_path.clone(),
                vec![flag.to_string()],
                vec![("MACKALI_SUDO".to_string(), "pkexec".to_string())],
                move |res| {
                    let now_on = desktop::gdm_theme_installed();
                    row_c.set_active(now_on);
                    row_c.set_subtitle(if now_on {
                        "Active (MacTahoe theme with macKali night wallpaper). Turn off to restore the stock login screen."
                    } else {
                        "Off (using stock Kali/GNOME login screen). Turn on to install; asks for your password once."
                    });
                    row_c.set_sensitive(true);
                    busy_c.set(false);
                    if !res.success {
                        show_message(
                            &row_c,
                            if want_on { "Login Screen Not Installed" } else { "Restore Failed" },
                            &res.text,
                        );
                    } else {
                        show_message(
                            &row_c,
                            if now_on { "macKali Login Screen Enabled" } else { "Stock Login Screen Restored" },
                            &res.text,
                        );
                    }
                },
            );
        });
    }
    g.add(&toggle);

    page("Login Screen", "system-lock-screen-symbolic", &[g])
}

// ---------------------------------------------------------------------------- General & About

fn general() -> Page {
    let status_group = group("macKali", None);
    status_group.add(&info_row("Version", env!("CARGO_PKG_VERSION")));
    let mackalid = if glib_home_bin("mackalid").is_file() {
        "Installed: themes follow light and dark"
    } else {
        "Not installed"
    };
    status_group.add(&info_row("Light/dark helper", mackalid));
    let quick_look = if glib::find_program_in_path("sushi").is_some() {
        "Ready: select a file in Files and press Space"
    } else {
        "Needs GNOME Sushi: sudo apt install gnome-sushi"
    };
    status_group.add(&info_row("Quick Look", quick_look));

    let credits = adw::ActionRow::builder().title("About macKali").activatable(true).build();
    credits.add_suffix(&gtk::Image::from_icon_name("go-next-symbolic"));
    credits.connect_activated(|row| {
        let dialog = adw::AboutDialog::builder()
            .application_name("macKali")
            .application_icon("mackali-logo-symbolic")
            .version(env!("CARGO_PKG_VERSION"))
            .comments("macOS look and feel for Kali Linux GNOME")
            .website("https://github.com/realmadede/macKali")
            .issue_url("https://github.com/realmadede/macKali/issues")
            .license_type(gtk::License::Gpl30)
            .build();
        dialog.present(Some(row));
    });
    status_group.add(&credits);

    let maint = group(
        "Backup, Updates & Removal",
        Some("Manage desktop snapshots, check for new macKali releases, or uninstall safely."),
    );

    // Check for updates
    let update_row = adw::ActionRow::builder()
        .title("Check for updates")
        .subtitle("Queries GitHub Releases for a newer macKali version")
        .build();
    let update_btn = gtk::Button::builder().label("Check").valign(gtk::Align::Center).build();
    if let Some(script) = desktop::find_script("install.sh") {
        update_btn.connect_clicked(move |btn| {
            btn.set_sensitive(false);
            let btn = btn.clone();
            desktop::run_script_async(script.clone(), vec!["--check-update".to_string()], vec![], move |res| {
                btn.set_sensitive(true);
                show_message(&btn, "Update Check", &res.text);
            });
        });
    } else {
        update_btn.set_sensitive(false);
        update_row.set_subtitle("macKali directory not recorded; run the installer once to link it");
    }
    update_row.add_suffix(&update_btn);
    maint.add(&update_row);

    // One-click self-update
    let self_upd_row = adw::ActionRow::builder()
        .title("Update macKali")
        .subtitle("Downloads the latest verified release (or pulls main) and applies it")
        .build();
    let self_upd_btn = gtk::Button::builder()
        .label("Update")
        .valign(gtk::Align::Center)
        .css_classes(["suggested-action"])
        .build();
    if let Some(script) = desktop::find_script("scripts/update.sh") {
        self_upd_btn.connect_clicked(move |btn| {
            btn.set_sensitive(false);
            let btn = btn.clone();
            desktop::run_script_async(script.clone(), vec!["--yes".to_string()], vec![], move |res| {
                btn.set_sensitive(true);
                show_message(
                    &btn,
                    if res.success { "Update Complete" } else { "Update Failed" },
                    &res.text,
                );
            });
        });
    } else {
        self_upd_btn.set_sensitive(false);
    }
    self_upd_row.add_suffix(&self_upd_btn);
    maint.add(&self_upd_row);

    // Backup now
    let backup_row = adw::ActionRow::builder()
        .title("Backup desktop settings")
        .subtitle("Save a timestamped snapshot in ~/.config/macKali/backups/")
        .build();
    let backup_btn = gtk::Button::builder().label("Backup Now").valign(gtk::Align::Center).build();
    if let Some(script) = desktop::find_script("scripts/backup.sh") {
        backup_btn.connect_clicked(move |btn| {
            btn.set_sensitive(false);
            let btn = btn.clone();
            desktop::run_script_async(script.clone(), vec![], vec![], move |res| {
                btn.set_sensitive(true);
                show_message(
                    &btn,
                    if res.success { "Backup Created" } else { "Backup Failed" },
                    &res.text,
                );
            });
        });
    } else {
        backup_btn.set_sensitive(false);
    }
    backup_row.add_suffix(&backup_btn);
    maint.add(&backup_row);

    // Restore latest backup
    let restore_row = adw::ActionRow::builder()
        .title("Restore latest backup")
        .subtitle("Revert GNOME settings to the most recent snapshot")
        .build();
    let restore_btn = gtk::Button::builder().label("Restore").valign(gtk::Align::Center).build();
    if let Some(script) = desktop::find_script("scripts/restore.sh") {
        restore_btn.connect_clicked(move |btn| {
            let dialog = adw::AlertDialog::builder()
                .heading("Restore Latest Backup?")
                .body("This overwrites your current GNOME desktop settings with the most recent macKali backup snapshot.")
                .build();
            dialog.add_response("cancel", "Cancel");
            dialog.add_response("restore", "Restore");
            dialog.set_response_appearance("restore", adw::ResponseAppearance::Suggested);
            dialog.set_default_response(Some("cancel"));
            dialog.set_close_response("cancel");
            let btn_c = btn.clone();
            let script = script.clone();
            dialog.connect_response(None, move |_, resp| {
                if resp == "restore" {
                    btn_c.set_sensitive(false);
                    let btn_d = btn_c.clone();
                    desktop::run_script_async(script.clone(), vec![], vec![], move |res| {
                        btn_d.set_sensitive(true);
                        show_message(
                            &btn_d,
                            if res.success { "Backup Restored" } else { "Restore Failed" },
                            &res.text,
                        );
                    });
                }
            });
            dialog.present(Some(btn));
        });
    } else {
        restore_btn.set_sensitive(false);
    }
    restore_row.add_suffix(&restore_btn);
    maint.add(&restore_row);

    // Uninstall macKali
    let uninstall_row = adw::ActionRow::builder()
        .title("Uninstall macKali")
        .subtitle("Scoped removal of macKali themes, extensions and settings (keeps unrelated user files)")
        .build();
    let uninstall_btn = gtk::Button::builder()
        .label("Uninstall")
        .valign(gtk::Align::Center)
        .css_classes(["destructive-action"])
        .build();
    if let Some(script) = desktop::find_script("scripts/uninstall.sh") {
        uninstall_btn.connect_clicked(move |btn| {
            let dialog = adw::AlertDialog::builder()
                .heading("Uninstall macKali?")
                .body("macKali themes, extensions, Dynamic Island and mackalid will be removed, and Kali's original desktop settings will be restored. Your personal files and security tools are never touched.")
                .build();
            dialog.add_response("cancel", "Cancel");
            dialog.add_response("uninstall", "Uninstall macKali");
            dialog.set_response_appearance("uninstall", adw::ResponseAppearance::Destructive);
            dialog.set_default_response(Some("cancel"));
            dialog.set_close_response("cancel");
            let btn_c = btn.clone();
            let script = script.clone();
            dialog.connect_response(None, move |_, resp| {
                if resp == "uninstall" {
                    btn_c.set_sensitive(false);
                    let btn_d = btn_c.clone();
                    desktop::run_script_async(
                        script.clone(),
                        vec!["--yes".to_string()],
                        vec![("MACKALI_SUDO".to_string(), "pkexec".to_string())],
                        move |res| {
                            btn_d.set_sensitive(true);
                            show_message(
                                &btn_d,
                                if res.success { "macKali Uninstalled" } else { "Uninstall Finished with Warnings" },
                                &res.text,
                            );
                        },
                    );
                }
            });
            dialog.present(Some(btn));
        });
    } else {
        uninstall_btn.set_sensitive(false);
    }
    uninstall_row.add_suffix(&uninstall_btn);
    maint.add(&uninstall_row);

    page("General", "emblem-system-symbolic", &[status_group, maint])
}

fn glib_home_bin(name: &str) -> std::path::PathBuf {
    glib::home_dir().join(".local/bin").join(name)
}
