#!/usr/bin/env bash
# macKali Appearance Manager (Phase 2)
# Manages GTK, Shell, Icons, Cursors, Wallpapers, Window Controls, and Light/Dark modes
# Supports per-setting backups, dry-run previews, explicit confirmation, and reversible rollback.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib/common.sh"

SNAPSHOT_FILE="$HOME/.config/macKali/appearance_snapshot.json"
TRAFFIC_SNAPSHOT_FILE="$HOME/.config/macKali/traffic_lights_snapshot.json"
V2_SNAPSHOT_FILE="$HOME/.config/macKali/appearance_v2_snapshot.json"
MANIFEST_FILE="$HOME/.config/macKali/file-manifest.json"
STATE_DIR="$HOME/.config/macKali"
FLATPAK_STATE_FILE="$STATE_DIR/flatpak-overrides.json"
GTK4_CSS="$HOME/.config/gtk-4.0/gtk.css"
GTK3_CSS="$HOME/.config/gtk-3.0/gtk.css"
GTK4_SETTINGS="$HOME/.config/gtk-4.0/settings.ini"
GTK3_SETTINGS="$HOME/.config/gtk-3.0/settings.ini"
GTK4_TEMPLATE="$REPO_ROOT/config/gnome/traffic-lights-gtk4.css"
GTK3_TEMPLATE="$REPO_ROOT/config/gnome/traffic-lights-gtk3.css"
GTK4_LIBADWAITA_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/gtk-4.0/mackali"
APPLE_WALLPAPER_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/backgrounds/macKali/apple"
LIBADWAITA_BEGIN="/* === BEGIN MACKALI LIBADWAITA === */"
LIBADWAITA_END="/* === END MACKALI LIBADWAITA === */"

DRY_RUN=false
CONFIRM=true
ACTION="apply" # apply, revert, revert_traffic_lights, reset_defaults, status

# Requested appearance changes
REQ_COLOR_SCHEME=""
REQ_BUTTON_LAYOUT=""
REQ_GTK_THEME=""
REQ_SHELL_THEME=""
REQ_ICON_THEME=""
REQ_CURSOR_THEME=""
REQ_WALLPAPER_MODE="" # bundled, file, url
REQ_WALLPAPER_ARG=""
REQ_TRAFFIC_LIGHTS=false
REQ_LIBADWAITA=""     # Light or Dark: MacTahoe CSS for GTK4/libadwaita apps
REQ_FONTS=false       # SF Pro / SF Mono when installed locally
REQ_SOUND_THEME=""
REQ_CC_APPEARANCE=false # give Control Center the MacTahoe light/dark pair (it re-applies them on every switch)

print_usage() {
  echo "macKali Appearance Manager"
  echo "Usage: $0 [OPTIONS]"
  echo ""
  echo "Appearance Configuration Options:"
  echo "  --mode [dark|light|auto]      Set GNOME color-scheme ('prefer-dark', 'prefer-light', 'default')"
  echo "  --buttons [left|right]        Set window button layout (left: traffic lights, right: Kali default)"
  echo "  --traffic-lights              Apply authentic macOS traffic lights (GTK3, GTK4 & Libadwaita)"
  echo "  --revert-traffic-lights       Revert only traffic light styling without affecting desktop"
  echo "  --theme NAME                  Set GTK theme (e.g. WhiteSur-Dark, WhiteSur-Light)"
  echo "  --shell-theme NAME            Set GNOME Shell theme (requires User Theme extension)"
  echo "  --icons NAME                  Set icon theme (e.g. WhiteSur-dark, WhiteSur)"
  echo "  --cursor NAME                 Set cursor theme (e.g. WhiteSur-cursors)"
  echo "  --wallpaper-bundled           Apply bundled 4K macOS Light & Dark wallpapers"
  echo "  --wallpaper-file PATH         Apply custom local wallpaper"
  echo "  --libadwaita [light|dark]     Style GTK4/libadwaita apps with MacTahoe"
  echo "  --apple-fonts                 Use SF Pro / SF Mono (installed by apple-assets-provider.sh)"
  echo "  --sound-theme NAME            Set the event sound theme (e.g. macOS)"
  echo "  --wallpaper-apple             Apply Apple's Tahoe light/dark wallpapers (local copy)"
  echo "  --preset NAME                 Apply a full preset: mactahoe-dark, mactahoe-light (v2),"
  echo "                                macos-dark, macos-light (v1 WhiteSur look)"
  echo ""
  echo "Safety & Rollback Options:"
  echo "  --status                      Display current appearance configuration"
  echo "  --preview, --dry-run          Preview proposed changes without modifying system"
  echo "  -y, --yes                     Skip confirmation prompt"
  echo "  --revert                      Restore previous appearance settings from snapshot"
  echo "  --reset-defaults              Reset appearance settings to Kali Linux system defaults"
  echo "  -h, --help                    Show this help message"
}

# Parse CLI arguments
while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      case "$2" in
        dark) REQ_COLOR_SCHEME="prefer-dark" ;;
        light) REQ_COLOR_SCHEME="prefer-light" ;;
        auto|default) REQ_COLOR_SCHEME="default" ;;
        *) log_error "Invalid mode: $2 (choose dark, light, or auto)"; exit 1 ;;
      esac
      shift 2
      ;;
    --buttons)
      case "$2" in
        left|mac|macos)
          REQ_BUTTON_LAYOUT="close,minimize,maximize:"
          REQ_TRAFFIC_LIGHTS=true
          ;;
        right|kali|default)
          REQ_BUTTON_LAYOUT="appmenu:minimize,maximize,close"
          ;;
        *) log_error "Invalid button layout: $2 (choose left or right)"; exit 1 ;;
      esac
      shift 2
      ;;
    --traffic-lights)
      REQ_TRAFFIC_LIGHTS=true
      REQ_BUTTON_LAYOUT="close,minimize,maximize:"
      shift
      ;;
    --revert-traffic-lights)
      ACTION="revert_traffic_lights"
      shift
      ;;
    --theme)
      REQ_GTK_THEME="$2"
      shift 2
      ;;
    --shell-theme)
      REQ_SHELL_THEME="$2"
      shift 2
      ;;
    --icons)
      REQ_ICON_THEME="$2"
      shift 2
      ;;
    --cursor)
      REQ_CURSOR_THEME="$2"
      shift 2
      ;;
    --wallpaper-bundled)
      REQ_WALLPAPER_MODE="bundled"
      shift
      ;;
    --wallpaper-apple)
      REQ_WALLPAPER_MODE="apple"
      shift
      ;;
    --libadwaita)
      case "$2" in
        light|Light) REQ_LIBADWAITA="Light" ;;
        dark|Dark) REQ_LIBADWAITA="Dark" ;;
        *) log_error "Invalid libadwaita variant: $2 (choose light or dark)"; exit 1 ;;
      esac
      shift 2
      ;;
    --apple-fonts)
      REQ_FONTS=true
      shift
      ;;
    --sound-theme)
      REQ_SOUND_THEME="$2"
      shift 2
      ;;
    --wallpaper-file)
      REQ_WALLPAPER_MODE="file"
      REQ_WALLPAPER_ARG="$2"
      shift 2
      ;;
    --preset)
      case "$2" in
        mactahoe-dark|mactahoe-light)
          variant="Dark"; [ "$2" = "mactahoe-light" ] && variant="Light"
          lower="$(echo "$variant" | tr '[:upper:]' '[:lower:]')"
          REQ_COLOR_SCHEME="prefer-$lower"
          REQ_BUTTON_LAYOUT="close,minimize,maximize:"
          REQ_GTK_THEME="MacTahoe-$variant"
          REQ_SHELL_THEME="MacTahoe-$variant"
          REQ_ICON_THEME="macKali-$variant"
          REQ_CURSOR_THEME="MacTahoe-cursors"
          REQ_WALLPAPER_MODE="apple"
          REQ_TRAFFIC_LIGHTS=true
          REQ_LIBADWAITA="$variant"
          REQ_FONTS=true
          REQ_SOUND_THEME="macOS"
          REQ_CC_APPEARANCE=true
          ;;
        macos-dark)
          REQ_COLOR_SCHEME="prefer-dark"
          REQ_BUTTON_LAYOUT="close,minimize,maximize:"
          REQ_GTK_THEME="WhiteSur-Dark"
          REQ_SHELL_THEME="WhiteSur-Dark"
          REQ_ICON_THEME="WhiteSur-dark"
          REQ_CURSOR_THEME="WhiteSur-cursors"
          REQ_WALLPAPER_MODE="bundled"
          REQ_TRAFFIC_LIGHTS=true
          ;;
        macos-light)
          REQ_COLOR_SCHEME="prefer-light"
          REQ_BUTTON_LAYOUT="close,minimize,maximize:"
          REQ_GTK_THEME="WhiteSur-Light"
          REQ_SHELL_THEME="WhiteSur-Light"
          REQ_ICON_THEME="WhiteSur"
          REQ_CURSOR_THEME="WhiteSur-cursors"
          REQ_WALLPAPER_MODE="bundled"
          REQ_TRAFFIC_LIGHTS=true
          ;;
        *)
          log_error "Unknown preset: $2 (choose mactahoe-dark, mactahoe-light, macos-dark or macos-light)"
          exit 1
          ;;
      esac
      shift 2
      ;;
    --preview|--dry-run)
      DRY_RUN=true
      shift
      ;;
    -y|--yes)
      CONFIRM=false
      shift
      ;;
    --status)
      ACTION="status"
      shift
      ;;
    --revert)
      if [ "$REQ_TRAFFIC_LIGHTS" = true ]; then
        ACTION="revert_traffic_lights"
      else
        ACTION="revert"
      fi
      shift
      ;;
    --reset-defaults)
      ACTION="reset_defaults"
      shift
      ;;
    --help|-h)
      print_usage
      exit 0
      ;;
    *)
      log_error "Unknown option: $1. Run with --help for usage."
      exit 1
      ;;
  esac
done

# Track installed file in manifest
track_installed_file() {
  local fpath="$1"
  mkdir -p "$(dirname "$MANIFEST_FILE")"
  if [ ! -f "$MANIFEST_FILE" ]; then
    echo "[]" > "$MANIFEST_FILE"
  fi
  if has_cmd jq; then
    local tmp
    tmp="$(mktemp)"
    jq --arg f "$fpath" '. += [$f] | unique' "$MANIFEST_FILE" > "$tmp" && mv "$tmp" "$MANIFEST_FILE"
  fi
}

# GTK4/libadwaita: import the MacTahoe stylesheet at the top of ~/.config/gtk-4.0/gtk.css
# (imports must come first; the traffic lights block later in the file still wins)
apply_libadwaita_css() {
  local variant="$1"
  local target_file="$GTK4_CSS"
  local css="$GTK4_LIBADWAITA_DIR/$variant/gtk.css"
  if [ ! -f "$css" ]; then
    log_warn "MacTahoe libadwaita CSS not found at $css; GTK4 apps keep their default style."
    return 0
  fi
  mkdir -p "$(dirname "$target_file")" "$STATE_DIR/backups"
  if [ -f "$target_file" ] && [ ! -f "$STATE_DIR/backups/gtk-4.0-gtk.css.libadwaita.bak" ]; then
    cp -p "$target_file" "$STATE_DIR/backups/gtk-4.0-gtk.css.libadwaita.bak"
  fi
  python3 -I - "$target_file" "mackali/$variant/gtk.css" <<'PYEOF'
import re, sys, os
path, rel = sys.argv[1], sys.argv[2]
begin = "/* === BEGIN MACKALI LIBADWAITA === */"
end = "/* === END MACKALI LIBADWAITA === */"
content = open(path).read() if os.path.exists(path) else ""
content = re.sub(re.escape(begin) + r".*?" + re.escape(end) + r"\n?", "", content, flags=re.DOTALL)
block = f'{begin}\n@import url("{rel}");\n{end}\n'
open(path, "w").write(block + content.lstrip("\n"))
PYEOF
  track_installed_file "$target_file"
  log_success "Styled GTK4/libadwaita apps with MacTahoe ($variant)"
}

revert_libadwaita_css() {
  local target_file="$GTK4_CSS"
  [ -f "$target_file" ] || return 0
  grep -qF "$LIBADWAITA_BEGIN" "$target_file" || return 0
  python3 -I - "$target_file" <<'PYEOF'
import re, sys, os
path = sys.argv[1]
content = open(path).read()
for begin, end in [
    ("/* === BEGIN MACKALI LIBADWAITA === */", "/* === END MACKALI LIBADWAITA === */"),
    ("/* === BEGIN MACKALI ACCENT === */", "/* === END MACKALI ACCENT === */"),
]:
    content = re.sub(re.escape(begin) + r".*?" + re.escape(end) + r"\n?", "", content, flags=re.DOTALL)
if content.strip():
    open(path, "w").write(content.lstrip("\n"))
else:
    os.remove(path)
PYEOF
  rm -f "$STATE_DIR/backups/gtk-4.0-gtk.css.libadwaita.bak"
  log_info "Removed MacTahoe libadwaita import from $target_file"
}

# Control Center's per-mode appearance keys. Empty means "the theme CC saw when it started",
# so without them CC puts the old variant back every time light/dark changes.
CC_DCONF_DIR="/org/gnome/shell/extensions/macos-control-center"
CC_APPEARANCE_KEYS=(light-gtk-theme dark-gtk-theme light-shell-theme dark-shell-theme
  light-icon-theme dark-icon-theme light-cursor-theme dark-cursor-theme light-wallpaper dark-wallpaper)

cc_appearance_snapshot_json() {
  local key out="{}"
  for key in "${CC_APPEARANCE_KEYS[@]}"; do
    out="$(jq --arg k "$key" --arg v "$(dconf read "$CC_DCONF_DIR/$key" 2>/dev/null)" '. + {($k): $v}' <<< "$out")"
  done
  echo "$out"
}

restore_cc_appearance() {
  has_cmd dconf || return 0
  local key value
  for key in "${CC_APPEARANCE_KEYS[@]}"; do
    value=""
    [ -f "$V2_SNAPSHOT_FILE" ] && value="$(jq -r --arg k "$key" '.cc[$k] // empty' "$V2_SNAPSHOT_FILE" 2>/dev/null)"
    if [ -n "$value" ]; then
      dconf write "$CC_DCONF_DIR/$key" "$value" 2>/dev/null || true
    else
      dconf reset "$CC_DCONF_DIR/$key" 2>/dev/null || true
    fi
  done
}

# Light and dark names for each part, using what is installed (overlay icons need Apple icons)
apply_cc_appearance() {
  has_cmd dconf || return 0
  local data_home="${XDG_DATA_HOME:-$HOME/.local/share}" v lower icon light_wp dark_wp
  for v in Light Dark; do
    lower="$(echo "$v" | tr '[:upper:]' '[:lower:]')"
    icon="macKali-$v"
    [ -d "$data_home/icons/$icon" ] || icon="MacTahoe-$lower"
    dconf write "$CC_DCONF_DIR/$lower-gtk-theme" "'MacTahoe-$v'" 2>/dev/null || true
    dconf write "$CC_DCONF_DIR/$lower-shell-theme" "'MacTahoe-$v'" 2>/dev/null || true
    dconf write "$CC_DCONF_DIR/$lower-icon-theme" "'$icon'" 2>/dev/null || true
    dconf write "$CC_DCONF_DIR/$lower-cursor-theme" "'$REQ_CURSOR_THEME'" 2>/dev/null || true
  done
  # Wallpapers: whatever the wallpaper step just set (Apple Tahoe or macKali's bundled pair)
  light_wp="$(gsettings get org.gnome.desktop.background picture-uri 2>/dev/null || true)"
  dark_wp="$(gsettings get org.gnome.desktop.background picture-uri-dark 2>/dev/null || true)"
  [ -n "$light_wp" ] && dconf write "$CC_DCONF_DIR/light-wallpaper" "$light_wp" 2>/dev/null || true
  [ -n "$dark_wp" ] && dconf write "$CC_DCONF_DIR/dark-wallpaper" "$dark_wp" 2>/dev/null || true
  log_success "Control Center light/dark appearance set to the MacTahoe pair"
}

# v2 settings (fonts, sounds) get their own one-time snapshot so v1 snapshots stay valid
save_v2_snapshot() {
  [ -f "$V2_SNAPSHOT_FILE" ] && return 0
  has_cmd jq || return 0
  mkdir -p "$(dirname "$V2_SNAPSHOT_FILE")"
  local cc="{}"
  has_cmd dconf && cc="$(cc_appearance_snapshot_json)"
  jq -n \
    --argjson cc "$cc" \
    --arg font "$(gsettings get org.gnome.desktop.interface font-name 2>/dev/null)" \
    --arg doc "$(gsettings get org.gnome.desktop.interface document-font-name 2>/dev/null)" \
    --arg mono "$(gsettings get org.gnome.desktop.interface monospace-font-name 2>/dev/null)" \
    --arg title "$(gsettings get org.gnome.desktop.wm.preferences titlebar-font 2>/dev/null)" \
    --arg sound "$(gsettings get org.gnome.desktop.sound theme-name 2>/dev/null)" \
    --arg events "$(gsettings get org.gnome.desktop.sound event-sounds 2>/dev/null)" \
    '{font_name:$font, document_font_name:$doc, monospace_font_name:$mono, titlebar_font:$title, sound_theme:$sound, event_sounds:$events, cc:$cc}' \
    > "$V2_SNAPSHOT_FILE"
}

restore_v2_snapshot() {
  [ -f "$V2_SNAPSHOT_FILE" ] && has_cmd jq || return 0
  local key schema field value
  for key in "org.gnome.desktop.interface font-name font_name" \
             "org.gnome.desktop.interface document-font-name document_font_name" \
             "org.gnome.desktop.interface monospace-font-name monospace_font_name" \
             "org.gnome.desktop.wm.preferences titlebar-font titlebar_font" \
             "org.gnome.desktop.sound theme-name sound_theme" \
             "org.gnome.desktop.sound event-sounds event_sounds"; do
    read -r schema field value <<< "$key"
    value="$(jq -r --arg k "$value" '.[$k] // empty' "$V2_SNAPSHOT_FILE")"
    [ -n "$value" ] && gsettings set "$schema" "$field" "$value" 2>/dev/null || true
  done
  restore_cc_appearance
  rm -f "$V2_SNAPSHOT_FILE"
  log_success "Restored fonts and sound theme"
}

font_installed() {
  has_cmd fc-list && fc-list : family | tr ',' '\n' | grep -qx "$1"
}

# Grant Flatpak apps read-only access to macKali's user GTK CSS, themes & icons so
# Flatpak apps (e.g. Extension Manager on Fedora) render circular traffic lights & MacTahoe.
apply_flatpak_overrides() {
  [ "${MACKALI_NO_FLATPAK:-0}" = "1" ] && return 0
  has_cmd flatpak || return 0

  local existing added=() fs base
  existing="$(flatpak override --user --show 2>/dev/null || true)"
  for fs in "xdg-config/gtk-4.0:ro" "xdg-config/gtk-3.0:ro" "xdg-data/themes:ro" "xdg-data/icons:ro"; do
    base="${fs%:ro}"
    if printf '%s\n' "$existing" | grep -Eq "(^|;)${base}(:ro|:rw)?(;|$)"; then
      continue
    fi
    if flatpak override --user --filesystem="$fs" 2>/dev/null; then
      added+=("$fs")
    fi
  done

  if [ "${#added[@]}" -gt 0 ] && has_cmd jq; then
    mkdir -p "$STATE_DIR"
    local prev="[]"
    [ -f "$FLATPAK_STATE_FILE" ] && prev="$(cat "$FLATPAK_STATE_FILE" 2>/dev/null || echo "[]")"
    local next
    next="$(printf '%s\n' "${added[@]}" | jq -R . | jq -s --argjson p "$prev" '$p + . | unique')"
    printf '%s\n' "$next" > "$FLATPAK_STATE_FILE"
    log_success "Enabled macOS traffic lights & theming for Flatpak apps."
  fi
}

revert_flatpak_overrides() {
  [ -f "$FLATPAK_STATE_FILE" ] || return 0
  local global_file="${XDG_DATA_HOME:-$HOME/.local/share}/flatpak/overrides/global"
  if [ -f "$global_file" ] && has_cmd python3 && has_cmd jq; then
    local to_remove
    to_remove="$(jq -r '.[]' "$FLATPAK_STATE_FILE" 2>/dev/null || true)"
    if [ -n "$to_remove" ]; then
      python3 -I - "$global_file" "$to_remove" <<'PYEOF'
import sys
path = sys.argv[1]
remove = {x for x in sys.argv[2].splitlines() if x}
lines = open(path, "r", encoding="utf-8").read().splitlines()
out = []
for line in lines:
    if line.startswith("filesystems="):
        entries = [e for e in line[len("filesystems="):].split(";") if e and e not in remove]
        if entries:
            out.append("filesystems=" + ";".join(entries) + ";")
    else:
        out.append(line)
open(path, "w", encoding="utf-8").write("\n".join(out) + ("\n" if out else ""))
PYEOF
    fi
  fi
  rm -f "$FLATPAK_STATE_FILE"
}

# Apply narrowly scoped CSS block to target file
apply_traffic_lights_css() {
  local target_file="$1"
  local template_file="$2"
  local backup_dest="$3"

  local start_marker="/* === BEGIN MACKALI TRAFFIC LIGHTS === */"
  local end_marker="/* === END MACKALI TRAFFIC LIGHTS === */"

  mkdir -p "$(dirname "$target_file")"
  mkdir -p "$(dirname "$backup_dest")"

  if [ -f "$target_file" ]; then
    if [ ! -f "$backup_dest" ]; then
      cp -p "$target_file" "$backup_dest"
    fi
    if grep -qF "$start_marker" "$target_file"; then
      python3 -I - "$target_file" "$template_file" "$start_marker" "$end_marker" <<'PYEOF'
import os, re, sys, tempfile

target_file, template_file, start_marker, end_marker = sys.argv[1:5]
with open(target_file, 'r', encoding='utf-8') as f:
    content = f.read()
with open(template_file, 'r', encoding='utf-8') as f:
    snippet = f.read().strip()
block = f"{start_marker}\n{snippet}\n{end_marker}"
pattern = re.escape(start_marker) + r'.*?' + re.escape(end_marker)
new_content = re.sub(pattern, lambda _: block, content, flags=re.DOTALL)
d = os.path.dirname(target_file) or '.'
fd, tmp = tempfile.mkstemp(dir=d, prefix='.mackali-css-')
try:
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write(new_content)
    os.replace(tmp, target_file)
except Exception:
    if os.path.exists(tmp):
        os.remove(tmp)
    raise
PYEOF
    else
      echo "" >> "$target_file"
      echo "$start_marker" >> "$target_file"
      cat "$template_file" >> "$target_file"
      echo "$end_marker" >> "$target_file"
    fi
  else
    echo "$start_marker" > "$target_file"
    cat "$template_file" >> "$target_file"
    echo "$end_marker" >> "$target_file"
  fi

  track_installed_file "$target_file"
}

# Revert scoped CSS block from target file
revert_traffic_lights_css() {
  local target_file="$1"
  local was_created="${2:-false}"
  local backup_dest="${3:-}"

  local start_marker="/* === BEGIN MACKALI TRAFFIC LIGHTS === */"
  local end_marker="/* === END MACKALI TRAFFIC LIGHTS === */"

  if [ ! -f "$target_file" ]; then
    return 0
  fi

  if grep -qF "$start_marker" "$target_file"; then
    python3 -I - "$target_file" "$start_marker" "$end_marker" <<'PYEOF' 2>/dev/null || true
import os, re, sys, tempfile

target_file, start_marker, end_marker = sys.argv[1:4]
with open(target_file, 'r', encoding='utf-8') as f:
    content = f.read()
pattern = r'\n?' + re.escape(start_marker) + r'.*?' + re.escape(end_marker) + r'\n?'
new_c = re.sub(pattern, '', content, flags=re.DOTALL)
if new_c.strip():
    d = os.path.dirname(target_file) or '.'
    fd, tmp = tempfile.mkstemp(dir=d, prefix='.mackali-css-')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(new_c.strip() + '\n')
        os.replace(tmp, target_file)
    except Exception:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise
else:
    os.remove(target_file)
PYEOF
    log_info "Removed macKali traffic lights block from $target_file"
  elif [ "$was_created" = "true" ]; then
    rm -f "$target_file"
    log_info "Removed macKali-created stylesheet: $target_file"
  elif [ -n "$backup_dest" ] && [ -f "$backup_dest" ]; then
    cp -p "$backup_dest" "$target_file"
    log_info "Restored stylesheet from backup: $target_file"
  fi
}

# Apply decoration layout and GTK theme to settings.ini safely
apply_settings_ini() {
  local target_file="$1"
  local theme_name="$2"
  local backup_dest="$3"
  local force_theme="${4:-false}"

  mkdir -p "$(dirname "$target_file")"
  mkdir -p "$(dirname "$backup_dest")"

  if [ -f "$target_file" ]; then
    if [ ! -f "$backup_dest" ]; then
      cp -p "$target_file" "$backup_dest"
    fi
    python3 -I - "$target_file" "$theme_name" "$force_theme" <<'PYEOF' 2>/dev/null || true
import configparser, os, sys, tempfile

target_file, theme_name, force_theme = sys.argv[1:4]
config = configparser.ConfigParser()
config.read(target_file, encoding='utf-8')
if not config.has_section('Settings'):
    config.add_section('Settings')
config.set('Settings', 'gtk-decoration-layout', 'close,minimize,maximize:')
if theme_name and (force_theme == 'true' or not config.has_option('Settings', 'gtk-theme-name')):
    config.set('Settings', 'gtk-theme-name', theme_name)
d = os.path.dirname(target_file) or '.'
fd, tmp = tempfile.mkstemp(dir=d, prefix='.mackali-ini-')
try:
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        config.write(f, space_around_delimiters=False)
    os.replace(tmp, target_file)
except Exception:
    if os.path.exists(tmp):
        os.remove(tmp)
    raise
PYEOF
  else
    cat <<EOF > "$target_file"
[Settings]
gtk-theme-name=$theme_name
gtk-decoration-layout=close,minimize,maximize:
EOF
  fi

  track_installed_file "$target_file"
}

# Revert settings.ini modification
revert_settings_ini() {
  local target_file="$1"
  local was_created="${2:-false}"
  local backup_dest="${3:-}"

  if [ ! -f "$target_file" ]; then
    return 0
  fi

  if [ "$was_created" = "true" ]; then
    rm -f "$target_file"
    log_info "Removed macKali-created settings: $target_file"
  elif [ -n "$backup_dest" ] && [ -f "$backup_dest" ]; then
    cp -p "$backup_dest" "$target_file"
    log_info "Restored settings from backup: $target_file"
  else
    python3 -I - "$target_file" <<'PYEOF' 2>/dev/null || true
import configparser, os, sys, tempfile

p = sys.argv[1]
config = configparser.ConfigParser()
config.read(p, encoding='utf-8')
if config.has_section('Settings'):
    for k in ('gtk-decoration-layout', 'gtk-theme-name', 'gtk-cursor-theme-name', 'gtk-cursor-theme-size'):
        if config.has_option('Settings', k):
            config.remove_option('Settings', k)
    if not config.options('Settings'):
        config.remove_section('Settings')
if not config.sections():
    os.remove(p)
else:
    d = os.path.dirname(p) or '.'
    fd, tmp = tempfile.mkstemp(dir=d, prefix='.mackali-ini-')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            config.write(f, space_around_delimiters=False)
        os.replace(tmp, p)
    except Exception:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise
PYEOF
  fi
}

# Current settings reader
read_current_settings() {
  CUR_COLOR_SCHEME="$(gsettings get org.gnome.desktop.interface color-scheme 2>/dev/null | tr -d "'" || echo "default")"
  CUR_BUTTON_LAYOUT="$(gsettings get org.gnome.desktop.wm.preferences button-layout 2>/dev/null | tr -d "'" || echo "default")"
  CUR_WM_THEME="$(gsettings get org.gnome.desktop.wm.preferences theme 2>/dev/null | tr -d "'" || echo "default")"
  CUR_GTK_THEME="$(gsettings get org.gnome.desktop.interface gtk-theme 2>/dev/null | tr -d "'" || echo "default")"
  CUR_ICON_THEME="$(gsettings get org.gnome.desktop.interface icon-theme 2>/dev/null | tr -d "'" || echo "default")"
  CUR_CURSOR_THEME="$(gsettings get org.gnome.desktop.interface cursor-theme 2>/dev/null | tr -d "'" || echo "default")"
  CUR_CURSOR_SIZE="$(gsettings get org.gnome.desktop.interface cursor-size 2>/dev/null || echo "24")"
  CUR_WALLPAPER_LIGHT="$(gsettings get org.gnome.desktop.background picture-uri 2>/dev/null | tr -d "'" || echo "default")"
  CUR_WALLPAPER_DARK="$(gsettings get org.gnome.desktop.background picture-uri-dark 2>/dev/null | tr -d "'" || echo "default")"
  CUR_SHELL_THEME="not_available"
  if gsettings list-schemas | grep -q "org.gnome.shell.extensions.user-theme"; then
    CUR_SHELL_THEME="$(gsettings get org.gnome.shell.extensions.user-theme name 2>/dev/null | tr -d "'" || echo "none")"
  fi
  CUR_TRAFFIC_LIGHTS="inactive"
  if grep -qF "/* === BEGIN MACKALI TRAFFIC LIGHTS === */" "$GTK4_CSS" 2>/dev/null || grep -qF "/* === BEGIN MACKALI TRAFFIC LIGHTS === */" "$GTK3_CSS" 2>/dev/null; then
    CUR_TRAFFIC_LIGHTS="active"
  fi
  CUR_XFWM4_LAYOUT=""
  CUR_XFWM4_THEME=""
  if has_cmd xfconf-query; then
    CUR_XFWM4_LAYOUT="$(xfconf-query -c xfwm4 -p /general/button_layout 2>/dev/null || true)"
    CUR_XFWM4_THEME="$(xfconf-query -c xfwm4 -p /general/theme 2>/dev/null || true)"
  fi
}

# 1. Action: STATUS
if [ "$ACTION" = "status" ]; then
  read_current_settings
  echo "============================================================"
  echo "               macKali Current Appearance Status            "
  echo "============================================================"
  echo "  - Color Scheme:       $CUR_COLOR_SCHEME"
  echo "  - Window Buttons:     $CUR_BUTTON_LAYOUT"
  echo "  - Traffic Lights:     $CUR_TRAFFIC_LIGHTS (macOS Left Circular Controls)"
  echo "  - GTK Theme:          $CUR_GTK_THEME"
  echo "  - WM Theme:           $CUR_WM_THEME"
  echo "  - Shell Theme:        $CUR_SHELL_THEME"
  echo "  - Icon Theme:         $CUR_ICON_THEME"
  echo "  - Cursor Theme:       $CUR_CURSOR_THEME (size: $CUR_CURSOR_SIZE)"
  echo "  - Wallpaper (Light):  $CUR_WALLPAPER_LIGHT"
  echo "  - Wallpaper (Dark):   $CUR_WALLPAPER_DARK"
  echo "============================================================"
  exit 0
fi

# 1.5 Action: REVERT TRAFFIC LIGHTS
if [ "$ACTION" = "revert_traffic_lights" ]; then
  log_step "Reverting macOS traffic lights..."
  read_current_settings

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would revert window button-layout to previous or default layout."
    log_info "[DRY-RUN] Would remove macKali traffic lights styling from $GTK4_CSS and $GTK3_CSS."
    log_info "[DRY-RUN] Would restore GTK settings.ini configuration."
    exit 0
  fi

  old_buttons=""
  old_gtk=""
  old_wm=""
  old_xfwm4_layout=""
  old_xfwm4_theme=""
  gtk4_created=false
  gtk3_created=false
  gtk4_settings_created=false
  gtk3_settings_created=false
  gtk4_backup="$STATE_DIR/backups/gtk-4.0-gtk.css.bak"
  gtk3_backup="$STATE_DIR/backups/gtk-3.0-gtk.css.bak"
  gtk4_settings_backup="$STATE_DIR/backups/gtk-4.0-settings.ini.bak"
  gtk3_settings_backup="$STATE_DIR/backups/gtk-3.0-settings.ini.bak"

  if [ -f "$TRAFFIC_SNAPSHOT_FILE" ] && has_cmd jq; then
    old_buttons="$(jq -r '.previous_button_layout // empty' "$TRAFFIC_SNAPSHOT_FILE")"
    old_gtk="$(jq -r '.previous_gtk_theme // empty' "$TRAFFIC_SNAPSHOT_FILE")"
    old_wm="$(jq -r '.previous_wm_theme // empty' "$TRAFFIC_SNAPSHOT_FILE")"
    old_xfwm4_layout="$(jq -r '.previous_xfwm4_layout // empty' "$TRAFFIC_SNAPSHOT_FILE")"
    old_xfwm4_theme="$(jq -r '.previous_xfwm4_theme // empty' "$TRAFFIC_SNAPSHOT_FILE")"
    [ "$(jq -r '.gtk4_css_existed // false' "$TRAFFIC_SNAPSHOT_FILE")" = "false" ] && gtk4_created=true
    [ "$(jq -r '.gtk3_css_existed // false' "$TRAFFIC_SNAPSHOT_FILE")" = "false" ] && gtk3_created=true
    [ "$(jq -r '.gtk4_settings_existed // false' "$TRAFFIC_SNAPSHOT_FILE")" = "false" ] && gtk4_settings_created=true
    [ "$(jq -r '.gtk3_settings_existed // false' "$TRAFFIC_SNAPSHOT_FILE")" = "false" ] && gtk3_settings_created=true
  fi

  # Fallback to system default if prior state was not recorded
  [ -z "$old_buttons" ] && old_buttons="appmenu:minimize,maximize,close"

  gsettings set org.gnome.desktop.wm.preferences button-layout "$old_buttons" 2>/dev/null || true
  log_success "Restored window button-layout: $old_buttons"

  if [ -n "$old_wm" ] && [ "$old_wm" != "$CUR_WM_THEME" ]; then
    gsettings set org.gnome.desktop.wm.preferences theme "$old_wm" 2>/dev/null || true
    log_success "Restored wm theme: $old_wm"
  fi

  if [ -n "$old_gtk" ] && [ "$old_gtk" != "$CUR_GTK_THEME" ]; then
    gsettings set org.gnome.desktop.interface gtk-theme "$old_gtk" 2>/dev/null || true
    log_success "Restored gtk-theme: $old_gtk"
  fi

  if has_cmd xfconf-query; then
    [ -n "$old_xfwm4_layout" ] && xfconf-query -c xfwm4 -p /general/button_layout -s "$old_xfwm4_layout" 2>/dev/null || true
    [ -n "$old_xfwm4_theme" ] && xfconf-query -c xfwm4 -p /general/theme -s "$old_xfwm4_theme" 2>/dev/null || true
  fi

  revert_traffic_lights_css "$GTK4_CSS" "$gtk4_created" "$gtk4_backup"
  revert_traffic_lights_css "$GTK3_CSS" "$gtk3_created" "$gtk3_backup"

  revert_settings_ini "$GTK4_SETTINGS" "$gtk4_settings_created" "$gtk4_settings_backup"
  revert_settings_ini "$GTK3_SETTINGS" "$gtk3_settings_created" "$gtk3_settings_backup"

  rm -f "$gtk4_backup" "$gtk3_backup" "$gtk4_settings_backup" "$gtk3_settings_backup"
  rm -f "$TRAFFIC_SNAPSHOT_FILE"
  log_success "macOS traffic lights reverted successfully."
  exit 0
fi

# 2. Action: REVERT (Full)
if [ "$ACTION" = "revert" ]; then
  log_step "Reverting appearance to last snapshot..."
  if [ ! -f "$SNAPSHOT_FILE" ]; then
    log_error "No appearance snapshot found at $SNAPSHOT_FILE"
    echo "Cannot revert without a prior snapshot. Use --reset-defaults to restore system defaults."
    exit 1
  fi

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would restore settings from $SNAPSHOT_FILE:"
    cat "$SNAPSHOT_FILE"
    exit 0
  fi

  OLD_COLOR="$(jq -r '.color_scheme // empty' "$SNAPSHOT_FILE")"
  OLD_BUTTONS="$(jq -r '.button_layout // empty' "$SNAPSHOT_FILE")"
  OLD_GTK="$(jq -r '.gtk_theme // empty' "$SNAPSHOT_FILE")"
  OLD_WM="$(jq -r '.wm_theme // empty' "$SNAPSHOT_FILE")"
  OLD_ICON="$(jq -r '.icon_theme // empty' "$SNAPSHOT_FILE")"
  OLD_CURSOR="$(jq -r '.cursor_theme // empty' "$SNAPSHOT_FILE")"
  OLD_LIGHT_WP="$(jq -r '.picture_uri // empty' "$SNAPSHOT_FILE")"
  OLD_DARK_WP="$(jq -r '.picture_uri_dark // empty' "$SNAPSHOT_FILE")"
  OLD_SHELL="$(jq -r '.shell_theme // empty' "$SNAPSHOT_FILE")"

  [ -n "$OLD_COLOR" ] && { gsettings set org.gnome.desktop.interface color-scheme "$OLD_COLOR" 2>/dev/null || true; }
  [ -n "$OLD_BUTTONS" ] && { gsettings set org.gnome.desktop.wm.preferences button-layout "$OLD_BUTTONS" 2>/dev/null || true; }
  [ -n "$OLD_GTK" ] && { gsettings set org.gnome.desktop.interface gtk-theme "$OLD_GTK" 2>/dev/null || true; }
  [ -n "$OLD_WM" ] && { gsettings set org.gnome.desktop.wm.preferences theme "$OLD_WM" 2>/dev/null || true; }
  [ -n "$OLD_ICON" ] && { gsettings set org.gnome.desktop.interface icon-theme "$OLD_ICON" 2>/dev/null || true; }
  [ -n "$OLD_CURSOR" ] && { gsettings set org.gnome.desktop.interface cursor-theme "$OLD_CURSOR" 2>/dev/null || true; }
  [ -n "$OLD_LIGHT_WP" ] && { gsettings set org.gnome.desktop.background picture-uri "$OLD_LIGHT_WP" 2>/dev/null || true; }
  [ -n "$OLD_DARK_WP" ] && { gsettings set org.gnome.desktop.background picture-uri-dark "$OLD_DARK_WP" 2>/dev/null || true; }
  if [ -n "$OLD_SHELL" ] && [ "$OLD_SHELL" != "not_available" ] && gsettings list-schemas | grep -q "org.gnome.shell.extensions.user-theme"; then
    gsettings set org.gnome.shell.extensions.user-theme name "$OLD_SHELL" 2>/dev/null || true
  fi

  gtk4_created=false
  gtk3_created=false
  gtk4_settings_created=false
  gtk3_settings_created=false
  if [ -f "$TRAFFIC_SNAPSHOT_FILE" ] && has_cmd jq; then
    [ "$(jq -r '.gtk4_css_existed // false' "$TRAFFIC_SNAPSHOT_FILE")" = "false" ] && gtk4_created=true
    [ "$(jq -r '.gtk3_css_existed // false' "$TRAFFIC_SNAPSHOT_FILE")" = "false" ] && gtk3_created=true
    [ "$(jq -r '.gtk4_settings_existed // false' "$TRAFFIC_SNAPSHOT_FILE")" = "false" ] && gtk4_settings_created=true
    [ "$(jq -r '.gtk3_settings_existed // false' "$TRAFFIC_SNAPSHOT_FILE")" = "false" ] && gtk3_settings_created=true
  fi

  revert_libadwaita_css
  revert_flatpak_overrides
  restore_v2_snapshot
  revert_traffic_lights_css "$GTK4_CSS" "$gtk4_created" "$STATE_DIR/backups/gtk-4.0-gtk.css.bak"
  revert_traffic_lights_css "$GTK3_CSS" "$gtk3_created" "$STATE_DIR/backups/gtk-3.0-gtk.css.bak"
  revert_settings_ini "$GTK4_SETTINGS" "$gtk4_settings_created" "$STATE_DIR/backups/gtk-4.0-settings.ini.bak"
  revert_settings_ini "$GTK3_SETTINGS" "$gtk3_settings_created" "$STATE_DIR/backups/gtk-3.0-settings.ini.bak"
  rm -f "$STATE_DIR/backups/gtk-4.0-gtk.css.bak" "$STATE_DIR/backups/gtk-3.0-gtk.css.bak" "$STATE_DIR/backups/gtk-4.0-settings.ini.bak" "$STATE_DIR/backups/gtk-3.0-settings.ini.bak"
  rm -f "$TRAFFIC_SNAPSHOT_FILE"
  rm -f "$SNAPSHOT_FILE"

  log_success "Appearance reverted to snapshot state."
  exit 0
fi

# 3. Action: RESET TO DEFAULTS
if [ "$ACTION" = "reset_defaults" ]; then
  log_step "Resetting appearance to Kali Linux system defaults..."
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would reset cursor-theme, gtk-theme, icon-theme, button-layout, color-scheme, and wallpapers to system defaults."
    exit 0
  fi

  gsettings reset org.gnome.desktop.interface color-scheme 2>/dev/null || true
  gsettings reset org.gnome.desktop.wm.preferences button-layout 2>/dev/null || true
  gsettings reset org.gnome.desktop.wm.preferences theme 2>/dev/null || true
  gsettings reset org.gnome.desktop.interface gtk-theme 2>/dev/null || true
  gsettings reset org.gnome.desktop.interface icon-theme 2>/dev/null || true
  gsettings reset org.gnome.desktop.interface cursor-theme 2>/dev/null || true
  gsettings reset org.gnome.desktop.interface cursor-size 2>/dev/null || true
  gsettings reset org.gnome.desktop.background picture-uri 2>/dev/null || true
  gsettings reset org.gnome.desktop.background picture-uri-dark 2>/dev/null || true
  if gsettings list-schemas | grep -q "org.gnome.shell.extensions.user-theme"; then
    gsettings reset org.gnome.shell.extensions.user-theme name 2>/dev/null || true
  fi

  revert_libadwaita_css
  for key in "org.gnome.desktop.interface font-name" "org.gnome.desktop.interface document-font-name" \
             "org.gnome.desktop.interface monospace-font-name" "org.gnome.desktop.wm.preferences titlebar-font" \
             "org.gnome.desktop.sound theme-name" "org.gnome.desktop.sound event-sounds"; do
    # shellcheck disable=SC2086
    gsettings reset $key 2>/dev/null || true
  done
  if has_cmd dconf; then
    for key in "${CC_APPEARANCE_KEYS[@]}"; do dconf reset "$CC_DCONF_DIR/$key" 2>/dev/null || true; done
  fi
  rm -f "$V2_SNAPSHOT_FILE"
  revert_traffic_lights_css "$GTK4_CSS"
  revert_traffic_lights_css "$GTK3_CSS"
  revert_settings_ini "$GTK4_SETTINGS"
  revert_settings_ini "$GTK3_SETTINGS"
  rm -f "$STATE_DIR/backups/gtk-4.0-gtk.css.bak" "$STATE_DIR/backups/gtk-3.0-gtk.css.bak" "$STATE_DIR/backups/gtk-4.0-settings.ini.bak" "$STATE_DIR/backups/gtk-3.0-settings.ini.bak"
  rm -f "$TRAFFIC_SNAPSHOT_FILE"

  log_success "All appearance settings successfully reset to Kali Linux defaults."
  exit 0
fi

# 4. Action: APPLY PROPOSED CHANGES
read_current_settings

if [ "$REQ_TRAFFIC_LIGHTS" = true ]; then
  REQ_BUTTON_LAYOUT="close,minimize,maximize:"
fi

# Determine if any changes requested
CHANGES_COUNT=0
[ -n "$REQ_COLOR_SCHEME" ] && ((CHANGES_COUNT++)) || true
[ -n "$REQ_BUTTON_LAYOUT" ] && ((CHANGES_COUNT++)) || true
[ -n "$REQ_GTK_THEME" ] && ((CHANGES_COUNT++)) || true
[ -n "$REQ_SHELL_THEME" ] && ((CHANGES_COUNT++)) || true
[ -n "$REQ_ICON_THEME" ] && ((CHANGES_COUNT++)) || true
[ -n "$REQ_CURSOR_THEME" ] && ((CHANGES_COUNT++)) || true
[ -n "$REQ_WALLPAPER_MODE" ] && ((CHANGES_COUNT++)) || true
[ "$REQ_TRAFFIC_LIGHTS" = true ] && ((CHANGES_COUNT++)) || true
[ -n "$REQ_LIBADWAITA" ] && ((CHANGES_COUNT++)) || true
[ "$REQ_FONTS" = true ] && ((CHANGES_COUNT++)) || true
[ -n "$REQ_SOUND_THEME" ] && ((CHANGES_COUNT++)) || true

if [ "$CHANGES_COUNT" -eq 0 ]; then
  log_info "No appearance changes specified."
  echo "Run '$0 --help' to view available options or '--preset macos-dark'."
  exit 0
fi

echo "============================================================"
echo "           macKali Appearance Changes Preview               "
echo "============================================================"
printf "%-22s | %-24s -> %-24s\n" "Setting" "Current Value" "Proposed Value"
echo "------------------------------------------------------------"
[ -n "$REQ_COLOR_SCHEME" ]  && printf "%-22s | %-24s -> %-24s\n" "Color Scheme" "$CUR_COLOR_SCHEME" "$REQ_COLOR_SCHEME"
[ -n "$REQ_BUTTON_LAYOUT" ] && printf "%-22s | %-24s -> %-24s\n" "Window Buttons" "$CUR_BUTTON_LAYOUT" "$REQ_BUTTON_LAYOUT"
[ "$REQ_TRAFFIC_LIGHTS" = true ] && printf "%-22s | %-24s -> %-24s\n" "Traffic Lights" "$CUR_TRAFFIC_LIGHTS" "macOS Top-Left (GTK3 & GTK4)"
[ -n "$REQ_GTK_THEME" ]     && printf "%-22s | %-24s -> %-24s\n" "GTK Theme" "$CUR_GTK_THEME" "$REQ_GTK_THEME"
[ -n "$REQ_SHELL_THEME" ]   && printf "%-22s | %-24s -> %-24s\n" "Shell Theme" "$CUR_SHELL_THEME" "$REQ_SHELL_THEME"
[ -n "$REQ_ICON_THEME" ]    && printf "%-22s | %-24s -> %-24s\n" "Icon Theme" "$CUR_ICON_THEME" "$REQ_ICON_THEME"
[ -n "$REQ_CURSOR_THEME" ]  && printf "%-22s | %-24s -> %-24s\n" "Cursor Theme" "$CUR_CURSOR_THEME" "$REQ_CURSOR_THEME"
[ -n "$REQ_WALLPAPER_MODE" ]&& printf "%-22s | %-24s -> %-24s\n" "Wallpapers" "(Current Desktop)" "macOS $REQ_WALLPAPER_MODE"
[ -n "$REQ_LIBADWAITA" ]    && printf "%-22s | %-24s -> %-24s\n" "GTK4 / libadwaita" "(Adwaita)" "MacTahoe $REQ_LIBADWAITA"
[ "$REQ_FONTS" = true ]     && printf "%-22s | %-24s -> %-24s\n" "Fonts" "$(gsettings get org.gnome.desktop.interface font-name 2>/dev/null | tr -d "'")" "SF Pro Text / SF Mono"
[ -n "$REQ_SOUND_THEME" ]   && printf "%-22s | %-24s -> %-24s\n" "Sound Theme" "$(gsettings get org.gnome.desktop.sound theme-name 2>/dev/null | tr -d "'")" "$REQ_SOUND_THEME"
echo "============================================================"

# Notice regarding GTK4 / Libadwaita & Traffic Lights
if [ "$REQ_TRAFFIC_LIGHTS" = true ]; then
  echo ""
  log_info "macOS Traffic Lights Integration:"
  echo "  - GTK3 applications: Rendered using WhiteSur GTK theme with authentic traffic lights."
  echo "  - GTK4 / Libadwaita: Scoped CSS applied to ~/.config/gtk-4.0/gtk.css (preserves light/dark mode)."
  echo "  - Controls: Red Close (#ff5f56), Yellow Minimize (#ffbd2e), Green Maximize (#27c93f)."
elif [ -n "$REQ_GTK_THEME" ]; then
  echo ""
  log_info "Libadwaita / GTK4 Notice:"
  echo "  GTK3 applications will render using '$REQ_GTK_THEME'."
  echo "  Modern GNOME/libadwaita applications use their compiled Adwaita stylesheet"
  echo "  and adapt natively according to your selected color-scheme ($REQ_COLOR_SCHEME)."
fi

if [ "$DRY_RUN" = true ]; then
  echo ""
  log_info "[DRY-RUN] Preview complete. No system settings were changed."
  exit 0
fi

# Confirmation prompt
if [ "$CONFIRM" = true ] && [ -t 0 ]; then
  echo ""
  read -r -p "Apply these appearance modifications now? [y/N] " response
  if [[ ! "$response" =~ ^[Yy]$ ]]; then
    echo "Operation aborted by user."
    exit 0
  fi
fi

# Save Per-Setting Baseline Snapshot before applying (never overwrite existing baseline).
# Pure --traffic-lights invocations use TRAFFIC_SNAPSHOT_FILE so scoped uninstall leaves unrelated wallpapers untouched.
if [ ! -f "$SNAPSHOT_FILE" ] && { [ -n "$REQ_COLOR_SCHEME" ] || [ -n "$REQ_WALLPAPER_MODE" ] || [ -n "$REQ_SHELL_THEME" ] || [ -n "$REQ_ICON_THEME" ] || [ -n "$REQ_CURSOR_THEME" ] || { [ "$REQ_TRAFFIC_LIGHTS" != true ] && { [ -n "$REQ_GTK_THEME" ] || [ -n "$REQ_BUTTON_LAYOUT" ]; }; }; }; then
  mkdir -p "$(dirname "$SNAPSHOT_FILE")"
  if has_cmd jq; then
    jq -n \
      --arg timestamp "$(date +"%Y%m%d_%H%M%S")" \
      --arg color_scheme "$CUR_COLOR_SCHEME" \
      --arg button_layout "$CUR_BUTTON_LAYOUT" \
      --arg gtk_theme "$CUR_GTK_THEME" \
      --arg wm_theme "$CUR_WM_THEME" \
      --arg shell_theme "$CUR_SHELL_THEME" \
      --arg icon_theme "$CUR_ICON_THEME" \
      --arg cursor_theme "$CUR_CURSOR_THEME" \
      --arg picture_uri "$CUR_WALLPAPER_LIGHT" \
      --arg picture_uri_dark "$CUR_WALLPAPER_DARK" \
      '{timestamp:$timestamp, color_scheme:$color_scheme, button_layout:$button_layout, gtk_theme:$gtk_theme, wm_theme:$wm_theme, shell_theme:$shell_theme, icon_theme:$icon_theme, cursor_theme:$cursor_theme, picture_uri:$picture_uri, picture_uri_dark:$picture_uri_dark}' \
      > "$SNAPSHOT_FILE"
  else
    cat <<EOF > "$SNAPSHOT_FILE"
{
  "timestamp": "$(date +"%Y%m%d_%H%M%S")",
  "color_scheme": "$CUR_COLOR_SCHEME",
  "button_layout": "$CUR_BUTTON_LAYOUT",
  "gtk_theme": "$CUR_GTK_THEME",
  "wm_theme": "$CUR_WM_THEME",
  "shell_theme": "$CUR_SHELL_THEME",
  "icon_theme": "$CUR_ICON_THEME",
  "cursor_theme": "$CUR_CURSOR_THEME",
  "picture_uri": "$CUR_WALLPAPER_LIGHT",
  "picture_uri_dark": "$CUR_WALLPAPER_DARK"
}
EOF
  fi
  log_success "Per-setting snapshot saved to $SNAPSHOT_FILE"
fi

# Save Traffic Lights Baseline Snapshot if requested (never overwrite existing baseline)
if [ "$REQ_TRAFFIC_LIGHTS" = true ] && [ ! -f "$TRAFFIC_SNAPSHOT_FILE" ]; then
  mkdir -p "$(dirname "$TRAFFIC_SNAPSHOT_FILE")"
  gtk4_existed=false
  gtk3_existed=false
  gtk4_settings_existed=false
  gtk3_settings_existed=false
  [ -f "$GTK4_CSS" ] && gtk4_existed=true
  [ -f "$GTK3_CSS" ] && gtk3_existed=true
  [ -f "$GTK4_SETTINGS" ] && gtk4_settings_existed=true
  [ -f "$GTK3_SETTINGS" ] && gtk3_settings_existed=true
  if has_cmd jq; then
    jq -n \
      --arg timestamp "$(date +"%Y%m%d_%H%M%S")" \
      --arg previous_button_layout "$CUR_BUTTON_LAYOUT" \
      --arg previous_gtk_theme "$CUR_GTK_THEME" \
      --arg previous_wm_theme "$CUR_WM_THEME" \
      --arg previous_xfwm4_layout "$CUR_XFWM4_LAYOUT" \
      --arg previous_xfwm4_theme "$CUR_XFWM4_THEME" \
      --argjson gtk4_css_existed "$gtk4_existed" \
      --argjson gtk3_css_existed "$gtk3_existed" \
      --argjson gtk4_settings_existed "$gtk4_settings_existed" \
      --argjson gtk3_settings_existed "$gtk3_settings_existed" \
      '{timestamp:$timestamp, previous_button_layout:$previous_button_layout, previous_gtk_theme:$previous_gtk_theme, previous_wm_theme:$previous_wm_theme, previous_xfwm4_layout:$previous_xfwm4_layout, previous_xfwm4_theme:$previous_xfwm4_theme, gtk4_css_existed:$gtk4_css_existed, gtk3_css_existed:$gtk3_css_existed, gtk4_settings_existed:$gtk4_settings_existed, gtk3_settings_existed:$gtk3_settings_existed}' \
      > "$TRAFFIC_SNAPSHOT_FILE"
  else
    cat <<EOF > "$TRAFFIC_SNAPSHOT_FILE"
{
  "timestamp": "$(date +"%Y%m%d_%H%M%S")",
  "previous_button_layout": "$CUR_BUTTON_LAYOUT",
  "previous_gtk_theme": "$CUR_GTK_THEME",
  "previous_wm_theme": "$CUR_WM_THEME",
  "previous_xfwm4_layout": "$CUR_XFWM4_LAYOUT",
  "previous_xfwm4_theme": "$CUR_XFWM4_THEME",
  "gtk4_css_existed": $gtk4_existed,
  "gtk3_css_existed": $gtk3_existed,
  "gtk4_settings_existed": $gtk4_settings_existed,
  "gtk3_settings_existed": $gtk3_settings_existed
}
EOF
  fi
fi

# Apply Settings Atomically
log_step "Applying appearance settings..."

if [ -n "$REQ_COLOR_SCHEME" ]; then
  gsettings set org.gnome.desktop.interface color-scheme "$REQ_COLOR_SCHEME" 2>/dev/null || true
  log_success "Set color-scheme: $REQ_COLOR_SCHEME"
fi

if [ -n "$REQ_BUTTON_LAYOUT" ]; then
  gsettings set org.gnome.desktop.wm.preferences button-layout "$REQ_BUTTON_LAYOUT" 2>/dev/null || true
  log_success "Set button-layout: $REQ_BUTTON_LAYOUT"
fi

if [ -n "$REQ_GTK_THEME" ]; then
  if [[ "$REQ_GTK_THEME" == MacTahoe* ]] && [ ! -d "$HOME/.local/share/themes/$REQ_GTK_THEME" ] && [ ! -d "/usr/share/themes/$REQ_GTK_THEME" ]; then
    log_info "Installing MacTahoe via mactahoe-provider.sh..."
    "$REPO_ROOT/scripts/providers/mactahoe-provider.sh" --install || log_warn "MacTahoe install failed; keeping current themes."
  fi
  if [[ "$REQ_GTK_THEME" == WhiteSur* ]] && [ ! -d "$HOME/.local/share/themes/$REQ_GTK_THEME" ] && [ ! -d "/usr/share/themes/$REQ_GTK_THEME" ]; then
    log_info "Installing WhiteSur GTK themes via gtk-provider.sh..."
    "$REPO_ROOT/scripts/providers/gtk-provider.sh" --install
  fi
  gsettings set org.gnome.desktop.interface gtk-theme "$REQ_GTK_THEME" 2>/dev/null || true
  gsettings set org.gnome.desktop.wm.preferences theme "$REQ_GTK_THEME" 2>/dev/null || true
  log_success "Set gtk-theme: $REQ_GTK_THEME"
fi

if [ "$REQ_TRAFFIC_LIGHTS" = true ]; then
  if [[ "${REQ_GTK_THEME:-WhiteSur}" == WhiteSur* ]] && [ ! -d "$HOME/.local/share/themes/WhiteSur-Dark" ] && [ ! -d "/usr/share/themes/WhiteSur-Dark" ]; then
    log_info "Installing WhiteSur GTK themes via gtk-provider.sh..."
    "$REPO_ROOT/scripts/providers/gtk-provider.sh" --install
  fi

  TARGET_THEME="WhiteSur-Dark"
  if [ "$REQ_COLOR_SCHEME" = "prefer-light" ] || { [ -z "$REQ_COLOR_SCHEME" ] && [ "$CUR_COLOR_SCHEME" = "prefer-light" ]; }; then
    TARGET_THEME="WhiteSur-Light"
  fi
  [ -n "$REQ_GTK_THEME" ] && TARGET_THEME="$REQ_GTK_THEME"

  gsettings set org.gnome.desktop.wm.preferences theme "$TARGET_THEME" 2>/dev/null || true

  log_step "Applying macOS traffic lights stylesheet overrides..."
  apply_traffic_lights_css "$GTK4_CSS" "$GTK4_TEMPLATE" "$STATE_DIR/backups/gtk-4.0-gtk.css.bak"
  apply_traffic_lights_css "$GTK3_CSS" "$GTK3_TEMPLATE" "$STATE_DIR/backups/gtk-3.0-gtk.css.bak"

  FORCE_INI_THEME=false
  if [ -n "$REQ_GTK_THEME" ] || [ -n "$REQ_COLOR_SCHEME" ]; then
    FORCE_INI_THEME=true
  fi
  apply_settings_ini "$GTK4_SETTINGS" "$TARGET_THEME" "$STATE_DIR/backups/gtk-4.0-settings.ini.bak" "$FORCE_INI_THEME"
  apply_settings_ini "$GTK3_SETTINGS" "$TARGET_THEME" "$STATE_DIR/backups/gtk-3.0-settings.ini.bak" "$FORCE_INI_THEME"
  apply_flatpak_overrides

  if has_cmd xfconf-query; then
    xfconf-query -c xfwm4 -p /general/button_layout -s "CHM|" 2>/dev/null || true
    xfconf-query -c xfwm4 -p /general/theme -s "$TARGET_THEME" 2>/dev/null || true
    xfconf-query -c xsettings -p /Net/ThemeName -s "$TARGET_THEME" 2>/dev/null || true
    xfconf-query -c xsettings -p /Gtk/DecorationLayout -s "close,minimize,maximize:" 2>/dev/null || true
  fi

  log_success "Applied authentic macOS traffic lights to GTK3 & GTK4/Libadwaita applications."
fi

if [ -n "$REQ_SHELL_THEME" ] && gsettings list-schemas | grep -q "org.gnome.shell.extensions.user-theme"; then
  if has_cmd gnome-extensions && gnome-extensions list 2>/dev/null | grep -qx "user-theme@gnome-shell-extensions.gcampax.github.com"; then
    gnome-extensions enable user-theme@gnome-shell-extensions.gcampax.github.com 2>/dev/null || true
  fi
  gsettings set org.gnome.shell.extensions.user-theme name "$REQ_SHELL_THEME" 2>/dev/null || true
  log_success "Set shell-theme: $REQ_SHELL_THEME"
fi

if [ -n "$REQ_ICON_THEME" ]; then
  if [[ "$REQ_ICON_THEME" == macKali-* ]] && [ ! -d "${XDG_DATA_HOME:-$HOME/.local/share}/icons/$REQ_ICON_THEME" ]; then
    # No local Apple icons: use plain MacTahoe icons
    REQ_ICON_THEME="MacTahoe-$(echo "${REQ_ICON_THEME#macKali-}" | tr '[:upper:]' '[:lower:]')"
  fi
  gsettings set org.gnome.desktop.interface icon-theme "$REQ_ICON_THEME" 2>/dev/null || true
  log_success "Set icon-theme: $REQ_ICON_THEME"
fi

if [ -n "$REQ_CURSOR_THEME" ]; then
  # Ensure cursors are installed if requesting WhiteSur-cursors
  if [ "$REQ_CURSOR_THEME" = "MacTahoe-cursors" ] && [ ! -d "${XDG_DATA_HOME:-$HOME/.local/share}/icons/MacTahoe-cursors" ]; then
    "$REPO_ROOT/scripts/providers/mactahoe-provider.sh" --install --cursors || REQ_CURSOR_THEME="WhiteSur-cursors"
  fi
  if [ "$REQ_CURSOR_THEME" = "WhiteSur-cursors" ] && [ ! -d "$HOME/.local/share/icons/WhiteSur-cursors" ] && [ ! -d "/usr/share/icons/WhiteSur-cursors" ]; then
    log_info "Installing WhiteSur-cursors into ~/.local/share/icons/..."
    "$REPO_ROOT/themes/cursors/install.sh"
  fi
  gsettings set org.gnome.desktop.interface cursor-theme "$REQ_CURSOR_THEME" 2>/dev/null || true
  log_success "Set cursor-theme: $REQ_CURSOR_THEME"
fi

if [ -n "$REQ_LIBADWAITA" ]; then
  if [ ! -d "$GTK4_LIBADWAITA_DIR/$REQ_LIBADWAITA" ]; then
    "$REPO_ROOT/scripts/providers/mactahoe-provider.sh" --install --gtk || true
  fi
  apply_libadwaita_css "$REQ_LIBADWAITA"
fi

if [ "$REQ_FONTS" = true ] || [ -n "$REQ_SOUND_THEME" ] || [ "$REQ_CC_APPEARANCE" = true ]; then
  save_v2_snapshot
fi

if [ "$REQ_FONTS" = true ]; then
  if font_installed "SF Pro Text"; then
    gsettings set org.gnome.desktop.interface font-name 'SF Pro Text 11' 2>/dev/null || true
    gsettings set org.gnome.desktop.interface document-font-name 'SF Pro Text 11' 2>/dev/null || true
    gsettings set org.gnome.desktop.wm.preferences titlebar-font 'SF Pro Display Bold 11' 2>/dev/null || true
    log_success "Set interface fonts: SF Pro Text / SF Pro Display"
  else
    log_warn "SF Pro is not installed (run apple-assets-provider.sh --install); keeping current fonts."
  fi
  if font_installed "SF Mono"; then
    gsettings set org.gnome.desktop.interface monospace-font-name 'SF Mono 11' 2>/dev/null || true
    log_success "Set monospace font: SF Mono"
  fi
fi

if [ -n "$REQ_SOUND_THEME" ]; then
  if [ -f "${XDG_DATA_HOME:-$HOME/.local/share}/sounds/$REQ_SOUND_THEME/index.theme" ] || [ -f "/usr/share/sounds/$REQ_SOUND_THEME/index.theme" ]; then
    gsettings set org.gnome.desktop.sound theme-name "$REQ_SOUND_THEME" 2>/dev/null || true
    log_success "Set sound theme: $REQ_SOUND_THEME"
  elif [ "$REQ_SOUND_THEME" = "macOS" ] && [ -f "${XDG_DATA_HOME:-$HOME/.local/share}/sounds/macKali/index.theme" ]; then
    gsettings set org.gnome.desktop.sound theme-name "macKali" 2>/dev/null || true
    log_success "Set open-licensed fallback sound theme: macKali"
  else
    log_warn "Sound theme '$REQ_SOUND_THEME' is not installed; keeping current sounds."
  fi
fi

if [ "$REQ_WALLPAPER_MODE" = "apple" ]; then
  # 4K day/night when you added them to local-assets, else the smaller claro/escuro copies
  TAHOE_DAY="$APPLE_WALLPAPER_DIR/tahoe-day.jpg"; [ -f "$TAHOE_DAY" ] || TAHOE_DAY="$APPLE_WALLPAPER_DIR/tahoe-claro.jpg"
  TAHOE_NIGHT="$APPLE_WALLPAPER_DIR/tahoe-night.jpg"; [ -f "$TAHOE_NIGHT" ] || TAHOE_NIGHT="$APPLE_WALLPAPER_DIR/tahoe-escuro.jpg"
  if [ -f "$TAHOE_DAY" ] && [ -f "$TAHOE_NIGHT" ]; then
    gsettings set org.gnome.desktop.background picture-uri "file://$TAHOE_DAY" 2>/dev/null || true
    gsettings set org.gnome.desktop.background picture-uri-dark "file://$TAHOE_NIGHT" 2>/dev/null || true
    gsettings set org.gnome.desktop.background picture-options 'zoom' 2>/dev/null || true
    log_success "Applied Apple Tahoe wallpapers (light and dark)"
  else
    log_info "Apple wallpapers not found locally; using macKali's bundled wallpapers."
    REQ_WALLPAPER_MODE="bundled"
  fi
fi

if [ "$REQ_WALLPAPER_MODE" = "bundled" ]; then
  "$REPO_ROOT/scripts/providers/wallpaper-provider.sh" --bundled
elif [ "$REQ_WALLPAPER_MODE" = "file" ]; then
  "$REPO_ROOT/scripts/providers/wallpaper-provider.sh" --file "$REQ_WALLPAPER_ARG"
fi

if [ "$REQ_CC_APPEARANCE" = true ]; then
  # All macKali wallpapers (macKali and Tahoe pairs) become choices in GNOME and macKali Settings
  "$REPO_ROOT/scripts/providers/wallpaper-provider.sh" --register || true
  apply_cc_appearance
fi

echo ""
echo "============================================================"
log_success "Appearance configuration applied successfully!"
echo "To revert anytime: $0 --revert"
echo "To reset defaults: $0 --reset-defaults"
echo "============================================================"
