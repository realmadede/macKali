#!/usr/bin/env bash
# macKali login screen (GDM) provider (v2, opt-in)
# Gives the GDM login screen the MacTahoe look with the macKali night wallpaper.
#
# Everything is built as your user, from files already on this machine:
#   - the stock GNOME Shell theme resource (/usr/share/gnome-shell/gnome-shell-theme.gresource)
#   - the MacTahoe shell theme installed by mactahoe-provider.sh (~/.local/share/themes)
#   - macKali's own night wallpaper (themes/wallpapers/macOS-macKali-Dark.png)
# Root (sudo) is used for exactly two things: copying the original resource to a backup next to it,
# and installing the new one. --revert copies the backup back. Nothing upstream runs as root,
# and no package is installed.
# A gnome-shell package upgrade replaces the file with the stock one, which simply turns the
# macKali login screen off; --revert then only removes the stale backup.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# shellcheck disable=SC1091
source "$REPO_ROOT/scripts/lib/common.sh"

TARGET="${MACKALI_GDM_GRESOURCE:-/usr/share/gnome-shell/gnome-shell-theme.gresource}"
BACKUP="$TARGET.mackali-orig"
# Debian/Kali GDM compiles /usr/share/gdm/dconf into /var/lib/gdm3/greeter-dconf-defaults
# via /usr/share/gdm/generate-config. Other distros read /etc/dconf/db/gdm.d via dconf update.
if [ -n "${MACKALI_GDM_DCONF_DIR:-}" ]; then
  GDM_DCONF_DIR="$MACKALI_GDM_DCONF_DIR"
elif [ -d /usr/share/gdm/dconf ]; then
  GDM_DCONF_DIR="/usr/share/gdm/dconf"
else
  GDM_DCONF_DIR="/etc/dconf/db/gdm.d"
fi
GDM_DCONF_FILE="$GDM_DCONF_DIR/99-mackali-wallpaper"
# Only allow overriding GDM_GENERATE_CONFIG in unprivileged sandbox tests (MACKALI_SUDO="")
if [ -z "${MACKALI_SUDO-sudo}" ] && [ -n "${MACKALI_GDM_GENERATE_CONFIG:-}" ]; then
  GDM_GENERATE_CONFIG="$MACKALI_GDM_GENERATE_CONFIG"
else
  GDM_GENERATE_CONFIG="/usr/share/gdm/generate-config"
fi
GDM_BG_FILE="${MACKALI_GDM_BG_FILE:-/usr/share/backgrounds/mackali/login-wallpaper.png}"
# Kali patches gnome-shell's screenShield.js to hardcode inline style pointing to this path:
KALI_LOGIN_BG="${MACKALI_KALI_LOGIN_BG:-/usr/share/desktop-base/kali-theme/login/background-blurred}"
PREFIX="/org/gnome/shell/theme"
MARKER="mackali-login.txt"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
SHELL_THEME_DARK="${MACKALI_GDM_SHELL_DARK:-$DATA_HOME/themes/MacTahoe-Dark/gnome-shell}"
SHELL_THEME_LIGHT="${MACKALI_GDM_SHELL_LIGHT:-$DATA_HOME/themes/MacTahoe-Light/gnome-shell}"
DEFAULT_WALLPAPER="$REPO_ROOT/themes/wallpapers/macOS-macKali-Dark.png"
WALLPAPER="${MACKALI_GDM_WALLPAPER:-}"
# The tests set MACKALI_SUDO="" to work on a sandbox file; restrict elevation to sudo/pkexec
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

GDM_TMP_DIRS=()
cleanup_gdm_tmp() {
  local d
  for d in "${GDM_TMP_DIRS[@]}"; do
    [ -n "$d" ] && [ -d "$d" ] && rm -rf "$d"
  done
}
trap cleanup_gdm_tmp EXIT INT TERM

ACTION="check"
DRY_RUN=false
BUILD_OUT=""

usage() {
  echo "Usage: $0 [--check | --build FILE | --install | --revert] [--wallpaper FILE] [--dry-run]"
  echo ""
  echo "  --check           Show whether the macKali login screen is installed (default, read-only)"
  echo "  --build FILE      Build the login theme resource into FILE as your user (no sudo)"
  echo "  --install         Build it, back up the original and install it (asks for sudo once)"
  echo "  --revert          Put the original login screen back (asks for sudo once)"
  echo "  --wallpaper FILE  Override login background (defaults to your current GNOME dark wallpaper)"
  echo "  --dry-run         Show what would happen; change nothing"
  echo ""
  echo "The change shows the next time the login screen starts (log out, or reboot)."
}

while [ $# -gt 0 ]; do
  case "$1" in
    --check) ACTION="check" ;;
    --build) ACTION="build"; BUILD_OUT="${2:-}"; [ -n "$BUILD_OUT" ] || { usage; exit 1; }; shift ;;
    --install) ACTION="install" ;;
    --revert|--uninstall) ACTION="revert" ;;
    --wallpaper) WALLPAPER="${2:-}"; [ -n "$WALLPAPER" ] || { usage; exit 1; }; shift ;;
    --dry-run) DRY_RUN=true ;;
    -h|--help) usage; exit 0 ;;
    *) log_error "Unknown option: $1"; usage; exit 1 ;;
  esac
  shift
done

# Resolve login background: explicit --wallpaper / MACKALI_GDM_WALLPAPER -> active GNOME wallpaper (Light/Dark) -> bundled dark wallpaper
resolve_wallpaper() {
  if [ -n "$WALLPAPER" ]; then
    echo "$WALLPAPER"
    return 0
  fi
  if has_cmd gsettings && [ "${MACKALI_GDM_IGNORE_DESKTOP_WALLPAPER:-0}" != "1" ]; then
    local scheme uri path
    scheme="$(gsettings get org.gnome.desktop.interface color-scheme 2>/dev/null | tr -d "'" || echo "prefer-dark")"
    if [ "$scheme" = "prefer-dark" ]; then
      uri="$(gsettings get org.gnome.desktop.background picture-uri-dark 2>/dev/null | tr -d "'" || true)"
      [ -n "$uri" ] || uri="$(gsettings get org.gnome.desktop.background picture-uri 2>/dev/null | tr -d "'" || true)"
    else
      uri="$(gsettings get org.gnome.desktop.background picture-uri 2>/dev/null | tr -d "'" || true)"
      [ -n "$uri" ] || uri="$(gsettings get org.gnome.desktop.background picture-uri-dark 2>/dev/null | tr -d "'" || true)"
    fi
    if [[ "$uri" == file://* ]]; then
      path="$(python3 -c 'import sys, urllib.parse; print(urllib.parse.unquote(sys.argv[1][7:]))' "$uri" 2>/dev/null || printf '%s' "${uri#file://}")"
      if [ -f "$path" ] && [ -r "$path" ]; then
        echo "$path"
        return 0
      fi
    fi
  fi
  if [ -f "$DATA_HOME/backgrounds/macKali/macOS-macKali-Dark.png" ]; then
    echo "$DATA_HOME/backgrounds/macKali/macOS-macKali-Dark.png"
    return 0
  fi
  echo "$DEFAULT_WALLPAPER"
}

is_mackali_resource() {
  [ -f "$1" ] && gresource list "$1" 2>/dev/null | grep -qx "$PREFIX/$MARKER"
}

# The stock resource to start from: the backup when macKali's is installed
stock_resource() {
  if is_mackali_resource "$TARGET"; then
    [ -f "$BACKUP" ] && ! is_mackali_resource "$BACKUP" && { echo "$BACKUP"; return 0; }
    return 1
  fi
  [ -f "$TARGET" ] && { echo "$TARGET"; return 0; }
  return 1
}

require_tools() {
  local t
  for t in gresource glib-compile-resources; do
    if ! has_cmd "$t"; then
      if has_cmd dnf; then
        log_error "'$t' is missing. Install it with: sudo dnf install -y glib2-devel"
      elif has_cmd pacman; then
        log_error "'$t' is missing. Install it with: sudo pacman -S --noconfirm glib2"
      else
        log_error "'$t' is missing. Install it with: sudo apt install -y libglib2.0-bin libglib2.0-dev-bin"
      fi
      return 1
    fi
  done
}

gdm_present() {
  has_cmd gdm3 || has_cmd gdm || [ -x /usr/sbin/gdm3 ] || [ -x /usr/sbin/gdm ] || [ -n "${MACKALI_GDM_GRESOURCE:-}" ]
}

# Copy a MacTahoe shell theme into DIR as gnome-shell-<variant>.css, with its files on the resource path
add_shell_theme() {
  local src="$1" dir="$2" variant="$3"
  [ -f "$src/gnome-shell.css" ] || return 1
  local f
  for f in "$src"/*; do
    [ "$(basename "$f")" = "gnome-shell.css" ] && continue
    cp -r "$f" "$dir/"
  done
  sed -e "s|url(\"assets/background\\.png\")|url(\"file://${GDM_BG_FILE}\")|g" \
      -e "s|url('assets/background\\.png')|url('file://${GDM_BG_FILE}')|g" \
      -e "s|url(assets/background\\.png)|url(file://${GDM_BG_FILE})|g" \
      -e "s|url(\"assets/|url(\"resource://$PREFIX/assets/|g" \
      -e "s|url('assets/|url('resource://$PREFIX/assets/|g" \
      -e "s|url(assets/|url(resource://$PREFIX/assets/|g" \
      "$src/gnome-shell.css" > "$dir/gnome-shell-$variant.css"
}

# Convert any image (JPG/PNG/WebP) to a real PNG so GNOME Shell / GDM always renders it cleanly.
write_png() {
  local src="$1" dst="$2"
  mkdir -p "$(dirname "$dst")"
  if python3 - "$src" "$dst" <<'PYEOF' 2>/dev/null
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB")
im.save(sys.argv[2], format="PNG")
PYEOF
  then
    return 0
  fi
  cp "$src" "$dst"
}

build_resource() {
  local out="$1" png_out="${2:-}" stock work tmp resolved_wp
  require_tools || return 1
  stock="$(stock_resource)" || { log_error "The original login theme resource was not found ($TARGET)."; return 1; }
  if [ ! -f "$SHELL_THEME_DARK/gnome-shell.css" ]; then
    log_error "The MacTahoe shell theme is not installed. Run: ./scripts/providers/mactahoe-provider.sh --install"
    return 1
  fi
  resolved_wp="$(resolve_wallpaper)"
  [ -f "$resolved_wp" ] || { log_error "Wallpaper not found: $resolved_wp"; return 1; }

  tmp="$(mktemp -d)"
  work="$tmp/theme"
  mkdir -p "$work"
  # 1. Everything GNOME Shell ships (icons, OSK, pad OSD, high contrast...), so nothing goes missing
  local r rel
  while IFS= read -r r; do
    rel="${r#"$PREFIX"/}"
    [ "$rel" = "$r" ] && continue
    mkdir -p "$work/$(dirname "$rel")"
    gresource extract "$stock" "$r" > "$work/$rel"
  done < <(gresource list "$stock")
  [ -f "$work/gnome-shell-dark.css" ] || { log_error "Unexpected theme resource layout in $stock."; rm -rf "$tmp"; return 1; }

  # 2. MacTahoe on top: dark always; light too when installed, otherwise dark for both
  add_shell_theme "$SHELL_THEME_DARK" "$work" dark
  if ! add_shell_theme "$SHELL_THEME_LIGHT" "$work" light; then
    cp "$work/gnome-shell-dark.css" "$work/gnome-shell-light.css"
  fi
  # 3. The login background: converted to a real PNG and synced with the user's selected wallpaper
  mkdir -p "$work/assets"
  write_png "$resolved_wp" "$work/assets/background.png"
  if [ -n "$png_out" ]; then
    cp "$work/assets/background.png" "$png_out"
  fi
  echo "macKali login screen, built $(date -u +%Y-%m-%dT%H:%M:%SZ) from $(basename "$stock") wallpaper=$(basename "$resolved_wp")" > "$work/$MARKER"

  # 4. Compile
  {
    echo '<?xml version="1.0" encoding="UTF-8"?>'
    echo '<gresources>'
    echo "  <gresource prefix=\"$PREFIX\">"
    (cd "$work" && find . -type f | sed 's|^\./||' | LC_ALL=C sort) | while IFS= read -r rel; do
      printf '    <file>%s</file>\n' "$rel"
    done
    echo '  </gresource>'
    echo '</gresources>'
  } > "$tmp/theme.gresource.xml"
  glib-compile-resources --sourcedir="$work" --target="$tmp/out.gresource" "$tmp/theme.gresource.xml"

  # 5. Check before anything uses it: the CSS GNOME Shell loads and the marker must be inside
  local need
  for need in gnome-shell-dark.css gnome-shell-light.css gnome-shell-high-contrast.css assets/background.png "$MARKER"; do
    gresource list "$tmp/out.gresource" | grep -qx "$PREFIX/$need" || {
      log_error "Built resource is missing $need; nothing was installed."; rm -rf "$tmp"; return 1; }
  done
  mkdir -p "$(dirname "$out")"
  mv "$tmp/out.gresource" "$out"
  rm -rf "$tmp"
}

do_check() {
  if ! gdm_present; then
    log_info "GDM is not installed; there is no login screen to theme."
    return 0
  fi
  if is_mackali_resource "$TARGET"; then
    log_success "macKali login screen: installed ($TARGET)"
    [ -f "$BACKUP" ] && log_info "Original kept at $BACKUP (./scripts/providers/gdm-provider.sh --revert)"
  else
    log_info "macKali login screen: not installed (opt-in: ./scripts/providers/gdm-provider.sh --install)"
    [ -f "$BACKUP" ] && log_info "A stale backup from an earlier install exists: $BACKUP (--revert removes it)"
  fi
  [ -f "$SHELL_THEME_DARK/gnome-shell.css" ] || log_warn "MacTahoe shell theme not installed yet; --install needs it."
  return 0
}

do_install() {
  gdm_present || { log_error "GDM is not installed; there is no login screen to theme."; return 1; }
  if [ "$DRY_RUN" = true ]; then
    log_info "[dry-run] Would build the login theme from $(stock_resource 2>/dev/null || echo "$TARGET") + MacTahoe + macKali night wallpaper"
    is_mackali_resource "$TARGET" || log_info "[dry-run] Would back up $TARGET to $BACKUP (sudo)"
    log_info "[dry-run] Would install the new resource at $TARGET (sudo)"
    return 0
  fi
  local tmpdir built bg_png dconf_dropin apply_gdm_dconf="0"
  tmpdir="$(mktemp -d)"
  built="$tmpdir/gnome-shell-theme.gresource"
  bg_png="$tmpdir/login-wallpaper.png"
  build_resource "$built" "$bg_png" || { rm -rf "$tmpdir"; return 1; }
  dconf_dropin="$tmpdir/99-mackali-wallpaper"
  cat > "$dconf_dropin" <<EOF
[org/gnome/desktop/background]
picture-uri='file://${GDM_BG_FILE}'
picture-uri-dark='file://${GDM_BG_FILE}'
picture-options='zoom'

[org/gnome/desktop/screensaver]
picture-uri='file://${GDM_BG_FILE}'
picture-options='zoom'
EOF
  # Apply GDM dconf background drop-in on real systems (or when sandbox overrides GDM_DCONF_DIR)
  if [ -z "${MACKALI_GDM_GRESOURCE:-}" ] || [ -n "${MACKALI_GDM_DCONF_DIR:-}" ]; then
    apply_gdm_dconf="1"
  fi
  local run_gdm_gen="0" apply_kali_bg="0"
  if [ -z "${MACKALI_GDM_DCONF_DIR:-}" ] && [ -x "$GDM_GENERATE_CONFIG" ]; then
    run_gdm_gen="1"
  fi
  if [ -z "${MACKALI_GDM_GRESOURCE:-}" ] || [ -n "${MACKALI_KALI_LOGIN_BG:-}" ]; then
    if [ -e "$KALI_LOGIN_BG" ] || [ -L "$KALI_LOGIN_BG" ]; then
      apply_kali_bg="1"
    fi
  fi
  log_info "Built $(du -h "$built" | cut -f1) login theme. Installing it needs administrator rights once."
  local need_backup="0" owner_uid owner_gid wp_name_file
  is_mackali_resource "$TARGET" || need_backup="1"
  owner_uid="$(id -u)"
  owner_gid="$(id -g)"
  wp_name_file="$tmpdir/login-wallpaper.name"
  basename "$(resolve_wallpaper)" > "$wp_name_file"
  GDM_TMP_DIRS+=("$tmpdir")
  run_privileged sh -c '
    set -e
    target="$1"; backup="$2"; built="$3"; need_backup="$4"
    apply_dconf="$5"; bg_src="$6"; bg_dst="$7"; dconf_src="$8"; dconf_dst="$9"
    run_gen="${10}"; gen_cmd="${11}"; apply_kali="${12}"; kali_bg="${13}"
    owner_uid="${14}"; owner_gid="${15}"; name_src="${16}"
    name_dst="${bg_dst%.*}.name"
    if [ "$need_backup" = "1" ]; then
      cp -p "$target" "$backup"
    fi
    install -m 0644 "$built" "$target"
    if [ "$apply_dconf" = "1" ]; then
      mkdir -p "$(dirname "$bg_dst")" "$(dirname "$dconf_dst")"
      install -m 0644 "$bg_src" "$bg_dst"
      install -m 0644 "$name_src" "$name_dst"
      chmod 0755 "$(dirname "$bg_dst")"
      chown "${owner_uid}:${owner_gid}" "$(dirname "$bg_dst")" "$bg_dst" "$name_dst" 2>/dev/null || true
      install -m 0644 "$dconf_src" "$dconf_dst"
      if [ "$run_gen" = "1" ] && [ -x "$gen_cmd" ]; then
        "$gen_cmd" || true
      elif command -v dconf >/dev/null 2>&1; then
        dconf update || true
      fi
    fi
    if [ "$apply_kali" = "1" ]; then
      mkdir -p "$(dirname "$bg_dst")"
      install -m 0644 "$bg_src" "$bg_dst"
      install -m 0644 "$name_src" "$name_dst"
      chmod 0755 "$(dirname "$bg_dst")"
      chown "${owner_uid}:${owner_gid}" "$(dirname "$bg_dst")" "$bg_dst" "$name_dst" 2>/dev/null || true
      if command -v dpkg-divert >/dev/null 2>&1; then
        if ! dpkg-divert --list "$kali_bg" 2>/dev/null | grep -Fq "$kali_bg"; then
          dpkg-divert --package mackali --divert "${kali_bg}.mackali-orig" --rename --add "$kali_bg"
        fi
      elif [ ! -e "${kali_bg}.mackali-orig" ] && [ ! -L "${kali_bg}.mackali-orig" ]; then
        mv -f "$kali_bg" "${kali_bg}.mackali-orig"
      fi
      ln -sf "$bg_dst" "$kali_bg"
    fi
  ' _ "$TARGET" "$BACKUP" "$built" "$need_backup" "$apply_gdm_dconf" "$bg_png" "$GDM_BG_FILE" "$dconf_dropin" "$GDM_DCONF_FILE" "$run_gdm_gen" "$GDM_GENERATE_CONFIG" "$apply_kali_bg" "$KALI_LOGIN_BG" "$owner_uid" "$owner_gid" "$wp_name_file"
  rm -rf "$tmpdir"
  log_success "macKali login screen installed. It shows the next time the login screen starts."
  log_info "Undo any time: ./scripts/providers/gdm-provider.sh --revert"
}

do_revert() {
  local clean_dconf="0" run_gdm_gen="0" clean_kali_bg="0"
  if [ -z "${MACKALI_GDM_GRESOURCE:-}" ] || [ -n "${MACKALI_GDM_DCONF_DIR:-}" ]; then
    clean_dconf="1"
  fi
  if [ -z "${MACKALI_GDM_DCONF_DIR:-}" ] && [ -x "$GDM_GENERATE_CONFIG" ]; then
    run_gdm_gen="1"
  fi
  if [ -z "${MACKALI_GDM_GRESOURCE:-}" ] || [ -n "${MACKALI_KALI_LOGIN_BG:-}" ]; then
    clean_kali_bg="1"
  fi
  if ! is_mackali_resource "$TARGET"; then
    if [ -f "$BACKUP" ] || { [ "$clean_dconf" = "1" ] && [ -f "$GDM_DCONF_FILE" ]; } || { [ "$clean_kali_bg" = "1" ] && [ -L "$KALI_LOGIN_BG" ] && [ "$(readlink "$KALI_LOGIN_BG" 2>/dev/null || true)" = "$GDM_BG_FILE" ]; }; then
      if [ "$DRY_RUN" = true ]; then log_info "[dry-run] Would remove stale backup/dconf override (sudo)"; return 0; fi
      local extra_etc_dconf=""
      [ -z "${MACKALI_GDM_DCONF_DIR:-}" ] && extra_etc_dconf="/etc/dconf/db/gdm.d/99-mackali-wallpaper"
      run_privileged sh -c '
        rm -f "$1"
        if [ "$7" = "1" ] && [ -L "$8" ] && [ "$(readlink "$8" 2>/dev/null || true)" = "$4" ]; then
          rm -f "$8"
          if command -v dpkg-divert >/dev/null 2>&1 && dpkg-divert --list "$8" 2>/dev/null | grep -Fq "$8"; then
            dpkg-divert --package mackali --rename --remove "$8" || true
          elif [ -e "${8}.mackali-orig" ] || [ -L "${8}.mackali-orig" ]; then
            mv -f "${8}.mackali-orig" "$8"
          fi
        fi
        if [ "$2" = "1" ]; then
          rm -f "$3" "$4" "${4%.*}.name"
          [ -n "$9" ] && rm -f "$9"
          if [ "$5" = "1" ] && [ -x "$6" ]; then
            "$6" || true
          elif command -v dconf >/dev/null 2>&1; then
            dconf update || true
          fi
        fi
      ' _ "$BACKUP" "$clean_dconf" "$GDM_DCONF_FILE" "$GDM_BG_FILE" "$run_gdm_gen" "$GDM_GENERATE_CONFIG" "$clean_kali_bg" "$KALI_LOGIN_BG" "$extra_etc_dconf"
      log_info "The login screen was already the original; cleaned up macKali login files."
    else
      log_info "The macKali login screen is not installed; nothing to revert."
    fi
    return 0
  fi
  if [ ! -f "$BACKUP" ] || is_mackali_resource "$BACKUP"; then
    log_error "No original backup at $BACKUP. Restore it with: sudo apt install --reinstall gnome-shell-common"
    return 1
  fi
  if [ "$DRY_RUN" = true ]; then log_info "[dry-run] Would restore $BACKUP to $TARGET (sudo)"; return 0; fi
  local extra_etc_dconf=""
  [ -z "${MACKALI_GDM_DCONF_DIR:-}" ] && extra_etc_dconf="/etc/dconf/db/gdm.d/99-mackali-wallpaper"
  run_privileged sh -c '
    set -e
    install -m 0644 "$1" "$2"
    rm -f "$1"
    if [ "$8" = "1" ] && [ -L "$9" ] && [ "$(readlink "$9" 2>/dev/null || true)" = "$5" ]; then
      rm -f "$9"
      if command -v dpkg-divert >/dev/null 2>&1 && dpkg-divert --list "$9" 2>/dev/null | grep -Fq "$9"; then
        dpkg-divert --package mackali --rename --remove "$9" || true
      elif [ -e "${9}.mackali-orig" ] || [ -L "${9}.mackali-orig" ]; then
        mv -f "${9}.mackali-orig" "$9"
      fi
    fi
    if [ "$3" = "1" ]; then
      rm -f "$4" "$5" "${5%.*}.name"
      [ -n "${10}" ] && rm -f "${10}"
      if [ "$6" = "1" ] && [ -x "$7" ]; then
        "$7" || true
      elif command -v dconf >/dev/null 2>&1; then
        dconf update || true
      fi
    fi
  ' _ "$BACKUP" "$TARGET" "$clean_dconf" "$GDM_DCONF_FILE" "$GDM_BG_FILE" "$run_gdm_gen" "$GDM_GENERATE_CONFIG" "$clean_kali_bg" "$KALI_LOGIN_BG" "$extra_etc_dconf"
  log_success "Original login screen restored. It shows the next time the login screen starts."
}

case "$ACTION" in
  check) do_check ;;
  build)
    if [ "$DRY_RUN" = true ]; then log_info "[dry-run] Would build the login theme into $BUILD_OUT"; exit 0; fi
    build_resource "$BUILD_OUT" && log_success "Built $BUILD_OUT"
    ;;
  install) do_install ;;
  revert) do_revert ;;
esac
