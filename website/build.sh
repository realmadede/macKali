#!/usr/bin/env bash
# ==============================================================================
# macKali Website Static Build & Validation Engine (Vite + React + Glisse)
# Compiles app/ into static files in website/ for direct static hosting
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_DIR="$REPO_ROOT/website-src"
OUT_DIR="$SCRIPT_DIR"

echo "============================================================"
echo "      macKali Liquid Glass Website Build (Vite + Glisse)    "
echo "============================================================"

cd "$APP_DIR"

if [ ! -d "$APP_DIR/node_modules" ]; then
  echo "[INFO] Installing npm dependencies in app/..."
  npm ci --no-audit --no-fund
fi

# Remove stale hashed bundles before rebuilding
rm -f "$OUT_DIR/assets/"index-*.js "$OUT_DIR/assets/"index-*.css

echo "[INFO] Building static bundle from website-src/ into website/..."
npm run build

echo "[INFO] Validating website distribution files..."
REQUIRED_FILES=(
  "index.html"
  "404.html"
  "favicon.svg"
  "robots.txt"
  "sitemap.xml"
  "assets/macOS-macKali-Light.png"
  "assets/macOS-macKali-Dark.png"
  "assets/desktop-dark.png"
  "assets/notes-app.jpg"
  "assets/notes-widget.jpg"
  "assets/dynamic-island.png"
  "assets/island-calendar.png"
  "assets/island-notes.png"
  "assets/control-center.png"
  "assets/app-folder.png"
  "assets/mackali-settings.png"
  "assets/vpn-island-glass.jpg"
  "assets/accent-colors.jpg"
  "assets/battery-menu.png"
)

for f in "${REQUIRED_FILES[@]}"; do
  [ -s "$OUT_DIR/$f" ] || { echo "[FAIL] Missing or empty: $OUT_DIR/$f" >&2; exit 1; }
done

ls "$OUT_DIR/assets/"index-*.js >/dev/null 2>&1 || { echo "[FAIL] Missing compiled JS bundle in website/assets/" >&2; exit 1; }
ls "$OUT_DIR/assets/"index-*.css >/dev/null 2>&1 || { echo "[FAIL] Missing compiled CSS bundle in website/assets/" >&2; exit 1; }

if grep -q '/src/main.tsx' "$OUT_DIR/index.html"; then
  echo "[FAIL] website/index.html still references uncompiled /src/main.tsx" >&2
  exit 1
fi

echo "[ OK ] Build succeeded (website/ ready for static deploy)"
exit 0
