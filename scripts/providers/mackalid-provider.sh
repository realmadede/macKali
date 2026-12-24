#!/usr/bin/env bash
# macKali Rust tools Provider (v2)
# Installs macKali's two Rust programs:
#   - mackalid: follows GNOME's light/dark setting for the MacTahoe themes, the macKali icon
#     overlay and the libadwaita stylesheet (systemd user service)
#   - mackali-settings: the macKali Settings app (GTK4 + libadwaita), with a .desktop entry
# Binary source for each, in order:
#   1. $MACKALI_MACKALID_BIN / $MACKALI_SETTINGS_BIN
#   2. bin/<name> shipped in a macKali release archive
#   3. a local build with cargo (rust/ in the repository)
# A tool with no binary source is skipped; the rest of macKali works without it.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
# shellcheck disable=SC1091
source "$REPO_ROOT/scripts/lib/common.sh"

CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
BIN_TARGET="$HOME/.local/bin/mackalid"
UNIT_DIR="$CONFIG_HOME/systemd/user"
UNIT_TARGET="$UNIT_DIR/mackalid.service"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
SETTINGS_ID="io.github.realmadede.macKali.Settings"
SETTINGS_BIN_TARGET="$HOME/.local/bin/mackali-settings"
SETTINGS_DESKTOP="$DATA_HOME/applications/$SETTINGS_ID.desktop"
STATE_DIR="$HOME/.config/macKali"
MANIFEST_FILE="$STATE_DIR/file-manifest.json"
ACTION="check"
DRY_RUN=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check) ACTION="check"; shift ;;
    --install) ACTION="install"; shift ;;
    --uninstall) ACTION="uninstall"; shift ;;
    --dry-run) DRY_RUN=true; shift ;;
    -h|--help)
      echo "macKali Rust tools Provider"
      echo "Usage: $0 [--check|--install|--uninstall] [--dry-run]"
      echo "Installs mackalid (light/dark follower for the MacTahoe themes, as a systemd user service)"
      echo "and macKali Settings (GTK4 app with a .desktop entry)."
      exit 0 ;;
    *) log_error "Unknown option: $1"; exit 1 ;;
  esac
done

# systemd is skipped in tests and containers (MACKALI_NO_SYSTEMD=1) or when it is missing
use_systemd() {
  [ "${MACKALI_NO_SYSTEMD:-0}" != "1" ] && has_cmd systemctl
}

manifest_add() {
  mkdir -p "$STATE_DIR"
  [ -f "$MANIFEST_FILE" ] || echo "[]" > "$MANIFEST_FILE"
  if has_cmd jq; then
    local tmp
    tmp="$(mktemp)"
    jq --arg d "$1" '. += [$d] | unique' "$MANIFEST_FILE" > "$tmp" && mv "$tmp" "$MANIFEST_FILE"
  fi
}

manifest_remove() {
  if [ -f "$MANIFEST_FILE" ] && has_cmd jq; then
    local tmp
    tmp="$(mktemp)"
    jq --arg d "$1" 'map(select(. != $d))' "$MANIFEST_FILE" > "$tmp" && mv "$tmp" "$MANIFEST_FILE"
  fi
}

# Print the path of a binary to install, building it if needed. $1 crate name, $2 override path
find_binary() {
  local name="$1" override="$2"
  if [ -n "$override" ]; then
    [ -x "$override" ] && { echo "$override"; return 0; }
    log_warn "Not an executable file: $override" >&2
    return 1
  fi
  if [ -x "$REPO_ROOT/bin/$name" ]; then
    echo "$REPO_ROOT/bin/$name"
    return 0
  fi
  local built="$REPO_ROOT/rust/target/release/$name"
  if [ -f "$REPO_ROOT/rust/Cargo.toml" ] && has_cmd cargo; then
    if [ "$DRY_RUN" = true ]; then
      echo "$built"
      return 0
    fi
    log_info "Building $name with cargo (first build downloads crates)..." >&2
    if (cd "$REPO_ROOT/rust" && cargo build --quiet --release -p "$name") >&2; then
      echo "$built"
      return 0
    fi
    log_warn "cargo build of $name failed." >&2
  fi
  return 1
}

install_settings_app() {
  local src
  if ! src="$(find_binary mackali-settings "${MACKALI_SETTINGS_BIN:-}")"; then
    log_warn "macKali Settings skipped (no release binary, or GTK4/libadwaita development files missing for cargo)."
    return 0
  fi
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would install $src to $SETTINGS_BIN_TARGET and add $SETTINGS_DESKTOP"
    return 0
  fi
  mkdir -p "$(dirname "$SETTINGS_BIN_TARGET")" "$(dirname "$SETTINGS_DESKTOP")"
  install -m 0755 "$src" "$SETTINGS_BIN_TARGET.new"
  mv -f "$SETTINGS_BIN_TARGET.new" "$SETTINGS_BIN_TARGET"
  # Absolute Exec: ~/.local/bin is not always on the session PATH.
  # Actions=new-window ensures GNOME Shell and GlideDock show "New Window" in the dock menu.
  cat > "$SETTINGS_DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=macKali Settings
Comment=Menu bar, Dynamic Island, dock, animations and appearance
Exec=$SETTINGS_BIN_TARGET
Icon=preferences-system
Categories=Settings;DesktopSettings;GTK;
Keywords=mac;macos;island;dock;menu;bar;theme;glass;
StartupNotify=true
StartupWMClass=$SETTINGS_ID
Actions=new-window;

[Desktop Action new-window]
Name=New Window
Exec=$SETTINGS_BIN_TARGET --new-window
EOF
  mkdir -p "$STATE_DIR"
  printf '%s\n' "$REPO_ROOT" > "$STATE_DIR/install-root"
  manifest_add "$SETTINGS_BIN_TARGET"
  manifest_add "$SETTINGS_DESKTOP"
  manifest_add "$STATE_DIR/install-root"
  if has_cmd update-desktop-database; then
    update-desktop-database -q "$(dirname "$SETTINGS_DESKTOP")" 2>/dev/null || true
  fi
  log_success "Installed macKali Settings"
}

uninstall_settings_app() {
  [ -e "$SETTINGS_BIN_TARGET" ] || [ -e "$SETTINGS_DESKTOP" ] || return 0
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would remove $SETTINGS_BIN_TARGET and $SETTINGS_DESKTOP"
    return 0
  fi
  rm -f "$SETTINGS_BIN_TARGET" "$SETTINGS_DESKTOP" "$STATE_DIR/install-root"
  manifest_remove "$SETTINGS_BIN_TARGET"
  manifest_remove "$SETTINGS_DESKTOP"
  manifest_remove "$STATE_DIR/install-root"
  if has_cmd update-desktop-database; then
    update-desktop-database -q "$(dirname "$SETTINGS_DESKTOP")" 2>/dev/null || true
  fi
  log_success "Removed macKali Settings"
}

write_unit() {
  cat > "$UNIT_TARGET" <<EOF
[Unit]
Description=macKali light/dark follower for MacTahoe themes
Documentation=https://github.com/realmadede/macKali
PartOf=graphical-session.target
After=graphical-session.target

[Service]
Type=simple
ExecStart=$BIN_TARGET
Restart=on-failure
RestartSec=5

[Install]
WantedBy=graphical-session.target
EOF
}

case "$ACTION" in
  check)
    if [ -x "$BIN_TARGET" ] && [ -f "$UNIT_TARGET" ]; then
      state="installed"
      if use_systemd; then
        state="installed ($(systemctl --user is-active mackalid.service 2>/dev/null || true))"
      fi
      echo "mackalid: $state"
    else
      echo "mackalid: not installed"
    fi
    if [ -x "$SETTINGS_BIN_TARGET" ] && [ -f "$SETTINGS_DESKTOP" ]; then
      echo "macKali Settings: installed"
    else
      echo "macKali Settings: not installed"
    fi
    ;;
  install)
    install_settings_app
    if ! BIN_SOURCE="$(find_binary mackalid "${MACKALI_MACKALID_BIN:-}")"; then
      log_warn "No mackalid binary (no release binary and no cargo); light/dark switching of the MacTahoe theme is skipped."
      exit 0
    fi
    if [ "$DRY_RUN" = true ]; then
      log_info "[DRY-RUN] Would install $BIN_SOURCE to $BIN_TARGET and enable $UNIT_TARGET"
      exit 0
    fi
    mkdir -p "$(dirname "$BIN_TARGET")" "$UNIT_DIR"
    # Replace through a temporary file: a running service keeps its old binary until restarted
    install -m 0755 "$BIN_SOURCE" "$BIN_TARGET.new"
    mv -f "$BIN_TARGET.new" "$BIN_TARGET"
    write_unit
    manifest_add "$BIN_TARGET"
    manifest_add "$UNIT_TARGET"
    # Apply once now, so the current light/dark setting is right before the service starts
    "$BIN_TARGET" --once || true
    if use_systemd; then
      systemctl --user daemon-reload 2>/dev/null || true
      if systemctl --user enable mackalid.service 2>/dev/null; then
        systemctl --user restart mackalid.service 2>/dev/null || true
      else
        log_warn "Could not enable mackalid.service; start it with: systemctl --user enable --now mackalid.service"
      fi
    fi
    log_success "Installed mackalid (follows light/dark for the MacTahoe themes)"
    ;;
  uninstall)
    uninstall_settings_app
    if [ ! -e "$BIN_TARGET" ] && [ ! -e "$UNIT_TARGET" ]; then
      exit 0
    fi
    if [ "$DRY_RUN" = true ]; then
      log_info "[DRY-RUN] Would stop mackalid.service and remove $BIN_TARGET and $UNIT_TARGET"
      exit 0
    fi
    if use_systemd; then
      systemctl --user disable --now mackalid.service 2>/dev/null || true
    fi
    rm -f "$UNIT_TARGET" "$BIN_TARGET"
    manifest_remove "$UNIT_TARGET"
    manifest_remove "$BIN_TARGET"
    if use_systemd; then
      systemctl --user daemon-reload 2>/dev/null || true
    fi
    log_success "Removed mackalid"
    ;;
esac
