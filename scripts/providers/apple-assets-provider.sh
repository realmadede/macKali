#!/usr/bin/env bash
# macKali Apple Assets Provider
# Installs SF fonts, macOS sounds, and wallpapers under $HOME:
#   - SF Pro / SF Mono from local folder or developer.apple.com/fonts
#   - sounds and wallpapers from a local folder (~/.local/share/macKali/apple or --from DIR)
# Everything goes under $HOME, is recorded in the macKali file manifest, and is removed by --uninstall.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# shellcheck disable=SC1091
source "$REPO_ROOT/scripts/lib/common.sh"

DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
STATE_DIR="$HOME/.config/macKali"
MANIFEST_FILE="$STATE_DIR/file-manifest.json"

FONT_DIR="$DATA_HOME/fonts/macKali"
SOUND_THEME_NAME="macOS"
SOUND_DIR="$DATA_HOME/sounds/$SOUND_THEME_NAME"
OPEN_SOUND_THEME_NAME="macKali"
OPEN_SOUND_DIR="$DATA_HOME/sounds/$OPEN_SOUND_THEME_NAME"
BUNDLED_OPEN_SOUNDS="$REPO_ROOT/themes/sounds/$OPEN_SOUND_THEME_NAME"
WALLPAPER_DIR="$DATA_HOME/backgrounds/macKali/apple"

APPLE_FONT_URL_BASE="https://devimages-cdn.apple.com/design/resources/download"
APPLE_FONT_PACKAGES=("SF-Pro" "SF-Mono")

if [ -n "${MACKALI_APPLE_ASSETS:-}" ]; then
  SOURCE_DIR="$MACKALI_APPLE_ASSETS"
elif [ -d "$DATA_HOME/macKali/apple" ]; then
  SOURCE_DIR="$DATA_HOME/macKali/apple"
else
  SOURCE_DIR="$REPO_ROOT/local-assets/apple"
fi
ACTION="check"
DRY_RUN=false
ALLOW_DOWNLOAD=true
DO_FONTS=false
DO_SOUNDS=false
DO_WALLPAPERS=false

# freedesktop sound name -> macOS sound file (in the source sounds/ folder)
SOUND_MAP=(
  "bell:Tink.wav"
  "bell-window-system:Tink.wav"
  "dialog-information:Tink.wav"
  "dialog-warning:Funk.wav"
  "dialog-error:Basso.wav"
  "dialog-question:Pop.wav"
  "complete:Glass.wav"
  "trash-empty:empty_trash.wav"
  "screen-capture:Screen_Capture.wav"
  "camera-shutter:Screen_Capture.wav"
  "device-added:Volume_Mount.wav"
  "device-removed:Volume_Unmount.wav"
  "audio-volume-change:Media_Keys.wav"
  "message-new-instant:ReceivedMessage.wav"
  "message-new-email:new-mail.wav"
  "message-sent-email:mail-sent.wav"
)

print_usage() {
  echo "macKali Apple Assets Provider"
  echo "Usage: $0 [ACTION] [OPTIONS]"
  echo ""
  echo "Actions:"
  echo "  --check            Show which Apple assets are available and installed [default]"
  echo "  --install          Install Apple assets for the current user"
  echo "  --uninstall        Remove the Apple assets installed by macKali"
  echo ""
  echo "Options:"
  echo "  --from DIR         Folder with fonts/, sounds/, wallpapers/ [default: ~/.local/share/macKali/apple or local-assets/apple]"
  echo "  --fonts            Only fonts (can be combined with --sounds / --wallpapers)"
  echo "  --sounds           Only the macOS sound theme"
  echo "  --wallpapers       Only wallpapers"
  echo "  --no-download      Never download fonts from Apple; use the local folder only"
  echo "  --dry-run          Show what would happen without changing anything"
  echo "  -h, --help         Show this help message"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check) ACTION="check"; shift ;;
    --install) ACTION="install"; shift ;;
    --uninstall) ACTION="uninstall"; shift ;;
    --from)
      [ -n "${2:-}" ] || { log_error "--from needs a folder"; exit 1; }
      SOURCE_DIR="$2"; shift 2 ;;
    --fonts) DO_FONTS=true; shift ;;
    --sounds) DO_SOUNDS=true; shift ;;
    --wallpapers) DO_WALLPAPERS=true; shift ;;
    --no-download) ALLOW_DOWNLOAD=false; shift ;;
    --dry-run) DRY_RUN=true; shift ;;
    --help|-h) print_usage; exit 0 ;;
    *) log_error "Unknown option: $1. Run with --help for usage."; exit 1 ;;
  esac
done

# No component selected means all of them
if [ "$DO_FONTS" = false ] && [ "$DO_SOUNDS" = false ] && [ "$DO_WALLPAPERS" = false ]; then
  DO_FONTS=true
  DO_SOUNDS=true
  DO_WALLPAPERS=true
fi

track_installed_dir() {
  local dpath="$1"
  mkdir -p "$STATE_DIR"
  [ -f "$MANIFEST_FILE" ] || echo "[]" > "$MANIFEST_FILE"
  if has_cmd jq; then
    local tmp
    tmp="$(mktemp)"
    jq --arg d "$dpath" '. += [$d] | unique' "$MANIFEST_FILE" > "$tmp" && mv "$tmp" "$MANIFEST_FILE"
  fi
}

untrack_dir() {
  local dpath="$1"
  if [ -f "$MANIFEST_FILE" ] && has_cmd jq; then
    local tmp
    tmp="$(mktemp)"
    jq --arg d "$dpath" 'map(select(. != $d))' "$MANIFEST_FILE" > "$tmp" && mv "$tmp" "$MANIFEST_FILE"
  fi
}

# Copy a file, sharing disk space with the source (hard link) when both are on the same disk
link_or_copy() {
  local src="$1" dest_dir="$2" dest="$2/$(basename "$1")"
  rm -f "$dest"
  ln "$src" "$dest" 2>/dev/null || cp -p "$src" "$dest"
}

count_files() {
  local dir="$1" pattern="$2"
  [ -d "$dir" ] || { echo 0; return; }
  find "$dir" -maxdepth 1 -type f -iname "$pattern" | wc -l | tr -d ' '
}

find_7z() {
  local c
  for c in 7zz 7z 7za; do
    if has_cmd "$c"; then
      echo "$c"
      return 0
    fi
  done
  return 1
}

# Pick the SF families and weights macKali uses: Text, Display, Rounded, Mono.
# Skips the variable SF-Pro.ttf, the very thin/heavy extremes, and italics outside SF Pro Text.
font_wanted() {
  local name="$1"
  [[ "$name" =~ ^SF ]] || return 1
  [[ "$name" =~ ^SF-Pro(-Italic)?\.ttf$ ]] && return 1
  [[ "${name,,}" =~ ultralight|thin|black ]] && return 1
  if [[ "${name,,}" =~ italic ]] && [[ ! "$name" =~ ^SF-Pro-Text ]]; then
    return 1
  fi
  return 0
}

has_sf_pro_installed() {
  [ -d "$FONT_DIR" ] && find "$FONT_DIR" -maxdepth 1 -type f -name 'SF-Pro-Text-*.otf' -print -quit 2>/dev/null | grep -q .
}

has_sf_mono_installed() {
  [ -d "$FONT_DIR" ] && find "$FONT_DIR" -maxdepth 1 -type f \( -name 'SF-Mono-*.otf' -o -name 'SFMono*.otf' \) -print -quit 2>/dev/null | grep -q .
}

# Apple ships the fonts as .dmg -> .pkg -> Payload (cpio). 7-Zip opens every layer.
download_apple_fonts() {
  local dest="$1" sevenzip work pkgname dmg pkg payload f installed=0 pkg_added=0
  sevenzip="$(find_7z)" || {
    log_warn "7-Zip is not installed, so Apple's font package cannot be opened."
    log_warn "Install it with: sudo apt install 7zip"
    return 1
  }
  has_cmd curl || { log_warn "curl is required to download fonts from Apple."; return 1; }

  APPLE_FONT_WORK="$(mktemp -d "${TMPDIR:-/tmp}/mackali-sf-XXXXXX")"
  work="$APPLE_FONT_WORK"
  cleanup_apple_font_work() { [ -n "${APPLE_FONT_WORK:-}" ] && rm -rf "$APPLE_FONT_WORK"; APPLE_FONT_WORK=""; }
  trap cleanup_apple_font_work EXIT INT TERM RETURN

  local curl_opts=(-fL --retry 2 --connect-timeout 15)
  if [ -t 2 ]; then
    curl_opts+=(-#)
  else
    curl_opts+=(-sS)
  fi

  for pkgname in "${APPLE_FONT_PACKAGES[@]}"; do
    if [ "$pkgname" = "SF-Pro" ] && has_sf_pro_installed; then
      log_info "SF Pro is already installed in $dest; skipping SF-Pro.dmg download."
      continue
    fi
    if [ "$pkgname" = "SF-Mono" ] && has_sf_mono_installed; then
      log_info "SF Mono is already installed in $dest; skipping SF-Mono.dmg download."
      continue
    fi
    dmg="$work/$pkgname.dmg"
    local size_hint=""
    [ "$pkgname" = "SF-Pro" ] && size_hint=" (~220 MB)"
    [ "$pkgname" = "SF-Mono" ] && size_hint=" (~1.6 MB)"
    log_info "Downloading $pkgname.dmg${size_hint} from Apple..."
    if ! curl "${curl_opts[@]}" "$APPLE_FONT_URL_BASE/$pkgname.dmg" -o "$dmg"; then
      log_warn "$pkgname: download failed"
      continue
    fi
    "$sevenzip" x -y -bd "-o$work/$pkgname-dmg" "$dmg" >/dev/null 2>&1 || true
    pkg="$(find "$work/$pkgname-dmg" -type f -name '*.pkg' 2>/dev/null | head -n1)"
    if [ -z "$pkg" ]; then
      log_warn "$pkgname: the .dmg did not contain the expected .pkg"
      continue
    fi
    "$sevenzip" x -y -bd "-o$work/$pkgname-pkg" "$pkg" >/dev/null 2>&1 || true
    # Payload is a compressed cpio archive; some 7-Zip versions need one more pass (Payload~)
    while IFS= read -r payload; do
      "$sevenzip" x -y -bd "-o$work/$pkgname-payload" "$payload" >/dev/null 2>&1 || true
    done < <(find "$work/$pkgname-pkg" -type f -name 'Payload*')
    while IFS= read -r payload; do
      "$sevenzip" x -y -bd "-o$work/$pkgname-payload/inner" "$payload" >/dev/null 2>&1 || true
    done < <(find "$work/$pkgname-payload" -type f -name 'Payload*' 2>/dev/null)

    pkg_added=0
    while IFS= read -r f; do
      if font_wanted "$(basename "$f")" && [ ! -f "$dest/$(basename "$f")" ]; then
        cp "$f" "$dest/"
        installed=$((installed + 1))
        pkg_added=$((pkg_added + 1))
      fi
    done < <(find "$work/$pkgname-payload" -type f \( -iname '*.otf' -o -iname '*.ttf' \) 2>/dev/null)
    if [ "$pkg_added" -eq 0 ]; then
      log_warn "$pkgname: no font files were extracted"
    fi
  done

  log_info "Fonts extracted from Apple's packages: $installed"
  has_sf_pro_installed || has_sf_mono_installed
}

install_fonts() {
  local local_count
  local_count="$(count_files "$SOURCE_DIR/fonts" '*.otf')"
  local_count=$((local_count + $(count_files "$SOURCE_DIR/fonts" '*.ttf')))

  if [ "$DRY_RUN" = true ]; then
    if [ "$local_count" -gt 0 ]; then
      log_info "[DRY-RUN] Would copy $local_count SF font files from $SOURCE_DIR/fonts to $FONT_DIR"
    elif has_sf_pro_installed && has_sf_mono_installed; then
      log_info "[DRY-RUN] SF Pro and SF Mono are already installed in $FONT_DIR (no download needed)"
    elif [ "$ALLOW_DOWNLOAD" = true ]; then
      log_info "[DRY-RUN] Would download SF Pro and SF Mono from Apple into $FONT_DIR"
    else
      log_warn "[DRY-RUN] No local SF fonts and downloads disabled: fonts would be skipped"
    fi
    return 0
  fi

  mkdir -p "$FONT_DIR"
  if [ "$local_count" -gt 0 ]; then
    while IFS= read -r f; do link_or_copy "$f" "$FONT_DIR"; done < <(find "$SOURCE_DIR/fonts" -maxdepth 1 -type f \( -iname '*.otf' -o -iname '*.ttf' \))
    log_success "Installed $local_count SF font files from $SOURCE_DIR/fonts"
  elif has_sf_pro_installed && has_sf_mono_installed; then
    log_success "SF Pro and SF Mono are already installed in $FONT_DIR"
  elif [ "$ALLOW_DOWNLOAD" = true ]; then
    if ! download_apple_fonts "$FONT_DIR"; then
      log_warn "SF fonts could not be installed; macKali will use its open fallback fonts."
      rmdir "$FONT_DIR" 2>/dev/null || true
      return 0
    fi
    if has_sf_pro_installed && has_sf_mono_installed; then
      log_success "Installed SF Pro and SF Mono downloaded from Apple"
    elif has_sf_pro_installed; then
      log_warn "Installed SF Pro, but SF Mono could not be downloaded (monospace stays on fallback)."
    else
      log_warn "Installed SF Mono, but SF Pro could not be downloaded (interface font stays on fallback)."
    fi
  else
    log_warn "No SF fonts in $SOURCE_DIR/fonts and downloads are disabled; skipping fonts."
    rmdir "$FONT_DIR" 2>/dev/null || true
    return 0
  fi

  track_installed_dir "$FONT_DIR"
  if has_cmd fc-cache; then
    fc-cache -f "$FONT_DIR" >/dev/null 2>&1 || true
  fi
}

install_open_sounds() {
  [ -f "$BUNDLED_OPEN_SOUNDS/index.theme" ] || return 0
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would install open-licensed '$OPEN_SOUND_THEME_NAME' sound theme into $OPEN_SOUND_DIR"
    return 0
  fi
  mkdir -p "$OPEN_SOUND_DIR/stereo"
  cp -p "$BUNDLED_OPEN_SOUNDS/index.theme" "$OPEN_SOUND_DIR/index.theme"
  cp -p "$BUNDLED_OPEN_SOUNDS/stereo/"*.wav "$OPEN_SOUND_DIR/stereo/" 2>/dev/null || true
  track_installed_dir "$OPEN_SOUND_DIR"
  log_success "Installed open-licensed '$OPEN_SOUND_THEME_NAME' UI sound theme in $OPEN_SOUND_DIR"
}

install_sounds() {
  local src="$SOURCE_DIR/sounds" entry name file found=0 missing=0
  if [ ! -d "$src" ]; then
    log_info "No local Apple sounds folder at $src; installing open-licensed '$OPEN_SOUND_THEME_NAME' UI sound theme."
    install_open_sounds
    return 0
  fi

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would build the '$SOUND_THEME_NAME' sound theme in $SOUND_DIR from $src"
    return 0
  fi

  mkdir -p "$SOUND_DIR/stereo"
  cat > "$SOUND_DIR/index.theme" <<EOF
[Sound Theme]
Name=$SOUND_THEME_NAME
Comment=macOS sounds installed locally by macKali
Inherits=freedesktop
Directories=stereo

[stereo]
OutputProfile=stereo
EOF

  for entry in "${SOUND_MAP[@]}"; do
    name="${entry%%:*}"
    file="${entry#*:}"
    if [ -f "$src/$file" ]; then
      rm -f "$SOUND_DIR/stereo/$name.wav"
      ln "$src/$file" "$SOUND_DIR/stereo/$name.wav" 2>/dev/null || cp -p "$src/$file" "$SOUND_DIR/stereo/$name.wav"
      found=$((found + 1))
    else
      missing=$((missing + 1))
    fi
  done

  # Keep the full macOS alert set available for the Settings app's alert-sound picker
  mkdir -p "$SOUND_DIR/alerts"
  while IFS= read -r f; do link_or_copy "$f" "$SOUND_DIR/alerts"; done < <(find "$src" -maxdepth 1 -type f -iname '*.wav')

  track_installed_dir "$SOUND_DIR"
  log_success "Built the '$SOUND_THEME_NAME' sound theme ($found events mapped, $missing source files missing)"
}

install_wallpapers() {
  local src="$SOURCE_DIR/wallpapers" n
  n="$(count_files "$src" '*.jpg')"
  n=$((n + $(count_files "$src" '*.png') + $(count_files "$src" '*.heic')))
  if [ "$n" -eq 0 ]; then
    log_warn "No wallpapers in $src; skipping Apple wallpapers."
    return 0
  fi
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would copy $n wallpapers from $src to $WALLPAPER_DIR"
    return 0
  fi
  mkdir -p "$WALLPAPER_DIR"
  while IFS= read -r f; do link_or_copy "$f" "$WALLPAPER_DIR"; done < <(find "$src" -maxdepth 1 -type f \( -iname '*.jpg' -o -iname '*.png' -o -iname '*.heic' \))
  track_installed_dir "$WALLPAPER_DIR"
  log_success "Installed $n Apple wallpapers to $WALLPAPER_DIR"
}

uninstall_assets() {
  local d
  for d in "$FONT_DIR" "$SOUND_DIR" "$OPEN_SOUND_DIR" "$WALLPAPER_DIR"; do
    if [ -d "$d" ]; then
      if [ "$DRY_RUN" = true ]; then
        log_info "[DRY-RUN] Would remove $d"
        continue
      fi
      rm -rf "$d"
      untrack_dir "$d"
      log_success "Removed $d"
    fi
  done
  if [ "$DRY_RUN" = false ]; then
    rmdir "$DATA_HOME/backgrounds/macKali" 2>/dev/null || true
    if has_cmd gsettings; then
      local cur_snd
      cur_snd="$(gsettings get org.gnome.desktop.sound theme-name 2>/dev/null || true)"
      if [ "$cur_snd" = "'$SOUND_THEME_NAME'" ] || [ "$cur_snd" = "'$OPEN_SOUND_THEME_NAME'" ]; then
        gsettings reset org.gnome.desktop.sound theme-name 2>/dev/null || true
        log_info "Sound theme reset to the system default."
      fi
    fi
    if has_cmd fc-cache; then
      fc-cache -f >/dev/null 2>&1 || true
    fi
  fi
}

show_status() {
  echo "============================================================"
  echo "                macKali Apple Assets Status                 "
  echo "============================================================"
  echo "Source folder: $SOURCE_DIR"
  printf "  %-12s %s\n" "Fonts:" "$(( $(count_files "$SOURCE_DIR/fonts" '*.otf') + $(count_files "$SOURCE_DIR/fonts" '*.ttf') )) files (downloads from Apple: $ALLOW_DOWNLOAD)"
  printf "  %-12s %s\n" "Sounds:" "$(count_files "$SOURCE_DIR/sounds" '*.wav') files"
  printf "  %-12s %s\n" "Wallpapers:" "$(( $(count_files "$SOURCE_DIR/wallpapers" '*.jpg') + $(count_files "$SOURCE_DIR/wallpapers" '*.png') )) files"
  echo "Installed:"
  printf "  %-12s %s\n" "Fonts:" "$( [ -d "$FONT_DIR" ] && echo "$(( $(count_files "$FONT_DIR" '*.otf') + $(count_files "$FONT_DIR" '*.ttf') )) files in $FONT_DIR" || echo "not installed")"
  printf "  %-12s %s\n" "Sounds:" "$( [ -f "$SOUND_DIR/index.theme" ] && echo "theme '$SOUND_THEME_NAME' in $SOUND_DIR" || echo "not installed")"
  printf "  %-12s %s\n" "Wallpapers:" "$( [ -d "$WALLPAPER_DIR" ] && echo "$(count_files "$WALLPAPER_DIR" '*.*') files in $WALLPAPER_DIR" || echo "not installed")"
  echo "============================================================"
}

case "$ACTION" in
  check)
    show_status
    ;;
  install)
    check_not_root
    log_step "Installing local Apple assets for $USER..."
    [ "$DO_FONTS" = true ] && install_fonts
    [ "$DO_SOUNDS" = true ] && install_sounds
    [ "$DO_WALLPAPERS" = true ] && install_wallpapers
    [ "$DRY_RUN" = true ] && log_info "[DRY-RUN] No files were changed."
    exit 0
    ;;
  uninstall)
    uninstall_assets
    ;;
esac
