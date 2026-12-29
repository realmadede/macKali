# Submitting the `macKali` Extension to extensions.gnome.org

The `macKali` GNOME Shell extension (`mackali-shell@realmadede.github.io`) can be packaged and uploaded directly to [extensions.gnome.org](https://extensions.gnome.org/upload/).

## 1. Build and Verify the Upload Bundle

```bash
./scripts/pack-extension.sh
```

This validates `metadata.json`, compiles and verifies the GSettings schema (`--strict`), checks every ES module with `node --input-type=module --check`, ensures zero synchronous `/proc` I/O or `GLib.spawn_*` calls exist, includes `LICENSE`, and writes:

```text
dist/mackali-shell@realmadede.github.io.shell-extension.zip
```

Upload that `.zip` file at https://extensions.gnome.org/upload/.

## 2. Notes for EGO Reviewers (Copy into the Upload Comment Box)

> **Network requests (all via async `Soup.Session`, aborted on `disable()`):**
> - **Weather widget (`widgets/weather.js`, toggleable via `widget-weather`):** Fetches forecasts from `https://api.open-meteo.com/v1/forecast` (and geocoding from `https://geocoding-api.open-meteo.com/v1/search` when a city is entered). If no city is set, resolves approximate coordinates via `https://ipwho.is/` (fallback `https://get.geojs.io/v1/ip/geo.json`).
> - **Media album art (`island/activities.js`, toggleable via `island-media`):** Fetches HTTPS-only MPRIS `mpris:artUrl` images into an in-memory 1 MB bounded cache (`Gio.BytesIcon`).
>
> **Subprocesses (all argv-only via `Gio.Subprocess`, zero shell execution, cancelled on `disable()`):**
> - `menubar.js`: Launches GNOME Settings (`gnome-control-center`) as fallback if the `.desktop` entry is absent.
> - `widgets/notes.js`: Reads/monitors user Markdown notes asynchronously via `Gio.File` / `Gio.FileMonitor` in `~/.local/share/macKali/notes/` (never sync I/O), and launches `mackali-notes` (if installed) on user click.
> - `island/tabs.js`: Launches `gnome-calendar` when clicking "Open Calendar".
> - `island/extras.js`:
>   - `TmuxActivity` (toggleable via `island-tmux`): Only runs `tmux list-sessions` asynchronously after detecting an existing `/tmp/tmux-<uid>/` socket via `enumerate_children_async`, and opens `gnome-terminal`/`kgx` on user click to attach.
>   - `UpdateActivity` (toggleable via `island-updates`): Passively watches `~/.config/macKali/update-check.conf` (no network calls) and launches `mackali-settings` on user click only if installed.
>   - `ProxyActivity` (toggleable via `island-proxy`): Uses pure async GIO `/proc` reads (`/proc/<pid>/comm`, `cmdline`, `maps` — never `/proc/<pid>/environ`, zero shell subprocesses).
>
> **Styling & optional third-party compatibility (`stylesheet.css`, `topbar.js`):**
> - Every CSS selector in `stylesheet.css` is scoped strictly to `.mackali-*` classes (zero global GNOME Shell UI overrides).
> - `blur-theme-sync` and `panel-glyph-tune` both default to `false` (opt-in in Preferences → Menu Bar) so the extension never modifies third-party extension settings or actors unless explicitly enabled by the user.
>
> **Clipboard privacy (`island/tabs.js`):**
> - Clipboard history is kept strictly in memory (never written to disk), skips entries with `x-kde-passwordManagerHint`, and clears automatically on screen lock.
