//! macKali Notes — 100% offline, zero-telemetry macOS-inspired Notes app
//! built with GTK4 + libadwaita. Stores plain Markdown files under
//! ~/.local/share/macKali/notes/ (0700 dir, 0600 files).

mod store;

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::time::Duration;

use adw::prelude::*;
use gtk::gio;
use gtk::glib;

use store::{
    all_folders, create_note, delete_note_permanently, ensure_notes_dir, format_relative_time,
    list_notes, now_unix, save_note, sort_notes, Note,
};

const APP_ID: &str = "io.github.realmadede.macKali.Notes";

const NOTES_CSS: &str = r#"
@define-color accent_bg_color #e5a50a;
@define-color accent_fg_color #1c1c1e;
@define-color accent_color #f5b800;

.notes-sidebar {
    padding: 6px;
}

.notes-sidebar row {
    border-radius: 8px;
    padding: 7px 10px;
    margin: 1px 0;
}

.notes-section-label {
    font-size: 11px;
    font-weight: 700;
    opacity: 0.56;
    margin: 10px 10px 4px 10px;
}

.notes-list {
    padding: 6px;
}

.notes-list row {
    border-radius: 10px;
    padding: 9px 11px;
    margin: 2px 0;
}

.notes-list-title {
    font-weight: 700;
    font-size: 13.5px;
}

.notes-list-meta {
    font-size: 11.5px;
    opacity: 0.65;
}

.notes-list-snippet {
    font-size: 12px;
    opacity: 0.72;
}

.notes-pin-icon {
    color: #f5b800;
}

.notes-editor-wrap {
    padding: 16px 26px 24px 26px;
}

.notes-meta-bar {
    font-size: 11.5px;
    opacity: 0.58;
    margin-bottom: 10px;
}

.notes-title-entry {
    font-size: 22px;
    font-weight: 700;
    background: transparent;
    border: none;
    box-shadow: none;
    padding: 4px 0 8px 0;
}

.notes-title-entry:focus {
    outline: none;
    box-shadow: none;
}

.notes-body-view {
    font-size: 14.5px;
    background: transparent;
}

.notes-body-view text {
    background: transparent;
}

.notes-toolbar-accent {
    color: #f5b800;
}

.notes-empty-title {
    font-size: 18px;
    font-weight: 700;
    opacity: 0.65;
}

.notes-empty-sub {
    font-size: 13px;
    opacity: 0.50;
}
"#;

#[derive(Clone, Debug, PartialEq, Eq)]
enum Filter {
    All,
    Pinned,
    Checklists,
    Trash,
    Folder(String),
}

struct AppState {
    notes: Vec<Note>,
    filter: Filter,
    search: String,
    selected_file: Option<String>,
    loading_editor: bool,
    save_source: Option<glib::SourceId>,
    custom_folders: Vec<String>,
    suppress_monitor_until: i64,
}

#[derive(Clone)]
struct Ui {
    window: adw::ApplicationWindow,
    sidebar_list: gtk::ListBox,
    notes_list: gtk::ListBox,
    search_entry: gtk::SearchEntry,
    editor_stack: gtk::Stack,
    title_entry: gtk::Entry,
    body_view: gtk::TextView,
    meta_label: gtk::Label,
    pin_btn: gtk::ToggleButton,
    folder_drop: gtk::DropDown,
    trash_btn: gtk::Button,
    restore_btn: gtk::Button,
    checklist_btn: gtk::Button,
    code_btn: gtk::Button,
    state: Rc<RefCell<AppState>>,
    updating_folder_drop: Rc<Cell<bool>>,
    _monitor: Rc<RefCell<Option<gio::FileMonitor>>>,
}

fn main() -> glib::ExitCode {
    let app = adw::Application::builder()
        .application_id(APP_ID)
        .flags(gio::ApplicationFlags::HANDLES_COMMAND_LINE)
        .build();

    let ui_slot: Rc<RefCell<Option<Ui>>> = Rc::new(RefCell::new(None));

    app.connect_startup(|_| {
        let provider = gtk::CssProvider::new();
        provider.load_from_data(NOTES_CSS);
        if let Some(display) = gtk::gdk::Display::default() {
            gtk::style_context_add_provider_for_display(
                &display,
                &provider,
                gtk::STYLE_PROVIDER_PRIORITY_APPLICATION,
            );
        }
    });

    let ui_slot_cmd = ui_slot.clone();
    app.connect_command_line(move |app, cmd| {
        let args: Vec<String> = cmd
            .arguments()
            .into_iter()
            .skip(1)
            .map(|s| s.to_string_lossy().to_string())
            .collect();

        let mut want_new = false;
        let mut want_open: Option<String> = None;
        let mut i = 0;
        while i < args.len() {
            match args[i].as_str() {
                "--new" => want_new = true,
                "--open" if i + 1 < args.len() => {
                    want_open = Some(args[i + 1].clone());
                    i += 1;
                }
                arg if arg.ends_with(".md") => want_open = Some(arg.to_string()),
                _ => {}
            }
            i += 1;
        }

        let ui = {
            let mut slot = ui_slot_cmd.borrow_mut();
            if slot.is_none() {
                let built = build_ui(app);
                *slot = Some(built);
            }
            slot.as_ref().unwrap().clone()
        };

        ui.window.present();
        if want_new {
            ui.create_and_select_note();
        } else if let Some(target) = want_open {
            let decoded = decode_file_uri(&target);
            let fname = std::path::Path::new(&decoded)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or(decoded);
            ui.reload_from_disk(Some(fname));
        }
        0.into()
    });

    app.run()
}

fn build_ui(app: &adw::Application) -> Ui {
    let _ = ensure_notes_dir();
    let notes = list_notes();
    let initial_selected = notes.iter().find(|n| !n.trashed).map(|n| n.file_name.clone());

    let state = Rc::new(RefCell::new(AppState {
        notes,
        filter: Filter::All,
        search: String::new(),
        selected_file: initial_selected,
        loading_editor: false,
        save_source: None,
        custom_folders: Vec::new(),
        suppress_monitor_until: 0,
    }));

    let window = adw::ApplicationWindow::builder()
        .application(app)
        .title("Notes")
        .default_width(980)
        .default_height(640)
        .build();

    let header = adw::HeaderBar::new();

    let new_btn = gtk::Button::builder()
        .icon_name("document-new-symbolic")
        .tooltip_text("New Note (Ctrl+N)")
        .css_classes(["flat", "notes-toolbar-accent"])
        .build();
    let new_folder_btn = gtk::Button::builder()
        .icon_name("folder-new-symbolic")
        .tooltip_text("New Folder")
        .css_classes(["flat"])
        .build();
    header.pack_start(&new_btn);
    header.pack_start(&new_folder_btn);

    let pin_btn = gtk::ToggleButton::builder()
        .icon_name("view-pin-symbolic")
        .tooltip_text("Pin Note")
        .css_classes(["flat"])
        .build();
    let checklist_btn = gtk::Button::builder()
        .icon_name("checkbox-checked-symbolic")
        .tooltip_text("Toggle / Insert Checklist (- [ ])")
        .css_classes(["flat"])
        .build();
    let code_btn = gtk::Button::builder()
        .icon_name("utilities-terminal-symbolic")
        .tooltip_text("Insert Code Block")
        .css_classes(["flat"])
        .build();
    let folder_drop = gtk::DropDown::from_strings(&["General"]);
    folder_drop.set_tooltip_text(Some("Move to folder"));
    let restore_btn = gtk::Button::builder()
        .label("Restore")
        .visible(false)
        .css_classes(["suggested-action"])
        .build();
    let trash_btn = gtk::Button::builder()
        .icon_name("user-trash-symbolic")
        .tooltip_text("Move to Recently Deleted")
        .css_classes(["flat"])
        .build();

    header.pack_end(&trash_btn);
    header.pack_end(&restore_btn);
    header.pack_end(&folder_drop);
    header.pack_end(&code_btn);
    header.pack_end(&checklist_btn);
    header.pack_end(&pin_btn);

    // Left pane: folders & smart filters
    let sidebar_list = gtk::ListBox::builder()
        .selection_mode(gtk::SelectionMode::Single)
        .css_classes(["navigation-sidebar", "notes-sidebar"])
        .build();
    let sidebar_scroll = gtk::ScrolledWindow::builder()
        .hscrollbar_policy(gtk::PolicyType::Never)
        .min_content_width(180)
        .child(&sidebar_list)
        .build();

    // Middle pane: search + notes list
    let search_entry = gtk::SearchEntry::builder()
        .placeholder_text("Search notes…")
        .margin_top(8)
        .margin_bottom(4)
        .margin_start(8)
        .margin_end(8)
        .build();
    let notes_list = gtk::ListBox::builder()
        .selection_mode(gtk::SelectionMode::Single)
        .css_classes(["navigation-sidebar", "notes-list"])
        .build();
    let notes_scroll = gtk::ScrolledWindow::builder()
        .hscrollbar_policy(gtk::PolicyType::Never)
        .vexpand(true)
        .min_content_width(235)
        .child(&notes_list)
        .build();
    let middle_box = gtk::Box::new(gtk::Orientation::Vertical, 0);
    middle_box.append(&search_entry);
    middle_box.append(&notes_scroll);

    // Right pane: editor or empty state
    let meta_label = gtk::Label::builder()
        .halign(gtk::Align::Center)
        .css_classes(["notes-meta-bar"])
        .build();
    let title_entry = gtk::Entry::builder()
        .placeholder_text("Title")
        .css_classes(["notes-title-entry"])
        .build();
    let body_view = gtk::TextView::builder()
        .wrap_mode(gtk::WrapMode::WordChar)
        .vexpand(true)
        .hexpand(true)
        .top_margin(4)
        .bottom_margin(24)
        .css_classes(["notes-body-view"])
        .build();
    let body_scroll = gtk::ScrolledWindow::builder()
        .hscrollbar_policy(gtk::PolicyType::Never)
        .vexpand(true)
        .child(&body_view)
        .build();

    let editor_box = gtk::Box::builder()
        .orientation(gtk::Orientation::Vertical)
        .css_classes(["notes-editor-wrap"])
        .build();
    editor_box.append(&meta_label);
    editor_box.append(&title_entry);
    editor_box.append(&body_scroll);

    let empty_box = gtk::Box::builder()
        .orientation(gtk::Orientation::Vertical)
        .valign(gtk::Align::Center)
        .halign(gtk::Align::Center)
        .spacing(8)
        .build();
    let empty_title = gtk::Label::builder()
        .label("No Note Selected")
        .css_classes(["notes-empty-title"])
        .build();
    let empty_sub = gtk::Label::builder()
        .label("Click + or press Ctrl+N to create an offline Markdown note")
        .css_classes(["notes-empty-sub"])
        .build();
    empty_box.append(&empty_title);
    empty_box.append(&empty_sub);

    let editor_stack = gtk::Stack::new();
    editor_stack.add_named(&editor_box, Some("editor"));
    editor_stack.add_named(&empty_box, Some("empty"));

    let right_paned = gtk::Paned::builder()
        .orientation(gtk::Orientation::Horizontal)
        .start_child(&middle_box)
        .end_child(&editor_stack)
        .position(250)
        .resize_start_child(false)
        .shrink_start_child(false)
        .shrink_end_child(false)
        .build();

    let outer_paned = gtk::Paned::builder()
        .orientation(gtk::Orientation::Horizontal)
        .start_child(&sidebar_scroll)
        .end_child(&right_paned)
        .position(195)
        .resize_start_child(false)
        .shrink_start_child(false)
        .shrink_end_child(false)
        .build();

    let root = adw::ToolbarView::new();
    root.add_top_bar(&header);
    root.set_content(Some(&outer_paned));
    window.set_content(Some(&root));

    let ui = Ui {
        window: window.clone(),
        sidebar_list,
        notes_list,
        search_entry,
        editor_stack,
        title_entry,
        body_view,
        meta_label,
        pin_btn,
        folder_drop,
        trash_btn,
        restore_btn,
        checklist_btn,
        code_btn,
        state,
        updating_folder_drop: Rc::new(Cell::new(false)),
        _monitor: Rc::new(RefCell::new(None)),
    };

    // Wire actions
    {
        let u = ui.clone();
        new_btn.connect_clicked(move |_| u.create_and_select_note());
    }
    {
        let u = ui.clone();
        new_folder_btn.connect_clicked(move |_| u.prompt_new_folder());
    }
    {
        let u = ui.clone();
        ui.search_entry.connect_search_changed(move |entry| {
            u.state.borrow_mut().search = entry.text().to_string();
            u.refresh_notes_list();
        });
    }
    {
        let u = ui.clone();
        ui.sidebar_list.connect_row_selected(move |_, row| {
            let Some(row) = row else { return };
            let key = row.widget_name();
            let filter = match key.as_str() {
                "filter:all" => Filter::All,
                "filter:pinned" => Filter::Pinned,
                "filter:checklists" => Filter::Checklists,
                "filter:trash" => Filter::Trash,
                other => {
                    if let Some(f) = other.strip_prefix("folder:") {
                        Filter::Folder(f.to_string())
                    } else {
                        return;
                    }
                }
            };
            {
                let mut st = u.state.borrow_mut();
                if st.filter == filter {
                    return;
                }
                st.filter = filter;
            }
            u.flush_pending_save();
            u.refresh_notes_list();
            u.ensure_valid_selection();
            u.load_selected_into_editor();
        });
    }
    {
        let u = ui.clone();
        ui.notes_list.connect_row_selected(move |_, row| {
            let Some(row) = row else { return };
            let fname = row.widget_name().to_string();
            if fname.is_empty() {
                return;
            }
            let changed = {
                let st = u.state.borrow();
                st.selected_file.as_deref() != Some(fname.as_str())
            };
            if !changed {
                return;
            }
            u.flush_pending_save();
            u.state.borrow_mut().selected_file = Some(fname);
            u.load_selected_into_editor();
        });
    }
    {
        let u = ui.clone();
        ui.title_entry.connect_changed(move |_| u.schedule_save());
    }
    {
        let u = ui.clone();
        ui.body_view.buffer().connect_changed(move |_| u.schedule_save());
    }
    {
        let u = ui.clone();
        ui.pin_btn.connect_toggled(move |btn| {
            if u.state.borrow().loading_editor {
                return;
            }
            let pinned = btn.is_active();
            u.mutate_selected(|n| {
                n.pinned = pinned;
                n.updated = now_unix();
            });
        });
    }
    {
        let u = ui.clone();
        ui.folder_drop.connect_selected_notify(move |dd| {
            if u.updating_folder_drop.get() || u.state.borrow().loading_editor {
                return;
            }
            if let Some(obj) = dd.selected_item() {
                if let Ok(so) = obj.downcast::<gtk::StringObject>() {
                    let chosen = so.string().to_string();
                    u.mutate_selected(|n| {
                        n.folder = chosen.clone();
                        n.updated = now_unix();
                    });
                }
            }
        });
    }
    {
        let u = ui.clone();
        ui.checklist_btn.connect_clicked(move |_| u.toggle_checklist_at_cursor());
    }
    {
        let u = ui.clone();
        ui.code_btn.connect_clicked(move |_| u.insert_code_block());
    }
    {
        let u = ui.clone();
        ui.trash_btn.connect_clicked(move |_| u.trash_or_delete_selected());
    }
    {
        let u = ui.clone();
        ui.restore_btn.connect_clicked(move |_| {
            u.mutate_selected(|n| {
                n.trashed = false;
                n.updated = now_unix();
            });
        });
    }

    // Keyboard shortcuts: Ctrl+N (New Note), Ctrl+F (Search)
    let key_ctrl = gtk::EventControllerKey::new();
    {
        let u = ui.clone();
        key_ctrl.connect_key_pressed(move |_, key, _, mods| {
            if mods.contains(gtk::gdk::ModifierType::CONTROL_MASK) {
                match key {
                    gtk::gdk::Key::n | gtk::gdk::Key::N => {
                        u.create_and_select_note();
                        return glib::Propagation::Stop;
                    }
                    gtk::gdk::Key::f | gtk::gdk::Key::F => {
                        u.search_entry.grab_focus();
                        return glib::Propagation::Stop;
                    }
                    _ => {}
                }
            }
            glib::Propagation::Proceed
        });
    }
    window.add_controller(key_ctrl);

    // Flush unsaved edits cleanly on close
    {
        let u = ui.clone();
        window.connect_close_request(move |_| {
            u.flush_pending_save();
            glib::Propagation::Proceed
        });
    }

    // Watch ~/.local/share/macKali/notes/ so desktop widget checkbox toggles sync live
    let dir_file = gio::File::for_path(store::notes_dir());
    if let Ok(mon) = dir_file.monitor_directory(gio::FileMonitorFlags::NONE, gio::Cancellable::NONE)
    {
        let u = ui.clone();
        mon.connect_changed(move |_, file, _, ev| {
            let is_md = file
                .basename()
                .and_then(|b| b.to_str().map(|s| s.ends_with(".md") && !s.starts_with('.')))
                .unwrap_or(false);
            if !is_md {
                return;
            }
            if matches!(
                ev,
                gio::FileMonitorEvent::ChangesDoneHint
                    | gio::FileMonitorEvent::Created
                    | gio::FileMonitorEvent::Deleted
                    | gio::FileMonitorEvent::MovedIn
                    | gio::FileMonitorEvent::MovedOut
            ) {
                let now = now_unix();
                if now <= u.state.borrow().suppress_monitor_until {
                    return;
                }
                let keep = u.state.borrow().selected_file.clone();
                u.reload_from_disk(keep);
            }
        });
        *ui._monitor.borrow_mut() = Some(mon);
    }

    ui.refresh_sidebar();
    ui.refresh_notes_list();
    ui.ensure_valid_selection();
    ui.load_selected_into_editor();
    ui
}

impl Ui {
    fn folders_list(&self) -> Vec<String> {
        let st = self.state.borrow();
        let mut folders = all_folders(&st.notes);
        for f in &st.custom_folders {
            if !folders.contains(f) {
                folders.push(f.clone());
            }
        }
        folders.sort();
        folders
    }

    fn reload_from_disk(&self, select_file: Option<String>) {
        let fresh = list_notes();
        {
            let mut st = self.state.borrow_mut();
            st.notes = fresh;
            if let Some(ref f) = select_file {
                if let Some(found) = st.notes.iter().find(|n| &n.file_name == f) {
                    if found.trashed {
                        st.filter = Filter::Trash;
                    } else if matches!(st.filter, Filter::Trash) {
                        st.filter = Filter::All;
                    }
                    st.selected_file = Some(f.clone());
                }
            }
        }
        self.refresh_sidebar();
        self.refresh_notes_list();
        self.ensure_valid_selection();
        self.load_selected_into_editor();
    }

    fn create_and_select_note(&self) {
        self.flush_pending_save();
        let target_folder = {
            let st = self.state.borrow();
            match &st.filter {
                Filter::Folder(f) => f.clone(),
                _ => "General".to_string(),
            }
        };
        if let Ok(note) = create_note(&target_folder) {
            let fname = note.file_name.clone();
            {
                let mut st = self.state.borrow_mut();
                st.suppress_monitor_until = now_unix() + 1;
                if matches!(st.filter, Filter::Trash | Filter::Pinned | Filter::Checklists) {
                    st.filter = Filter::All;
                }
                st.notes.push(note);
                sort_notes(&mut st.notes);
                st.selected_file = Some(fname);
            }
            self.refresh_sidebar();
            self.refresh_notes_list();
            self.load_selected_into_editor();
            self.title_entry.grab_focus();
        }
    }

    fn prompt_new_folder(&self) {
        let dialog = adw::AlertDialog::builder()
            .heading("New Folder")
            .body("Choose a name for your offline folder.")
            .build();
        let entry = gtk::Entry::builder()
            .placeholder_text("e.g. Kali Recon, Work, Ideas")
            .activates_default(true)
            .build();
        dialog.set_extra_child(Some(&entry));
        dialog.add_response("cancel", "Cancel");
        dialog.add_response("create", "Create");
        dialog.set_response_appearance("create", adw::ResponseAppearance::Suggested);
        dialog.set_default_response(Some("create"));

        let u = self.clone();
        let entry_c = entry.clone();
        dialog.connect_response(None, move |_, resp| {
            if resp == "create" {
                let name = entry_c.text().trim().replace(['\r', '\n'], " ");
                if !name.is_empty() {
                    {
                        let mut st = u.state.borrow_mut();
                        if !st.custom_folders.contains(&name) {
                            st.custom_folders.push(name.clone());
                        }
                        st.filter = Filter::Folder(name);
                    }
                    u.refresh_sidebar();
                    u.refresh_notes_list();
                    u.ensure_valid_selection();
                    u.load_selected_into_editor();
                }
            }
        });
        dialog.present(Some(&self.window));
    }

    fn refresh_sidebar(&self) {
        while let Some(child) = self.sidebar_list.first_child() {
            self.sidebar_list.remove(&child);
        }
        let folders = self.folders_list();
        let (all_c, pin_c, chk_c, trash_c, active_filter, folder_counts) = {
            let st = self.state.borrow();
            let active = st.notes.iter().filter(|n| !n.trashed).count();
            let pinned = st.notes.iter().filter(|n| !n.trashed && n.pinned).count();
            let chk = st
                .notes
                .iter()
                .filter(|n| !n.trashed && n.has_checklist())
                .count();
            let trash = st.notes.iter().filter(|n| n.trashed).count();
            let fc: Vec<(String, usize)> = folders
                .iter()
                .map(|f| {
                    let c = st
                        .notes
                        .iter()
                        .filter(|n| !n.trashed && n.folder == *f)
                        .count();
                    (f.clone(), c)
                })
                .collect();
            (active, pinned, chk, trash, st.filter.clone(), fc)
        };

        let add_item = |key: &str, icon: &str, label: &str, count: usize, select: bool| {
            let hbox = gtk::Box::new(gtk::Orientation::Horizontal, 8);
            let img = gtk::Image::from_icon_name(icon);
            let lbl = gtk::Label::builder()
                .label(label)
                .halign(gtk::Align::Start)
                .hexpand(true)
                .ellipsize(gtk::pango::EllipsizeMode::End)
                .build();
            let cnt = gtk::Label::builder()
                .label(count.to_string())
                .css_classes(["dim-label", "numeric"])
                .build();
            hbox.append(&img);
            hbox.append(&lbl);
            hbox.append(&cnt);
            let row = gtk::ListBoxRow::builder()
                .name(key)
                .child(&hbox)
                .build();
            self.sidebar_list.append(&row);
            if select {
                self.sidebar_list.select_row(Some(&row));
            }
        };

        add_item("filter:all", "folder-documents-symbolic", "All Notes", all_c, active_filter == Filter::All);
        add_item("filter:pinned", "view-pin-symbolic", "Pinned", pin_c, active_filter == Filter::Pinned);
        add_item("filter:checklists", "checkbox-checked-symbolic", "Checklists", chk_c, active_filter == Filter::Checklists);

        let heading = gtk::Label::builder()
            .label("FOLDERS")
            .halign(gtk::Align::Start)
            .css_classes(["notes-section-label"])
            .build();
        let heading_row = gtk::ListBoxRow::builder()
            .selectable(false)
            .activatable(false)
            .child(&heading)
            .build();
        self.sidebar_list.append(&heading_row);

        for (fname, count) in folder_counts {
            let selected = active_filter == Filter::Folder(fname.clone());
            add_item(&format!("folder:{fname}"), "folder-symbolic", &fname, count, selected);
        }

        add_item("filter:trash", "user-trash-symbolic", "Recently Deleted", trash_c, active_filter == Filter::Trash);

        // Keep editor folder dropdown synced and preserve the active note's folder selection
        let active_folder = {
            let st = self.state.borrow();
            st.selected_file
                .as_deref()
                .and_then(|f| st.notes.iter().find(|n| n.file_name == f))
                .map(|n| n.folder.clone())
        };
        self.updating_folder_drop.set(true);
        let refs: Vec<&str> = folders.iter().map(|s| s.as_str()).collect();
        self.folder_drop.set_model(Some(&gtk::StringList::new(&refs)));
        if let Some(af) = active_folder {
            if let Some(pos) = folders.iter().position(|f| f == &af) {
                self.folder_drop.set_selected(pos as u32);
            }
        }
        self.updating_folder_drop.set(false);
    }

    fn filtered_notes(&self) -> Vec<Note> {
        let st = self.state.borrow();
        let q = st.search.trim().to_lowercase();
        st.notes
            .iter()
            .filter(|n| match &st.filter {
                Filter::All => !n.trashed,
                Filter::Pinned => !n.trashed && n.pinned,
                Filter::Checklists => !n.trashed && n.has_checklist(),
                Filter::Trash => n.trashed,
                Filter::Folder(f) => !n.trashed && n.folder == *f,
            })
            .filter(|n| {
                if q.is_empty() {
                    true
                } else {
                    n.title.to_lowercase().contains(&q) || n.body.to_lowercase().contains(&q)
                }
            })
            .cloned()
            .collect()
    }

    fn refresh_notes_list(&self) {
        while let Some(child) = self.notes_list.first_child() {
            self.notes_list.remove(&child);
        }
        let items = self.filtered_notes();
        let selected = self.state.borrow().selected_file.clone();

        for n in items {
            let vbox = gtk::Box::new(gtk::Orientation::Vertical, 2);
            let top = gtk::Box::new(gtk::Orientation::Horizontal, 6);
            if n.pinned && !n.trashed {
                let pin = gtk::Image::builder()
                    .icon_name("view-pin-symbolic")
                    .pixel_size(12)
                    .css_classes(["notes-pin-icon"])
                    .build();
                top.append(&pin);
            }
            let title = gtk::Label::builder()
                .label(n.display_title())
                .halign(gtk::Align::Start)
                .hexpand(true)
                .ellipsize(gtk::pango::EllipsizeMode::End)
                .css_classes(["notes-list-title"])
                .build();
            let date = gtk::Label::builder()
                .label(format_relative_time(n.updated))
                .css_classes(["notes-list-meta"])
                .build();
            top.append(&title);
            top.append(&date);

            let snip = gtk::Label::builder()
                .label(n.snippet())
                .halign(gtk::Align::Start)
                .ellipsize(gtk::pango::EllipsizeMode::End)
                .css_classes(["notes-list-snippet"])
                .build();

            vbox.append(&top);
            vbox.append(&snip);
            let row = gtk::ListBoxRow::builder()
                .name(&n.file_name)
                .child(&vbox)
                .build();
            self.notes_list.append(&row);
            if selected.as_deref() == Some(n.file_name.as_str()) {
                self.notes_list.select_row(Some(&row));
            }
        }
    }

    fn ensure_valid_selection(&self) {
        let items = self.filtered_notes();
        let mut st = self.state.borrow_mut();
        let still_visible = st
            .selected_file
            .as_deref()
            .is_some_and(|f| items.iter().any(|n| n.file_name == f));
        if !still_visible {
            st.selected_file = items.first().map(|n| n.file_name.clone());
        }
    }

    fn load_selected_into_editor(&self) {
        let selected = {
            let st = self.state.borrow();
            st.selected_file
                .as_deref()
                .and_then(|f| st.notes.iter().find(|n| n.file_name == f).cloned())
        };

        self.state.borrow_mut().loading_editor = true;
        match selected {
            Some(note) => {
                self.editor_stack.set_visible_child_name("editor");
                self.title_entry.set_text(&note.title);
                self.body_view.buffer().set_text(&note.body);
                self.title_entry.set_editable(!note.trashed);
                self.body_view.set_editable(!note.trashed);
                self.pin_btn.set_active(note.pinned);
                self.pin_btn.set_sensitive(!note.trashed);
                self.checklist_btn.set_sensitive(!note.trashed);
                self.code_btn.set_sensitive(!note.trashed);
                self.folder_drop.set_sensitive(!note.trashed);
                self.restore_btn.set_visible(note.trashed);
                self.trash_btn.set_sensitive(true);
                self.trash_btn.set_tooltip_text(Some(if note.trashed {
                    "Delete Forever"
                } else {
                    "Move to Recently Deleted"
                }));

                let folders = self.folders_list();
                self.updating_folder_drop.set(true);
                if let Some(pos) = folders.iter().position(|f| f == &note.folder) {
                    self.folder_drop.set_selected(pos as u32);
                }
                self.updating_folder_drop.set(false);

                let edited = format_relative_time(note.updated);
                self.meta_label.set_label(&format!(
                    "{} · {} · Local offline Markdown",
                    edited, note.folder
                ));
            }
            None => {
                self.editor_stack.set_visible_child_name("empty");
                self.pin_btn.set_active(false);
                self.pin_btn.set_sensitive(false);
                self.checklist_btn.set_sensitive(false);
                self.code_btn.set_sensitive(false);
                self.folder_drop.set_sensitive(false);
                self.restore_btn.set_visible(false);
                self.trash_btn.set_sensitive(false);
            }
        }
        self.state.borrow_mut().loading_editor = false;
    }

    fn schedule_save(&self) {
        if self.state.borrow().loading_editor {
            return;
        }
        if let Some(old) = self.state.borrow_mut().save_source.take() {
            old.remove();
        }
        let u = self.clone();
        let src = glib::timeout_add_local_once(Duration::from_millis(320), move || {
            u.state.borrow_mut().save_source = None;
            u.commit_editor_to_disk();
        });
        self.state.borrow_mut().save_source = Some(src);
    }

    fn flush_pending_save(&self) {
        let had_pending = self.state.borrow_mut().save_source.take().map(|s| s.remove()).is_some();
        if had_pending {
            self.commit_editor_to_disk();
        }
    }

    fn commit_editor_to_disk(&self) {
        let title = self.title_entry.text().to_string();
        let buf = self.body_view.buffer();
        let body = buf
            .text(&buf.start_iter(), &buf.end_iter(), false)
            .to_string();

        let saved_note = {
            let mut st = self.state.borrow_mut();
            let Some(fname) = st.selected_file.clone() else {
                return;
            };
            let Some(note) = st.notes.iter_mut().find(|n| n.file_name == fname) else {
                return;
            };
            if note.trashed || (note.title == title && note.body == body) {
                return;
            }
            note.title = title;
            note.body = body;
            note.updated = now_unix();
            let cloned = note.clone();
            st.suppress_monitor_until = now_unix() + 1;
            sort_notes(&mut st.notes);
            cloned
        };

        let _ = save_note(&saved_note);
        self.meta_label.set_label(&format!(
            "{} · {} · Local offline Markdown",
            format_relative_time(saved_note.updated),
            saved_note.folder
        ));
        self.refresh_sidebar();
        self.refresh_notes_list();
    }

    fn mutate_selected<F: FnOnce(&mut Note)>(&self, f: F) {
        self.flush_pending_save();
        let saved = {
            let mut st = self.state.borrow_mut();
            let Some(fname) = st.selected_file.clone() else {
                return;
            };
            let Some(note) = st.notes.iter_mut().find(|n| n.file_name == fname) else {
                return;
            };
            f(note);
            let cloned = note.clone();
            st.suppress_monitor_until = now_unix() + 1;
            sort_notes(&mut st.notes);
            cloned
        };
        let _ = save_note(&saved);
        self.refresh_sidebar();
        self.refresh_notes_list();
        self.ensure_valid_selection();
        self.load_selected_into_editor();
    }

    fn trash_or_delete_selected(&self) {
        self.flush_pending_save();
        let target = {
            let st = self.state.borrow();
            st.selected_file
                .as_deref()
                .and_then(|f| st.notes.iter().find(|n| n.file_name == f).cloned())
        };
        let Some(note) = target else { return };
        if note.trashed {
            let _ = delete_note_permanently(&note.file_name);
            let mut st = self.state.borrow_mut();
            st.suppress_monitor_until = now_unix() + 1;
            st.notes.retain(|n| n.file_name != note.file_name);
            st.selected_file = None;
            drop(st);
            self.refresh_sidebar();
            self.refresh_notes_list();
            self.ensure_valid_selection();
            self.load_selected_into_editor();
        } else {
            self.mutate_selected(|n| {
                n.trashed = true;
                n.pinned = false;
                n.updated = now_unix();
            });
        }
    }

    fn toggle_checklist_at_cursor(&self) {
        let buf = self.body_view.buffer();
        let mark = buf.get_insert();
        let mut start = buf.iter_at_mark(&mark);
        start.set_line_offset(0);
        let mut end = start;
        if !end.ends_line() {
            end.forward_to_line_end();
        }
        let line = buf.text(&start, &end, false).to_string();
        let trimmed = line.trim_start_matches([' ', '\t']);
        let indent = &line[..line.len() - trimmed.len()];
        let replacement = if let Some(rest) = trimmed.strip_prefix("- [ ] ") {
            format!("{indent}- [x] {rest}")
        } else if let Some(rest) = trimmed.strip_prefix("- [x] ") {
            format!("{indent}{rest}")
        } else if let Some(rest) = trimmed.strip_prefix("- [X] ") {
            format!("{indent}{rest}")
        } else {
            format!("{indent}- [ ] {trimmed}")
        };
        buf.delete(&mut start, &mut end);
        buf.insert(&mut start, &replacement);
        self.body_view.grab_focus();
    }

    fn insert_code_block(&self) {
        let buf = self.body_view.buffer();
        let mark = buf.get_insert();
        let mut iter = buf.iter_at_mark(&mark);
        let prefix = if iter.line_offset() == 0 { "" } else { "\n" };
        buf.insert(&mut iter, &format!("{prefix}```\n\n```\n"));
        self.body_view.grab_focus();
    }
}

fn decode_file_uri(input: &str) -> String {
    let raw = input.strip_prefix("file://").unwrap_or(input);
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(b) = u8::from_str_radix(hex, 16) {
                    out.push(b);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| raw.to_string())
}
