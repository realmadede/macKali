//! The pages of macKali Settings. Each row is bound straight to the GSettings key it controls.

use adw::prelude::*;
use gtk::gio;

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
        about(),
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

    if let Some(iface) = ext::system_settings("org.gnome.desktop.interface") {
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
        sync(&iface);
        iface.connect_changed(Some("color-scheme"), move |s, _| sync(s));
        style.connect_selected_notify(move |row| {
            let scheme = if row.selected() == 1 { "prefer-dark" } else { "prefer-light" };
            if iface.string("color-scheme") != scheme {
                let _ = iface.set_string("color-scheme", scheme);
            }
        });
        look.add(&style);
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

    let main = group("Dynamic Island", Some("A black pill in the middle of the menu bar that grows to show what is going on. Click it for more."));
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
        // Greyed out while the island itself is off
        s.bind("island-enabled", &row, "sensitive").get_only().build();
        shows.add(&row);
    }

    let tabs = group("Tabs", Some("Click the island to open them."));
    let tab_rows = [
        ("island-system", "System", "CPU, memory, GPU, disk, network and the busiest apps (measured only while open)"),
        ("island-clipboard", "Clipboard", "Your last copies, in memory only; cleared when the screen locks. Super+Shift+V"),
        ("island-files", "Files", "Recent files and the newest downloads"),
    ];
    for (key, title, subtitle) in tab_rows {
        let row = switch(s, key, title, subtitle);
        s.bind("island-enabled", &row, "sensitive").get_only().build();
        tabs.add(&row);
    }
    let size = adw::SpinRow::with_range(5.0, 50.0, 1.0);
    size.set_title("Clipboard history size");
    size.set_subtitle("How many copies to keep");
    s.bind("island-clipboard-size", &size, "value").build();
    s.bind("island-clipboard", &size, "sensitive").get_only().build();
    tabs.add(&size);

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

// ---------------------------------------------------------------------------- About

fn about() -> Page {
    let g = group("macKali", None);
    g.add(&info_row("Version", env!("CARGO_PKG_VERSION")));
    let mackalid = if glib_home_bin("mackalid").is_file() { "Installed: themes follow light and dark" } else { "Not installed" };
    g.add(&info_row("Light/dark helper", mackalid));
    let quick_look = if gtk::glib::find_program_in_path("sushi").is_some() {
        "Ready: select a file in Files and press Space"
    } else {
        "Needs GNOME Sushi: sudo apt install gnome-sushi"
    };
    g.add(&info_row("Quick Look", quick_look));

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
    g.add(&credits);

    page("About", "help-about-symbolic", &[g])
}

fn glib_home_bin(name: &str) -> std::path::PathBuf {
    gtk::glib::home_dir().join(".local/bin").join(name)
}
