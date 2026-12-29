#!/usr/bin/env bash
# ==============================================================================
# macKali GNOME Shell Extension Packager (extensions.gnome.org bundle)
# Builds a clean, review-ready .shell-extension.zip using `gnome-extensions pack`.
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib/common.sh"

UUID="mackali-shell@realmadede.github.io"
EXT_DIR="$REPO_ROOT/shell-extension/$UUID"
OUT_DIR="$REPO_ROOT/dist"

usage() {
  cat <<EOF
Usage: $0 [OPTIONS]

Packages the macKali GNOME Shell extension into a clean zip archive ready to
upload to https://extensions.gnome.org/.

Options:
  -o, --output-dir <DIR>  Output directory for the zip archive (default: dist/)
  -h, --help              Show this help message and exit
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -o|--output-dir)
      [ $# -ge 2 ] || { log_error "Option $1 requires a directory argument"; exit 1; }
      OUT_DIR="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      log_error "Unknown option: $1"
      usage
      exit 1
      ;;
  esac
done

[ -d "$EXT_DIR" ] || { log_error "Extension directory not found: $EXT_DIR"; exit 1; }
has_cmd gnome-extensions || { log_error "'gnome-extensions' CLI is required to pack the extension."; exit 1; }

log_step "Validating extension metadata, schemas, and ES modules..."
if has_cmd jq; then
  jq empty "$EXT_DIR/metadata.json"
  [ "$(jq -r .uuid "$EXT_DIR/metadata.json")" = "$UUID" ] || { log_error "UUID mismatch in metadata.json"; exit 1; }
  if jq -e 'has("version")' "$EXT_DIR/metadata.json" >/dev/null 2>&1; then
    log_error "metadata.json must not include integer 'version' (extensions.gnome.org assigns it on upload)"
    exit 1
  fi
fi

if has_cmd glib-compile-schemas; then
  glib-compile-schemas --strict --dry-run "$EXT_DIR/schemas"
fi

if has_cmd node; then
  while IFS= read -r f; do
    node --input-type=module --check < "$f"
  done < <(find "$EXT_DIR" -name '*.js' | sort)
fi

if grep -rnE "GLib\.(spawn_|file_get_contents|file_set_contents|mkdir_with_parents)|\.enumerate_children\(|['\"](ba)?sh['\"],\s*['\"]-c['\"]" "$EXT_DIR" --include='*.js' >/dev/null; then
  log_error "EGO review check failed: sync I/O, mkdir, GLib.spawn_*, or sh -c found in extension JS."
  exit 1
fi

if grep -nE '^\s*[^/*@ \t].*(\{|,)\s*$' "$EXT_DIR/stylesheet.css" | grep -v 'mackali' >/dev/null; then
  log_error "EGO review check failed: unscoped non-mackali CSS selector found in stylesheet.css."
  exit 1
fi

mkdir -p "$OUT_DIR"
OUT_ZIP="$OUT_DIR/${UUID}.shell-extension.zip"

STAGE_DIR="$(mktemp -d /tmp/mackali-ext-pack-XXXXXX)"
cleanup() {
  rm -rf "$STAGE_DIR"
}
trap cleanup EXIT INT TERM

cp -a "$EXT_DIR/." "$STAGE_DIR/"
[ -f "$REPO_ROOT/LICENSE" ] && cp "$REPO_ROOT/LICENSE" "$STAGE_DIR/LICENSE"
rm -f "$STAGE_DIR/schemas/gschemas.compiled" "$STAGE_DIR/mackali.md"
find "$STAGE_DIR" -type f \( -name ".DS_Store" -o -name "*~" -o -name "*.swp" -o -name "*.swo" \) -delete

log_step "Packing $UUID with gnome-extensions pack..."
PACK_ARGS=(
  "$STAGE_DIR"
  --force
  "--out-dir=$OUT_DIR"
  "--schema=schemas/org.gnome.shell.extensions.mackali-shell.gschema.xml"
  "--extra-source=LICENSE"
  "--extra-source=menubar.js"
  "--extra-source=topbar.js"
  "--extra-source=panelGlass.js"
  "--extra-source=notesStore.js"
  "--extra-source=hotcorners.js"
  "--extra-source=icons"
  "--extra-source=island"
  "--extra-source=widgets"
)
if [ -d "$STAGE_DIR/po" ] && find "$STAGE_DIR/po" -maxdepth 1 -name '*.po' -print -quit | grep -q .; then
  PACK_ARGS+=("--podir=$STAGE_DIR/po" "--gettext-domain=mackali-shell")
fi
gnome-extensions pack "${PACK_ARGS[@]}"

[ -f "$OUT_ZIP" ] || { log_error "Expected output archive missing: $OUT_ZIP"; exit 1; }

log_step "Verifying archive contents..."
if has_cmd unzip; then
  ZIP_LIST="$(unzip -Z1 "$OUT_ZIP")"
  for req in LICENSE metadata.json extension.js prefs.js stylesheet.css menubar.js topbar.js panelGlass.js notesStore.js hotcorners.js \
             icons/mackali-brand.svg icons/mackali-brand-symbolic.svg \
             schemas/org.gnome.shell.extensions.mackali-shell.gschema.xml \
             island/island.js island/activities.js island/tabs.js island/extras.js \
             widgets/manager.js widgets/cards.js widgets/glass.js widgets/clocks.js \
             widgets/weatherCard.js widgets/calendar.js widgets/notes.js widgets/menu.js widgets/weather.js; do
    grep -qx "$req" <<< "$ZIP_LIST" || { log_error "Missing required file in extension bundle: $req"; exit 1; }
  done
fi

SHA="$(sha256sum "$OUT_ZIP" | awk '{print $1}')"
SIZE="$(du -h "$OUT_ZIP" | cut -f1)"
log_success "Built EGO-ready extension bundle: $OUT_ZIP ($SIZE)"
log_info "SHA-256: $SHA"
