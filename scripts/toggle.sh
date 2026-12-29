#!/usr/bin/env bash
# macKali Pause / Resume Toggle
# Temporarily turn macKali OFF (returning to stock GNOME) without uninstalling
# any themes, icons, wallpapers, extensions, or macKali Settings — and turn it
# right back ON with every customization preserved.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib/common.sh"

CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
STATE_DIR="$CONFIG_HOME/macKali"
PAUSED_FLAG="$STATE_DIR/paused"
PAUSED_DIR="$STATE_DIR/paused-state"
EXT_STATE_FILE="$STATE_DIR/extensions-state.json"
SNAPSHOT_FILE="$STATE_DIR/appearance_snapshot.json"
V2_SNAPSHOT_FILE="$STATE_DIR/appearance_v2_snapshot.json"
GTK4_CSS="$CONFIG_HOME/gtk-4.0/gtk.css"
GTK3_CSS="$CONFIG_HOME/gtk-3.0/gtk.css"
GTK4_SETTINGS="$CONFIG_HOME/gtk-4.0/settings.ini"
GTK3_SETTINGS="$CONFIG_HOME/gtk-3.0/settings.ini"
TERM_CONF="$STATE_DIR/terminal-profile.conf"

# macKali-managed GNOME Shell extensions (disabled on pause, never deleted)
MACKALI_EXTENSIONS=(
  "mackali-shell@realmadede.github.io"
  "glidedock@bquangthien25.github.io"
  "macos-control-center@keyunge.dev"
  "blur-my-shell@aunetx"
  "rounded-window-corners@ztrahmet.github.io"
  "rounded-window-corners@fxgn"
  "compiz-alike-magic-lamp-effect@hermes83.github.io"
  "compiz-windows-effect@hermes83.github.io"
  "desktop-cube@schneegans.github.io"
  "dash-to-dock@micxgx.gmail.com"
)

ACTION="status"
DRY_RUN=false

usage() {
  cat <<EOF
Usage: $0 [--off | --on | --toggle | --status] [--dry-run]

  --off, --pause    Turn macKali off and return to stock GNOME without uninstalling
  --on, --resume    Turn macKali back on and restore your saved macKali setup
  --toggle          Switch between active and paused
  --status          Show whether macKali is active or paused (default)
  --dry-run         Preview without modifying desktop settings
  -h, --help        Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --off|--pause) ACTION="off" ;;
    --on|--resume) ACTION="on" ;;
    --toggle) ACTION="toggle" ;;
    --status) ACTION="status" ;;
    --dry-run) DRY_RUN=true ;;
    -h|--help) usage; exit 0 ;;
    *) log_error "Unknown option: $1"; usage; exit 1 ;;
  esac
  shift
done

is_paused() {
  [ -f "$PAUSED_FLAG" ]
}

if [ "$ACTION" = "toggle" ]; then
  if is_paused; then ACTION="on"; else ACTION="off"; fi
fi

use_systemd() {
  [ "${MACKALI_NO_SYSTEMD:-0}" != "1" ] && has_cmd systemctl
}

strip_mackali_css_blocks() {
  local file="$1"
  [ -f "$file" ] || return 0
  python3 -I - "$file" <<'PYEOF'
import re, sys
path = sys.argv[1]
try:
    text = open(path, "r", encoding="utf-8").read()
except OSError:
    sys.exit(0)
patterns = [
    r"/\* === BEGIN MACKALI LIBADWAITA === \*/.*?/\* === END MACKALI LIBADWAITA === \*/\n?",
    r"/\* === BEGIN MACKALI ACCENT === \*/.*?/\* === END MACKALI ACCENT === \*/\n?",
    r"/\* === BEGIN MACKALI TRAFFIC LIGHTS === \*/.*?/\* === END MACKALI TRAFFIC LIGHTS === \*/\n?",
    r"/\* === BEGIN MACKALI TERMINAL === \*/.*?/\* === END MACKALI TERMINAL === \*/\n?",
]
cleaned = text
for pat in patterns:
    cleaned = re.sub(pat, "", cleaned, flags=re.DOTALL)
cleaned = cleaned.strip()
if cleaned:
    open(path, "w", encoding="utf-8").write(cleaned + "\n")
else:
    open(path, "w", encoding="utf-8").write("")
PYEOF
}

restore_ini_key() {
  local ini="$1" key="$2" val="$3"
  [ -f "$ini" ] || return 0
  python3 -I - "$ini" "$key" "$val" <<'PYEOF'
import sys
path, key, val = sys.argv[1], sys.argv[2], sys.argv[3]
lines = open(path, "r", encoding="utf-8").read().splitlines()
out = []
replaced = False
for line in lines:
    if line.strip().startswith(key + "="):
        if val:
            out.append(f"{key}={val}")
        replaced = True
    else:
        out.append(line)
if not replaced and val:
    out.append(f"{key}={val}")
open(path, "w", encoding="utf-8").write("\n".join(out) + ("\n" if out else ""))
PYEOF
}

save_active_state() {
  rm -rf "$PAUSED_DIR"
  mkdir -p "$PAUSED_DIR"

  if has_cmd dconf; then
    dconf dump /org/gnome/desktop/ > "$PAUSED_DIR/org_gnome_desktop.dconf" 2>/dev/null || true
    dconf dump /org/gnome/shell/ > "$PAUSED_DIR/org_gnome_shell.dconf" 2>/dev/null || true
    dconf dump /org/gnome/shell/extensions/ > "$PAUSED_DIR/org_gnome_shell_extensions.dconf" 2>/dev/null || true
  fi

  if has_cmd gsettings; then
    gsettings get org.gnome.shell enabled-extensions > "$PAUSED_DIR/enabled-extensions.txt" 2>/dev/null || true
    gsettings get org.gnome.shell disabled-extensions > "$PAUSED_DIR/disabled-extensions.txt" 2>/dev/null || true
  fi

  [ -f "$GTK4_CSS" ] && cp "$GTK4_CSS" "$PAUSED_DIR/gtk4.css" || true
  [ -f "$GTK3_CSS" ] && cp "$GTK3_CSS" "$PAUSED_DIR/gtk3.css" || true
  [ -f "$GTK4_SETTINGS" ] && cp "$GTK4_SETTINGS" "$PAUSED_DIR/gtk4-settings.ini" || true
  [ -f "$GTK3_SETTINGS" ] && cp "$GTK3_SETTINGS" "$PAUSED_DIR/gtk3-settings.ini" || true
  [ -f "$TERM_CONF" ] && cp "$TERM_CONF" "$PAUSED_DIR/terminal-profile.conf" || true
}

disable_mackali_extensions() {
  has_cmd gsettings || return 0

  local enabled_raw disabled_raw
  enabled_raw="$(gsettings get org.gnome.shell enabled-extensions 2>/dev/null || echo "@as []")"
  disabled_raw="$(gsettings get org.gnome.shell disabled-extensions 2>/dev/null || echo "@as []")"

  # Collect any stock distro extensions macKali originally disabled (e.g. ubuntu-dock, Kali menus)
  local restore_list=()
  if [ -f "$EXT_STATE_FILE" ] && has_cmd jq; then
    while IFS= read -r u; do
      [ -n "$u" ] && restore_list+=("$u")
    done < <(jq -r 'to_entries[] | select(.value.disabled_by_mackali == true) | .key' "$EXT_STATE_FILE" 2>/dev/null || true)
  fi
  # On Ubuntu, re-enable system ubuntu-dock when pausing macKali if it is installed system-wide
  if [ -d "/usr/share/gnome-shell/extensions/ubuntu-dock@ubuntu.com" ]; then
    restore_list+=("ubuntu-dock@ubuntu.com")
  fi

  local updated
  updated="$(python3 -I - "$enabled_raw" "$disabled_raw" \
    "$(printf '%s\n' "${MACKALI_EXTENSIONS[@]}")" \
    "$(printf '%s\n' "${restore_list[@]+"${restore_list[@]}"}")" <<'PYEOF'
import ast, sys

def parse_gvariant(s):
    s = s.strip()
    if s.startswith("@as "):
        s = s[4:].strip()
    try:
        v = ast.literal_eval(s)
        return [str(x) for x in v] if isinstance(v, list) else []
    except Exception:
        return []

def fmt_gvariant(items):
    if not items:
        return "[]"
    return "[" + ", ".join("'" + x.replace("'", "\\'") + "'" for x in items) + "]"

enabled = parse_gvariant(sys.argv[1])
disabled = parse_gvariant(sys.argv[2])
to_off = {x for x in sys.argv[3].splitlines() if x}
to_on = [x for x in sys.argv[4].splitlines() if x and x not in to_off]

enabled = [u for u in enabled if u not in to_off]
for u in to_off:
    if u not in disabled:
        disabled.append(u)
for u in to_on:
    disabled = [d for d in disabled if d != u]
    if u not in enabled:
        enabled.append(u)

print(fmt_gvariant(enabled))
print(fmt_gvariant(disabled))
PYEOF
  )"

  local new_enabled new_disabled
  new_enabled="$(printf '%s\n' "$updated" | sed -n '1p')"
  new_disabled="$(printf '%s\n' "$updated" | sed -n '2p')"

  # Ask GNOME Shell to unload macKali extensions live when CLI is present
  if has_cmd gnome-extensions; then
    local ext
    for ext in "${MACKALI_EXTENSIONS[@]}"; do
      gnome-extensions disable "$ext" 2>/dev/null || true
    done
  fi

  [ -n "$new_enabled" ] && gsettings set org.gnome.shell enabled-extensions "$new_enabled" 2>/dev/null || true
  [ -n "$new_disabled" ] && gsettings set org.gnome.shell disabled-extensions "$new_disabled" 2>/dev/null || true

  if has_cmd gnome-extensions; then
    local r
    for r in "${restore_list[@]+"${restore_list[@]}"}"; do
      [ -n "$r" ] && gnome-extensions enable "$r" 2>/dev/null || true
    done
  fi
}

# Guard against poisoned snapshots (e.g. if a user deleted an old clone without uninstalling
# and reinstalled from a new folder over an already-themed macKali desktop).
is_mackali_theme_val() {
  case "${1:-}" in
    MacTahoe*|WhiteSur*|macKali*) return 0 ;;
    *) return 1 ;;
  esac
}

revert_appearance_non_destructively() {
  # Prefer the original pre-macKali appearance snapshot (kept intact for future toggles & uninstall)
  local snap=""
  if [ -f "$SNAPSHOT_FILE" ]; then
    snap="$SNAPSHOT_FILE"
  elif [ -d "$STATE_DIR/backups" ]; then
    # Fall back to the EARLIEST backup snapshot (taken before macKali installed)
    local earliest
    earliest="$(find "$STATE_DIR/backups" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' 2>/dev/null | sort -n | head -n 1 | cut -d' ' -f2- || true)"
    [ -n "$earliest" ] && [ -f "$earliest/backup-meta.json" ] && snap="$earliest/backup-meta.json"
  fi

  if has_cmd gsettings; then
    if [ -n "$snap" ] && has_cmd jq; then
      local val
      val="$(jq -r '.color_scheme // empty' "$snap")"
      [ -n "$val" ] && gsettings set org.gnome.desktop.interface color-scheme "$val" 2>/dev/null || true

      val="$(jq -r '.button_layout // empty' "$snap")"
      if [ -n "$val" ] && [ "$val" != "close,minimize,maximize:" ]; then
        gsettings set org.gnome.desktop.wm.preferences button-layout "$val" 2>/dev/null || true
      else
        gsettings reset org.gnome.desktop.wm.preferences button-layout 2>/dev/null || true
      fi

      val="$(jq -r '.gtk_theme // empty' "$snap")"
      if [ -n "$val" ] && ! is_mackali_theme_val "$val"; then
        gsettings set org.gnome.desktop.interface gtk-theme "$val" 2>/dev/null || true
        restore_ini_key "$GTK3_SETTINGS" "gtk-theme-name" "$val"
        restore_ini_key "$GTK4_SETTINGS" "gtk-theme-name" "$val"
      else
        gsettings reset org.gnome.desktop.interface gtk-theme 2>/dev/null || true
        restore_ini_key "$GTK3_SETTINGS" "gtk-theme-name" ""
        restore_ini_key "$GTK4_SETTINGS" "gtk-theme-name" ""
      fi

      val="$(jq -r '.wm_theme // empty' "$snap")"
      if [ -n "$val" ] && ! is_mackali_theme_val "$val"; then
        gsettings set org.gnome.desktop.wm.preferences theme "$val" 2>/dev/null || true
      else
        gsettings reset org.gnome.desktop.wm.preferences theme 2>/dev/null || true
      fi

      val="$(jq -r '.icon_theme // empty' "$snap")"
      if [ -n "$val" ] && ! is_mackali_theme_val "$val"; then
        gsettings set org.gnome.desktop.interface icon-theme "$val" 2>/dev/null || true
      else
        gsettings reset org.gnome.desktop.interface icon-theme 2>/dev/null || true
      fi

      val="$(jq -r '.cursor_theme // empty' "$snap")"
      if [ -n "$val" ] && ! is_mackali_theme_val "$val"; then
        gsettings set org.gnome.desktop.interface cursor-theme "$val" 2>/dev/null || true
      else
        gsettings reset org.gnome.desktop.interface cursor-theme 2>/dev/null || true
      fi

      val="$(jq -r '.picture_uri // empty' "$snap")"
      if [ -n "$val" ] && [[ "$val" != *"/backgrounds/macKali/"* ]]; then
        gsettings set org.gnome.desktop.background picture-uri "$val" 2>/dev/null || true
      else
        gsettings reset org.gnome.desktop.background picture-uri 2>/dev/null || true
      fi

      val="$(jq -r '.picture_uri_dark // empty' "$snap")"
      if [ -n "$val" ] && [[ "$val" != *"/backgrounds/macKali/"* ]]; then
        gsettings set org.gnome.desktop.background picture-uri-dark "$val" 2>/dev/null || true
      else
        gsettings reset org.gnome.desktop.background picture-uri-dark 2>/dev/null || true
      fi

      val="$(jq -r '.shell_theme // empty' "$snap")"
      if gsettings list-schemas 2>/dev/null | grep -q "org.gnome.shell.extensions.user-theme"; then
        if [ -n "$val" ] && [ "$val" != "not_available" ] && ! is_mackali_theme_val "$val"; then
          gsettings set org.gnome.shell.extensions.user-theme name "$val" 2>/dev/null || true
        else
          gsettings reset org.gnome.shell.extensions.user-theme name 2>/dev/null || true
        fi
      fi
    else
      gsettings reset org.gnome.desktop.wm.preferences button-layout 2>/dev/null || true
      gsettings reset org.gnome.desktop.wm.preferences theme 2>/dev/null || true
      gsettings reset org.gnome.desktop.interface gtk-theme 2>/dev/null || true
      gsettings reset org.gnome.desktop.interface icon-theme 2>/dev/null || true
      gsettings reset org.gnome.desktop.interface cursor-theme 2>/dev/null || true
      if gsettings list-schemas 2>/dev/null | grep -q "org.gnome.shell.extensions.user-theme"; then
        gsettings reset org.gnome.shell.extensions.user-theme name 2>/dev/null || true
      fi
    fi

    # Restore v2 font & sound baseline without removing the snapshot file
    if [ -f "$V2_SNAPSHOT_FILE" ] && has_cmd jq; then
      local spec schema gkey jkey fv
      for spec in "org.gnome.desktop.interface font-name font_name" \
                  "org.gnome.desktop.interface document-font-name document_font_name" \
                  "org.gnome.desktop.interface monospace-font-name monospace_font_name" \
                  "org.gnome.desktop.wm.preferences titlebar-font titlebar_font" \
                  "org.gnome.desktop.sound theme-name sound_theme" \
                  "org.gnome.desktop.sound event-sounds event_sounds"; do
        read -r schema gkey jkey <<< "$spec"
        fv="$(jq -r --arg k "$jkey" '.[$k] // empty' "$V2_SNAPSHOT_FILE")"
        [ -n "$fv" ] && gsettings set "$schema" "$gkey" "$fv" 2>/dev/null || true
      done
    fi
  fi

  # Strip macKali-managed CSS blocks (traffic lights, libadwaita, terminal) while keeping user CSS
  strip_mackali_css_blocks "$GTK4_CSS"
  strip_mackali_css_blocks "$GTK3_CSS"

  # Pause GNOME Terminal macOS profile (restored on --on from paused-state/terminal-profile.conf)
  if [ -f "$TERM_CONF" ] && [ -x "$REPO_ROOT/scripts/providers/terminal-provider.sh" ]; then
    "$REPO_ROOT/scripts/providers/terminal-provider.sh" --revert >/dev/null 2>&1 || true
  fi
}

do_pause() {
  if is_paused; then
    log_info "macKali is already turned off."
    return 0
  fi
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would snapshot active macKali state to $PAUSED_DIR"
    log_info "[DRY-RUN] Would stop mackalid, disable macKali extensions, and revert desktop theme to baseline"
    return 0
  fi

  mkdir -p "$STATE_DIR"
  save_active_state
  date -u +"%Y-%m-%dT%H:%M:%SZ" > "$PAUSED_FLAG"

  if use_systemd; then
    systemctl --user stop mackalid.service 2>/dev/null || true
  fi

  disable_mackali_extensions
  revert_appearance_non_destructively

  log_success "macKali turned off. Your files and settings are preserved — turn it back on anytime."
}

do_resume() {
  if ! is_paused; then
    log_info "macKali is already active."
    return 0
  fi
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would restore saved macKali state from $PAUSED_DIR and start mackalid"
    return 0
  fi

  rm -f "$PAUSED_FLAG"

  if [ -d "$PAUSED_DIR" ]; then
    [ -f "$PAUSED_DIR/gtk4.css" ] && { mkdir -p "$(dirname "$GTK4_CSS")"; cp "$PAUSED_DIR/gtk4.css" "$GTK4_CSS"; } || true
    [ -f "$PAUSED_DIR/gtk3.css" ] && { mkdir -p "$(dirname "$GTK3_CSS")"; cp "$PAUSED_DIR/gtk3.css" "$GTK3_CSS"; } || true
    [ -f "$PAUSED_DIR/gtk4-settings.ini" ] && { mkdir -p "$(dirname "$GTK4_SETTINGS")"; cp "$PAUSED_DIR/gtk4-settings.ini" "$GTK4_SETTINGS"; } || true
    [ -f "$PAUSED_DIR/gtk3-settings.ini" ] && { mkdir -p "$(dirname "$GTK3_SETTINGS")"; cp "$PAUSED_DIR/gtk3-settings.ini" "$GTK3_SETTINGS"; } || true

    if has_cmd dconf; then
      [ -f "$PAUSED_DIR/org_gnome_desktop.dconf" ] && dconf load /org/gnome/desktop/ < "$PAUSED_DIR/org_gnome_desktop.dconf" 2>/dev/null || true
      [ -f "$PAUSED_DIR/org_gnome_shell.dconf" ] && dconf load /org/gnome/shell/ < "$PAUSED_DIR/org_gnome_shell.dconf" 2>/dev/null || true
      [ -f "$PAUSED_DIR/org_gnome_shell_extensions.dconf" ] && dconf load /org/gnome/shell/extensions/ < "$PAUSED_DIR/org_gnome_shell_extensions.dconf" 2>/dev/null || true
    fi

    if has_cmd gsettings; then
      gsettings set org.gnome.shell disable-user-extensions false 2>/dev/null || true

      local saved_ena="" saved_dis=""
      [ -f "$PAUSED_DIR/enabled-extensions.txt" ] && saved_ena="$(cat "$PAUSED_DIR/enabled-extensions.txt")"
      [ -f "$PAUSED_DIR/disabled-extensions.txt" ] && saved_dis="$(cat "$PAUSED_DIR/disabled-extensions.txt")"

      # Collect all macKali extensions currently installed on this machine
      local installed_mackali=() ext
      local has_glidedock=false
      if [ -f "$HOME/.local/share/gnome-shell/extensions/glidedock@bquangthien25.github.io/metadata.json" ] || \
         [ -f "/usr/share/gnome-shell/extensions/glidedock@bquangthien25.github.io/metadata.json" ]; then
        has_glidedock=true
      fi
      for ext in "${MACKALI_EXTENSIONS[@]}"; do
        # Never enable Dash to Dock alongside GlideDock
        if [ "$ext" = "dash-to-dock@micxgx.gmail.com" ] && [ "$has_glidedock" = true ]; then
          continue
        fi
        if [ -f "$HOME/.local/share/gnome-shell/extensions/$ext/metadata.json" ] || \
           [ -f "/usr/share/gnome-shell/extensions/$ext/metadata.json" ]; then
          installed_mackali+=("$ext")
        fi
      done

      # Reconcile enabled/disabled lists: if the user manually disabled macKali's extensions
      # before turning macKali OFF, saved_ena won't have any macKali extensions — so fall back
      # to re-enabling every installed macKali extension automatically.
      local reconciled
      reconciled="$(python3 -I - "${saved_ena:-[]}" "${saved_dis:-[]}" \
        "$(printf '%s\n' "${installed_mackali[@]+"${installed_mackali[@]}"}")" <<'PYEOF'
import ast, sys

def parse_gvariant(s):
    s = s.strip()
    if s.startswith("@as "):
        s = s[4:].strip()
    try:
        v = ast.literal_eval(s)
        return [str(x) for x in v] if isinstance(v, list) else []
    except Exception:
        return []

def fmt_gvariant(items):
    if not items:
        return "[]"
    return "[" + ", ".join("'" + x.replace("'", "\\'") + "'" for x in items) + "]"

enabled = parse_gvariant(sys.argv[1])
disabled = parse_gvariant(sys.argv[2])
installed = [x for x in sys.argv[3].splitlines() if x]
installed_set = set(installed)

# Check if any macKali extension was enabled when paused; if none were, restore all installed ones
if not any(u in installed_set for u in enabled):
    for u in installed:
        if u not in enabled:
            enabled.append(u)
        disabled = [d for d in disabled if d != u]
else:
    # Ensure saved enabled extensions are never stuck in disabled-extensions
    ena_set = set(enabled)
    disabled = [d for d in disabled if d not in ena_set]

# Keep Ubuntu's stock dock disabled when GlideDock is coming back on
if "glidedock@bquangthien25.github.io" in enabled:
    enabled = [u for u in enabled if u != "ubuntu-dock@ubuntu.com"]
    if "ubuntu-dock@ubuntu.com" not in disabled:
        disabled.append("ubuntu-dock@ubuntu.com")

to_activate = [u for u in installed if u in enabled]
print(fmt_gvariant(enabled))
print(fmt_gvariant(disabled))
print("\n".join(to_activate))
PYEOF
      )"

      local new_ena new_dis
      new_ena="$(printf '%s\n' "$reconciled" | sed -n '1p')"
      new_dis="$(printf '%s\n' "$reconciled" | sed -n '2p')"
      [ -n "$new_dis" ] && gsettings set org.gnome.shell disabled-extensions "$new_dis" 2>/dev/null || true
      [ -n "$new_ena" ] && gsettings set org.gnome.shell enabled-extensions "$new_ena" 2>/dev/null || true

      if has_cmd gnome-extensions; then
        while IFS= read -r ext; do
          [ -n "$ext" ] && gnome-extensions enable "$ext" 2>/dev/null || true
        done < <(printf '%s\n' "$reconciled" | tail -n +3)
      fi
    fi

    if [ -f "$PAUSED_DIR/terminal-profile.conf" ] && [ -x "$REPO_ROOT/scripts/providers/terminal-provider.sh" ]; then
      local tmode
      tmode="$(grep -m1 '^mode=' "$PAUSED_DIR/terminal-profile.conf" | cut -d= -f2 || true)"
      if [ "$tmode" = "follow" ] || [ "$tmode" = "dark" ]; then
        "$REPO_ROOT/scripts/providers/terminal-provider.sh" --install --mode "$tmode" >/dev/null 2>&1 || true
      fi
    fi

    rm -rf "$PAUSED_DIR"
  fi

  if use_systemd; then
    systemctl --user start mackalid.service 2>/dev/null || true
  fi

  log_success "macKali turned back on."
}

case "$ACTION" in
  status)
    if is_paused; then
      echo "macKali: paused"
    else
      echo "macKali: active"
    fi
    ;;
  off) do_pause ;;
  on) do_resume ;;
esac
