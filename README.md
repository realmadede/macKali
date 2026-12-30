<div align="center">

<img src="assets/logo.svg" alt="macKali logo" width="112" height="112" />

# macKali

**Your Linux GNOME, with the macOS Tahoe experience.**  
Native menu bar, Dynamic Island, live desktop widgets, Control Center, magnifying GlideDock, and a GTK4 Settings app — rootless, reversible, and never touches your system tools.

[![Release](https://flat.badgen.net/github/tag/realmadede/macKali?icon=github&color=2ea44f&label=RELEASE&scale=1.3)](https://github.com/realmadede/macKali/releases/latest)
[![Website](https://flat.badgen.net/badge/WEBSITE/LIVE/0066eb?icon=chrome&scale=1.3)](https://mackali.madede.workers.dev/)
[![Docs](https://flat.badgen.net/badge/DOCS/GUIDES/24292f?icon=book&scale=1.3)](#documentation)

[![macKali CI](https://github.com/realmadede/macKali/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/realmadede/macKali/actions/workflows/ci.yml)
![Linux GNOME](https://flat.badgen.net/badge/Linux/GNOME%2046-51/367bf0)
![Stack](https://flat.badgen.net/badge/built%20with/Rust%20%C2%B7%20GJS%20%C2%B7%20Bash/e05d44)
![Rootless](https://flat.badgen.net/badge/install/rootless%20%C2%B7%20reversible/2ea44f)
[![License: GPL v3](https://flat.badgen.net/badge/license/GPL-3.0/0066eb)](LICENSE)
[![GitHub stars](https://flat.badgen.net/github/stars/realmadede/macKali?color=blue&label=stars)](https://github.com/realmadede/macKali/stargazers)

[Install](#install) · [Compatibility](#compatibility--requirements) · [See it](#see-it) · [Shortcuts](#keyboard-shortcuts) · [Dynamic Island](docs/dynamic-island.md) · [Docs](#documentation) · [Website](https://mackali.madede.workers.dev/)

<br />

![macKali v2 Desktop with Live Widgets, Dynamic Island, and GlideDock](assets/desktop-dark.png)

</div>

---

## Why macKali

> **Why *macKali*?** Originally built and tested on Kali Linux; works on any GNOME distribution (Debian, Ubuntu, Fedora, Arch).

<p align="center"><b>Rootless by default · GNOME 46–51 · Auto Light/Dark &amp; login wallpaper sync · Pause/Resume without uninstalling</b></p>

<table>
  <tr>
    <td width="33%" valign="top">
      <b>MacTahoe &amp; Auto Light/Dark</b><br />
      MacTahoe GTK3, GTK4/libadwaita, icons, cursors, and GNOME Shell theme (with rootless User Themes install on Ubuntu/Fedora) synced live by <code>mackalid</code> alongside live login-screen wallpaper sync.
    </td>
    <td width="33%" valign="top">
      <b>Dynamic Island</b><br />
      Full-color GNOME + Apple logo (or native Kali/Fedora/Ubuntu distro logo) and centered notch pill for VPN/<code>tun0</code>, reverse-shell listeners, live mic/calls, downloads, screenshots, media, timers, CPU/RAM/disk monitor, and memory-only clipboard history.
    </td>
    <td width="33%" valign="top">
      <b>Live Desktop Widgets &amp; Notes</b><br />
      Tahoe Liquid Glass World Clocks, live animated Weather (auto-paused when occluded), Sunset/Sunrise arc, Analog Clock, Calendar, and an offline zero-telemetry <code>Notes</code> app &amp; widget with smart auto-packing and glass context menu.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <b>Searchable GTK4 Settings App</b><br />
      Native Rust + GTK4/libadwaita <code>macKali Settings</code> with a Trie + typo-tolerant search bar (<code>Ctrl+F</code>), 1-click Low-RAM / Performance mode, native Dock &amp; Control Center controls, updates, backups, and Pause/Resume.
    </td>
    <td width="33%" valign="top">
      <b>Circular Traffic Lights</b><br />
      14px red/yellow/green circles with hover glow across GTK3 (GNOME Terminal), GTK4/libadwaita, Firefox (native, Snap, and Flatpak), and Flatpak apps (Extension Manager, Flatseal) out of the box.
    </td>
    <td width="33%" valign="top">
      <b>Reversible &amp; Cross-Distro</b><br />
      Installs strictly under <code>~/.local</code> and <code>~/.config</code> with prebuilt <code>x86_64</code> &amp; <code>arm64</code> binaries, snapshots your GNOME setup first, and lets you turn macKali off and back on without uninstalling.
    </td>
  </tr>
</table>

---

## Compatibility & Requirements

| Dimension | Supported |
|---|---|
| **Distributions** | Kali Linux, Ubuntu (24.04 LTS+), Fedora (40+), Debian (12/13/Sid), Arch Linux |
| **Desktop** | GNOME Shell **46, 47, 48, 49, 50, 51** (Wayland & X11) |
| **Architectures** | `x86_64` & `aarch64` (SHA-256 verified prebuilt Rust binaries, automatic source fallback) |
| **Prerequisites** | `git`, `curl`, `jq`, `gnome-shell` · optional `7zip` to auto-fetch `SF Pro` & `SF Mono` |

### Default vs. Opt-In Components

Everything rootless downloads and installs automatically — then **macKali Settings** controls it all:

| Component | Default Install | Controlled In |
|---|---|---|
| MacTahoe GTK/Shell themes, icons, cursors, traffic lights, Firefox & Terminal profiles | Yes (rootless) | **macKali Settings → Appearance** |
| All GNOME extensions (Menu Bar, Dynamic Island, Widgets, GlideDock, Control Center, Blur, Rounded Corners, Magic Lamp, Wobbly Windows, 3D Cube, User Themes) | Yes (rootless) | **macKali Settings** |
| `macKali Settings`, `macKali Notes` (offline Markdown) & `mackalid` auto-sync daemon | Yes (rootless) | **macKali Settings → General** |
| Login Screen theme & live wallpaper sync (`--with gdm`) | Opt-in (`sudo` once) | **macKali Settings → Login Screen** |
| Super as `⌘` shortcuts via `keyd` (`--with cmd-shortcuts`) | Opt-in (`sudo` once) | **macKali Settings → Keyboard** |
| Liquid Glass shader preset (`--with liquid-glass`) | Opt-in | **macKali Settings → Appearance** |
| Native File Sharing: Quick Share (`--with quick-share`) & LocalSend (`--with localsend`) | Opt-in (rootless) | **macKali Settings → General** |

---

## See it

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/dynamic-island.png" alt="Dynamic Island Now Playing" /><br />
      <b>Dynamic Island</b> · Live Now Playing, VPN, calls, listeners, system monitor &amp; sliding Liquid Glass tabs
    </td>
    <td width="50%" valign="top">
      <img src="assets/control-center.png" alt="Control Center and Live Desktop Widgets" /><br />
      <b>Control Center &amp; Widgets</b> · Top-right macOS Control Center paired with frosted desktop widgets
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/notes-app.jpg" alt="macKali Notes Native GTK4 App" /><br />
      <b>macKali Notes App</b> · Native 3-pane Rust + GTK4 offline Markdown notes with circular traffic lights, folders &amp; checklists
    </td>
    <td width="50%" valign="top">
      <img src="assets/notes-widget.jpg" alt="macOS Tahoe Notes Desktop Widget" /><br />
      <b>Tahoe Notes Desktop Widget</b> · Crystal Liquid Glass widget synced live with <code>macKali Notes</code> &amp; Dynamic Island
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/island-calendar.png" alt="Dynamic Island Calendar" /><br />
      <b>Calendar &amp; Reminders</b> · Monthly grid, GNOME Calendar events, and quick local reminders
    </td>
    <td width="50%" valign="top">
      <img src="assets/island-notes.png" alt="Dynamic Island Quick Notes" /><br />
      <b>Dynamic Island Quick Notes</b> · Instant scratchpad synced directly with your local Markdown notes folder
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/mackali-settings.png" alt="macKali Settings GTK4 App" /><br />
      <b>macKali Settings</b> · Native Rust + GTK4/libadwaita control panel with Auto Light/Dark, Hot Corners, Low-RAM mode &amp; Doctor
    </td>
    <td width="50%" valign="top">
      <img src="assets/app-folder.png" alt="App Overview and Frosted Folder" /><br />
      <b>App Overview &amp; Folders</b> · Frosted glass folders and Spotlight search on <code>Alt+Space</code>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/vpn-island-glass.jpg" alt="Dynamic Island VPN and Crystal Liquid Glass Tray Menu" /><br />
      <b>Live VPN Island &amp; Crystal Tray Glass</b> · Real-time VPN IP in the notch (<code>proton0</code>), all 6 Tahoe widgets &amp; crystal Liquid Glass tray menus
    </td>
    <td width="50%" valign="top">
      <img src="assets/accent-colors.jpg" alt="macKali Live Accent Colors" /><br />
      <b>Live Accent Colors</b> · Instant 9-color macOS accent switcher tinting sidebar, switches, buttons &amp; sliders across MacTahoe GTK4 apps
    </td>
  </tr>
</table>

---

## Install

### 1. Interactive Installer (Recommended)

```bash
git clone https://github.com/realmadede/macKali.git
cd macKali
./install.sh --interactive
```

Or from a SHA-256 verified archive on [GitHub Releases](https://github.com/realmadede/macKali/releases) (bundles prebuilt `x86_64` and `arm64` Rust binaries — no Rust toolchain needed):

```bash
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.6.3/macKali-v2.6.3.tar.gz"
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.6.3/SHA256SUMS"
sha256sum -c SHA256SUMS
tar -xzf macKali-v2.6.3.tar.gz && cd macKali-v2.6.3
./install.sh --interactive
```

### 2. Non-Interactive, Pause/Resume & Upgrade Commands

```bash
./install.sh --dry-run                             # Preview every change with zero edits
./install.sh --all                                 # Default v2 profile (auto-backups first)
./install.sh --pause                               # Turn macKali off temporarily without uninstalling
./install.sh --resume                              # Turn macKali back on with saved setup
./install.sh --with liquid-glass --mode light      # Add opt-in extras or pick Light mode
./install.sh --without blur --without rounded-corners
./install.sh --check                               # Check GNOME & extension compatibility
./install.sh --update                              # Verify SHA-256 and update automatically
```

> [!TIP]
> On Wayland, **log out and log back in once** after a fresh install so GNOME Shell loads the newly installed extensions. Upgrading from `v1.0.0`? See [Upgrading from v1.0.0](docs/installation.md#upgrading-from-mackali-v100) — no uninstall required.

### 3. Standalone `macKali` GNOME Shell Extension Only

Want just the **macKali GNOME Shell extension** (Menu Bar, Dynamic Island, and Liquid Glass Desktop Widgets) without the full theme/dock installer?

> [!NOTE]
> Submission on **GNOME Extensions (`extensions.gnome.org`) is currently under review.** While the review is in progress, you can download and install the extension bundle directly from GitHub Releases:
>
> **[Direct download: `mackali-shell@realmadede.github.io.shell-extension.zip` (v2.6.3)](https://github.com/realmadede/macKali/releases/latest/download/mackali-shell@realmadede.github.io.shell-extension.zip)**

```bash
curl -sLO "https://github.com/realmadede/macKali/releases/latest/download/mackali-shell@realmadede.github.io.shell-extension.zip"
gnome-extensions install --force mackali-shell@realmadede.github.io.shell-extension.zip
gnome-extensions enable mackali-shell@realmadede.github.io
```

Log out and log back in once on Wayland to load the extension.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Alt + Space` | Open macOS-style Spotlight search |
| `Super + Shift + V` | Open memory-only Clipboard History (Dynamic Island or menu bar icon) |
| `Space` (in Files) | Quick Look instant file preview (when `gnome-sushi` is installed) |
| `Ctrl + F` (in macKali Settings) | Fuzzy search across every setting, toggle, and page |
| `⌘` (`Super`) remaps *(opt-in)* | macOS-style `⌘C / ⌘V / ⌘Q / ⌘Tab` via `--with cmd-shortcuts` (`keyd`) |

---

## What gets installed

<details>
<summary><b>macKali Shell Extension</b> · Menu bar, Dynamic Island, and Live Desktop Widgets</summary>

<br />

- **Top Menu Bar:** Top-left customizable logo menu (About, System Settings, macKali Settings, Force Quit, Sleep/Restart/Shut Down/Lock/Log Out), focused app menu, crystal Tahoe Liquid Glass styling for panel & tray popovers (`panelGlass.js`), optional menu bar auto-hide, and standalone clipboard icon when the island is disabled.
- **Dynamic Island:** Screen recording, VPN/`tun0`, reverse-shell listeners (`nc`, `socat`, `pwncat`, Metasploit), active calls/mic indicator, `tmux`, proxy/`proxychains`, downloads, screenshots, MPRIS media, Pomodoro/custom timer, volume/brightness OSD, System tab (CPU graph, RAM, GPU, Disk used/free/I/O, network, top apps), Files (with 1-click **Quick Share** / **LocalSend** launchers), Calendar, Quick Notes, and memory-only Clipboard history (`Super+Shift+V`, cleared on lock). See [docs/dynamic-island.md](docs/dynamic-island.md) and [docs/airdrop.md](docs/airdrop.md).
- **Desktop Widgets:** World Clocks, live animated Weather (auto-paused when covered by a maximized window), Sunset/Sunrise solar arc, Analog Clock, Monthly Calendar, and the Tahoe **Notes** widget with live interactive checkboxes, smart auto-packing grid, Tahoe Liquid Glass right-click menu, automatic focus-receding monochrome, DING desktop-icon avoidance, and opt-in 360° gravity.

**What it changes:** Installs `mackali-shell@realmadede.github.io` under `~/.local/share/gnome-shell/extensions/` and stores its settings in user GSettings (`org.gnome.shell.extensions.mackali-shell`).

</details>

<details>
<summary><b>MacTahoe Theme & Circular Traffic Lights</b> · GTK3, GTK4/libadwaita, Firefox, Terminal &amp; Icons</summary>

<br />

- Installs pinned, SHA-256 verified **MacTahoe** Light/Dark GTK3, GTK4/libadwaita, Shell, icon, and cursor themes (with WhiteSur kept switchable).
- Applies 14px circular red/yellow/green traffic lights (left-aligned, no glyphs, hover glow) to GTK3 (including GNOME Terminal's seamless headerbar), GTK4/libadwaita, Firefox (native, Snap, and Flatpak), and Flatpak apps.

**What it changes:** Writes user themes/icons under `~/.local/share/{themes,icons}/`, appends marked CSS blocks to `~/.config/gtk-{3,4}.0/gtk.css`, and sets `org.gnome.desktop.wm.preferences button-layout` (all backed up and reversed on uninstall).

</details>

<details>
<summary><b>GlideDock, Control Center, Blur &amp; Rounded Corners</b> · Pinned upstream GNOME extensions</summary>

<br />

- **GlideDock:** Centered bottom dock with magnification and Stacks that preserves your existing pinned dock favorites.
- **MacOs-CC-Gnome:** Top-right macOS Control Center + Glass Notification Center + Spotlight search (`Alt+Space`).
- **Blur My Shell, Rounded Window Corners & Animations:** Subtle blur, 15px rounded corners, Magic Lamp, Wobbly Windows, and 3D Desktop Cube (resolved dynamically for GNOME 46–51).

**What it changes:** Installs pinned, hash-verified extensions under `~/.local/share/gnome-shell/extensions/` and records a per-extension baseline in `~/.config/macKali/extensions-state.json`.

</details>

<details>
<summary><b>mackalid, macKali Settings &amp; macKali Notes</b> · Native Rust daemon, GTK4 control panel &amp; offline Notes app</summary>

<br />

- **`mackalid`:** Lightweight systemd user service watching `color-scheme` and background changes to keep GTK3/GTK4/Shell themes, Terminal chrome, icons, and GDM login wallpaper synced live, plus a 24-hour GitHub Release update checker.
- **`macKali Settings`:** Multi-page GTK4 + Libadwaita app with Trie + typo-tolerant search, 1-click Low-RAM / Performance mode, native Dock & Control Center tabs, wallpaper/sound pickers, Pause/Resume, backups, updates, and scoped uninstallation.
- **`macKali Notes`:** Fast, zero-telemetry offline Markdown Notes app (~25 MB RAM) saving plain `.md` files in `~/.local/share/macKali/notes/` (`0700`/`0600` atomic writes, preserved on uninstall) with folders, pinning, checklists, code blocks, instant search, and live sync with the Notes desktop widget.

**What it changes:** Installs binaries to `~/.local/bin/{mackalid,mackali-settings,mackali-notes}`, desktop entries to `~/.local/share/applications/`, and a user service to `~/.config/systemd/user/mackalid.service`.

</details>

---

## Apple Fonts & Optional Local Assets

- **Wallpapers & Sounds:** Ships with the bundled `macKali` Light/Dark wallpaper pair, 4 curated 4K wallpapers (*Obsidian Spheres*, *Dolomites Lake*, *Alpine Meadow*, *Faroe Coast*), the open-licensed `macKali` UI sound theme, and the `MacTahoe` icon theme. Proprietary macOS wallpapers, system alerts, and Apple app icon overlays are **not** bundled unless you import your own local folder.
- **Fonts (`SF Pro` / `SF Mono`):** Fetched automatically from Apple’s CDN during install when `7zip` is installed (`sudo apt install 7zip` on Debian/Ubuntu/Kali, `sudo dnf install 7zip` on Fedora) and you are online — otherwise macKali falls back cleanly to `Inter` / `Cantarell` / `JetBrains Mono`.

<details>
<summary><strong>Optional: importing your own local <code>apple/</code> asset folder</strong> (skip if you don't have one)</summary>

If you already have your own local `apple/` folder (`fonts/`, `icons/`, `sounds/`, `wallpapers/`), move it once into `~/.local/share/macKali/apple` (replace `<YOUR_APPLE_FOLDER>` with its real path on your machine):

```bash
mkdir -p ~/.local/share/macKali
mv "<YOUR_APPLE_FOLDER>" ~/.local/share/macKali/apple
./install.sh --all --yes
```

Already installed macKali? Import and apply your local folder in 4 steps:

```bash
./scripts/providers/apple-assets-provider.sh --install
./scripts/providers/mactahoe-provider.sh --install --overlay
./scripts/providers/wallpaper-provider.sh --register
./scripts/appearance.sh --preset mactahoe-dark --yes   # or --preset mactahoe-light
```

*(Prefer another folder? Prefix with `MACKALI_APPLE_ASSETS="<YOUR_APPLE_FOLDER>"` or place it at `local-assets/apple/`.)*

</details>

---

## Rollback & Uninstallation

```bash
./install.sh --pause                     # Turn macKali off temporarily (keeps everything installed)
./install.sh --resume                    # Turn macKali back on with your saved settings
./scripts/uninstall.sh                   # Scoped uninstall (reverses only macKali changes)
./scripts/restore.sh                     # Restore full pre-installation GNOME snapshot
./scripts/uninstall.sh --restore-backup  # Uninstall + restore latest snapshot
./scripts/uninstall.sh --purge           # Full reset & cache purge
```

---

## For developers & architecture

```mermaid
flowchart LR
    cli["install.sh / TUI"] --> bash["Bash Providers<br/>themes · icons · fonts · wallpapers · backups"]
    cli --> ext["mackali-shell (GJS)<br/>menu bar · Dynamic Island · widgets"]
    cli --> rust["Rust Workspace<br/>mackalid · mackali-settings · mackali-notes (GTK4)"]
    ext --> gsettings["User GSettings / dconf"]
    rust --> gsettings
```

| Entry / Script | What it does |
|---|---|
| `./install.sh` | Profile-driven installer (`--interactive`, `--all`, `--pause`, `--resume`, `--dry-run`, `--check`, `--update`) |
| `scripts/appearance.sh` | Applies presets, traffic lights, Flatpak overrides, fonts, sounds, and records baseline snapshots |
| `scripts/extensions-manager.sh` | Installs pinned, SHA-256 verified EGO/GitHub/bundled GNOME extensions (GNOME 46–51) |
| `scripts/pack-extension.sh` | Validates and packs the `extensions.gnome.org` `.shell-extension.zip` bundle |
| `scripts/providers/` | Modular providers (`mactahoe`, `apple-assets`, `mackalid`, `wallpaper`, `terminal`, `gdm`, `qt`) |
| `tests/run-tests.sh` | Isolated sandbox integration tests + Rust workspace unit tests covering dry-run, backups, rollback, packaging, and extension checks |

---

## Documentation

- [Installation Guide](docs/installation.md) — Automated, interactive, dry-run, v1→v2 upgrade, and release archive workflows
- [Dynamic Island Guide](docs/dynamic-island.md) — Activities, tabs, privacy guarantees, and known limits
- [Native File Sharing Guide](docs/airdrop.md) — Rootless **Quick Share** (Android, no phone app) & **LocalSend** (iPhone, Mac & all devices) over local Wi-Fi TCP
- [Customization Guide](docs/customization.md) — Tuning macKali Settings, themes, wallpapers, dock, and fonts
- [Extensions & Compatibility](docs/extensions.md) — Pinned v2 extensions and 4-tier GNOME compatibility engine
- [Architecture](docs/architecture.md) — Repository layout, Bash/GJS/Rust split, and design principles
- [Safety & Complete Removal](docs/safety-and-removal.md) — Rootless safety guarantees, testing tiers, and rollback
- [Troubleshooting & FAQ](docs/troubleshooting.md) — Per-app traffic lights, Wayland/X11 tips, Qt/Flatpak/Electron setup, and TTY recovery

---

## Safety guarantees

- **Rootless by Default:** Runs entirely in `~/.local/share`, `~/.config`, and user `dconf`. Only opt-in extras (`--with gdm`, `--with cmd-shortcuts`) ask for elevation once and keep byte-for-byte backups.
- **System & Packages Untouched:** Never modifies system repositories (`APT`, `DNF`, `Pacman`), installed packages, network settings, or user tools, and strictly preserves pinned dock favorites.
- **Automatic Backups & Hardened Dry-Run:** Takes a timestamped backup before every install; `--dry-run` is regression-tested to modify zero files and zero settings.

---

## Contributing & Changelog

Bug reports, distro compatibility fixes, and pull requests are welcome! Before opening a PR, verify the test suites pass locally:

```bash
cargo test --manifest-path rust/Cargo.toml   # Rust workspace unit tests
bash tests/run-tests.sh                      # Isolated sandbox integration tests
```

See [CHANGELOG.md](CHANGELOG.md) for full release history or open an issue on [GitHub Issues](https://github.com/realmadede/macKali/issues).

---

## Star history

<a href="https://www.star-history.com/#realmadede/macKali&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=realmadede/macKali&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=realmadede/macKali&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=realmadede/macKali&type=Date" />
 </picture>
</a>

---

## Attribution & License

- **Themes & Cursors:** [MacTahoe GTK](https://github.com/vinceliuice/MacTahoe-gtk-theme) (MIT), [MacTahoe Icons](https://github.com/vinceliuice/MacTahoe-icon-theme) (GPL-3.0), [WhiteSur GTK](https://github.com/vinceliuice/WhiteSur-gtk-theme) (MIT), [WhiteSur Icons](https://github.com/vinceliuice/WhiteSur-icon-theme) (GPL-3.0), and [WhiteSur Cursors](https://github.com/vinceliuice/WhiteSur-cursors) based on [capitaine-cursors](https://github.com/keeferrourke/capitaine-cursors) by Keefer Rourke.
- **Upstream GNOME Extensions:** Built with pinned, verified releases of [GlideDock](https://github.com/bquangthien25-hub/GlideDock), [MacOs-CC-Gnome](https://github.com/Keyunge/MacOs-CC-Gnome), [Blur My Shell](https://github.com/aunetx/blur-my-shell), [Rounded Window Corners Native](https://github.com/ztrahmet/rounded-window-corners) (with [Rounded Window Corners Reborn](https://github.com/flexagoon/rounded-window-corners) as automatic GNOME 46–47 fallback), [Compiz alike magic lamp effect](https://github.com/hermes83/compiz-alike-magic-lamp-effect), [Compiz windows effect](https://github.com/hermes83/compiz-windows-effect), and [Desktop Cube](https://github.com/Schneegans/Desktop-Cube).
- **License:** Released under the [GNU General Public License v3.0](LICENSE).

---

<div align="center">

<img src="assets/logo.svg" alt="macKali" width="36" height="36" />

<br />

Made for Linux GNOME · [Website](https://mackali.madede.workers.dev/) · [Report a bug](https://github.com/realmadede/macKali/issues) · Star the repo on [GitHub](https://github.com/realmadede/macKali) if macKali helps you

</div>
