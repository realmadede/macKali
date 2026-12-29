# macKali Troubleshooting & FAQ

This guide addresses common questions, compatibility edge cases, and recovery procedures on Kali Linux.

---

## 1. Kali Linux Desktop Session

### Problem: Running XFCE instead of GNOME
Kali Linux default installations frequently use XFCE as the default lightweight desktop. macKali is specifically built for the **GNOME** desktop environment.

**Check your current desktop environment:**
```bash
echo $XDG_CURRENT_DESKTOP
```

**Resolution:**
If running XFCE, install GNOME Shell on Kali Linux:
```bash
sudo apt update
sudo apt install -y kali-desktop-gnome
```
At login (GDM), click the gear icon to select "GNOME" or "GNOME on Wayland".

---

## 2. Cursor Issues

### Problem: Cursors do not update in Flatpak or Snap apps
Flatpak and Snap applications run in sandboxed environments that do not automatically read `~/.local/share/icons`.

**Resolution for Flatpak:**
```bash
flatpak --user override --filesystem=$HOME/.local/share/icons:ro
flatpak --user override --env=XCURSOR_THEME=WhiteSur-cursors
```

**Resolution for System-wide Consistency:**
Install the cursors system-wide:
```bash
sudo ./themes/cursors/install.sh --system
```

### Problem: Default cursor appears on desktop background or root window
In X11 sessions, the X server requires a fallback theme set in `~/.icons/default/index.theme`:
```bash
mkdir -p ~/.icons/default
cat <<EOF > ~/.icons/default/index.theme
[Icon Theme]
Inherits=WhiteSur-cursors
EOF
```

---

## 3. Cursor Compilation Dependencies

### Problem: `rsvg-convert: command not found` or `xcursorgen: command not found`
When executing `./themes/cursors/build.sh` or `./build.sh`, the build aborts due to missing SVG converters.

**Resolution:**
```bash
sudo apt update
sudo apt install -y librsvg2-bin xorg-xcursorgen python3 git
```

---

## 4. GNOME Extensions & Shell Issues

### Problem: macKali suddenly disappeared after a crash, black screen, or quick logout (plain stock GNOME)
If GNOME Shell crashes or exits unexpectedly within the first **60 seconds** of logging in, GNOME's built-in failsafe service (`org.gnome.Shell-disable-extensions.service`) automatically flips `org.gnome.shell disable-user-extensions` to `true`. Nothing is deleted — all macKali files, settings, and extensions are still installed, just globally paused.

**Check if GNOME auto-disabled user extensions:**
```bash
gsettings get org.gnome.shell disable-user-extensions
```

**Resolution:**
If it returns `true`, re-enable all user extensions immediately:
```bash
gsettings set org.gnome.shell disable-user-extensions false
```
Your menu bar, Dynamic Island, Control Center, widgets, Liquid Glass blur, and GlideDock will return right away. If a crash repeats right after re-enabling, inspect the previous session's logs to see which extension faulted:
```bash
journalctl -b -1 -u org.gnome.Shell@user.service --no-pager | tail -n 80
```

### Problem: Desktop feels laggy on an 8 GB RAM PC, older GPU, or VM (even after turning off Liquid Glass & Animations)
Turning off the **Liquid Glass** switch only switches `Blur My Shell` to its standard blur pipeline — **Blur My Shell itself stays enabled** and continues running real-time GPU blur passes every frame. Combined with per-window `Rounded Window Corners` shaders and 5 blurred desktop widget textures (which share system RAM as VRAM on integrated graphics), older laptops or software-rendered VMs can feel sluggish.

**Step 1 — Check GPU hardware acceleration:**
```bash
glxinfo -B 2>/dev/null | grep -iE 'Device|Accelerated|OpenGL renderer'
free -h
```
If `OpenGL renderer` says **`llvmpipe`**, GNOME is rendering on the CPU (enable 3D acceleration in your VM or install your Mesa/Intel/AMD GPU driver).

**Step 2 — Enable 1-click Low-RAM / Performance Mode:**
- Open **macKali Settings → Appearance → Low-RAM / Performance mode** and turn it **ON**, then log out and back in once.
- Or run via terminal:
  ```bash
  gnome-extensions disable blur-my-shell@aunetx
  gnome-extensions disable rounded-window-corners@ztrahmet.github.io 2>/dev/null || true
  gnome-extensions disable rounded-window-corners@fxgn 2>/dev/null || true
  gsettings set org.gnome.desktop.interface enable-animations false
  gsettings --schemadir ~/.local/share/gnome-shell/extensions/mackali-shell@realmadede.github.io/schemas \
    set org.gnome.shell.extensions.mackali-shell widgets-enabled false
  ```
This keeps the full MacTahoe theme, icons, macOS traffic lights, native menu bar, Dynamic Island, and GlideDock while dropping compositor GPU/VRAM usage dramatically.

### Problem: Restarting GNOME Shell after applying settings
- **On X11**: Press `Alt + F2`, type `r`, and press `Enter`.
- **On Wayland**: The Wayland compositor cannot be restarted in-place. Log out and log back in once to reload GNOME Shell extensions (including `mackali-shell`).

### Problem: GTK4 apps look off after a GNOME / libadwaita update
Open **macKali Settings → Appearance** and turn **GTK4 / libadwaita theming** off in one click, then reopen GTK4 apps.

### Problem: Where is Clipboard history if I turn off Dynamic Island?
Keep **Clipboard history** turned on in **macKali Settings → Dynamic Island**. When the island is disabled, clipboard history automatically appears as a compact icon in the right side of the menu bar and still opens with **`Super+Shift+V`** (memory-only, cleared when the screen locks).

### Problem: Reverting the optional GDM login screen
Run **macKali Settings → Login Screen → Restore Original**, or from a terminal:
```bash
./scripts/providers/gdm-provider.sh --revert
```
If the backup was ever lost, reinstall the stock Kali/GNOME theme resource with:
```bash
sudo apt install --reinstall gnome-shell-common
```

### Problem: Extension marked "Incompatible" after GNOME update
Kali Linux is a rolling distribution. When GNOME Shell updates (e.g., from GNOME 47 to 50), extensions may temporarily fail version checks.

**Resolution:**
1. Check the extension manifest in `extensions/manifests/` for supported versions.
2. If using GNOME Extensions CLI, check status with:
   ```bash
   gnome-extensions list --details
   ```
3. Never force `disable-extension-version-validation` unless testing in a development environment.

### Problem: Missing Tahoe/Sequoia wallpapers, macOS sounds, extra app icons, or SF Pro / SF Mono fonts
A normal `./install.sh` installation uses the bundled `macKali` wallpapers, the bundled `macKali` UI sound theme, and the standard `MacTahoe` icon theme. It only installs **SF Pro** / **SF Mono** fonts automatically when `7zip` is installed and you have internet access.

**Resolution:**
1. **SF Pro / SF Mono fonts missing:** Install `7zip` and re-run the font installer:
   ```bash
   sudo apt install -y 7zip
   ./scripts/providers/apple-assets-provider.sh --install
   ./scripts/appearance.sh --preset mactahoe-dark --yes
   ```
2. **Tahoe/Sequoia wallpapers, macOS sounds/alerts, or extra app icons:** Move your local `apple/` folder to `~/.local/share/macKali/apple` and run the import steps in [Installation Guide — Apple Fonts & Optional Local Assets](installation.md#apple-fonts--optional-local-assets).
3. **Check what is currently installed:**
   ```bash
   ./scripts/providers/apple-assets-provider.sh --check
   ```

### Problem: Buttons greyed out in `macKali Settings`, or it shows an older version after moving the repo / updating
`macKali Settings` locates helper scripts (`Terminal profile`, `Login Screen`, `Cmd shortcuts`, `Update`, `Restore`, `Uninstall`) using the path recorded in `~/.config/macKali/install-root`, and reads its displayed version from the compiled `~/.local/bin/mackali-settings` binary.

**Resolution:**
1. If you moved or renamed your `macKali` folder, update `install-root` from inside the new folder:
   ```bash
   pwd > ~/.config/macKali/install-root
   ```
2. If you pulled a newer version via Git and `macKali Settings` still shows an older version, rebuild and reinstall `mackalid` and `mackali-settings`:
   ```bash
   ./scripts/providers/mackalid-provider.sh --install
   ```
   Then close and reopen **macKali Settings**.

---

## 5. Recovery & Rollback

### Revert All GNOME Desktop Changes
macKali creates automated backups prior to applying presets:

```bash
# List available backups:
./scripts/restore.sh --list

# Restore the most recent backup:
./scripts/restore.sh
```

### Cleanly Remove macKali Assets & Restore Settings
```bash
# Default scoped removal (reverses only macKali-owned files and settings):
./scripts/uninstall.sh

# Restore full desktop snapshot from latest backup archive:
./scripts/uninstall.sh --restore-backup

# Or complete purge back to Kali Linux system defaults:
./scripts/uninstall.sh --purge
```

---

## 6. Emergency Recovery via Virtual Console (TTY)

If an experimental extension or Wayland compositor issue locks the graphical interface:

1. **Switch to Virtual Console 3**:
   Press `Ctrl + Alt + F3`.
2. **Log In**:
   Enter your Kali Linux username and password.
3. **Disable Extensions Safely**:
   - To disable **only macKali-managed extensions** (preserving your personal extensions):
     ```bash
     for ext in mackali-shell@realmadede.github.io glidedock@bquangthien25.github.io macos-control-center@keyunge.dev rounded-window-corners@ztrahmet.github.io rounded-window-corners@fxgn dash-to-dock@micxgx.gmail.com blur-my-shell@aunetx compiz-alike-magic-lamp-effect@hermes83.github.com compiz-windows-effect@hermes83.github.com desktop-cube@schneegans.github.com; do
       gnome-extensions disable "$ext" 2>/dev/null || true
     done
     ```
   - Or to instantly disable **all user extensions globally** via GNOME's native kill-switch:
     ```bash
     gsettings set org.gnome.shell disable-user-extensions true
     ```
4. **Revert Dock Settings Safely (Preserving Pre-existing Configurations)**:
   ```bash
   ./scripts/extensions-manager.sh --dock-revert
   ```
   If needed, reset schemas for animation extensions installed by macKali:
   ```bash
   dconf reset -f /org/gnome/shell/extensions/blur-my-shell/
   dconf reset -f /org/gnome/shell/extensions/desktop-cube/
   dconf reset -f /org/gnome/shell/extensions/com/github/hermes83/
   dconf reset -f /org/gnome/shell/extensions/ncom/github/hermes83/
   ```
5. **Switch Back to the Graphical Desktop**:
   Press `Ctrl + Alt + F2` (or `Ctrl + Alt + F1` depending on display manager).
   The desktop will resume without the offending extension.

---

## 7. Diagnosing & Fixing Traffic Lights on Stubborn Apps

GTK 4 / Libadwaita and GTK 3 CSD apps get circular macOS traffic lights automatically once you **log out, log back in, and reopen the app**. If an app still shows default square/symbolic buttons (or no traffic lights at all), run through this diagnostic checklist first.

### Step 1: Run the 5-Line Diagnostic Check
Run this in a terminal and compare against the expected output:

```bash
echo "Session:  $XDG_CURRENT_DESKTOP ($XDG_SESSION_TYPE)"
echo "Buttons:  $(gsettings get org.gnome.desktop.wm.preferences button-layout)"
echo "Theme:    $(gsettings get org.gnome.desktop.interface gtk-theme)"
echo "Terminal: $(dconf read /org/gnome/terminal/legacy/headerbar)"
grep -H "MACKALI TRAFFIC LIGHTS" ~/.config/gtk-3.0/gtk.css ~/.config/gtk-4.0/gtk.css 2>/dev/null || echo "CSS: missing"
```

What healthy output looks like on Kali GNOME:
- **Session:** `GNOME` (or `kali:GNOME`). If it says `XFCE` or `KDE`, you are not in GNOME — see [Section 1](#1-kali-linux-desktop-session).
- **Buttons:** `'close,minimize,maximize:'` (colon on the right puts buttons on the top-left).
- **Theme:** `'MacTahoe-Dark'` or `'MacTahoe-Light'` (or `'WhiteSur-Dark'`/`'WhiteSur-Light'`).
- **Terminal:** `true` (enables GNOME Terminal's integrated macOS headerbar instead of a legacy server-side titlebar).
- **CSS:** Matches in both `~/.config/gtk-3.0/gtk.css` and `~/.config/gtk-4.0/gtk.css`.

### Step 2: Re-apply & Restart Apps
If any check above failed (or was missing), re-apply macKali's traffic lights and terminal headerbar:

```bash
./scripts/appearance.sh --traffic-lights --yes
./scripts/providers/terminal-provider.sh --install --mode follow
./scripts/providers/mactahoe-provider.sh --install --firefox
```

Then **close every open window of the affected app** (for Terminal, close all terminal windows; for Firefox, quit completely with `Ctrl+Q`) and **log out and log back in once**. Already-running GTK/Firefox processes do not reload updated CSS live.

### Step 3: Per-App Fixes (Apps That Draw Their Own Titlebar)

Some apps bypass GNOME's GTK3/GTK4 headerbar and draw custom titlebars or run inside sandboxes:

#### GNOME Terminal vs. QTerminal
- **GNOME Terminal** only displays GTK3 circular traffic lights when CSD headerbars are enabled (`headerbar=true`, set automatically by `terminal-provider.sh` or **macKali Settings → Appearance → Terminal profile**). Close *all* terminal windows and open a new one so `gnome-terminal-server` reloads CSS.
- **QTerminal** (Kali Xfce's default terminal) is a Qt application, not GTK. On Kali GNOME, use **GNOME Terminal** (`gnome-terminal`), or see the Qt section below.

#### Mozilla Firefox, Firefox ESR, LibreWolf & Waterfox
- macKali automatically installs MacTahoe + circular traffic-light CSS into your Firefox profile (`./scripts/providers/mactahoe-provider.sh --install --firefox`) — **restart Firefox completely** (`Ctrl+Q`) for it to load `userChrome.css`.
- If you prefer the native GNOME headerbar instead: right-click the tab strip → **Customize Toolbar…** → check **Title Bar** (bottom-left) → **Done**.

#### Google Chrome, Chromium & Brave
1. Right-click an empty spot in the top tab strip (next to `+`) and check **"Use system title bar and borders"** (or go to `Settings → Appearance → Use system title bar and borders`).
2. Window controls immediately move to the top-left as circular macOS traffic lights.

#### Visual Studio Code, VSCodium & Cursor
1. Open Settings (`Ctrl + ,`), search for `window.titleBarStyle`.
2. Change `custom` to **`native`** and restart the editor.

#### Electron Applications (Discord, Slack, Obsidian, Spotify)
- In the app's **Settings → Appearance / Window**, switch the window frame / titlebar style to **Native**.
- If running on Wayland, launching with `--enable-features=UseOzonePlatform --ozone-platform=wayland` lets Mutter apply native decorations cleanly.

#### Telegram Desktop (`telegram-desktop`)
- Official Telegram Desktop draws its own custom Qt titlebar by default, placing window buttons on the top-right.
- Open **Settings → Advanced → Use system window frame** to immediately switch to macOS left-side traffic lights.

#### Proton VPN (`proton-vpn-gtk-app`)
- Proton VPN's GTK3 app explicitly hardcodes `set_decoration_layout("menu:minimize,close")` in its Python `HeaderBar`, overriding GNOME's `org.gnome.desktop.wm.preferences button-layout` and `~/.config/gtk-3.0/settings.ini`.
- Because this is hardcoded inside the upstream package (`/usr/lib/python3/dist-packages/proton/vpn/app/gtk/widgets/headerbar/headerbar.py`), macKali intentionally does not patch system package files; buttons stay on the top-right unless changed upstream.

#### Seahorse (GNOME Passwords and Keys)
- On GNOME with 3 left-side buttons (`close,minimize,maximize:`), Seahorse 47 (`libhandy`) can wobble horizontally at narrow default widths because its `HdyLeaflet` folds/unfolds rapidly. Widening the window once (or resizing past ~860 px) stops the wobble.

#### Sandboxed Flatpak & Snap Applications
Flatpak containers cannot read `~/.config/gtk-3.0` or `~/.config/gtk-4.0` by default. Grant read-only access:
```bash
flatpak override --user \
  --filesystem=xdg-config/gtk-3.0:ro \
  --filesystem=xdg-config/gtk-4.0:ro \
  --filesystem=~/.local/share/themes:ro
```
*(Or enable those paths in **Flatseal**.)*

#### Qt 5 & Qt 6 Applications (Wireshark, VirtualBox, QTerminal)
- Theme interior controls with `./scripts/providers/qt-provider.sh --install`.
- On GNOME Wayland, Qt 6 draws its own monochrome client-side titlebar. To use GNOME's themed server-side titlebar instead, launch via XWayland:
  ```bash
  QT_QPA_PLATFORM=xcb wireshark &
  ```

#### GUI Apps Launched with `sudo` / `pkexec`
Because macKali is rootless by default, stylesheets live under your user's `~/.config/gtk-*`. Any GUI app started as `root` (e.g., `sudo gparted`, `sudo wireshark`) reads `/root/.config/` and will intentionally keep default Kali controls.

### Step 4: Inspecting Any Other Stubborn GTK App Live
To see why a specific GTK3 or GTK4 app is overriding macKali's circles (for example, a custom widget class or hardcoded icon), launch it with GNOME's built-in GTK Inspector:

```bash
GTK_DEBUG=interactive <app-command>
```

Click the **Pick Widget** crosshair (top-left of the Inspector), click the close/minimize/maximize button, and check the **CSS Nodes** and **CSS** tabs to see which selector is winning over `~/.config/gtk-{3,4}.0/gtk.css`.

---

## 8. Supported Linux Distributions & Desktop Environment Tiers

macKali adheres to POSIX shell standards and standard FreeDesktop paths (`~/.config`, `~/.local/share`). It runs across:

* **Supported Distributions:** Debian (12/13/Testing/Sid), Ubuntu (22.04 LTS, 24.04 LTS, 24.10), Fedora Workstation (39 to 42+), Arch Linux / Manjaro, and Pop!_OS.
* **Desktop Environment Tiers:**
  * **Tier 1 — Full Experience (GNOME Shell 42 to 50+):** Full native GTK 4/Libadwaita traffic lights, Dash to Dock centered bottom layout, dynamic dark/light mode, and verified extension bundles.
  * **Tier 2 — Supported via Fallbacks (XFCE):** Configures `xfwm4` window borders, WhiteSur XFCE themes, and left-hand button layouts (`CHM|`).
  * **Tier 3 — Partial / Appearance Only (KDE Plasma, Cinnamon, MATE):** Cursors, 4K wallpapers, and GTK application stylesheets install cleanly; shell-specific components are skipped gracefully.

---

## 9. Running Inside Virtual Machines (VirtualBox, VMware, KVM)

macKali runs completely inside virtualized environments. Because it operates entirely on FreeDesktop and GNOME standards without bare-metal hardware dependencies, it is fully compatible with VirtualBox, VMware Workstation, and QEMU/KVM.

### VirtualBox Performance Configuration
1. **Enable 3D Acceleration:** In VirtualBox, go to **Settings &rarr; Display**, check **"Enable 3D Acceleration"**, and allocate **128 MB or 256 MB VRAM**. Without 3D acceleration, GNOME falls back to software rendering (`llvmpipe`), causing window transitions and dock effects to stutter.
2. **Install Guest Additions:** Ensure guest integration is active for auto-resizing and smooth vector cursor rendering:
   ```bash
   sudo apt update && sudo apt install -y virtualbox-guest-x11
   ```
3. **Recommended Options for VMs:**
   * **Default v2 Profile (`./install.sh --all`):** Recommended for modern VMs (4GB+ RAM, 2-4 vCPUs, 3D acceleration enabled).
   * **Lightweight / Zero-Extension VM Mode (`./install.sh --all --no-extensions --without apple-assets --no-update-check`):** Best for low-resource VMs (2-4GB RAM). Applies appearance, traffic lights, and cursors with zero GNOME Shell extension overhead.
   * *Avoid 3D physics effects (`--with cube` or `--with wobbly`) inside VirtualBox unless PCI GPU passthrough is enabled.*
4. **Theming the VirtualBox Manager App:** If you run the VirtualBox GUI application inside macKali, run `./scripts/providers/qt-provider.sh --install` to style its interior panels with the WhiteSur Qt/Kvantum theme.

---

## 10. Security Architecture, Integrity Auditing & Offline Mode

macKali contains **zero telemetry, zero tracking, and zero credential scrapers**, and runs rootless by default. For monitored enterprise networks, penetration test jumpboxes, or air-gapped environments, the following behaviors are transparently documented:

1. **Install-Time Network Fetches:** A full online install fetches pinned MacTahoe themes/icons, Apple SF fonts, GlideDock, Control Center, EGO extensions, and (when `cargo` is absent on `x86_64`) SHA-256 verified prebuilt Rust binaries, plus a 2-second GitHub release check (`--no-update-check` skips the release check).
2. **Weather Widget Outbound Requests:** When Desktop Widgets are active with `widget-weather` enabled, `WeatherService` queries Open-Meteo (and IP geolocation via `ipwho.is` / `get.geojs.io` when no manual city is set) every 20 minutes. Disable in **macKali Settings → Widgets** or run `gsettings set org.gnome.shell.extensions.mackali-shell widget-weather false`.
3. **User Systemd Daemon (`mackalid.service`):** Runs in user space (`~/.config/systemd/user/mackalid.service`) and only listens to GNOME's `color-scheme` GSettings key to switch Light/Dark themes and CSS imports.
4. **User GTK Stylesheet & Qt Environment Config:** Styles are appended between clear marker comments in `~/.config/gtk-3.0/gtk.css` and `~/.config/gtk-4.0/gtk.css`; the optional Qt provider writes `~/.config/environment.d/10-mackali-qt.conf`.
5. **Opt-In Root Providers (`gdm` and `cmd-shortcuts`):** Off by default; only run if explicitly enabled via `--with gdm` / `--with cmd-shortcuts` or toggled in `macKali Settings`.

### Offline / Air-Gapped Installation (Zero Network Calls, Zero Extensions)
For air-gapped or strictly monitored security environments:
```bash
./install.sh --cursors-only --no-update-check
# Or offline appearance + traffic lights only (no extensions, no upstream fetches):
./scripts/appearance.sh --traffic-lights --yes
```

---

## 11. Moved or Deleted Clone Folder & Stale Baseline Snapshots

macKali always installs its files and state under `~/.config/macKali/` and `~/.local/share/`, never inside the cloned Git directory itself. If you installed macKali from one folder, deleted that folder without uninstalling first, and then cloned and installed again from another folder:

- There are **not** two separate installations on disk — deleting the old clone folder already removed the old repository copy.
- However, `~/.config/macKali/appearance-snapshot.json` or `~/.config/macKali/backups/` may contain a stale or half-themed snapshot from the earlier install, so turning macKali OFF or restoring a backup could revert to that intermediate state instead of your original stock desktop.

### Clean Reset (Fresh Baseline from Your Current Folder)
From your active `macKali` folder, run:
```bash
./scripts/uninstall.sh --purge --yes
./install.sh --all --yes
```
`--purge` resets GNOME to clean stock defaults and clears stale snapshots under `~/.config/macKali/` (never touching your personal files), and `./install.sh --all --yes` records a fresh stock baseline before re-applying macKali.

*(Note: `scripts/toggle.sh --off` also automatically guards against poisoned snapshots containing `MacTahoe*`, `WhiteSur*`, `macKali*`, or left-hand traffic lights and resets those keys to stock GNOME defaults.)*

---

For full disaster recovery steps and manual commands, see [docs/safety-and-removal.md](safety-and-removal.md).
