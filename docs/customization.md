# macKali Customization Guide

After installation, almost every visual and behavioral option in **macKali v2** can be changed live from **macKali Settings** (open from GlideDock, the app grid, or the top-left logo menu → *macKali Settings…*).

---

## 1. Using macKali Settings

Launch from the UI or directly to a page from a terminal:

```bash
mackali-settings
mackali-settings --page "Dynamic Island"
mackali-settings --new-window
```

Available pages:
- **Appearance**: Light/Dark mode, Theme family (**MacTahoe** / **WhiteSur**), one-click **GTK4 / libadwaita theming** toggle, **Liquid Glass**, **Wallpaper** day/night pair switcher, **Window buttons** (Left / Right), **Rounded corners**, **Blur**, and **See-through windows**.
- **Menu Bar**: Logo menu, focused app name, Hide Activities, **Auto-hide menu bar**, **Control Center after the clock**, desktop app name, and Control Center preferences.
- **Dynamic Island**: Turn the island or idle pill on/off and toggle every activity and tab individually. Turning the island off while keeping **Clipboard history** on automatically moves clipboard history to the menu bar (`Super+Shift+V`).
- **Dock**: Toggle **GlideDock** and open its built-in size, magnification, position, and intellihide settings.
- **Animations**: Live toggles for **Magic lamp** minimize, **Wobbly windows**, and **Desktop cube**.
- **Fonts & Sounds**: Switch between **Apple SF Pro & SF Mono** and **Open fallback (Inter / Cantarell)**, pick a sound theme (`macOS`, `freedesktop`, etc.), and toggle event/input sounds.
- **Login Screen**: Check status and install or restore the opt-in MacTahoe GDM login screen with one password prompt.
- **General**: Version, `mackalid` and Quick Look status, Check for Updates, Backup Now, Restore Latest Backup, and Scoped Uninstall.

---

## 2. Customizing Install-Time Components

Components are defined in [`profiles/default.json`](../profiles/default.json). Override any default at install time with `--with` / `--without`:

```bash
./install.sh --with liquid-glass --with wobbly --without rounded-corners
```

---

## 3. Custom Wallpapers

A standard macKali installation includes the bundled `macKali` 4K light/dark wallpaper pair (it does not bundle macOS Tahoe or Sequoia wallpapers unless you import a local `apple/` folder). Any wallpapers imported into `~/.local/share/backgrounds/macKali/apple/` are registered automatically in GNOME and **macKali Settings → Appearance**. To apply your own image:

```bash
./scripts/providers/wallpaper-provider.sh --file ~/Downloads/day.jpg --variant light
./scripts/providers/wallpaper-provider.sh --file ~/Downloads/night.jpg --variant dark
```

---

## 4. Importing Local Wallpapers, Sounds, App Icons & Fonts

A standard installation uses the bundled `macKali` wallpapers, `macKali` sound theme, and standard `MacTahoe` icon theme, and automatically downloads **SF Pro** & **SF Mono** fonts only if `7zip` (`sudo apt install -y 7zip`) is installed and you are online (otherwise falling back to `Inter` / `Cantarell` / `JetBrains Mono`).

If you have a local `apple/` folder containing `wallpapers/`, `sounds/`, `icons/`, or `fonts/`, move it to `~/.local/share/macKali/apple` and run:

```bash
./scripts/providers/apple-assets-provider.sh --install
./scripts/providers/mactahoe-provider.sh --install --overlay
./scripts/providers/wallpaper-provider.sh --register
./scripts/appearance.sh --preset mactahoe-dark --yes
```

*(Or point to another folder once with `--from "<YOUR_APPLE_FOLDER>"` / `MACKALI_APPLE_ASSETS="<YOUR_APPLE_FOLDER>"`.)*

---

## 5. Cursor Sizing & Rebuilding WhiteSur Cursors

Change cursor size (`24`, `32`, `48`):

```bash
gsettings set org.gnome.desktop.interface cursor-size 24
```

To rebuild the bundled WhiteSur cursors after editing SVG vectors in `themes/cursors/src/svg/`:

```bash
./build.sh
./themes/cursors/install.sh
```
