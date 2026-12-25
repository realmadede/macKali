# macKali Installation Guide

This document covers the interactive, non-interactive, dry-run, and release-archive workflows for deploying **macKali v2** on Kali Linux GNOME.

---

## Prerequisites

- **Operating System**: Kali Linux Rolling (or Debian/Ubuntu-based GNOME desktop)
- **Desktop Environment**: GNOME Shell (tested on GNOME 50 Wayland; universal assets work across GNOME 45+)
- **Recommended Packages**:
  ```bash
  sudo apt install -y dconf-cli jq git python3 curl p7zip-full
  ```
- **Optional for Quick Look** (Space-to-preview in Files):
  ```bash
  sudo apt install -y gnome-sushi
  ```
- **Optional if building Rust tools locally** (release archives ship prebuilt `x86_64` binaries in `bin/`):
  ```bash
  sudo apt install -y cargo rustc pkg-config libglib2.0-dev libgtk-4-dev libadwaita-1-dev
  ```

---

## Try Before You Install (Zero-Change Dry-Run)

Every installer workflow supports read-only inspection and simulation that modifies **zero files and zero settings**:

```bash
# 1. Inspect GNOME version, session type, and extension compatibility:
./install.sh --check

# 2. Simulate the default v2 profile (0 files/settings changed):
./install.sh --dry-run

# 3. Walk through the interactive TUI checklist in dry-run mode:
./install.sh --interactive --dry-run

# 4. Preview circular traffic-light CSS and appearance changes only:
./scripts/appearance.sh --preview
```

> [!TIP]
> See [Safety & Removal](safety-and-removal.md#3-how-to-test-mackali-safely-before-installing-zero-risk-evaluation) for testing inside a temporary `HOME` sandbox or a secondary Linux user account.

---

## Workflow 1: Verified Release Archive (Recommended for End Users)

Standalone release archives include prebuilt `x86_64` binaries for `mackalid` and `mackali-settings` (no Rust toolchain needed):

```bash
VERSION="2.2.1"
curl -sLO "https://github.com/realmadede/macKali/releases/download/v${VERSION}/macKali-v${VERSION}.tar.gz"
curl -sLO "https://github.com/realmadede/macKali/releases/download/v${VERSION}/SHA256SUMS"

# Verify SHA-256 integrity
sha256sum -c SHA256SUMS

# Extract and launch the interactive installer
tar -xzf "macKali-v${VERSION}.tar.gz"
cd "macKali-v${VERSION}"
./install.sh --interactive
```

---

## Workflow 2: Git Clone Workflow

```bash
git clone https://github.com/realmadede/macKali.git
cd macKali
./install.sh --interactive
```

The interactive TUI uses `whiptail` or `dialog` when available and falls back cleanly to plain ANSI terminal prompts.

---

## Workflow 3: Non-Interactive Profile Installation

macKali v2 uses a single profile ([`profiles/default.json`](../profiles/default.json)). Everything is enabled by default except opt-in components (`liquid-glass`, `gdm`, `wobbly`, `cube`):

```bash
# Install default v2 profile (automatic backup enabled by default):
./install.sh --all

# Start in Light mode with Liquid Glass enabled:
./install.sh --with liquid-glass --mode light

# Include the opt-in MacTahoe GDM login screen (asks for sudo once):
./install.sh --with gdm

# Skip specific components:
./install.sh --without blur --without rounded-corners

# Skip backup (not recommended):
./install.sh --all --no-backup
```

After installation finishes, **log out and log back in once** so GNOME Shell loads the newly installed extensions, and **restart Firefox** to apply the MacTahoe + macKali titlebar styling.

---

## Apple Fonts & Optional Local Assets

Apple's proprietary files are never committed to Git or bundled in releases. Instead, `scripts/providers/apple-assets-provider.sh` installs them locally into `$HOME`:

- **SF Pro & SF Mono fonts**: Downloaded automatically from Apple's official developer CDN (`developer.apple.com/fonts`) during install. If offline, macKali falls back cleanly to open fonts (Inter / Cantarell).
- **Optional sounds, Tahoe wallpapers & app icons**: If you have your own local `apple` folder containing `fonts/`, `sounds/`, `wallpapers/`, and/or `icons/`, import and apply it rootlessly at any time:
  ```bash
  # 1. Import SF fonts, macOS sounds, and Tahoe day/night wallpapers
  ./scripts/providers/apple-assets-provider.sh --install --from /path/to/apple

  # 2. (Optional) Apply the Apple app icon overlay + Tahoe wallpapers right away
  MACKALI_APPLE_ASSETS=/path/to/apple ./scripts/providers/mactahoe-provider.sh --install --overlay
  ./scripts/appearance.sh --preset mactahoe-dark --yes
  ```
  Use `--preset mactahoe-light` if you prefer Light mode. Alternatively, place the folder at `local-assets/apple/` before running `./install.sh --all` so the installer picks it up automatically.

---

## Upgrading from macKali v1.0.0

You do **not** need to uninstall v1.0.0 before upgrading. Running the v2 installer over an existing v1 installation automatically:
- Keeps all existing v1 backups and takes a fresh pre-v2 snapshot before making changes.
- Migrates the dock from Dash to Dock to GlideDock while strictly preserving pinned Kali favorites.
- Installs MacTahoe alongside WhiteSur (switchable any time in **macKali Settings → Appearance**).
- Accepts legacy `--preset minimal|balanced|full` flags with a deprecation notice and applies the v2 profile.

### Option A: Upgrading a Git Clone
```bash
cd macKali
git pull origin main
./install.sh --interactive
```

### Option B: Upgrading from a v1.0.0 Release Archive
```bash
# 1. (Optional) Check for the latest release from your existing v1 folder:
./install.sh --check-update

# 2. Download and verify the v2.2.1 archive:
VERSION="2.2.1"
curl -sLO "https://github.com/realmadede/macKali/releases/download/v${VERSION}/macKali-v${VERSION}.tar.gz"
curl -sLO "https://github.com/realmadede/macKali/releases/download/v${VERSION}/SHA256SUMS"
sha256sum -c SHA256SUMS

# 3. Extract and run the v2 installer directly over v1:
tar -xzf "macKali-v${VERSION}.tar.gz"
cd "macKali-v${VERSION}"
./install.sh --interactive
```

After upgrading, **log out and log back in once** so GNOME Shell loads `mackali-shell`, GlideDock, and Control Center, and **restart Firefox** to pick up the updated circular traffic lights.

---

## Post-Install Management & Removal

- **Change any setting live**: Open **macKali Settings** from the dock or top-left logo menu (`macKali Settings…`).
- **Scoped uninstall** (reverses only macKali changes, keeping unrelated user customizations):
  ```bash
  ./scripts/uninstall.sh
  ```
- **Full snapshot restore**:
  ```bash
  ./scripts/restore.sh
  ```
