//! mackali-settings: the macKali Settings app (GTK4 + libadwaita).
//!
//! A small "System Settings" style window for the parts macKali adds: light/dark and Liquid Glass,
//! the menu bar, the Dynamic Island, the dock and window animations. Every switch writes the same
//! GSettings keys the extensions read, so changes apply live, without logging out.

mod desktop;
mod ext;
mod pages;

use adw::prelude::*;
use gtk::glib;

const APP_ID: &str = "io.github.realmadede.macKali.Settings";

fn main() -> glib::ExitCode {
    // --page NAME is ours; GApplication would reject it, so it is taken out first
    let mut args: Vec<String> = std::env::args().collect();
    let page = args.iter().position(|a| a == "--page").map(|pos| {
        let name = args.get(pos + 1).cloned();
        args.drain(pos..(pos + 2).min(args.len()));
        name
    });
    let page = page.flatten();

    let app = adw::Application::builder().application_id(APP_ID).build();
    app.connect_activate(move |app| build_ui(app, page.as_deref()));
    app.run_with_args(&args)
}

fn build_ui(app: &adw::Application, requested_page: Option<&str>) {
    // Re-activation (second launch) just raises the existing window
    if let Some(window) = app.active_window() {
        window.present();
        return;
    }

    let pages = pages::all();
    let stack = gtk::Stack::builder().transition_type(gtk::StackTransitionType::Crossfade).build();
    let sidebar = gtk::ListBox::builder().css_classes(["navigation-sidebar"]).build();

    for page in &pages {
        stack.add_named(&page.widget, Some(page.title));
        let row_box = gtk::Box::builder().spacing(12).margin_top(6).margin_bottom(6).margin_start(6).build();
        row_box.append(&gtk::Image::from_icon_name(page.icon));
        row_box.append(&gtk::Label::builder().label(page.title).xalign(0.0).build());
        let row = gtk::ListBoxRow::builder().child(&row_box).name(page.title).build();
        sidebar.append(&row);
    }

    let sidebar_view = adw::ToolbarView::new();
    sidebar_view.add_top_bar(&adw::HeaderBar::new());
    sidebar_view.set_content(Some(&gtk::ScrolledWindow::builder().child(&sidebar).vexpand(true).build()));
    let sidebar_page = adw::NavigationPage::new(&sidebar_view, "macKali");

    let content_view = adw::ToolbarView::new();
    content_view.add_top_bar(&adw::HeaderBar::new());
    content_view.set_content(Some(&stack));
    let content_page = adw::NavigationPage::new(&content_view, pages[0].title);

    let split = adw::NavigationSplitView::builder()
        .sidebar(&sidebar_page)
        .content(&content_page)
        .min_sidebar_width(200.0)
        .build();

    let window = adw::ApplicationWindow::builder()
        .application(app)
        .title("macKali Settings")
        .default_width(860)
        .default_height(640)
        .width_request(360)
        .height_request(300)
        .content(&split)
        .build();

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

    // A page can be opened directly, e.g. from a terminal or shortcut: mackali-settings --page "Dynamic Island"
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
