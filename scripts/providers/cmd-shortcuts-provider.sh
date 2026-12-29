#!/usr/bin/env bash
# macKali ⌘ (Cmd) Shortcuts Provider (opt-in, uses Kali's official keyd daemon)
# Makes Super act as macOS Cmd (⌘C, ⌘V, ⌘W, ⌘T, ⌘Q, ⌘Tab, ⌘Space for Spotlight)
# while keeping physical Ctrl+C untouched for Kali terminal tools and keeping a
# single tap of Super opening GNOME Overview.
#
# Never runs apt silently: if keyd is missing, tells the user the one apt command.
# Only writes /etc/keyd/mackali-cmd.conf; --revert removes only that file.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# shellcheck disable=SC1091
source "$REPO_ROOT/scripts/lib/common.sh"

KEYD_DIR="${MACKALI_KEYD_DIR:-/etc/keyd}"
CONF_FILE="$KEYD_DIR/mackali-cmd.conf"
KEYD_BIN="${MACKALI_KEYD_BIN:-}"
RAW_SUDO="${MACKALI_SUDO-sudo}"
case "$RAW_SUDO" in
  ""|sudo|pkexec) SUDO="$RAW_SUDO" ;;
  *) log_error "Unsupported MACKALI_SUDO value: $RAW_SUDO"; exit 1 ;;
esac

run_privileged() {
  if [ -n "$SUDO" ]; then
    "$SUDO" "$@"
  else
    "$@"
  fi
}

CMD_TMP=""
cleanup_cmd_tmp() { [ -n "$CMD_TMP" ] && rm -f "$CMD_TMP"; }
trap cleanup_cmd_tmp EXIT INT TERM

ACTION="check"
DRY_RUN=false
INSTALL_KEYD=false

usage() {
  cat <<EOF
Usage: $0 [--check | --install | --revert] [--install-keyd] [--dry-run]

  --check         Show whether macKali ⌘ shortcuts are installed (default, read-only)
  --install       Install $CONF_FILE and enable keyd (asks for elevation once)
  --install-keyd  Install the 'keyd' package via apt first if missing (same elevation prompt)
  --revert        Remove $CONF_FILE and reload keyd (asks for elevation once)
  --dry-run       Preview what would happen; change nothing
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check) ACTION="check" ;;
    --install) ACTION="install" ;;
    --install-keyd) INSTALL_KEYD=true ;;
    --revert|--uninstall) ACTION="revert" ;;
    --dry-run) DRY_RUN=true ;;
    -h|--help) usage; exit 0 ;;
    *) log_error "Unknown option: $1"; usage; exit 1 ;;
  esac
  shift
done

resolve_keyd_bin() {
  if [ -n "$KEYD_BIN" ]; then
    if has_cmd "$KEYD_BIN" || [ -x "$KEYD_BIN" ]; then
      echo "$KEYD_BIN"
      return 0
    fi
    return 1
  fi
  local c
  for c in keyd keyd.rvaiya /usr/bin/keyd /usr/bin/keyd.rvaiya /usr/local/bin/keyd /usr/local/bin/keyd.rvaiya; do
    if has_cmd "$c" || [ -x "$c" ]; then
      echo "$c"
      return 0
    fi
  done
  return 1
}

keyd_installed() {
  resolve_keyd_bin >/dev/null 2>&1
}

is_installed() {
  [ -f "$CONF_FILE" ] && grep -q "macKali Cmd Shortcuts" "$CONF_FILE" 2>/dev/null
}

render_config() {
  cat <<'EOF'
# macKali Cmd Shortcuts (managed by scripts/providers/cmd-shortcuts-provider.sh)
# Tap Super for GNOME Overview; hold Super as macOS Cmd (⌘C, ⌘V, ⌘W, ⌘T, ⌘Q, ⌘Tab, ⌘Space).
# Physical Ctrl stays Ctrl so Ctrl+C / Ctrl+Z keep working normally in Kali terminals.

[ids]
*

[main]
leftmeta = overload(mackali_cmd, leftmeta)
rightmeta = overload(mackali_cmd, rightmeta)

[mackali_cmd:C]
space = A-space
q = A-f4
tab = A-tab
left = home
right = end
up = C-home
down = C-end
backspace = C-backspace

# Keep Super+Shift+V passing Super+Shift+V to GNOME Shell for macKali Clipboard history
# while physical Ctrl+Shift+V stays untouched for terminal paste.
[mackali_cmd+shift]
v = M-S-v
EOF
}

do_check() {
  if ! keyd_installed; then
    if has_cmd dnf; then
      log_info "macKali ⌘ shortcuts: not ready (on Fedora: sudo dnf copr enable -y alternateved/keyd && sudo dnf install -y keyd)"
    elif has_cmd pacman; then
      log_info "macKali ⌘ shortcuts: not ready (install keyd first: sudo pacman -S --noconfirm keyd)"
    else
      log_info "macKali ⌘ shortcuts: not ready (install keyd first: sudo apt install -y keyd)"
    fi
    return 0
  fi
  if is_installed; then
    log_success "macKali ⌘ shortcuts: active ($CONF_FILE)"
  else
    log_info "macKali ⌘ shortcuts: off (opt-in: ./scripts/providers/cmd-shortcuts-provider.sh --install)"
  fi
  return 0
}

do_install() {
  local need_pkg="0"
  if ! keyd_installed; then
    if [ "$INSTALL_KEYD" = true ] && { has_cmd apt-get || has_cmd dnf || has_cmd pacman; }; then
      need_pkg="1"
    else
      if has_cmd dnf; then
        log_error "'keyd' is not installed. Install it first with: sudo dnf install -y keyd"
      elif has_cmd pacman; then
        log_error "'keyd' is not installed. Install it first with: sudo pacman -S --noconfirm keyd"
      else
        log_error "'keyd' is not installed. Install it first with: sudo apt install -y keyd"
      fi
      return 1
    fi
  fi
  if [ "$DRY_RUN" = true ]; then
    [ "$need_pkg" = "1" ] && log_info "[dry-run] Would install keyd via system package manager"
    log_info "[dry-run] Would write $CONF_FILE and reload keyd (elevation once)"
    return 0
  fi
  local tmp
  tmp="$(mktemp)"
  CMD_TMP="$tmp"
  render_config > "$tmp"
  log_info "Installing macKali ⌘ shortcuts ($CONF_FILE) — asks for your password once."
  if [ "${MACKALI_NO_SYSTEMD:-0}" = "1" ]; then
    run_privileged sh -c 'mkdir -p "$1" && install -m 0644 "$2" "$3"' _ "$KEYD_DIR" "$tmp" "$CONF_FILE"
  else
    run_privileged sh -c '
      set -e
      if [ "$4" = "1" ]; then
        if command -v apt-get >/dev/null 2>&1; then
          DEBIAN_FRONTEND=noninteractive apt-get update -qq
          DEBIAN_FRONTEND=noninteractive apt-get install -y -qq keyd
        elif command -v dnf >/dev/null 2>&1; then
          if ! dnf install -y -q keyd 2>/dev/null; then
            echo "keyd is not in Fedora default repositories. Enable COPR first:" >&2
            echo "  sudo dnf copr enable -y alternateved/keyd && sudo dnf install -y keyd" >&2
            exit 1
          fi
        elif command -v pacman >/dev/null 2>&1; then
          pacman -Sy --noconfirm keyd
        fi
      fi
      mkdir -p "$1"
      install -m 0644 "$2" "$3"
      systemctl enable --now keyd
      KEYD_CMD=""
      for c in keyd keyd.rvaiya /usr/bin/keyd /usr/bin/keyd.rvaiya /usr/local/bin/keyd /usr/local/bin/keyd.rvaiya; do
        if command -v "$c" >/dev/null 2>&1 || [ -x "$c" ]; then KEYD_CMD="$c"; break; fi
      done
      if [ -n "$KEYD_CMD" ]; then
        "$KEYD_CMD" reload || systemctl restart keyd
      else
        systemctl restart keyd
      fi
    ' _ "$KEYD_DIR" "$tmp" "$CONF_FILE" "$need_pkg"
  fi
  rm -f "$tmp"
  log_success "macKali ⌘ shortcuts enabled (⌘C/V/W/T/Q, ⌘Tab, ⌘Space for Spotlight; physical Ctrl+C unchanged)."
  log_info "Undo any time: ./scripts/providers/cmd-shortcuts-provider.sh --revert"
}

do_revert() {
  if ! is_installed; then
    log_info "macKali ⌘ shortcuts are not installed; nothing to revert."
    return 0
  fi
  if [ "$DRY_RUN" = true ]; then
    log_info "[dry-run] Would remove $CONF_FILE and reload keyd (elevation once)"
    return 0
  fi
  if [ "${MACKALI_NO_SYSTEMD:-0}" = "1" ]; then
    run_privileged rm -f "$CONF_FILE"
  else
    run_privileged sh -c '
      rm -f "$1"
      KEYD_CMD=""
      for c in keyd keyd.rvaiya /usr/bin/keyd /usr/bin/keyd.rvaiya /usr/local/bin/keyd /usr/local/bin/keyd.rvaiya; do
        if command -v "$c" >/dev/null 2>&1 || [ -x "$c" ]; then KEYD_CMD="$c"; break; fi
      done
      if ls "$2"/*.conf >/dev/null 2>&1; then
        if [ -n "$KEYD_CMD" ]; then "$KEYD_CMD" reload 2>/dev/null || systemctl restart keyd 2>/dev/null || true; else systemctl restart keyd 2>/dev/null || true; fi
      else
        systemctl disable --now keyd 2>/dev/null || true
      fi
    ' _ "$CONF_FILE" "$KEYD_DIR"
  fi
  log_success "macKali ⌘ shortcuts removed and standard Kali shortcuts restored."
}

case "$ACTION" in
  check) do_check ;;
  install) do_install ;;
  revert) do_revert ;;
esac
