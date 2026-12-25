# macKali

**Turn Kali Linux GNOME into a macOS Tahoe desktop — with a Mac menu bar, Dynamic Island, Control Center, magnifying GlideDock, circular traffic lights, and a native GTK4 Settings app — while staying rootless by default and never touching Kali's security tools.**

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Platform: Kali Linux | GNOME](https://img.shields.io/badge/Platform-Kali%20Linux%20%7C%20GNOME-blueviolet.svg)](#)
[![Release: v2.0.0](https://img.shields.io/badge/Release-v2.0.0-success.svg)](https://github.com/realmadede/macKali/releases)
[![macKali CI](https://github.com/realmadede/macKali/actions/workflows/ci.yml/badge.svg)](https://github.com/realmadede/macKali/actions/workflows/ci.yml)
[![Live Showcase](https://img.shields.io/badge/Live%20Showcase-mackali.madede.workers.dev-success.svg)](https://mackali.madede.workers.dev/)

🌐 **Live Showcase Portal**: [https://mackali.madede.workers.dev/](https://mackali.madede.workers.dev/)

---

## Highlights in v2.0.0

- **One Profile, Zero Hassle**: Everything on by default (`profiles/default.json`) except GPU-heavy or opt-in extras (**Liquid Glass**, **Wobbly Windows**, **Desktop Cube**, **GDM Login Screen**). Customize at install time with `--with` / `--without` or interactively with `./install.sh --interactive`.
- **MacTahoe Look & Automatic Light/Dark**: Pinned MacTahoe GTK3/GTK4/libadwaita themes, icons, cursors, and GNOME Shell theme, kept in sync with Light/Dark mode by **`mackalid`** (Rust user service). WhiteSur stays available in Settings.
- **Circular Traffic Lights Everywhere**: Exact 14px macOS-proportioned circles with hover glow and no glyphs across GTK3 (including GNOME Terminal and maximized windows), GTK4/libadwaita, and Firefox.
- **Mac Menu Bar & Dynamic Island** ([docs/dynamic-island.md](docs/dynamic-island.md)):
  - Logo menu (About, System Settings, Force Quit, Power actions) + focused app name on the left.
  - **Dynamic Island** in the center: screen recording, VPN/`tun0`, reverse-shell listener connections (`nc`, `socat`, `pwncat`, Metasploit), media controls, volume/brightness OSD, battery, timer, downloads, screenshots, calendar, focus, plus clickable **Now / Calendar / Clipboard / System / Files** tabs that auto-close when you move away.
  - **Clipboard Fallback**: If you disable the Dynamic Island, clipboard history (`Super+Shift+V`, memory-only, cleared on screen lock) automatically moves to a compact menu bar icon.
- **Control Center, Notification Center & Spotlight**: Integrated `MacOs-CC-Gnome` with Control Center pinned to the far-right corner and Spotlight on `Alt+Space`.
- **GlideDock, Blur & Animations**: Magnifying bottom dock (`GlideDock`, preserving your pinned Kali apps), frosted Blur My Shell with optional **Liquid Glass**, rounded corners on every window, and Magic Lamp minimize.
- **macKali Settings App** (`mackali-settings`, Rust + GTK4/libadwaita): Live graphical settings for **Appearance**, **Menu Bar**, **Dynamic Island**, **Dock**, **Animations**, **Fonts & Sounds**, **Keyboard (opt-in ⌘ shortcuts)**, **Login Screen (GDM)**, and **General** (update check, one-click update, backups, restore, uninstall), with multi-window (`New Window`) support in GlideDock.
- **Apple Fonts & Open UI Sound Fallback**: `apple-assets-provider.sh` downloads **SF Pro** and **SF Mono** directly from Apple onto your own machine at install time, and installs macKali's own open-licensed subtle UI sound theme (`themes/sounds/macKali`) when local Apple sounds are not present. Apple assets are never committed or shipped; users who have local macOS sounds, wallpapers, or icons can import them with `--from DIR`.
- **Quick Look & Opt-in Login Screen**: Checks for GNOME Sushi (`Space` to preview files in Files) and offers an opt-in MacTahoe GDM login screen (`--with gdm` or Settings → Login Screen) built as your user with a single elevation prompt and byte-for-byte revert.

---

## Preview

![macKali v2 Dark Desktop with Dynamic Island and GlideDock](assets/desktop-dark.png)

| Control Center (Dark) | Light Mode |
| :---: | :---: |
| ![Control Center](assets/control-center.png) | ![Light Mode](assets/desktop-light.png) |

| Logo Menu Bar | macKali Settings App (GTK4) |
| :---: | :---: |
| ![Menu Bar](assets/menu-bar.png) | ![macKali Settings](assets/mackali-settings.png) |

---

## Quickstart & Installation

### 1. Interactive Installer (Recommended)

```bash
git clone https://github.com/realmadede/macKali.git
cd macKali
./install.sh --interactive
```

Or from a verified release archive on [GitHub Releases](https://github.com/realmadede/macKali/releases):

```bash
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.0.0/macKali-v2.0.0.tar.gz"
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.0.0/SHA256SUMS"
sha256sum -c SHA256SUMS
tar -xzf macKali-v2.0.0.tar.gz && cd macKali-v2.0.0
./install.sh --interactive
```

### 2. Non-Interactive Installation

```bash
# Preview every action with zero changes:
./install.sh --dry-run

# Install the default v2 profile (creates an automatic backup first):
./install.sh --all

# Enable opt-in components (e.g. Liquid Glass, GDM login screen, Light mode):
./install.sh --with liquid-glass --with gdm --mode light

# Skip any default component:
./install.sh --without blur --without rounded-corners
```

Log out and back in once after installing so GNOME Shell loads the new extensions.

### 3. Upgrading from macKali v1.0.0

Already running **macKali v1.0.0**? You do **not** need to uninstall v1 first — macKali v2 automatically backs up your current setup, migrates Dash to Dock → GlideDock (preserving your pinned Kali apps), installs MacTahoe alongside WhiteSur, and keeps all your v1 backups intact.

**If you installed via Git clone:**
```bash
cd macKali
git pull origin main
./install.sh --interactive
```

**If you installed from a v1.0.0 release archive:**
```bash
# Check for the new release:
./install.sh --check-update

# Download, verify, and run the v2.0.0 installer directly over v1:
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.0.0/macKali-v2.0.0.tar.gz"
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.0.0/SHA256SUMS"
sha256sum -c SHA256SUMS
tar -xzf macKali-v2.0.0.tar.gz && cd macKali-v2.0.0
./install.sh --interactive
```

Then **log out and back in once** so GNOME Shell loads the new v2 extensions (and restart Firefox).

### 4. Check Compatibility & Updates

```bash
./install.sh --check          # Inspect Kali/GNOME version and extension compatibility
./install.sh --check-update   # Check GitHub Releases for a newer version
./install.sh --update         # Verify SHA-256 and update macKali automatically
```

### 5. Apple Fonts & Optional Local Assets

SF Pro and SF Mono are fetched automatically from Apple's official developer CDN during install (falling back cleanly to Inter/Cantarell if offline). If you have your own local macOS sounds, wallpapers, or app icons, import them rootlessly into your home directory:

```bash
./scripts/providers/apple-assets-provider.sh --install --from /path/to/your/apple-assets
```

### 6. Rollback & Uninstallation

```bash
# Scoped uninstall (reverses only macKali-managed files/settings; preserves unrelated changes):
./scripts/uninstall.sh

# Restore full pre-installation GNOME snapshot:
./scripts/restore.sh
# or:
./scripts/uninstall.sh --restore-backup

# Full reset & cache purge:
./scripts/uninstall.sh --purge
```

---

## Repository Structure

```
macKali/
├── install.sh / build.sh       # Root entry points (v2 flags + backward-compatible cursors)
├── profiles/default.json       # Single v2 profile and component defaults
├── shell-extension/            # Bundled macKali Shell GNOME extension (menu bar + Dynamic Island)
├── rust/                       # Cargo workspace
│   ├── mackalid/               # Light/dark theme & libadwaita CSS daemon (systemd user service)
│   └── mackali-settings/       # Native GTK4 + libadwaita macKali Settings app
├── scripts/                    # Installer, TUI, backup/restore, uninstall, compat-check, packaging
│   └── providers/              # MacTahoe, Apple assets, GDM, mackalid, logo, wallpapers, Qt, WhiteSur
├── extensions/manifests/       # Pinned & SHA-256 verified extension manifests (GNOME 45–50+)
├── config/                     # dconf templates & GTK3/GTK4/Firefox traffic-light CSS
├── themes/                     # Bundled 4K day/night wallpapers & WhiteSur vector cursors
├── docs/                       # Detailed guides (installation, dynamic island, safety, troubleshooting)
└── tests/                      # 89-test isolated sandbox suite + nested preview helper
```

---

## Documentation

- [Installation Guide](docs/installation.md) — Automated, interactive, dry-run, and release archive workflows
- [Dynamic Island Guide](docs/dynamic-island.md) — Activities, tabs, privacy guarantees, and known limits
- [Customization Guide](docs/customization.md) — Tuning macKali Settings, themes, wallpapers, dock, and fonts
- [Extensions & Compatibility](docs/extensions.md) — Pinned v2 extensions and 4-tier GNOME compatibility engine
- [Architecture](docs/architecture.md) — Repository layout, Bash/GJS/Rust split, and design principles
- [Safety & Complete Removal](docs/safety-and-removal.md) — Rootless safety guarantees, testing tiers, and rollback
- [Troubleshooting & FAQ](docs/troubleshooting.md) — Wayland/X11 tips, Qt apps, and emergency TTY recovery
- [v2.0.0 Roadmap](docs/v2-roadmap.md) — Full v2 architecture decisions and milestone log

---

## Safety Guarantees

- **Rootless by Default**: Runs entirely in `~/.local/share`, `~/.config`, and user `dconf`. Only the opt-in GDM login screen (`--with gdm`) asks for elevation once and keeps a byte-for-byte backup of the original `.gresource`.
- **Kali Tools Untouched**: Never modifies APT repositories, packages, network settings, or pentesting tools, and strictly preserves pinned dock favorites.
- **Automatic Backups & Hardened Dry-Run**: Takes a timestamped backup before every install; `--dry-run` is verified by automated tests to modify zero files and zero settings.

---

## Attribution & License

- **Cursors**: MacTahoe cursors (default) and bundled WhiteSur cursors (inspired by macOS, based on `capitaine-cursors` by Keefer Rourke).
- **Upstream Projects**: Built with pinned, verified releases of [MacTahoe GTK/Icons](https://github.com/vinceliuice/MacTahoe-gtk-theme), [GlideDock](https://github.com/bquangthien25-hub/GlideDock), [MacOs-CC-Gnome](https://github.com/Keyunge/MacOs-CC-Gnome), [Blur My Shell](https://github.com/aunetx/blur-my-shell), and [Rounded Window Corners Reborn](https://github.com/flexagoon/rounded-window-corners).
- **License**: Released under the [GNU General Public License v3.0](LICENSE).
