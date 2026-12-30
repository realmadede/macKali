# macKali Installation Guide

This document covers the interactive, non-interactive, dry-run, and release-archive workflows for deploying **macKali v2** on Linux GNOME.

---

## Prerequisites

- **Operating System**: Kali Linux Rolling (or Debian/Ubuntu-based GNOME desktop)
- **Desktop Environment**: GNOME Shell (tested on GNOME 50 Wayland; universal assets work across GNOME 45+)
- **Recommended Packages**:
  ```bash
  sudo apt install -y dconf-cli jq git python3 curl 7zip
  ```
  *(Note: `7zip` is required to extract `SF Pro` and `SF Mono` font packages during install; without it, macKali uses its fallback fonts.)*
- **Optional for Quick Look** (Space-to-preview in Files):
  ```bash
  sudo apt install -y gnome-sushi
  ```
- **Optional if building Rust tools locally** (release archives ship prebuilt `x86_64` binaries in `bin/`):
  ```bash
  sudo apt install -y cargo rustc pkg-config libglib2.0-dev libgtk-4-dev libadwaita-1-dev
  ```

---

## What a Normal Installation Includes (and What It Doesn't)

Running a standard `./install.sh --all` (or `./install.sh --interactive` with defaults) gives you the full macKali desktop layout, themes, extensions, Dynamic Island, GlideDock, Control Center, and `macKali Settings`. However, a standard install **will lack** certain media assets and opt-in features unless you provide them or enable them:

| Item | Standard `./install.sh` Install | How to Add / Enable |
| --- | --- | --- |
| **Wallpapers** | Bundled `macKali` Light/Dark wallpapers only (no Tahoe / Sequoia wallpapers) | Place your local `apple/` folder in `~/.local/share/macKali/apple` and run [Apple Fonts & Optional Local Assets](#apple-fonts--optional-local-assets) |
| **Sounds & Alert Tones** | Bundled `macKali` UI sound theme only (no `macOS` sound theme or alert tones) | Import from `~/.local/share/macKali/apple` (`apple-assets-provider.sh --install`) |
| **App Icons** | Standard `MacTahoe` icon theme (no extra 70-icon macOS app overlay) | Import from `~/.local/share/macKali/apple` (`mactahoe-provider.sh --install --overlay`) |
| **Fonts (`SF Pro` / `SF Mono`)** | Auto-downloaded during install **only if `7zip` is installed and you are online**; otherwise falls back to `Inter` / `Cantarell` / `JetBrains Mono` | Install `sudo apt install -y 7zip` and re-run `./scripts/providers/apple-assets-provider.sh --install` (or include `fonts/` in `~/.local/share/macKali/apple`) |
| **Opt-in Extras** | Login screen (`gdm`), Super as `⌘` (`cmd-shortcuts`), Liquid Glass (`liquid-glass`), Quick Share (`quick-share`), and LocalSend (`localsend`) are **off by default** | Select them in `./install.sh --interactive`, pass `--with <name>`, or install/toggle them in **macKali Settings** |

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
VERSION="2.6.3"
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

macKali v2 uses a single profile ([`profiles/default.json`](../profiles/default.json)). Everything is enabled by default except opt-in components (`liquid-glass`, `gdm`, `cmd-shortcuts`, `quick-share`, `localsend`):

```bash
# Install default v2 profile (automatic backup enabled by default):
./install.sh --all

# Start in Light mode with Liquid Glass enabled:
./install.sh --with liquid-glass --mode light

# Include native local Wi-Fi file sharing (Quick Share for Android / LocalSend for iPhone & all devices):
./install.sh --all --with quick-share --with localsend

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

`scripts/providers/apple-assets-provider.sh` installs fonts, sounds, and wallpapers under `$HOME`:

- **SF Pro & SF Mono fonts**: Downloaded automatically from `developer.apple.com/fonts` during install when `7zip` is installed (`sudo apt install -y 7zip` on Debian/Ubuntu/Kali, or `sudo dnf install -y 7zip` on Fedora) and you are online (falls back to Inter / Cantarell / JetBrains Mono if `7zip` is missing or you are offline).
- **Optional local `apple/` folder** *(skip this if you do not already have your own `apple/` folder)*: Move your existing `apple/` folder (`fonts/`, `icons/`, `sounds/`, `wallpapers/`) into `~/.local/share/macKali/apple` so it survives `Downloads` cleanups and updates (replace `<YOUR_APPLE_FOLDER>` with its real path on your machine):
  ```bash
  mkdir -p ~/.local/share/macKali
  mv "<YOUR_APPLE_FOLDER>" ~/.local/share/macKali/apple
  ```

### Fresh install with your local `apple/` folder (one command)

Once `~/.local/share/macKali/apple` is in place, run the normal installer:
```bash
./install.sh --all --yes
```
This automatically imports SF fonts, macOS sounds, and Tahoe day/night wallpapers, builds the `macKali-Dark` / `macKali-Light` Apple app icon overlay, registers the wallpapers in GNOME & macKali Settings, and applies the full MacTahoe preset.

*(If you prefer to keep the folder somewhere else, prefix the command with `MACKALI_APPLE_ASSETS="<YOUR_APPLE_FOLDER>" ./install.sh --all --yes` or place it at `local-assets/apple/` inside the repo.)*

### Applying your local `apple/` folder to an existing macKali install

After moving the folder to `~/.local/share/macKali/apple`, run:
```bash
# 1. Import SF fonts, macOS sounds, and Tahoe day/night wallpapers
./scripts/providers/apple-assets-provider.sh --install

# 2. Build & apply the Apple app icon overlay (icons/goldengate)
./scripts/providers/mactahoe-provider.sh --install --overlay

# 3. Register the Tahoe day/night wallpapers in GNOME & macKali Settings
./scripts/providers/wallpaper-provider.sh --register

# 4. Apply fonts, sounds, Tahoe wallpapers, icon overlay, and Control Center pair
./scripts/appearance.sh --preset mactahoe-dark --yes
```
Use `--preset mactahoe-light` if you prefer Light mode.

### Final steps & verification

1. **Optional extras**:
   - **Login screen wallpaper**: Open **macKali Settings → Login Screen** and click **Sync** (or run `./scripts/providers/gdm-provider.sh --install --wallpaper`).
   - **macOS Terminal profile**: Open **macKali Settings → Appearance → Terminal profile** and select **Follow system** or **Always Dark** (or pass `--with terminal-profile` during a fresh install).
2. **Verify imported assets**:
   ```bash
   ./scripts/providers/apple-assets-provider.sh --check
   ```
3. **Log out and log back in once** on Wayland so GNOME Shell, GTK/Libadwaita traffic lights, SF fonts, and the icon overlay all reload cleanly.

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
git fetch origin main && git reset --hard origin/main
./install.sh --interactive
```
*(Uses `git fetch` + `git reset --hard` so clones from v1.0.0 update cleanly even when branch history diverged. If you edited files inside the repo yourself, back them up or use Option B.)*

### Option B: Upgrading from a v1.0.0 Release Archive
```bash
# 1. (Optional) Check for the latest release from your existing v1 folder:
./install.sh --check-update

# 2. Download and verify the latest v2 archive:
VERSION="2.6.3"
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
