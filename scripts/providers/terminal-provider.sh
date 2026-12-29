#!/usr/bin/env bash
# macKali GNOME Terminal Profile Provider (v2.1.1, opt-in, rootless)
# Creates a dedicated macOS-styled GNOME Terminal profile (never overwrites Kali's default)
# and records the user's previous default profile UUID for clean revert/uninstall.
# Modes:
#   follow  - live Light/Dark switching synced by mackalid
#   dark    - always use macOS Tahoe Dark palette even when desktop is Light
#   off     - revert to original default profile and remove macKali's profile

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
# shellcheck disable=SC1091
source "$REPO_ROOT/scripts/lib/common.sh"

PROFILE_UUID="7a2c6b10-4e9d-4c8f-9b2a-6d1e0f4c8a01"
LEGACY_SETTINGS_PATH="/org/gnome/terminal/legacy/"
PROFILES_PATH="/org/gnome/terminal/legacy/profiles:/"
PROFILE_DIR="${PROFILES_PATH}:${PROFILE_UUID}/"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
STATE_DIR="$CONFIG_HOME/macKali"
STATE_FILE="$STATE_DIR/terminal-profile.conf"
GTK3_CSS="$CONFIG_HOME/gtk-3.0/gtk.css"
CSS_BEGIN="/* === BEGIN MACKALI TERMINAL === */"
CSS_END="/* === END MACKALI TERMINAL === */"

ACTION="check"
MODE="follow"
DRY_RUN=false

usage() {
  echo "Usage: $0 [--check | --install | --revert] [--mode follow|dark] [--dry-run]"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --check) ACTION="check" ;;
    --install) ACTION="install" ;;
    --revert|--uninstall) ACTION="revert" ;;
    --mode)
      MODE="${2:-}"
      case "$MODE" in
        follow|dark) ;;
        off) ACTION="revert" ;;
        *) log_error "Invalid mode: $MODE (expected follow, dark, or off)"; exit 1 ;;
      esac
      shift
      ;;
    --dry-run) DRY_RUN=true ;;
    -h|--help) usage; exit 0 ;;
    *) log_error "Unknown option: $1"; usage; exit 1 ;;
  esac
  shift
done

terminal_available() {
  has_cmd dconf && (has_cmd gnome-terminal || dconf list "$PROFILES_PATH" >/dev/null 2>&1 || [ "${MACKALI_FORCE_TERMINAL:-0}" = "1" ])
}

current_scheme_is_dark() {
  if has_cmd gsettings; then
    [ "$(gsettings get org.gnome.desktop.interface color-scheme 2>/dev/null | tr -d "'")" = "prefer-dark" ]
    return $?
  fi
  return 0
}

write_gtk3_padding() {
  local variant="${1:-dark}" bg bg_backdrop border_col shadow_col block
  if [ "$variant" = "light" ]; then
    bg="rgba(247, 247, 250, 0.96)"
    bg_backdrop="rgba(247, 247, 250, 0.90)"
    border_col="rgba(0, 0, 0, 0.08)"
    shadow_col="rgba(255, 255, 255, 0.85)"
  else
    bg="rgba(18, 19, 24, 0.92)"
    bg_backdrop="rgba(18, 19, 24, 0.86)"
    border_col="rgba(255, 255, 255, 0.06)"
    shadow_col="rgba(255, 255, 255, 0.08)"
  fi
  block="${CSS_BEGIN}
vte-terminal {
  padding: 12px 14px;
}
terminal-window headerbar.titlebar,
terminal-window headerbar.titlebar.default-decoration,
.terminal-window headerbar.titlebar,
.terminal-window headerbar.titlebar.default-decoration {
  background-color: ${bg};
  background-image: none;
  border-bottom: 1px solid ${border_col};
  box-shadow: inset 0 1px ${shadow_col};
}
terminal-window headerbar.titlebar:backdrop,
terminal-window headerbar.titlebar.default-decoration:backdrop,
.terminal-window headerbar.titlebar:backdrop,
.terminal-window headerbar.titlebar.default-decoration:backdrop {
  background-color: ${bg_backdrop};
  background-image: none;
}
${CSS_END}"
  mkdir -p "$(dirname "$GTK3_CSS")"
  python3 - "$GTK3_CSS" "$CSS_BEGIN" "$CSS_END" "$block" <<'PYEOF'
import os, sys
path, begin, end, block = sys.argv[1:5]
content = open(path, encoding="utf-8").read() if os.path.isfile(path) else ""
if begin in content and end in content:
    s = content.index(begin)
    e = content.index(end, s) + len(end)
    if e < len(content) and content[e] == "\n":
        e += 1
    content = content[:s] + block + "\n" + content[e:]
else:
    if content and not content.endswith("\n"):
        content += "\n"
    content += block + "\n"
tmp = path + ".mackali.tmp"
with open(tmp, "w", encoding="utf-8") as f:
    f.write(content)
os.replace(tmp, path)
PYEOF
}

remove_gtk3_padding() {
  [ -f "$GTK3_CSS" ] || return 0
  python3 - "$GTK3_CSS" "$CSS_BEGIN" "$CSS_END" <<'PYEOF'
import os, sys
path, begin, end = sys.argv[1:4]
content = open(path, encoding="utf-8").read()
if begin not in content or end not in content:
    sys.exit(0)
s = content.index(begin)
e = content.index(end, s) + len(end)
if e < len(content) and content[e] == "\n":
    e += 1
out = (content[:s] + content[e:]).lstrip("\n")
tmp = path + ".mackali.tmp"
with open(tmp, "w", encoding="utf-8") as f:
    f.write(out)
os.replace(tmp, path)
PYEOF
}

apply_palette() {
  local variant="$1"
  dconf write "${PROFILE_DIR}visible-name" "'macKali'"
  dconf write "${PROFILE_DIR}use-theme-colors" "false"
  dconf write "${PROFILE_DIR}use-system-font" "true"
  dconf write "${PROFILE_DIR}cursor-shape" "'ibeam'"
  dconf write "${PROFILE_DIR}scrollbar-policy" "'never'"
  dconf write "${PROFILE_DIR}cursor-colors-set" "true"
  dconf write "${PROFILE_DIR}bold-color-same-as-fg" "false"
  dconf write "${PROFILE_DIR}use-transparent-background" "true"

  if [ "$variant" = "light" ]; then
    dconf write "${PROFILE_DIR}background-color" "'#f7f7fa'"
    dconf write "${PROFILE_DIR}foreground-color" "'#1d1d1f'"
    dconf write "${PROFILE_DIR}bold-color" "'#000000'"
    dconf write "${PROFILE_DIR}cursor-background-color" "'#007aff'"
    dconf write "${PROFILE_DIR}cursor-foreground-color" "'#ffffff'"
    dconf write "${PROFILE_DIR}background-transparency-percent" "8"
    dconf write "${PROFILE_DIR}palette" "['#1d1d1f', '#d70015', '#1b8a3a', '#a16207', '#0062cc', '#8944ab', '#0e7490', '#6e6e73', '#48484a', '#ff3b30', '#248a3d', '#b25000', '#007aff', '#af52de', '#0891b2', '#8e8e93']"
  else
    dconf write "${PROFILE_DIR}background-color" "'#121318'"
    dconf write "${PROFILE_DIR}foreground-color" "'#f5f5f7'"
    dconf write "${PROFILE_DIR}bold-color" "'#ffffff'"
    dconf write "${PROFILE_DIR}cursor-background-color" "'#0a84ff'"
    dconf write "${PROFILE_DIR}cursor-foreground-color" "'#ffffff'"
    dconf write "${PROFILE_DIR}background-transparency-percent" "12"
    dconf write "${PROFILE_DIR}palette" "['#2c2d35', '#ff453a', '#30d158', '#ffd60a', '#0a84ff', '#bf5af2', '#64d2ff', '#e5e5ea', '#636366', '#ff6961', '#4cd964', '#ffe047', '#409cff', '#da8fff', '#70d7ff', '#ffffff']"
  fi
}

apply_window_chrome() {
  local mode="$1" variant="$2"
  # Hide the legacy File/Edit/View menubar and enable modern macOS-style headerbar
  dconf write "${LEGACY_SETTINGS_PATH}default-show-menubar" "false"
  dconf write "${LEGACY_SETTINGS_PATH}headerbar" "@mb true"
  if [ "$mode" = "dark" ]; then
    dconf write "${LEGACY_SETTINGS_PATH}theme-variant" "'dark'"
  elif [ "$variant" = "light" ]; then
    dconf write "${LEGACY_SETTINGS_PATH}theme-variant" "'light'"
  else
    dconf write "${LEGACY_SETTINGS_PATH}theme-variant" "'dark'"
  fi
}

update_profile_list() {
  local op="$1" raw updated
  raw="$(dconf read "${PROFILES_PATH}list" 2>/dev/null || true)"
  updated="$(python3 - "$raw" "$PROFILE_UUID" "$op" <<'PYEOF'
import ast, sys
raw, uuid, op = sys.argv[1:4]
items = []
if raw.strip():
    try:
        parsed = ast.literal_eval(raw.strip())
        if isinstance(parsed, list):
            items = [str(x) for x in parsed]
    except Exception:
        items = []
if op == "add":
    if uuid not in items:
        items.append(uuid)
else:
    items = [x for x in items if x != uuid]
print("[" + ", ".join(f"'{x}'" for x in items) + "]")
PYEOF
)"
  if [ "$updated" = "[]" ]; then
    dconf reset "${PROFILES_PATH}list" 2>/dev/null || true
  else
    dconf write "${PROFILES_PATH}list" "$updated"
  fi
}

read_state_key() {
  local key="$1"
  [ -f "$STATE_FILE" ] || return 0
  awk -F= -v k="$key" '$1 == k { sub(/^[^=]*=/, ""); print; exit }' "$STATE_FILE"
}

do_check() {
  if [ -f "$STATE_FILE" ]; then
    local mode
    mode="$(read_state_key mode)"
    echo "macKali GNOME Terminal profile: active (mode=${mode:-follow})"
  else
    echo "macKali GNOME Terminal profile: off"
  fi
}

do_install() {
  if ! terminal_available; then
    log_error "GNOME Terminal is not installed on this system (e.g. Fedora uses Ptyxis instead of gnome-terminal)."
    return 1
  fi
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would install macKali GNOME Terminal profile (mode=$MODE)"
    return 0
  fi

  local prev_default="" current_default="" prev_menubar="" prev_headerbar="" prev_variant=""
  if [ -f "$STATE_FILE" ]; then
    # Re-install (e.g. mode switch or --update): keep original pre-macKali baseline values
    prev_default="$(read_state_key prev_default)"
    prev_menubar="$(read_state_key prev_menubar)"
    prev_headerbar="$(read_state_key prev_headerbar)"
    prev_variant="$(read_state_key prev_variant)"
  else
    current_default="$(dconf read "${PROFILES_PATH}default" 2>/dev/null | tr -d "'" || true)"
    if [ -n "$current_default" ] && [ "$current_default" != "$PROFILE_UUID" ]; then
      prev_default="$current_default"
    fi
    prev_menubar="$(dconf read "${LEGACY_SETTINGS_PATH}default-show-menubar" 2>/dev/null || true)"
    prev_headerbar="$(dconf read "${LEGACY_SETTINGS_PATH}headerbar" 2>/dev/null || true)"
    prev_variant="$(dconf read "${LEGACY_SETTINGS_PATH}theme-variant" 2>/dev/null || true)"
  fi

  local variant="dark"
  if [ "$MODE" = "follow" ] && ! current_scheme_is_dark; then
    variant="light"
  fi

  update_profile_list add
  apply_palette "$variant"
  apply_window_chrome "$MODE" "$variant"
  dconf write "${PROFILES_PATH}default" "'$PROFILE_UUID'"
  write_gtk3_padding "$variant"

  mkdir -p "$STATE_DIR"
  {
    printf 'mode=%s\n' "$MODE"
    printf 'profile_uuid=%s\n' "$PROFILE_UUID"
    [ -n "$prev_default" ] && printf 'prev_default=%s\n' "$prev_default"
    [ -n "$prev_menubar" ] && printf 'prev_menubar=%s\n' "$prev_menubar"
    [ -n "$prev_headerbar" ] && printf 'prev_headerbar=%s\n' "$prev_headerbar"
    [ -n "$prev_variant" ] && printf 'prev_variant=%s\n' "$prev_variant"
  } > "$STATE_FILE"

  log_success "Installed macKali GNOME Terminal profile (mode=$MODE)"
}

do_revert() {
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would revert macKali GNOME Terminal profile and restore original default"
    return 0
  fi

  local prev_default current_default prev_menubar prev_headerbar prev_variant
  prev_default="$(read_state_key prev_default)"
  prev_menubar="$(read_state_key prev_menubar)"
  prev_headerbar="$(read_state_key prev_headerbar)"
  prev_variant="$(read_state_key prev_variant)"
  if has_cmd dconf; then
    current_default="$(dconf read "${PROFILES_PATH}default" 2>/dev/null | tr -d "'" || true)"
    if [ "$current_default" = "$PROFILE_UUID" ]; then
      if [ -n "$prev_default" ]; then
        dconf write "${PROFILES_PATH}default" "'$prev_default'"
      else
        dconf reset "${PROFILES_PATH}default" 2>/dev/null || true
      fi
    fi
    if [ -n "$prev_menubar" ]; then
      dconf write "${LEGACY_SETTINGS_PATH}default-show-menubar" "$prev_menubar"
    else
      dconf reset "${LEGACY_SETTINGS_PATH}default-show-menubar" 2>/dev/null || true
    fi
    if [ -n "$prev_headerbar" ]; then
      dconf write "${LEGACY_SETTINGS_PATH}headerbar" "$prev_headerbar"
    else
      dconf reset "${LEGACY_SETTINGS_PATH}headerbar" 2>/dev/null || true
    fi
    if [ -n "$prev_variant" ]; then
      dconf write "${LEGACY_SETTINGS_PATH}theme-variant" "$prev_variant"
    else
      dconf reset "${LEGACY_SETTINGS_PATH}theme-variant" 2>/dev/null || true
    fi
    update_profile_list remove
    dconf reset -f "$PROFILE_DIR" 2>/dev/null || true
  fi
  remove_gtk3_padding
  rm -f "$STATE_FILE"
  log_success "Reverted macKali GNOME Terminal profile"
}

case "$ACTION" in
  check) do_check ;;
  install) do_install ;;
  revert) do_revert ;;
esac
