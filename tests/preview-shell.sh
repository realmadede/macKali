#!/usr/bin/env bash
# macKali preview shell (developer tool)
# Shows what a macKali install looks like on THIS user's desktop without touching it
# and without logging out:
#   1. copies the user's extensions, themes, icons and GNOME settings into a throwaway home
#   2. runs the macKali installer there (pass installer options after --)
#   3. starts a private, headless GNOME Shell (own D-Bus session, own dconf, virtual monitor)
#   4. saves a screenshot and reports every extension's state and errors
# Requires GNOME Shell 45+ with --headless and --virtual-monitor support.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Outside the repo by default: screenshots show local (possibly Apple) wallpapers and must never be committed
OUT="${TMPDIR:-/tmp}/mackali-preview.png"
SIZE="1920x1080"
DELAY=10
OVERVIEW=0
OPEN=""
APPS=()
INSTALL=true
KEEP=false
INSTALL_ARGS=()
POINTER=""
REUSE=""
EVAL_JS=""

usage() {
  cat <<USAGE
Usage: $0 [OPTIONS] [-- INSTALLER OPTIONS]

  --out FILE        Screenshot path [default: ${TMPDIR:-/tmp}/mackali-preview.png, never inside the repo]
  --size WxH        Virtual monitor size [default: 1920x1080]
  --delay SECONDS   Wait before the screenshot [default: 10]
  --overview        Screenshot the overview instead of the desktop
  --open datemenu   Open the clock / notification menu before the screenshot
  --pointer X,Y     Move the pointer there before the screenshot (to check hover styles);
                    use win:X,Y for a point relative to the focused window
  --app COMMAND     Start an app in the preview (repeatable), e.g. --app gnome-text-editor
  --no-install      Preview the user's current setup without running macKali
  --keep            Keep the throwaway home for inspection
  --eval JS         Run JavaScript in the preview shell (Main, global in scope) and print its result
  --reuse DIR       Start again from a home kept by --keep (no copy, no install); fast iteration
  -h, --help        Show this help

Example: $0 --app gnome-text-editor -- --with liquid-glass
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --out) OUT="$(realpath -m "$2")"; shift 2 ;;
    --size) SIZE="$2"; shift 2 ;;
    --delay) DELAY="$2"; shift 2 ;;
    --overview) OVERVIEW=1; shift ;;
    --open) OPEN="$2"; shift 2 ;;
    --app) APPS+=("$2"); shift 2 ;;
    --pointer) POINTER="$2"; shift 2 ;;
    --no-install) INSTALL=false; shift ;;
    --keep) KEEP=true; shift ;;
    --eval) EVAL_JS="$2"; shift 2 ;;
    --reuse) REUSE="$(realpath "$2")"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    --) shift; INSTALL_ARGS=("$@"); break ;;
    *) echo "Unknown option: $1" >&2; usage; exit 1 ;;
  esac
done

command -v gnome-shell >/dev/null || { echo "gnome-shell not found" >&2; exit 1; }
command -v dbus-run-session >/dev/null || { echo "dbus-run-session not found" >&2; exit 1; }

if [ -n "$REUSE" ]; then
  [ -d "$REUSE/home" ] && [ -f "$REUSE/user-gnome.dconf" ] || { echo "Not a kept preview home: $REUSE" >&2; exit 1; }
  SB="$REUSE"
  KEEP=true
  INSTALL=false
else
  SB="$(mktemp -d "${TMPDIR:-/tmp}/mackali-preview-XXXXXX")"
fi
cleanup() {
  if [ -f "$SB/shell.pid" ]; then
    local spid
    spid="$(cat "$SB/shell.pid" 2>/dev/null || true)"
    [ -n "$spid" ] && kill "$spid" 2>/dev/null || true
  fi
  if [ "$KEEP" = true ]; then
    echo "Preview home kept at $SB"
  else
    rm -rf "$SB"
  fi
}
trap cleanup EXIT INT TERM

PHOME="$SB/home"
if [ -z "$REUSE" ]; then
mkdir -p "$PHOME/.local/share" "$PHOME/.config" "$SB/runtime"
chmod 700 "$SB/runtime"

# Copy (never link) the user's desktop pieces so nothing in the preview can modify them
for d in gnome-shell/extensions themes icons backgrounds; do
  if [ -d "$HOME/.local/share/$d" ]; then
    mkdir -p "$PHOME/.local/share/$(dirname "$d")"
    cp -r "$HOME/.local/share/$d" "$PHOME/.local/share/$d"
  fi
done
for f in gtk-3.0 gtk-4.0; do
  [ -d "$HOME/.config/$f" ] && cp -r "$HOME/.config/$f" "$PHOME/.config/$f"
done
dconf dump /org/gnome/ > "$SB/user-gnome.dconf" 2>/dev/null || : > "$SB/user-gnome.dconf"

# Test helper extension (screenshot + report); exists only inside the preview home
fi
HELPER_UUID="mackali-preview-helper@realmadede.github.io"
rm -rf "$PHOME/.local/share/gnome-shell/extensions/$HELPER_UUID"
cp -r "$REPO_ROOT/tests/preview-helper" "$PHOME/.local/share/gnome-shell/extensions/$HELPER_UUID"

export HOME="$PHOME"
export XDG_CONFIG_HOME="$PHOME/.config"
export XDG_DATA_HOME="$PHOME/.local/share"
export XDG_CACHE_HOME="$SB/cache"
export XDG_RUNTIME_DIR="$SB/runtime"
# The preview has no systemd user manager of its own: never reach the real one
export MACKALI_NO_SYSTEMD=1
export XDG_SESSION_TYPE=wayland
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS GNOME_SETUP_DISPLAY
# Prevent opt-in root providers from ever touching the host inside a preview
export MACKALI_SUDO=""
export MACKALI_GDM_GRESOURCE="$SB/gdm-disabled.gresource"
export MACKALI_KEYD_DIR="$SB/keyd-disabled"
export MACKALI_PREVIEW_OUT="$SB/shot.png"
export MACKALI_PREVIEW_DELAY="$DELAY"
export MACKALI_PREVIEW_OVERVIEW="$OVERVIEW"
export MACKALI_PREVIEW_OPEN="$OPEN"
export MACKALI_PREVIEW_POINTER="$POINTER"
export MACKALI_PREVIEW_EVAL="$EVAL_JS"

INNER="$SB/inner.sh"
cat > "$INNER" <<INNEREOF
#!/usr/bin/env bash
set -u
[ -n "$REUSE" ] || dconf load /org/gnome/ < "$SB/user-gnome.dconf"
if [ "$INSTALL" = true ]; then
  "$REPO_ROOT/scripts/install.sh" --no-update-check --no-backup ${INSTALL_ARGS[*]:-} > "$SB/install.log" 2>&1
  echo "installer exit: \$?" >> "$SB/install.log"
fi
python3 -I - "$HELPER_UUID" <<'PY'
import ast, subprocess, sys
cur = subprocess.check_output(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], text=True).strip()
if cur.startswith('@as '): cur = cur[4:]
arr = ast.literal_eval(cur) if cur else []
if sys.argv[1] not in arr: arr.append(sys.argv[1])
subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str(arr)], check=True)
subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'disable-user-extensions', 'false'], check=True)
PY
gnome-shell --wayland --headless --no-x11 --wayland-display=mackali-preview --virtual-monitor "$SIZE" > "$SB/shell.log" 2>&1 &
SPID=\$!
echo "\$SPID" > "$SB/shell.pid"
# One command per line, run by sh so arguments and \$HOME (the preview home) work
while IFS= read -r app; do
  [ -n "\$app" ] || continue
  ( sleep 3; WAYLAND_DISPLAY=mackali-preview GDK_BACKEND=wayland sh -c "\$app" >/dev/null 2>&1 & ) &
done < "$SB/apps"
for _ in \$(seq 1 \$(( $DELAY + 40 ))); do
  grep -qE 'MACKALI_PREVIEW_(DONE|FAIL)' "$SB/shell.log" 2>/dev/null && break
  kill -0 \$SPID 2>/dev/null || break
  sleep 1
done
kill \$SPID 2>/dev/null
wait \$SPID 2>/dev/null
exit 0
INNEREOF
chmod +x "$INNER"
printf '%s\n' "${APPS[@]}" > "$SB/apps"

echo "Starting preview (throwaway home: $SB)..."
dbus-run-session -- "$INNER"

if [ "$INSTALL" = true ]; then
  echo "--- installer"
  grep -E 'ERROR|WARN|installer exit' "$SB/install.log" | sed 's/\x1b\[[0-9;]*m//g' || true
fi
echo "--- extensions in the preview (state 1 = active)"
grep -o 'MACKALI_PREVIEW_EXTENSIONS .*' "$SB/shell.log" | sed 's/^MACKALI_PREVIEW_EXTENSIONS //' | python3 -I -c '
import json, sys
for line in sys.stdin:
    for e in json.loads(line):
        print("  " + e)' || true
if [ -n "$EVAL_JS" ]; then
  echo "--- eval"
  grep -oE 'MACKALI_PREVIEW_EVAL(_ERROR)? .*' "$SB/shell.log" || true
fi
echo "--- shell errors"
grep -iE 'JS ERROR|error|exception' "$SB/shell.log" | grep -v MACKALI_PREVIEW | sort | uniq -c | sort -rn | head -20 || true
if [ -f "$SB/shot.png" ]; then
  mv "$SB/shot.png" "$OUT"
  echo "Screenshot: $OUT"
else
  echo "No screenshot was taken; shell log follows:" >&2
  tail -40 "$SB/shell.log" >&2
  exit 1
fi
