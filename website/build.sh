#!/usr/bin/env bash
# ==============================================================================
# macKali Website Static Build & Validation Engine (Vite + React + Glisse)
# Compiles and validates the static distribution in website/dist/
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR="$SCRIPT_DIR/dist"

echo "============================================================"
echo "      macKali Liquid Glass Website Build (Vite + Glisse)    "
echo "============================================================"

cd "$SCRIPT_DIR"

# Ensure public static assets stay in sync with assets/
mkdir -p "$SCRIPT_DIR/public/assets"
cp -p "$SCRIPT_DIR/assets/"*.png "$SCRIPT_DIR/public/assets/"

if [ ! -d "$SCRIPT_DIR/node_modules" ]; then
  echo "[INFO] Installing npm dependencies..."
  npm ci --no-audit --no-fund
fi

echo "[INFO] Building static bundle into website/dist/..."
npm run build

echo "[INFO] Validating distribution files..."
REQUIRED_FILES=(
  "index.html"
  "404.html"
  "favicon.svg"
  "robots.txt"
  "sitemap.xml"
  "assets/preview.png"
  "assets/macOS-macKali-Light.png"
  "assets/macOS-macKali-Dark.png"
  "assets/desktop-dark.png"
  "assets/desktop-light.png"
  "assets/control-center.png"
  "assets/menu-bar.png"
  "assets/mackali-settings.png"
)

for f in "${REQUIRED_FILES[@]}"; do
  [ -s "$DIST_DIR/$f" ] || { echo "[FAIL] Missing or empty: $DIST_DIR/$f" >&2; exit 1; }
done

ls "$DIST_DIR/assets/"*.js >/dev/null 2>&1 || { echo "[FAIL] Missing compiled JS bundle in dist/assets/" >&2; exit 1; }
ls "$DIST_DIR/assets/"*.css >/dev/null 2>&1 || { echo "[FAIL] Missing compiled CSS bundle in dist/assets/" >&2; exit 1; }

echo "[ OK ] Build succeeded ($(du -sh "$DIST_DIR" | awk '{print $1}'))"
exit 0
