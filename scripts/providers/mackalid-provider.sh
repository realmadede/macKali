#!/usr/bin/env bash
# macKali Rust tools Provider (v2)
# Installs macKali's three Rust programs:
#   - mackalid: follows GNOME's light/dark setting for the MacTahoe themes, the macKali icon
#     overlay and the libadwaita stylesheet (systemd user service)
#   - mackali-settings: the macKali Settings app (GTK4 + libadwaita), with a .desktop entry
#   - mackali-notes: offline zero-telemetry Markdown Notes app (GTK4 + libadwaita)
# Binary source for each, in order:
#   1. $MACKALI_MACKALID_BIN / $MACKALI_SETTINGS_BIN / $MACKALI_NOTES_BIN
#   2. bin/<name> shipped in a macKali release archive
#   3. a local build with cargo (rust/ in the repository)
#   4. SHA-256 verified prebuilt x86_64 binary from GitHub Releases (so git clone works without Rust)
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
SETTINGS_ICON_TARGET="$DATA_HOME/icons/hicolor/scalable/apps/mackali-brand.svg"
NOTES_ID="io.github.realmadede.macKali.Notes"
NOTES_BIN_TARGET="$HOME/.local/bin/mackali-notes"
NOTES_DESKTOP="$DATA_HOME/applications/$NOTES_ID.desktop"
NOTES_ICON_TARGET="$DATA_HOME/icons/hicolor/scalable/apps/mackali-notes.svg"
RUNTIME_DIR="$DATA_HOME/macKali/runtime"
STATE_DIR="$CONFIG_HOME/macKali"
MANIFEST_FILE="$STATE_DIR/file-manifest.json"
ACTION="check"
DRY_RUN=false
RELEASE_BIN_CACHE=""
RELEASE_TMP_DIR=""
FOUND_BINARY=""

cleanup_release_cache() {
  [ -n "$RELEASE_TMP_DIR" ] && [ -d "$RELEASE_TMP_DIR" ] && rm -rf "$RELEASE_TMP_DIR"
  return 0
}
trap cleanup_release_cache EXIT INT TERM

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check) ACTION="check"; shift ;;
    --install) ACTION="install"; shift ;;
    --uninstall) ACTION="uninstall"; shift ;;
    --dry-run) DRY_RUN=true; shift ;;
    -h|--help)
      echo "macKali Rust tools Provider"
      echo "Usage: $0 [--check|--install|--uninstall] [--dry-run]"
      echo "Installs mackalid (light/dark follower for the MacTahoe themes, as a systemd user service),"
      echo "macKali Settings (GTK4 app), and macKali Notes (offline Markdown Notes app)."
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

# Fetch prebuilt x86_64 or aarch64 binaries from the matching GitHub Release tarball (verified via SHA256SUMS).
fetch_release_binaries() {
  local arch ver tag base_url archive_name tmp
  arch="${MACKALI_ARCH:-$(uname -m)}"
  case "$arch" in
    x86_64|aarch64|arm64) ;;
    *) return 1 ;;
  esac
  [ "$arch" = "arm64" ] && arch="aarch64"
  [ "${MACKALI_NO_RELEASE_FETCH:-0}" = "1" ] && return 1
  has_cmd curl && has_cmd tar && has_cmd sha256sum || return 1

  ver="$(get_mackali_version "$REPO_ROOT")"
  [ -n "$ver" ] && [ "$ver" != "unknown" ] || return 1
  tag="v${ver#v}"
  archive_name="macKali-${tag}.tar.gz"
  base_url="${MACKALI_RELEASE_BASE_URL:-https://github.com/realmadede/macKali/releases/download/${tag}}"

  if [ "$DRY_RUN" = true ]; then
    return 0
  fi

  if [ -n "$RELEASE_BIN_CACHE" ] && [ -d "$RELEASE_BIN_CACHE" ]; then
    return 0
  fi

  tmp="$(mktemp -d)"
  log_info "Fetching verified prebuilt binaries for ${tag} (${arch})..." >&2
  if ! curl -fsSL --connect-timeout 10 --max-time 60 "${base_url}/${archive_name}" -o "$tmp/${archive_name}" 2>/dev/null || \
     ! curl -fsSL --connect-timeout 10 --max-time 30 "${base_url}/SHA256SUMS" -o "$tmp/SHA256SUMS" 2>/dev/null; then
    rm -rf "$tmp"
    return 1
  fi
  if ! (cd "$tmp" && grep -F "  ${archive_name}" SHA256SUMS | sha256sum -c - >/dev/null 2>&1); then
    log_warn "Release archive SHA-256 verification failed; skipping prebuilt binary fetch." >&2
    rm -rf "$tmp"
    return 1
  fi
  mkdir -p "$tmp/out"
  if ! tar -xzf "$tmp/${archive_name}" -C "$tmp/out" --strip-components=1 "macKali-${tag}/bin" 2>/dev/null; then
    rm -rf "$tmp"
    return 1
  fi
  rm -f "$tmp/${archive_name}" "$tmp/SHA256SUMS"
  RELEASE_TMP_DIR="$tmp"
  if [ "$arch" = "aarch64" ]; then
    RELEASE_BIN_CACHE="$tmp/out/bin/aarch64"
  else
    RELEASE_BIN_CACHE="$tmp/out/bin"
  fi
  [ -d "$RELEASE_BIN_CACHE" ]
}

# Resolve a binary path into FOUND_BINARY (no subshell so RELEASE_BIN_CACHE persists across calls).
# $1 crate name, $2 override path
find_binary() {
  local name="$1" override="$2"
  FOUND_BINARY=""
  if [ -n "$override" ]; then
    [ -x "$override" ] && { FOUND_BINARY="$override"; return 0; }
    log_warn "Not an executable file: $override" >&2
    return 1
  fi
  local arch="${MACKALI_ARCH:-$(uname -m)}"
  [ "$arch" = "arm64" ] && arch="aarch64"
  if [ "$arch" = "x86_64" ] && [ -x "$REPO_ROOT/bin/$name" ]; then
    FOUND_BINARY="$REPO_ROOT/bin/$name"
    return 0
  elif [ "$arch" = "aarch64" ] && [ -x "$REPO_ROOT/bin/aarch64/$name" ]; then
    FOUND_BINARY="$REPO_ROOT/bin/aarch64/$name"
    return 0
  fi
  if [ -n "$RELEASE_BIN_CACHE" ] && [ -x "$RELEASE_BIN_CACHE/$name" ]; then
    FOUND_BINARY="$RELEASE_BIN_CACHE/$name"
    return 0
  fi
  local built="$REPO_ROOT/rust/target/release/$name"
  if [ "${MACKALI_SKIP_CARGO:-0}" != "1" ] && [ -f "$REPO_ROOT/rust/Cargo.toml" ] && has_cmd cargo; then
    if [ "$DRY_RUN" = true ]; then
      FOUND_BINARY="$built"
      return 0
    fi
    log_info "Building $name with cargo (first build downloads crates)..." >&2
    if (cd "$REPO_ROOT/rust" && cargo build --quiet --release -p "$name") >&2; then
      FOUND_BINARY="$built"
      return 0
    fi
    log_warn "cargo build of $name failed; trying prebuilt release binary..." >&2
  fi
  if fetch_release_binaries; then
    if [ "$DRY_RUN" = true ]; then
      FOUND_BINARY="<release-archive>/bin/$name"
      return 0
    fi
    if [ -x "$RELEASE_BIN_CACHE/$name" ]; then
      FOUND_BINARY="$RELEASE_BIN_CACHE/$name"
      return 0
    fi
  fi
  return 1
}

install_settings_app() {
  local src
  if ! find_binary mackali-settings "${MACKALI_SETTINGS_BIN:-}"; then
    log_warn "macKali Settings skipped (no release binary, or GTK4/libadwaita development files missing for cargo)."
    return 0
  fi
  src="$FOUND_BINARY"
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would install $src to $SETTINGS_BIN_TARGET and add $SETTINGS_DESKTOP"
    return 0
  fi
  mkdir -p "$(dirname "$SETTINGS_BIN_TARGET")" "$(dirname "$SETTINGS_DESKTOP")"
  install -m 0755 "$src" "$SETTINGS_BIN_TARGET.new"
  mv -f "$SETTINGS_BIN_TARGET.new" "$SETTINGS_BIN_TARGET"
  local icon_src=""
  if [ -f "$REPO_ROOT/assets/logo.svg" ]; then
    icon_src="$REPO_ROOT/assets/logo.svg"
  elif [ -f "$REPO_ROOT/shell-extension/mackali-shell@realmadede.github.io/icons/mackali-brand.svg" ]; then
    icon_src="$REPO_ROOT/shell-extension/mackali-shell@realmadede.github.io/icons/mackali-brand.svg"
  fi
  local desktop_icon="preferences-system"
  if [ -n "$icon_src" ]; then
    mkdir -p "$(dirname "$SETTINGS_ICON_TARGET")"
    install -m 0644 "$icon_src" "$SETTINGS_ICON_TARGET"
    manifest_add "$SETTINGS_ICON_TARGET"
    desktop_icon="mackali-brand"
    if has_cmd gtk-update-icon-cache; then
      gtk-update-icon-cache -q -t -f "$DATA_HOME/icons/hicolor" 2>/dev/null || true
    fi
  fi
  # Absolute Exec: ~/.local/bin is not always on the session PATH.
  # Actions=new-window ensures GNOME Shell and GlideDock show "New Window" in the dock menu.
  cat > "$SETTINGS_DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=macKali Settings
Comment=Menu bar, Dynamic Island, dock, animations and appearance
Exec="$SETTINGS_BIN_TARGET"
Icon=$desktop_icon
Categories=Settings;DesktopSettings;GTK;
Keywords=mac;macos;island;dock;menu;bar;theme;glass;
StartupNotify=true
StartupWMClass=$SETTINGS_ID
Actions=new-window;

[Desktop Action new-window]
Name=New Window
Exec="$SETTINGS_BIN_TARGET" --new-window
EOF
  mkdir -p "$STATE_DIR"
  printf '%s\n' "$REPO_ROOT" > "$STATE_DIR/install-root"
  # Sync a lightweight self-contained runtime copy so macKali Settings buttons
  # keep working even if the user later deletes ~/Downloads/macKali.
  if [ "$REPO_ROOT" != "$RUNTIME_DIR" ] && [ -f "$REPO_ROOT/scripts/install.sh" ]; then
    rm -rf "$RUNTIME_DIR"
    mkdir -p "$RUNTIME_DIR"
    for item in install.sh VERSION scripts profiles config extensions shell-extension; do
      [ -e "$REPO_ROOT/$item" ] && cp -r "$REPO_ROOT/$item" "$RUNTIME_DIR/"
    done
    if compgen -G "$REPO_ROOT/assets/*.svg" >/dev/null; then
      mkdir -p "$RUNTIME_DIR/assets"
      cp -p "$REPO_ROOT/assets/"*.svg "$RUNTIME_DIR/assets/"
    fi
    manifest_add "$RUNTIME_DIR"
  fi
  manifest_add "$SETTINGS_BIN_TARGET"
  manifest_add "$SETTINGS_DESKTOP"
  manifest_add "$STATE_DIR/install-root"
  if has_cmd update-desktop-database; then
    update-desktop-database -q "$(dirname "$SETTINGS_DESKTOP")" 2>/dev/null || true
  fi
  log_success "Installed macKali Settings"
}

uninstall_settings_app() {
  [ -e "$SETTINGS_BIN_TARGET" ] || [ -e "$SETTINGS_DESKTOP" ] || [ -e "$SETTINGS_ICON_TARGET" ] || [ -d "$RUNTIME_DIR" ] || return 0
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would remove $SETTINGS_BIN_TARGET and $SETTINGS_DESKTOP"
    return 0
  fi
  rm -rf "$SETTINGS_BIN_TARGET" "$SETTINGS_DESKTOP" "$SETTINGS_ICON_TARGET" "$STATE_DIR/install-root" "$RUNTIME_DIR"
  manifest_remove "$SETTINGS_BIN_TARGET"
  manifest_remove "$SETTINGS_DESKTOP"
  manifest_remove "$SETTINGS_ICON_TARGET"
  manifest_remove "$STATE_DIR/install-root"
  manifest_remove "$RUNTIME_DIR"
  if has_cmd update-desktop-database; then
    update-desktop-database -q "$(dirname "$SETTINGS_DESKTOP")" 2>/dev/null || true
  fi
  if has_cmd gtk-update-icon-cache; then
    gtk-update-icon-cache -q -t -f "$DATA_HOME/icons/hicolor" 2>/dev/null || true
  fi
  log_success "Removed macKali Settings"
}

install_notes_app() {
  local src
  if ! find_binary mackali-notes "${MACKALI_NOTES_BIN:-}"; then
    log_warn "macKali Notes skipped (no release binary, or GTK4/libadwaita development files missing for cargo)."
    return 0
  fi
  src="$FOUND_BINARY"
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would install $src to $NOTES_BIN_TARGET and add $NOTES_DESKTOP"
    return 0
  fi
  mkdir -p "$(dirname "$NOTES_BIN_TARGET")" "$(dirname "$NOTES_DESKTOP")"
  install -m 0755 "$src" "$NOTES_BIN_TARGET.new"
  mv -f "$NOTES_BIN_TARGET.new" "$NOTES_BIN_TARGET"
  local desktop_icon="accessories-text-editor"
  if [ -f "$REPO_ROOT/assets/notes.svg" ]; then
    mkdir -p "$(dirname "$NOTES_ICON_TARGET")"
    install -m 0644 "$REPO_ROOT/assets/notes.svg" "$NOTES_ICON_TARGET"
    manifest_add "$NOTES_ICON_TARGET"
    desktop_icon="mackali-notes"
    if has_cmd gtk-update-icon-cache; then
      gtk-update-icon-cache -q -t -f "$DATA_HOME/icons/hicolor" 2>/dev/null || true
    fi
  fi
  cat > "$NOTES_DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=Notes
Comment=Offline zero-telemetry Markdown notes for macKali
Exec="$NOTES_BIN_TARGET" %u
Icon=$desktop_icon
Categories=Utility;TextEditor;GTK;
Keywords=notes;markdown;todo;checklist;scratchpad;mac;
StartupNotify=true
StartupWMClass=$NOTES_ID
Actions=new-note;

[Desktop Action new-note]
Name=New Note
Exec="$NOTES_BIN_TARGET" --new
EOF
  manifest_add "$NOTES_BIN_TARGET"
  manifest_add "$NOTES_DESKTOP"
  if has_cmd update-desktop-database; then
    update-desktop-database -q "$(dirname "$NOTES_DESKTOP")" 2>/dev/null || true
  fi
  log_success "Installed macKali Notes"
}

uninstall_notes_app() {
  # Note: NEVER deletes ~/.local/share/macKali/notes/ (user's personal Markdown notes stay untouched).
  [ -e "$NOTES_BIN_TARGET" ] || [ -e "$NOTES_DESKTOP" ] || [ -e "$NOTES_ICON_TARGET" ] || return 0
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would remove $NOTES_BIN_TARGET and $NOTES_DESKTOP (user notes preserved)"
    return 0
  fi
  rm -f "$NOTES_BIN_TARGET" "$NOTES_DESKTOP" "$NOTES_ICON_TARGET"
  manifest_remove "$NOTES_BIN_TARGET"
  manifest_remove "$NOTES_DESKTOP"
  manifest_remove "$NOTES_ICON_TARGET"
  if has_cmd update-desktop-database; then
    update-desktop-database -q "$(dirname "$NOTES_DESKTOP")" 2>/dev/null || true
  fi
  if has_cmd gtk-update-icon-cache; then
    gtk-update-icon-cache -q -t -f "$DATA_HOME/icons/hicolor" 2>/dev/null || true
  fi
  log_success "Removed macKali Notes (personal notes in ~/.local/share/macKali/notes preserved)"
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
ExecStart="$BIN_TARGET"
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
    if [ -x "$NOTES_BIN_TARGET" ] && [ -f "$NOTES_DESKTOP" ]; then
      echo "macKali Notes: installed"
    else
      echo "macKali Notes: not installed"
    fi
    ;;
  install)
    install_settings_app
    install_notes_app
    if ! find_binary mackalid "${MACKALI_MACKALID_BIN:-}"; then
      log_warn "No mackalid binary (no release binary and no cargo); light/dark switching of the MacTahoe theme is skipped."
      exit 0
    fi
    BIN_SOURCE="$FOUND_BINARY"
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
    uninstall_notes_app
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
