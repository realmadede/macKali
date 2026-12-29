//! mackali-settings: the macKali Settings app (GTK4 + libadwaita).
//!
//! A small "System Settings" style window for the parts macKali adds: light/dark, theme family,
//! GTK4 theming, Liquid Glass, menu bar, Dynamic Island, dock, animations, fonts & sounds,
//! login screen, and maintenance. Switches write the GSettings keys directly so changes apply live.

mod desktop;
mod ext;
mod pages;
mod search;

use std::rc::Rc;

use adw::prelude::*;
use gtk::{gio, glib};

const APP_ID: &str = "io.github.realmadede.macKali.Settings";

fn main() -> glib::ExitCode {
    let app = adw::Application::builder()
        .application_id(APP_ID)
        .flags(gio::ApplicationFlags::HANDLES_COMMAND_LINE)
        .build();

    // App-level New Window action (Ctrl+N and dock / desktop action)
    let new_win = gio::SimpleAction::new("new-window", None);
    {
        let app_weak = app.downgrade();
        new_win.connect_activate(move |_, _| {
            if let Some(app) = app_weak.upgrade() {
                build_ui(&app, None);
            }
        });
    }
    app.add_action(&new_win);
    app.set_accels_for_action("app.new-window", &["<Primary>n"]);

    app.connect_activate(|app| {
        if let Some(window) = app.active_window() {
            window.present();
        } else {
            build_ui(app, None);
        }
    });

    app.connect_command_line(|app, cmdline| {
        let args = cmdline.arguments();
        let mut new_window = false;
        let mut page: Option<String> = None;
        let mut i = 1;
        while i < args.len() {
            let arg = args[i].to_string_lossy();
            if arg == "--new-window" || arg == "-n" {
                new_window = true;
            } else if arg == "--page" {
                if let Some(next) = args.get(i + 1) {
                    page = Some(next.to_string_lossy().into_owned());
                    i += 1;
                }
            }
            i += 1;
        }

        if new_window || app.active_window().is_none() {
            build_ui(app, page.as_deref());
        } else if let Some(window) = app.active_window() {
            if let Some(ref name) = page {
                select_page_in_window(&window, name);
            }
            window.present();
        }
        0.into()
    });

    app.run()
}

fn select_page_in_window(window: &gtk::Window, name: &str) {
    // AdwApplicationWindow::set_content wraps the split view in an internal bin, so use .content()
    let split = window
        .downcast_ref::<adw::ApplicationWindow>()
        .and_then(|w| w.content())
        .and_downcast::<adw::NavigationSplitView>();
    if let Some(split) = split {
        if let Some(sidebar_page) = split.sidebar() {
            if let Some(tv) = sidebar_page.child().and_downcast::<adw::ToolbarView>() {
                if let Some(sb_stack) = tv.content().and_downcast::<gtk::Stack>() {
                    if let Some(scroll) = sb_stack
                        .child_by_name("pages")
                        .and_downcast::<gtk::ScrolledWindow>()
                    {
                        if let Some(vp) = scroll.child().and_downcast::<gtk::Viewport>() {
                            if let Some(sidebar) = vp.child().and_downcast::<gtk::ListBox>() {
                                let mut i = 0;
                                while let Some(row) = sidebar.row_at_index(i) {
                                    if row.widget_name().eq_ignore_ascii_case(name) {
                                        sidebar.select_row(Some(&row));
                                        break;
                                    }
                                    i += 1;
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

fn install_css() {
    static INSTALLED: std::sync::Once = std::sync::Once::new();
    INSTALLED.call_once(|| {
        let provider = gtk::CssProvider::new();
        provider.load_from_data(
            "
            .mackali-wall-card {
                padding: 6px;
                border-radius: 12px;
                border: 2px solid transparent;
                background: transparent;
            }
            .mackali-wall-card:hover {
                background: alpha(@window_fg_color, 0.06);
            }
            .mackali-wall-card.mackali-wall-active {
                border-color: @accent_bg_color;
                background: alpha(@accent_bg_color, 0.12);
            }
            .mackali-wall-preview {
                border-radius: 8px;
            }
            button.mackali-accent-btn,
            button.mackali-accent-btn:hover,
            button.mackali-accent-btn:active {
                min-width: 24px;
                min-height: 24px;
                padding: 0;
                margin: 0;
                border: none;
                border-radius: 999px;
                background: transparent;
                background-image: none;
                box-shadow: none;
            }
            ",
        );
        if let Some(display) = gtk::gdk::Display::default() {
            gtk::style_context_add_provider_for_display(
                &display,
                &provider,
                gtk::STYLE_PROVIDER_PRIORITY_USER + 1,
            );
        }
    });
}

fn build_ui(app: &adw::Application, requested_page: Option<&str>) {
    install_css();
    let paused_banner = adw::Banner::builder()
        .title("macKali is turned off")
        .button_label("Turn On")
        .revealed(desktop::mackali_is_paused())
        .build();
    let pages = pages::all(&paused_banner);
    let search_engine = Rc::new(pages::build_search_index(&pages));
    let stack = gtk::Stack::builder().transition_type(gtk::StackTransitionType::Crossfade).build();
    let sidebar = gtk::ListBox::builder().css_classes(["navigation-sidebar"]).build();

    for page in &pages {
        stack.add_named(&page.widget, Some(page.title));
        let row_box = gtk::Box::builder().spacing(12).margin_top(6).margin_bottom(6).margin_start(6).build();
        let img = gtk::Image::builder()
            .icon_name(page.icon)
            .valign(gtk::Align::Center)
            .build();
        let lbl = gtk::Label::builder()
            .label(page.title)
            .xalign(0.0)
            .valign(gtk::Align::Center)
            .build();
        row_box.append(&img);
        row_box.append(&lbl);
        let row = gtk::ListBoxRow::builder().child(&row_box).name(page.title).build();
        sidebar.append(&row);
    }

    let search_entry = gtk::SearchEntry::builder()
        .placeholder_text("Search")
        .hexpand(true)
        .margin_start(10)
        .margin_end(10)
        .margin_top(4)
        .margin_bottom(8)
        .build();

    let results_list = gtk::ListBox::builder()
        .css_classes(["navigation-sidebar"])
        .selection_mode(gtk::SelectionMode::None)
        .build();
    let empty_results = adw::StatusPage::builder()
        .icon_name("system-search-symbolic")
        .title("No Results")
        .build();
    empty_results.add_css_class("compact");

    let sidebar_stack = gtk::Stack::builder()
        .transition_type(gtk::StackTransitionType::Crossfade)
        .build();
    sidebar_stack.add_named(
        &gtk::ScrolledWindow::builder().child(&sidebar).vexpand(true).build(),
        Some("pages"),
    );
    sidebar_stack.add_named(
        &gtk::ScrolledWindow::builder().child(&results_list).vexpand(true).build(),
        Some("results"),
    );
    sidebar_stack.add_named(&empty_results, Some("empty"));

    let sidebar_view = adw::ToolbarView::new();
    sidebar_view.add_top_bar(&adw::HeaderBar::new());
    sidebar_view.add_top_bar(&search_entry);
    sidebar_view.set_content(Some(&sidebar_stack));
    let sidebar_page = adw::NavigationPage::new(&sidebar_view, "macKali");

    let content_view = adw::ToolbarView::new();
    content_view.add_top_bar(&adw::HeaderBar::new());
    content_view.add_top_bar(&paused_banner);
    content_view.set_content(Some(&stack));
    let content_page = adw::NavigationPage::new(&content_view, pages[0].title);

    let split = adw::NavigationSplitView::builder()
        .sidebar(&sidebar_page)
        .content(&content_page)
        .min_sidebar_width(220.0)
        .build();

    let window = adw::ApplicationWindow::builder()
        .application(app)
        .title("macKali Settings")
        .default_width(900)
        .default_height(660)
        .width_request(360)
        .height_request(300)
        .content(&split)
        .build();

    // Ctrl+F focuses the search bar from anywhere in the window
    let key_ctrl = gtk::EventControllerKey::new();
    {
        let search_c = search_entry.clone();
        key_ctrl.connect_key_pressed(move |_, key, _, mods| {
            if mods.contains(gtk::gdk::ModifierType::CONTROL_MASK)
                && (key == gtk::gdk::Key::f || key == gtk::gdk::Key::F)
            {
                search_c.grab_focus();
                return glib::Propagation::Stop;
            }
            if key == gtk::gdk::Key::Escape && !search_c.text().is_empty() {
                search_c.set_text("");
                return glib::Propagation::Stop;
            }
            glib::Propagation::Proceed
        });
    }
    window.add_controller(key_ctrl);

    // Narrow windows show one pane at a time, like the phone layout of GNOME Settings
    let narrow = adw::Breakpoint::new(adw::BreakpointCondition::new_length(
        adw::BreakpointConditionLengthType::MaxWidth,
        600.0,
        adw::LengthUnit::Sp,
    ));
    narrow.add_setter(&split, "collapsed", Some(&true.to_value()));
    window.add_breakpoint(narrow);

    {
        let stack = stack.clone();
        let content_page = content_page.clone();
        let split = split.clone();
        sidebar.connect_row_selected(move |_, row| {
            let Some(row) = row else { return };
            let name = row.widget_name();
            stack.set_visible_child_name(&name);
            content_page.set_title(&name);
            split.set_show_content(true);
        });
    }
    sidebar.select_row(sidebar.row_at_index(0).as_ref());

    // Live ranked DSA search (Trie prefix + Damerau-Levenshtein typo tolerance + subsequence)
    {
        let engine = search_engine.clone();
        let results_list_c = results_list.clone();
        let sidebar_stack_c = sidebar_stack.clone();
        search_entry.connect_search_changed(move |entry| {
            let query = entry.text();
            while let Some(child) = results_list_c.first_child() {
                results_list_c.remove(&child);
            }
            if query.trim().is_empty() {
                sidebar_stack_c.set_visible_child_name("pages");
                return;
            }
            let hits = engine.search(&query);
            if hits.is_empty() {
                sidebar_stack_c.set_visible_child_name("empty");
                return;
            }
            for hit in hits.into_iter().take(25) {
                let vbox = gtk::Box::builder()
                    .orientation(gtk::Orientation::Vertical)
                    .spacing(2)
                    .margin_top(6)
                    .margin_bottom(6)
                    .margin_start(6)
                    .margin_end(6)
                    .build();
                let title_lbl = gtk::Label::builder()
                    .label(&hit.title)
                    .xalign(0.0)
                    .ellipsize(gtk::pango::EllipsizeMode::End)
                    .build();
                let meta_text = if hit.group == hit.page {
                    hit.page.clone()
                } else {
                    format!("{} · {}", hit.page, hit.group)
                };
                let meta_lbl = gtk::Label::builder()
                    .label(&meta_text)
                    .xalign(0.0)
                    .ellipsize(gtk::pango::EllipsizeMode::End)
                    .css_classes(["caption", "dim-label"])
                    .build();
                vbox.append(&title_lbl);
                vbox.append(&meta_lbl);
                let row = gtk::ListBoxRow::builder()
                    .child(&vbox)
                    .name(hit.id.to_string())
                    .build();
                results_list_c.append(&row);
            }
            sidebar_stack_c.set_visible_child_name("results");
        });
    }

    let navigate_to_hit = {
        let engine = search_engine.clone();
        let sidebar_c = sidebar.clone();
        let stack_c = stack.clone();
        let content_page_c = content_page.clone();
        let split_c = split.clone();
        Rc::new(move |hit_id: usize| {
            let Some(item) = engine.item(hit_id) else { return };
            let target_page = item.page.clone();
            let mut i = 0;
            while let Some(r) = sidebar_c.row_at_index(i) {
                if r.widget_name() == target_page.as_str() {
                    sidebar_c.select_row(Some(&r));
                    break;
                }
                i += 1;
            }
            stack_c.set_visible_child_name(&target_page);
            content_page_c.set_title(&target_page);
            split_c.set_show_content(true);
            let eng_c = engine.clone();
            glib::idle_add_local_once(move || {
                eng_c.focus_hit(hit_id);
            });
        })
    };

    {
        let nav = navigate_to_hit.clone();
        results_list.connect_row_activated(move |_, row| {
            if let Ok(id) = row.widget_name().parse::<usize>() {
                nav(id);
            }
        });
    }

    {
        let nav = navigate_to_hit.clone();
        let engine = search_engine.clone();
        search_entry.connect_activate(move |entry| {
            if let Some(first) = engine.search(&entry.text()).first() {
                nav(first.id);
            }
        });
    }

    if let Some(name) = requested_page {
        let mut i = 0;
        while let Some(row) = sidebar.row_at_index(i) {
            if row.widget_name().eq_ignore_ascii_case(name) {
                sidebar.select_row(Some(&row));
            }
            i += 1;
        }
    }

    window.present();
}
