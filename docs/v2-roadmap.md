# macKali v2.0.0 Roadmap

macKali v2 turns Kali Linux GNOME into a desktop that looks and behaves like current macOS (Tahoe):
Mac menu bar, a centred Dynamic Island, Control Center, Notification Center, Spotlight, a magnifying
Dock, Mac fonts and sounds, and a graphical Settings app. It keeps everything v1 does well:
rootless by default, backups before every change, scoped uninstall, and compatibility checks.

This document records every decision made for v2, how each part will be built, and the order of work.

> Status: planning. Branch `v2.0.0`, created from `main` after the v1 bug fixes (`1fa0115`).
> Target: GNOME Shell 50 on Wayland (developer machine: Kali, GNOME 50.4, AMD Radeon Vega iGPU).

---

## 1. Decisions

| Topic | Decision |
|---|---|
| Install options | **One installer, one profile.** Everything is on by default except **Liquid Glass**, which the user can turn on. The `minimal` / `balanced` / `full` presets go away |
| Dock | **GlideDock** replaces Dash to Dock entirely |
| GTK theme | **MacTahoe** (vinceliuice) is the default look. WhiteSur stays available as an alternative |
| GTK4 / libadwaita apps | **Themed by default** with MacTahoe's libadwaita CSS. `mackalid` swaps the light/dark CSS automatically |
| Icons | **MacTahoe icons**, with macOS 27 "Golden Gate" icons overriding core apps (Files → Finder, Settings, Terminal…) |
| Traffic lights | **Keep macKali's own**: glow on hover, **no symbols inside**. Shrink them slightly to match the Mac's size |
| Top bar | Mac layout: logo menu and app name on the left, **Dynamic Island in the centre**, status icons and clock on the right |
| Dynamic Island | **Our own GNOME Shell extension**, written from scratch |
| Control Center / Notification Center / Spotlight | **MacOs-CC-Gnome** (Keyunge), pinned to a tested release |
| Blur | Blur my Shell on the panel, dock, overview and menus only. **Windows stay solid**, as on a Mac |
| Animations | Magic lamp minimize **on**. Wobbly windows and desktop cube **off**, switchable in Settings |
| Rounded corners | Rounded corners on all windows, **on** |
| Fonts | SF Pro for the interface, SF Mono for the terminal, **on** |
| Sounds | macOS sound theme, **on** |
| Firefox | MacTahoe Firefox theme, **on** |
| Quick Look | Space previews files in Files (GNOME Sushi), **on** |
| ⌘ shortcuts | Deferred to v2.1.0 (changes terminal/tool shortcuts and needs a root remapper daemon; Spotlight works on Alt+Space in v2.0.0) |
| Login screen | Tahoe-style GDM, **off** by default (needs sudo) |
| Kali extensions | Disable `apps-menu`, `places-menu` and `system-monitor` (replaced or duplicated). Keep Vitals, `top-panel-vpnip`, clipboard indicator, desktop icons (ding) and tiling-assistant. Uninstall restores the previous state |
| Rust | `mackali-settings` (Settings app) and `mackalid` (small helper) are written in Rust. Shell extensions **must** be JavaScript (GJS) |
| Release binaries | x86_64 only for now. arm64 later if requested |
| License | Stays **GPL-3.0**. Required anyway: GlideDock (GPL-2.0+), MacOs-CC-Gnome (GPL-3.0) and MacTahoe icons (GPL-3.0) need a GPL-compatible project |

---

## 2. Rules that apply to everything

### 2.1 Apple assets are never committed

SF Pro, SF Mono, macOS sounds, Apple wallpapers and Apple icons belong to Apple Inc. They are **never
committed or attached to a release**. The new `apple-assets-provider.sh` installs them on the user's own
machine:

| Asset | Where the provider gets it |
|---|---|
| SF Pro, SF Mono | Downloaded from Apple (`developer.apple.com/fonts`), extracted with `7z` (dmg → pkg → Payload) |
| Sounds, wallpapers, Golden Gate icons | Imported from a local folder the user points to (`--from DIR`). Default: `local-assets/apple/` in the repo |

Rules:
- Everything is installed under the user's home (`~/.local/share/fonts/macKali`, `~/.local/share/sounds/macOS`,
  `~/.local/share/backgrounds/macKali`, `~/.local/share/icons/MacTahoe-*` overrides) and recorded in the file
  manifest so uninstall removes it.
- If an asset is missing, macKali falls back to open alternatives (Inter font, MacTahoe's own wallpapers,
  GNOME's sounds) and says so. The install never fails because of a missing Apple file.
- `local-assets/` is ignored by git (via `.git/info/exclude` on the developer machine; v2 adds it to `.gitignore`).

The developer machine already holds an import in `local-assets/apple/` (fonts, 26 sounds, Tahoe and Sequoia
wallpapers, Golden Gate and macosicons.com icons, with `SOURCES.txt`).

### 2.2 WacOS is a source of ideas only

WacOS is **source-available, not open source**. Its license forbids reusing its code, shaders, assets or
configuration in another project. macKali v2 takes feature **ideas** from it and builds everything itself.
No WacOS code, file or value is copied.

### 2.3 Third-party components are pinned

Every downloaded component is pinned to an exact release or commit and checked with SHA-256 before it is installed:

| Component | Source | License | Pin |
|---|---|---|---|
| MacTahoe GTK + shell theme | github.com/vinceliuice/MacTahoe-gtk-theme | MIT | release tag |
| MacTahoe icons + cursors | github.com/vinceliuice/MacTahoe-icon-theme | GPL-3.0 | release tag |
| WhiteSur GTK (alternative look) | github.com/vinceliuice/WhiteSur-gtk-theme | MIT | release tag (already used by v1) |
| GlideDock | github.com/bquangthien25-hub/GlideDock | GPL-2.0+ | commit (no releases yet; currently `d313eece780b`) |
| MacOs-CC-Gnome | github.com/Keyunge/MacOs-CC-Gnome | GPL-3.0 | release `v6.0.1` zip |
| Blur my Shell | extensions.gnome.org 3193 | GPL-3.0 | EGO version (already in v1) |
| Magic Lamp, Compiz windows, Desktop Cube | extensions.gnome.org | GPL | EGO version (already in v1) |
| Rounded window corners | extensions.gnome.org (Reborn, 7048, or a GNOME 50 fork) | GPL-3.0 | EGO version, chosen after testing on GNOME 50 |

Young projects (GlideDock, MacOs-CC-Gnome) are only upgraded after the new version has been tested on GNOME 50.

### 2.4 Safety stays as in v1

- Rootless by default. Only the opt-in login screen and ⌘ shortcuts need sudo, and they ask for it explicitly.
- Automatic backup before any change; `--dry-run` changes nothing.
- Scoped uninstall covers every new v2 component, including re-enabling the Kali extensions v2 disabled
  and Dash to Dock if v1 had enabled it.
- Kali security tools and the user's favourite apps are never touched.

---

## 3. Architecture

```
macKali (v2.0.0)
├── install.sh / scripts/          Bash engine: install, backup, restore, uninstall, compat-check (kept from v1)
│   └── providers/                 + mactahoe-provider.sh, apple-assets-provider.sh, firefox-provider.sh
├── profiles/default.json          The single v2 profile: each component and whether it is on by default
├── extensions/manifests/          + glidedock.json, macos-control-center.json, rounded-corners.json, mackali-shell.json
├── shell-extension/               NEW  mackali-shell@realmadede.github.io   (GJS)
│   ├── extension.js                    top-bar layout + logo menu
│   ├── island/                         Dynamic Island
│   ├── prefs.js                        minimal; real settings live in mackali-settings
│   └── schemas/
├── rust/                          NEW  Cargo workspace
│   ├── mackalid/                       user service: light/dark libadwaita CSS swap
│   └── mackali-settings/               GTK4 + libadwaita Settings app
├── config/                        dconf templates (+ glidedock, cc, blur, island)
└── tests/                         Bash test suite (+ new v2 tests), cargo test, extension lint
```

**Why this split:** GNOME Shell loads only JavaScript extensions, so everything that draws inside the
shell (menu bar, island) is GJS. Everything outside the shell (Settings app, background helper) is Rust.
The installer stays Bash so users don't need Rust; CI builds the Rust binaries for each release.

---

## 4. Components and how each is built

### 4.1 Single install profile

- `profiles/default.json` lists every component with `default: true|false` and the flag that changes it.
- `./install.sh` installs the profile. Main flags:
  - `--with-liquid-glass`: turn Liquid Glass on at install time;
  - `--without COMPONENT` / `--with COMPONENT`: change any default (for example `--with cmd-shortcuts`, `--with gdm`);
  - `--dry-run`, `--no-backup`, `--interactive` (kept).
- `--preset` still works for one release: it prints a deprecation notice and installs the default profile.
- The TUI wizard becomes a short screen: show what will be installed, toggle items, confirm.
- After install, **all** changes are made in `mackali-settings`.

### 4.2 Look: GTK, shell, icons, cursors

- New `mactahoe-provider.sh` installs MacTahoe light and dark into `~/.local/share/themes` with blur
  enabled and the macOS-style Nautilus option, plus the matching shell theme (via User Themes).
- **libadwaita:** MacTahoe's libadwaita CSS goes into `~/.config/gtk-4.0/`. macKali's traffic-lights block is
  re-appended **after** the theme so our buttons always win. `mackalid` swaps light/dark (4.11).
- Icons: MacTahoe icons. A small `MacTahoe-macKali` overlay theme (inheriting MacTahoe) maps Golden Gate
  icons to Linux app IDs, e.g. `org.gnome.Nautilus` → Finder, `org.gnome.Settings` → System Settings,
  `org.gnome.Terminal` → Terminal. It lives in the user's home and is built from the imported Apple icons.
- Cursors: MacTahoe cursors become the default; WhiteSur cursors stay available.

### 4.3 Traffic lights

- Keep the current look: red/yellow/green circles, glow on hover, no symbols.
- Shrink them to Mac proportions: about 12–13 px circles, about 8 px apart. Today the button is 11 px with a
  14 px image inside, which shows as about 20 px on a 1080p screen.
- Update `config/gnome/traffic-lights-gtk3.css` and `traffic-lights-gtk4.css` together; the tests check both.

### 4.4 Top bar (Mac menu bar)

Target layout:

```
[ logo menu ][ App Name ]        (( Dynamic Island ))        [ Vitals | VPN IP | ⧉ | 🔊 | Wi-Fi | CC | Thu 24 Dec 15:42 ]
```

- **Left:** our extension adds the logo menu (About This Computer, System Settings, Force Quit, Sleep,
  Restart, Shut Down, Lock Screen, Log Out), followed by the focused app's name in bold. It replaces
  `apps-menu` and `places-menu`, which the installer disables.
- **Centre:** the Dynamic Island (4.5).
- **Right:** MacOs-CC-Gnome moves the clock to the right edge and adds the Control Center icon. Vitals,
  `top-panel-vpnip`, clipboard and app indicators stay on the right. `system-monitor` is disabled
  (Vitals already shows CPU, RAM and network).
- A true global app menu (File, Edit, View…) is **not** possible: GNOME removed app menus and GTK4 does
  not export them. The menu bar shows the logo menu and app name, as described above.

### 4.5 Dynamic Island (our extension)

**Placement:** a pill in the centre of the top bar (`Main.panel._centerBox`), freed once the clock moves right.

**Idle:** a slim black pill (option in Settings: show slim pill / hide when idle).

**Activities, highest priority first:**

| Activity | Compact view | Expanded view (click) | Data source (in the shell, no extra service) |
|---|---|---|---|
| Screen recording / screen sharing | red dot + timer | stop button | GNOME Shell screencast / remote-access indicators |
| VPN connected / disconnected | lock + tun0 IP for a few seconds | IP, interface, disconnect | NetworkManager (libnm, available inside the shell) |
| Timer | countdown | pause / cancel | island's own timer |
| Media playing | album art + animated bars | art, title, artist, seek, previous / play / next | MPRIS over D-Bus |
| Volume / brightness / keyboard light | icon + level bar (replaces GNOME's OSD) | – | GNOME's OSD manager |
| Charging / low battery | battery + percent for a few seconds | – | UPower |
| New notification | app icon + title for a few seconds | message preview, click opens it | GNOME's message tray |

- Two activities at once: the island splits into a main pill plus a small bubble, as on iPhone.
- Animations: spring-like size and shape morph between states (Clutter transitions); respects GNOME's
  "reduce animations" setting.
- Notifications: the island shows the short preview and MacOs-CC-Gnome's Notification Center keeps the
  history. If CC's own 15-second banner can't be turned off, the island preview is made optional to avoid
  double banners (checked when integrating).
- Settings: each activity can be turned on or off in `mackali-settings`.

### 4.6 Control Center, Notification Center, Spotlight

- Installed from MacOs-CC-Gnome `v6.0.1` (zip from its GitHub release, SHA-256 recorded in the manifest).
- macKali config: Spotlight on ⌘/Super+Space, Control Center shortcut, panel icons that don't duplicate Vitals.
- CC can also switch GTK/shell/icon/cursor themes and wallpapers on light/dark. macKali sets those keys to
  the MacTahoe light/dark names so CC and macKali agree. `mackalid` only handles the GTK4 CSS, which CC
  does not touch.
- Desktop widgets (CC beta feature): off by default, switchable in Settings.

### 4.7 Dock (GlideDock)

- Installed from the pinned commit and enabled; Dash to Dock is disabled (and re-enabled on uninstall if it
  was on before).
- `config/dock/glidedock.dconf` defaults: bottom, centred, magnification on, running dots, Trash and Downloads
  on the right, intellihide on, blur on. **Drop-to-install stays off** (it runs `pkexec apt`).
- The v1 Dash to Dock template and manifest stay in the repo for users who upgrade, but are no longer
  installed.

### 4.8 Blur and Liquid Glass

- Blur my Shell profile: panel, dock, overview, app folders and menus blurred. **Per-window app blur off**
  (`applications/enable-all=false`), so windows are solid like on a Mac (fixes the see-through terminal).
- **Liquid Glass off by default.** When turned on: Blur my Shell's `pipeline_liquid_glass` on the panel, dock
  and menus, plus CC's glass shader. Not applied to app windows.

### 4.9 Fonts, sounds, wallpapers, Firefox, Quick Look, rounded corners

- **Fonts:** SF Pro Text as interface and document font, SF Pro Display Bold as title font, SF Mono for the
  terminal (GNOME Terminal profile font). Fallback: Inter / JetBrains Mono.
- **Sounds:** a `macOS` freedesktop sound theme built from the imported WAVs (alert: Funk or Tink, trash,
  screenshot, volume change, device plug/unplug), set as GNOME's sound theme.
- **Wallpapers:** Tahoe light/dark as the light/dark pair. Sequoia forest available. Fallback: MacTahoe's own wallpapers.
- **Firefox:** MacTahoe's Firefox tweak applied to the default `firefox-esr` profile (backs up
  `userChrome.css`; uninstall restores it).
- **Quick Look:** GNOME Sushi (already installed on Kali); the installer checks it's present.
- **Rounded corners:** rounded-corners extension, tested on GNOME 50 before choosing which one.

### 4.10 Opt-in extras (off by default)

- **⌘ shortcuts:** Super acts as Cmd (⌘C, ⌘V, ⌘W, ⌘Q, ⌘Tab…) through a key remapper (Toshy, GPL-3.0). It
  needs a system service and `input` group access, so it asks for sudo and is fully removed on uninstall.
- **Login screen:** MacTahoe GDM theme (`tweaks.sh -g`, sudo). Uninstall runs MacTahoe's GDM revert.
- **Wobbly windows, desktop cube, CC desktop widgets, Liquid Glass:** toggles in Settings.

### 4.11 `mackalid` (Rust)

- Runs as a systemd **user** service (`~/.config/systemd/user/mackalid.service`); a few MB of memory.
- Watches `org.gnome.desktop.interface color-scheme`. On change it swaps the MacTahoe light/dark libadwaita
  CSS in `~/.config/gtk-4.0/` and keeps macKali's traffic-lights block at the end.
- Writes atomically (temp file + rename) and refuses to touch `gtk.css` if a user edit is found outside
  macKali's marked blocks.
- `mackalid --once` does a single sync (used by the installer and tests).
- (Earlier I said `mackalid` would also feed the island with data. That isn't needed: the shell already has
  MPRIS, NetworkManager and UPower access.)

### 4.12 `mackali-settings` (Rust, GTK4 + libadwaita)

A Mac-style System Settings window with a sidebar:

| Page | Settings |
|---|---|
| Appearance | Light / Dark / Auto, MacTahoe or WhiteSur, accent colour, **Liquid Glass**, wallpaper |
| Menu Bar & Dynamic Island | island on/off, idle style, each island activity, app name in menu bar |
| Control Center | Spotlight shortcut, CC panel icons, desktop widgets |
| Desktop & Dock | GlideDock size, magnification, position, intellihide, Trash/Downloads |
| Animations | magic lamp, wobbly windows, desktop cube, rounded corners |
| Fonts & Sounds | SF Pro / fallback, alert sound, UI sounds |
| Keyboard | ⌘ shortcuts (opt-in, sudo) |
| Login Screen | GDM theme (opt-in, sudo) |
| General | version, update check, backup now, restore, uninstall macKali |

- Reads and writes GSettings directly (including the extensions' own schemas); heavy jobs (install a
  theme, uninstall, GDM) run the Bash scripts and show their output.
- Shipped as a binary in the release with a `.desktop` file and icon; shows up as "macKali Settings".

---

## 5. Upgrading from v1

- Detect a v1 install from `~/.config/macKali/`.
- Keep the user's backups; take a new backup before upgrading.
- Replace Dash to Dock with GlideDock, WhiteSur with MacTahoe (WhiteSur stays installed until the user removes it).
- Keep the traffic-lights CSS blocks (resized).
- Map old presets to the default profile, keeping any effects the user had turned on in v1.

---

## 6. Risks

| Risk | How it is handled |
|---|---|
| libadwaita CSS breaks after a GNOME update | Compat check flags new libadwaita versions; Settings can turn GTK4 theming off in one click |
| GlideDock and MacOs-CC-Gnome are young projects | Pinned versions, tested on GNOME 50 before upgrades; both can be switched off without breaking the rest |
| CC and macKali both switch themes on light/dark | macKali configures CC's theme keys; `mackalid` only owns the GTK4 CSS |
| Island and CC both show notification banners | Decided while integrating (4.5) |
| GNOME 51 changes shell internals | Our extension declares 50 first; the compat engine treats 51 as `COMPATIBILITY_UNKNOWN` until tested |
| Apple's downloads change URL or format | Provider fails soft and falls back to open fonts; URL kept in one place |
| Testing shell extensions needs a new login on Wayland | Development in a nested shell (`gnome-shell --devkit` on GNOME 49+), final check in a real session |

---

## 7. Testing

- Existing 69-test Bash suite keeps running; new tests for the profile, each provider (dry-run and sandboxed
  installs), the v1 → v2 upgrade path and uninstall of every new component.
- `cargo test` + `cargo clippy` for the Rust workspace; `mackalid` tested against a temporary `gtk-4.0` folder.
- Extension: ESLint, schema compile, load test in a nested GNOME Shell.
- CI (`ci.yml`): add Rust build and tests; `release.yml`: build x86_64 binaries and attach them to the release.
- Manual check on the developer machine (GNOME 50.4, Wayland) at the end of each milestone, with screenshots.

---

## 8. Milestones

| # | Milestone | Contents | Size |
|---|---|---|---|
| M0 | Groundwork | v1 bug fixes on `main`, `v2.0.0` branch, this roadmap | done |
| M1 | Foundation | single profile + installer flags, new manifests (GlideDock, CC, rounded corners), `apple-assets-provider.sh`, v1 → v2 upgrade path, tests, headless preview (`tests/preview-shell.sh`) | done (TUI confirm screen pending) |
| M2 | Mac look | MacTahoe GTK/shell/icons + Golden Gate overlay, libadwaita CSS, traffic-light resize, fonts, sound theme, wallpapers, Firefox, rounded corners, Blur my Shell profile, GlideDock config | done |
| M3 | Menu bar | CC integration, our extension skeleton, logo menu, app name, top-bar arrangement, disabling replaced Kali extensions | done |
| M4 | Dynamic Island | all activities in 4.5, animations, settings schema | done (settings UI comes with M5) |
| M5 | Rust | `mackalid` + `mackali-settings` | done |
| M6 | Extras and release | GDM login screen, full Settings pages, CI/release x86_64 Rust builds, docs, CHANGELOG, website update (`website` branch), v2.0.0 tag (⌘ shortcuts deferred to v2.1.0) | in progress |

M2 notes (as built):
- `scripts/providers/mactahoe-provider.sh` installs MacTahoe `2026-09-10` from prebuilt release archives (SHA-256 pinned) and the icon repo at an exact commit. Its libadwaita CSS goes to `~/.config/gtk-4.0/mackali/{Light,Dark}/`, and `gtk.css` gets a single `@import` block at the top.
- `config/shell/mactahoe-overrides.css` is appended to the installed shell theme. MacTahoe sizes panel-button borders for a 40px bar, which clipped the clock in Control Center's 24px menu bar.
- `macKali-Light` / `macKali-Dark` icon themes are tiny overlays (Apple app icons from local files, mapped in `config/icons/golden-gate-map.tsv`) that inherit MacTahoe.
- Traffic lights are generated by `scripts/dev/gen-traffic-lights.py`: 14px circles, 8px gaps, drawn with a centred radial gradient so the headerbar height cannot stretch them, a hover glow, and no glyphs.
- Fonts and sound theme have their own one-time snapshot (`appearance_v2_snapshot.json`), so v1 snapshots stay valid.

M3 notes (as built):
- `shell-extension/mackali-shell@realmadede.github.io` is installed with the new `bundled` method (copied from
  this checkout, schemas compiled, refreshed on every install).
- Left side: the logo menu (About This Computer, System Settings, App Store… only when one is installed,
  Force Quit submenu, Sleep, Restart, Shut Down, Lock Screen, Log Out through GNOME's own system actions)
  and the focused app's name in bold. Its menu offers New Window, Hide, Hide Others, Show All and Quit.
  With nothing focused it reads "Files", the Finder role. The Activities button is hidden; Super and the
  hot corner still open the overview.
- The logo is the Kali dragon, extracted at install time from the emblem in `kali-themes-common` into a
  symbolic icon (`scripts/providers/logo-provider.sh`). Nothing is committed.
- apps-menu, places-menu and system-monitor are the manifest's `known_conflicts`. macKali records each
  one it turns off (`disabled_by_mackali`) and restore turns it back on. Detection also reads
  `enabled-extensions`, so it works when the shell isn't running.
- Spotlight stays on Control Center's default Alt+Space: Super+Space is GNOME's input-source switch, so
  Cmd+Space comes with the opt-in ⌘ shortcuts (M6).

M4 notes (as built so far):
- `island/island.js`: the pill sits in `Main.panel._centerBox`. It shows the highest-priority active
  activity, eases its width to the new content (EASE_OUT_BACK, so GNOME's reduce-animations setting
  applies) and opens a card that grows out of the pill on click. Escape or a click elsewhere closes the card.
- `island/activities.js`:
  - recording (`Main.screenshotUI`, red dot, timer, stop);
  - VPN (libnm: NM VPNs, WireGuard and plain tun/tap such as openvpn's `tun0`, shown for 4 s on connect
    or disconnect, with the tunnel list and copy-IP button behind the idle pill);
  - media (MPRIS: artwork, animated bars, card with title, artist and controls);
  - OSD (takes over `OsdWindowManager._showOsdWindow` on the primary monitor and hands it back on disable);
  - battery (UPower display device: plug in, unplug, 20/10/5 % warnings);
  - timer (quick starts 1/5/10/25 min in the home card, pause/cancel, `complete` sound at the end);
  - notifications (off by default, because Control Center already shows macOS-style banners top right).
- Clicking the idle pill opens a "home" card (tunnels + timer). A second concurrent activity shows as
  a bubble beside the pill (click to swap), as on iPhone.
- `NM.Device` has its own `disconnect()` that takes the device offline. Signal handlers on NM objects are
  always removed with `GObject.signal_handler_disconnect`, and a test guards this.

M5 notes (as built so far):
- `rust/` is a cargo workspace. `mackalid` (gio/glib 0.21, about 330 KB stripped) watches
  `color-scheme` and switches, only inside macKali's own theme families:
  - `MacTahoe-Light`/`MacTahoe-Dark` for GTK and the shell;
  - `macKali-*` and `MacTahoe-light`/`MacTahoe-dark` for icons;
  - the `mackali/<Variant>/gtk.css` import in the macKali libadwaita block (written to a temp file, then
    renamed into place).
  Anything else the user picked is left alone. The rules are unit tested (`cargo test -p mackalid`).
- Control Center re-applies its own `light-*`/`dark-*` appearance keys on every switch, and falls back to
  the theme it saw at start-up when they are empty. So the MacTahoe preset fills both sides in; revert
  restores the user's earlier values. CC and mackalid now agree, and mackalid adds the libadwaita swap,
  which CC doesn't do.
- `scripts/providers/mackalid-provider.sh` installs `~/.local/bin/mackalid` and a
  `graphical-session.target` user unit. Binary source: `MACKALI_MACKALID_BIN`, then a release `bin/mackalid`,
  then a local cargo build. It applies once at install. Tests and previews set `MACKALI_NO_SYSTEMD=1`.
- `mackali-settings` (gtk4 0.10, libadwaita 0.8, about 390 KB) is a sidebar window like macOS System Settings,
  with these pages:
  - Appearance: Light/Dark, Liquid Glass (the four blur-my-shell pipelines), rounded corners, blur;
  - Menu Bar: logo menu, app name, Activities, Control Center;
  - Dynamic Island: the island and each activity, greyed out while the island is off;
  - Dock: GlideDock on/off and its own preferences;
  - Animations: magic lamp, wobbly, cube;
  - About.
  Rows bind straight to the extensions' own schemas, read from their `schemas/` folders, so changes
  apply live. Extensions are switched with `enabled-extensions`/`disabled-extensions`, the way GNOME's
  Extensions app does it. `--page NAME` opens a page directly.
- The same provider installs it with `io.github.realmadede.macKali.Settings.desktop` (absolute
  `Exec`), so the menu bar shows "macKali Settings". The logo menu gets a "macKali Settings…" item
  when it is installed. Without GTK4/libadwaita development files the app is skipped and mackalid still
  installs.

M1/M2 follow-ups (as built):
- Interactive installer: one checklist built from `profiles/default.json`, light or dark, one
  confirmation, then `install.sh --with/--without`. v1 presets are accepted and ignored.
- `--dry-run`, for both the installer and the interactive installer, changes no file and no setting.
  A test compares every file (path, size, mtime) and every mocked settings store before and after.
- Window buttons stay top left by default. macKali Settings > Appearance > Window buttons moves them
  top right (`button-layout` plus the `gtk-decoration-layout` lines in the GTK settings.ini files).
  The GTK3 CSS pads both sides.
- Wallpapers: two light/dark pairs. macKali's own pair is bundled; Tahoe is Apple's, so it stays local
  and is never committed. The 4K `tahoe-day.jpg`/`tahoe-night.jpg` are used when present in
  `local-assets/apple/wallpapers/`, otherwise `tahoe-claro`/`tahoe-escuro`.
  `wallpaper-provider.sh --register` lists both pairs in GNOME's wallpaper picker. macKali Settings >
  Wallpaper switches pairs and also updates Control Center's light/dark wallpaper keys.
- VERSION is `v2.0.0-beta.1` while v2 is being tested on real desktops.

- Quick Look: `quick-look` component (on). The installer checks for GNOME Sushi (`/usr/bin/sushi`) and,
  if it is missing, prints `sudo apt install gnome-sushi` instead of running sudo. macKali Settings >
  General shows whether Quick Look is ready.
- Login screen (GDM): `scripts/providers/gdm-provider.sh` builds the MacTahoe + macKali night
  wallpaper `.gresource` as the current user and uses a single `sudo`/`pkexec` step to back up and
  install (and `--revert` restores byte for byte). Off by default (`--with gdm` or macKali Settings >
  Login Screen).
- macKali Settings expanded with Theme family switcher (MacTahoe/WhiteSur), one-click GTK4/libadwaita
  toggle, Fonts & Sounds page, Login Screen (GDM) page, General maintenance (Update check, Backup,
  Restore, Uninstall), and multi-window / dock "New Window" desktop action.
- Dynamic Island auto-closes smoothly when the pointer leaves the pill/card zone; disabling the
  island while leaving Clipboard history enabled automatically shows a menu bar clipboard icon
  (with `Super+Shift+V`).
- ⌘ shortcuts (Toshy / Super-as-Cmd) deferred to `v2.1.0` so `v2.0.0` ships without interfering with
  Kali terminal shortcuts.

Each milestone ends with a commit on `v2.0.0`, the test suite passing, and a check on the real desktop.
