#!/usr/bin/env bash
# macKali Logo Provider (v2)
# Builds the menu-bar logo (the "Apple menu" glyph) from the Kali emblem that is already
# installed on this machine (kali-themes-common). Nothing is redistributed: the symbolic
# icon is derived locally into ~/.local/share/icons/hicolor/scalable/apps/.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
# shellcheck disable=SC1091
source "$REPO_ROOT/scripts/lib/common.sh"

DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
SOURCE_SVG="${MACKALI_KALI_EMBLEM:-/usr/share/icons/hicolor/scalable/emblems/emblem-kali.svg}"
HICOLOR="$DATA_HOME/icons/hicolor"
TARGET="$HICOLOR/scalable/apps/mackali-logo-symbolic.svg"
STATE_DIR="$HOME/.config/macKali"
MANIFEST_FILE="$STATE_DIR/file-manifest.json"
ACTION="check"
DRY_RUN=false

# An existing icon cache hides new files until it is rebuilt
refresh_icon_cache() {
  if [ -f "$HICOLOR/icon-theme.cache" ] && has_cmd gtk-update-icon-cache; then
    gtk-update-icon-cache -qtf "$HICOLOR" 2>/dev/null || true
  fi
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check) ACTION="check"; shift ;;
    --install) ACTION="install"; shift ;;
    --uninstall) ACTION="uninstall"; shift ;;
    --dry-run) DRY_RUN=true; shift ;;
    -h|--help)
      echo "macKali Logo Provider"
      echo "Usage: $0 [--check|--install|--uninstall] [--dry-run]"
      echo "Builds the menu-bar logo from the Kali emblem installed on this machine."
      exit 0 ;;
    *) log_error "Unknown option: $1"; exit 1 ;;
  esac
done

case "$ACTION" in
  check)
    [ -f "$TARGET" ] && echo "Logo: installed ($TARGET)" || echo "Logo: not installed"
    ;;
  install)
    if [ ! -f "$SOURCE_SVG" ]; then
      log_warn "Kali emblem not found at $SOURCE_SVG; the menu bar uses a generic logo."
      exit 0
    fi
    if [ "$DRY_RUN" = true ]; then
      log_info "[DRY-RUN] Would build $TARGET from $SOURCE_SVG"
      exit 0
    fi
    mkdir -p "$(dirname "$TARGET")"
    # Keep only the white dragon group and paint it with the symbolic foreground colour
    if ! python3 -I - "$SOURCE_SVG" "$TARGET" <<'PYEOF'
import re, sys
src, dst = sys.argv[1], sys.argv[2]
svg = open(src).read()
m = re.search(r'<g[^>]*fill="#fff"[^>]*>.*?</g>', svg, flags=re.DOTALL)
if not m:
    sys.exit("no white logo group found")
group = m.group(0).replace('fill="#fff"', 'fill="#bebebe"')
# The dragon spans about x 0..188, y 60..214 of the 256 box: square crop so it fills the menu bar
out = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 34 216 216" width="16" height="16">\n'
       + group + '\n</svg>\n')
open(dst, "w").write(out)
PYEOF
    then
      log_warn "Could not build the logo from $SOURCE_SVG; the menu bar uses a generic logo."
      exit 0
    fi
    mkdir -p "$STATE_DIR"
    [ -f "$MANIFEST_FILE" ] || echo "[]" > "$MANIFEST_FILE"
    if has_cmd jq; then
      tmp="$(mktemp)"
      jq --arg d "$TARGET" '. += [$d] | unique' "$MANIFEST_FILE" > "$tmp" && mv "$tmp" "$MANIFEST_FILE"
    fi
    refresh_icon_cache
    log_success "Built the menu-bar logo at $TARGET"
    ;;
  uninstall)
    if [ -f "$TARGET" ]; then
      if [ "$DRY_RUN" = true ]; then
        log_info "[DRY-RUN] Would remove $TARGET"
      else
        rm -f "$TARGET"
        if [ -f "$MANIFEST_FILE" ] && has_cmd jq; then
          tmp="$(mktemp)"
          jq --arg d "$TARGET" 'map(select(. != $d))' "$MANIFEST_FILE" > "$tmp" && mv "$tmp" "$MANIFEST_FILE"
        fi
        refresh_icon_cache
        log_success "Removed $TARGET"
      fi
    fi
    ;;
esac
