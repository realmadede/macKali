# Changelog

All notable changes to the **macKali** project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

---

## [2.6.3] - 2026-12-31

### Added
- **Native Local Wi-Fi File Sharing (`scripts/providers/airdrop-provider.sh`, `macKali Settings → General`, `profiles/default.json`)**:
  - Added rootless, SHA-256-verified opt-in installation for **Quick Share (RQuickShare `v0.11.5`)** for Android (no phone app required, distro-agnostic `.deb` extraction for Debian/Kali/Ubuntu/Fedora/Arch) and **LocalSend `v1.19.1`** for iPhone, iPad, Mac, Android, Windows & Linux (`x86_64` & `arm64`).
  - Wrapped `~/.local/bin/rquickshare` with `GDK_BACKEND=x11` and `WEBKIT_DISABLE_DMABUF_RENDERER=1` so Mutter draws native top-left circular traffic lights (working around upstream `tao 0.31.1`'s hardcoded Wayland right-side headerbar buttons) and WebKitGTK 4.1 paints immediately without Wayland DMA-BUF stalls.
  - Wired opt-in `quick-share` and `localsend` checkboxes into `./install.sh --interactive` and `--with quick-share` / `--with localsend` flags, 1-click **Install / Open** rows in **macKali Settings → General** (with Pango-safe title escaping), **Files** right-click scripts, **Dynamic Island → Files** quick launchers, and clean manifest-tracked removal in `scripts/uninstall.sh`.
  - Documented setup, 5 GHz / 0-data hotspot speed tips, and troubleshooting in [docs/airdrop.md](docs/airdrop.md).
- **Silent-Conflict Extension Guard (`extensions/manifests/`, `scripts/doctor.sh`)**:
  - Expanded known-conflict UUIDs across manifests (including fixing `hidetopbar@mathieu.bidon.ca` and adding top-bar, dock, blur, notification, and widget conflict extensions) and added a live conflict scan + `--fix` disable step in `macKali Doctor`.

---

## [2.6.2] - 2026-12-30

### Fixed
- **Self-updater (`scripts/update.sh`) Git tag sync & fast non-destructive upgrades**:
  - Fixed `git fetch --tags origin` failing with `(would clobber existing tag)` on moved historical tags (`v1.0.0`, `v1.0.0-rc.1`) by using `git fetch --tags --force origin`.
  - Added fast, non-destructive in-place upgrades for existing installations (refreshing Rust tools, runtime scripts, and `mackali-shell` while preserving Light/Dark mode, wallpaper, accent color, Dock, Blur, Control Center, and Animation settings; `--full` still runs a full reinstall).
  - Detected partially applied updates (`MACKALI_RUNNING_VERSION` / installed extension version behind latest) so `Update` never exits early with a false "already up to date".
- **`macKali Settings` buttons & UX (`rust/mackali-settings`)**:
  - Added live busy labels (`Checking…`, `Updating…`, `Diagnosing…`, `Fixing…`, `Backing up…`, `Restoring…`, `Uninstalling…`) and mutually exclusive button locking while actions run.
  - Auto-expanded `Details` on all errors and on `Diagnose` / `Auto-Fix` reports, fixed stale version tracking after updates, distinguished **Already Up to Date** from **Update Complete**, and added a 1-click **Restart Settings** action after upgrading.
  - Guarded `pkexec` detection on `Uninstall`, added `PATH` fallback and error reporting for **Open Notes**, and disabled **Terminal profile** cleanly when `gnome-terminal` is absent (e.g. Fedora/Ptyxis).
- **Runtime `Uninstall` self-deletion bug (`scripts/uninstall.sh`)**:
  - Stopped `mackalid.service` first and deferred removing `mackalid` / `macKali Settings` / `~/.local/share/macKali/runtime` until the end of uninstall so running from the runtime directory no longer deletes remaining provider/restore scripts mid-run.
- **`macKali Doctor` core extension & `ERROR` state checks (`scripts/doctor.sh`)**:
  - Added live checks for core extensions (`mackali-shell`, `glidedock`, `macos-control-center`, `blur-my-shell`) being disabled or stuck in `State: ERROR`, with automatic re-enable under `--fix`.
- **Fedora provider polish (`gdm-provider.sh`, `cmd-shortcuts-provider.sh`, `terminal-provider.sh`)**:
  - Added distro-accurate `dnf` / `pacman` / `apt` instructions (`glib2-devel`, Fedora COPR `alternateved/keyd`), GDM fallback wallpaper lookup in `$XDG_DATA_HOME/backgrounds/macKali/`, and non-zero exit when `gnome-terminal` is missing.

---

## [2.6.1] - 2026-12-29

### Fixed
- **GNOME Shell 51+ Liquid Glass shader compatibility (`widgets/glass.js`, `widgets/manager.js`)**:
  - Added dual-API `LiquidGlassEffect` supporting both `Shell.GLSLEffect` (GNOME 46–50) and `Clutter.ShaderEffect` + `Cogl.Snippet` via `vfunc_get_static_snippet()` with `cogl_sampler0` (GNOME 51+, where `Shell.GLSLEffect` was removed) — restoring full 3D Tahoe Liquid Glass across desktop widgets, widget context menus, and top-bar/tray menus on Fedora/GNOME 51+.
  - Hardened `_setupBlurBackdrop()` so an unmasked `SHADOW_PAD` blur clone is never attached if shader initialization fails (eliminating the frosted blur box & 20px neighbor clipping fallback bug).
  - Improved compact screen (`≤ 1440×800`, e.g. `1366×768`) default widget margins and dock-safe vertical clamping.

---

## [2.6.0] - 2026-12-29

### Added
- **Unified Notes across Dynamic Island, Desktop Widget, and `macKali Notes` (`notesStore.js`, `island/tabs.js`)**: Dynamic Island Quick Notes now reads and writes the exact same `~/.local/share/macKali/notes/*.md` folder as `macKali Notes` and the desktop Notes widget (with automatic one-time migration of legacy GSettings items).
- **Automatic Sunrise → Sunset Light/Dark Scheduling (`rust/mackalid`, `macKali Settings → Appearance`)**: Pure-Rust NOAA solar scheduler in `mackalid` with a toggle under Appearance → Look.
- **One-Click `macKali Doctor` (`scripts/doctor.sh`, `./install.sh --doctor`, `macKali Settings → General`)**: Non-destructive health check and `--fix` self-healer for GNOME's extension kill-switch, compiled schemas, GPU/RAM checks, `mackalid.service`, traffic-light layout, and Flatpak GTK4 CSS overrides.
- **macOS Hot Corners & Native Accent Color Sync (`hotcorners.js`, `macKali Settings → Appearance`, `prefs.js`)**: Configurable 4-corner actions (Overview, New Quick Note, Show Desktop, Clipboard, Lock, Settings) and circular GNOME 47+ accent color swatches.
- **Enhanced Wallpaper Picker & Notes Widget Controls (`macKali Settings`)**: Full-frame 4K wallpaper previews with a **Choose Image…** picker, Notes widget size (`1×1`/`2×1`) and mode (`Pinned`/`Recent list`) controls, and **Open Notes** launchers.

### Removed
- **Trimmed release tarball bloat & retired v1 dead weight**: Excluded README showcase PNGs from release tarballs (shrinking archives from ~28 MB to ~11 MB), removed unused `scripts/providers/icon-provider.sh` and legacy `config/gnome/assets/titlebutton-*.svg` files, and untracked compiled `schemas/gschemas.compiled`.

---

## [2.5.2] - 2026-12-29

### Added
- **Offline, zero-telemetry Notes App & Tahoe Desktop Widget (`rust/mackali-notes`, `widgets/notes.js`)**:
  - Native Rust + GTK4/Libadwaita Notes app (~480 KB binary, ~25 MB RAM, zero network crates) storing plain UTF-8 Markdown files under `~/.local/share/macKali/notes/` (`0700` dir, atomic `0600` writes, preserved on uninstall) with folders, pinning, checklists, code blocks, instant search, and live `Gio.FileMonitor` sync.
  - Apple Tahoe–style Notes desktop widget with vivid golden-yellow header cap, working `+` button, crystal Liquid Glass ruled body, top-aligned previews, directly clickable checklists, Small (`1×1`) and Medium (`2×1`) sizes, and Pinned/List modes.
- **Tahoe Liquid Glass Desktop Widgets Redesign (`widgets/{glass,clocks,weatherCard,calendar,menu,manager}.js`)**:
  - Upgraded widgets to full Spotlight/Control Center–grade curved-bevel Liquid Glass (continuous squircle SDF, 3D dome refraction, HiDPI scaling, unified soft shadow, automatic focus-receding monochrome, Tahoe glass right-click menu, smart auto-packing grid, and drag collision avoidance).
- **Crystal Liquid Glass Top-Bar & Tray Menus (`panelGlass.js`)**:
  - Applies pure crystal Liquid Glass styling to the macKali logo menu, active app menu, and AppIndicator tray menus (e.g. Telegram, Proton VPN) to match Control Center popovers.
- **1-Click Low-RAM / Performance Mode (`rust/mackali-settings/src/pages.rs`, `widgets/weather.js`)**:
  - Added a single toggle under **Appearance → Look** for 8 GB RAM / software-rendered systems that cleanly disables heavy blur/rounding/animations and restores them when turned off.
  - Smart occlusion pause automatically suspends animated Weather rendering when covered by a maximized/fullscreen window (while ignoring DING desktop layers).

### Fixed
- **Release packaging & CI (`scripts/package-release.sh`, `.github/workflows/{ci,release}.yml`, `mackalid-provider.sh`, `tests/run-tests.sh`)**:
  - Added `mackali-notes` to CI builds, `x86_64`/`arm64` GitHub Release binaries, release tarball workspace staging, `assets/*.svg` (`logo.svg`, `notes.svg`) packaging, and `$RUNTIME_DIR` sync.
  - Updated `tests/run-tests.sh` to stub `MACKALI_NOTES_BIN`, verify Notes preservation on uninstall, and ignore `panelGlass.js` CSS skip-list classes in the GSettings key audit.
- **Pause/Resume snapshot restoration (`scripts/toggle.sh`)**: Fixed snapshot filenames (`appearance_snapshot.json`, `appearance_v2_snapshot.json`) and underscored font/sound keys to match `scripts/appearance.sh`.
- **Rust & Extension bug fixes**:
  - `macKali Settings`: **Check for updates** now runs `mackalid --check-updates` so offline errors and pending updates are reported accurately; fixed escaped `&amp;` leaking into Settings search group labels.
  - `macKali Notes`: Fixed folder dropdown resetting on debounced autosave, added `file://` URI decoding, atomic `0600` temp file creation, and indented checklist toggling.
  - `mackalid`: Decoded `\uXXXX` JSON escapes in "What's new" release notes and switched notification icon to cross-distro `mackali-brand`.
  - `mackali-shell`: Fixed wrong-instance signal disconnect in `StandaloneClockRight`, guarded async checklist writes on widget destroy, cached `Gio.Settings` instances on hot paths, removed dead CSS/imports, and regenerated `po/mackali-shell.pot`.
- **Repository hygiene & docs**: Removed empty `themes/qt/` directory and orphaned `assets/battery-menu.png`, updated troubleshooting docs (GNOME auto-disable recovery, Telegram/Proton VPN/Seahorse traffic lights, 8 GB RAM guide), and refreshed documentation.

---

## [2.5.1] - 2026-12-28

### Added
- **Plain-English "What's new" release notes**: Update notifications from `mackalid` and the **What's new** dialog in `macKali Settings → General → Updates & Recovery` summarize GitHub release highlights in plain, non-jargon bullet points.
- **Dynamic Island screen recording completion notice**: Finishing a GNOME screen recording now flashes **"Recording saved"** in the Dynamic Island with **Open** and **Show in Files** actions in the expanded card.

### Fixed
- **Top-bar battery compatibility with Control Center v14+**: `PanelGlyphTuner` now skips legacy `24×10` battery trimming for newer embedded-percentage battery glyphs (`_stretch === false`) while keeping Wi-Fi tuning active.
- **Upgrading from v1.0.0 documentation**: Updated `docs/installation.md` with clean `git fetch` + `git reset --hard` instructions for clones whose history diverged from v1.

---

## [2.5.0] - 2026-12-28

### Changed
- **Rounded Window Corners Native (`extensions/manifests/rounded-window-corners.json`, `profiles/default.json`)**:
  - Switched the default rounded-corners extension on **GNOME 48–51** to [Rounded Window Corners Native](https://github.com/ztrahmet/rounded-window-corners) (`rounded-window-corners@ztrahmet.github.io`, EGO `#10809`) — zero GNOME Shell monkey-patching, automatic Light/Dark & `gtk-4.0/gtk.css` outline/shadow matching, and clean rounding across GTK3, Qt (including ONLYOFFICE), Electron, Java, Wine, and XWayland apps.
  - Added automatic GNOME 46–47 fallback (`rounded-window-corners-legacy.json` / `rounded-window-corners@fxgn`) so Ubuntu 24.04 LTS and Fedora 41 users keep rounded corners seamlessly, and auto-migrate to Native via `known_conflicts` when upgrading to GNOME 48+.
  - Updated `macKali Settings` (`rust/mackali-settings/src/pages.rs`), `toggle.sh`, `restore.sh`, `compat-check.sh`, `package-release.sh`, and `README.md` for both engines and attributions.
- **Standalone macKali Shell Extension releases (`.github/workflows/release.yml`, `README.md`)**:
  - Attached `mackali-shell@realmadede.github.io.shell-extension.zip` directly to GitHub Releases so users can install the standalone GNOME Shell extension (Menu Bar, Dynamic Island, and Liquid Glass Widgets) while GNOME Extensions (`extensions.gnome.org`) review is in progress.

---

## [2.4.9] - 2026-12-28

### Fixed
- **Dynamic Island Screenshot vs Screen Recording (`shell-extension/.../island/extras.js`)**:
  - Excluded GNOME Shell's `"Screencast recorded"` notifications from `ScreenshotActivity._watchTraySource()` so finishing a screen recording no longer triggers a false `"Screenshot saved"` / `"Screenshot copied"` pill flash.

---

## [2.4.8] - 2026-12-28

### Fixed
- **Desktop widget single-pass rounded corners (`shell-extension/.../widgets/cards.js`, `weather.js`)**:
  - Moved Weather and Sunrise/Sunset backdrops into `_overlaySlot` inside `_blurHost` so a single GLSL `LiquidGlassEffect` SDF pass clips every widget cleanly with zero corner mismatch under fractional scaling (`1.25×` / `1.5×`).
  - Removed the directional whitish Fresnel corner specular rim from `LiquidGlassEffect`, leaving clean uniform rounded corners.

### Changed
- **macKali Settings About & Legal (`rust/mackali-settings/src/pages.rs`, `scripts/providers/mackalid-provider.sh`)**:
  - Replaced the legacy Kali dragon icon with the full-color `mackali-brand` logo (`assets/logo.svg`) in both the About dialog and the desktop launcher (`io.github.realmadede.macKali.Settings.desktop`), tracked reversibly in `file-manifest.json`.
  - Added developer metadata, copyright, website link, and full Legal attribution sections for all 12 bundled/integrated upstream projects (MacTahoe, WhiteSur GTK/Icons/Cursors, Capitaine Cursors, GlideDock, macOS Control Center, Blur My Shell, Rounded Window Corners Reborn, Compiz magic lamp & windows effect, and Desktop Cube).
- **Documentation (`README.md`)**:
  - Updated the Attribution & License table to match all 12 active upstream projects and removed the retired Dash to Dock entry.

---

## [2.4.7] - 2026-12-27

### Fixed
- **Dynamic Island Screenshot activity (`shell-extension/.../island/extras.js`, `stylesheet.css`)**:
  - Now flashes the pill (`6s`) and provides `bubbleIcon()` so higher-priority activities never hide it.
  - Eliminated the first-screenshot race when `~/Pictures/Screenshots` (or `~/Pictures`) does not exist yet, added 180ms debounce + deduplication across `CREATED`/`CHANGES_DONE_HINT`/`RENAMED`/`MOVED_IN`, expanded locale + custom `org.gnome.gnome-screenshot` directory support, and hooked GNOME's `Screen Capture` tray notifications for clipboard-only screenshots.
  - Replaced the squished 16×16/96×96 `St.Icon` thumbnail with a crisp `camera-photo-symbolic` pill icon and a `112×64` rounded 16:9 `background-size: cover` preview in the expanded card.
- **Dynamic Island activity reliability sweep (`island/activities.js`, `island/extras.js`)**:
  - **Timer:** Fixed `"Timer done"` reverting to `0:00` on re-sync during its 5s flash.
  - **Downloads:** Flashes `"Downloaded"` over higher-priority activities and pauses card expiry while the Downloads card is open.
  - **VPN / Tunnels:** Added IPv6 (`notify::ip6-config` / `get_ip6_config`) fallback for IPv6-only WireGuard and VPN tunnels.
  - **Listeners:** Flashes the pill (`4.5s`) when a new incoming reverse-shell connection arrives even during Screen Recording.
  - **Notifications:** Clicking a flashed notification pill now activates the notification directly.
  - **Proxy & tmux:** Added `bubbleIcon()` so active `proxychains` and `tmux` sessions appear in the secondary side bubble.
  - **Connected Devices:** Added PipeWire/PulseAudio (`Gvc.MixerControl`) output connect/disconnect announcements alongside UPower with 3s deduplication.

---

## [2.4.6] - 2026-12-27

### Fixed
- **Desktop widget rounded corners under fractional scaling (`shell-extension/.../widgets/cards.js`, `weather.js`, `stylesheet.css`)**:
  - Moved widget frosted tint (`mackali_w_tint`) and directional Fresnel specular rim inside the single rounded-rect GLSL SDF shader (`cov <= 0.001` discards all pixels outside the corner curve) and stripped the competing CSS `border-radius`/`border`/`box-shadow` from `.mackali-widget-surface` so no second outer corner layer protrudes at 125%–200% display scaling.
  - Added a matching 1px inner specular rim along the exact Cairo `roundedRectPath` on `SunWidget` and `WeatherBackdrop`.
- **Pop-up notification font sizes (`scripts/extensions-manager.sh`, `config/shell/mactahoe-overrides.css`)**:
  - Applied a reversible marked CSS override block directly inside `macos-control-center@keyunge.dev/stylesheet.css` (and updated `mactahoe-overrides.css` for native GNOME banners) so popup and drawer notifications render at crisp, readable sizes (`16px` title, `14px` body, `13px` app header, `12px` timestamp, `18px` app icon) instead of `12px`/`11px`.

### Changed
- **Automated PR CI on every pull request (`.github/workflows/ci.yml`, `website` `.github/workflows/website.yml`)**:
  - Enabled unrestricted `pull_request` triggers (`opened`, `synchronize`, `reopened`, `ready_for_review`), `workflow_dispatch`, and PR `concurrency` cancellation on both branches.
  - Expanded Ubuntu 24.04 CI to test the full Rust workspace (`mackalid` + `mackali-settings`), validate all JSON profiles/manifests and extension CSS scoping, and publish a GitHub Actions PR summary.

---

## [2.4.5] - 2026-12-27

### Fixed
- **Non-blocking Login Screen wallpaper sync (`rust/mackali-settings/src/desktop.rs`, `pages.rs`, `rust/mackalid/src/main.rs`)**:
  - Moved direct Login Screen wallpaper syncing onto a background worker thread (`sync_gdm_wallpaper_direct_async`) so clicking **Sync** or changing wallpapers in `macKali Settings` never freezes the GTK main UI thread.
  - Added a ~2 ms fast direct copy path when the source wallpaper is already a PNG (`\x89PNG\r\n\x1a\n`), and used fast `compress_level=1` PNG conversion for JPG/WebP wallpapers.

---

## [2.4.4] - 2026-12-27

### Added
- **ARM64 (`aarch64`) prebuilt Rust binaries (`.github/workflows/release.yml`, `scripts/package-release.sh`, `scripts/providers/mackalid-provider.sh`)**:
  - Added native `ubuntu-24.04-arm` builds for `mackalid` and `mackali-settings` packaged under `bin/aarch64/` and auto-fetched with SHA-256 verification on Apple Silicon Linux VMs and Raspberry Pi.
- **Automatic live Login Screen wallpaper sync (`scripts/providers/gdm-provider.sh`, `rust/mackalid/src/main.rs`, `rust/mackali-settings/`)**:
  - Updated GDM's theme CSS to load `file:///usr/share/backgrounds/mackali/login-wallpaper.png` dynamically and made the login wallpaper directory user-owned (`0755`/`0644`) so `mackalid` and `macKali Settings` update the login wallpaper automatically with zero password prompts on every wallpaper or Light/Dark mode change.

### Fixed
- **Startup `"Hello"` greeting in Dynamic Island (`island/island.js`)**:
  - Waits for GNOME's `startup-complete` signal + `800ms` and no longer skips `"Hello"` when Battery/Bluetooth/VPN pill activities are active at login.
- **Login Screen `Sync` button & Light/Dark wallpaper tracking (`rust/mackali-settings/src/pages.rs`, `desktop.rs`)**:
  - Kept the **Sync** button clickable whenever the login screen is enabled (using instant passwordless direct sync once upgraded), followed active Light/Dark `color-scheme`, and updated the About dialog text to `"Linux GNOME"`.

---

## [2.4.3] - 2026-12-27

### Added
- **DSA-powered search engine in `macKali Settings` (`rust/mackali-settings/src/search.rs`, `main.rs`, `pages.rs`)**:
  - Added a live macOS-style `Search` bar at the top of the sidebar (`Ctrl+F` focuses, `Esc` clears, Enter jumps to top hit) powered by a **Prefix Trie**, **Damerau-Levenshtein DP edit distance**, and **ordered subsequence fuzzy matching** with automatic widget indexing and direct scroll-to-row focus.
- **Native Dock & Control Center settings directly inside `macKali Settings` (`rust/mackali-settings/src/pages.rs`)**:
  - Brought clean Dock controls (position, alignment, icon size/spacing/padding, corner radius, magnification, intellihide, Trash/Downloads/Stacks) and Control Center controls (12/24-hour clock, compact 24px bar, panel items, **Glass notifications**, glass blur/tint/brightness/saturation) directly into `macKali Settings`.
  - Removed the external `Control Center settings` and `GlideDock settings` launcher rows (preventing access to conflicting/unused third-party tabs like Control Center Widgets/Appearance and GlideDock Drop-to-install) and stripped unnecessary subtitles across all tabs.

### Fixed
- **Fedora & Ubuntu Distribution logos + default `"macKali"` name (`menubar.js`, `org.gnome.shell.extensions.mackali-shell.gschema.xml`)**:
  - Resolved the actual OS logo directly via `GLib.get_os_info('ID')` / `GLib.get_os_info('LOGO')` and standard system icon/pixmap paths so Fedora and Ubuntu show their real logos when **Distribution logo** is selected (while keeping Kali's dragon on Kali).
  - Changed the default top-left `desktop-app-name` from `'Files'` to `'macKali'` and recompiled `gschemas.compiled`.
- **Incoming notification font sizes (`config/shell/mactahoe-overrides.css`, `stylesheet.css`)**:
  - Replaced unsupported `!important` rules with 3-class specificity `(0,3,0)` for Control Center and GNOME notification banners and bumped Dynamic Island notification text/title/subtitle sizes so incoming notifications read comfortably.
- **Reinstall / poisoned-snapshot guard & documentation (`scripts/toggle.sh`, `docs/troubleshooting.md`)**:
  - Hardened `scripts/toggle.sh --off` to reset any poisoned macKali values (`MacTahoe*`, `WhiteSur*`, `macKali*`, left traffic lights) in stale snapshots back to stock GNOME defaults, and documented clean recovery after moving/deleting a previous clone folder.

---

## [2.4.2] - 2026-12-27

### Added
- **Full-color top-left GNOME + Apple menu bar logo (`icons/mackali-brand.svg`, `menubar.js`, `stylesheet.css`)**:
  - Shipped the full-color blue GNOME (left) + silver-white unbitten Apple (right) emblem as `icons/mackali-brand.svg` and rendered it in full color (`-st-icon-style: regular`) when **macKali logo** is active, while keeping **Distribution logo** symbolic monochrome.
- **Engine-level Flatpak traffic lights & theming (`scripts/appearance.sh`)**:
  - Automatically applies user-level read-only Flatpak filesystem overrides (`xdg-config/gtk-4.0:ro`, `xdg-config/gtk-3.0:ro`, `xdg-data/themes:ro`, `xdg-data/icons:ro`) when `flatpak` is installed so Fedora/Flathub apps like Extension Manager get circular traffic lights and MacTahoe styling out of the box (cleanly reverted on uninstall).
- **Rootless automatic GNOME User Themes install (`scripts/extensions-manager.sh`, `scripts/install.sh`)**:
  - Automatically fetches and enables `user-theme@gnome-shell-extensions.gcampax.github.com` from `extensions.gnome.org` on fresh Ubuntu and Fedora systems so the translucent MacTahoe Shell theme applies without requiring `sudo apt`/`dnf`.
  - Added distro-specific early checks for missing `curl`/`jq`.
- **Self-contained runtime copy for `macKali Settings` (`scripts/providers/mackalid-provider.sh`, `rust/mackali-settings/src/desktop.rs`)**:
  - Syncs a lightweight runtime copy to `~/.local/share/macKali/runtime` so `macKali Settings` buttons (Pause/Resume, Backup, Restore, Update, Uninstall, Terminal, Login Screen, Keyboard) keep working even if the user deletes `~/Downloads/macKali`.

### Fixed
- **Cross-distro Rust binary compatibility (`.github/workflows/release.yml`, `rust/mackali-settings/Cargo.toml`)**:
  - Built release x86_64 binaries on `ubuntu-24.04` targeting `libadwaita v1_5` (glibc 2.39) so prebuilt `mackali-settings` and `mackalid` run cleanly across Ubuntu 24.04 LTS+, Fedora 41+, Kali Rolling, and Arch.
- **Snap & Flatpak Firefox theming (`scripts/providers/mactahoe-provider.sh`)**:
  - Added `~/snap/firefox/common/.mozilla/firefox` and `~/.var/app/org.mozilla.firefox/.mozilla/firefox` to `FIREFOX_ROOTS`.
- **Pause → Resume extension recovery (`scripts/toggle.sh`)**:
  - Automatically re-enables installed macKali extensions on `--on` even if the user manually turned extensions off before turning macKali OFF.

---

## [2.4.1] - 2026-12-27

### Added
- **Pause / Resume macKali without uninstalling (`scripts/toggle.sh`, `install.sh --pause/--resume`, `mackalid`, `macKali Settings`)**:
  - Turn macKali off temporarily from **macKali Settings → General** (or `./install.sh --pause`) to return to stock GNOME without deleting any themes, extensions, wallpapers, or settings — and flip it right back on with every customization preserved.
  - Added a live **`macKali is turned off`** banner with a one-click **`Turn On`** button in `macKali Settings` and a pause guard in `mackalid` so theme sync stays quiet across reboots while paused.
- **Clean Settings result dialogs with collapsible `Details` (`rust/mackali-settings/src/pages.rs`)**:
  - Replaced raw script stdout dumps across Check for updates, Update, Backup, Restore, Uninstall, Terminal Profile, Keyboard `⌘` shortcuts, and Login Screen with clean 1-sentence summaries and an expandable monospace `Details` view.

### Fixed
- **GNOME 51 support for `mackali-shell` & EGO extensions (`metadata.json`, `extensions/manifests/mackali-shell.json`, `scripts/extensions-manager.sh`)**:
  - Added GNOME `51` to `mackali-shell`'s `shell-version` and `supported_gnome_versions` so GNOME 51 systems install and load `macKali Shell` alongside all other extensions.
  - Extended dynamic `extensions.gnome.org` version resolution in `install_from_ego()` to GNOME `51+` (`-ne 50`) in addition to GNOME `46`–`49`.

---

## [2.4.0] - 2026-12-27

### Added
- **True-color GNOME + Apple terminal installer banner (`scripts/install.sh`)**:
  - Replaced the broken `MacB` ASCII banner with a 24-bit true-color Unicode half-block render generated directly from `assets/logo.svg`, and silenced the Kali-only emblem warning in `scripts/providers/logo-provider.sh` on Ubuntu/Fedora.
- **Full user-extension default profile (`profiles/default.json`)**:
  - Enabled `wobbly` (`compiz-windows-effect`) and `cube` (`desktop-cube`) by default so every user-level animation and feature toggle in `macKali Settings` works immediately out of the box.
- **Shipped compiled `mackali-shell` GSettings schema (`schemas/gschemas.compiled`, `rust/mackali-settings/`)**:
  - Tracked and shipped `gschemas.compiled` inside `shell-extension/mackali-shell@realmadede.github.io/schemas/` so `mackali-shell` works even on minimal distros missing `glib-compile-schemas`.
  - Updated `macKali Settings` (`ext.rs`, `pages.rs`) to auto-compile schemas on demand if missing and clearly distinguish `"Schema not compiled"` from `"Not installed"`.

### Fixed
- **Root installer `--full` flag (`install.sh`, `scripts/install.sh`, docs)**:
  - Fixed `./install.sh --full` falling through to the legacy cursor installer; `--full` and `--all` now both invoke `scripts/install.sh` cleanly, and documentation uses `./install.sh --all --yes`.

---

## [2.3.9] - 2026-12-27

### Fixed
- **Cross-distro GNOME 46–50 support (`metadata.json`, `extensions/manifests/`, `scripts/extensions-manager.sh`)**:
  - Unlocked GNOME `46`–`50` in `mackali-shell`, `rounded-window-corners`, and `compiz-windows-effect` so Fedora 41–43 and Ubuntu 24.04–25.10 users get `macKali`, Desktop Cube, Compiz Windows, and Rounded Window Corners out of the box.
  - Added dynamic `extensions.gnome.org` version lookup for GNOME `46`–`49` in `install_from_ego()` while keeping verified pinned tags for GNOME `50`.
  - Added a clear `glib-compile-schemas` warning in `finish_extension_install()` if schema compilation tools are missing.
- **Standalone Dynamic Island top-bar layout (`topbar.js`, `extension.js`, `stylesheet.css`)**:
  - Automatically moves GNOME's center clock to `_rightBox` when Dynamic Island is enabled without `macos-control-center@keyunge.dev` (yielding if Control Center loads and restoring cleanly on disable).
  - Added a subtle `1px` light rim (`rgba(255, 255, 255, 0.14)`) to `#panel .mackali-island` so the black pill stays clearly visible on GNOME's default solid black top bar.
- **Cross-distro Keyboard `⌘` shortcuts (`cmd-shortcuts-provider.sh`, `mackali-settings`)**:
  - Added `dnf` and `pacman` support alongside `apt-get` in `scripts/providers/cmd-shortcuts-provider.sh` and enabled the **Keyboard → Super as ⌘** toggle in `macKali Settings` on Fedora and Arch.
- **Installer hints & docs clarity (`scripts/install.sh`, `README.md`, `docs/installation.md`, `docs/customization.md`)**:
  - Added distro-specific `user-theme` extension install hints and `~/.local/bin/mackali-settings` PATH hint at the end of `scripts/install.sh`.
  - Collapsed the optional local `apple/` folder instructions and replaced `/path/to/apple` with `"<YOUR_APPLE_FOLDER>"` so new users do not copy-paste a placeholder path.

---

## [2.3.8] - 2026-12-27

### Fixed
- **Ubuntu & fresh GNOME extension auto-enable (`scripts/extensions-manager.sh`)**:
  - Added a built-in `python3` `zipfile` fallback in `install_verified_zip()` (with Zip Slip, symlink, and `metadata.json` UUID validation) so fresh Ubuntu/Debian/Fedora installs without `unzip` still install `macos-control-center`, `blur-my-shell`, and `rounded-window-corners`.
  - Updated `gsettings_add_enabled_extension()` / `gsettings_remove_enabled_extension()` and `cmd_enable()` to clear `disable-user-extensions` and properly update `disabled-extensions` so Ubuntu’s system-mode `ubuntu-dock@ubuntu.com` stays disabled and macKali extensions activate cleanly on next login.
- **Desktop Widgets Liquid Glass shader & frosted tint (`widgets/cards.js`, `stylesheet.css`)**:
  - Fixed GNOME 50 `Shell.GLSLEffect` fragment sampler (`uniform sampler2D tex;`) so widgets render real curved-bevel Snell refraction, subtle RGB chromatic rim, and diagonal Fresnel specular highlight over the blurred wallpaper clone, tuned to match Control Center’s creamy frosted tint.
- **Kali Distribution logo & cleaner Preferences (`menubar.js`, `prefs.js`)**:
  - Preferred `mackali-logo-symbolic` (Kali’s dragon) over Debian’s swirl when **Distribution logo** is selected on Kali, falling back to `distributor-logo-symbolic` on Ubuntu/Fedora/Arch/Debian.
  - Trimmed verbose descriptions and subtitles across `prefs.js` to match `macKali Settings`.

---

## [2.3.7] - 2026-12-27

### Added
- **GNOME + unbitten Apple split brand logo (`assets/logo.svg`, `icons/mackali-brand-symbolic.svg`, `website/favicon.svg`)**: Bundled a monochrome symbolic top-bar logo right inside `mackali-shell` so every GNOME distro (Kali, Ubuntu, Fedora, Arch, standalone EGO installs) gets the macKali logo automatically in Light & Dark mode, with a simplified `macKali logo` / `Distribution logo` picker in Preferences and `macKali Settings`.
- **Dynamic Island live calls & active mic indicator (`island/activities.js`, `docs/dynamic-island.md`)**: Signal-driven `Gvc.MixerControl` detection for active microphone streams (WhatsApp Web, Meet, Discord, Zoom) with live call timer, mute state icon, and quick **Mute Mic** button in the expanded notch (filtering out volume-meter apps).
- **One-time startup `"Hello"` greeting (`island/island.js`)**: Plays once per login/boot session (never on screen unlock or settings rebuilds) and yields if another activity is active.
- **WinRust-inspired `README.md` redesign**: Centered hero with the new split logo, collapsible Table of Contents, 3×2 feature grid, unified 2×3 screenshot gallery, collapsible component accordions, Mermaid architecture diagram, Star History chart, and origin note on why it is called *macKali*.
- **Upfront active-extension conflict warnings (`scripts/tui-installer.sh`, `extensions/manifests/*.json`)**: Expanded `known_conflicts` across `mackali-shell`, `macos-control-center`, and `glidedock` and added upfront conflict listing in the TUI confirmation dialog.

### Fixed
- **Dynamic Island & Desktop Widgets hardening (`island/*.js`, `widgets/*.js`, `topbar.js`)**:
  - Fixed rapid Caps Lock ON/OFF (and back-to-back flash) pill redraw in `Island.flash()`.
  - Prevented null `add_child()` crash in `_openCard()` when all enabled Home sections return `null`, guarded null event actors in `captured-event`, and cleaned up animating closing cards on `disable()`.
  - Fixed secondary-monitor widget blur & dragging, primary-monitor hotplug rebuild, EGO-installed DING schema lookup, narrow-screen gravity bounce loop, `MenuBarAutohide` cold-start retry, `DeviceActivity._gen`, async `_poll()` races, closing-card widget reference clobbering, and stale MPRIS proxy buttons.
- **Rust tools & `config/` hardening (`rust/mackalid/`, `rust/mackali-settings/`, `config/`)**:
  - Added `schema.has_key(...)` guards across `mackali-settings` (prevents `SIGTRAP` aborts on schema mismatches), fixed `mackalid` to read `install-root` instead of `repo-path`, added PID-scoped atomic writes & update-check failure exit codes, escaped Pango markup on dynamic subtitles, fixed GDM wallpaper live-sync signal, fixed Keyboard `Super as ⌘` switch deadlock when `keyd` is missing, and fixed `'smoothing': <0.0>` in `rounded-corners.dconf`.
- **Bash installer, updater & recovery hardening (`scripts/*.sh`, `docs/troubleshooting.md`)**:
  - Added `-y`/`--yes` and `--flag=value` support in `scripts/install.sh`, fixed GDM uninstall operator precedence on non-Kali distros, removed destructive `rm -f` fallback on `gtk.css`/`settings.ini`, fixed `pipefail` tar path-traversal guard in `update.sh`, added `gsettings` TTY fallback & conflict-extension restoration in `restore.sh` / `uninstall.sh --restore-backup`, quoted `$HOME` paths in `mackalid-provider.sh`, added `curl` timeouts + `unzip` check, and documented moved-repo / stale-binary recovery in `docs/troubleshooting.md`.

---

## [2.3.6] - 2026-12-26

### Improved
- **Dynamic Island System Disk tile (`island/tabs.js`, `docs/dynamic-island.md`)**: Upgraded the Disk tile to show used storage, remaining free space, and the same glassy progress bar as Memory via pure async GIO (`query_filesystem_info_async`), while keeping live read+write I/O throughput in the tile header (`Disk · X MB/s`) and rendering both Memory and Disk bars immediately on allocation.

### Fixed
- **Desktop Widgets vs. Desktop Icons NG (DING) overlap (`widgets/manager.js`)**: Added read-only DING awareness (`ding@rastersoft.com` / `gtk4-ding`) with async `~/Desktop` monitoring so default widget layouts and 90°/270° gravity walls automatically clear occupied desktop icon columns without modifying DING settings or overriding custom dragged positions.
- **Clutter stage-views allocation warnings (`widgets/manager.js`)**: Bound the `mackali-desktop-widgets` layer size to `global.stage` via `Clutter.BindConstraint` to eliminate repeated `needs an allocation` warnings in GNOME Shell logs.

---

## [2.3.5] - 2026-12-26

### Added
- **Four curated 4K bundled wallpapers (`themes/wallpapers/`, `wallpaper-provider.sh`, `macKali Settings`)**: Bundled *Obsidian Spheres*, *Dolomites Lake*, *Alpine Meadow*, and *Faroe Coast* (Unsplash License) alongside the default `macKali` Light/Dark pair, automatically registered in GNOME Settings and **macKali Settings → Appearance** on every standard install.
- **Sliding Liquid Glass Dynamic Island tab pill (`island/island.js`, `stylesheet.css`)**: Replaced static tab boxes with a single translucent Liquid Glass pill that glides smoothly across tabs with damped spring physics (`EASE_OUT_BACK`), subtle horizontal liquid stretch, and tactile press-down rim emphasis.
- **EGO submission guide & packager checks (`docs/ego-submission.md`, `scripts/pack-extension.sh`)**: Bundled `LICENSE` in the `.shell-extension.zip`, added strict static review guards, and documented all network calls and subprocesses for `extensions.gnome.org` reviewers.

### Improved
- **`extensions.gnome.org` review hardening (`mackali-shell@realmadede.github.io`)**:
  - Converted all `/proc` and `/tmp` reads in `ListenerActivity`, `TmuxActivity`, `DownloadActivity`, `UpdateActivity`, and `SystemTab` to pure async GIO I/O with `Gio.Cancellable` cleanup (zero main-thread blocking).
  - Replaced `ProxyActivity`'s `sh -c` scanner with pure async GIO `/proc/<pid>/comm`, `cmdline`, and `maps` reads (zero shell subprocesses, zero `/proc/<pid>/environ` reads).
  - Removed `GLib.mkdir_with_parents` from `ScreenshotActivity.start()` (passively monitors `~/Pictures` until GNOME creates `Screenshots`).
  - Scoped 100% of `stylesheet.css` strictly to `.mackali-*` selectors (moving desktop theme overrides into `config/shell/mactahoe-overrides.css`).
  - Gated third-party extension compatibility helpers (`blur-theme-sync`, `panel-glyph-tune`) behind opt-in GSettings keys (default `false` for standalone EGO installs; enabled automatically on macKali installs) and narrowed `shell-version` to tested GNOME `50`.
- **Documentation & fresh screenshots**: Clearly documented what a standard `./install.sh` installation includes vs. optional local assets (`README.md`, `docs/installation.md`, `docs/customization.md`, `docs/troubleshooting.md`) and replaced all README/website screenshots with fresh captures on the bundled wallpapers.

### Removed
- **Dead v1 legacy files**: Removed unused `extensions/presets/`, `config/gnome/00-interface.dconf`, `config/gnome/01-wm-preferences.dconf`, `config/keybindings/custom-shortcuts.dconf`, unused `themes/*/theme-provider.json` / `icon-provider.json` stubs, and `themes/cursors/preview.png`.

---

## [2.3.4] - 2026-12-26

### Fixed
- **SF Pro / SF Mono font downloads (`scripts/providers/apple-assets-provider.sh`, `scripts/compat-check.sh`)**:
  - Skips redundant `SF-Pro.dmg` (~220 MB) and `SF-Mono.dmg` (~1.6 MB) re-downloads on upgrades and re-runs when those font families are already installed, and no longer reports a false failure when no new files needed copying.
  - Shows package size hints (`~220 MB` / `~1.6 MB`), a live `curl` progress bar on interactive terminals (`-sS` when non-TTY), and a 15-second connect timeout so large downloads never look hung.
  - Reports partial font downloads accurately (warns if only SF Pro or only SF Mono succeeded instead of printing a blanket success message).
  - Added an upfront `7-Zip` (`7zz`/`7z`/`7za`) check to `scripts/compat-check.sh` with `sudo apt install 7zip` guidance.

---

## [2.3.3] - 2026-12-25

### Added
- **Auto-discovery of extra Apple wallpapers (`Sequoia Floresta`, etc.)**: Both `wallpaper-provider.sh --register` and **macKali Settings → Appearance** now automatically list all extra wallpapers in `~/.local/share/backgrounds/macKali/apple/` alongside `macKali` and `Tahoe` in a horizontally scrollable visual picker.
- **macOS Alert Sound picker (`macKali Settings → Fonts & Sounds`)**: Added an **Alert sound** dropdown with instant **Play** preview for all alert tones in `~/.local/share/sounds/macOS/alerts/` (`Tink`, `Glass`, `Pop`, `Ping`, `Hero`, `Submarine`, `Sosumi`, etc.).
- **Expanded Apple app icon overlay (`mactahoe-provider.sh`, `golden-gate-map.tsv`)**: Added `icons/tahoe-macosicons/` fallback support and expanded mappings to 70 app icons (Thunderbird, Geary, GNOME Web, Sound Recorder, Books, Dictionary, DejaDup/Timeshift, Seahorse, KeePassXC, Remmina, Printers, Pavucontrol).

### Changed
- **Cleaner UI & repository copy**: Trimmed redundant subtitles and verbose notes across `macKali Settings`, extension `prefs.js`, `profiles/default.json` (TUI installer), providers, and docs.

---

## [2.3.2] - 2026-12-25

### Improved
- **Live Atmospheric Desktop Weather Animations (`widgets/weather.js`, `widgets/cards.js`, `prefs.js`)**:
  - Upgraded the Weather widget backdrop to smooth ~38 FPS delta-timed (`dt`) atmospheric layers: two parallax layers of volumetric 5-puff clouds, rotating crepuscular sunbeams + drifting lens-flare bokeh on clear days, moon glow + twinkling cross-glint stars + periodic shooting stars on clear nights, wind-swayed multi-depth rain/drizzle with bottom-edge micro-splashes, foreground out-of-focus bokeh + crystal snow, rolling fog mist bands, and procedurally forked storm lightning illuminating cloud undersides.
  - Added subtle live animation to the main weather condition icon (`drawWeatherIcon` phase synced to the existing animation loop, zero extra timers), added **Storm** preview to `prefs.js`, and relaxed occlusion so animations only pause on screen lock or true fullscreen windows.

---

## [2.3.1] - 2026-12-25

### Added
- **Automatic background update notifications (`mackalid` + `macKali Settings → General`)**:
  - `mackalid` checks GitHub Releases once every 24 hours on a background thread (rate-limited in `~/.config/macKali/update-check.conf`, silently skipped offline, never re-notifies the same version) and sends a native GNOME D-Bus notification whose **`Update…`** action opens `macKali Settings → General`.
  - Added an **Automatic update notifications** toggle and live **`vX.Y.Z available`** status banner in **macKali Settings → General → Updates & Recovery**, plus `mackalid --check-updates`.
- **Dynamic Island update alert (`UpdateActivity`, `island-updates`)**:
  - Watches `~/.config/macKali/update-check.conf` asynchronously via `Gio.FileMonitor` (zero network calls in GNOME Shell), flashes **`Update vX.Y.Z available`** in the top-center pill for 5 seconds, and adds a single button-free tappable row (`Update vX.Y.Z available ›`) in the Home card that opens **macKali Settings → General** and clears automatically.

### Fixed
- **Dynamic Island Home row responsiveness**: Grouped the `Timer` quick-start presets (`5m`, `15m`, `25m` Pomodoro, custom minutes input, `+`) into a compact `6px`-spaced controls row and trimmed `Audio` output labels to 17 characters so nothing crowds or clips inside the 440px notch card.

---

## [2.3.0] - 2026-12-25

### Added
- **`macKali` GNOME Shell Extension (`extensions.gnome.org` ready, GNOME 47–50)**:
  - Renamed extension display name to **`macKali`** (UUID `mackali-shell@realmadede.github.io` unchanged), added GNOME `47`, `48`, `49`, and `50` compatibility, and added a full standalone GTK4 + Libadwaita preferences window (`prefs.js`).
  - **Quick Notes tab (`island-notes`)** & **hover-to-open Dynamic Island** (works both with idle pill visible and via invisible top-center hot-zone when `Show when idle` is off).
  - **Audio output switcher & speaker/mic mute controls (`island-audio`)** in the Island Home tab (signal-driven via `Volume.getMixerControl()`, zero polling) and **Pomodoro (`25m`) + custom-minutes timer presets**.
  - **HTTPS remote album artwork** in `MediaActivity` (bounded 1 MB in-memory `Gio.BytesIcon` cache) and **multi-monitor placement** for both the Dynamic Island (`island-monitor`: primary/active) and Desktop Widgets (`widgets-monitor`: primary/all).
  - **Customizable 4-city World Clocks editor**, **Logo icon picker** (`auto` / `kali` / `distro` / `terminal` / custom SVG/PNG), and **configurable global shortcuts** (`Super+Shift+I` to toggle Island, `Super+Shift+W` to toggle Widgets, plus Clipboard shortcut picker).
  - **GNU `gettext` i18n (`po/mackali-shell.pot`)** and repeatable EGO zip packager (`scripts/pack-extension.sh`).
- **Permanent local Apple assets auto-detection (`~/.local/share/macKali/apple`)**: Both `apple-assets-provider.sh` and `mactahoe-provider.sh` now auto-detect `~/.local/share/macKali/apple` (surviving `Downloads` cleanups and updates) without requiring `MACKALI_APPLE_ASSETS` or `--from`.

### Security & Stability Fixes
- **Shell injection & rollback hardening**: Eliminated inline `python3 -c` string interpolation across `common.sh`, `appearance.sh`, `restore.sh`, `uninstall.sh`, `qt-provider.sh`, and `themes/cursors/install.sh` (using `python3 -I` + `sys.argv` + atomic `os.replace`); added Zip Slip/symlink rejection in `extensions-manager.sh`, tar traversal & SemVer validation in `update.sh`, `$HOME` containment checks in `uninstall.sh`, and restricted `MACKALI_SUDO` / locked `GDM_GENERATE_CONFIG` in root providers.
- **Restore, uninstall & CLI correctness**: Fixed `restore.sh` directory snapshot filtering and `gtk{3,4}.css`/`settings.ini` filenames, fixed `./install.sh --uninstall` flag forwarding, fixed `mactahoe-provider.sh` first-install directory guard and Firefox stale-profile handling, preserved terminal re-install baselines, added ARM64 guard for x86_64 prebuilt binaries, and fixed `--dry-run` ordering + XML escaping in `wallpaper-provider.sh`.
- **Compositor smoothness & memory safety**: Moved `ProxyActivity` `/proc` scanning and `FilesTab` recent/downloads I/O off the main thread (async GIO with `Gio.Cancellable`), fixed `CalendarActivity` 7-column homogeneous alignment, eliminated top-bar black strip/notification flicker (`blur-my-shell` panel/popup blur disabled), fixed synchronous `Island.destroy()`, `TimerActivity` pause/resume tick leak, `BlurThemeSync` cleanup, and paused 22 FPS Weather animation when occluded or clear daytime.
- **Rust apps & desktop configs**: Fixed `mackali-settings --page` navigation, Login Screen wallpaper sync live listener, `fc-list` caching, and URI percent-encoding; added `WhiteSur-` + `settings.ini` + user-space `user-theme` schema support and `has_key()` guards in `mackalid`; fixed `magic-lamp.dconf` (`ncom` path), `desktop-cube.dconf`, `compiz-windows.dconf`, GTK3 maximized backdrop shadows, GTK4 Nautilus double-stacked blur, release tarball provider manifests, CI `mackali-settings` build, test sandbox isolation, `SECURITY.md`, and docs.

---

## [2.2.1] - 2026-12-25

### Added
- **Desktop Widgets alignment & 360° opt-in gravity (`macKali Settings → Widgets`)**:
  - Switch desktop widget placement between **Right**, **Left**, and **Center** with a live **Reset** layout button.
  - Opt-in **Gravity** mode with tunable strength (`0.2×` floaty to `2.5×` heavy), **360° clockwise direction control** (`Down (0°)` / `Left (90°)` / `Up (180°)` / `Right (270°)` + quick 90° rotate button), automatic `net.hadess.SensorProxy` accelerometer support on 2-in-1 laptops, drag-and-throw collisions, and auto-sleep at 0% CPU once settled.

### Fixed
- **Clock & Calendar numerals (`widgets/cards.js`)**: Fixed GJS Cairo `textExtents()` camelCase properties (`xBearing`/`yBearing`) so all World Clock numerals (`1–12`), Analog Clock numerals, and Calendar weekday headers/day numbers render crisply; replaced the weather location icon with a clean Cairo northeast pointer arrow.
- **Top-bar notification flicker (`blur-my-shell.dconf`)**: Switched panel blur to `static-blur=true` to eliminate the dark flashing band on the top bar when desktop notifications arrive over `macos-control-center`'s backdrop glass.
- **`macKali Settings → Widgets` polish**: Escaped `&` in switch/action row titles (fixing the blank `Sunset & sunrise` label), made the **Reset** layout button always clear and clickable, and trimmed redundant subtitles across the Widgets page.

---

## [2.2.0] - 2026-12-25

### Added
- **macOS Desktop Widgets (`mackali-shell/widgets/`, `macKali Settings → Widgets`)**: Five native GNOME 50 Wayland frosted-glass widgets pinned directly behind app windows on the desktop wallpaper, with real SDF rounded-corner wallpaper blur and drag-to-reposition layout saved in GSettings:
  - **World Clocks**: 4-city analog clock card (Cupertino, Tokyo, Sydney, Paris) with automatic dark/light dials matching each city's day/night cycle, relative day labels, and live UTC offset.
  - **Dynamic Live Weather**: Keyless Open-Meteo weather + 6-hour forecast strip with a real-time Cairo atmospheric backdrop featuring **animated falling snow** (layered parallax flakes & star sparkles), angled drizzle/rain streaks, drifting clouds, warm sun radiance, twinkling night stars, and thunderstorm flashes (`Auto (live weather)` or manual animation preview in Settings).
  - **Sunset / Sunrise**: Twilight translucent blue glass card with live Cairo solar-arc curve, horizon line, and moving sun dot synced with real daily sunrise/sunset times.
  - **Analog Clock**: Matte dark circular clock dial with 60 precision ticks, bold numerals, Apple-style tapered hands, and orange second hand.
  - **Monthly Calendar**: Crisp 7-column monthly grid with Apple red month header, muted weekends, and solid red circle highlighting today's date.

### Changed & Cleaned Up
- Removed stale/unused temporary files (`docs/v2-roadmap.md`, unused `assets/preview.png`, empty `.gitkeep` placeholders) and updated release packaging & website validation scripts accordingly.

---

## [2.1.5] - 2026-12-25

### Improved & Fixed
- **Seamless macOS Terminal headerbar**: Blends GNOME Terminal's titlebar cleanly into the `#121318` obsidian dark / `#f7f7fa` light terminal background (overriding MacTahoe's flat `#333333` bar) and updates live on Light/Dark switches via `mackalid`.
- **`macKali Settings` polish**: Replaced invalid GTK4 CSS `overflow: hidden` with native `gtk::Overflow::Hidden` on wallpaper thumbnails, auto-escaped `&` in `PreferencesGroup` titles to eliminate Pango markup warnings, and synced `org.gnome.desktop.screensaver` `picture-uri` when changing wallpapers.

---

## [2.1.4] - 2026-12-25

### Fixed
- **Kali GDM login screen wallpaper (`screenShield.js` override)**: Kali Linux patches `/usr/lib/gnome-shell/libshell-18.so` (`screenShield.js`) with an inline `set_style()` pointing directly at `/usr/share/desktop-base/kali-theme/login/background-blurred`, overriding all theme CSS and dconf settings. `gdm-provider.sh` now cleanly diverts that symlink via `dpkg-divert --package mackali` to `/usr/share/backgrounds/mackali/login-wallpaper.png` (and restores it cleanly on `--revert`), and `macKali Settings` verifies that symlink before reporting `Synced`.
- **GNOME Terminal macOS profile**: Hides the legacy `File/Edit/View` menubar (`default-show-menubar=false`), enables the modern macOS-style headerbar (`headerbar=true`), syncs window chrome `theme-variant` live with Light/Dark mode in `mackalid`, and adds subtle translucent obsidian/light macOS Tahoe backgrounds (`12%` dark / `8%` light) — all cleanly saved and restored on `--revert`.
- **Dynamic Island width shaking**: Replaced `EASE_OUT_BACK` overshoot easing with smooth `EASE_OUT_CUBIC`, skipped no-op width re-animations when target width is unchanged, removed duplicate `refresh()+changed()` calls in `ProxyActivity`/`TmuxActivity`, and deduplicated `proxychains` targets so the pill stays rock-steady.
- **Standalone menu bar Clipboard dropdown**: Clicking the menu bar clipboard icon (or pressing `Super+Shift+V` / `Alt+Shift+V` when the idle pill is hidden) now opens only its own dropdown menu directly below the clipboard icon—never pulling down the Dynamic Island—while sharing the exact same memory-only `ClipboardStore` with the island.
- **Overview search pill edge shadow**: Removed the drop shadow (`box-shadow: none !important;`) from the borderless glassy `#overview .search-entry` pill so there is no dark halo at its edges.

---

## [2.1.3] - 2026-12-25

### Fixed
- **Keyboard `Super as ⌘` on Kali (`keyd.rvaiya`)**: Detects Debian/Kali's `keyd.rvaiya` binary in both `cmd-shortcuts-provider.sh` and `macKali Settings` so enabling `Super as ⌘` skips unnecessary `apt` calls and reloads cleanly, and adds `[mackali_cmd+shift]` pass-through so `Super+Shift+V` still opens macKali Clipboard while keeping `Ctrl+Shift+V` for terminal paste.
- **GDM Login Screen wallpaper on Kali (`/usr/share/gdm/dconf`)**: Installs `99-mackali-wallpaper` into Debian/Kali's `/usr/share/gdm/dconf/` and compiles `/var/lib/gdm3/greeter-dconf-defaults` via `/usr/share/gdm/generate-config` (fixing Kali's default wallpaper taking over GDM), and ensures the **Login Screen → Sync** button checks for both the gresource wallpaper and the GDM dconf override before reporting `Synced`.
- **Menu bar clipboard icon & shortcut**: Displays a clickable menu bar clipboard icon whenever Dynamic Island is turned off **or** `Show when idle` is off, and adds `Alt+Shift+V` alongside `Super+Shift+V` as a built-in clipboard shortcut.
- **Overview search pill**: Removed the hard border from `#overview .search-entry` for a cleaner borderless translucent glass look, and fixed an off-stage `SystemTab` width warning in GNOME Shell logs.

---

## [2.1.2] - 2026-12-25

### Fixed
- **Dynamic Island `tmux` & `proxychains4` updates**: Fixed `ProxyActivity` and `TmuxActivity` calling `refresh()` without `sync()`, so active `tmux` sessions now appear immediately and `proxychains4` badges clear cleanly when commands exit (also detects `LD_PRELOAD` `libproxychains` child processes).
- **Clipboard shortcut (`Super+Shift+V`) & standalone menu bar clipboard icon**: Anchors the Dynamic Island clipboard card cleanly below the menu bar when `Show when idle` is off, toggles closed on second press, and styles `ClipboardMenuButton` with adaptive dark/light panel tone when Dynamic Island is off.
- **GDM Login Screen wallpaper**: Converts the synced desktop wallpaper to a genuine PNG, installs a GDM dconf drop-in (`/etc/dconf/db/gdm.d/99-mackali-wallpaper`) so Kali's default wallpaper override no longer hides it, and shows live `Synced (<name>)` / `Out of sync` status in **macKali Settings → Login Screen**.
- **Keyboard `Super as ⌘` switch**: Automatically installs Kali's `keyd` package inside the single elevation prompt when enabled in **macKali Settings → Keyboard**.
- **Notification banner font sizes & Overview polish**: Increased notification popup text (`16px` title / `14.5px` body), fixed dark/light App Folder text contrast (`style-dialogs=2`), upgraded the Overview search bar to a glossy glass pill, and added macOS Tahoe `1px` window hairline rims + translucent Finder sidebar styling.

---

## [2.1.1] - 2026-12-25

### Added
- **Visual day/night wallpaper thumbnail picker (`macKali Settings → Appearance`)**: Replaces the plain text wallpaper dropdown with clickable rounded day/night thumbnail cards synced with GNOME and Control Center.
- **GDM Login Screen wallpaper sync (`gdm-provider.sh --wallpaper`, `macKali Settings → Login Screen`)**: Automatically builds the MacTahoe login screen with your currently selected GNOME desktop wallpaper, with a one-click `Sync login wallpaper` button in Settings.
- **Dynamic Island pentest extras (`island-proxy`, `island-tmux`)**: Shows active GNOME manual HTTP/HTTPS/SOCKS proxies (e.g. Burp Suite / ZAP / SSH SOCKS) with one-click copy/disable, detects running `proxychains` commands, and lists active `tmux` sessions with one-click GNOME Terminal attach (zero subprocesses when `tmux` is idle).
- **Optional macOS-styled GNOME Terminal profile (`scripts/providers/terminal-provider.sh`, `--with terminal-profile`)**: Dedicated rootless GNOME Terminal profile (`Off` / `Follow system` / `Always Dark` in **macKali Settings → Appearance**) synced live on already-open terminal tabs by `mackalid`, never overwriting Kali's default profile or shell rc files.
- **Verified prebuilt-binary fallback for `git clone` (`mackalid-provider.sh`)**: Automatically fetches SHA-256 verified `x86_64` release binaries (`mackalid` + `mackali-settings`) when `bin/` is absent and `cargo` is not installed, so a plain `git clone` ships the full app on stock Kali PCs without a Rust toolchain.

---

## [2.0.1] - 2026-12-25

### Added
- **One-command updater (`./install.sh --update`, `scripts/update.sh`)**: Checks GitHub Releases, verifies `SHA256SUMS` (or fast-forwards a clean Git checkout), and applies the new version cleanly; also available in **macKali Settings → General**.
- **Open-licensed macKali UI sound theme (`themes/sounds/macKali/`)**: 16 subtle, original synthesized desktop UI sounds (bell, notifications, timer complete, screenshot shutter, trash, volume pop, device connect/disconnect) installed automatically as the fallback when local Apple sounds are not provided.
- **Opt-in macOS ⌘ shortcuts (`scripts/providers/cmd-shortcuts-provider.sh`, `--with cmd-shortcuts`)**: Uses Kali's official `keyd` daemon so holding Super acts as `⌘` (`⌘C/V/W/T/Q`, `⌘Tab`, `⌘Space` for Spotlight) while tapping Super keeps GNOME Overview and physical `Ctrl+C` remains untouched in Kali terminals. Toggleable in **macKali Settings → Keyboard**.

### Changed
- **Cleaner `macKali Settings` across all 9 tabs**: Removed verbose group descriptions, redundant status text (`Active...` / `Off...`) on switches, and internal implementation details so every tab matches native GNOME Settings restraint.

### Fixed
- **Top bar Wi-Fi & Battery icon sizing (`PanelGlyphTuner` in `mackali-shell`)**: Re-tunes Control Center's Wi-Fi glyph (`18×13`, unclipped) so the top arc is no longer sliced off in the 24px compact bar, and trims the Battery capsule (`24×10`) to match the rest of the menu bar icons cleanly without patching upstream extension files.

---

## [2.0.0] - 2026-12-25

### Major Official Release — macOS Tahoe Look, Dynamic Island & Native GTK4 Settings App

**macKali v2.0.0** is a major upgrade from `v1.0.0`, transforming Kali Linux GNOME into a complete macOS Tahoe-inspired desktop while preserving everything v1 does well: rootless by default, automatic backups before every change, scoped uninstallation, and full preservation of Kali security tools.

### What's New in v2.0.0
- **MacTahoe Look & Automatic Light/Dark (`mackalid`)**:
  - Pinned, SHA-256 verified **MacTahoe** GTK3/GTK4/libadwaita themes, icons, cursors, and GNOME Shell theme, paired with a Rust systemd user daemon (`mackalid`) that keeps themes, icon overlays, and GTK4 libadwaita CSS in sync with Light/Dark mode.
  - **WhiteSur** remains available and switchable live inside **macKali Settings → Appearance**.
  - Automatic download of **SF Pro** & **SF Mono** onto the user's machine, with open-font fallbacks and optional `--from DIR` import for local sounds, wallpapers, and icons.
  - Four wallpapers as two day/night pairs (macKali bundled 4K + optional local Tahoe 4K), registered in GNOME's wallpaper picker and synced with Control Center.
  - Kali's default headerbar dragon logo is cleanly removed on GTK4/libadwaita windows.
- **Mac Menu Bar & Dynamic Island (`mackali-shell`)**:
  - Top-left Kali logo menu (*About This Computer*, *System Settings*, *macKali Settings…*, *Force Quit*, *Sleep*, *Restart*, *Shut Down*, *Lock Screen*, *Log Out*) and bold focused app menu.
  - Centered **Dynamic Island** supporting screen recording, VPN/`tun0` tunnels, reverse-shell listener callbacks (`nc`, `socat`, `pwncat`, Metasploit, `penelope`), media playback controls, volume/brightness OSD, battery alerts, countdown timer, downloads, screenshots, calendar heads-up, focus mode, keyboard/device flashes, and a secondary pill bubble when two activities run simultaneously.
  - Expandable tabs (**Now**, **Calendar**, **Clipboard**, **System**, **Files**) that auto-close smoothly when the cursor moves away (or on outside click / Escape).
  - **Standalone Menu Bar Clipboard Fallback**: Turning Dynamic Island off while leaving Clipboard history enabled automatically moves clipboard history (`Super+Shift+V`, memory-only, password-manager-safe, cleared on lock) to a compact menu bar icon.
  - Optional macOS-style menu bar auto-hide and far-right Control Center icon placement (stays pinned even on hover).
- **Native macKali Settings App (`mackali-settings`, Rust + GTK4/libadwaita)**:
  - Live sidebar Settings app with 8 pages: **Appearance** (Light/Dark, MacTahoe/WhiteSur theme family, one-click GTK4/libadwaita toggle, Liquid Glass, Wallpaper, Window buttons Left/Right, Rounded corners, Blur, See-through windows), **Menu Bar**, **Dynamic Island**, **Dock**, **Animations**, **Fonts & Sounds**, **Login Screen (GDM)**, and **General** (Update check, Backup Now, Restore, Scoped Uninstall, Quick Look status).
  - Multi-window support (`--new-window`, `Ctrl+N`) and a `New Window` desktop action in GlideDock.
  - Prebuilt `x86_64` binaries for `mackalid` and `mackali-settings` are compiled in CI and shipped inside standalone release archives (`bin/`).
- **Control Center, GlideDock, Blur, Rounded Corners & Quick Look**:
  - **MacOs-CC-Gnome** integration for Control Center, Notification Center, and Spotlight (`Alt+Space`).
  - **GlideDock** replaces Dash to Dock with smooth magnification while preserving all pinned Kali apps.
  - **Blur My Shell** with see-through windows (toggleable), optional **Liquid Glass** refraction, automatic Light/Dark overview & panel blur refresh (`BlurThemeSync`), **Rounded Window Corners** (including maximized windows), and **Magic Lamp** minimize (on by default; Wobbly Windows & Desktop Cube remain opt-in).
  - **Quick Look** check for GNOME Sushi (`Space` to preview files in Files).
- **Circular 14px Traffic Lights Everywhere**:
  - Single-source generated 14px circular traffic lights with hover glow and no glyphs across GTK3 (including GNOME Terminal, Chromium, and maximized windows), GTK4/libadwaita, and Firefox (beating MacTahoe's `#nav-bar`/`#titlebar` ID rules and preserving pre-existing Firefox `chrome/` folders).
- **Opt-in MacTahoe Login Screen (GDM)**:
  - New `scripts/providers/gdm-provider.sh` (`--with gdm` or toggle in **macKali Settings → Login Screen**) builds the login `.gresource` as your user, backs up the original once with a single elevation prompt, and restores byte-for-byte on revert or uninstall.

### Changed
- **Single Profile Installer (`profiles/default.json`)**: Replaces the old `minimal` / `balanced` / `full` presets with one default profile and `--with` / `--without` flags (legacy `--preset` flags print a deprecation notice and apply the default profile).
- **Interactive TUI Checklist**: Streamlined into one component checklist, Light/Dark choice, and confirmation screen.
- **Root `./install.sh` Wrapper**: Now forwards all v2 flags (`--profile`, `--with`, `--without`, `--with-liquid-glass`, `--no-extensions`, `--cursors-only`).
- Kali's `apps-menu`, `places-menu`, `system-monitor`, and `Vitals` extensions are recorded and disabled while macKali runs, then restored cleanly on uninstall.

### Fixed
- Control Center light/dark switching no longer reverts to dark themes or leaves Blur My Shell's top bar and Overview stuck on the previous light/dark wallpaper.
- `--dry-run` (both CLI and interactive TUI) is verified by automated tests to modify zero files and zero settings.
- Release packaging (`scripts/package-release.sh`) includes `config/firefox/` and `config/rounded/` and preserves executable permissions on bundled `bin/*` Rust binaries.
- Expanded automated test suite from 69 to **89 passing sandbox tests** plus Rust unit tests and GNOME Shell ES module / schema checks.

### Upgrading from v1.0.0
- No need to uninstall v1.0.0 first. Run `git pull origin main && ./install.sh --interactive` (or extract `macKali-v2.0.0.tar.gz` and run `./install.sh --interactive`), then log out and back in once. Existing v1 backups and pinned Kali launchers are preserved automatically.

### Deferred to v2.1.0
- Opt-in ⌘ shortcuts (Super-as-Cmd / Toshy key remapper) deferred so v2.0.0 ships without altering Kali terminal shortcuts or requiring a system input daemon.

---

## [1.0.0] - 2026-10-18

### First Official Stable Release

`v1.0.0` marks the first official stable release of **macKali**, delivering a modular, rootless macOS-inspired desktop customization suite for Kali Linux GNOME with hardened installation safety and scoped recovery.

### Added & Finalized
- **Modular macKali Desktop Customization**: Decoupled user-space providers for cursors (`themes/cursors/`), 4K day/night wallpapers (`scripts/providers/wallpaper-provider.sh`), GTK themes (`scripts/providers/gtk-provider.sh`), icon themes (`scripts/providers/icon-provider.sh`), and optional Qt/Kvantum styling (`scripts/providers/qt-provider.sh`).
- **Interactive Installer & Structured Presets**: Guided terminal setup wizard (`scripts/tui-installer.sh`, `./install.sh --interactive`) supporting `whiptail`, `dialog`, and plain-terminal ANSI fallback across `minimal`, `balanced`, and `full` presets.
- **WhiteSur Appearance & Cursor Integration**: Pre-built and source-buildable WhiteSur vector cursor theme paired with light and dark mode desktop appearance orchestration (`scripts/appearance.sh`).
- **Circular Traffic-Light Window Controls**: Authentic top-left circular Close (`#ff5f56`), Minimize (`#ffbd2e`), and Maximize (`#27c93f`) titlebar controls (`close,minimize,maximize:`) with 1:1 circular SVG geometry and isolated per-button hover glow (no internal hover glyphs).
- **GTK3 & GTK4 / Libadwaita Integration**: Scoped, delimited CSS injection in `~/.config/gtk-3.0/gtk.css` and `~/.config/gtk-4.0/gtk.css` alongside non-destructive `settings.ini` updates that preserve pre-existing user CSS rules and unrelated keys.
- **Optional Qt / Kvantum Integration**: User-space Kvantum configuration (`scripts/providers/qt-provider.sh`) that verifies Kvantum engine and complete `.kvconfig` + `.svg` theme resources before activation, preserves pre-existing `kvantum.kvconfig` and `10-mackali-qt.conf` files, and never forces `QT_QPA_PLATFORM=xcb` on GNOME Wayland sessions.
- **GNOME Extension Management & Dynamic Compatibility Detection**: Centralized extension manager (`scripts/extensions-manager.sh`) and compatibility checker (`scripts/compat-check.sh`) using a forward-compatible 4-tier evaluation model (`VERIFIED_COMPATIBLE`, `REPORTED_COMPATIBLE`, `UNSUPPORTED`, `COMPATIBILITY_UNKNOWN`) without artificial GNOME version ceilings. Experimental 3D effects (`--with-magic-lamp`, `--with-wobbly`, `--with-cube`) remain strictly opt-in.
- **Automatic Backups & Hardened Installation Safety**: Non-interactive and interactive installations automatically create timestamped backups (`scripts/backup.sh`) by default before modifying settings, provide an explicit `--no-backup` opt-out, keep `--dry-run` and `--check` free of backup creation, and abort immediately if backup creation fails.
- **Scoped Restoration vs. Full Snapshot Recovery**: Ordinary uninstallation (`scripts/uninstall.sh`) performs a scoped reversal of macKali-managed files and settings while preserving unrelated post-install desktop modifications; full point-in-time `dconf` snapshot restoration remains available via `./scripts/restore.sh` or `./scripts/uninstall.sh --restore-backup`.
- **Reproducible Release Packaging & GitHub Actions Automation**: Deterministic release tarball and `SHA256SUMS` generation (`scripts/package-release.sh`), automated 69-test isolated verification suite (`tests/run-tests.sh`), in-app release update checker (`--check-update`), and tag-verified GitHub Actions release publishing (`.github/workflows/release.yml`).

### Verification Notes
- All 69 automated sandbox, parser, lifecycle, and packaging tests pass in isolated environments.
- Comprehensive disposable-VM graphical validation across live Wayland/X11 sessions remains deferred following project owner verification on Kali Linux GNOME.

---

## [1.0.0-rc.1] - 2026-10-16

### Initial Release Candidate

This release candidate unifies the modular desktop customization architecture, compatibility engine, interactive installer wizard, showcase portal, and release distribution infrastructure developed across Phases 1 through 5.

### Added

#### Phase 1: Repository Foundation & Safety Infrastructure
- Preserved legacy WhiteSur vector cursor suite installation pipeline (`capitaine-cursors` derivative by Keefer Rourke) in `themes/cursors/`.
- Root user-space installer entry point (`./install.sh`) supporting both legacy cursor installation and modular feature flags.
- Isolated user-space backup engine (`scripts/backup.sh`) creating dated desktop configuration archives in `~/.config/mackali/backups/`.
- Targeted restoration utility (`scripts/restore.sh`) capable of inspecting, validating, and restoring prior desktop settings.
- Safe clean uninstall engine (`scripts/uninstall.sh`) with `--purge` flag removing macKali assets without disturbing personal files or unrelated extensions.
- Configuration schemas and directory layout (`config/dock`, `config/gnome`, `config/animations`, `config/keybindings`).

#### Phase 2: Appearance Foundation & Dynamic Theming
- Modular appearance configuration engine (`scripts/appearance.sh`) managing system styling rootlessly.
- High-resolution bundled wallpapers (`themes/wallpapers/macOS-macKali-Light.png` and `themes/wallpapers/macOS-macKali-Dark.png`) in 3840×2160 UHD.
- Dynamic Light and Dark mode desktop appearance switching (`--mode light|dark`).
- System GTK theme provider (`scripts/providers/gtk-provider.sh`) applying macOS-style window controls and Adwaita/Adw-gtk3 integration.
- Icon theme provider (`scripts/providers/icons-provider.sh`) configuring user-level icon suites.
- Desktop settings audit tools verifying host system preservation and non-destructive execution.

#### Phase 3: Extension Management, Dock Integration & Dynamic GNOME Compatibility
- Centralized extension manager (`scripts/extensions-manager.sh`) handling EGO downloads, hash verification, metadata inspection, and localized installation.
- 4-Tier GNOME extension compatibility engine:
  - `VERIFIED_COMPATIBLE`: Regression tested and verified on current platform.
  - `REPORTED_COMPATIBLE`: Declared compatible by upstream extension manifest, pending runtime test.
  - `UNSUPPORTED`: Explicitly marked incompatible with running GNOME version.
  - `COMPATIBILITY_UNKNOWN`: Unrecognized or future GNOME release; handled conservatively without forced execution.
- Forward-compatible detection engine rejecting hardcoded GNOME maximum versions, enabling safe operation across Kali Linux Rolling updates.
- Bottom floating macOS-inspired dock using Dash to Dock while strictly preserving pinned favorite applications and Kali security launchers.
- Independent component architecture: failure or incompatibility of an extension does not block wallpapers, cursors, or GTK styling.
- Guarded opt-in toggles for 3D desktop effects:
  - Compiz Magic Lamp minimize animation (`--with-magic-lamp`)
  - Compiz Windows Effect wobbly physics (`--with-wobbly`)
  - Desktop Cube 3D workspace switcher (`--with-cube`)
- Three structured configuration presets (`minimal`, `balanced`, `full`).

#### Phase 4A: Interactive Terminal Setup Wizard (TUI)
- Dedicated interactive installer (`scripts/tui-installer.sh`, accessible via `./install.sh --interactive` or `./install.sh -i`).
- Dynamic backend selection supporting `whiptail`, `dialog`, and a clean plain-terminal ANSI fallback.
- Step-by-step guidance: environment detection, preset selection, granular component customization, compatibility reporting, and confirmation.
- Default automated backup creation before any setting is applied, with explicit `--no-backup` override.
- Dry-run capability (`--dry-run`) allowing complete workflow preview with zero system modifications.

#### Phase 4B: Modern Static Showcase Portal
- Lightweight, self-contained static website in `website/` deployed to Cloudflare edge infrastructure.
- Tactile editorial design system inspired by Craft (`getcraft.com`), featuring warm paper surfaces, floating pill navigation, and responsive typography (Sofia Sans).
- Fully responsive layout verified down to 320px mobile viewports with horizontal scroll containment and accessible keyboard navigation.
- Accessible 1-click clipboard installation copy bar above the fold.
- Interactive FAQ accordion clarifying rootless execution, rollback procedures, rolling updates, and security tool isolation.
- Dark and Light mode theme toggle with persistent storage and system preference detection.
- Segmented 4K wallpaper showcase viewer (`4K Light Sunrise` / `4K Dark Midnight`).
- Self-contained build script (`website/build.sh`) producing validated `website/dist/` without Node.js or npm dependencies.

#### Phase 5: Release Packaging, Integrity & Distribution
- Single authoritative version source: `VERSION` file in repository root.
- Automated release packaging engine (`scripts/package-release.sh`) creating deterministic distribution archives (`macKali-v1.0.0-rc.1.tar.gz`).
- Release checksum manifest (`SHA256SUMS`) for independent artifact verification.
- Comprehensive package extraction test validating root entry points (`./install.sh --help`, `./scripts/compat-check.sh`) in standalone environments outside of Git.
- GitHub Actions release pipeline (`.github/workflows/release.yml`) enforcing tag-version alignment, test execution, checksum validation, and artifact generation.
- In-app upstream release update checker (`--check-update` and `--no-update-check`) querying GitHub Releases API with SemVer evaluation.
- Expanded 41-test automated regression suite covering versioning, packaging, checksum verification, file inclusions, standalone execution, and update checking.

### Security & Safety Principles
- **Rootless Operation**: User-level customizations execute within user space (`~/.local/share`, `~/.config`, user dconf) without requiring `sudo`.
- **System Isolation**: Never modifies APT repositories, package pinning, system services, security utilities, or `/etc`.
- **Non-Destructive Restoration**: All changes are tracked in timestamped backups and reversible via `./scripts/restore.sh` or `./scripts/uninstall.sh --purge`.
- **GNOME Validation Preservation**: Never forces incompatible extensions or disables GNOME Shell's native extension verification.
