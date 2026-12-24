# macKali Architecture and Repository Organization

## Overview

**macKali v2** transforms Kali Linux GNOME into a macOS Tahoe desktop using three clean, purpose-built layers:

1. **Bash Engine (`install.sh`, `scripts/`)**: Rootless installation, TUI wizard, backups, scoped uninstall, compatibility checks, and asset providers — zero Rust toolchain needed for release-archive users.
2. **GNOME Shell Extension (`shell-extension/`)**: Written in GJS (ES modules, required by GNOME Shell) for the top menu bar, logo menu, focused app menu, Dynamic Island, Control Center far-right placement, menu bar auto-hide, and standalone menu bar clipboard fallback.
3. **Rust Tools (`rust/`)**:
   - **`mackalid`**: Lightweight systemd user service watching `org.gnome.desktop.interface color-scheme` to keep MacTahoe GTK/shell themes, icon overlays, and `~/.config/gtk-4.0/gtk.css` libadwaita imports in sync.
   - **`mackali-settings`**: Native GTK4 + libadwaita Settings application with live GSettings bindings and asynchronous maintenance actions.

---

## Directory Hierarchy

```
macKali/
├── install.sh / build.sh               # Root entry points (v2 flags + legacy cursor build)
├── VERSION                             # Single authoritative version source
├── profiles/
│   └── default.json                    # Single v2 profile and component defaults
├── shell-extension/
│   └── mackali-shell@realmadede.github.io/
│       ├── extension.js                # Entry point: menu bar, island, clipboard fallback, topbar
│       ├── menubar.js                  # Logo menu & focused app menu
│       ├── topbar.js                   # Control Center far-right guard & menu bar auto-hide
│       ├── island/                     # Dynamic Island (island.js, activities.js, tabs.js, extras.js)
│       ├── schemas/                    # Compiled GSettings schema
│       └── stylesheet.css              # Menu bar & Dynamic Island styling
├── rust/
│   ├── Cargo.toml                      # Cargo workspace
│   ├── mackalid/                       # Light/dark follower daemon + unit tests
│   └── mackali-settings/               # GTK4 + libadwaita Settings app (multi-window, 8 pages)
├── scripts/
│   ├── install.sh                      # Profile-driven installer engine
│   ├── tui-installer.sh                # Whiptail / dialog / plain-ANSI interactive checklist
│   ├── appearance.sh                   # Appearance, fonts, sounds, traffic lights & snapshots
│   ├── extensions-manager.sh           # Pinned EGO/GitHub/git/bundled extension manager
│   ├── compat-check.sh                 # 4-tier GNOME compatibility engine
│   ├── backup.sh / restore.sh          # Timestamped dconf/gsettings snapshots
│   ├── uninstall.sh                    # Scoped reversal, full restore, or nuclear purge
│   ├── package-release.sh              # Reproducible tarball & SHA256SUMS packager
│   ├── dev/gen-traffic-lights.py       # Single source generator for GTK3, GTK4 & Firefox CSS
│   └── providers/                      # mactahoe, apple-assets, gdm, mackalid, logo, wallpaper, gtk, icon, qt
├── extensions/
│   ├── manifest-schema.json            # Manifest schema (EGO, GitHub zip, git commit, bundled)
│   └── manifests/                      # Pinned manifests for GlideDock, CC, Blur, Corners, Shell, Compiz
├── config/
│   ├── gnome/                          # GTK3/GTK4 traffic lights CSS & base dconf templates
│   ├── firefox/                        # Firefox circular traffic lights CSS
│   ├── blur/                           # Blur My Shell & Liquid Glass dconf presets
│   ├── dock/                           # GlideDock (v2) & Dash to Dock (legacy) dconf templates
│   ├── control-center/                 # MacOs-CC-Gnome default pairing
│   ├── rounded/                        # Rounded Window Corners config (including maximized windows)
│   ├── shell/                          # MacTahoe 24px panel overrides
│   ├── icons/                          # Optional local Golden Gate app icon map
│   └── animations/                     # Magic Lamp, Wobbly Windows, Desktop Cube configs
├── themes/                             # Bundled 4K day/night wallpapers & WhiteSur cursors
├── docs/                               # User & architecture guides
└── tests/                              # 89-test sandboxed test suite + headless GNOME preview helper
```

---

## Architectural Principles

1. **Rootless by Default**: Themes, icons, fonts, sounds, extensions, and binaries install under `~/.local/` and `~/.config/`. Only the opt-in GDM login screen (`gdm-provider.sh`) builds the `.gresource` as your user and uses a single elevation step to back up and copy it.
2. **Pinned & Verified Upstream Components**: Third-party archives and commits (MacTahoe, GlideDock, MacOs-CC-Gnome, EGO extensions) are pinned and SHA-256 verified before installation.
3. **Zero Proprietary Redistribution**: Apple fonts, sounds, wallpapers, and icons are never committed to Git or bundled in releases. `apple-assets-provider.sh` fetches SF Pro/SF Mono directly from Apple onto the user's machine or imports user-supplied local assets.
4. **Scoped Reversibility & Hardened Dry-Run**: Every modified setting records a pre-macKali baseline snapshot so `uninstall.sh` reverses only macKali's changes while keeping unrelated user tweaks intact. `--dry-run` is regression-tested to modify zero files and zero settings.
5. **Forward-Compatible GNOME Detection**: Extensions are evaluated independently across four tiers (`VERIFIED_COMPATIBLE`, `REPORTED_COMPATIBLE`, `UNSUPPORTED`, `COMPATIBILITY_UNKNOWN`) so an incompatible extension on a future GNOME release never blocks the rest of the desktop setup.
