#!/usr/bin/env bash
# macKali Wallpaper Provider
# Manages light and dark macOS-style wallpapers with local, bundled, and URL support.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# shellcheck disable=SC1091
source "$REPO_ROOT/scripts/lib/common.sh"

DEST_DIR="$HOME/.local/share/backgrounds/macKali"
MANIFEST_FILE="$HOME/.config/macKali/file-manifest.json"

MODE="bundled"
TARGET_VARIANT="both" # light, dark, both
INPUT_PATH=""
DRY_RUN=false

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

# Parse options
while [[ $# -gt 0 ]]; do
  case "$1" in
    --bundled)
      MODE="bundled"
      shift
      ;;
    --file)
      MODE="file"
      INPUT_PATH="$2"
      shift 2
      ;;
    --url)
      MODE="url"
      INPUT_PATH="$2"
      shift 2
      ;;
    --variant)
      TARGET_VARIANT="$2" # light, dark, both
      shift 2
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --register)
      MODE="register"
      shift
      ;;
    --reset)
      MODE="reset"
      shift
      ;;
    --help|-h)
      echo "macKali Wallpaper Provider"
      echo "Usage: $0 [OPTIONS]"
      echo ""
      echo "Options:"
      echo "  --bundled               Apply bundled 4K macOS Light & Dark wallpapers"
      echo "  --file PATH             Set wallpaper from local file path"
      echo "  --url URL               Download and set wallpaper from remote URL"
      echo "  --variant [light|dark|both] Target variant (default: both)"
      echo "  --dry-run               Preview changes without modifying system settings"
      echo "  --reset                 Reset background wallpapers to system defaults"
      echo "  -h, --help              Show this help message"
      exit 0
      ;;
    *)
      echo "Unknown option: $1. Run with --help for usage."
      exit 1
      ;;
  esac
done

# Current wallpaper state
CURRENT_LIGHT=""
CURRENT_DARK=""
if has_cmd gsettings; then
  CURRENT_LIGHT="$(gsettings get org.gnome.desktop.background picture-uri 2>/dev/null || echo "not set")"
  CURRENT_DARK="$(gsettings get org.gnome.desktop.background picture-uri-dark 2>/dev/null || echo "not set")"
fi

if [ "$MODE" = "reset" ]; then
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would reset picture-uri and picture-uri-dark to system defaults."
    exit 0
  fi
  log_info "Resetting wallpapers to Kali system defaults..."
  gsettings reset org.gnome.desktop.background picture-uri
  gsettings reset org.gnome.desktop.background picture-uri-dark
  log_success "Wallpapers reset to system defaults."
  exit 0
fi

# --register: install macKali's own pair and list every installed pair in GNOME's wallpaper picker
# (Settings > Appearance), without changing the current wallpaper. Each pair has a day and a night
# picture, so GNOME switches it with light/dark.
if [ "$MODE" = "register" ]; then
  PROPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-background-properties"
  PROPS_FILE="$PROPS_DIR/mackali-wallpapers.xml"
  APPLE_DIR="$DEST_DIR/apple"
  pick() { local f; for f in "$@"; do [ -f "$f" ] && { echo "$f"; return 0; }; done; return 1; }
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would install macKali's wallpapers to $DEST_DIR and list them in $PROPS_FILE"
    exit 0
  fi
  mkdir -p "$DEST_DIR" "$PROPS_DIR"
  for v in Light Dark; do
    cp -p "$REPO_ROOT/themes/wallpapers/macOS-macKali-$v.png" "$DEST_DIR/macOS-macKali-$v.png"
    track_installed_file "$DEST_DIR/macOS-macKali-$v.png"
  done
  while IFS= read -r bundled; do
    [ -f "$bundled" ] || continue
    case "$(basename "$bundled")" in
      macOS-macKali-Light.png|macOS-macKali-Dark.png) continue ;;
    esac
    cp -p "$bundled" "$DEST_DIR/$(basename "$bundled")"
    track_installed_file "$DEST_DIR/$(basename "$bundled")"
  done < <(find "$REPO_ROOT/themes/wallpapers" -maxdepth 1 -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' -o -iname '*.webp' \) | sort)
  xml_escape() {
    local s="$1"
    s="${s//&/&amp;}"
    s="${s//</&lt;}"
    s="${s//>/&gt;}"
    s="${s//\"/&quot;}"
    s="${s//\'/&apos;}"
    printf '%s' "$s"
  }
  entry() {
    printf '  <wallpaper deleted="false">\n    <name>%s</name>\n    <filename>%s</filename>\n    <filename-dark>%s</filename-dark>\n    <options>zoom</options>\n    <shade_type>solid</shade_type>\n    <pcolor>#1c2a5e</pcolor>\n    <scolor>#000000</scolor>\n  </wallpaper>\n' "$(xml_escape "$1")" "$(xml_escape "$2")" "$(xml_escape "$3")"
  }
  title_from_file() {
    local base="${1##*/}"
    base="${base%.*}"
    base="${base//-/ }"
    base="${base//_/ }"
    local out="" word
    for word in $base; do
      out+="${out:+ }${word^}"
    done
    printf '%s' "${out:-Wallpaper}"
  }
  {
    echo '<?xml version="1.0" encoding="UTF-8"?>'
    echo '<!DOCTYPE wallpapers SYSTEM "gnome-wp-list.dtd">'
    echo '<wallpapers>'
    entry "macKali" "$DEST_DIR/macOS-macKali-Light.png" "$DEST_DIR/macOS-macKali-Dark.png"
    while IFS= read -r extra_bundled; do
      [ -f "$extra_bundled" ] || continue
      case "$(basename "$extra_bundled")" in
        macOS-macKali-Light.png|macOS-macKali-Dark.png|custom-wallpaper-*|remote-wallpaper-*) continue ;;
      esac
      entry "$(title_from_file "$extra_bundled")" "$extra_bundled" "$extra_bundled"
    done < <(find "$DEST_DIR" -maxdepth 1 -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' -o -iname '*.webp' \) | sort)
    if day="$(pick "$APPLE_DIR/tahoe-day.jpg" "$APPLE_DIR/tahoe-claro.jpg")" && night="$(pick "$APPLE_DIR/tahoe-night.jpg" "$APPLE_DIR/tahoe-escuro.jpg")"; then
      entry "Tahoe" "$day" "$night"
    fi
    if [ -d "$APPLE_DIR" ]; then
      while IFS= read -r extra; do
        [ -f "$extra" ] || continue
        case "$(basename "$extra")" in
          tahoe-day.jpg|tahoe-night.jpg|tahoe-claro.jpg|tahoe-escuro.jpg) continue ;;
        esac
        entry "$(title_from_file "$extra")" "$extra" "$extra"
      done < <(find "$APPLE_DIR" -maxdepth 1 -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' -o -iname '*.webp' \) | sort)
    fi
    echo '</wallpapers>'
  } > "$PROPS_FILE"
  track_installed_file "$PROPS_FILE"
  log_success "Listed macKali wallpapers in GNOME's wallpaper picker ($(grep -c '<wallpaper ' "$PROPS_FILE") pairs)"
  exit 0
fi

case "$TARGET_VARIANT" in
  light|dark|both) ;;
  *)
    log_error "Invalid --variant '$TARGET_VARIANT' (expected: light, dark, or both)."
    exit 1
    ;;
esac

sanitize_ext() {
  local raw="${1%%\?*}"
  raw="${raw##*/}"
  local ext=""
  if [[ "$raw" == *.* ]]; then
    ext="${raw##*.}"
    ext="${ext,,}"
  fi
  case "$ext" in
    png|jpg|jpeg|webp|jxl|avif|bmp) printf '%s' "$ext" ;;
    *) printf 'png' ;;
  esac
}

LIGHT_TARGET=""
DARK_TARGET=""
TARGET_FILE=""

case "$MODE" in
  bundled)
    BUNDLED_LIGHT="$REPO_ROOT/themes/wallpapers/macOS-macKali-Light.png"
    BUNDLED_DARK="$REPO_ROOT/themes/wallpapers/macOS-macKali-Dark.png"

    if [ ! -f "$BUNDLED_LIGHT" ] || [ ! -f "$BUNDLED_DARK" ]; then
      log_error "Bundled wallpapers not found in $REPO_ROOT/themes/wallpapers/"
      exit 1
    fi

    LIGHT_TARGET="file://$DEST_DIR/macOS-macKali-Light.png"
    DARK_TARGET="file://$DEST_DIR/macOS-macKali-Dark.png"
    ;;

  file)
    if [ ! -f "$INPUT_PATH" ]; then
      log_error "Specified wallpaper file does not exist: $INPUT_PATH"
      exit 1
    fi
    EXT="$(sanitize_ext "$INPUT_PATH")"
    TARGET_NAME="custom-wallpaper-${TARGET_VARIANT}.${EXT}"
    TARGET_FILE="$DEST_DIR/$TARGET_NAME"
    FILE_URI="file://$TARGET_FILE"

    if [ "$TARGET_VARIANT" = "light" ]; then
      LIGHT_TARGET="$FILE_URI"
    elif [ "$TARGET_VARIANT" = "dark" ]; then
      DARK_TARGET="$FILE_URI"
    else
      LIGHT_TARGET="$FILE_URI"
      DARK_TARGET="$FILE_URI"
    fi
    ;;

  url)
    if ! has_cmd curl; then
      log_error "curl is required to download remote wallpapers."
      exit 1
    fi
    if [[ "$INPUT_PATH" != https://* ]]; then
      log_error "Only https:// URLs are permitted for --url (received: $INPUT_PATH)."
      exit 1
    fi
    EXT="$(sanitize_ext "$INPUT_PATH")"
    TARGET_NAME="remote-wallpaper-${TARGET_VARIANT}.${EXT}"
    TARGET_FILE="$DEST_DIR/$TARGET_NAME"
    FILE_URI="file://$TARGET_FILE"

    if [ "$TARGET_VARIANT" = "light" ]; then
      LIGHT_TARGET="$FILE_URI"
    elif [ "$TARGET_VARIANT" = "dark" ]; then
      DARK_TARGET="$FILE_URI"
    else
      LIGHT_TARGET="$FILE_URI"
      DARK_TARGET="$FILE_URI"
    fi
    ;;
esac

echo "============================================================"
echo "               macKali Wallpaper Configuration              "
echo "============================================================"
echo "Current Settings:"
echo "  Light mode URI: $CURRENT_LIGHT"
echo "  Dark mode URI:  $CURRENT_DARK"
echo ""
echo "Proposed Settings:"
[ -n "$LIGHT_TARGET" ] && echo "  New Light URI:  $LIGHT_TARGET"
[ -n "$DARK_TARGET" ]  && echo "  New Dark URI:   $DARK_TARGET"
echo "============================================================"

if [ "$DRY_RUN" = true ]; then
  log_info "[DRY-RUN] Preview mode complete. No system settings modified."
  exit 0
fi

mkdir -p "$DEST_DIR"
case "$MODE" in
  bundled)
    cp -p "$BUNDLED_LIGHT" "$DEST_DIR/macOS-macKali-Light.png"
    cp -p "$BUNDLED_DARK" "$DEST_DIR/macOS-macKali-Dark.png"
    track_installed_file "$DEST_DIR/macOS-macKali-Light.png"
    track_installed_file "$DEST_DIR/macOS-macKali-Dark.png"
    while IFS= read -r extra_bundled; do
      [ -f "$extra_bundled" ] || continue
      case "$(basename "$extra_bundled")" in
        macOS-macKali-Light.png|macOS-macKali-Dark.png) continue ;;
      esac
      cp -p "$extra_bundled" "$DEST_DIR/$(basename "$extra_bundled")"
      track_installed_file "$DEST_DIR/$(basename "$extra_bundled")"
    done < <(find "$REPO_ROOT/themes/wallpapers" -maxdepth 1 -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' -o -iname '*.webp' \) | sort)
    ;;
  file)
    cp -p "$INPUT_PATH" "$TARGET_FILE"
    track_installed_file "$TARGET_FILE"
    ;;
  url)
    log_info "Downloading wallpaper from $INPUT_PATH..."
    if ! curl -fsSL --connect-timeout 15 --max-time 120 --proto '=https' "$INPUT_PATH" -o "$TARGET_FILE"; then
      log_error "Failed to download wallpaper from $INPUT_PATH"
      exit 1
    fi
    track_installed_file "$TARGET_FILE"
    ;;
esac

if has_cmd gsettings; then
  if [ -n "$LIGHT_TARGET" ]; then
    gsettings set org.gnome.desktop.background picture-uri "$LIGHT_TARGET" 2>/dev/null || true
    log_success "Updated light wallpaper: $LIGHT_TARGET"
  fi
  if [ -n "$DARK_TARGET" ]; then
    gsettings set org.gnome.desktop.background picture-uri-dark "$DARK_TARGET" 2>/dev/null || true
    log_success "Updated dark wallpaper: $DARK_TARGET"
  fi
  gsettings set org.gnome.desktop.background picture-options 'zoom' 2>/dev/null || true
fi

log_success "Wallpaper configuration applied successfully."
