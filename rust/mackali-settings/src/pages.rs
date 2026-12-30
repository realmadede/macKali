//! The pages of macKali Settings. Each row is bound straight to the GSettings key it controls,
//! and maintenance actions invoke macKali's scripts asynchronously.

use adw::prelude::*;
use gtk::{gio, glib};

use crate::desktop;
use crate::ext::{self, BLUR_UUID, SHELL_UUID};
use crate::search::SearchEngine;

pub struct Page {
    pub title: &'static str,
    pub icon: &'static str,
    pub widget: adw::PreferencesPage,
}

pub fn all(paused_banner: &adw::Banner) -> Vec<Page> {
    let shell = ext::shell_settings();
    let mackali = ext::settings(SHELL_UUID, "org.gnome.shell.extensions.mackali-shell");
    vec![
        appearance(shell.as_ref()),
        menu_bar(shell.as_ref(), mackali.as_ref()),
        island(mackali.as_ref()),
        widgets(mackali.as_ref()),
        dock(shell.as_ref()),
        animations(shell.as_ref()),
        fonts_and_sounds(),
        keyboard(),
        login_screen(),
        general(paused_banner),
    ]
}

// ---------------------------------------------------------------------------- row helpers

fn group(title: &str) -> adw::PreferencesGroup {
    let escaped = glib::markup_escape_text(title);
    adw::PreferencesGroup::builder().title(escaped.as_str()).build()
}

fn page(title: &'static str, icon: &'static str, groups: &[adw::PreferencesGroup]) -> Page {
    let widget = adw::PreferencesPage::builder().title(title).icon_name(icon).build();
    for g in groups {
        widget.add(g);
    }
    Page { title, icon, widget }
}

fn switch(settings: &gio::Settings, key: &str, title: &str, subtitle: Option<&str>) -> adw::SwitchRow {
    let escaped_title = glib::markup_escape_text(title);
    let mut b = adw::SwitchRow::builder().title(escaped_title.as_str());
    let escaped_sub = subtitle.map(glib::markup_escape_text);
    if let Some(ref sub) = escaped_sub {
        b = b.subtitle(sub.as_str());
    }
    let row = b.build();
    if settings.settings_schema().is_some_and(|sc| sc.has_key(key)) {
        settings.bind(key, &row, "active").build();
    } else {
        row.set_sensitive(false);
        row.set_subtitle("Update extension schema to enable");
    }
    row
}

fn info_row(title: &str, subtitle: &str) -> adw::ActionRow {
    let escaped_title = glib::markup_escape_text(title);
    let escaped_sub = glib::markup_escape_text(subtitle);
    adw::ActionRow::builder()
        .title(escaped_title.as_str())
        .subtitle(escaped_sub.as_str())
        .build()
}

fn show_result_impl(
    anchor: &impl IsA<gtk::Widget>,
    heading: &str,
    summary: &str,
    details: &str,
    expand_details: bool,
) {
    if anchor.root().is_none() {
        return;
    }
    let dialog = adw::AlertDialog::builder().heading(heading).body(summary).build();
    let trimmed = details.trim();
    if !trimmed.is_empty() {
        let view = gtk::TextView::builder()
            .editable(false)
            .cursor_visible(false)
            .monospace(true)
            .wrap_mode(gtk::WrapMode::WordChar)
            .top_margin(8)
            .bottom_margin(8)
            .left_margin(8)
            .right_margin(8)
            .build();
        view.buffer().set_text(trimmed);
        let scroll = gtk::ScrolledWindow::builder()
            .child(&view)
            .min_content_height(if expand_details { 180 } else { 140 })
            .max_content_height(320)
            .min_content_width(400)
            .has_frame(true)
            .build();
        let expander = gtk::Expander::builder()
            .label("Details")
            .child(&scroll)
            .expanded(expand_details)
            .build();
        dialog.set_extra_child(Some(&expander));
    }
    dialog.add_response("ok", "OK");
    dialog.set_default_response(Some("ok"));
    dialog.set_close_response("ok");
    dialog.present(Some(anchor));
}

fn show_result(anchor: &impl IsA<gtk::Widget>, heading: &str, summary: &str, details: &str) {
    show_result_impl(anchor, heading, summary, details, false);
}

fn show_result_details(anchor: &impl IsA<gtk::Widget>, heading: &str, summary: &str, details: &str) {
    show_result_impl(anchor, heading, summary, details, true);
}

/// On/off row for a whole GNOME Shell extension.
fn extension_switch(
    shell: Option<&gio::Settings>,
    uuid: &str,
    title: &str,
    subtitle: Option<&str>,
) -> adw::SwitchRow {
    let escaped_title = glib::markup_escape_text(title);
    let mut b = adw::SwitchRow::builder().title(escaped_title.as_str());
    let escaped_sub = subtitle.map(glib::markup_escape_text);
    if let Some(ref sub) = escaped_sub {
        b = b.subtitle(sub.as_str());
    }
    let row = b.build();
    let Some(shell) = shell.filter(|_| ext::installed(uuid)) else {
        row.set_sensitive(false);
        row.set_subtitle("Not installed");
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

/// Helper for binding a string GSettings key to a ComboRow of (key, label) pairs.
fn combo_str(
    settings: &gio::Settings,
    key: &'static str,
    title: &str,
    options: &'static [(&'static str, &'static str)],
) -> adw::ComboRow {
    let labels: Vec<&str> = options.iter().map(|(_, l)| *l).collect();
    let row = adw::ComboRow::builder()
        .title(title)
        .model(&gtk::StringList::new(&labels))
        .build();
    let cur = settings.string(key);
    if let Some(idx) = options.iter().position(|(k, _)| *k == cur.as_str()) {
        row.set_selected(idx as u32);
    }
    {
        let row_c = row.clone();
        settings.connect_changed(Some(key), move |st, _| {
            let cur = st.string(key);
            if let Some(idx) = options.iter().position(|(k, _)| *k == cur.as_str()) {
                if row_c.selected() != idx as u32 {
                    row_c.set_selected(idx as u32);
                }
            }
        });
    }
    {
        let s_c = settings.clone();
        row.connect_selected_notify(move |r| {
            if let Some((val, _)) = options.get(r.selected() as usize) {
                if s_c.string(key) != *val {
                    let _ = s_c.set_string(key, val);
                }
            }
        });
    }
    row
}

fn spin_int(settings: &gio::Settings, key: &str, title: &str, min: f64, max: f64, step: f64) -> adw::SpinRow {
    let row = adw::SpinRow::with_range(min, max, step);
    row.set_title(title);
    settings.bind(key, &row, "value").build();
    row
}

fn spin_double(
    settings: &gio::Settings,
    key: &str,
    title: &str,
    min: f64,
    max: f64,
    step: f64,
    digits: u32,
) -> adw::SpinRow {
    let row = adw::SpinRow::with_range(min, max, step);
    row.set_title(title);
    row.set_digits(digits);
    settings.bind(key, &row, "value").build();
    row
}

/// Walk all built pages and index every PreferencesRow into the DSA SearchEngine.
pub fn build_search_index(pages: &[Page]) -> SearchEngine {
    let mut engine = SearchEngine::new();
    for p in pages {
        walk_widget(&p.widget.clone().upcast(), p.title, p.title, &mut engine);
    }
    engine
}

fn walk_widget(widget: &gtk::Widget, page_title: &str, current_group: &str, engine: &mut SearchEngine) {
    let group_name = if let Some(grp) = widget.downcast_ref::<adw::PreferencesGroup>() {
        let t = strip_markup(&grp.title());
        if t.is_empty() {
            current_group.to_string()
        } else {
            t
        }
    } else {
        current_group.to_string()
    };

    if let Some(row) = widget.downcast_ref::<adw::PreferencesRow>() {
        let raw_title = row.title();
        let title = strip_markup(&raw_title);
        if !title.is_empty() {
            let kws = extra_keywords(&title, page_title);
            engine.add(page_title, &group_name, &title, kws, Some(widget.clone()));
        }
        return;
    }

    let mut child = widget.first_child();
    while let Some(c) = child {
        walk_widget(&c, page_title, &group_name, engine);
        child = c.next_sibling();
    }
}

fn strip_markup(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
}

fn extra_keywords(title: &str, page: &str) -> &'static [&'static str] {
    match title {
        "macKali" if page == "General" => &["pause", "resume", "turn off", "disable", "toggle", "stock gnome"],
        "Style" => &["dark", "light", "theme", "mode", "color scheme"],
        "Auto Light/Dark" => &["sunrise", "sunset", "schedule", "automatic", "day", "night"],
        "Accent color" => &["tint", "highlight", "blue", "purple", "pink", "green", "orange", "red"],
        "Low-RAM mode" => &["lag", "slow", "8gb", "memory", "performance", "gpu", "llvmpipe"],
        "Theme family" => &["mactahoe", "whitesur", "gtk"],
        "GTK4 apps" => &["libadwaita", "flatpak", "apps"],
        "Liquid Glass" => &["blur", "glass", "refraction", "frosted"],
        "Top-left corner" | "Top-right corner" | "Bottom-left corner" | "Bottom-right corner" => &["hot corners", "quick note", "show desktop", "overview", "lock"],
        "Window buttons" => &["traffic lights", "close", "minimize", "maximize", "left", "right"],
        "Logo icon" => &["distro", "fedora", "ubuntu", "kali", "apple", "gnome", "brand"],
        "Desktop name" => &["files", "finder", "top bar", "menu bar", "mackali"],
        "Glass notifications" => &["notification", "banner", "popup", "blur", "frosted"],
        "Time format" => &["clock", "12h", "24h", "date"],
        "Dynamic Island" => &["notch", "pill", "status", "island"],
        "Clipboard history" => &["copy", "paste", "super shift v"],
        "System monitor" => &["cpu", "ram", "memory", "disk", "storage", "temp"],
        "Desktop widgets" => &["clock", "calendar", "weather", "sun", "world clocks", "notes"],
        "Notes widget size" | "Notes display mode" | "macKali Notes" => &["notes", "markdown", "checklist", "widget"],
        "Quick Share (Android)" | "LocalSend (iPhone & All)" => &["airdrop", "quickshare", "rquickshare", "localsend", "share", "transfer", "lan", "wifi", "iphone", "android"],
        "Dock" => &["glidedock", "panel", "taskbar", "launcher"],
        "Magnify on hover" => &["zoom", "scale", "bounce"],
        "Intellihide" => &["autohide", "auto hide", "hide dock"],
        "Super as ⌘" => &["cmd", "command", "keyd", "shortcuts", "ctrl"],
        "Login screen" => &["gdm", "wallpaper", "lock"],
        "macKali Doctor" => &["health", "diagnose", "repair", "fix", "troubleshoot", "doctor"],
        "Backup desktop settings" => &["snapshot", "save"],
        "Restore latest backup" => &["rollback", "undo", "recover"],
        "Uninstall macKali" => &["remove", "delete", "reset"],
        _ => &[],
    }
}

// ---------------------------------------------------------------------------- Appearance

const LIQUID: &str = "pipeline_liquid_glass";
const PLAIN: &str = "pipeline_default";
const GLASS_PARTS: [&str; 4] = ["panel", "overview", "appfolder", "popup"];

fn appearance(shell: Option<&gio::Settings>) -> Page {
    let look = group("Appearance");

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

        // Automatic Sunrise -> Sunset Light/Dark scheduling
        let auto_theme = adw::SwitchRow::builder()
            .title("Auto Light/Dark")
            .active(desktop::auto_appearance_enabled())
            .build();
        auto_theme.connect_active_notify(|row| {
            desktop::set_auto_appearance_enabled(row.is_active());
        });
        look.add(&auto_theme);

        // Native GNOME 47+ Accent Color swatches (Cairo-drawn circles + live MacTahoe GTK4 tint)
        if iface.settings_schema().is_some_and(|sc| sc.has_key("accent-color")) {
            const ACCENTS: [(&str, &str); 9] = [
                ("blue", "Blue"),
                ("teal", "Teal"),
                ("green", "Green"),
                ("yellow", "Yellow"),
                ("orange", "Orange"),
                ("red", "Red"),
                ("pink", "Pink"),
                ("purple", "Purple"),
                ("slate", "Slate"),
            ];
            let live_accent_css = gtk::CssProvider::new();
            let cur_accent = iface.string("accent-color").to_string();
            live_accent_css.load_from_data(&desktop::accent_css_rules(&cur_accent));
            if let Some(display) = gtk::gdk::Display::default() {
                gtk::style_context_add_provider_for_display(
                    &display,
                    &live_accent_css,
                    gtk::STYLE_PROVIDER_PRIORITY_USER + 2,
                );
            }

            let accent_row = adw::ActionRow::builder().title("Accent color").build();
            let dots = gtk::Box::builder()
                .orientation(gtk::Orientation::Horizontal)
                .spacing(6)
                .valign(gtk::Align::Center)
                .build();
            let selected_accent = std::rc::Rc::new(std::cell::RefCell::new(cur_accent));
            let draw_areas: std::rc::Rc<std::cell::RefCell<Vec<gtk::DrawingArea>>> =
                std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));

            for (key, label) in ACCENTS {
                let da = gtk::DrawingArea::builder()
                    .content_width(22)
                    .content_height(22)
                    .build();
                let sel_c = selected_accent.clone();
                da.set_draw_func(move |_, cr, w, h| {
                    let cx = f64::from(w) / 2.0;
                    let cy = f64::from(h) / 2.0;
                    let r = (f64::from(w.min(h)) / 2.0) - 2.0;
                    let (rr, gg, bb) = desktop::accent_rgb(key);
                    cr.arc(cx, cy, r, 0.0, std::f64::consts::TAU);
                    cr.set_source_rgb(rr, gg, bb);
                    let _ = cr.fill_preserve();
                    cr.set_source_rgba(1.0, 1.0, 1.0, 0.28);
                    cr.set_line_width(1.0);
                    let _ = cr.stroke();
                    if sel_c.borrow().as_str() == key {
                        cr.arc(cx, cy, 3.2, 0.0, std::f64::consts::TAU);
                        if key == "yellow" {
                            cr.set_source_rgb(0.12, 0.12, 0.13);
                        } else {
                            cr.set_source_rgb(1.0, 1.0, 1.0);
                        }
                        let _ = cr.fill();
                    }
                });
                let b = gtk::Button::builder()
                    .child(&da)
                    .tooltip_text(label)
                    .css_classes(["flat", "mackali-accent-btn"])
                    .build();
                let iface_c = iface.clone();
                let sel_c2 = selected_accent.clone();
                let das_c = draw_areas.clone();
                let css_c = live_accent_css.clone();
                b.connect_clicked(move |_| {
                    let _ = iface_c.set_string("accent-color", key);
                    desktop::apply_accent_color_css(key);
                    css_c.load_from_data(&desktop::accent_css_rules(key));
                    *sel_c2.borrow_mut() = key.to_string();
                    for area in das_c.borrow().iter() {
                        area.queue_draw();
                    }
                });
                draw_areas.borrow_mut().push(da);
                dots.append(&b);
            }
            {
                let sel_c = selected_accent.clone();
                let das_c = draw_areas.clone();
                let css_c = live_accent_css.clone();
                iface.connect_changed(Some("accent-color"), move |s, _| {
                    let cur = s.string("accent-color").to_string();
                    css_c.load_from_data(&desktop::accent_css_rules(&cur));
                    *sel_c.borrow_mut() = cur;
                    for area in das_c.borrow().iter() {
                        area.queue_draw();
                    }
                });
            }
            accent_row.add_suffix(&dots);
            look.add(&accent_row);
        }

        let families = desktop::installed_theme_families();
        if !families.is_empty() {
            let labels: Vec<&str> = families.iter().map(|f| f.label()).collect();
            let theme_row = adw::ComboRow::builder()
                .title("Theme family")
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

        let libadw = adw::SwitchRow::builder()
            .title("GTK4 apps")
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
            libadw.set_subtitle("Not installed");
        }
        look.add(&libadw);
    }

    let glass = adw::SwitchRow::builder()
        .title("Liquid Glass")
        .build();
    let parts: Vec<gio::Settings> = GLASS_PARTS
        .iter()
        .filter_map(|p| ext::settings(BLUR_UUID, &format!("org.gnome.shell.extensions.blur-my-shell.{p}")))
        .filter(|s| s.settings_schema().is_some_and(|sc| sc.has_key("pipeline")))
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
        glass.set_subtitle("Requires Blur My Shell");
    }
    look.add(&glass);

    // 1-click Performance / Low-RAM mode for older GPUs, VMs, or 8 GB laptops under heavy load
    let shell_for_perf = ext::shell_settings();
    let iface_for_perf = gio::Settings::new("org.gnome.desktop.interface");
    let mackali_for_perf = ext::settings(ext::SHELL_UUID, "org.gnome.shell.extensions.mackali-shell");
    let is_low_ram_now = || -> bool {
        let Some(ref sh) = shell_for_perf else {
            return false;
        };
        let bms_off = !ext::is_enabled(sh, "blur-my-shell@aunetx");
        let rwc_off = !ext::is_enabled(sh, "rounded-window-corners@ztrahmet.github.io")
            && !ext::is_enabled(sh, "rounded-window-corners@fxgn");
        let anim_off = !iface_for_perf.boolean("enable-animations");
        bms_off && rwc_off && anim_off
    };
    let low_ram = adw::SwitchRow::builder()
        .title("Low-RAM mode")
        .active(is_low_ram_now())
        .build();
    {
        let shell_c = shell_for_perf.clone();
        let iface_c = iface_for_perf.clone();
        let mk_c = mackali_for_perf.clone();
        low_ram.connect_active_notify(move |row| {
            let on = row.is_active();
            if let Some(ref sh) = shell_c {
                if on {
                    for uuid in [
                        "blur-my-shell@aunetx",
                        "rounded-window-corners@ztrahmet.github.io",
                        "rounded-window-corners@fxgn",
                        "compiz-alike-magic-lamp-effect@hermes83.github.com",
                        "compiz-windows-effect@hermes83.github.com",
                        "desktop-cube@schneegans.github.com",
                    ] {
                        ext::set_enabled(sh, uuid, false);
                    }
                } else {
                    if ext::installed("blur-my-shell@aunetx") {
                        ext::set_enabled(sh, "blur-my-shell@aunetx", true);
                    }
                    if ext::installed("rounded-window-corners@ztrahmet.github.io") {
                        ext::set_enabled(sh, "rounded-window-corners@ztrahmet.github.io", true);
                    } else if ext::installed("rounded-window-corners@fxgn") {
                        ext::set_enabled(sh, "rounded-window-corners@fxgn", true);
                    }
                }
            }
            if let Some(ref mk) = mk_c {
                if mk.settings_schema().is_some_and(|sc| sc.has_key("widgets-enabled")) {
                    let _ = mk.set_boolean("widgets-enabled", !on);
                }
            }
            let _ = iface_c.set_boolean("enable-animations", !on);
        });
    }
    look.add(&low_ram);

    // Optional macOS-styled GNOME Terminal profile (Off / Follow system / Always Dark)
    let term_script = desktop::find_script("scripts/providers/terminal-provider.sh");
    let has_gterm = desktop::gnome_terminal_available();
    let mut term_row_b = adw::ComboRow::builder()
        .title("Terminal profile")
        .model(&gtk::StringList::new(&["Off", "Follow system", "Always Dark"]));
    if !has_gterm {
        term_row_b = term_row_b.subtitle("Requires GNOME Terminal");
    }
    let term_row = term_row_b.build();
    term_row.set_selected(desktop::terminal_profile_mode().index());
    term_row.set_sensitive(has_gterm && term_script.is_some());
    if let Some(script_path) = term_script.filter(|_| has_gterm) {
        let busy = std::rc::Rc::new(std::cell::Cell::new(false));
        term_row.connect_selected_notify(move |row| {
            if busy.get() {
                return;
            }
            let target = desktop::TerminalProfileMode::from_index(row.selected());
            if target == desktop::terminal_profile_mode() {
                return;
            }
            busy.set(true);
            row.set_sensitive(false);
            let args = match target {
                desktop::TerminalProfileMode::Off => vec!["--revert".to_string()],
                desktop::TerminalProfileMode::Follow => {
                    vec!["--install".to_string(), "--mode".to_string(), "follow".to_string()]
                }
                desktop::TerminalProfileMode::Dark => {
                    vec!["--install".to_string(), "--mode".to_string(), "dark".to_string()]
                }
            };
            let row_c = row.clone();
            let busy_c = busy.clone();
            desktop::run_script_async(script_path.clone(), args, vec![], move |res| {
                row_c.set_selected(desktop::terminal_profile_mode().index());
                row_c.set_sensitive(true);
                busy_c.set(false);
                if !res.success {
                    show_result_details(
                        &row_c,
                        "Terminal Profile Failed",
                        "Could not update the GNOME Terminal profile.",
                        &res.text,
                    );
                }
            });
        });
    }
    look.add(&term_row);

    let mut groups = vec![look];

    // Visual day/night wallpaper thumbnail picker
    if let Some(background) = ext::system_settings("org.gnome.desktop.background") {
        let pairs = std::rc::Rc::new(desktop::wallpaper_pairs());
        if !pairs.is_empty() {
            let wp_group = group("Wallpaper");
            let choose_wp_btn = gtk::Button::builder()
                .label("Choose Image…")
                .valign(gtk::Align::Center)
                .build();
            {
                let bg_c = background.clone();
                choose_wp_btn.connect_clicked(move |btn| {
                    let filter = gtk::FileFilter::new();
                    filter.set_name(Some("Images"));
                    filter.add_mime_type("image/png");
                    filter.add_mime_type("image/jpeg");
                    filter.add_mime_type("image/webp");
                    let filters = gio::ListStore::new::<gtk::FileFilter>();
                    filters.append(&filter);
                    let dialog = gtk::FileDialog::builder()
                        .title("Choose Wallpaper")
                        .filters(&filters)
                        .build();
                    let parent = btn.root().and_then(|r| r.downcast::<gtk::Window>().ok());
                    let bg_d = bg_c.clone();
                    dialog.open(parent.as_ref(), gio::Cancellable::NONE, move |res| {
                        if let Ok(file) = res {
                            if let Some(path) = file.path() {
                                desktop::set_custom_wallpaper(&bg_d, &path);
                            }
                        }
                    });
                });
            }
            wp_group.set_header_suffix(Some(&choose_wp_btn));

            let strip = gtk::Box::builder()
                .orientation(gtk::Orientation::Horizontal)
                .spacing(12)
                .homogeneous(false)
                .margin_top(4)
                .margin_bottom(4)
                .build();
            let buttons: std::rc::Rc<std::cell::RefCell<Vec<(String, gtk::Button)>>> =
                std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));

            let current_uri = background.string("picture-uri").to_string();
            for (idx, pair) in pairs.iter().enumerate() {
                let preview = gtk::Box::builder()
                    .orientation(gtk::Orientation::Horizontal)
                    .spacing(0)
                    .css_classes(["mackali-wall-preview"])
                    .overflow(gtk::Overflow::Hidden)
                    .width_request(180)
                    .height_request(102)
                    .build();

                if pair.light_path == pair.dark_path {
                    let pic = gtk::Picture::for_filename(&pair.light_path);
                    pic.set_content_fit(gtk::ContentFit::Cover);
                    pic.set_hexpand(true);
                    pic.set_vexpand(true);
                    preview.append(&pic);
                } else {
                    let light_pic = gtk::Picture::for_filename(&pair.light_path);
                    light_pic.set_content_fit(gtk::ContentFit::Cover);
                    light_pic.set_hexpand(true);
                    light_pic.set_vexpand(true);

                    let dark_pic = gtk::Picture::for_filename(&pair.dark_path);
                    dark_pic.set_content_fit(gtk::ContentFit::Cover);
                    dark_pic.set_hexpand(true);
                    dark_pic.set_vexpand(true);

                    preview.append(&light_pic);
                    preview.append(&dark_pic);
                }

                let caption = gtk::Label::builder()
                    .label(&pair.name)
                    .css_classes(["caption-heading"])
                    .margin_top(6)
                    .build();

                let card_box = gtk::Box::builder()
                    .orientation(gtk::Orientation::Vertical)
                    .halign(gtk::Align::Center)
                    .build();
                card_box.append(&preview);
                card_box.append(&caption);

                let btn = gtk::Button::builder()
                    .child(&card_box)
                    .css_classes(["mackali-wall-card"])
                    .build();
                if pair.light == current_uri {
                    btn.add_css_class("mackali-wall-active");
                }
                {
                    let bg = background.clone();
                    let pairs_c = pairs.clone();
                    let buttons_c = buttons.clone();
                    btn.connect_clicked(move |_| {
                        if let Some(p) = pairs_c.get(idx) {
                            desktop::set_wallpaper(&bg, p);
                            for (uri, b) in buttons_c.borrow().iter() {
                                if uri == &p.light {
                                    b.add_css_class("mackali-wall-active");
                                } else {
                                    b.remove_css_class("mackali-wall-active");
                                }
                            }
                        }
                    });
                }
                buttons.borrow_mut().push((pair.light.clone(), btn.clone()));
                strip.append(&btn);
            }

            {
                let buttons_c = buttons.clone();
                background.connect_changed(Some("picture-uri"), move |s, _| {
                    let cur = s.string("picture-uri");
                    for (uri, b) in buttons_c.borrow().iter() {
                        if uri == cur.as_str() {
                            b.add_css_class("mackali-wall-active");
                        } else {
                            b.remove_css_class("mackali-wall-active");
                        }
                    }
                });
            }

            let scroller = gtk::ScrolledWindow::builder()
                .hscrollbar_policy(gtk::PolicyType::Automatic)
                .vscrollbar_policy(gtk::PolicyType::Never)
                .child(&strip)
                .build();
            wp_group.add(&scroller);
            groups.push(wp_group);
        }
    }

    // macOS-style Hot Corners (stored in mackali-shell GSettings)
    if let Some(mk) = ext::settings(ext::SHELL_UUID, "org.gnome.shell.extensions.mackali-shell") {
        if mk.settings_schema().is_some_and(|sc| sc.has_key("hot-corner-tl")) {
            let hc = group("Hot Corners");
            const HC_OPTS: [(&str, &str); 7] = [
                ("none", "Off"),
                ("overview", "Activities Overview"),
                ("quick-note", "New Quick Note"),
                ("show-desktop", "Show Desktop"),
                ("clipboard", "Clipboard History"),
                ("lock", "Lock Screen"),
                ("settings", "macKali Settings"),
            ];
            for (key, title) in [
                ("hot-corner-tl", "Top-left corner"),
                ("hot-corner-tr", "Top-right corner"),
                ("hot-corner-bl", "Bottom-left corner"),
                ("hot-corner-br", "Bottom-right corner"),
            ] {
                hc.add(&combo_str(&mk, key, title, &HC_OPTS));
            }
            groups.push(hc);
        }
    }

    let windows = group("Windows");
    if let Some(wm) = ext::system_settings("org.gnome.desktop.wm.preferences") {
        let side = adw::ComboRow::builder()
            .title("Window buttons")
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
    let rounded_uuid = if ext::installed("rounded-window-corners@ztrahmet.github.io")
        || !ext::installed("rounded-window-corners@fxgn")
    {
        "rounded-window-corners@ztrahmet.github.io"
    } else {
        "rounded-window-corners@fxgn"
    };
    windows.add(&extension_switch(shell, rounded_uuid, "Rounded corners", None));
    windows.add(&extension_switch(shell, BLUR_UUID, "Blur", None));
    windows.add(&see_through_row());
    groups.push(windows);

    page("Appearance", "preferences-desktop-appearance-symbolic", &groups)
}

/// App windows slightly see-through with blur behind (Blur My Shell's application blur, all apps).
fn see_through_row() -> adw::SwitchRow {
    let row = adw::SwitchRow::builder()
        .title("See-through windows")
        .build();
    let Some(apps) = ext::settings(BLUR_UUID, "org.gnome.shell.extensions.blur-my-shell.applications") else {
        row.set_sensitive(false);
        row.set_subtitle("Requires Blur My Shell");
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
    let bar = group("Menu Bar");
    match mackali {
        Some(s) => {
            bar.add(&switch(s, "show-logo-menu", "Logo menu", None));
            if s.settings_schema().is_some_and(|sc| sc.has_key("logo-icon-style")) {
                const LOGO_STYLES: [(&str, &str); 2] = [
                    ("auto", "macKali logo"),
                    ("distro", "Distribution logo"),
                ];
                let labels: Vec<&str> = LOGO_STYLES.iter().map(|(_, l)| *l).collect();
                let logo_row = adw::ComboRow::builder()
                    .title("Logo icon")
                    .model(&gtk::StringList::new(&labels))
                    .build();
                let cur = s.string("logo-icon-style");
                if let Some(idx) = LOGO_STYLES.iter().position(|(k, _)| *k == cur.as_str()) {
                    logo_row.set_selected(idx as u32);
                }
                {
                    let row_c = logo_row.clone();
                    s.connect_changed(Some("logo-icon-style"), move |st, _| {
                        let cur = st.string("logo-icon-style");
                        if let Some(idx) = LOGO_STYLES.iter().position(|(k, _)| *k == cur.as_str()) {
                            if row_c.selected() != idx as u32 {
                                row_c.set_selected(idx as u32);
                            }
                        }
                    });
                }
                {
                    let s_c = s.clone();
                    logo_row.connect_selected_notify(move |r| {
                        if let Some((key, _)) = LOGO_STYLES.get(r.selected() as usize) {
                            if s_c.string("logo-icon-style") != *key {
                                let _ = s_c.set_string("logo-icon-style", key);
                            }
                        }
                    });
                }
                bar.add(&logo_row);
            }
            bar.add(&switch(s, "show-app-menu", "App name", None));
            bar.add(&switch(s, "hide-activities", "Hide Activities", None));
            bar.add(&switch(s, "menu-bar-autohide", "Auto-hide menu bar", None));
            bar.add(&switch(s, "cc-icon-last", "Control Center on far right", None));
            let name = adw::EntryRow::builder().title("Desktop name").build();
            s.bind("desktop-app-name", &name, "text").build();
            bar.add(&name);
        }
        None => {
            let status = if ext::installed(SHELL_UUID) { "Schema not compiled" } else { "Not installed" };
            bar.add(&info_row("macKali Shell", status));
        }
    }

    const CC_UUID: &str = "macos-control-center@keyunge.dev";
    let cc = group("Control Center");
    cc.add(&extension_switch(shell, CC_UUID, "Control Center", None));
    let mut groups = vec![bar, cc];

    if let Some(cc_s) = ext::settings(CC_UUID, "org.gnome.shell.extensions.macos-control-center") {
        let cc_g = groups.last().unwrap();
        const TIME_FMTS: [(&str, &str); 2] = [("12h", "12-hour"), ("24h", "24-hour")];
        if cc_s.settings_schema().is_some_and(|sc| sc.has_key("clock-time-format")) {
            cc_g.add(&combo_str(&cc_s, "clock-time-format", "Time format", &TIME_FMTS));
        }
        if cc_s.settings_schema().is_some_and(|sc| sc.has_key("compact-macos-panel")) {
            cc_g.add(&switch(&cc_s, "compact-macos-panel", "Compact panel (24px)", None));
        }
        if cc_s.settings_schema().is_some_and(|sc| sc.has_key("panel-icon-spacing")) {
            cc_g.add(&spin_int(&cc_s, "panel-icon-spacing", "Icon spacing", 0.0, 24.0, 1.0));
        }
        if cc_s.settings_schema().is_some_and(|sc| sc.has_key("notifications-enabled")) {
            cc_g.add(&switch(&cc_s, "notifications-enabled", "Notifications", None));
        }
        if cc_s.settings_schema().is_some_and(|sc| sc.has_key("notifications-glass")) {
            cc_g.add(&switch(&cc_s, "notifications-glass", "Glass notifications", None));
        }

        let items = group("Panel Items");
        for (key, title) in [
            ("show-panel-control-center", "Control Center icon"),
            ("show-panel-spotlight", "Spotlight"),
            ("show-panel-wifi", "Wi-Fi"),
            ("show-panel-bluetooth", "Bluetooth"),
            ("show-panel-battery", "Battery"),
            ("show-panel-battery-percentage", "Battery percentage"),
        ] {
            if cc_s.settings_schema().is_some_and(|sc| sc.has_key(key)) {
                items.add(&switch(&cc_s, key, title, None));
            }
        }
        groups.push(items);
    }

    if let Some(glass_s) = ext::settings(CC_UUID, "org.gnome.shell.extensions.macos-control-center.glass") {
        let cg = group("Control Center Glass");
        if glass_s.settings_schema().is_some_and(|sc| sc.has_key("menu-blur")) {
            cg.add(&spin_double(&glass_s, "menu-blur", "Blur", 1.0, 40.0, 1.0, 0));
        }
        if glass_s.settings_schema().is_some_and(|sc| sc.has_key("menu-tint")) {
            cg.add(&spin_double(&glass_s, "menu-tint", "Tint", 0.0, 1.0, 0.02, 2));
        }
        if glass_s.settings_schema().is_some_and(|sc| sc.has_key("menu-brightness")) {
            cg.add(&spin_double(&glass_s, "menu-brightness", "Brightness", 0.5, 1.5, 0.02, 2));
        }
        if glass_s.settings_schema().is_some_and(|sc| sc.has_key("menu-saturation")) {
            cg.add(&spin_double(&glass_s, "menu-saturation", "Saturation", 0.0, 2.5, 0.05, 2));
        }
        groups.push(cg);
    }

    page("Menu Bar", "view-app-grid-symbolic", &groups)
}

// ---------------------------------------------------------------------------- Dynamic Island

fn island(mackali: Option<&gio::Settings>) -> Page {
    let Some(s) = mackali else {
        let g = group("Dynamic Island");
        let status = if ext::installed(SHELL_UUID) { "Schema not compiled" } else { "Not installed" };
        g.add(&info_row("macKali Shell", status));
        return page("Dynamic Island", "media-record-symbolic", &[g]);
    };

    let main = group("Dynamic Island");
    main.add(&switch(s, "island-enabled", "Dynamic Island", None));
    main.add(&switch(s, "island-idle-pill", "Show when idle", None));
    if s.settings_schema().is_some_and(|sc| sc.has_key("island-monitor")) {
        const MONS: [(&str, &str); 2] = [("primary", "Primary monitor"), ("active", "Active monitor")];
        let labels: Vec<&str> = MONS.iter().map(|(_, l)| *l).collect();
        let mon_row = adw::ComboRow::builder()
            .title("Expanded card monitor")
            .model(&gtk::StringList::new(&labels))
            .build();
        let cur = s.string("island-monitor");
        if let Some(idx) = MONS.iter().position(|(k, _)| *k == cur.as_str()) {
            mon_row.set_selected(idx as u32);
        }
        {
            let row_c = mon_row.clone();
            s.connect_changed(Some("island-monitor"), move |st, _| {
                let cur = st.string("island-monitor");
                if let Some(idx) = MONS.iter().position(|(k, _)| *k == cur.as_str()) {
                    if row_c.selected() != idx as u32 {
                        row_c.set_selected(idx as u32);
                    }
                }
            });
        }
        {
            let s_c = s.clone();
            mon_row.connect_selected_notify(move |r| {
                if let Some((key, _)) = MONS.get(r.selected() as usize) {
                    if s_c.string("island-monitor") != *key {
                        let _ = s_c.set_string("island-monitor", key);
                    }
                }
            });
        }
        s.bind("island-enabled", &mon_row, "sensitive").get_only().build();
        main.add(&mon_row);
    }

    let shows = group("Activities");
    let rows: [(&str, &str, Option<&str>); 17] = [
        ("island-recording", "Screen recording", None),
        ("island-audio", "Audio output and mic mute", None),
        ("island-vpn", "VPN and tunnels", None),
        ("island-proxy", "Proxy and proxychains", None),
        ("island-tmux", "tmux sessions", None),
        ("island-media", "Now playing", None),
        ("island-osd", "Volume and brightness", None),
        ("island-timer", "Timer", None),
        ("island-battery", "Battery", None),
        ("island-notifications", "Notifications", None),
        ("island-calendar", "Calendar", None),
        ("island-focus", "Focus", None),
        ("island-listeners", "Listener connections", None),
        ("island-downloads", "Downloads", None),
        ("island-screenshots", "Screenshots", None),
        ("island-keyboard", "Caps Lock and keyboard layout", None),
        ("island-devices", "Headphones and devices", None),
    ];
    for (key, title, subtitle) in rows {
        let row = switch(s, key, title, subtitle);
        s.bind("island-enabled", &row, "sensitive").get_only().build();
        shows.add(&row);
    }
    if s.settings_schema().is_some_and(|sc| sc.has_key("island-updates")) {
        let upd_row = switch(s, "island-updates", "Update alerts", None);
        s.bind("island-enabled", &upd_row, "sensitive").get_only().build();
        shows.add(&upd_row);
    }

    let tabs = group("Tabs & Clipboard");
    let notes_row = switch(s, "island-notes", "Quick notes", None);
    s.bind("island-enabled", &notes_row, "sensitive").get_only().build();
    tabs.add(&notes_row);

    let sys_row = switch(s, "island-system", "System monitor", None);
    s.bind("island-enabled", &sys_row, "sensitive").get_only().build();
    tabs.add(&sys_row);

    // Clipboard remains available even when the Dynamic Island itself is turned off
    let clip_row = switch(s, "island-clipboard", "Clipboard history", None);
    tabs.add(&clip_row);

    let size = adw::SpinRow::with_range(5.0, 50.0, 1.0);
    size.set_title("Clipboard history size");
    s.bind("island-clipboard-size", &size, "value").build();
    s.bind("island-clipboard", &size, "sensitive").get_only().build();
    tabs.add(&size);

    let files_row = switch(s, "island-files", "Recent files", None);
    s.bind("island-enabled", &files_row, "sensitive").get_only().build();
    tabs.add(&files_row);

    page("Dynamic Island", "media-record-symbolic", &[main, shows, tabs])
}

// ---------------------------------------------------------------------------- Desktop Widgets

fn widgets(mackali: Option<&gio::Settings>) -> Page {
    let Some(s) = mackali else {
        let g = group("Desktop Widgets");
        let status = if ext::installed(SHELL_UUID) { "Schema not compiled" } else { "Not installed" };
        g.add(&info_row("macKali Shell", status));
        return page("Widgets", "view-grid-symbolic", &[g]);
    };

    let main = group("Desktop Widgets");
    main.add(&switch(s, "widgets-enabled", "Desktop widgets", None));

    const ALIGNMENTS: [(&str, &str); 3] = [("right", "Right"), ("left", "Left"), ("center", "Center")];
    let align_labels: Vec<&str> = ALIGNMENTS.iter().map(|(_, l)| *l).collect();
    let align_row = adw::ComboRow::builder()
        .title("Position")
        .model(&gtk::StringList::new(&align_labels))
        .build();
    let cur_align = s.string("widgets-alignment");
    if let Some(idx) = ALIGNMENTS.iter().position(|(k, _)| *k == cur_align.as_str()) {
        align_row.set_selected(idx as u32);
    }
    {
        let align_c = align_row.clone();
        s.connect_changed(Some("widgets-alignment"), move |st, _| {
            let cur = st.string("widgets-alignment");
            if let Some(idx) = ALIGNMENTS.iter().position(|(k, _)| *k == cur.as_str()) {
                if align_c.selected() != idx as u32 {
                    align_c.set_selected(idx as u32);
                }
            }
        });
    }
    {
        let s_c = s.clone();
        align_row.connect_selected_notify(move |r| {
            if let Some((key, _)) = ALIGNMENTS.get(r.selected() as usize) {
                if s_c.string("widgets-alignment") != *key {
                    let _ = s_c.set_string("widgets-alignment", key);
                }
            }
        });
    }
    s.bind("widgets-enabled", &align_row, "sensitive").get_only().build();
    main.add(&align_row);

    if s.settings_schema().is_some_and(|sc| sc.has_key("widgets-style")) {
        const WSTYLES: [(&str, &str); 3] = [
            ("auto", "Automatic (macOS)"),
            ("color", "Always full color"),
            ("monochrome", "Always monochrome"),
        ];
        let labels: Vec<&str> = WSTYLES.iter().map(|(_, l)| *l).collect();
        let style_row = adw::ComboRow::builder()
            .title("Widget style")
            .model(&gtk::StringList::new(&labels))
            .build();
        let cur = s.string("widgets-style");
        if let Some(idx) = WSTYLES.iter().position(|(k, _)| *k == cur.as_str()) {
            style_row.set_selected(idx as u32);
        }
        {
            let row_c = style_row.clone();
            s.connect_changed(Some("widgets-style"), move |st, _| {
                let cur = st.string("widgets-style");
                if let Some(idx) = WSTYLES.iter().position(|(k, _)| *k == cur.as_str()) {
                    if row_c.selected() != idx as u32 {
                        row_c.set_selected(idx as u32);
                    }
                }
            });
        }
        {
            let s_c = s.clone();
            style_row.connect_selected_notify(move |r| {
                if let Some((key, _)) = WSTYLES.get(r.selected() as usize) {
                    if s_c.string("widgets-style") != *key {
                        let _ = s_c.set_string("widgets-style", key);
                    }
                }
            });
        }
        s.bind("widgets-enabled", &style_row, "sensitive").get_only().build();
        main.add(&style_row);
    }

    if s.settings_schema().is_some_and(|sc| sc.has_key("widgets-monitor")) {
        const WMONS: [(&str, &str); 2] = [("primary", "Primary monitor"), ("all", "All monitors")];
        let labels: Vec<&str> = WMONS.iter().map(|(_, l)| *l).collect();
        let wmon_row = adw::ComboRow::builder()
            .title("Display on")
            .model(&gtk::StringList::new(&labels))
            .build();
        let cur = s.string("widgets-monitor");
        if let Some(idx) = WMONS.iter().position(|(k, _)| *k == cur.as_str()) {
            wmon_row.set_selected(idx as u32);
        }
        {
            let row_c = wmon_row.clone();
            s.connect_changed(Some("widgets-monitor"), move |st, _| {
                let cur = st.string("widgets-monitor");
                if let Some(idx) = WMONS.iter().position(|(k, _)| *k == cur.as_str()) {
                    if row_c.selected() != idx as u32 {
                        row_c.set_selected(idx as u32);
                    }
                }
            });
        }
        {
            let s_c = s.clone();
            wmon_row.connect_selected_notify(move |r| {
                if let Some((key, _)) = WMONS.get(r.selected() as usize) {
                    if s_c.string("widgets-monitor") != *key {
                        let _ = s_c.set_string("widgets-monitor", key);
                    }
                }
            });
        }
        s.bind("widgets-enabled", &wmon_row, "sensitive").get_only().build();
        main.add(&wmon_row);
    }

    let lock_row = switch(s, "widgets-locked", "Lock positions", None);
    s.bind("widgets-enabled", &lock_row, "sensitive").get_only().build();
    main.add(&lock_row);

    let reset_row = adw::ActionRow::builder().title("Reset layout").build();
    let reset_btn = gtk::Button::builder().label("Reset").valign(gtk::Align::Center).build();
    {
        let s_c = s.clone();
        reset_btn.connect_clicked(move |_| {
            let _ = s_c.set_string("widgets-positions", "{}");
            let next = s_c.int("widgets-reset-seq").wrapping_add(1);
            let _ = s_c.set_int("widgets-reset-seq", next);
        });
    }
    reset_row.add_suffix(&reset_btn);
    s.bind("widgets-enabled", &reset_row, "sensitive").get_only().build();
    main.add(&reset_row);

    let physics = group("Gravity");
    let grav_row = switch(s, "widgets-gravity", "Gravity", None);
    s.bind("widgets-enabled", &grav_row, "sensitive").get_only().build();
    physics.add(&grav_row);

    const ANGLES: [(i32, &str); 4] = [
        (0, "Down (0°)"),
        (90, "Left (90°)"),
        (180, "Up (180°)"),
        (270, "Right (270°)"),
    ];
    let angle_labels: Vec<&str> = ANGLES.iter().map(|(_, l)| *l).collect();
    let dir_row = adw::ComboRow::builder()
        .title("Direction")
        .model(&gtk::StringList::new(&angle_labels))
        .build();
    let cur_angle = ((s.int("widgets-gravity-angle") % 360) + 360) % 360;
    if let Some(idx) = ANGLES.iter().position(|(a, _)| *a == cur_angle) {
        dir_row.set_selected(idx as u32);
    }
    let rot_btn = gtk::Button::builder()
        .icon_name("object-rotate-right-symbolic")
        .valign(gtk::Align::Center)
        .tooltip_text("Rotate 90° clockwise")
        .build();
    dir_row.add_suffix(&rot_btn);
    {
        let s_c = s.clone();
        rot_btn.connect_clicked(move |_| {
            let next = (s_c.int("widgets-gravity-angle") + 90) % 360;
            let _ = s_c.set_int("widgets-gravity-angle", next);
        });
    }
    {
        let dir_c = dir_row.clone();
        s.connect_changed(Some("widgets-gravity-angle"), move |st, _| {
            let cur = ((st.int("widgets-gravity-angle") % 360) + 360) % 360;
            if let Some(idx) = ANGLES.iter().position(|(a, _)| *a == cur) {
                if dir_c.selected() != idx as u32 {
                    dir_c.set_selected(idx as u32);
                }
            }
        });
    }
    {
        let s_c = s.clone();
        dir_row.connect_selected_notify(move |r| {
            if let Some((deg, _)) = ANGLES.get(r.selected() as usize) {
                if s_c.int("widgets-gravity-angle") != *deg {
                    let _ = s_c.set_int("widgets-gravity-angle", *deg);
                }
            }
        });
    }
    fn sync_grav_sens(st: &gio::Settings, w: &impl IsA<gtk::Widget>) {
        w.set_sensitive(st.boolean("widgets-enabled") && st.boolean("widgets-gravity"));
    }
    sync_grav_sens(s, &dir_row);
    {
        let d1 = dir_row.clone();
        s.connect_changed(Some("widgets-enabled"), move |st, _| sync_grav_sens(st, &d1));
        let d2 = dir_row.clone();
        s.connect_changed(Some("widgets-gravity"), move |st, _| sync_grav_sens(st, &d2));
    }
    physics.add(&dir_row);

    let strength_row = adw::ActionRow::builder().title("Strength").build();
    let strength_box = gtk::Box::builder()
        .orientation(gtk::Orientation::Horizontal)
        .spacing(8)
        .valign(gtk::Align::Center)
        .build();
    let scale = gtk::Scale::with_range(gtk::Orientation::Horizontal, 0.2, 2.5, 0.1);
    scale.set_width_request(150);
    scale.set_draw_value(false);
    let init_g = s.double("widgets-gravity-strength").clamp(0.2, 2.5);
    scale.set_value(init_g);
    let val_lbl = gtk::Label::builder()
        .label(format!("{init_g:.1}×"))
        .width_chars(4)
        .xalign(1.0)
        .css_classes(["dim-label", "numeric"])
        .build();
    strength_box.append(&scale);
    strength_box.append(&val_lbl);
    strength_row.add_suffix(&strength_box);

    sync_grav_sens(s, &strength_row);
    {
        let r1 = strength_row.clone();
        s.connect_changed(Some("widgets-enabled"), move |st, _| sync_grav_sens(st, &r1));
        let r2 = strength_row.clone();
        s.connect_changed(Some("widgets-gravity"), move |st, _| sync_grav_sens(st, &r2));
    }
    {
        let sc = scale.clone();
        let lbl = val_lbl.clone();
        s.connect_changed(Some("widgets-gravity-strength"), move |st, _| {
            let v = st.double("widgets-gravity-strength").clamp(0.2, 2.5);
            if (sc.value() - v).abs() > 0.01 {
                sc.set_value(v);
            }
            lbl.set_label(&format!("{v:.1}×"));
        });
    }
    {
        let s_c = s.clone();
        let lbl = val_lbl.clone();
        scale.connect_value_changed(move |sc| {
            let v = (sc.value() * 10.0).round() / 10.0;
            lbl.set_label(&format!("{v:.1}×"));
            if (s_c.double("widgets-gravity-strength") - v).abs() > 0.01 {
                let _ = s_c.set_double("widgets-gravity-strength", v);
            }
        });
    }
    physics.add(&strength_row);

    let items = group("Show");
    for (key, title) in [
        ("widget-world-clocks", "World clocks"),
        ("widget-weather", "Weather"),
        ("widget-sun", "Sunset & sunrise"),
        ("widget-clock", "Analog clock"),
        ("widget-calendar", "Calendar"),
        ("widget-notes", "Notes"),
    ] {
        if !s.settings_schema().is_some_and(|sc| sc.has_key(key)) {
            continue;
        }
        let row = switch(s, key, title, None);
        s.bind("widgets-enabled", &row, "sensitive").get_only().build();
        items.add(&row);
    }

    let weather = group("Weather");
    let city = adw::EntryRow::builder()
        .title("City")
        .show_apply_button(true)
        .build();
    city.set_text(&s.string("widgets-weather-city"));
    {
        let s_c = s.clone();
        city.connect_apply(move |entry| {
            let val = entry.text();
            if s_c.string("widgets-weather-city") != val.as_str() {
                let _ = s_c.set_string("widgets-weather-city", val.trim());
            }
        });
    }
    {
        let city_c = city.clone();
        s.connect_changed(Some("widgets-weather-city"), move |st, _| {
            let cur = st.string("widgets-weather-city");
            if city_c.text().as_str() != cur.as_str() {
                city_c.set_text(&cur);
            }
        });
    }
    s.bind("widgets-enabled", &city, "sensitive").get_only().build();
    weather.add(&city);

    let unit_row = adw::ComboRow::builder()
        .title("Temperature unit")
        .model(&gtk::StringList::new(&["Celsius (°C)", "Fahrenheit (°F)"]))
        .build();
    unit_row.set_selected(u32::from(s.string("widgets-weather-unit") == "fahrenheit"));
    {
        let unit_c = unit_row.clone();
        s.connect_changed(Some("widgets-weather-unit"), move |st, _| {
            let want = u32::from(st.string("widgets-weather-unit") == "fahrenheit");
            if unit_c.selected() != want {
                unit_c.set_selected(want);
            }
        });
    }
    {
        let s = s.clone();
        unit_row.connect_selected_notify(move |r| {
            let val = if r.selected() == 1 { "fahrenheit" } else { "celsius" };
            if s.string("widgets-weather-unit") != val {
                let _ = s.set_string("widgets-weather-unit", val);
            }
        });
    }
    s.bind("widgets-enabled", &unit_row, "sensitive").get_only().build();
    weather.add(&unit_row);

    const EFFECTS: [(&str, &str); 7] = [
        ("auto", "Auto (live weather)"),
        ("snow", "Falling snow"),
        ("rain", "Rain"),
        ("drizzle", "Drizzle"),
        ("clear", "Clear sky"),
        ("cloudy", "Cloudy"),
        ("thunderstorm", "Storm"),
    ];
    let effect_labels: Vec<&str> = EFFECTS.iter().map(|(_, l)| *l).collect();
    let effect_row = adw::ComboRow::builder()
        .title("Weather animation")
        .model(&gtk::StringList::new(&effect_labels))
        .build();
    let cur_effect = s.string("widgets-weather-effect");
    if let Some(idx) = EFFECTS.iter().position(|(k, _)| *k == cur_effect.as_str()) {
        effect_row.set_selected(idx as u32);
    }
    {
        let eff_c = effect_row.clone();
        s.connect_changed(Some("widgets-weather-effect"), move |st, _| {
            let cur = st.string("widgets-weather-effect");
            if let Some(idx) = EFFECTS.iter().position(|(k, _)| *k == cur.as_str()) {
                if eff_c.selected() != idx as u32 {
                    eff_c.set_selected(idx as u32);
                }
            }
        });
    }
    {
        let s = s.clone();
        effect_row.connect_selected_notify(move |r| {
            if let Some((key, _)) = EFFECTS.get(r.selected() as usize) {
                if s.string("widgets-weather-effect") != *key {
                    let _ = s.set_string("widgets-weather-effect", key);
                }
            }
        });
    }
    s.bind("widgets-enabled", &effect_row, "sensitive").get_only().build();
    weather.add(&effect_row);

    // Offline Notes widget controls & launcher
    let notes_grp = group("Notes Widget");
    if s.settings_schema().is_some_and(|sc| sc.has_key("widgets-notes-size")) {
        let size_row = combo_str(
            s,
            "widgets-notes-size",
            "Notes widget size",
            &[("small", "Small (1×1)"), ("medium", "Medium (2×1)")],
        );
        s.bind("widgets-enabled", &size_row, "sensitive").get_only().build();
        notes_grp.add(&size_row);
    }
    if s.settings_schema().is_some_and(|sc| sc.has_key("widgets-notes-mode")) {
        let mode_row = combo_str(
            s,
            "widgets-notes-mode",
            "Notes display mode",
            &[("pinned", "Pinned note"), ("list", "Recent notes list")],
        );
        s.bind("widgets-enabled", &mode_row, "sensitive").get_only().build();
        notes_grp.add(&mode_row);
    }
    let notes_bin = desktop::find_notes_bin();
    let open_notes_row = adw::ActionRow::builder()
        .title("macKali Notes")
        .build();
    let open_notes_btn = gtk::Button::builder()
        .label("Open")
        .valign(gtk::Align::Center)
        .sensitive(notes_bin.is_some())
        .build();
    if let Some(bin_c) = notes_bin {
        open_notes_btn.connect_clicked(move |btn| {
            if let Err(e) = std::process::Command::new(&bin_c).spawn() {
                show_result_details(
                    btn,
                    "Could Not Open Notes",
                    "Failed to launch macKali Notes.",
                    &e.to_string(),
                );
            }
        });
    }
    open_notes_row.add_suffix(&open_notes_btn);
    notes_grp.add(&open_notes_row);

    page("Widgets", "view-grid-symbolic", &[main, physics, items, notes_grp, weather])
}

// ---------------------------------------------------------------------------- Dock

fn dock(shell: Option<&gio::Settings>) -> Page {
    const GLIDEDOCK: &str = "glidedock@bquangthien25.github.io";
    let main = group("Dock");
    main.add(&extension_switch(shell, GLIDEDOCK, "Dock", None));
    let mut groups = vec![main];

    if let Some(ds) = ext::settings(GLIDEDOCK, "org.gnome.shell.extensions.glidedock") {
        let g = groups.last().unwrap();
        const POSITIONS: [(&str, &str); 3] = [("bottom", "Bottom"), ("left", "Left"), ("right", "Right")];
        const ALIGNMENTS: [(&str, &str); 3] = [("center", "Center"), ("start", "Start"), ("end", "End")];
        if ds.settings_schema().is_some_and(|sc| sc.has_key("position")) {
            g.add(&combo_str(&ds, "position", "Position", &POSITIONS));
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("alignment")) {
            g.add(&combo_str(&ds, "alignment", "Alignment", &ALIGNMENTS));
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("show-in-overview")) {
            g.add(&switch(&ds, "show-in-overview", "Show in overview", None));
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("icon-size")) {
            g.add(&spin_int(&ds, "icon-size", "Icon size", 24.0, 96.0, 2.0));
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("icon-spacing")) {
            g.add(&spin_int(&ds, "icon-spacing", "Icon spacing", 0.0, 24.0, 1.0));
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("dock-padding")) {
            g.add(&spin_int(&ds, "dock-padding", "Dock padding", 0.0, 24.0, 1.0));
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("corner-radius")) {
            g.add(&spin_int(&ds, "corner-radius", "Corner radius", 0.0, 48.0, 2.0));
        }

        let beh = group("Behavior & Magnification");
        if ds.settings_schema().is_some_and(|sc| sc.has_key("enable-magnification")) {
            beh.add(&switch(&ds, "enable-magnification", "Magnify on hover", None));
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("max-scale")) {
            let ms = spin_double(&ds, "max-scale", "Maximum scale", 1.0, 2.0, 0.05, 2);
            ds.bind("enable-magnification", &ms, "sensitive").get_only().build();
            beh.add(&ms);
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("intellihide")) {
            beh.add(&switch(&ds, "intellihide", "Intellihide", None));
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("hide-delay")) {
            let hd = spin_int(&ds, "hide-delay", "Hide delay (ms)", 0.0, 1500.0, 50.0);
            ds.bind("intellihide", &hd, "sensitive").get_only().build();
            beh.add(&hd);
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("show-delay")) {
            let sd = spin_int(&ds, "show-delay", "Show delay (ms)", 0.0, 1000.0, 50.0);
            ds.bind("intellihide", &sd, "sensitive").get_only().build();
            beh.add(&sd);
        }
        if ds.settings_schema().is_some_and(|sc| sc.has_key("scroll-to-switch")) {
            beh.add(&switch(&ds, "scroll-to-switch", "Scroll to switch windows", None));
        }
        groups.push(beh);

        let launchers = group("Launchers");
        for (key, title) in [
            ("show-apps-button", "Show Apps button"),
            ("show-running-dots", "Running indicators"),
            ("show-separator", "Separator"),
            ("show-trash", "Show Trash"),
            ("show-downloads", "Show Downloads"),
            ("stacks-fan-view", "Stacks Fan View"),
        ] {
            if ds.settings_schema().is_some_and(|sc| sc.has_key(key)) {
                launchers.add(&switch(&ds, key, title, None));
            }
        }
        groups.push(launchers);
    }

    page("Dock", "user-desktop-symbolic", &groups)
}

// ---------------------------------------------------------------------------- Animations

fn animations(shell: Option<&gio::Settings>) -> Page {
    let g = group("Window Animations");
    g.add(&extension_switch(shell, "compiz-alike-magic-lamp-effect@hermes83.github.com", "Magic lamp", None));
    g.add(&extension_switch(shell, "compiz-windows-effect@hermes83.github.com", "Wobbly windows", None));
    g.add(&extension_switch(shell, "desktop-cube@schneegans.github.com", "Desktop cube", None));
    page("Animations", "applications-graphics-symbolic", &[g])
}

// ---------------------------------------------------------------------------- Fonts & Sounds

fn fonts_and_sounds() -> Page {
    let fonts = group("Fonts");
    if let Some(iface) = ext::system_settings("org.gnome.desktop.interface") {
        let wm = ext::system_settings("org.gnome.desktop.wm.preferences");
        let has_sf = desktop::font_installed("SF Pro Text");
        let mut preset_builder = adw::ComboRow::builder()
            .title("Font set")
            .model(&gtk::StringList::new(&[
                if has_sf { "Apple SF Pro & SF Mono" } else { "Apple SF Pro (not installed)" },
                "Open fallback (Inter / Cantarell)",
            ]));
        if !has_sf {
            preset_builder = preset_builder.subtitle("SF Pro not installed");
        }
        let preset = preset_builder.build();
        let current_font = iface.string("font-name");
        preset.set_selected(u32::from(!current_font.starts_with("SF Pro")));
        {
            let iface = iface.clone();
            let wm = wm.clone();
            let reverting = std::rc::Rc::new(std::cell::Cell::new(false));
            preset.connect_selected_notify(move |row| {
                if reverting.get() {
                    return;
                }
                let want_apple = row.selected() == 0;
                if want_apple && !has_sf {
                    reverting.set(true);
                    row.set_selected(1);
                    reverting.set(false);
                    return;
                }
                desktop::apply_font_preset(&iface, wm.as_ref(), want_apple);
            });
        }
        fonts.add(&preset);

        let iface_info = info_row("Interface font", &iface.string("font-name"));
        {
            let row = iface_info.clone();
            iface.connect_changed(Some("font-name"), move |s, _| {
                let esc = glib::markup_escape_text(&s.string("font-name"));
                row.set_subtitle(&esc);
            });
        }
        fonts.add(&iface_info);

        let mono_info = info_row("Monospace font", &iface.string("monospace-font-name"));
        {
            let row = mono_info.clone();
            iface.connect_changed(Some("monospace-font-name"), move |s, _| {
                let esc = glib::markup_escape_text(&s.string("monospace-font-name"));
                row.set_subtitle(&esc);
            });
        }
        fonts.add(&mono_info);
    }

    let sounds = group("Sounds");
    if let Some(snd) = ext::system_settings("org.gnome.desktop.sound") {
        sounds.add(&switch(&snd, "event-sounds", "Event sounds", None));
        sounds.add(&switch(&snd, "input-feedback-sounds", "Input feedback sounds", None));

        let current = snd.string("theme-name");
        let themes = desktop::available_sound_themes(&current);
        if !themes.is_empty() {
            let refs: Vec<&str> = themes.iter().map(String::as_str).collect();
            let row = adw::ComboRow::builder()
                .title("Sound theme")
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

        let alerts = desktop::available_alert_sounds();
        if !alerts.is_empty() {
            let alert_refs: Vec<&str> = alerts.iter().map(String::as_str).collect();
            let cur_alert = desktop::current_alert_sound(&alerts);
            let alert_row = adw::ComboRow::builder()
                .title("Alert sound")
                .model(&gtk::StringList::new(&alert_refs))
                .build();
            if let Some(idx) = alerts.iter().position(|a| a == &cur_alert) {
                alert_row.set_selected(idx as u32);
            }
            let alerts_play = alerts.clone();
            let play_btn = gtk::Button::builder()
                .icon_name("media-playback-start-symbolic")
                .tooltip_text("Preview alert sound")
                .valign(gtk::Align::Center)
                .build();
            {
                let row_c = alert_row.clone();
                play_btn.connect_clicked(move |_| {
                    if let Some(name) = alerts_play.get(row_c.selected() as usize) {
                        desktop::preview_alert_sound(name);
                    }
                });
            }
            alert_row.add_suffix(&play_btn);
            let alerts_sel = alerts.clone();
            alert_row.connect_selected_notify(move |r| {
                if let Some(name) = alerts_sel.get(r.selected() as usize) {
                    desktop::set_alert_sound(name);
                }
            });
            sounds.add(&alert_row);
        }
    } else {
        sounds.add(&info_row("Sound settings", "Unavailable"));
    }

    page("Fonts & Sounds", "preferences-desktop-font-symbolic", &[fonts, sounds])
}

// ---------------------------------------------------------------------------- Keyboard (⌘ shortcuts)

fn keyboard() -> Page {
    let g = group("Keyboard Shortcuts");

    let has_keyd = desktop::keyd_installed();
    let can_install_keyd = has_keyd || desktop::pkg_manager_available();
    let active = has_keyd && desktop::cmd_shortcuts_installed();
    let script = desktop::find_script("scripts/providers/cmd-shortcuts-provider.sh");
    let has_pkexec = glib::find_program_in_path("pkexec").is_some();

    let mut toggle_b = adw::SwitchRow::builder()
        .title("Super as ⌘")
        .active(active);
    if !can_install_keyd {
        toggle_b = toggle_b.subtitle("Requires keyd");
    } else if !has_pkexec {
        toggle_b = toggle_b.subtitle("Requires administrator access");
    }
    let toggle = toggle_b.build();
    toggle.set_sensitive(can_install_keyd && has_pkexec && script.is_some());

    if let Some(script_path) = script {
        let busy = std::rc::Rc::new(std::cell::Cell::new(false));
        toggle.connect_active_notify(move |row| {
            if busy.get() {
                return;
            }
            let want_on = row.is_active();
            let currently_active = desktop::keyd_installed() && desktop::cmd_shortcuts_installed();
            if want_on == currently_active {
                return;
            }
            busy.set(true);
            row.set_sensitive(false);
            let row_c = row.clone();
            let busy_c = busy.clone();
            let args = if want_on {
                vec!["--install".to_string(), "--install-keyd".to_string()]
            } else {
                vec!["--revert".to_string()]
            };
            desktop::run_script_async(
                script_path.clone(),
                args,
                vec![("MACKALI_SUDO".to_string(), "pkexec".to_string())],
                move |res| {
                    let now_on = desktop::cmd_shortcuts_installed();
                    row_c.set_active(now_on);
                    row_c.set_sensitive(true);
                    busy_c.set(false);
                    if !res.success {
                        show_result_details(
                            &row_c,
                            "⌘ Shortcuts Change Failed",
                            "Could not update macKali ⌘ shortcuts.",
                            &res.text,
                        );
                    }
                },
            );
        });
    }
    g.add(&toggle);

    page("Keyboard", "input-keyboard-symbolic", &[g])
}

// ---------------------------------------------------------------------------- Login Screen (GDM)

fn update_gdm_sync_row(
    sync_row: &adw::ActionRow,
    sync_btn: &gtk::Button,
    gdm_on: bool,
    can_run: bool,
) {
    if !gdm_on {
        sync_row.set_subtitle("Enable login screen first");
        sync_btn.set_label("Sync");
        sync_btn.set_sensitive(false);
        sync_row.set_sensitive(false);
        return;
    }
    let synced = desktop::gdm_synced_wallpaper();
    let current = desktop::current_dark_wallpaper_name();
    let dconf_ok = desktop::gdm_dconf_wallpaper_installed();
    let direct_ok = desktop::gdm_wallpaper_user_writable();
    let is_matched = synced.is_some() && synced == current && dconf_ok;
    let btn_enabled = can_run || (dconf_ok && direct_ok);
    sync_row.set_sensitive(btn_enabled);
    if is_matched {
        let name = glib::markup_escape_text(&synced.unwrap_or_default());
        sync_row.set_subtitle(&format!("Synced ({name})"));
        sync_btn.set_label("Sync");
        sync_btn.set_sensitive(btn_enabled);
    } else {
        match (synced, current) {
            (Some(s), Some(c)) if s == c && !dconf_ok => {
                let ec = glib::markup_escape_text(&c);
                sync_row.set_subtitle(&format!("Needs GDM sync ({ec})"));
            }
            (Some(s), Some(c)) => {
                let es = glib::markup_escape_text(&s);
                let ec = glib::markup_escape_text(&c);
                sync_row.set_subtitle(&format!("Out of sync ({es} → {ec})"));
            }
            (None, Some(c)) => {
                let ec = glib::markup_escape_text(&c);
                sync_row.set_subtitle(&format!("Ready to sync ({ec})"));
            }
            _ => sync_row.set_subtitle("Match current desktop wallpaper"),
        }
        sync_btn.set_label("Sync");
        sync_btn.set_sensitive(btn_enabled);
    }
}

fn login_screen() -> Page {
    let g = group("Login Screen");

    let present = desktop::gdm_present();
    let installed = present && desktop::gdm_theme_installed();
    let has_shell_theme = desktop::mactahoe_shell_installed();
    let script = desktop::find_script("scripts/providers/gdm-provider.sh");
    let has_pkexec = glib::find_program_in_path("pkexec").is_some();
    let can_run = present && has_pkexec && script.is_some();

    let mut toggle_builder = adw::SwitchRow::builder()
        .title("macKali Login Screen")
        .active(installed);
    if !present {
        toggle_builder = toggle_builder.subtitle("GDM not installed");
    } else if !has_pkexec {
        toggle_builder = toggle_builder.subtitle("Requires administrator access");
    } else if !installed && !has_shell_theme {
        toggle_builder = toggle_builder.subtitle("Requires MacTahoe shell theme");
    }
    let toggle = toggle_builder.build();
    toggle.set_sensitive(can_run && (installed || has_shell_theme));

    let sync_row = adw::ActionRow::builder()
        .title("Sync login wallpaper")
        .build();
    let sync_btn = gtk::Button::builder().label("Sync").valign(gtk::Align::Center).build();
    sync_row.add_suffix(&sync_btn);
    update_gdm_sync_row(&sync_row, &sync_btn, installed, can_run);

    if let Some(bg) = ext::system_settings("org.gnome.desktop.background") {
        // GLib requires an initial read on a GSettings instance before emitting changed signals
        let _ = bg.string("picture-uri-dark");
        let _ = bg.string("picture-uri");
        let on_wall_change = {
            let sync_row_c = sync_row.clone();
            let sync_btn_c = sync_btn.clone();
            move || {
                if desktop::gdm_theme_installed()
                    && desktop::gdm_dconf_wallpaper_installed()
                    && desktop::gdm_wallpaper_user_writable()
                {
                    let sr = sync_row_c.clone();
                    let sb = sync_btn_c.clone();
                    desktop::sync_gdm_wallpaper_direct_async(move |_| {
                        update_gdm_sync_row(&sr, &sb, desktop::gdm_theme_installed(), can_run);
                    });
                } else {
                    update_gdm_sync_row(&sync_row_c, &sync_btn_c, desktop::gdm_theme_installed(), can_run);
                }
            }
        };
        let f1 = on_wall_change.clone();
        bg.connect_changed(Some("picture-uri-dark"), move |_, _| f1());
        let f2 = on_wall_change.clone();
        bg.connect_changed(Some("picture-uri"), move |_, _| f2());
        let iface_opt = ext::system_settings("org.gnome.desktop.interface");
        if let Some(ref iface) = iface_opt {
            let _ = iface.string("color-scheme");
            let f3 = on_wall_change;
            iface.connect_changed(Some("color-scheme"), move |_, _| f3());
        }
        // Keep the GSettings objects alive as long as sync_row is alive so callbacks fire
        sync_row.connect_destroy(move |_| {
            let _keep_alive = (&bg, &iface_opt);
        });
    }

    if let Some(script_path) = script {
        let busy = std::rc::Rc::new(std::cell::Cell::new(false));
        {
            let script_path = script_path.clone();
            let busy = busy.clone();
            let sync_row_c = sync_row.clone();
            let sync_btn_c = sync_btn.clone();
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
                sync_row_c.set_sensitive(false);
                sync_btn_c.set_sensitive(false);
                let row_c = row.clone();
                let sync_row_d = sync_row_c.clone();
                let sync_btn_d = sync_btn_c.clone();
                let busy_c = busy.clone();
                let flag = if want_on { "--install" } else { "--revert" };
                desktop::run_script_async(
                    script_path.clone(),
                    vec![flag.to_string()],
                    vec![("MACKALI_SUDO".to_string(), "pkexec".to_string())],
                    move |res| {
                        let now_on = desktop::gdm_theme_installed();
                        row_c.set_active(now_on);
                        row_c.set_sensitive(true);
                        update_gdm_sync_row(&sync_row_d, &sync_btn_d, now_on, can_run);
                        busy_c.set(false);
                        if !res.success {
                            show_result_details(
                                &row_c,
                                if want_on { "Login Screen Not Installed" } else { "Restore Failed" },
                                if want_on {
                                    "Could not apply the macKali login screen."
                                } else {
                                    "Could not restore the original login screen."
                                },
                                &res.text,
                            );
                        }
                    },
                );
            });
        }

        let toggle_c = toggle.clone();
        let sync_row_c = sync_row.clone();
        sync_btn.connect_clicked(move |btn| {
            if busy.get() {
                return;
            }
            // Instant async passwordless sync when the login wallpaper folder is user-owned
            if desktop::gdm_dconf_wallpaper_installed() && desktop::gdm_wallpaper_user_writable() {
                busy.set(true);
                btn.set_sensitive(false);
                btn.set_label("Syncing…");
                let btn_c = btn.clone();
                let sync_row_d = sync_row_c.clone();
                let busy_c = busy.clone();
                desktop::sync_gdm_wallpaper_direct_async(move |res| {
                    busy_c.set(false);
                    update_gdm_sync_row(&sync_row_d, &btn_c, desktop::gdm_theme_installed(), can_run);
                    if let Err(err) = res {
                        show_result_details(&btn_c, "Sync Failed", "Could not sync the login screen wallpaper.", &err);
                    }
                });
                return;
            }
            busy.set(true);
            btn.set_sensitive(false);
            btn.set_label("Syncing…");
            toggle_c.set_sensitive(false);
            let btn_c = btn.clone();
            let toggle_d = toggle_c.clone();
            let sync_row_d = sync_row_c.clone();
            let busy_c = busy.clone();
            desktop::run_script_async(
                script_path.clone(),
                vec!["--install".to_string()],
                vec![("MACKALI_SUDO".to_string(), "pkexec".to_string())],
                move |res| {
                    let now_on = desktop::gdm_theme_installed();
                    toggle_d.set_active(now_on);
                    toggle_d.set_sensitive(true);
                    update_gdm_sync_row(&sync_row_d, &btn_c, now_on, can_run);
                    busy_c.set(false);
                    if !res.success {
                        show_result_details(
                            &btn_c,
                            "Sync Failed",
                            "Could not sync the login screen wallpaper.",
                            &res.text,
                        );
                    }
                },
            );
        });
    }
    g.add(&toggle);
    g.add(&sync_row);

    page("Login Screen", "system-lock-screen-symbolic", &[g])
}

// ---------------------------------------------------------------------------- General & About

fn general(paused_banner: &adw::Banner) -> Page {
    let status_group = group("macKali");

    let active_toggle = adw::SwitchRow::builder()
        .title("macKali")
        .active(!desktop::mackali_is_paused())
        .build();
    if let Some(toggle_script) = desktop::find_script("scripts/toggle.sh") {
        let busy = std::rc::Rc::new(std::cell::Cell::new(false));
        {
            let script = toggle_script.clone();
            let banner_c = paused_banner.clone();
            let busy_c = busy.clone();
            active_toggle.connect_active_notify(move |row| {
                if busy_c.get() {
                    return;
                }
                let want_on = row.is_active();
                let currently_on = !desktop::mackali_is_paused();
                if want_on == currently_on {
                    return;
                }
                busy_c.set(true);
                row.set_sensitive(false);
                banner_c.set_sensitive(false);
                let flag = if want_on { "--on" } else { "--off" };
                let row_c = row.clone();
                let banner_d = banner_c.clone();
                let busy_d = busy_c.clone();
                desktop::run_script_async(script.clone(), vec![flag.to_string()], vec![], move |res| {
                    let now_paused = desktop::mackali_is_paused();
                    row_c.set_active(!now_paused);
                    row_c.set_sensitive(true);
                    banner_d.set_revealed(now_paused);
                    banner_d.set_sensitive(true);
                    busy_d.set(false);
                    if !res.success {
                        show_result_details(
                            &row_c,
                            if want_on { "Could Not Turn On macKali" } else { "Could Not Turn Off macKali" },
                            "Failed to switch macKali state.",
                            &res.text,
                        );
                    }
                });
            });
        }
        {
            let toggle_c = active_toggle.clone();
            paused_banner.connect_button_clicked(move |_| {
                toggle_c.set_active(true);
            });
        }
    } else {
        active_toggle.set_sensitive(false);
    }
    status_group.add(&active_toggle);

    let version_row = info_row("Version", &desktop::installed_version());
    status_group.add(&version_row);
    let mackalid = if glib_home_bin("mackalid").is_file() {
        "Installed"
    } else {
        "Not installed"
    };
    status_group.add(&info_row("Theme sync", mackalid));
    let quick_look = if glib::find_program_in_path("sushi").is_some() {
        "Available"
    } else {
        "Not installed"
    };
    status_group.add(&info_row("Quick Look", quick_look));

    let notes_bin_gen = desktop::find_notes_bin();
    let notes_status = adw::ActionRow::builder()
        .title("macKali Notes")
        .subtitle(if notes_bin_gen.is_some() { "Installed" } else { "Not installed" })
        .build();
    if let Some(bin_c) = notes_bin_gen {
        let btn = gtk::Button::builder().label("Open").valign(gtk::Align::Center).build();
        btn.connect_clicked(move |b| {
            if let Err(e) = std::process::Command::new(&bin_c).spawn() {
                show_result_details(
                    b,
                    "Could Not Open Notes",
                    "Failed to launch macKali Notes.",
                    &e.to_string(),
                );
            }
        });
        notes_status.add_suffix(&btn);
    }
    status_group.add(&notes_status);

    let airdrop_script = desktop::find_script("scripts/providers/airdrop-provider.sh");
    let add_share_row = |title: &'static str,
                         backend: &'static str,
                         finder: fn() -> Option<std::path::PathBuf>| {
        let installed = finder().is_some();
        let escaped_title = glib::markup_escape_text(title);
        let row = adw::ActionRow::builder()
            .title(escaped_title.as_str())
            .subtitle(if installed { "Installed" } else { "Not installed" })
            .build();
        let btn = gtk::Button::builder()
            .label(if installed { "Open" } else { "Install" })
            .valign(gtk::Align::Center)
            .sensitive(installed || airdrop_script.is_some())
            .build();
        let script_opt = airdrop_script.clone();
        let row_c = row.clone();
        btn.connect_clicked(move |b| {
            if let Some(bin) = finder() {
                if let Err(e) = std::process::Command::new(&bin).spawn() {
                    show_result_details(
                        b,
                        &format!("Could Not Open {title}"),
                        &format!("Failed to launch {title}."),
                        &e.to_string(),
                    );
                }
            } else if let Some(ref script) = script_opt {
                b.set_sensitive(false);
                b.set_label("Installing…");
                let b_c = b.clone();
                let r_c = row_c.clone();
                desktop::run_script_async(
                    script.clone(),
                    vec!["--install".to_string(), "--backend".to_string(), backend.to_string()],
                    vec![],
                    move |res| {
                        let now_installed = finder().is_some();
                        b_c.set_label(if now_installed { "Open" } else { "Install" });
                        b_c.set_sensitive(true);
                        if res.success && now_installed {
                            r_c.set_subtitle("Installed");
                        } else {
                            r_c.set_subtitle(if now_installed { "Installed" } else { "Not installed" });
                            show_result_details(
                                &b_c,
                                &format!("{title} Setup Failed"),
                                &format!("Could not install {title}."),
                                &res.text,
                            );
                        }
                    },
                );
            }
        });
        row.add_suffix(&btn);
        status_group.add(&row);
    };
    add_share_row("Quick Share (Android)", "rquickshare", desktop::find_rquickshare_bin);
    add_share_row("LocalSend (iPhone & All)", "localsend", desktop::find_localsend_bin);

    let credits = adw::ActionRow::builder().title("About macKali").activatable(true).build();
    credits.add_suffix(&gtk::Image::from_icon_name("go-next-symbolic"));
    credits.connect_activated(|row| {
        let icon_theme = gtk::IconTheme::for_display(&row.display());
        if !icon_theme.has_icon("mackali-brand") {
            let ext_icons = glib::user_data_dir()
                .join("gnome-shell/extensions/mackali-shell@realmadede.github.io/icons");
            if ext_icons.is_dir() {
                icon_theme.add_search_path(&ext_icons);
            }
        }
        let dialog = adw::AboutDialog::builder()
            .application_name("macKali")
            .application_icon("mackali-brand")
            .developer_name("realmadede")
            .version(env!("CARGO_PKG_VERSION"))
            .copyright("© 2026 realmadede & macKali Contributors")
            .comments("macOS look and feel for Linux GNOME")
            .website("https://mackali.madede.workers.dev/")
            .issue_url("https://github.com/realmadede/macKali/issues")
            .license_type(gtk::License::Gpl30)
            .build();
        dialog.set_developers(&["realmadede https://github.com/realmadede"]);
        dialog.add_legal_section(
            "MacTahoe GTK Theme",
            Some("© vinceliuice — https://github.com/vinceliuice/MacTahoe-gtk-theme"),
            gtk::License::MitX11,
            None,
        );
        dialog.add_legal_section(
            "MacTahoe Icon Theme",
            Some("© vinceliuice — https://github.com/vinceliuice/MacTahoe-icon-theme"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "WhiteSur GTK Theme",
            Some("© vinceliuice — https://github.com/vinceliuice/WhiteSur-gtk-theme"),
            gtk::License::MitX11,
            None,
        );
        dialog.add_legal_section(
            "WhiteSur Icon Theme",
            Some("© vinceliuice — https://github.com/vinceliuice/WhiteSur-icon-theme"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "WhiteSur & Capitaine Cursors",
            Some("© vinceliuice & Keefer Rourke — https://github.com/vinceliuice/WhiteSur-cursors · https://github.com/keeferrourke/capitaine-cursors"),
            gtk::License::Lgpl30,
            None,
        );
        dialog.add_legal_section(
            "GlideDock",
            Some("© bquangthien25-hub — https://github.com/bquangthien25-hub/GlideDock"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "macOS Control Center + Notification Center",
            Some("© Keyunge — https://github.com/Keyunge/MacOs-CC-Gnome"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "Liquid Glass Shader",
            Some("© 2026 Ryosuke Watanabe — https://github.com/ryohsuke1231/liquid-glass"),
            gtk::License::MitX11,
            None,
        );
        dialog.add_legal_section(
            "Blur My Shell",
            Some("© aunetx — https://github.com/aunetx/blur-my-shell"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "Rounded Window Corners Native",
            Some("© ztrahmet — https://github.com/ztrahmet/rounded-window-corners"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "Rounded Window Corners Reborn (GNOME 46–47 fallback)",
            Some("© flexagoon — https://github.com/flexagoon/rounded-window-corners"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "Compiz alike magic lamp effect",
            Some("© hermes83 — https://github.com/hermes83/compiz-alike-magic-lamp-effect"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "Compiz windows effect",
            Some("© hermes83 — https://github.com/hermes83/compiz-windows-effect"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "Desktop Cube",
            Some("© Schneegans — https://github.com/Schneegans/Desktop-Cube"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "RQuickShare (Quick Share)",
            Some("© Martichou — https://github.com/Martichou/rquickshare"),
            gtk::License::Gpl30,
            None,
        );
        dialog.add_legal_section(
            "LocalSend",
            Some("© Tien Do Nam & LocalSend Contributors — https://github.com/localsend/localsend"),
            gtk::License::MitX11,
            None,
        );
        dialog.present(Some(row));
    });
    status_group.add(&credits);

    let maint = group("Updates & Recovery");

    let auto_upd = adw::SwitchRow::builder()
        .title("Automatic update notifications")
        .active(desktop::auto_update_notify_enabled())
        .build();
    auto_upd.connect_active_notify(|row| {
        desktop::set_auto_update_notify_enabled(row.is_active());
    });
    maint.add(&auto_upd);

    let self_upd_row = adw::ActionRow::builder().title("Update macKali").build();
    let whats_new_btn = gtk::Button::builder()
        .label("What's new")
        .valign(gtk::Align::Center)
        .visible(desktop::pending_update_version().is_some())
        .build();
    if let Some(latest) = desktop::pending_update_version() {
        self_upd_row.set_subtitle(&format!("{latest} available — click What's new or Update"));
    }
    whats_new_btn.connect_clicked(|btn| {
        let ver = desktop::pending_update_version().unwrap_or_else(|| "the latest release".to_string());
        let body = desktop::pending_update_notes().unwrap_or_else(|| {
            "Bug fixes, polish, and compatibility improvements for your desktop.".to_string()
        });
        let dialog = adw::AlertDialog::builder()
            .heading(format!("What's new in macKali {ver}"))
            .body(&body)
            .build();
        dialog.add_response("close", "Close");
        dialog.set_default_response(Some("close"));
        dialog.set_close_response("close");
        dialog.present(Some(btn));
    });

    let update_row = adw::ActionRow::builder().title("Check for updates").build();
    let update_btn = gtk::Button::builder().label("Check").valign(gtk::Align::Center).build();
    let self_upd_btn = gtk::Button::builder()
        .label("Update")
        .valign(gtk::Align::Center)
        .css_classes(["suggested-action"])
        .build();

    let mackalid_bin = glib_home_bin("mackalid");
    let fallback_script = desktop::find_script("install.sh");
    let has_update_script = desktop::find_script("scripts/update.sh").is_some();

    if mackalid_bin.is_file() || fallback_script.is_some() {
        let self_upd_c = self_upd_row.clone();
        let whats_new_c = whats_new_btn.clone();
        let self_upd_btn_c = self_upd_btn.clone();
        update_btn.connect_clicked(move |btn| {
            btn.set_sensitive(false);
            btn.set_label("Checking…");
            self_upd_btn_c.set_sensitive(false);
            let btn = btn.clone();
            let self_upd_d = self_upd_c.clone();
            let whats_new_d = whats_new_c.clone();
            let self_upd_btn_d = self_upd_btn_c.clone();
            let on_done = move |res: desktop::ScriptOutput| {
                btn.set_label("Check");
                btn.set_sensitive(true);
                self_upd_btn_d.set_sensitive(desktop::find_script("scripts/update.sh").is_some());
                let summary = if let Some(latest) = desktop::pending_update_version() {
                    self_upd_d.set_subtitle(&format!("{latest} available — click What's new or Update"));
                    whats_new_d.set_visible(true);
                    if let Some(notes) = desktop::pending_update_notes() {
                        format!("macKali {latest} is available.\n\n{notes}")
                    } else {
                        format!("macKali {latest} is available. Click Update to install.")
                    }
                } else if res.success {
                    self_upd_d.set_subtitle("Up to date");
                    whats_new_d.set_visible(false);
                    "macKali is up to date.".to_string()
                } else {
                    "Could not check for updates. Check your internet connection.".to_string()
                };
                show_result_impl(&btn, "Update Check", &summary, &res.text, !res.success);
            };
            if mackalid_bin.is_file() {
                desktop::run_command_async(
                    mackalid_bin.clone(),
                    vec!["--check-updates".to_string()],
                    vec![],
                    on_done,
                );
            } else if let Some(script) = fallback_script.clone() {
                desktop::run_script_async(script, vec!["--check-update".to_string()], vec![], on_done);
            }
        });
    } else {
        update_btn.set_sensitive(false);
        update_row.set_subtitle("Unavailable");
    }
    update_row.add_suffix(&update_btn);
    maint.add(&update_row);

    if has_update_script {
        let self_upd_c = self_upd_row.clone();
        let whats_new_c = whats_new_btn.clone();
        let check_btn_c = update_btn.clone();
        let ver_row_c = version_row.clone();
        self_upd_btn.connect_clicked(move |btn| {
            let Some(script) = desktop::find_script("scripts/update.sh") else {
                show_result_details(
                    btn,
                    "Update Unavailable",
                    "Could not locate scripts/update.sh.",
                    "",
                );
                return;
            };
            btn.set_sensitive(false);
            btn.set_label("Updating…");
            check_btn_c.set_sensitive(false);
            let btn = btn.clone();
            let self_upd_d = self_upd_c.clone();
            let whats_new_d = whats_new_c.clone();
            let check_btn_d = check_btn_c.clone();
            let ver_row_d = ver_row_c.clone();
            let mut env_vars = vec![(
                "MACKALI_RUNNING_VERSION".to_string(),
                env!("CARGO_PKG_VERSION").to_string(),
            )];
            if glib::find_program_in_path("pkexec").is_some() {
                env_vars.push(("MACKALI_SUDO".to_string(), "pkexec".to_string()));
            }
            desktop::run_script_async(script, vec!["--yes".to_string()], env_vars, move |res| {
                btn.set_label("Update");
                btn.set_sensitive(true);
                check_btn_d.set_sensitive(true);
                let already_current = res.success
                    && res.text.to_ascii_lowercase().contains("already up to date");
                if res.success {
                    desktop::clear_pending_update_version();
                    let now_ver = desktop::installed_version();
                    let esc_ver = glib::markup_escape_text(&now_ver);
                    ver_row_d.set_subtitle(&esc_ver);
                    self_upd_d.set_subtitle("Up to date");
                    whats_new_d.set_visible(false);
                }
                if already_current {
                    show_result(
                        &btn,
                        "Already Up to Date",
                        "macKali is already on the latest version.",
                        &res.text,
                    );
                } else if res.success {
                    let dialog = adw::AlertDialog::builder()
                        .heading("Update Complete")
                        .body("macKali has been updated while preserving your settings. Restart macKali Settings to load the updated app, and log out and back in to reload GNOME Shell.")
                        .build();
                    let trimmed = res.text.trim();
                    if !trimmed.is_empty() {
                        let view = gtk::TextView::builder()
                            .editable(false)
                            .cursor_visible(false)
                            .monospace(true)
                            .wrap_mode(gtk::WrapMode::WordChar)
                            .top_margin(8)
                            .bottom_margin(8)
                            .left_margin(8)
                            .right_margin(8)
                            .build();
                        view.buffer().set_text(trimmed);
                        let scroll = gtk::ScrolledWindow::builder()
                            .child(&view)
                            .min_content_height(140)
                            .max_content_height(260)
                            .min_content_width(400)
                            .has_frame(true)
                            .build();
                        let expander = gtk::Expander::builder()
                            .label("Details")
                            .child(&scroll)
                            .expanded(false)
                            .build();
                        dialog.set_extra_child(Some(&expander));
                    }
                    dialog.add_response("later", "Later");
                    dialog.add_response("restart", "Restart Settings");
                    dialog.set_response_appearance("restart", adw::ResponseAppearance::Suggested);
                    dialog.set_default_response(Some("restart"));
                    dialog.set_close_response("later");
                    let btn_r = btn.clone();
                    dialog.connect_response(None, move |_, resp| {
                        if resp == "restart" && desktop::relaunch_settings_general().is_ok() {
                            if let Some(win) = btn_r
                                .root()
                                .and_then(|r| r.downcast::<gtk::Window>().ok())
                            {
                                win.close();
                            }
                        }
                    });
                    dialog.present(Some(&btn));
                } else {
                    show_result_details(
                        &btn,
                        "Update Failed",
                        "Could not complete the update.",
                        &res.text,
                    );
                }
            });
        });
    } else {
        self_upd_btn.set_sensitive(false);
    }
    self_upd_row.add_suffix(&whats_new_btn);
    self_upd_row.add_suffix(&self_upd_btn);
    maint.add(&self_upd_row);

    let doctor_row = adw::ActionRow::builder()
        .title("macKali Doctor")
        .build();
    let diag_btn = gtk::Button::builder().label("Diagnose").valign(gtk::Align::Center).build();
    let fix_btn = gtk::Button::builder()
        .label("Auto-Fix")
        .valign(gtk::Align::Center)
        .css_classes(["suggested-action"])
        .build();
    if let Some(doc_script) = desktop::find_script("scripts/doctor.sh") {
        let s1 = doc_script.clone();
        let fix_c = fix_btn.clone();
        diag_btn.connect_clicked(move |btn| {
            btn.set_sensitive(false);
            btn.set_label("Diagnosing…");
            fix_c.set_sensitive(false);
            let btn = btn.clone();
            let fix_d = fix_c.clone();
            desktop::run_script_async(s1.clone(), vec![], vec![], move |res| {
                btn.set_label("Diagnose");
                btn.set_sensitive(true);
                fix_d.set_sensitive(true);
                show_result_details(&btn, "macKali Doctor", "Diagnostic check complete.", &res.text);
            });
        });
        let diag_c = diag_btn.clone();
        fix_btn.connect_clicked(move |btn| {
            btn.set_sensitive(false);
            btn.set_label("Fixing…");
            diag_c.set_sensitive(false);
            let btn = btn.clone();
            let diag_d = diag_c.clone();
            desktop::run_script_async(doc_script.clone(), vec!["--fix".to_string()], vec![], move |res| {
                btn.set_label("Auto-Fix");
                btn.set_sensitive(true);
                diag_d.set_sensitive(true);
                show_result_details(&btn, "macKali Doctor — Auto-Fix", "Automatic repair finished.", &res.text);
            });
        });
    } else {
        diag_btn.set_sensitive(false);
        fix_btn.set_sensitive(false);
    }
    doctor_row.add_suffix(&diag_btn);
    doctor_row.add_suffix(&fix_btn);
    maint.add(&doctor_row);

    let backup_row = adw::ActionRow::builder().title("Backup desktop settings").build();
    let backup_btn = gtk::Button::builder().label("Backup").valign(gtk::Align::Center).build();
    if let Some(script) = desktop::find_script("scripts/backup.sh") {
        backup_btn.connect_clicked(move |btn| {
            btn.set_sensitive(false);
            btn.set_label("Backing up…");
            let btn = btn.clone();
            desktop::run_script_async(script.clone(), vec![], vec![], move |res| {
                btn.set_label("Backup");
                btn.set_sensitive(true);
                show_result_impl(
                    &btn,
                    if res.success { "Backup Created" } else { "Backup Failed" },
                    if res.success {
                        "Your desktop settings have been backed up."
                    } else {
                        "Could not create a desktop backup."
                    },
                    &res.text,
                    !res.success,
                );
            });
        });
    } else {
        backup_btn.set_sensitive(false);
    }
    backup_row.add_suffix(&backup_btn);
    maint.add(&backup_row);

    let restore_row = adw::ActionRow::builder().title("Restore latest backup").build();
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
                    btn_c.set_label("Restoring…");
                    let btn_d = btn_c.clone();
                    desktop::run_script_async(script.clone(), vec![], vec![], move |res| {
                        btn_d.set_label("Restore");
                        btn_d.set_sensitive(true);
                        show_result_impl(
                            &btn_d,
                            if res.success { "Backup Restored" } else { "Restore Failed" },
                            if res.success {
                                "Your desktop settings have been restored from the latest backup."
                            } else {
                                "Could not restore the latest backup."
                            },
                            &res.text,
                            !res.success,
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

    let uninstall_row = adw::ActionRow::builder().title("Uninstall macKali").build();
    let uninstall_btn = gtk::Button::builder()
        .label("Uninstall")
        .valign(gtk::Align::Center)
        .css_classes(["destructive-action"])
        .build();
    if let Some(script) = desktop::find_script("scripts/uninstall.sh") {
        uninstall_btn.connect_clicked(move |btn| {
            let dialog = adw::AlertDialog::builder()
                .heading("Uninstall macKali?")
                .body("macKali themes, extensions, Dynamic Island and mackalid will be removed, and your original desktop settings will be restored. Your personal files are never touched.")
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
                    btn_c.set_label("Uninstalling…");
                    let btn_d = btn_c.clone();
                    let env_vars = if glib::find_program_in_path("pkexec").is_some() {
                        vec![("MACKALI_SUDO".to_string(), "pkexec".to_string())]
                    } else {
                        vec![]
                    };
                    desktop::run_script_async(
                        script.clone(),
                        vec!["--yes".to_string()],
                        env_vars,
                        move |res| {
                            btn_d.set_label("Uninstall");
                            btn_d.set_sensitive(true);
                            show_result_impl(
                                &btn_d,
                                if res.success { "macKali Uninstalled" } else { "Uninstall Finished with Warnings" },
                                if res.success {
                                    "macKali has been removed and your desktop settings were restored."
                                } else {
                                    "Uninstall finished with warnings."
                                },
                                &res.text,
                                !res.success,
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
