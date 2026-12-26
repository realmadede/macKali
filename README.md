# macKali

macOS look and feel for Kali Linux GNOME. Rootless by default, backed up before every change, and never touches your Kali tools.

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Release: v2.3.5](https://img.shields.io/badge/Release-v2.3.5-success.svg)](https://github.com/realmadede/macKali/releases)
[![macKali CI](https://github.com/realmadede/macKali/actions/workflows/ci.yml/badge.svg)](https://github.com/realmadede/macKali/actions/workflows/ci.yml)
[![Website](https://img.shields.io/badge/Website-mackali.madede.workers.dev-blue.svg)](https://mackali.madede.workers.dev/)
[![GitHub stars](https://img.shields.io/github/stars/realmadede/macKali?style=social)](https://github.com/realmadede/macKali/stargazers)

![macKali v2 Desktop with Live Widgets, Dynamic Island, and GlideDock](assets/desktop-dark.png)

> [!NOTE]
> **What a standard installation (`./install.sh`) includes vs. what it will not have by default:**
> - **Wallpapers:** Uses the bundled `macKali` Light/Dark pair plus 4 curated 4K wallpapers (*Obsidian Spheres*, *Dolomites Lake*, *Alpine Meadow*, *Faroe Coast*) — macOS Tahoe / Sequoia wallpapers are **not** bundled unless you import your own local `apple/` folder.
> - **Sounds:** Uses the bundled `macKali` UI sound theme — macOS system sounds and alert tones (`Tink`, `Glass`, `Pop`, etc.) are **not** bundled unless imported locally.
> - **App icons:** Uses the standard `MacTahoe` icon theme — the extra macOS app icon overlay (`macKali-Dark` / `macKali-Light`) is **not** included unless imported locally.
> - **Fonts (`SF Pro` / `SF Mono`):** Downloaded automatically during install **only when `7zip` is installed (`sudo apt install 7zip`) and you are online**; otherwise macKali falls back to `Inter` / `Cantarell` / `JetBrains Mono`.
> - **Opt-in extras:** Login screen (`--with gdm`), Super as `⌘` shortcuts (`--with cmd-shortcuts`), Wobbly windows (`--with wobbly`), 3D Desktop Cube (`--with cube`), and Liquid Glass (`--with liquid-glass`) are off by default unless chosen in `--interactive` or **macKali Settings**.
>
> See [Apple Fonts & Optional Local Assets](#5-apple-fonts--optional-local-assets) and [docs/installation.md](docs/installation.md#what-a-normal-installation-includes-and-what-it-doesnt) for full details.

## What's in v2

- **MacTahoe look & auto Light/Dark** — MacTahoe GTK3, GTK4/libadwaita, icons, cursors, and Shell theme synced automatically by `mackalid` (WhiteSur stays switchable in Settings).
- **Menu bar & Dynamic Island** — Top-left logo menu, focused app menu, and a centered Dynamic Island for VPN/`tun0`, reverse-shell listeners, downloads, screenshots, media, timer, system monitor, and memory-only clipboard history ([details & limits](docs/dynamic-island.md)). Turn the island off and clipboard history moves to a menu bar icon (`Super+Shift+V`).
- **Control Center, Spotlight & GlideDock** — Control Center pinned top-right, Spotlight on `Alt+Space`, and a magnifying bottom dock (`GlideDock`) that preserves your pinned Kali apps.
- **Circular 14px traffic lights** — Red/yellow/green circles with hover glow and no glyphs across GTK3 (Terminal), GTK4/libadwaita, and Firefox.
- **macKali Settings app** — Native Rust + GTK4/libadwaita window to change appearance, Liquid Glass, menu bar, island, dock, animations, fonts/sounds, updates, backups, and uninstall live.
- **Fonts, sounds & opt-in extras** — Downloads SF Pro/SF Mono directly from Apple on your machine, bundles an open-licensed UI sound theme (`themes/sounds/macKali`) and 4 curated 4K wallpapers, checks Quick Look (GNOME Sushi), and keeps heavy or root extras (`--with liquid-glass`, `--with gdm`, `--with cmd-shortcuts`, `--with wobbly`, `--with cube`) opt-in.

![macKali Dynamic Island Now Playing with Live Desktop Widgets](assets/dynamic-island.png)

| Dynamic Island · Calendar | Dynamic Island · Quick Notes |
| :---: | :---: |
| ![Dynamic Island Calendar](assets/island-calendar.png) | ![Dynamic Island Quick Notes](assets/island-notes.png) |

| Control Center & Live Widgets | Kali App Overview & Frosted Folder |
| :---: | :---: |
| ![Control Center](assets/control-center.png) | ![Frosted App Folder](assets/app-folder.png) |

| macKali Settings App (GTK4) | Glass Battery Popover |
| :---: | :---: |
| ![macKali Settings](assets/mackali-settings.png) | ![Battery Popover](assets/battery-menu.png) |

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
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.3.5/macKali-v2.3.5.tar.gz"
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.3.5/SHA256SUMS"
sha256sum -c SHA256SUMS
tar -xzf macKali-v2.3.5.tar.gz && cd macKali-v2.3.5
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

# Download, verify, and run the v2.3.5 installer directly over v1:
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.3.5/macKali-v2.3.5.tar.gz"
curl -sLO "https://github.com/realmadede/macKali/releases/download/v2.3.5/SHA256SUMS"
sha256sum -c SHA256SUMS
tar -xzf macKali-v2.3.5.tar.gz && cd macKali-v2.3.5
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

SF Pro and SF Mono are fetched automatically from Apple's official developer CDN during install **when `7zip` is installed (`sudo apt install 7zip`) and you have internet access** (otherwise macKali falls back cleanly to Inter / Cantarell / JetBrains Mono).

A standard installation does **not** include macOS Tahoe/Sequoia wallpapers, macOS system/alert sounds, or the extra macOS app icon overlay. If you have a local `apple/` folder (`fonts/`, `icons/`, `sounds/`, `wallpapers/`) anywhere on your PC, move it once into macKali's permanent user folder so it survives `Downloads` cleanup and future updates automatically:

```bash
mkdir -p ~/.local/share/macKali
mv /path/to/apple ~/.local/share/macKali/apple
```

**Fresh install (auto-detected, one command):**
```bash
./install.sh --full --yes
```

**Already installed macKali:**
```bash
# 1. Import SF fonts, macOS sounds, and Tahoe day/night wallpapers
./scripts/providers/apple-assets-provider.sh --install

# 2. Build & apply the Apple app icon overlay (icons/goldengate)
./scripts/providers/mactahoe-provider.sh --install --overlay

# 3. Register Tahoe wallpapers in GNOME & macKali Settings
./scripts/providers/wallpaper-provider.sh --register

# 4. Apply fonts, sounds, Tahoe wallpapers, icon overlay, and Control Center pair
./scripts/appearance.sh --preset mactahoe-dark --yes   # or --preset mactahoe-light
```

Optional extras: sync your login screen wallpaper in **macKali Settings → Login Screen → Sync** (or `./scripts/providers/gdm-provider.sh --install --wallpaper`), enable the macOS Terminal profile in **macKali Settings → Appearance → Terminal profile**, verify with `./scripts/providers/apple-assets-provider.sh --check`, and **log out and log back in once** on Wayland so GNOME Shell, traffic lights, fonts, and the icon overlay reload cleanly.

*(Prefer to leave the folder in another directory? Prefix commands with `MACKALI_APPLE_ASSETS=/path/to/apple` or place it at `local-assets/apple/` inside the repo.)*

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
└── tests/                      # 92-test isolated sandbox suite + nested preview helper
```

---

## Documentation

- [Installation Guide](docs/installation.md) — Automated, interactive, dry-run, and release archive workflows
- [Dynamic Island Guide](docs/dynamic-island.md) — Activities, tabs, privacy guarantees, and known limits
- [Customization Guide](docs/customization.md) — Tuning macKali Settings, themes, wallpapers, dock, and fonts
- [Extensions & Compatibility](docs/extensions.md) — Pinned v2 extensions and 4-tier GNOME compatibility engine
- [Architecture](docs/architecture.md) — Repository layout, Bash/GJS/Rust split, and design principles
- [Safety & Complete Removal](docs/safety-and-removal.md) — Rootless safety guarantees, testing tiers, and rollback
- [Troubleshooting & FAQ](docs/troubleshooting.md) — Diagnosing missing traffic lights per app, Wayland/X11 tips, Qt/Flatpak/Electron setup, and emergency TTY recovery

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

---

If you like macKali, please consider starring the repo on [GitHub](https://github.com/realmadede/macKali).
