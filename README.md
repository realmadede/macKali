<div align="center">

<img src="assets/logo.svg" alt="macKali logo" width="112" height="112" />

# macKali

**Your Linux GNOME, with the macOS Tahoe experience.**  
Native menu bar, Dynamic Island, live desktop widgets, Control Center, magnifying GlideDock, and a GTK4 Settings app — rootless, reversible, and never touches your system tools.

[![Release](https://img.shields.io/badge/RELEASE-v2.4.5-2ea44f?style=for-the-badge&logo=github)](https://github.com/realmadede/macKali/releases/tag/v2.4.5)
[![Build](https://img.shields.io/github/actions/workflow/status/realmadede/macKali/ci.yml?style=for-the-badge&label=CI)](https://github.com/realmadede/macKali/actions/workflows/ci.yml)
[![Website](https://img.shields.io/badge/WEBSITE-LIVE-0066eb?style=for-the-badge&logo=cloudflare&logoColor=white)](https://mackali.madede.workers.dev/)

![Linux GNOME](https://img.shields.io/badge/Linux-GNOME_46--51-367bf0?style=flat-square)
![Stack](https://img.shields.io/badge/built_with-Rust_%C2%B7_GJS_%C2%B7_Bash-e05d44?style=flat-square)
![Rootless](https://img.shields.io/badge/install-rootless_%C2%B7_reversible-2ea44f?style=flat-square)
[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0-blue?style=flat-square)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/realmadede/macKali?style=flat-square)](https://github.com/realmadede/macKali/stargazers)

[Install](#install) · [See it](#see-it) · [What gets installed](#what-gets-installed) · [Dynamic Island](docs/dynamic-island.md) · [Docs](#documentation) · [Website](https://mackali.madede.workers.dev/)

<br />

![macKali v2 Desktop with Live Widgets, Dynamic Island, and GlideDock](assets/desktop-dark.png)

</div>

> [!NOTE]
> **What a standard `./install.sh` includes vs. optional local assets:**
> - **Wallpapers:** Bundled `macKali` Light/Dark pair plus 4 curated 4K wallpapers (*Obsidian Spheres*, *Dolomites Lake*, *Alpine Meadow*, *Faroe Coast*). macOS Tahoe/Sequoia wallpapers are **not** bundled unless you import your own local `apple/` folder.
> - **Sounds & Icons:** Uses the bundled open-licensed `macKali` UI sound theme and the `MacTahoe` icon theme. macOS system sounds/alerts and the extra Apple app icon overlay are **not** bundled unless imported locally.
> - **Fonts (`SF Pro` / `SF Mono`):** Downloaded automatically from Apple’s CDN during install **only when `7zip` is installed (`sudo apt install 7zip`) and you are online**; otherwise macKali falls back cleanly to `Inter` / `Cantarell` / `JetBrains Mono`.
> - **Opt-in extras:** Login screen (`--with gdm`), Super as `⌘` shortcuts (`--with cmd-shortcuts`), and Liquid Glass (`--with liquid-glass`) stay off by default unless chosen in `--interactive` or **macKali Settings** (all user-level extensions including Wobbly windows and 3D Desktop Cube install by default).

<details>
<summary><b>Table of contents</b></summary>

- [Why macKali](#why-mackali)
- [See it](#see-it)
- [Install](#install)
- [What gets installed](#what-gets-installed)
- [Apple Fonts & Optional Local Assets](#apple-fonts--optional-local-assets)
- [Rollback & Uninstallation](#rollback--uninstallation)
- [For developers & architecture](#for-developers--architecture)
- [Documentation](#documentation)
- [Safety guarantees](#safety-guarantees)
- [Star history](#star-history)
- [Attribution & License](#attribution--license)

</details>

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
      <b>Live Desktop Widgets</b><br />
      Curved-bevel Liquid Glass World Clocks, live animated Weather, Sunset/Sunrise arc, Analog Clock, and Calendar with optional 360° gravity and DING icon avoidance.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <b>Searchable GTK4 Settings App</b><br />
      Native Rust + GTK4/libadwaita <code>macKali Settings</code> with a Trie + typo-tolerant search bar (<code>Ctrl+F</code>), native Dock &amp; Control Center controls (including Glass notifications), updates, backups, and one-click Pause/Resume.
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
      <img src="assets/island-calendar.png" alt="Dynamic Island Calendar" /><br />
      <b>Calendar &amp; Reminders</b> · Monthly grid, GNOME Calendar events, and quick local reminders
    </td>
    <td width="50%" valign="top">
      <img src="assets/island-notes.png" alt="Dynamic Island Quick Notes" /><br />
      <b>Quick Notes</b> · Instant scratchpad with one-click copy right from the notch
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/mackali-settings.png" alt="macKali Settings GTK4 App" /><br />
      <b>macKali Settings</b> · Native Rust + GTK4/libadwaita control panel for every component
    </td>
    <td width="50%" valign="top">
      <img src="assets/app-folder.png" alt="Kali App Overview and Frosted Folder" /><br />
      <b>App Overview &amp; Folders</b> · Frosted glass folders and Spotlight search on <code>Alt+Space</code>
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

Or from a SHA-256 verified archive on [GitHub Releases](https://github.com/realmadede/macKali/releases) (includes prebuilt `x86_64` and `arm64` Rust binaries—no Rust toolchain needed):

```bash
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.4.5/macKali-v2.4.5.tar.gz"
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.4.5/SHA256SUMS"
sha256sum -c SHA256SUMS
tar -xzf macKali-v2.4.5.tar.gz && cd macKali-v2.4.5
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

> Upgrading from **macKali v1.0.0**? Run `./install.sh --interactive` directly—no uninstall needed. macKali automatically backs up your setup, migrates Dash to Dock → GlideDock (keeping your pinned Kali apps), and installs MacTahoe alongside WhiteSur. **Log out and log back in once** on Wayland so GNOME Shell loads the updated extensions.

---

## What gets installed

<details>
<summary><b>macKali Shell Extension</b> · Menu bar, Dynamic Island, and Live Desktop Widgets</summary>

<br />

- **Top Menu Bar:** Top-left customizable logo menu (About, System Settings, macKali Settings, Force Quit, Sleep/Restart/Shut Down/Lock/Log Out), focused app menu, optional menu bar auto-hide, and standalone clipboard icon when the island is disabled.
- **Dynamic Island:** Screen recording, VPN/`tun0`, reverse-shell listeners (`nc`, `socat`, `pwncat`, Metasploit), active calls/mic indicator, `tmux`, proxy/`proxychains`, downloads, screenshots, MPRIS media, Pomodoro/custom timer, volume/brightness OSD, System tab (CPU graph, RAM, GPU, Disk used/free/I/O, network, top apps), Files, Calendar, Quick Notes, and memory-only Clipboard history (`Super+Shift+V`, cleared on lock). See [docs/dynamic-island.md](docs/dynamic-island.md).
- **Desktop Widgets:** World Clocks, ~38 FPS atmospheric Weather, Sunset/Sunrise solar arc, Analog Clock, and Monthly Calendar with drag-to-arrange, alignment, DING desktop-icon avoidance, and opt-in 360° gravity.

**What it changes:** Installs `mackali-shell@realmadede.github.io` under `~/.local/share/gnome-shell/extensions/` and stores its settings in user GSettings (`org.gnome.shell.extensions.mackali-shell`).

</details>

<details>
<summary><b>MacTahoe Theme & Circular Traffic Lights</b> · GTK3, GTK4/libadwaita, Firefox, Terminal &amp; Icons</summary>

<br />

- Installs pinned, SHA-256 verified **MacTahoe** Light/Dark GTK3, GTK4/libadwaita, Shell, icon, and cursor themes (with WhiteSur kept switchable).
- Applies 14px circular red/yellow/green traffic lights (left-aligned, no glyphs, hover glow) to GTK3 (including GNOME Terminal's seamless headerbar), GTK4/libadwaita, and Firefox (`userChrome.css`).

**What it changes:** Writes user themes/icons under `~/.local/share/{themes,icons}/`, appends marked CSS blocks to `~/.config/gtk-{3,4}.0/gtk.css`, and sets `org.gnome.desktop.wm.preferences button-layout` (all backed up and reversed on uninstall).

</details>

<details>
<summary><b>GlideDock, Control Center, Blur &amp; Rounded Corners</b> · Pinned upstream GNOME extensions</summary>

<br />

- **GlideDock:** Centered bottom dock with magnification that preserves your existing pinned Kali favorites.
- **MacOs-CC-Gnome:** Top-right macOS Control Center + Spotlight search (`Alt+Space`).
- **Blur My Shell &amp; Rounded Window Corners Reborn:** Subtle blur + 15px rounded corners (with panel/notification blur kept off to avoid dark top-bar artifacts).

**What it changes:** Installs pinned, hash-verified extensions under `~/.local/share/gnome-shell/extensions/` and records a per-extension baseline in `~/.config/macKali/extensions-state.json`.

</details>

<details>
<summary><b>mackalid &amp; macKali Settings</b> · Native Rust daemon and GTK4 control panel</summary>

<br />

- **`mackalid`:** Lightweight systemd user service watching `color-scheme` to keep GTK3/GTK4/Shell themes, Terminal chrome, and icons synced on Light/Dark switches, plus a 24-hour GitHub Release update checker.
- **`macKali Settings`:** Multi-page GTK4 + Libadwaita app for live configuration, wallpaper/sound pickers, backups, updates, and scoped uninstallation.

**What it changes:** Installs binaries to `~/.local/bin/{mackalid,mackali-settings}`, a desktop entry to `~/.local/share/applications/`, and a user service to `~/.config/systemd/user/mackalid.service`.

</details>

---

## Apple Fonts & Optional Local Assets

SF Pro and SF Mono are fetched automatically from Apple’s official CDN during install **when `7zip` is installed** (`sudo apt install 7zip` on Debian/Ubuntu/Kali, or `sudo dnf install 7zip` on Fedora) and you are online — otherwise macKali uses `Inter` / `Cantarell` / `JetBrains Mono`. **Most users do not need to do anything else here.**

<details>
<summary><strong>Optional: using your own local <code>apple/</code> asset folder</strong> (skip if you don't have one)</summary>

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
    cli --> rust["Rust Workspace<br/>mackalid · mackali-settings (GTK4)"]
    ext --> gsettings["User GSettings / dconf"]
    rust --> gsettings
```

| Entry / Script | What it does |
|---|---|
| `./install.sh` | Profile-driven installer (`--interactive`, `--all`, `--dry-run`, `--check`, `--update`) |
| `scripts/appearance.sh` | Applies presets, traffic lights, fonts, sounds, and records baseline snapshots |
| `scripts/extensions-manager.sh` | Installs pinned, SHA-256 verified EGO/GitHub/bundled GNOME extensions |
| `scripts/pack-extension.sh` | Validates and packs the `extensions.gnome.org` `.shell-extension.zip` bundle |
| `scripts/providers/` | Modular providers (`mactahoe`, `apple-assets`, `mackalid`, `wallpaper`, `terminal`, `gdm`, `qt`) |
| `tests/run-tests.sh` | 90+ isolated sandbox tests covering dry-run, backups, rollback, and extension static checks |

---

## Documentation

- [Installation Guide](docs/installation.md) — Automated, interactive, dry-run, and release archive workflows
- [Dynamic Island Guide](docs/dynamic-island.md) — Activities, tabs, privacy guarantees, and known limits
- [Customization Guide](docs/customization.md) — Tuning macKali Settings, themes, wallpapers, dock, and fonts
- [Extensions & Compatibility](docs/extensions.md) — Pinned v2 extensions and 4-tier GNOME compatibility engine
- [Architecture](docs/architecture.md) — Repository layout, Bash/GJS/Rust split, and design principles
- [Safety & Complete Removal](docs/safety-and-removal.md) — Rootless safety guarantees, testing tiers, and rollback
- [Troubleshooting & FAQ](docs/troubleshooting.md) — Per-app traffic lights, Wayland/X11 tips, Qt/Flatpak/Electron setup, and TTY recovery

---

## Safety guarantees

- **Rootless by Default:** Runs entirely in `~/.local/share`, `~/.config`, and user `dconf`. Only opt-in extras (`--with gdm`, `--with cmd-shortcuts`) ask for elevation once and keep byte-for-byte backups.
- **Kali Tools Untouched:** Never modifies APT repositories, packages, network settings, or pentesting tools, and strictly preserves pinned dock favorites.
- **Automatic Backups & Hardened Dry-Run:** Takes a timestamped backup before every install; `--dry-run` is regression-tested to modify zero files and zero settings.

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

- **Cursors:** MacTahoe cursors (default) and bundled WhiteSur cursors (based on `capitaine-cursors` by Keefer Rourke).
- **Upstream Projects:** Built with pinned, verified releases of [MacTahoe GTK/Icons](https://github.com/vinceliuice/MacTahoe-gtk-theme), [GlideDock](https://github.com/bquangthien25-hub/GlideDock), [MacOs-CC-Gnome](https://github.com/Keyunge/MacOs-CC-Gnome), [Blur My Shell](https://github.com/aunetx/blur-my-shell), and [Rounded Window Corners Reborn](https://github.com/flexagoon/rounded-window-corners).
- **License:** Released under the [GNU General Public License v3.0](LICENSE).

---

<div align="center">

<img src="assets/logo.svg" alt="macKali" width="36" height="36" />

<br />

Made for Linux GNOME · [Website](https://mackali.madede.workers.dev/) · [Report a bug](https://github.com/realmadede/macKali/issues) · Star the repo on [GitHub](https://github.com/realmadede/macKali) if macKali helps you

</div>
