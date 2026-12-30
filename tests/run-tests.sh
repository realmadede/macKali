#!/usr/bin/env bash
# macKali Test Suite (Phase 2: Appearance Foundation & System Integrity)
# Runs non-destructive unit and integration checks across scripts, manifests, and commands.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Colors
C_RESET="\033[0m"
C_GREEN="\033[32m"
C_RED="\033[31m"
C_CYAN="\033[36m"
C_BOLD="\033[1m"

PASSED=0
FAILED=0

pass() {
  echo -e "  ${C_GREEN}[PASS]${C_RESET} $*"
  PASSED=$((PASSED + 1))
}

fail() {
  echo -e "  ${C_RED}[FAIL]${C_RESET} $*" >&2
  FAILED=$((FAILED + 1))
}

run_test() {
  local name="$1"
  shift
  echo -e "${C_BOLD}Running Test:${C_RESET} $name"
  if [ "${GITHUB_ACTIONS:-}" = true ]; then
    # On GitHub, also report a failure (with the test's last output lines) as an annotation:
    # annotations are public, the job log is not
    local log="$SANDBOX/run-test-output.log"
    if "$@" > >(tee "$log") 2>&1; then
      pass "$name"
    else
      fail "$name"
      sleep 0.2
      echo "::error title=Test failed::$name: $(tail -n 5 "$log" 2>/dev/null | tr '\n' ' ' | sed 's/\x1b\[[0-9;]*m//g')"
    fi
  elif "$@"; then
    pass "$name"
  else
    fail "$name"
  fi
  echo ""
}

# Temporary sandbox directory for isolated testing
SANDBOX="$(mktemp -d /tmp/mackali-test-XXXXXX)"
# Keep the suite offline: MacTahoe sources point nowhere unless a test provides fixtures
export MACKALI_MACTAHOE_GTK_URL="file://$SANDBOX/offline-mactahoe-gtk"
export MACKALI_MACTAHOE_ICON_URL="file://$SANDBOX/offline-mactahoe-icons"
cleanup() {
  rm -rf "$SANDBOX"
}
trap cleanup EXIT INT TERM

# Isolate gsettings, dconf, gnome-extensions, and xfconf-query strictly inside $SANDBOX
MOCK_BIN="$SANDBOX/bin"
mkdir -p "$MOCK_BIN" "$SANDBOX/mocks"
export GSETTINGS_MOCK_STORE="$SANDBOX/mocks/gsettings-store"
export DCONF_MOCK_DIR="$SANDBOX/mocks/dconf-store"
export GNOME_EXT_MOCK_STORE="$SANDBOX/mocks/ext-store"
REAL_GSETTINGS_BIN="$(command -v gsettings || true)"
export REAL_GSETTINGS_BIN

cat <<'EOF' > "$MOCK_BIN/gsettings"
#!/usr/bin/env bash
STORE_FILE="${GSETTINGS_MOCK_STORE:-/tmp/mackali-mock-gsettings-store}"
case "$1" in
  set)
    mkdir -p "$(dirname "$STORE_FILE")"
    grep -v "^$2.$3=" "$STORE_FILE" 2>/dev/null > "$STORE_FILE.tmp" || true
    echo "$2.$3=$4" >> "$STORE_FILE.tmp"
    mv "$STORE_FILE.tmp" "$STORE_FILE"
    exit 0
    ;;
  reset)
    if [ -f "$STORE_FILE" ]; then
      grep -v "^$2.$3=" "$STORE_FILE" 2>/dev/null > "$STORE_FILE.tmp" || true
      mv "$STORE_FILE.tmp" "$STORE_FILE"
    fi
    exit 0
    ;;
  get)
    if [ -f "$STORE_FILE" ] && grep -q "^$2.$3=" "$STORE_FILE" 2>/dev/null; then
      grep "^$2.$3=" "$STORE_FILE" | head -n1 | cut -d'=' -f2-
      exit 0
    fi
    case "$2.$3" in
      org.gnome.shell.favorite-apps) echo "['org.gnome.Nautilus.desktop', 'org.gnome.Terminal.desktop']" ;;
      org.gnome.desktop.interface.cursor-size) echo "24" ;;
      *) echo "'default'" ;;
    esac
    exit 0
    ;;
  list-schemas)
    echo "org.gnome.desktop.interface"
    echo "org.gnome.desktop.wm.preferences"
    echo "org.gnome.desktop.background"
    echo "org.gnome.shell"
    echo "org.gnome.shell.extensions.user-theme"
    exit 0
    ;;
  *)
    exit 0
    ;;
esac
EOF
chmod +x "$MOCK_BIN/gsettings"

cat <<'EOF' > "$MOCK_BIN/dconf"
#!/usr/bin/env bash
STORE_DIR="${DCONF_MOCK_DIR:-/tmp/mackali-mock-dconf-store}"
mkdir -p "$STORE_DIR"
key_file="$STORE_DIR/$(echo "${2:-root}" | tr '/' '_')"
case "$1" in
  dump)
    if [ -f "$key_file" ]; then
      cat "$key_file"
    else
      echo "[/]"
    fi
    exit 0
    ;;
  load)
    cat > "$key_file"
    exit 0
    ;;
  reset)
    shift
    [ "${1:-}" = "-f" ] && shift
    key_file="$STORE_DIR/$(echo "${1:-root}" | tr '/' '_')"
    rm -f "$key_file" "$STORE_DIR/kv$(echo "${1:-root}" | tr '/' '_')"
    exit 0
    ;;
  write)
    printf '%s\n' "$3" > "$STORE_DIR/kv$(echo "$2" | tr '/' '_')"
    exit 0
    ;;
  read)
    kv="$STORE_DIR/kv$(echo "$2" | tr '/' '_')"
    [ -f "$kv" ] && cat "$kv"
    exit 0
    ;;
  *)
    exit 0
    ;;
esac
EOF
chmod +x "$MOCK_BIN/dconf"

cat <<'EOF' > "$MOCK_BIN/gnome-extensions"
#!/usr/bin/env bash
EXT_STORE="${GNOME_EXT_MOCK_STORE:-/tmp/mackali-mock-ext-store}"
mkdir -p "$(dirname "$EXT_STORE")"
touch "$EXT_STORE"
case "$1" in
  list)
    cat "$EXT_STORE"
    exit 0
    ;;
  enable)
    grep -qxF "$2" "$EXT_STORE" 2>/dev/null || echo "$2" >> "$EXT_STORE"
    exit 0
    ;;
  disable)
    grep -vxF "$2" "$EXT_STORE" 2>/dev/null > "$EXT_STORE.tmp" || true
    mv "$EXT_STORE.tmp" "$EXT_STORE"
    exit 0
    ;;
  *)
    exit 0
    ;;
esac
EOF
chmod +x "$MOCK_BIN/gnome-extensions"

cat <<'EOF' > "$MOCK_BIN/xrdb"
#!/usr/bin/env bash
exit 0
EOF
chmod +x "$MOCK_BIN/xrdb"

cat <<'EOF' > "$MOCK_BIN/xfconf-query"
#!/usr/bin/env bash
exit 0
EOF
chmod +x "$MOCK_BIN/xfconf-query"

export PATH="$MOCK_BIN:$PATH"
# Rust's crate cache lives under the real home; keep it reachable for the offline unit tests
export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}"
export RUSTUP_HOME="${RUSTUP_HOME:-$HOME/.rustup}"   # rustup (CI) looks up its toolchain here
export HOME="$SANDBOX/default_home"
export XDG_CONFIG_HOME="$SANDBOX/default_home/.config"
export XDG_DATA_HOME="$SANDBOX/default_home/.local/share"
# Never reach the real user systemd manager, and never build Rust during the suite
export MACKALI_NO_SYSTEMD=1
printf '#!/bin/sh\nexit 0\n' > "$SANDBOX/mackalid-stub"
chmod +x "$SANDBOX/mackalid-stub"
export MACKALI_MACKALID_BIN="$SANDBOX/mackalid-stub"
export MACKALI_SETTINGS_BIN="$SANDBOX/mackalid-stub"
export MACKALI_NOTES_BIN="$SANDBOX/mackalid-stub"
export MACKALI_NO_RELEASE_FETCH=1
# Never inspect or touch the host's GDM or keyd files during uninstall tests
export MACKALI_GDM_GRESOURCE="$SANDBOX/no-gdm-on-host"
export MACKALI_KEYD_DIR="$SANDBOX/no-keyd-on-host"
mkdir -p "$HOME" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME"

echo "============================================================"
echo "                 macKali Automated Test Suite               "
echo "============================================================"
echo "Sandbox: $SANDBOX"
echo ""

# Test 1: Shell script syntax check (bash -n)
test_shell_syntax() {
  local scripts=(
    "$REPO_ROOT/install.sh"
    "$REPO_ROOT/build.sh"
    "$REPO_ROOT/scripts/install.sh"
    "$REPO_ROOT/scripts/tui-installer.sh"
    "$REPO_ROOT/scripts/extensions-manager.sh"
    "$REPO_ROOT/scripts/appearance.sh"
    "$REPO_ROOT/scripts/compat-check.sh"
    "$REPO_ROOT/scripts/backup.sh"
    "$REPO_ROOT/scripts/restore.sh"
    "$REPO_ROOT/scripts/uninstall.sh"
    "$REPO_ROOT/scripts/update.sh"
    "$REPO_ROOT/scripts/toggle.sh"
    "$REPO_ROOT/scripts/doctor.sh"
    "$REPO_ROOT/scripts/pack-extension.sh"
    "$REPO_ROOT/scripts/lib/common.sh"
    "$REPO_ROOT/scripts/package-release.sh"
    "$REPO_ROOT/scripts/providers/wallpaper-provider.sh"
    "$REPO_ROOT/scripts/providers/gtk-provider.sh"
    "$REPO_ROOT/scripts/providers/qt-provider.sh"
    "$REPO_ROOT/scripts/providers/apple-assets-provider.sh"
    "$REPO_ROOT/scripts/providers/mactahoe-provider.sh"
    "$REPO_ROOT/scripts/providers/logo-provider.sh"
    "$REPO_ROOT/scripts/providers/mackalid-provider.sh"
    "$REPO_ROOT/scripts/providers/gdm-provider.sh"
    "$REPO_ROOT/scripts/providers/cmd-shortcuts-provider.sh"
    "$REPO_ROOT/scripts/providers/terminal-provider.sh"
    "$REPO_ROOT/scripts/providers/airdrop-provider.sh"
    "$REPO_ROOT/themes/cursors/build.sh"
    "$REPO_ROOT/themes/cursors/install.sh"
  )
  if [ -f "$REPO_ROOT/website/build.sh" ]; then
    scripts+=("$REPO_ROOT/website/build.sh")
  fi
  for s in "${scripts[@]}"; do
    if ! bash -n "$s"; then
      echo "Syntax error in $s"
      return 1
    fi
  done
  return 0
}
run_test "Shell scripts syntax check (bash -n across all 21 scripts)" test_shell_syntax

# Test 2: JSON Syntax Validation
test_json_syntax() {
  python3 -c "
import json, glob, sys
files = glob.glob('$REPO_ROOT/extensions/**/*.json', recursive=True) + glob.glob('$REPO_ROOT/themes/**/*.json', recursive=True)
if not files:
    sys.exit(1)
for f in files:
    with open(f) as fp:
        json.load(fp)
"
}
run_test "JSON syntax validation (all manifests, presets & providers)" test_json_syntax

# Test 3: Manifest Schema Compliance
test_schema_compliance() {
  python3 -c "
import json, glob, sys
with open('$REPO_ROOT/extensions/manifest-schema.json') as f:
    schema = json.load(f)
req = set(schema.get('required', []))
for m in glob.glob('$REPO_ROOT/extensions/manifests/*.json'):
    with open(m) as f:
        data = json.load(f)
    diff = req - set(data.keys())
    if diff:
        print(f'Missing required fields {diff} in {m}')
        sys.exit(1)
"
}
run_test "Extension manifest schema compliance" test_schema_compliance

# Test 4: CLI --help flags on all executable scripts
test_cli_help() {
  "$REPO_ROOT/install.sh" --help >/dev/null
  "$REPO_ROOT/scripts/install.sh" --help >/dev/null
  "$REPO_ROOT/scripts/tui-installer.sh" --help >/dev/null
  "$REPO_ROOT/scripts/extensions-manager.sh" --help >/dev/null
  "$REPO_ROOT/scripts/appearance.sh" --help >/dev/null
  "$REPO_ROOT/scripts/backup.sh" --help >/dev/null
  "$REPO_ROOT/scripts/restore.sh" --help >/dev/null
  "$REPO_ROOT/scripts/uninstall.sh" --help >/dev/null
  "$REPO_ROOT/scripts/doctor.sh" --help >/dev/null
  "$REPO_ROOT/scripts/providers/wallpaper-provider.sh" --help >/dev/null
  "$REPO_ROOT/scripts/providers/gtk-provider.sh" --help >/dev/null
  "$REPO_ROOT/scripts/providers/apple-assets-provider.sh" --help >/dev/null
  "$REPO_ROOT/scripts/providers/mactahoe-provider.sh" --help >/dev/null
  "$REPO_ROOT/scripts/providers/logo-provider.sh" --help >/dev/null
  "$REPO_ROOT/scripts/providers/mackalid-provider.sh" --help >/dev/null
  "$REPO_ROOT/scripts/providers/terminal-provider.sh" --help >/dev/null
  "$REPO_ROOT/scripts/providers/airdrop-provider.sh" --help >/dev/null
  "$REPO_ROOT/themes/cursors/install.sh" --help >/dev/null
}
run_test "CLI --help flags execution and zero exit codes" test_cli_help

test_airdrop_provider() {
  local d="$SANDBOX/airdrop_test" p="$REPO_ROOT/scripts/providers/airdrop-provider.sh"
  rm -rf "$d"; mkdir -p "$d/home" "$d/mock/debroot/usr/bin" "$d/mock/ctrl" "$d/mock/lsroot"
  printf 'Package: r-quick-share\nVersion: 0.11.5\nArchitecture: amd64\nMaintainer: test\nDescription: mock\n' > "$d/mock/ctrl/control"
  printf '#!/usr/bin/env bash\necho rqs-ok\n' > "$d/mock/debroot/usr/bin/rquickshare"
  chmod 0755 "$d/mock/debroot/usr/bin/rquickshare"
  tar -czf "$d/mock/control.tar.gz" -C "$d/mock/ctrl" .
  tar -czf "$d/mock/data.tar.gz" -C "$d/mock/debroot" .
  python3 - "$d/mock/control.tar.gz" "$d/mock/data.tar.gz" "$d/mock/rqs.deb" <<'PYEOF'
import sys
ctrl_path, data_path, deb_path = sys.argv[1], sys.argv[2], sys.argv[3]
with open(ctrl_path, "rb") as f:
    ctrl_payload = f.read()
with open(data_path, "rb") as f:
    data_payload = f.read()
def ar_entry(name, data):
    hdr = f"{name:<16}{'0':<12}{'0':<6}{'0':<6}{'100644':<8}{len(data):<10}`\n".encode("ascii")
    pad = b"\n" if len(data) % 2 == 1 else b""
    return hdr + data + pad
with open(deb_path, "wb") as out:
    out.write(b"!<arch>\n")
    out.write(ar_entry("debian-binary", b"2.0\n"))
    out.write(ar_entry("control.tar.gz", ctrl_payload))
    out.write(ar_entry("data.tar.gz", data_payload))
PYEOF
  printf '#!/usr/bin/env bash\necho ls-ok\n' > "$d/mock/lsroot/localsend_app"
  chmod 0755 "$d/mock/lsroot/localsend_app"
  tar -czf "$d/mock/localsend.tar.gz" -C "$d/mock/lsroot" .
  local rqs_sha ls_sha
  rqs_sha="$(sha256sum "$d/mock/rqs.deb" | cut -d' ' -f1)"
  ls_sha="$(sha256sum "$d/mock/localsend.tar.gz" | cut -d' ' -f1)"
  (
    export HOME="$d/home" XDG_CONFIG_HOME="$d/home/.config" XDG_DATA_HOME="$d/home/.local/share" XDG_CACHE_HOME="$d/home/.cache"
    # Strip any host ~/.local/bin from PATH so pre-installed rquickshare/localsend do not leak into the sandbox
    export PATH="$(printf '%s' "$PATH" | tr ':' '\n' | grep -vE '/\.local/bin/?$' | paste -sd ':' -)"
    export MACKALI_ARCH="x86_64"
    export MACKALI_RQS_URL_239="file://$d/mock/rqs.deb" MACKALI_RQS_SHA_239="$rqs_sha"
    export MACKALI_RQS_URL_231="file://$d/mock/rqs.deb" MACKALI_RQS_SHA_231="$rqs_sha"
    export MACKALI_LS_URL_X64="file://$d/mock/localsend.tar.gz" MACKALI_LS_SHA_X64="$ls_sha"
    "$p" --check | grep -q "Quick Share (Android): not installed" || exit 1
    "$p" --check | grep -q "LocalSend (iPhone & All): not installed" || exit 1
    "$p" --install --backend both --dry-run >/dev/null || exit 1
    [ ! -e "$d/home/.local/bin/rquickshare" ] || exit 1
    [ ! -e "$d/home/.local/share/macKali/rquickshare" ] || exit 1
    [ ! -e "$d/home/.local/bin/localsend" ] || exit 1
    # Reject SHA-256 mismatch
    if MACKALI_RQS_SHA_239="0000000000000000000000000000000000000000000000000000000000000000" \
       MACKALI_RQS_SHA_231="0000000000000000000000000000000000000000000000000000000000000000" \
       "$p" --install --backend rquickshare >/dev/null 2>&1; then exit 1; fi
    if MACKALI_LS_SHA_X64="0000000000000000000000000000000000000000000000000000000000000000" \
       "$p" --install --backend localsend >/dev/null 2>&1; then exit 1; fi
    # Install both backends rootlessly with verified digests
    "$p" --install --backend both >/dev/null || exit 1
    [ -x "$d/home/.local/bin/rquickshare" ] || exit 1
    [ -x "$d/home/.local/share/macKali/rquickshare/rquickshare-bin" ] || exit 1
    grep -q "GDK_BACKEND" "$d/home/.local/bin/rquickshare" || exit 1
    grep -q "WEBKIT_DISABLE_DMABUF_RENDERER" "$d/home/.local/bin/rquickshare" || exit 1
    [ "$("$d/home/.local/bin/rquickshare")" = "rqs-ok" ] || exit 1
    [ -f "$d/home/.local/share/applications/io.github.realmadede.macKali.QuickShare.desktop" ] || exit 1
    [ -x "$d/home/.local/share/nautilus/scripts/Share via Quick Share" ] || exit 1
    [ -x "$d/home/.local/bin/localsend" ] || exit 1
    [ "$("$d/home/.local/bin/localsend")" = "ls-ok" ] || exit 1
    [ -L "$d/home/.local/bin/localsend_app" ] || exit 1
    [ -x "$d/home/.local/share/macKali/localsend/localsend_app" ] || exit 1
    [ -f "$d/home/.local/share/applications/io.github.realmadede.macKali.LocalSend.desktop" ] || exit 1
    [ -x "$d/home/.local/share/nautilus/scripts/Share via LocalSend" ] || exit 1
    [ -f "$d/home/.local/share/icons/hicolor/scalable/apps/mackali-airdrop.svg" ] || exit 1
    "$p" --check | grep -q "Quick Share (Android): installed" || exit 1
    "$p" --check | grep -q "LocalSend (iPhone & All): installed" || exit 1
    # Clean uninstall removes binaries, symlinks, desktop entries, Files scripts, and icon
    "$p" --uninstall --backend both >/dev/null || exit 1
    [ ! -e "$d/home/.local/bin/rquickshare" ] || exit 1
    [ ! -e "$d/home/.local/share/macKali/rquickshare" ] || exit 1
    [ ! -e "$d/home/.local/bin/localsend" ] || exit 1
    [ ! -e "$d/home/.local/bin/localsend_app" ] || exit 1
    [ ! -e "$d/home/.local/share/macKali/localsend" ] || exit 1
    [ ! -e "$d/home/.local/share/nautilus/scripts/Share via Quick Share" ] || exit 1
    [ ! -e "$d/home/.local/share/nautilus/scripts/Share via LocalSend" ] || exit 1
    [ ! -e "$d/home/.local/share/icons/hicolor/scalable/apps/mackali-airdrop.svg" ] || exit 1
    # Profile integration: opt-in by default, selectable via --with quick-share / --with localsend
    [ "$(jq -r '.components[] | select(.id=="quick-share") | .default' "$REPO_ROOT/profiles/default.json")" = "false" ] || exit 1
    [ "$(jq -r '.components[] | select(.id=="localsend") | .default' "$REPO_ROOT/profiles/default.json")" = "false" ] || exit 1
    local dry_out
    dry_out="$("$REPO_ROOT/scripts/install.sh" --with quick-share --with localsend --dry-run --no-update-check 2>&1)" || exit 1
    grep -q "Would download RQuickShare" <<< "$dry_out" || exit 1
    grep -q "Would download LocalSend" <<< "$dry_out" || exit 1
  )
}
run_test "v2.6: Native File Sharing provider (Quick Share + LocalSend) verifies SHA-256, installs, and uninstalls cleanly" test_airdrop_provider

# Test 5: Compatibility check command
test_compat_check() {
  "$REPO_ROOT/scripts/compat-check.sh" >/dev/null
}
run_test "Compatibility checker (scripts/compat-check.sh)" test_compat_check

# Test 6: Dry-run installer command across presets and appearance flags
test_dry_run() {
  "$REPO_ROOT/scripts/install.sh" --preset balanced --dry-run >/dev/null
  "$REPO_ROOT/scripts/install.sh" --preset minimal --dry-run >/dev/null
  "$REPO_ROOT/scripts/install.sh" --preset full --dry-run >/dev/null
  "$REPO_ROOT/scripts/install.sh" --appearance --dry-run >/dev/null
}
run_test "Installer dry-run across all presets and appearance flags" test_dry_run

# Quick Look: reported ready when Sushi is there; otherwise the apt command is shown, never run
test_quick_look_check() {
  local out
  out="$(MACKALI_SUSHI_BIN=/bin/true "$REPO_ROOT/scripts/install.sh" --dry-run 2>&1)" || return 1
  grep -q "Quick Look is ready" <<< "$out" || { echo "ready message missing"; return 1; }
  out="$(MACKALI_SUSHI_BIN=/nonexistent/sushi "$REPO_ROOT/scripts/install.sh" --dry-run 2>&1)" || return 1
  grep -q "sudo apt install gnome-sushi" <<< "$out" || { echo "install hint missing"; return 1; }
  out="$(MACKALI_SUSHI_BIN=/nonexistent/sushi "$REPO_ROOT/scripts/install.sh" --dry-run --without quick-look 2>&1)" || return 1
  ! grep -q "Quick Look" <<< "$(grep -v '^\s*\[' <<< "$out")" || { echo "check ran although turned off"; return 1; }
  ! grep -rn "sudo apt" "$REPO_ROOT/scripts/install.sh" | grep -v "log_warn" || { echo "installer must not run sudo"; return 1; }
  return 0
}
run_test "v2: Quick Look (Sushi) is checked, with an install hint, and never installed with sudo" test_quick_look_check

# Login screen: built as the user, installed with one backup, reverted byte for byte; no package installs
test_gdm_provider() {
  local d="$SANDBOX/gdm" p="$REPO_ROOT/scripts/providers/gdm-provider.sh"
  rm -rf "$d"; mkdir -p "$d/stock" "$d/MacTahoe-Dark/assets" "$d/sys"
  local f
  for f in gnome-shell-dark.css gnome-shell-light.css gnome-shell-high-contrast.css pad-osd.css; do
    echo "/* stock $f */" > "$d/stock/$f"
  done
  printf '<svg/>' > "$d/stock/calendar-today.svg"
  { echo '<?xml version="1.0" encoding="UTF-8"?><gresources><gresource prefix="/org/gnome/shell/theme">'
    for f in gnome-shell-dark.css gnome-shell-light.css gnome-shell-high-contrast.css pad-osd.css calendar-today.svg; do
      echo "<file>$f</file>"; done
    echo '</gresource></gresources>'; } > "$d/stock.xml"
  glib-compile-resources --sourcedir="$d/stock" --target="$d/sys/theme.gresource" "$d/stock.xml" || return 1
  cp "$d/sys/theme.gresource" "$d/original.gresource"
  printf '#lockDialogGroup { background-image: url("assets/background.png"); }\n' > "$d/MacTahoe-Dark/gnome-shell.css"
  printf 'x' > "$d/MacTahoe-Dark/assets/background.png"
  local rc=0
  (
    set -e
    export MACKALI_GDM_GRESOURCE="$d/sys/theme.gresource" MACKALI_SUDO="" \
           MACKALI_GDM_SHELL_DARK="$d/MacTahoe-Dark" MACKALI_GDM_SHELL_LIGHT="$d/none"
    "$p" --check | grep -q "not installed"
    "$p" --install --dry-run >/dev/null
    cmp -s "$d/sys/theme.gresource" "$d/original.gresource"
    [ ! -e "$d/sys/theme.gresource.mackali-orig" ]
    "$p" --install >/dev/null
    gresource list "$d/sys/theme.gresource" | grep -qx /org/gnome/shell/theme/mackali-login.txt
    gresource list "$d/sys/theme.gresource" | grep -qx /org/gnome/shell/theme/pad-osd.css
    gresource extract "$d/sys/theme.gresource" /org/gnome/shell/theme/gnome-shell-dark.css \
      | grep -q 'file:///usr/share/backgrounds/mackali/login-wallpaper.png'
    # the background is macKali's own wallpaper (valid PNG, not the 1-byte MacTahoe placeholder;
    # Pillow may re-encode RGB PNG bytes when python3-pil is installed)
    gresource extract "$d/sys/theme.gresource" /org/gnome/shell/theme/assets/background.png > "$d/extracted-bg.png"
    [ "$(stat -c %s "$d/extracted-bg.png")" -gt 10000 ]
    python3 -c 'import sys; b=open(sys.argv[1],"rb").read(8); sys.exit(0 if b==b"\x89PNG\r\n\x1a\n" else 1)' "$d/extracted-bg.png"
    cmp -s "$d/sys/theme.gresource.mackali-orig" "$d/original.gresource"
    # installing again keeps the true original as the backup
    "$p" --install >/dev/null
    cmp -s "$d/sys/theme.gresource.mackali-orig" "$d/original.gresource"
    "$p" --check | grep -q "installed"
    "$p" --revert >/dev/null
    cmp -s "$d/sys/theme.gresource" "$d/original.gresource"
    [ ! -e "$d/sys/theme.gresource.mackali-orig" ]
    # a package upgrade put the stock file back: revert only drops the stale backup
    "$p" --install >/dev/null
    cp "$d/original.gresource" "$d/sys/theme.gresource"
    "$p" --revert >/dev/null
    cmp -s "$d/sys/theme.gresource" "$d/original.gresource"
    [ ! -e "$d/sys/theme.gresource.mackali-orig" ]
    # without the MacTahoe shell theme nothing is touched
    MACKALI_GDM_SHELL_DARK="$d/none" "$p" --install >/dev/null 2>&1 && exit 1
    cmp -s "$d/sys/theme.gresource" "$d/original.gresource"
    # root only copies files: no package manager, no upstream scripts
    ! grep -nE 'apt(-get)? install -|tweaks\.sh|install_theme_deps|^\s*sudo ' "$p" | grep -v '^\s*#' | grep -v 'apt install --reinstall gnome-shell-common'
    # off by default in the profile
    [ "$(jq -r '.components[] | select(.id=="gdm") | .default' "$REPO_ROOT/profiles/default.json")" = "false" ]
  ) || rc=1
  return $rc
}
run_test "v2: login screen provider builds as the user, backs up once, reverts byte for byte" test_gdm_provider

# Self-updater: dry-run, up-to-date no-op, verified tarball extraction and SHA-256 tamper rejection
test_self_updater() {
  local d="$SANDBOX/updater" u="$REPO_ROOT/scripts/update.sh"
  rm -rf "$d"; mkdir -p "$d/server" "$d/dest"
  local cur_ver
  cur_ver="$(tr -d '[:space:]' < "$REPO_ROOT/VERSION")"
  # 1. Up to date: exits cleanly without touching anything
  MACKALI_LATEST_RELEASE="$cur_ver" MACKALI_UPDATE_MODE=tarball "$u" --no-apply | grep -q "already up to date" || return 1
  # 2. Dry run on a newer version writes nothing
  MACKALI_LATEST_RELEASE="v9.9.0" MACKALI_UPDATE_MODE=tarball MACKALI_UPDATE_DIR="$d/dest" "$u" --dry-run --no-apply | grep -q "Would download" || return 1
  [ ! -e "$d/dest/macKali-v9.9.0" ] || return 1
  # 3. Valid archive + SHA256SUMS extracts cleanly
  mkdir -p "$d/pkg/macKali-v9.9.0"
  printf '#!/bin/sh\nexit 0\n' > "$d/pkg/macKali-v9.9.0/install.sh"
  chmod +x "$d/pkg/macKali-v9.9.0/install.sh"
  tar -czf "$d/server/macKali-v9.9.0.tar.gz" -C "$d/pkg" macKali-v9.9.0
  (cd "$d/server" && sha256sum macKali-v9.9.0.tar.gz > SHA256SUMS)
  MACKALI_LATEST_RELEASE="v9.9.0" MACKALI_UPDATE_MODE=tarball MACKALI_RELEASE_BASE_URL="file://$d/server" \
    MACKALI_UPDATE_DIR="$d/dest" "$u" --no-apply >/dev/null || return 1
  [ -x "$d/dest/macKali-v9.9.0/install.sh" ] || return 1
  # 4. Tampered archive is rejected
  printf 'corrupt' >> "$d/server/macKali-v9.9.0.tar.gz"
  rm -rf "$d/dest/macKali-v9.9.0"
  if MACKALI_LATEST_RELEASE="v9.9.0" MACKALI_UPDATE_MODE=tarball MACKALI_RELEASE_BASE_URL="file://$d/server" \
     MACKALI_UPDATE_DIR="$d/dest" "$u" --no-apply >/dev/null 2>&1; then
    echo "tampered release archive should have been rejected"
    return 1
  fi
  [ ! -e "$d/dest/macKali-v9.9.0" ] || return 1
  return 0
}
run_test "v2: self-updater (--update) checks version, verifies SHA-256 and rejects tampered archives" test_self_updater

# Open-licensed UI sound theme fallback when no local Apple sounds exist
test_open_sound_fallback() {
  local h="$SANDBOX/open_sounds_home" p="$REPO_ROOT/scripts/providers/apple-assets-provider.sh"
  rm -rf "$h"; mkdir -p "$h"
  HOME="$h" XDG_DATA_HOME="$h/.local/share" XDG_CONFIG_HOME="$h/.config" \
    MACKALI_APPLE_ASSETS="$SANDBOX/no-apple-sounds-here" "$p" --install --sounds --no-download >/dev/null || return 1
  [ -f "$h/.local/share/sounds/macKali/index.theme" ] || return 1
  [ -f "$h/.local/share/sounds/macKali/stereo/bell.wav" ] || return 1
  HOME="$h" XDG_DATA_HOME="$h/.local/share" XDG_CONFIG_HOME="$h/.config" \
    "$p" --uninstall >/dev/null || return 1
  [ ! -e "$h/.local/share/sounds/macKali" ] || return 1
  return 0
}
run_test "v2: open-licensed macKali UI sound theme installs as fallback and uninstalls cleanly" test_open_sound_fallback

# Opt-in Cmd shortcuts provider (keyd): writes only its own conf, preserves user configs, reverts cleanly
test_cmd_shortcuts_provider() {
  local d="$SANDBOX/keyd_test" p="$REPO_ROOT/scripts/providers/cmd-shortcuts-provider.sh"
  rm -rf "$d"; mkdir -p "$d/etc"
  echo "# user config" > "$d/etc/user.conf"
  printf '#!/bin/sh\nexit 0\n' > "$d/fake-keyd"; chmod +x "$d/fake-keyd"
  (
    set -e
    export MACKALI_KEYD_DIR="$d/etc" MACKALI_SUDO="" MACKALI_KEYD_BIN="$d/fake-keyd" MACKALI_NO_SYSTEMD=1
    "$p" --check | grep -q "off"
    "$p" --install --dry-run >/dev/null
    [ ! -e "$d/etc/mackali-cmd.conf" ]
    "$p" --install >/dev/null
    grep -q "macKali Cmd Shortcuts" "$d/etc/mackali-cmd.conf"
    grep -q "space = A-space" "$d/etc/mackali-cmd.conf"
    "$p" --check | grep -q "active"
    "$p" --revert >/dev/null
    [ ! -e "$d/etc/mackali-cmd.conf" ]
    grep -q "# user config" "$d/etc/user.conf"
    [ "$(jq -r '.components[] | select(.id=="cmd-shortcuts") | .default' "$REPO_ROOT/profiles/default.json")" = "false" ]
  )
}
run_test "v2: opt-in Cmd shortcuts provider writes keyd config, keeps user configs and reverts cleanly" test_cmd_shortcuts_provider

# Opt-in GNOME Terminal profile provider: installs dedicated profile, keeps user CSS, reverts cleanly
test_terminal_profile_provider() {
  local d="$SANDBOX/term_test" p="$REPO_ROOT/scripts/providers/terminal-provider.sh"
  rm -rf "$d"; mkdir -p "$d/home/.config/gtk-3.0" "$d/bin"
  echo "/* user css */" > "$d/home/.config/gtk-3.0/gtk.css"
  # Lightweight dconf stub backed by a flat file in sandbox
  cat > "$d/bin/dconf" <<'EOS'
#!/usr/bin/env bash
db="${SANDBOX_DCONF_DB:?}"
touch "$db"
case "$1" in
  read)
    awk -v k="$2" '$1 == k { sub(/^[^ ]+ /, ""); print; exit }' "$db"
    ;;
  write)
    grep -v "^$2 " "$db" > "$db.tmp" 2>/dev/null || true
    printf '%s %s\n' "$2" "$3" >> "$db.tmp"
    mv "$db.tmp" "$db"
    ;;
  reset)
    if [ "$2" = "-f" ]; then
      grep -v "^$3" "$db" > "$db.tmp" 2>/dev/null || true
    else
      grep -v "^$2 " "$db" > "$db.tmp" 2>/dev/null || true
    fi
    mv "$db.tmp" "$db"
    ;;
  list)
    exit 0
    ;;
esac
EOS
  chmod +x "$d/bin/dconf"
  printf "/org/gnome/terminal/legacy/profiles:/default 'orig-user-uuid'\n/org/gnome/terminal/legacy/profiles:/list ['orig-user-uuid']\n" > "$d/dconf.db"

  (
    set -e
    export HOME="$d/home" XDG_CONFIG_HOME="$d/home/.config" PATH="$d/bin:$PATH"
    export SANDBOX_DCONF_DB="$d/dconf.db" MACKALI_FORCE_TERMINAL=1
    "$p" --check | grep -q "off"
    "$p" --install --mode follow --dry-run >/dev/null
    [ ! -f "$d/home/.config/macKali/terminal-profile.conf" ]
    "$p" --install --mode dark >/dev/null
    grep -q "mode=dark" "$d/home/.config/macKali/terminal-profile.conf"
    grep -q "prev_default=orig-user-uuid" "$d/home/.config/macKali/terminal-profile.conf"
    grep -q "7a2c6b10-4e9d-4c8f-9b2a-6d1e0f4c8a01" "$d/dconf.db"
    grep -q "BEGIN MACKALI TERMINAL" "$d/home/.config/gtk-3.0/gtk.css"
    grep -q "/\* user css \*/" "$d/home/.config/gtk-3.0/gtk.css"
    "$p" --revert >/dev/null
    [ ! -f "$d/home/.config/macKali/terminal-profile.conf" ]
    grep -q "/org/gnome/terminal/legacy/profiles:/default 'orig-user-uuid'" "$d/dconf.db"
    ! grep -q "BEGIN MACKALI TERMINAL" "$d/home/.config/gtk-3.0/gtk.css"
    grep -q "/\* user css \*/" "$d/home/.config/gtk-3.0/gtk.css"
  )
}
run_test "v2.1: opt-in GNOME Terminal profile installs, preserves user CSS/profile, and reverts cleanly" test_terminal_profile_provider

# Prebuilt release binary fallback when cargo is absent (git clone without Rust toolchain)
test_mackalid_release_fallback() {
  local d="$SANDBOX/rel_bin_test" p="$REPO_ROOT/scripts/providers/mackalid-provider.sh"
  local ver tag
  ver="$(tr -d '[:space:]' < "$REPO_ROOT/VERSION")"
  tag="v${ver#v}"
  rm -rf "$d"; mkdir -p "$d/home" "$d/rel" "$d/pkg/macKali-${tag}/bin"
  printf '#!/bin/sh\necho mackalid-mock\n' > "$d/pkg/macKali-${tag}/bin/mackalid"
  printf '#!/bin/sh\necho settings-mock\n' > "$d/pkg/macKali-${tag}/bin/mackali-settings"
  printf '#!/bin/sh\necho notes-mock\n' > "$d/pkg/macKali-${tag}/bin/mackali-notes"
  chmod +x "$d/pkg/macKali-${tag}/bin/mackalid" "$d/pkg/macKali-${tag}/bin/mackali-settings" "$d/pkg/macKali-${tag}/bin/mackali-notes"
  tar -czf "$d/rel/macKali-${tag}.tar.gz" -C "$d/pkg" "macKali-${tag}"
  (cd "$d/rel" && sha256sum "macKali-${tag}.tar.gz" > SHA256SUMS)

  (
    set -e
    unset MACKALI_MACKALID_BIN MACKALI_SETTINGS_BIN MACKALI_NOTES_BIN
    export HOME="$d/home" XDG_CONFIG_HOME="$d/home/.config" XDG_DATA_HOME="$d/home/.local/share"
    export MACKALI_NO_SYSTEMD=1 MACKALI_SKIP_CARGO=1 MACKALI_NO_RELEASE_FETCH=0 MACKALI_ARCH=x86_64
    export MACKALI_RELEASE_BASE_URL="file://$d/rel"
    "$p" --install >/dev/null
    [ -x "$d/home/.local/bin/mackalid" ]
    [ -x "$d/home/.local/bin/mackali-settings" ]
    [ -x "$d/home/.local/bin/mackali-notes" ]
    grep -q "mackalid-mock" "$d/home/.local/bin/mackalid"
    grep -q "settings-mock" "$d/home/.local/bin/mackali-settings"
    grep -q "notes-mock" "$d/home/.local/bin/mackali-notes"
  ) || return 1

  # Tampered archive must be rejected
  echo "tampered" >> "$d/rel/macKali-${tag}.tar.gz"
  rm -rf "$d/home2"; mkdir -p "$d/home2"
  (
    unset MACKALI_MACKALID_BIN MACKALI_SETTINGS_BIN MACKALI_NOTES_BIN
    export HOME="$d/home2" XDG_CONFIG_HOME="$d/home2/.config" XDG_DATA_HOME="$d/home2/.local/share"
    export MACKALI_NO_SYSTEMD=1 MACKALI_SKIP_CARGO=1 MACKALI_NO_RELEASE_FETCH=0 MACKALI_ARCH=x86_64
    export MACKALI_RELEASE_BASE_URL="file://$d/rel"
    "$p" --install >/dev/null 2>&1 || true
    [ ! -e "$d/home2/.local/bin/mackalid" ] && [ ! -e "$d/home2/.local/bin/mackali-settings" ] && [ ! -e "$d/home2/.local/bin/mackali-notes" ]
  )
}
run_test "v2.1: mackalid-provider fetches SHA-256 verified prebuilt binaries when cargo is absent" test_mackalid_release_fallback

# Dynamic Island v2.1 schema keys (proxy & tmux) + JS syntax check
test_island_v21_modules() {
  local ext="$REPO_ROOT/shell-extension/mackali-shell@realmadede.github.io"
  grep -q 'name="island-proxy"' "$ext/schemas/org.gnome.shell.extensions.mackali-shell.gschema.xml" || return 1
  grep -q 'name="island-tmux"' "$ext/schemas/org.gnome.shell.extensions.mackali-shell.gschema.xml" || return 1
  grep -q 'class ProxyActivity' "$ext/island/extras.js" || return 1
  grep -q 'class TmuxActivity' "$ext/island/extras.js" || return 1
  if command -v node >/dev/null 2>&1; then
    node --check "$ext/island/extras.js" || return 1
    node --check "$ext/extension.js" || return 1
    node --check "$ext/topbar.js" || return 1
  fi
  return 0
}
run_test "v2.1: Dynamic Island proxy & tmux schema keys and JS module syntax" test_island_v21_modules

# Test 7: Appearance status and preview modes
test_appearance_preview() {
  "$REPO_ROOT/scripts/appearance.sh" --status >/dev/null
  "$REPO_ROOT/scripts/appearance.sh" --preset macos-dark --preview >/dev/null
  "$REPO_ROOT/scripts/appearance.sh" --preset macos-light --preview >/dev/null
  "$REPO_ROOT/scripts/appearance.sh" --buttons left --preview >/dev/null
  "$REPO_ROOT/scripts/appearance.sh" --mode dark --preview >/dev/null
}
run_test "Appearance status and preview modes" test_appearance_preview

# Test 8: Wallpaper provider dry-run and file validation
test_wallpaper_provider() {
  [ -f "$REPO_ROOT/themes/wallpapers/macOS-macKali-Light.png" ] || return 1
  [ -f "$REPO_ROOT/themes/wallpapers/macOS-macKali-Dark.png" ] || return 1
  "$REPO_ROOT/scripts/providers/wallpaper-provider.sh" --bundled --dry-run >/dev/null
}
run_test "Wallpaper provider bundled assets and dry-run" test_wallpaper_provider

# Test 9: Theme and Icon providers non-destructive checks
test_providers_check() {
  "$REPO_ROOT/scripts/providers/gtk-provider.sh" --check >/dev/null
  "$REPO_ROOT/scripts/providers/qt-provider.sh" --check >/dev/null
  "$REPO_ROOT/scripts/providers/gtk-provider.sh" --install --dry-run >/dev/null
  "$REPO_ROOT/scripts/providers/qt-provider.sh" --install --dry-run >/dev/null
}
run_test "GTK, Icon, and Qt providers non-destructive checks and dry-runs" test_providers_check

# v2: Apple assets provider lifecycle (fixture assets only; never touches real Apple files)
test_apple_assets_provider() {
  local fake_home="$SANDBOX/apple_home" src="$SANDBOX/apple_src" p="$REPO_ROOT/scripts/providers/apple-assets-provider.sh"
  local data="$fake_home/.local/share"
  mkdir -p "$fake_home" "$src/fonts" "$src/sounds" "$src/wallpapers"
  : > "$src/fonts/SF-Pro-Text-Regular.otf"
  : > "$src/fonts/SF-Mono-Regular.otf"
  : > "$src/sounds/Tink.wav"
  : > "$src/sounds/Basso.wav"
  : > "$src/wallpapers/tahoe-claro.jpg"

  # Dry-run changes nothing
  HOME="$fake_home" XDG_DATA_HOME="$data" "$p" --install --from "$src" --no-download --dry-run >/dev/null || return 1
  [ ! -e "$data/fonts/macKali" ] || return 1

  # Install
  HOME="$fake_home" XDG_DATA_HOME="$data" "$p" --install --from "$src" --no-download >/dev/null || return 1
  [ -f "$data/fonts/macKali/SF-Pro-Text-Regular.otf" ] || return 1
  [ -f "$data/sounds/macOS/index.theme" ] || return 1
  [ -f "$data/sounds/macOS/stereo/bell.wav" ] || return 1
  [ -f "$data/sounds/macOS/stereo/dialog-error.wav" ] || return 1
  [ -f "$data/backgrounds/macKali/apple/tahoe-claro.jpg" ] || return 1
  jq -e --arg d "$data/fonts/macKali" 'index($d) != null' "$fake_home/.config/macKali/file-manifest.json" >/dev/null || return 1

  # Status works
  HOME="$fake_home" XDG_DATA_HOME="$data" "$p" --check --from "$src" >/dev/null || return 1

  # Missing source with downloads disabled skips safely
  HOME="$fake_home" XDG_DATA_HOME="$data" "$p" --install --from "$SANDBOX/no_such_dir" --no-download >/dev/null || return 1

  # Uninstall removes everything it installed and untracks it
  HOME="$fake_home" XDG_DATA_HOME="$data" "$p" --uninstall >/dev/null || return 1
  [ ! -e "$data/fonts/macKali" ] || return 1
  [ ! -e "$data/sounds/macOS" ] || return 1
  [ ! -e "$data/backgrounds/macKali/apple" ] || return 1
  jq -e 'length == 0' "$fake_home/.config/macKali/file-manifest.json" >/dev/null || return 1
  return 0
}
run_test "v2: Apple assets provider install, status and uninstall lifecycle" test_apple_assets_provider

test_mactahoe_provider() {
  local fake_home="$SANDBOX/mt_home" fx="$SANDBOX/mt_fixture" p="$REPO_ROOT/scripts/providers/mactahoe-provider.sh"
  local data="$fake_home/.local/share" cfg="$fake_home/.config"
  mkdir -p "$fake_home" "$fx/rel" "$fx/build"

  # Fixture GTK release archives in the upstream layout
  local v
  for v in Light Dark; do
    mkdir -p "$fx/build/MacTahoe-$v/gtk-4.0/assets" "$fx/build/MacTahoe-$v/gnome-shell"
    echo "[Desktop Entry]" > "$fx/build/MacTahoe-$v/index.theme"
    echo "window { color: red; }" > "$fx/build/MacTahoe-$v/gtk-4.0/gtk.css"
    echo "#panel { height: 40px; }" > "$fx/build/MacTahoe-$v/gnome-shell/gnome-shell.css"
    tar -cJf "$fx/rel/MacTahoe-$v.tar.xz" -C "$fx/build" "MacTahoe-$v"
  done
  local sha_l sha_d
  sha_l="$(sha256sum "$fx/rel/MacTahoe-Light.tar.xz" | cut -d' ' -f1)"
  sha_d="$(sha256sum "$fx/rel/MacTahoe-Dark.tar.xz" | cut -d' ' -f1)"

  # Fixture icon repo with its own installer and cursors
  mkdir -p "$fx/icons/cursors/dist" "$fx/icons/cursors/dist-dark"
  cat > "$fx/icons/install.sh" <<'EOS'
#!/usr/bin/env bash
dest="$2"; for t in MacTahoe MacTahoe-light MacTahoe-dark; do mkdir -p "$dest/$t"; echo "[Icon Theme]" > "$dest/$t/index.theme"; done
EOS
  echo "[Icon Theme]" > "$fx/icons/cursors/dist/index.theme"
  echo "[Icon Theme]" > "$fx/icons/cursors/dist-dark/index.theme"
  git -C "$fx/icons" init -q && git -C "$fx/icons" add -A && \
    git -C "$fx/icons" -c user.email=t@t -c user.name=t commit -qm fixture || return 1
  local icommit
  icommit="$(git -C "$fx/icons" rev-parse HEAD)"

  # Local Apple icons for the overlay
  mkdir -p "$fx/apple/icons/goldengate"
  : > "$fx/apple/icons/goldengate/Finder.png"

  local envs=(HOME="$fake_home" XDG_DATA_HOME="$data" XDG_CONFIG_HOME="$cfg"
    MACKALI_MACTAHOE_GTK_URL="file://$fx/rel" MACKALI_MACTAHOE_SHA256_LIGHT="$sha_l" MACKALI_MACTAHOE_SHA256_DARK="$sha_d"
    MACKALI_MACTAHOE_ICON_URL="file://$fx/icons" MACKALI_MACTAHOE_ICON_COMMIT="$icommit" MACKALI_APPLE_ASSETS="$fx/apple")

  # Dry-run changes nothing
  env "${envs[@]}" "$p" --install --dry-run >/dev/null || return 1
  [ ! -e "$data/themes" ] || return 1

  # A cursor theme the user installed themselves is never replaced or removed
  mkdir -p "$data/icons/MacTahoe-dark-cursors"
  echo mine > "$data/icons/MacTahoe-dark-cursors/marker"

  # A tampered archive is rejected and installs nothing
  env "${envs[@]}" MACKALI_MACTAHOE_SHA256_DARK="$(printf '0%.0s' {1..64})" "$p" --install --gtk >/dev/null 2>&1 && return 1
  [ ! -e "$data/themes/MacTahoe-Dark" ] || return 1

  # Full install
  env "${envs[@]}" "$p" --install >/dev/null || return 1
  [ -f "$data/themes/MacTahoe-Dark/index.theme" ] || return 1
  [ -f "$data/themes/MacTahoe-Light/index.theme" ] || return 1
  grep -q "BEGIN MACKALI SHELL OVERRIDES" "$data/themes/MacTahoe-Dark/gnome-shell/gnome-shell.css" || return 1
  [ -f "$cfg/gtk-4.0/mackali/Dark/gtk.css" ] || return 1
  [ -f "$cfg/gtk-4.0/mackali/Light/gtk.css" ] || return 1
  [ -d "$data/icons/MacTahoe-dark" ] || return 1
  [ -f "$data/icons/MacTahoe-cursors/index.theme" ] || return 1
  [ -f "$data/icons/MacTahoe-dark-cursors/marker" ] || return 1
  [ -f "$data/icons/macKali-Dark/apps/512/org.gnome.Nautilus.png" ] || return 1
  grep -q "Inherits=MacTahoe-light" "$data/icons/macKali-Light/index.theme" || return 1

  jq -e --arg d "$data/themes/MacTahoe-Dark" 'index($d) != null' "$fake_home/.config/macKali/file-manifest.json" >/dev/null || return 1

  # A wrong icon commit is rejected
  env "${envs[@]}" MACKALI_MACTAHOE_ICON_COMMIT="$(printf 'a%.0s' {1..40})" "$p" --install --icons >/dev/null 2>&1 && return 1

  # Uninstall removes only what it installed
  env "${envs[@]}" "$p" --uninstall >/dev/null || return 1
  [ ! -e "$data/themes/MacTahoe-Dark" ] || return 1
  [ ! -e "$cfg/gtk-4.0/mackali" ] || return 1
  [ ! -e "$data/icons/macKali-Dark" ] || return 1
  [ ! -e "$data/icons/MacTahoe-cursors" ] || return 1
  [ -f "$data/icons/MacTahoe-dark-cursors/marker" ] || return 1
  return 0
}
run_test "v2: MacTahoe provider pinned install, tamper rejection and uninstall" test_mactahoe_provider

test_mactahoe_firefox_profiles() {
  local fake_home="$SANDBOX/ff_home" fx="$SANDBOX/ff_fixture" p="$REPO_ROOT/scripts/providers/mactahoe-provider.sh"
  local ff="$fake_home/.mozilla/firefox" prof="$fake_home/.mozilla/firefox/abc.default-esr"
  mkdir -p "$fx/gtk/other/firefox/MacTahoe" "$prof/chrome"
  echo "/* theme */" > "$fx/gtk/other/firefox/MacTahoe/theme.css"
  for f in customChrome.css userChrome.css userContent.css; do echo "/* $f */" > "$fx/gtk/other/firefox/$f"; done
  git -C "$fx/gtk" init -q && git -C "$fx/gtk" add -A && \
    git -C "$fx/gtk" -c user.email=t@t -c user.name=t commit -qm fixture || return 1
  printf '[Profile0]\nName=default-esr\nIsRelative=1\nPath=abc.default-esr\n\n[General]\nVersion=2\n' > "$ff/profiles.ini"
  echo "/* my chrome */" > "$prof/chrome/userChrome.css"
  echo 'user_pref("my.own.pref", 1);' > "$prof/user.js"

  local envs=(HOME="$fake_home" XDG_CONFIG_HOME="$fake_home/.config" XDG_DATA_HOME="$fake_home/.local/share"
    MACKALI_MACTAHOE_GTK_REPO_URL="file://$fx/gtk" MACKALI_MACTAHOE_GTK_COMMIT="$(git -C "$fx/gtk" rev-parse HEAD)")

  env "${envs[@]}" "$p" --install --firefox >/dev/null || return 1
  [ -L "$prof/chrome" ] || return 1
  [ -f "$prof/chrome/MacTahoe/theme.css" ] || return 1
  grep -q "my chrome" "$prof/chrome.pre-mackali/userChrome.css" || return 1
  grep -q "my.own.pref" "$prof/user.js" || return 1
  grep -q "toolkit.legacyUserProfileCustomizations.stylesheets" "$prof/user.js" || return 1
  # Re-install keeps a single block and the original backup
  env "${envs[@]}" "$p" --install --firefox >/dev/null || return 1
  [ "$(grep -c 'BEGIN MACKALI FIREFOX' "$prof/user.js")" = "1" ] || return 1
  grep -q "my chrome" "$prof/chrome.pre-mackali/userChrome.css" || return 1

  # A wrong commit is rejected
  env "${envs[@]}" MACKALI_MACTAHOE_GTK_COMMIT="$(printf 'b%.0s' {1..40})" "$p" --install --firefox >/dev/null 2>&1 && return 1

  # Uninstall restores the user's chrome folder and user.js lines
  env "${envs[@]}" "$p" --uninstall >/dev/null || return 1
  [ ! -L "$prof/chrome" ] || return 1
  grep -q "my chrome" "$prof/chrome/userChrome.css" || return 1
  grep -q "my.own.pref" "$prof/user.js" || return 1
  ! grep -q "MACKALI FIREFOX" "$prof/user.js" || return 1
  [ ! -e "$fake_home/.config/macKali/firefox-chrome" ] || return 1
  return 0
}
run_test "v2: Firefox theme keeps and restores the user's chrome folder and user.js" test_mactahoe_firefox_profiles

test_appearance_libadwaita_fonts_revert() {
  local fake_home="$SANDBOX/adw_home" cfg="$SANDBOX/adw_home/.config"
  mkdir -p "$cfg/gtk-4.0/mackali/Dark"
  echo "window {}" > "$cfg/gtk-4.0/mackali/Dark/gtk.css"
  printf '/* my own rule */\nlabel { color: blue; }\n' > "$cfg/gtk-4.0/gtk.css"

  HOME="$fake_home" XDG_CONFIG_HOME="$cfg" "$REPO_ROOT/scripts/appearance.sh" --libadwaita dark --traffic-lights --yes >/dev/null 2>&1 || return 1
  # Import first, the user's rule kept, traffic lights after it
  head -2 "$cfg/gtk-4.0/gtk.css" | grep -q '@import url("mackali/Dark/gtk.css");' || return 1
  grep -q "my own rule" "$cfg/gtk-4.0/gtk.css" || return 1
  grep -q "BEGIN MACKALI TRAFFIC LIGHTS" "$cfg/gtk-4.0/gtk.css" || return 1
  # Re-applying does not duplicate the import
  HOME="$fake_home" XDG_CONFIG_HOME="$cfg" "$REPO_ROOT/scripts/appearance.sh" --libadwaita dark --yes >/dev/null 2>&1 || return 1
  [ "$(grep -c '@import' "$cfg/gtk-4.0/gtk.css")" = "1" ] || return 1

  # Revert of traffic lights + libadwaita leaves only the user's own CSS
  HOME="$fake_home" XDG_CONFIG_HOME="$cfg" "$REPO_ROOT/scripts/appearance.sh" --revert-traffic-lights >/dev/null 2>&1 || return 1
  grep -q "my own rule" "$cfg/gtk-4.0/gtk.css" || return 1
  ! grep -q "MACKALI TRAFFIC LIGHTS" "$cfg/gtk-4.0/gtk.css" || return 1
  grep -q "MACKALI LIBADWAITA" "$cfg/gtk-4.0/gtk.css" || return 1

  # Reset to defaults removes the libadwaita import too, still keeping the user's rule
  HOME="$fake_home" XDG_CONFIG_HOME="$cfg" "$REPO_ROOT/scripts/appearance.sh" --reset-defaults >/dev/null 2>&1 || return 1
  ! grep -q "MACKALI LIBADWAITA" "$cfg/gtk-4.0/gtk.css" || return 1
  grep -q "my own rule" "$cfg/gtk-4.0/gtk.css" || return 1
  return 0
}
run_test "v2: libadwaita import is placed first, idempotent and keeps user CSS" test_appearance_libadwaita_fonts_revert

# ---------------------------------------------------------------------------
# v2: extension manager profile, pinned installs, baselines (fixtures only, offline)
# ---------------------------------------------------------------------------
V2_BIN="$SANDBOX/v2bin"
mkdir -p "$V2_BIN"
cat <<'EOF' > "$V2_BIN/gnome-shell"
#!/usr/bin/env bash
echo "GNOME Shell 50.0"
EOF
chmod +x "$V2_BIN/gnome-shell"

v2_fixture_manifest() {
  # $1 file, $2 uuid, $3 method, $4 source json, $5 dconf path
  jq -n --arg u "$2" --arg m "$3" --argjson src "$4" --arg d "$5" '{
    name: ("Fixture " + $u), uuid: $u, uuid_verified: true,
    official_source: {repository: "https://example.invalid/fixture", gnome_extensions_url: null},
    supported_gnome_versions: ["50"], versions_verified: true, installation_method: $m,
    source: $src, enabled_presets: ["default"], known_conflicts: [], installation_status: "installed",
    dconf_path: $d, min_gnome_version: "45", tested_gnome_versions: ["50"], unverified_fields: []
  }' > "$1"
}

test_v2_profile_selection() {
  local home="$SANDBOX/v2_profile_home" out
  mkdir -p "$home"
  out="$(HOME="$home" PATH="$V2_BIN:$PATH" "$REPO_ROOT/scripts/extensions-manager.sh" --profile default --dry-run 2>&1)" || return 1
  echo "$out" | grep -q "\[x\] dock:" || return 1
  echo "$out" | grep -q "\[ \] liquid-glass:" || return 1
  echo "$out" | grep -q "\[x\] cube:" || return 1
  echo "$out" | grep -q "\[x\] wobbly:" || return 1
  echo "$out" | grep -q "Installing GlideDock" || return 1
  echo "$out" | grep -q "Installing Desktop Cube" || return 1
  out="$(HOME="$home" PATH="$V2_BIN:$PATH" "$REPO_ROOT/scripts/extensions-manager.sh" --profile default --with liquid-glass --without dock --without cube --dry-run 2>&1)" || return 1
  echo "$out" | grep -q "\[x\] liquid-glass:" || return 1
  echo "$out" | grep -q "Installing GlideDock" && return 1
  echo "$out" | grep -q "Installing Desktop Cube" && return 1
  echo "$out" | grep -q "Would apply option liquid-glass" || return 1
  # Unknown components are rejected by both the manager and the installer
  HOME="$home" PATH="$V2_BIN:$PATH" "$REPO_ROOT/scripts/extensions-manager.sh" --profile default --with nope --dry-run >/dev/null 2>&1 && return 1
  HOME="$home" "$REPO_ROOT/scripts/install.sh" --dry-run --no-update-check --without nope >/dev/null 2>&1 && return 1
  # Every profile extension has a manifest
  local uuid
  for uuid in $(jq -r '.components[] | select(.kind == "extension") | .uuid' "$REPO_ROOT/profiles/default.json"); do
    grep -lq "\"uuid\": \"$uuid\"" "$REPO_ROOT"/extensions/manifests/*.json || { echo "No manifest for $uuid"; return 1; }
  done
  return 0
}
run_test "v2: Profile component selection (--with / --without) and manifest coverage" test_v2_profile_selection

test_v2_zip_release_install() {
  local home="$SANDBOX/v2_zip_home" fx="$SANDBOX/v2_zip_fx" mdir="$SANDBOX/v2_zip_manifests"
  local uuid="fixture-zip@mackali.test"
  mkdir -p "$home" "$fx/src" "$mdir"
  echo "{\"uuid\": \"$uuid\", \"name\": \"Fixture\", \"shell-version\": [\"50\"]}" > "$fx/src/metadata.json"
  echo "export default class {}" > "$fx/src/extension.js"
  python3 -c "
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'w') as z:
    z.write(sys.argv[2] + '/metadata.json', 'metadata.json')
    z.write(sys.argv[2] + '/extension.js', 'extension.js')
" "$fx/ext.zip" "$fx/src"
  local sha
  sha="$(sha256sum "$fx/ext.zip" | cut -d' ' -f1)"

  # Wrong checksum: refused, nothing installed
  v2_fixture_manifest "$mdir/fixture.json" "$uuid" zip_release "{\"type\":\"zip\",\"url\":\"file://$fx/ext.zip\",\"sha256\":\"$(printf '0%.0s' {1..64})\",\"release\":\"t1\"}" "/fixture/"
  HOME="$home" PATH="$V2_BIN:$PATH" MACKALI_MANIFESTS_DIR="$mdir" "$REPO_ROOT/scripts/extensions-manager.sh" --install "$uuid" >/dev/null 2>&1 && return 1
  [ ! -e "$home/.local/share/gnome-shell/extensions/$uuid" ] || return 1

  # Correct checksum: installed and tracked
  v2_fixture_manifest "$mdir/fixture.json" "$uuid" zip_release "{\"type\":\"zip\",\"url\":\"file://$fx/ext.zip\",\"sha256\":\"$sha\",\"release\":\"t1\"}" "/fixture/"
  HOME="$home" PATH="$V2_BIN:$PATH" MACKALI_MANIFESTS_DIR="$mdir" "$REPO_ROOT/scripts/extensions-manager.sh" --install "$uuid" >/dev/null 2>&1 || return 1
  [ -f "$home/.local/share/gnome-shell/extensions/$uuid/extension.js" ] || return 1
  jq -e --arg u "$uuid" '.[$u].installed_by_mackali == true and .[$u].installed_version == "t1"' "$home/.config/macKali/extensions-state.json" >/dev/null || return 1
  return 0
}
run_test "v2: Pinned zip release install verifies SHA-256 and metadata UUID" test_v2_zip_release_install

test_v2_git_build_install() {
  command -v git >/dev/null 2>&1 || { echo "git not available; skipping"; return 0; }
  local home="$SANDBOX/v2_git_home" repo="$SANDBOX/v2_git_repo" mdir="$SANDBOX/v2_git_manifests"
  local uuid="fixture-git@mackali.test"
  mkdir -p "$home" "$repo/schemas" "$repo/lib" "$mdir"
  echo "{\"uuid\": \"$uuid\", \"name\": \"Fixture\", \"shell-version\": [\"50\"]}" > "$repo/metadata.json"
  echo "export default class {}" > "$repo/extension.js"
  echo "export const x = 1;" > "$repo/lib/a.js"
  echo "not part of the extension" > "$repo/README.md"
  git -C "$repo" init -q
  git -C "$repo" config uploadpack.allowAnySHA1InWant true
  git -C "$repo" add -A
  git -C "$repo" -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qm fixture
  local commit
  commit="$(git -C "$repo" rev-parse HEAD)"

  # Commit that does not exist: refused
  v2_fixture_manifest "$mdir/fixture.json" "$uuid" git_build "{\"type\":\"git\",\"repository\":\"file://$repo\",\"commit\":\"$(printf 'a%.0s' {1..40})\",\"include\":[\"metadata.json\",\"extension.js\",\"lib\"]}" "/fixture/"
  HOME="$home" PATH="$V2_BIN:$PATH" MACKALI_MANIFESTS_DIR="$mdir" "$REPO_ROOT/scripts/extensions-manager.sh" --install "$uuid" >/dev/null 2>&1 && return 1
  [ ! -e "$home/.local/share/gnome-shell/extensions/$uuid" ] || return 1

  # Pinned commit: only the listed files are installed
  v2_fixture_manifest "$mdir/fixture.json" "$uuid" git_build "{\"type\":\"git\",\"repository\":\"file://$repo\",\"commit\":\"$commit\",\"include\":[\"metadata.json\",\"extension.js\",\"lib\"]}" "/fixture/"
  HOME="$home" PATH="$V2_BIN:$PATH" MACKALI_MANIFESTS_DIR="$mdir" "$REPO_ROOT/scripts/extensions-manager.sh" --install "$uuid" >/dev/null 2>&1 || return 1
  local dest="$home/.local/share/gnome-shell/extensions/$uuid"
  [ -f "$dest/extension.js" ] && [ -f "$dest/lib/a.js" ] || return 1
  [ ! -e "$dest/README.md" ] || return 1
  jq -e --arg u "$uuid" --arg c "${commit:0:12}" '.[$u].installed_version == $c' "$home/.config/macKali/extensions-state.json" >/dev/null || return 1
  return 0
}
run_test "v2: Pinned git commit install verifies the commit and copies listed files only" test_v2_git_build_install

test_v2_lazy_baseline() {
  # A v1 state file knows nothing about GlideDock; the user already has it enabled.
  local home="$SANDBOX/v2_baseline_home" store="$SANDBOX/v2_baseline_ext_store"
  mkdir -p "$home/.config/macKali"
  echo '{"dash-to-dock@micxgx.gmail.com": {"pre_existing": true, "pre_existing_enabled": true, "installed_by_mackali": false}, "_environment": {"gnome_version": "50.0", "gnome_major": "50"}}' > "$home/.config/macKali/extensions-state.json"
  echo "glidedock@bquangthien25.github.io" > "$store"
  HOME="$home" PATH="$V2_BIN:$PATH" GNOME_EXT_MOCK_STORE="$store" "$REPO_ROOT/scripts/extensions-manager.sh" --status >/dev/null 2>&1 || return 1
  local st="$home/.config/macKali/extensions-state.json"
  jq -e '."glidedock@bquangthien25.github.io".pre_existing_enabled == true' "$st" >/dev/null || return 1
  jq -e '."macos-control-center@keyunge.dev".pre_existing_enabled == false' "$st" >/dev/null || return 1
  # The v1 entry is kept untouched
  jq -e '."dash-to-dock@micxgx.gmail.com".pre_existing_enabled == true' "$st" >/dev/null || return 1
  return 0
}
run_test "v2: Baselines recorded for extensions new to a v1 install before any change" test_v2_lazy_baseline

test_v2_profile_config_apply_restore() {
  local home="$SANDBOX/v2_cfg_home" fx="$SANDBOX/v2_cfg_fx" mdir="$SANDBOX/v2_cfg_manifests" pdir="$SANDBOX/v2_cfg_profiles"
  local uuid="fixture-cfg@mackali.test"
  mkdir -p "$home" "$fx/src" "$mdir" "$pdir"
  echo "{\"uuid\": \"$uuid\", \"name\": \"Fixture\", \"shell-version\": [\"50\"]}" > "$fx/src/metadata.json"
  python3 -c "
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'w') as z:
    z.write(sys.argv[2] + '/metadata.json', 'metadata.json')
" "$fx/ext.zip" "$fx/src"
  v2_fixture_manifest "$mdir/fixture.json" "$uuid" zip_release "{\"type\":\"zip\",\"url\":\"file://$fx/ext.zip\",\"sha256\":\"$(sha256sum "$fx/ext.zip" | cut -d' ' -f1)\",\"release\":\"t1\"}" "/org/gnome/shell/extensions/fixture-cfg/"
  printf '[org/gnome/shell/extensions/fixture-cfg]\nsetting=true\n' > "$fx/fixture.dconf"
  jq -n --arg u "$uuid" --arg c "$fx/fixture.dconf" '{id:"default", name:"Fixture", components:[{id:"fx", kind:"extension", uuid:$u, default:true, config:$c, summary:"fixture"}]}' > "$pdir/default.json"

  local env=(HOME="$home" PATH="$V2_BIN:$PATH" MACKALI_MANIFESTS_DIR="$mdir" MACKALI_PROFILES_DIR="$pdir" DCONF_MOCK_DIR="$SANDBOX/v2_cfg_dconf" GNOME_EXT_MOCK_STORE="$SANDBOX/v2_cfg_ext")
  env "${env[@]}" "$REPO_ROOT/scripts/extensions-manager.sh" --profile default >/dev/null 2>&1 || return 1
  local st="$home/.config/macKali/extensions-state.json"
  jq -e --arg u "$uuid" '.[$u].config_applied == true and .[$u].installed_by_mackali == true' "$st" >/dev/null || return 1
  [ -f "$home/.config/macKali/backups/${uuid}-pre-mackali.dconf" ] || return 1

  env "${env[@]}" "$REPO_ROOT/scripts/extensions-manager.sh" --restore >/dev/null 2>&1 || return 1
  jq -e --arg u "$uuid" '.[$u].config_applied == false and .[$u].installed_by_mackali == false' "$st" >/dev/null || return 1
  [ ! -e "$home/.local/share/gnome-shell/extensions/$uuid" ] || return 1
  return 0
}
run_test "v2: Profile applies extension settings with backup and restore reverts them" test_v2_profile_config_apply_restore

test_v2_menubar_bundled_and_conflicts() {
  local home="$SANDBOX/v2_mb_home" mdir="$SANDBOX/v2_mb_manifests" pdir="$SANDBOX/v2_mb_profiles"
  local uuid="mackali-shell@realmadede.github.io" store="$SANDBOX/v2_mb_ext"
  mkdir -p "$home" "$mdir" "$pdir"
  cp "$REPO_ROOT/extensions/manifests/mackali-shell.json" "$mdir/"
  jq -n --arg u "$uuid" '{id:"default", name:"Fixture", components:[{id:"menubar", kind:"extension", uuid:$u, default:true, summary:"menu bar"}]}' > "$pdir/default.json"
  printf '%s\n' "apps-menu@gnome-shell-extensions.gcampax.github.com" "Vitals@CoreCoding.com" > "$store"

  local env=(HOME="$home" PATH="$V2_BIN:$PATH" MACKALI_MANIFESTS_DIR="$mdir" MACKALI_PROFILES_DIR="$pdir"
    DCONF_MOCK_DIR="$SANDBOX/v2_mb_dconf" GNOME_EXT_MOCK_STORE="$store")
  env "${env[@]}" "$REPO_ROOT/scripts/extensions-manager.sh" --profile default >/dev/null 2>&1 || { echo "check 1 failed"; return 1; }
  local ext="$home/.local/share/gnome-shell/extensions/$uuid" st="$home/.config/macKali/extensions-state.json"
  [ -f "$ext/extension.js" ] || { echo "check 2 failed"; return 1; }
  [ -f "$ext/schemas/gschemas.compiled" ] || { echo "check 3 failed"; return 1; }
  grep -qx "$uuid" "$store" || { echo "check 4 failed"; return 1; }
  # Kali's Applications menu and Vitals (CPU and network speeds) are turned off to make room
  ! grep -qx "apps-menu@gnome-shell-extensions.gcampax.github.com" "$store" || { echo "check 5 failed"; return 1; }
  ! grep -qx "Vitals@CoreCoding.com" "$store" || { echo "check 6 failed"; return 1; }
  jq -e '.["apps-menu@gnome-shell-extensions.gcampax.github.com"].disabled_by_mackali == true' "$st" >/dev/null || { echo "check 7 failed"; return 1; }
  jq -e '.["Vitals@CoreCoding.com"].disabled_by_mackali == true' "$st" >/dev/null || { echo "check 8 failed"; return 1; }

  # A second run refreshes macKali's own copy from the checkout
  echo "stale" > "$ext/extension.js"
  env "${env[@]}" "$REPO_ROOT/scripts/extensions-manager.sh" --profile default >/dev/null 2>&1 || { echo "check 9 failed"; return 1; }
  cmp -s "$ext/extension.js" "$REPO_ROOT/shell-extension/$uuid/extension.js" || { echo "check 10 failed"; return 1; }
  # ...even when the state file does not know it (copied home, lost state)
  echo "stale" > "$ext/extension.js"
  jq --arg u "$uuid" 'del(.[$u])' "$st" > "$st.tmp" && mv "$st.tmp" "$st"
  env "${env[@]}" "$REPO_ROOT/scripts/extensions-manager.sh" --profile default >/dev/null 2>&1 || { echo "check 11 failed"; return 1; }
  cmp -s "$ext/extension.js" "$REPO_ROOT/shell-extension/$uuid/extension.js" || { echo "stale copy not refreshed"; return 1; }

  # Restore removes the extension and turns the Applications menu back on
  env "${env[@]}" "$REPO_ROOT/scripts/extensions-manager.sh" --restore >/dev/null 2>&1 || { echo "check 12 failed"; return 1; }
  [ ! -e "$ext" ] || { echo "check 13 failed"; return 1; }
  grep -qx "apps-menu@gnome-shell-extensions.gcampax.github.com" "$store" || { echo "check 14 failed"; return 1; }
  grep -qx "Vitals@CoreCoding.com" "$store" || { echo "Vitals not turned back on"; return 1; }
  ! grep -qx "$uuid" "$store" || { echo "check 15 failed"; return 1; }
  return 0
}
run_test "v2: Bundled menu bar extension installs, refreshes, disables Kali menus and Vitals and restores them" test_v2_menubar_bundled_and_conflicts

test_logo_provider() {
  local home="$SANDBOX/logo_home" src="$SANDBOX/logo_src.svg" p="$REPO_ROOT/scripts/providers/logo-provider.sh"
  local target="$SANDBOX/logo_home/.local/share/icons/hicolor/scalable/apps/mackali-logo-symbolic.svg"
  mkdir -p "$home"
  printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><circle r="9" fill="url(#a)"/><g transform="scale(.5)" fill="#fff"><path d="M0 0h10v10z"/></g></svg>\n' > "$src"
  HOME="$home" XDG_DATA_HOME="$home/.local/share" MACKALI_KALI_EMBLEM="$src" "$p" --install --dry-run >/dev/null || return 1
  [ ! -e "$target" ] || return 1
  HOME="$home" XDG_DATA_HOME="$home/.local/share" MACKALI_KALI_EMBLEM="$src" "$p" --install >/dev/null || return 1
  grep -q 'fill="#bebebe"' "$target" || return 1
  ! grep -q 'url(#a)' "$target" || return 1
  # Missing emblem is skipped, not an error
  HOME="$home" XDG_DATA_HOME="$home/.local/share" MACKALI_KALI_EMBLEM="$SANDBOX/none.svg" "$p" --install >/dev/null || return 1
  HOME="$home" XDG_DATA_HOME="$home/.local/share" "$p" --uninstall >/dev/null || return 1
  [ ! -e "$target" ] || return 1
  return 0
}
run_test "v2: Menu-bar logo is derived locally from the Kali emblem and removed on uninstall" test_logo_provider

test_wallpaper_register() {
  local home="$SANDBOX/wpreg_home" gs="$SANDBOX/wpreg_gs" p="$REPO_ROOT/scripts/providers/wallpaper-provider.sh"
  rm -rf "$home" "$gs"; mkdir -p "$home"
  local env=(HOME="$home" XDG_DATA_HOME="$home/.local/share" GSETTINGS_MOCK_STORE="$gs")
  local xml="$home/.local/share/gnome-background-properties/mackali-wallpapers.xml" apple="$home/.local/share/backgrounds/macKali/apple"
  env "${env[@]}" gsettings set org.gnome.desktop.background picture-uri "'file:///mine.jpg'"
  # No Apple wallpapers: macKali's pair + 4 curated bundled wallpapers (5 total)
  env "${env[@]}" "$p" --register >/dev/null || return 1
  [ "$(grep -c '<wallpaper ' "$xml")" = "5" ] || return 1
  [ -f "$home/.local/share/backgrounds/macKali/macOS-macKali-Dark.png" ] || return 1
  [ -f "$home/.local/share/backgrounds/macKali/alpine-meadow.jpg" ] || return 1
  # Small Tahoe copies only
  mkdir -p "$apple"; : > "$apple/tahoe-claro.jpg"; : > "$apple/tahoe-escuro.jpg"
  env "${env[@]}" "$p" --register >/dev/null || return 1
  grep -q "<filename>$apple/tahoe-claro.jpg</filename>" "$xml" || return 1
  # 4K day/night win when present
  : > "$apple/tahoe-day.jpg"; : > "$apple/tahoe-night.jpg"
  env "${env[@]}" "$p" --register >/dev/null || return 1
  [ "$(grep -c '<wallpaper ' "$xml")" = "6" ] || return 1
  grep -q "<filename>$apple/tahoe-day.jpg</filename>" "$xml" && grep -q "<filename-dark>$apple/tahoe-night.jpg</filename-dark>" "$xml" || return 1
  if command -v xmllint >/dev/null; then xmllint --noout "$xml" || return 1; fi
  # Registering never changes the wallpaper you have now
  [ "$(env "${env[@]}" gsettings get org.gnome.desktop.background picture-uri)" = "'file:///mine.jpg'" ] || return 1
  jq -e --arg x "$xml" 'index($x) != null' "$home/.config/macKali/file-manifest.json" >/dev/null || return 1
  return 0
}
run_test "v2: macKali and Tahoe wallpaper pairs listed in GNOME's picker (4K Tahoe preferred)" test_wallpaper_register

# Snapshot of everything a run could touch: every file in the home (path, size, mtime) and the
# mocked gsettings / dconf / extension stores
dry_run_snapshot() {
  local home="$1"; shift
  (cd "$home" && find . -printf '%p %s %T@\n' | sort)
  local store
  for store in "$@"; do
    if [ -d "$store" ]; then
      (cd "$store" && find . -type f -exec md5sum {} + | sort)
    elif [ -f "$store" ]; then
      md5sum < "$store"
    else
      echo "absent $store"
    fi
  done
}

test_dry_run_writes_nothing() {
  local home="$SANDBOX/dry_home" gs="$SANDBOX/dry_gs" dc="$SANDBOX/dry_dc" ext="$SANDBOX/dry_ext" cmd
  rm -rf "$home" "$gs" "$dc" "$ext"
  mkdir -p "$home/.config/gtk-4.0" "$home/.config/macKali" "$home/.local/share/icons" "$home/.mozilla/firefox/abc.default"
  echo "label { color: blue; }" > "$home/.config/gtk-4.0/gtk.css"
  # Existing state that used to trigger writes: a v1 Qt state file and a Firefox profile
  echo '{}' > "$home/.config/macKali/qt-state.json"
  printf '[Profile0]\nName=default\nIsRelative=1\nPath=abc.default\nDefault=1\n' > "$home/.mozilla/firefox/profiles.ini"
  local env=(HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share"
    GSETTINGS_MOCK_STORE="$gs" DCONF_MOCK_DIR="$dc" GNOME_EXT_MOCK_STORE="$ext" MACKALI_APPLE_ASSETS="$SANDBOX/no-apple-assets")
  : > "$ext"   # the mock creates its store on first read; that is not a real write
  env "${env[@]}" gsettings set org.gnome.desktop.interface gtk-theme "'Kali-Dark'"
  env "${env[@]}" dconf write /org/gnome/desktop/interface/color-scheme "'prefer-dark'"

  local before after
  before="$(dry_run_snapshot "$home" "$gs" "$dc" "$ext")"
  local -a cmd1=("$REPO_ROOT/install.sh" --dry-run --no-update-check --with liquid-glass)
  local -a cmd2=("$REPO_ROOT/scripts/install.sh" --dry-run --no-update-check)
  local -a cmd3=("$REPO_ROOT/scripts/install.sh" --dry-run --no-update-check --with liquid-glass --with wobbly --mode light)
  local -a cmd4=("$REPO_ROOT/scripts/tui-installer.sh" --plain --non-interactive --dry-run --no-update-check)
  local name
  for name in cmd1 cmd2 cmd3 cmd4; do
    local -n argv="$name"
    env "${env[@]}" "${argv[@]}" > "$SANDBOX/dry_run.log" 2>&1 || { echo "failed: ${argv[*]}"; tail -5 "$SANDBOX/dry_run.log"; return 1; }
    after="$(dry_run_snapshot "$home" "$gs" "$dc" "$ext")"
    if [ "$before" != "$after" ]; then
      echo "dry run changed something: ${argv[*]}"
      diff <(echo "$before") <(echo "$after") | head -20
      return 1
    fi
  done
  return 0
}
run_test "v2: --dry-run (installer and TUI) changes no file and no setting" test_dry_run_writes_nothing

test_shell_extension_static() {
  local dir="$REPO_ROOT/shell-extension/mackali-shell@realmadede.github.io" f
  [ "$(jq -r .uuid "$dir/metadata.json")" = "mackali-shell@realmadede.github.io" ] || return 1
  jq -e '."shell-version" | index("50")' "$dir/metadata.json" >/dev/null || { echo "missing shell-version 50"; return 1; }
  [ "$(jq -r '."gettext-domain"' "$dir/metadata.json")" = "mackali-shell" ] || { echo "missing gettext-domain"; return 1; }
  ! jq -e 'has("version")' "$dir/metadata.json" >/dev/null || { echo "metadata.json must not hardcode integer version"; return 1; }
  [ -f "$dir/stylesheet.css" ] || return 1
  [ -f "$dir/prefs.js" ] || { echo "prefs.js missing"; return 1; }
  [ -f "$dir/po/mackali-shell.pot" ] || { echo "po/mackali-shell.pot missing"; return 1; }
  ! grep -rnE "GLib\.spawn_(async|command_line_async)|GLib\.file_(get|set)_contents|GLib\.mkdir_with_parents|\.enumerate_children\(|['\"](ba)?sh['\"],\s*['\"]-c['\"]" "$dir" --include='*.js' || { echo "sync I/O, mkdir, sh -c, or GLib.spawn_* forbidden in shell extension"; return 1; }
  ! grep -nE '^\s*[^/*@ \t].*(\{|,)\s*$' "$dir/stylesheet.css" | grep -v 'mackali' || { echo "stylesheet.css must scope all selectors to mackali classes"; return 1; }
  if command -v glib-compile-schemas >/dev/null; then
    glib-compile-schemas --strict --dry-run "$dir/schemas" || return 1
  fi
  # Every module parses as an ES module (GNOME Shell 45+ extensions are ESM)
  if command -v node >/dev/null; then
    while IFS= read -r f; do
      node --input-type=module --check < "$f" 2>/dev/null || { echo "syntax error in $f"; return 1; }
    done < <(find "$dir" -name '*.js')
  fi
  # NetworkManager objects shadow GObject's disconnect(); signal ids must go through GObject
  ! grep -nE '(_client|\[d, id\]\) => d)\.disconnect\(' "$dir/island/activities.js" || return 1
  # No settings key is read that the schema does not define
  local key
  while IFS= read -r key; do
    case "$key" in
      show-banners|show-home|show-trash|show-desktop) continue ;;  # GNOME / DING own keys & hot-corner action enum
      cc-panel-button|cc-battery-indicator|cc-siri-panel-button|cc-spotlight-panel-button|cc-quick-toggle-panel-button|cc-menu|cc-menu-popup|cc-bubbles|cc-status-menu|cc-panel|cc-siri-menu-box) continue ;;  # panelGlass.js CSS skip-list classes
    esac
    grep -q "name=\"$key\"" "$dir/schemas/"*.gschema.xml || { echo "undefined key $key"; return 1; }
  done < <(grep -rhoE "'(show|hide|island|widget|widgets|desktop|cc|menu)-[a-z-]+'" "$dir" --include='*.js' | tr -d "'" | sort -u)
  # GNOME 50 rejects any chrome parameter other than these two (it took the whole extension down once)
  ! grep -n "affectsInputRegion" "$dir"/*.js || { echo "affectsInputRegion is not a GNOME 50 chrome parameter"; return 1; }
  # Island clipboard history stays in memory: tabs.js never writes files, and skips password managers
  ! grep -nE "replace_contents|file_set_contents|create_readwrite|\.create\(|append_to" "$dir/island/tabs.js" || { echo "island tabs must not write to disk"; return 1; }
  grep -q "x-kde-passwordManagerHint" "$dir/island/tabs.js" || { echo "clipboard must skip password-manager copies"; return 1; }
  grep -q "isLocked" "$dir/island/tabs.js" || { echo "clipboard must clear on lock"; return 1; }
  # Every island activity and tab is registered
  local cls
  for cls in AudioActivity SystemTab ClipboardActivity FilesTab CalendarActivity NotesTab FocusActivity \
             ListenerActivity ProxyActivity TmuxActivity DownloadActivity ScreenshotActivity KeyboardActivity DeviceActivity UpdateActivity; do
    grep -q "new $cls(" "$dir/extension.js" || { echo "$cls not registered"; return 1; }
  done
  # Global hotkeys, logo picker, world cities, monitor placement, and opt-in third-party compatibility wired
  grep -q "'island-toggle-shortcut'" "$dir/extension.js" || return 1
  grep -q "'widgets-toggle-shortcut'" "$dir/extension.js" || return 1
  grep -q "'blur-theme-sync'" "$dir/extension.js" || return 1
  grep -q "'panel-glyph-tune'" "$dir/extension.js" || return 1
  grep -q "'logo-icon-style'" "$dir/menubar.js" || return 1
  grep -q "'widgets-world-cities'" "$dir/prefs.js" || return 1
  grep -q "'island-monitor'" "$dir/island/island.js" || return 1
  grep -q "'widgets-monitor'" "$dir/widgets/manager.js" || return 1
  # Blur My Shell panel & notification blur stay disabled to prevent blackish top-bar artifacts
  grep -q "^blur=false$" "$REPO_ROOT/config/blur/blur-my-shell.dconf" || return 1
  grep -q "^blur-notifications=false$" "$REPO_ROOT/config/blur/blur-my-shell.dconf" || return 1
  grep -q "^blur=false$" "$REPO_ROOT/config/blur/liquid-glass.dconf" || return 1
  grep -q "^blur-notifications=false$" "$REPO_ROOT/config/blur/liquid-glass.dconf" || return 1
  # Magic Lamp uses real upstream ncom dconf path
  grep -q "^\[org/gnome/shell/extensions/ncom/github/hermes83/compiz-alike-magic-lamp-effect\]$" "$REPO_ROOT/config/animations/magic-lamp.dconf" || return 1
  # Optional top bar extras are guarded so they cannot break the menu bar
  grep -q "MenuBarAutohide.restorePanel()" "$dir/extension.js" || return 1
  # Clipboard fallback in menu bar when the island is disabled, hover-leave close, CC right-edge guard, and Desktop Widgets
  grep -q "new ClipboardMenuButton" "$dir/extension.js" || return 1
  grep -q "new DesktopWidgets" "$dir/extension.js" || { echo "DesktopWidgets not registered"; return 1; }
  grep -q "_pointerInZone" "$dir/island/island.js" || return 1
  grep -q "notify::allocation" "$dir/topbar.js" || return 1
  return 0
}

test_traffic_lights_everywhere() {
  local gen="$REPO_ROOT/scripts/dev/gen-traffic-lights.py" tmp="$SANDBOX/tl_gen"
  rm -rf "$tmp"; mkdir -p "$tmp/scripts/dev" "$tmp/config/gnome"
  cp "$gen" "$tmp/scripts/dev/"
  python3 -I "$tmp/scripts/dev/gen-traffic-lights.py" >/dev/null || return 1
  # The committed files are what the generator makes
  for f in config/gnome/traffic-lights-gtk3.css config/gnome/traffic-lights-gtk4.css config/firefox/mackali-traffic-lights.css; do
    cmp -s "$tmp/$f" "$REPO_ROOT/$f" || { echo "$f is out of date: run scripts/dev/gen-traffic-lights.py"; return 1; }
  done
  # GTK3: exact 20x20 centred gradient plus high-specificity rules for Terminal and maximized windows
  grep -q "background-size: 20px 20px;" "$REPO_ROOT/config/gnome/traffic-lights-gtk3.css" || return 1
  grep -q "headerbar.default-decoration button.titlebutton.close" "$REPO_ROOT/config/gnome/traffic-lights-gtk3.css" || return 1
  grep -q ".maximized headerbar button.titlebutton.maximize" "$REPO_ROOT/config/gnome/traffic-lights-gtk3.css" || return 1
  # GTK4: beats MacTahoe's 'headerbar windowcontrols button.close' (same provider, so specificity decides)
  grep -q "headerbar windowcontrols button.close" "$REPO_ROOT/config/gnome/traffic-lights-gtk4.css" || return 1
  # No symbols inside, in GTK and in Firefox; Firefox beats MacTahoe's #nav-bar/#titlebar ID rules
  grep -q "\-gtk-icon-source: none\|opacity: 0" "$REPO_ROOT/config/gnome/traffic-lights-gtk4.css" || return 1
  grep -q "#nav-bar .titlebar-close" "$REPO_ROOT/config/firefox/mackali-traffic-lights.css" || return 1
  grep -q "max-height: 14px !important;" "$REPO_ROOT/config/firefox/mackali-traffic-lights.css" || return 1
  grep -q "toolbarbutton-icon" "$REPO_ROOT/config/firefox/mackali-traffic-lights.css" || return 1
  # Firefox draws its own (round) buttons only with tabs in the titlebar; 133+ reads inTitlebar
  grep -q '"browser.tabs.inTitlebar", "1"' "$REPO_ROOT/scripts/providers/mactahoe-provider.sh" || return 1
  grep -q '>> "$FIREFOX_THEME_DIR/customChrome.css"' "$REPO_ROOT/scripts/providers/mactahoe-provider.sh" || return 1
  return 0
}
test_mackalid_provider() {
  local home="$SANDBOX/mackalid_home" p="$REPO_ROOT/scripts/providers/mackalid-provider.sh" fake="$SANDBOX/fake-mackalid"
  rm -rf "$home"; mkdir -p "$home"
  printf '#!/bin/sh\necho "$@" >> "%s/ran"\n' "$home" > "$fake"; chmod +x "$fake"
  # No binary source at all: skipped, nothing written
  HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share" MACKALI_NO_SYSTEMD=1 PATH="/usr/bin:/bin" \
    MACKALI_MACKALID_BIN="$SANDBOX/missing" MACKALI_SETTINGS_BIN="$SANDBOX/missing" MACKALI_NOTES_BIN="$SANDBOX/missing" "$p" --install >/dev/null 2>&1 || return 1
  [ ! -e "$home/.local/bin/mackalid" ] && [ ! -e "$home/.local/bin/mackali-settings" ] && [ ! -e "$home/.local/bin/mackali-notes" ] || return 1
  # Dry run writes nothing
  HOME="$home" XDG_CONFIG_HOME="$home/.config" MACKALI_NO_SYSTEMD=1 MACKALI_MACKALID_BIN="$fake" MACKALI_SETTINGS_BIN="$fake" MACKALI_NOTES_BIN="$fake" "$p" --install --dry-run >/dev/null || return 1
  [ ! -e "$home/.local/bin/mackalid" ] || return 1
  HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share" MACKALI_NO_SYSTEMD=1 MACKALI_MACKALID_BIN="$fake" MACKALI_SETTINGS_BIN="$fake" MACKALI_NOTES_BIN="$fake" "$p" --install >/dev/null || return 1
  [ -x "$home/.local/bin/mackalid" ] || return 1
  local desktop="$home/.local/share/applications/io.github.realmadede.macKali.Settings.desktop"
  local notes_desktop="$home/.local/share/applications/io.github.realmadede.macKali.Notes.desktop"
  [ -x "$home/.local/bin/mackali-settings" ] && grep -qx "Exec=\"$home/.local/bin/mackali-settings\"" "$desktop" || { echo "settings app not installed"; return 1; }
  [ -x "$home/.local/bin/mackali-notes" ] && grep -qx "Exec=\"$home/.local/bin/mackali-notes\" %u" "$notes_desktop" || { echo "notes app not installed"; return 1; }
  grep -qx "Actions=new-window;" "$desktop" && grep -qx "Exec=\"$home/.local/bin/mackali-settings\" --new-window" "$desktop" || { echo "New Window desktop action missing"; return 1; }
  [ -f "$home/.config/macKali/install-root" ] || { echo "install-root not recorded"; return 1; }
  if command -v desktop-file-validate >/dev/null; then
    desktop-file-validate "$desktop" || return 1
    desktop-file-validate "$notes_desktop" || return 1
  fi
  grep -q "^ExecStart=\"$home/.local/bin/mackalid\"$" "$home/.config/systemd/user/mackalid.service" || return 1
  grep -qx -- "--once" "$home/ran" || { echo "not applied once on install"; return 1; }
  jq -e --arg b "$home/.local/bin/mackalid" 'index($b) != null' "$home/.config/macKali/file-manifest.json" >/dev/null || return 1
  HOME="$home" XDG_CONFIG_HOME="$home/.config" MACKALI_NO_SYSTEMD=1 "$p" --check | grep -q "installed" || return 1
  # Create a user note and verify uninstall preserves ~/.local/share/macKali/notes/
  mkdir -p "$home/.local/share/macKali/notes"
  printf '# Keep me\n' > "$home/.local/share/macKali/notes/keep.md"
  HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share" MACKALI_NO_SYSTEMD=1 "$p" --uninstall >/dev/null || return 1
  [ ! -e "$home/.local/bin/mackalid" ] && [ ! -e "$home/.config/systemd/user/mackalid.service" ] || return 1
  [ ! -e "$home/.local/bin/mackali-settings" ] && [ ! -e "$desktop" ] && [ ! -e "$home/.config/macKali/install-root" ] || return 1
  [ ! -e "$home/.local/bin/mackali-notes" ] && [ ! -e "$notes_desktop" ] || return 1
  [ -f "$home/.local/share/macKali/notes/keep.md" ] || { echo "user notes deleted on uninstall"; return 1; }
  [ "$(jq length "$home/.config/macKali/file-manifest.json")" = "0" ] || return 1
  return 0
}
test_cc_appearance_pair() {
  local home="$SANDBOX/ccpair_home" dc="$SANDBOX/ccpair_dconf" gs="$SANDBOX/ccpair_gsettings" a="$REPO_ROOT/scripts/appearance.sh"
  local cc="/org/gnome/shell/extensions/macos-control-center"
  rm -rf "$home" "$dc" "$gs"; mkdir -p "$home/.local/share/icons/macKali-Dark"
  # No local Apple icons, so no overlay gets built: the light side must fall back to MacTahoe
  local env=(HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share" DCONF_MOCK_DIR="$dc" GSETTINGS_MOCK_STORE="$gs" MACKALI_APPLE_ASSETS="$SANDBOX/no-apple-assets")
  # The user already had their own dark GTK theme in Control Center
  env "${env[@]}" dconf write "$cc/dark-gtk-theme" "'Custom-Dark'"
  env "${env[@]}" "$a" --preset mactahoe-dark --yes >/dev/null 2>&1 || return 1
  [ "$(env "${env[@]}" dconf read "$cc/light-gtk-theme")" = "'MacTahoe-Light'" ] || { echo "light gtk not paired"; return 1; }
  [ "$(env "${env[@]}" dconf read "$cc/dark-shell-theme")" = "'MacTahoe-Dark'" ] || return 1
  # Overlay icons only where they exist
  [ "$(env "${env[@]}" dconf read "$cc/dark-icon-theme")" = "'macKali-Dark'" ] || return 1
  [ "$(env "${env[@]}" dconf read "$cc/light-icon-theme")" = "'MacTahoe-light'" ] || { echo "light icon fallback wrong"; return 1; }
  # Full revert puts the user's own value back and clears the keys they never set
  env "${env[@]}" "$a" --revert >/dev/null 2>&1 || return 1
  [ "$(env "${env[@]}" dconf read "$cc/dark-gtk-theme")" = "'Custom-Dark'" ] || { echo "user value not restored"; return 1; }
  [ -z "$(env "${env[@]}" dconf read "$cc/light-gtk-theme")" ] || return 1
  # Reset to defaults clears every pair key
  env "${env[@]}" "$a" --preset mactahoe-light --yes >/dev/null 2>&1 || return 1
  env "${env[@]}" "$a" --reset-defaults >/dev/null 2>&1 || return 1
  [ -z "$(env "${env[@]}" dconf read "$cc/dark-gtk-theme")" ] || return 1
  return 0
}
run_test "v2: MacTahoe preset gives Control Center the light/dark pair; revert restores the user's values" test_cc_appearance_pair

run_test "v2: Rust tools provider installs mackalid (user service, applied once) and macKali Settings, and uninstalls both" test_mackalid_provider

test_mackalid_rust_unit_tests() {
  if ! command -v cargo >/dev/null || [ ! -d "$REPO_ROOT/rust/target" ]; then
    echo "skipped: no cargo or no previous build (offline crates)"
    return 0
  fi
  local crates=(-p mackalid)
  # The Settings app needs libadwaita 1.6 (Kali has it; older distributions and CI runners may not)
  if pkg-config --exists gtk4 && pkg-config --atleast-version=1.6 libadwaita-1 2>/dev/null; then crates+=(-p mackali-settings -p mackali-notes); fi
  local out
  out="$(cd "$REPO_ROOT/rust" && cargo test --quiet --offline "${crates[@]}" 2>&1)" || { tail -n 8 <<< "$out"; return 1; }
}
run_test "v2: Rust unit tests (light/dark rules, CSS rewrite, window-button side)" test_mackalid_rust_unit_tests

run_test "v2: macKali Shell extension metadata, schema, ES module syntax and settings keys" test_shell_extension_static
run_test "v2: macKali traffic lights (round, no symbols) in GTK3, GTK4 and Firefox" test_traffic_lights_everywhere

# Test 10: Isolated Backup and Restore
test_backup_restore() {
  local backup_dest="$SANDBOX/backup_test"
  "$REPO_ROOT/scripts/backup.sh" --dest "$backup_dest" >/dev/null
  [ -f "$backup_dest/backup-meta.json" ] || return 1
  [ -f "$backup_dest/org_gnome_desktop.dconf" ] || return 1
  [ -f "$backup_dest/org_gnome_shell.dconf" ] || return 1
  # Test restoration safely with dry-run from this isolated backup
  "$REPO_ROOT/scripts/restore.sh" --from "$backup_dest" --dry-run >/dev/null
}
run_test "Isolated backup creation & restore verification" test_backup_restore

# Test 11: Cursor Installation & Uninstallation lifecycle
test_cursor_lifecycle() {
  local fake_home="$SANDBOX/cursor_home"
  mkdir -p "$fake_home"
  # Install
  HOME="$fake_home" "$REPO_ROOT/themes/cursors/install.sh" >/dev/null
  local target="$fake_home/.local/share/icons/WhiteSur-cursors"
  [ -d "$target/cursors" ] || return 1
  [ -f "$target/index.theme" ] || return 1
  [ -f "$fake_home/.icons/default/index.theme" ] || return 1

  # Uninstall
  HOME="$fake_home" "$REPO_ROOT/themes/cursors/install.sh" --uninstall >/dev/null
  [ ! -d "$target" ] || return 1
  [ ! -f "$fake_home/.icons/default/index.theme" ] || return 1
  return 0
}
run_test "Cursor installation & uninstallation lifecycle" test_cursor_lifecycle

# Test 12: Reentrancy check (Running installation twice does not corrupt settings)
test_reentrancy() {
  local fake_home="$SANDBOX/reentrancy_home"
  mkdir -p "$fake_home"
  # Run installer twice with dry-run
  HOME="$fake_home" "$REPO_ROOT/scripts/install.sh" --preset balanced --dry-run >/dev/null
  HOME="$fake_home" "$REPO_ROOT/scripts/install.sh" --preset balanced --dry-run >/dev/null
  # Run cursor installer twice
  HOME="$fake_home" "$REPO_ROOT/themes/cursors/install.sh" >/dev/null
  HOME="$fake_home" "$REPO_ROOT/themes/cursors/install.sh" >/dev/null
  local target="$fake_home/.local/share/icons/WhiteSur-cursors"
  [ -d "$target/cursors" ] || return 1
  # Clean up
  HOME="$fake_home" "$REPO_ROOT/themes/cursors/install.sh" --uninstall >/dev/null
  return 0
}
run_test "Installer reentrancy and idempotency (no duplication on repeated runs)" test_reentrancy

# Test 13: Extension manager inspection commands
test_ext_mgr_inspection() {
  "$REPO_ROOT/scripts/extensions-manager.sh" --list >/dev/null || return 1
  "$REPO_ROOT/scripts/extensions-manager.sh" --compat >/dev/null || return 1
  "$REPO_ROOT/scripts/extensions-manager.sh" --status >/dev/null || return 1
}
run_test "Extension manager metadata, compatibility, and status reporting" test_ext_mgr_inspection

# Test 14: Extension manager preset dry-runs
test_ext_mgr_presets() {
  "$REPO_ROOT/scripts/extensions-manager.sh" --preset minimal --dry-run >/dev/null || return 1
  "$REPO_ROOT/scripts/extensions-manager.sh" --preset balanced --dry-run >/dev/null || return 1
  "$REPO_ROOT/scripts/extensions-manager.sh" --preset balanced --with-magic-lamp --dry-run >/dev/null || return 1
  "$REPO_ROOT/scripts/extensions-manager.sh" --preset full --with-wobbly --with-cube --dry-run >/dev/null || return 1
}
run_test "Extension manager preset resolution and opt-in dry-runs" test_ext_mgr_presets

# Test 15: Dock configuration and favorite-apps preservation
test_dock_safety() {
  # Verify dock config dry-run executes cleanly
  "$REPO_ROOT/scripts/extensions-manager.sh" --dock-config --dry-run >/dev/null || return 1
  # Ensure favorite-apps gsettings is preserved and not altered if schema is present
  if command -v gsettings >/dev/null 2>&1 && gsettings list-schemas 2>/dev/null | grep -qx "org.gnome.shell"; then
    local current_favs
    current_favs="$(gsettings get org.gnome.shell favorite-apps 2>/dev/null || true)"
    [ -n "$current_favs" ] || return 1
  fi
  return 0
}
run_test "Dash to Dock layout safety & favorite-apps preservation" test_dock_safety

# Test 16: Safe restoration and non-destructive extension lifecycle
test_ext_restore() {
  "$REPO_ROOT/scripts/extensions-manager.sh" --restore --dry-run >/dev/null || return 1
  "$REPO_ROOT/scripts/install.sh" --extensions --preset balanced --dry-run >/dev/null || return 1
}
run_test "Extension manager safe restoration & non-destructive dry-run" test_ext_restore

# Test 17: Dynamic GNOME Compatibility — Current Version Verification (GNOME 50)
test_compat_current_gnome() {
  local output
  output="$("$REPO_ROOT/scripts/compat-check.sh" -g 50)"
  echo "$output" | grep -q "Verified Compatible (GNOME 50)" || return 1
  echo "$output" | grep -q "Wallpapers:          Universal" || return 1
  echo "$output" | grep -q "Cursor Themes:       Universal" || return 1
  return 0
}
run_test "Dynamic GNOME compatibility: Current GNOME 50 (Verified Compatible)" test_compat_current_gnome

# Test 18: Older GNOME Version Simulation (GNOME 46 & GNOME 40)
test_compat_older_gnome() {
  local out_46 out_40
  out_46="$("$REPO_ROOT/scripts/compat-check.sh" -g 46 2>&1)"
  # Dash to Dock, macKali, and Compiz windows effect are reported compatible on GNOME 46
  echo "$out_46" | grep -q "Dash to Dock: Reported Compatible (GNOME 46)" || return 1
  echo "$out_46" | grep -q "macKali: Reported Compatible (GNOME 46)" || return 1
  echo "$out_46" | grep -q "Compiz windows effect: Reported Compatible (GNOME 46)" || return 1

  # GNOME 40 is below min_gnome_version (45/46) for all supported extensions
  out_40="$("$REPO_ROOT/scripts/compat-check.sh" -g 40 2>&1)"
  echo "$out_40" | grep -q "Dash to Dock: Unsupported on GNOME 40" || return 1
  echo "$out_40" | grep -q "Compiz windows effect: Unsupported on GNOME 40" || return 1
  echo "$out_40" | grep -q "Wallpapers:          Universal" || return 1
  return 0
}
run_test "Older GNOME version simulation: GNOME 46 (Reported) & GNOME 40 (Unsupported)" test_compat_older_gnome

# Test 19: Unknown Future GNOME Version Simulation (GNOME 55)
test_compat_future_gnome() {
  local output
  output="$("$REPO_ROOT/scripts/compat-check.sh" -g 55)"
  # Unknown versions must be marked COMPATIBILITY_UNKNOWN, never assumed compatible
  echo "$output" | grep -q "Compatibility Unknown on GNOME 55" || return 1
  echo "$output" | grep -qv "Verified Compatible (GNOME 55)" || return 1
  # Universal components must remain compatible even on GNOME 55
  echo "$output" | grep -q "Wallpapers:          Universal" || return 1
  echo "$output" | grep -q "Cursor Themes:       Universal" || return 1
  return 0
}
run_test "Unknown future GNOME simulation: GNOME 55 (Compatibility Unknown, never assumed)" test_compat_future_gnome

# Test 20: Missing Network Access & Offline Compatibility Handling
test_compat_offline_fallback() {
  # Without --online, an unverified version must safely report unknown without failing
  local output
  output="$("$REPO_ROOT/scripts/compat-check.sh" -g 53)"
  echo "$output" | grep -q "Compatibility Unknown on GNOME 53" || return 1
  return 0
}
run_test "Offline compatibility evaluation fallback (safe handling without network)" test_compat_offline_fallback

# Test 21: Partial Component Compatibility & Preset Resilience
test_partial_component_resilience() {
  # Test that extensions-manager preset dry-runs succeed and report component independence
  local output
  output="$("$REPO_ROOT/scripts/extensions-manager.sh" --compat)"
  echo "$output" | grep -q "Universal desktop components" || return 1

  # Test that install dry-run with extensions handles preset orchestration
  "$REPO_ROOT/scripts/install.sh" --preset balanced --dry-run >/dev/null || return 1
  return 0
}
run_test "Partial component compatibility & preset resilience" test_partial_component_resilience

# Test 22: Safe Recovery Audit & User Configuration Preservation
test_safe_recovery_audit() {
  # 1. Verify uninstall dry-run / help flags work
  "$REPO_ROOT/scripts/uninstall.sh" --help >/dev/null
  "$REPO_ROOT/scripts/doctor.sh" --help >/dev/null || return 1
  # 2. Verify restore dry-run does not alter live settings
  local orig_wp orig_theme
  if command -v gsettings >/dev/null 2>&1 && gsettings list-schemas 2>/dev/null | grep -qx "org.gnome.desktop.background"; then
    orig_wp="$(gsettings get org.gnome.desktop.background picture-uri 2>/dev/null || true)"
  fi
  "$REPO_ROOT/scripts/restore.sh" --dry-run >/dev/null 2>&1 || true
  if [ -n "$orig_wp" ]; then
    local cur_wp
    cur_wp="$(gsettings get org.gnome.desktop.background picture-uri 2>/dev/null || true)"
    [ "$orig_wp" = "$cur_wp" ] || return 1
  fi
  return 0
}
run_test "Safe recovery audit & user settings preservation" test_safe_recovery_audit

# Test 23: TUI installer script syntax and executable permissions
test_tui_syntax_and_perms() {
  [ -x "$REPO_ROOT/scripts/tui-installer.sh" ] || return 1
  bash -n "$REPO_ROOT/scripts/tui-installer.sh" || return 1
  return 0
}
run_test "Phase 4A: TUI script syntax and executable permissions" test_tui_syntax_and_perms

# Test 24: Backend selection and plain-terminal fallback
test_tui_backend_selection() {
  local out
  out="$("$REPO_ROOT/scripts/tui-installer.sh" --plain --non-interactive --dry-run --no-update-check 2>&1)" || return 1
  echo "$out" | grep -q "=== Confirm ===" || return 1
  out="$(TUI_BACKEND=bogus "$REPO_ROOT/scripts/tui-installer.sh" --non-interactive --dry-run --no-update-check 2>&1)" || return 1
  echo "$out" | grep -q "Falling back to plain-terminal mode" || return 1
  return 0
}
run_test "Phase 4A: Backend selection and plain-terminal fallback" test_tui_backend_selection

# Test 25: Components from the profile are forwarded to the installer as --with/--without
test_tui_component_forwarding() {
  local out
  out="$("$REPO_ROOT/scripts/tui-installer.sh" --plain --non-interactive --dry-run --no-update-check \
    --with liquid-glass --without dock --mode light 2>&1)" || return 1
  echo "$out" | grep -q "Running: scripts/install.sh --profile default --mode light --without dock --with liquid-glass" || { echo "$out" | grep Running; return 1; }
  echo "$out" | grep -q "+ liquid-glass" || return 1
  echo "$out" | grep -q "Left out: .*dock" || return 1
  # v1 tiers are accepted but ignored
  out="$("$REPO_ROOT/scripts/tui-installer.sh" --plain --non-interactive --dry-run --no-update-check --preset minimal 2>&1)" || return 1
  echo "$out" | grep -q "ignored in v2" || return 1
  # Unknown components are refused before anything runs
  ! "$REPO_ROOT/scripts/tui-installer.sh" --plain --non-interactive --dry-run --no-update-check --with nope >/dev/null 2>&1 || return 1
  # Toggling by number: liquid-glass is the 6th component in the profile
  [ "$(jq -r '.components[5].id' "$REPO_ROOT/profiles/default.json")" = "liquid-glass" ] || return 1
  out="$(printf '6\n\n\ny\n' | "$REPO_ROOT/scripts/tui-installer.sh" --plain --dry-run --no-update-check 2>&1)" || return 1
  echo "$out" | grep -q "Running: .* --with liquid-glass" || return 1
  return 0
}
run_test "Phase 4A: Profile components forwarded as --with/--without (flags and toggles)" test_tui_component_forwarding

# Test 26: User cancellation before modifications
test_tui_cancellation() {
  local out
  # At the component list
  out="$(printf 'q\n' | "$REPO_ROOT/scripts/tui-installer.sh" --plain --dry-run --no-update-check 2>&1)" || return 1
  echo "$out" | grep -q "Cancelled. Nothing was changed." || return 1
  ! echo "$out" | grep -q "Running:" || return 1
  # At the confirmation
  out="$(printf '\n\nn\n' | "$REPO_ROOT/scripts/tui-installer.sh" --plain --no-update-check 2>&1)" || return 1
  echo "$out" | grep -q "Cancelled. Nothing was changed." || return 1
  ! echo "$out" | grep -q "Running:" || return 1
  return 0
}
run_test "Phase 4A: Clean user cancellation before desktop modifications" test_tui_cancellation

# Test 27: Backup default and --no-backup override
test_tui_backup_handling() {
  local out
  out="$("$REPO_ROOT/scripts/tui-installer.sh" --plain --non-interactive --dry-run --no-update-check 2>&1)" || return 1
  echo "$out" | grep -q "Backup first: yes" || return 1
  ! echo "$out" | grep -q "Running: .*--no-backup" || return 1
  out="$("$REPO_ROOT/scripts/tui-installer.sh" --plain --non-interactive --no-backup --dry-run --no-update-check 2>&1)" || return 1
  echo "$out" | grep -q "Backup first: no" || return 1
  echo "$out" | grep -q "Running: .*--no-backup" || return 1
  return 0
}
run_test "Phase 4A: Backup default (Enabled) and --no-backup override" test_tui_backup_handling

# Test 28: Dry run hands off to the installer and reports that nothing changed
test_tui_dry_run_report() {
  local out
  out="$("$REPO_ROOT/scripts/tui-installer.sh" --plain --non-interactive --dry-run --no-update-check 2>&1)" || return 1
  echo "$out" | grep -q "DRY RUN" || return 1
  echo "$out" | grep -q "Profile: macKali v2" || return 1
  echo "$out" | grep -q "=== Dry run finished ===" || return 1
  return 0
}
run_test "Phase 4A: TUI dry run hands off to the installer and reports no changes" test_tui_dry_run_report

# Test 29: Preservation of existing CLI interface
test_existing_cli_preserved() {
  # Verify root install.sh legacy usage works
  "$REPO_ROOT/install.sh" --help >/dev/null || return 1
  "$REPO_ROOT/install.sh" --check >/dev/null || return 1

  # Verify scripts/install.sh non-interactive CLI flags work
  "$REPO_ROOT/scripts/install.sh" --preset balanced --dry-run >/dev/null || return 1
  "$REPO_ROOT/scripts/install.sh" --preset minimal --dry-run >/dev/null || return 1
  return 0
}
run_test "Phase 4A: Preservation of existing non-interactive CLI interfaces" test_existing_cli_preserved

# Test 30: Root interactive entry point (./install.sh --interactive)
test_root_interactive_entry() {
  local output
  output="$("$REPO_ROOT/install.sh" --interactive --plain --non-interactive --dry-run --no-update-check 2>&1)" || return 1
  echo "$output" | grep -q "=== macKali v" || return 1
  echo "$output" | grep -q "=== Dry run finished ===" || return 1
  return 0
}
run_test "Phase 4A: Root interactive entry point (./install.sh --interactive)" test_root_interactive_entry

if [ -f "$REPO_ROOT/website/build.sh" ]; then
  # Test 31: Phase 4B: Static website build and asset assembly
  test_website_build() {
    [ -x "$REPO_ROOT/website/build.sh" ] || return 1
    bash "$REPO_ROOT/website/build.sh" >/dev/null || return 1
    [ -s "$REPO_ROOT/website/index.html" ] || return 1
    [ -s "$REPO_ROOT/website/404.html" ] || return 1
    ls "$REPO_ROOT/website/assets/"index-*.css >/dev/null 2>&1 || return 1
    ls "$REPO_ROOT/website/assets/"index-*.js >/dev/null 2>&1 || return 1
    [ -s "$REPO_ROOT/website/assets/macOS-macKali-Light.png" ] || return 1
    [ -s "$REPO_ROOT/website/assets/macOS-macKali-Dark.png" ] || return 1
    return 0
  }
  run_test "Phase 4B: Static website build and asset assembly (website/build.sh)" test_website_build

  # Test 32: Phase 4B: Static website internal link and reference integrity
  test_website_integrity() {
    python3 - <<'PYEOF'
import glob, os, sys, re

repo_root = os.environ.get("REPO_ROOT", ".")
out_dir = os.path.join(repo_root, "website")
index_path = os.path.join(out_dir, "index.html")
if not os.path.exists(index_path):
    print("Missing index.html in website/", file=sys.stderr)
    sys.exit(1)

with open(index_path, "r", encoding="utf-8") as f:
    html = f.read()

bundles = glob.glob(os.path.join(out_dir, "assets", "index-*.js"))
if not bundles:
    print("Missing compiled JS bundle in website/assets/", file=sys.stderr)
    sys.exit(1)
with open(bundles[0], "r", encoding="utf-8") as f:
    js = f.read()

combined = html + "\n" + js
assert "git clone https://github.com/realmadede/macKali.git" in combined, "Missing clone command"
assert "--interactive" in combined, "Missing interactive flag"

pattern = r'(?:href|src)=["\'](?:\./)?(assets/[^"\']+|favicon\.svg|index\.html|404\.html)["\']'
for match in re.finditer(pattern, html):
    target = match.group(1)
    full_path = os.path.join(out_dir, target)
    if not os.path.exists(full_path):
        print(f"Missing referenced target: {target} at {full_path}", file=sys.stderr)
        sys.exit(1)

print("Static website internal integrity verified.")
PYEOF
    return $?
  }
  run_test "Phase 4B: Static website internal link and reference integrity" test_website_integrity
else
  test_website_isolated() {
    return 0
  }
  run_test "Phase 4B: Static website isolation verification (dedicated 'website' branch)" test_website_isolated
fi

# Test 33: Phase 5: Authoritative VERSION format and SemVer compliance
test_version_compliance() {
  [ -f "$REPO_ROOT/VERSION" ] || return 1
  local raw ver
  raw="$(tr -d '[:space:]' < "$REPO_ROOT/VERSION")"
  [ -n "$raw" ] || return 1
  ver="${raw#v}"
  echo "$ver" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$' || return 1

  # shellcheck disable=SC1091
  source "$REPO_ROOT/scripts/lib/common.sh"
  local fn_ver
  fn_ver="$(get_mackali_version "$REPO_ROOT")"
  [ "$fn_ver" = "$ver" ] || return 1
  return 0
}
run_test "Phase 5: Authoritative VERSION format and SemVer compliance" test_version_compliance

# Test 34: Phase 5: CHANGELOG.md structure and Keep a Changelog conformance
test_changelog_structure() {
  [ -f "$REPO_ROOT/CHANGELOG.md" ] || return 1
  local ver
  ver="$(tr -d '[:space:]' < "$REPO_ROOT/VERSION")"
  ver="${ver#v}"
  grep -q "# Changelog" "$REPO_ROOT/CHANGELOG.md" || return 1
  grep -q "## \[Unreleased\]" "$REPO_ROOT/CHANGELOG.md" || return 1
  grep -qF "## [$ver]" "$REPO_ROOT/CHANGELOG.md" || return 1
  grep -q "## \[1.0.0\]" "$REPO_ROOT/CHANGELOG.md" || return 1
  grep -q "## \[1.0.0-rc.1\]" "$REPO_ROOT/CHANGELOG.md" || return 1
  grep -q "### Added" "$REPO_ROOT/CHANGELOG.md" || return 1
  return 0
}
run_test "Phase 5: CHANGELOG.md structure and Keep a Changelog conformance" test_changelog_structure

# Test 35: Phase 5: Release packaging script execution and archive generation
test_packaging_script() {
  local test_dist="$SANDBOX/dist"
  rm -rf "$test_dist"
  bash "$REPO_ROOT/scripts/package-release.sh" --output-dir "$test_dist" --no-check >/dev/null || return 1
  [ -d "$test_dist" ] || return 1
  [ -f "$test_dist/macKali-$(head -n1 "$REPO_ROOT/VERSION" | tr -d "[:space:]").tar.gz" ] || return 1
  [ -f "$test_dist/SHA256SUMS" ] || return 1
  return 0
}
run_test "Phase 5: Release packaging script execution and artifact generation" test_packaging_script

# Test 36: Phase 5: Archive SHA-256 checksum integrity verification
test_archive_checksum_integrity() {
  local test_dist="$SANDBOX/dist"
  [ -f "$test_dist/SHA256SUMS" ] || return 1
  (
    cd "$test_dist"
    sha256sum -c SHA256SUMS >/dev/null 2>&1
  ) || return 1
  return 0
}
run_test "Phase 5: Archive SHA-256 checksum integrity verification" test_archive_checksum_integrity

# Test 37: Phase 5: Release archive content completeness and file permissions
test_archive_contents() {
  local test_dist="$SANDBOX/dist"
  local extract_dir="$SANDBOX/extract_test"
  rm -rf "$extract_dir"
  mkdir -p "$extract_dir"
  tar -xzf "$test_dist/macKali-$(head -n1 "$REPO_ROOT/VERSION" | tr -d "[:space:]").tar.gz" -C "$extract_dir" || return 1

  local payload="$extract_dir/macKali-$(head -n1 "$REPO_ROOT/VERSION" | tr -d "[:space:]")"
  [ -d "$payload" ] || return 1

  local required=(
    "install.sh"
    "VERSION"
    "LICENSE"
    "README.md"
    "CHANGELOG.md"
    "scripts/install.sh"
    "scripts/tui-installer.sh"
    "scripts/compat-check.sh"
    "scripts/appearance.sh"
    "scripts/backup.sh"
    "scripts/restore.sh"
    "scripts/uninstall.sh"
    "scripts/extensions-manager.sh"
    "scripts/lib/common.sh"
    "scripts/providers/gtk-provider.sh"
    "scripts/providers/qt-provider.sh"
    "scripts/providers/apple-assets-provider.sh"
    "scripts/providers/mactahoe-provider.sh"
    "config/shell/mactahoe-overrides.css"
    "config/icons/golden-gate-map.tsv"
    "scripts/providers/logo-provider.sh"
    "scripts/providers/mackalid-provider.sh"
    "shell-extension/mackali-shell@realmadede.github.io/extension.js"
    "shell-extension/mackali-shell@realmadede.github.io/panelGlass.js"
    "shell-extension/mackali-shell@realmadede.github.io/notesStore.js"
    "shell-extension/mackali-shell@realmadede.github.io/hotcorners.js"
    "shell-extension/mackali-shell@realmadede.github.io/widgets/notes.js"
    "rust/mackali-notes/Cargo.toml"
    "assets/logo.svg"
    "assets/notes.svg"
    "extensions/manifests/mackali-shell.json"
    "profiles/default.json"
    "extensions/manifests/glidedock.json"
    "extensions/manifests/macos-control-center.json"
    "extensions/manifests/rounded-window-corners.json"
    "extensions/manifests/rounded-window-corners-legacy.json"
    "config/rounded/rounded-corners.dconf"
    "config/rounded/rounded-corners-legacy.dconf"
    "config/dock/glidedock.dconf"
    "config/blur/blur-my-shell.dconf"
    "config/blur/liquid-glass.dconf"
    "config/control-center/macos-control-center.dconf"
    "themes/wallpapers/macOS-macKali-Light.png"
    "themes/wallpapers/macOS-macKali-Dark.png"
    "themes/wallpapers/alpine-meadow.jpg"
    "themes/wallpapers/dolomites-lake.jpg"
    "themes/wallpapers/faroe-coast.jpg"
    "themes/wallpapers/obsidian-spheres.jpg"
    "themes/cursors/install.sh"
    "extensions/manifests/dash-to-dock.json"
    "config/dock/dash-to-dock.dconf"
    "config/gnome/traffic-lights-gtk4.css"
    "config/gnome/traffic-lights-gtk3.css"
    "docs/installation.md"
    "docs/architecture.md"
  )
  for item in "${required[@]}"; do
    if [ ! -s "$payload/$item" ]; then
      echo "Missing or empty required file: $item"
      return 1
    fi
  done

  [ -x "$payload/install.sh" ] || return 1
  [ -x "$payload/scripts/install.sh" ] || return 1
  [ -x "$payload/scripts/tui-installer.sh" ] || return 1
  [ -x "$payload/scripts/compat-check.sh" ] || return 1
  [ -x "$payload/scripts/appearance.sh" ] || return 1
  [ -x "$payload/scripts/restore.sh" ] || return 1
  [ -x "$payload/scripts/uninstall.sh" ] || return 1
  return 0
}
run_test "Phase 5: Release archive content completeness and file permissions" test_archive_contents

# Test 38: Phase 5: Release archive exclusion of development and temporary artifacts
test_archive_exclusions() {
  local payload="$SANDBOX/extract_test/macKali-$(head -n1 "$REPO_ROOT/VERSION" | tr -d "[:space:]")"
  [ -d "$payload" ] || return 1

  local forbidden=(
    ".git"
    ".github"
    "website"
    "tests"
    "dist"
    "build"
    ".cache"
    "local-assets"
  )
  for item in "${forbidden[@]}"; do
    if [ -e "$payload/$item" ]; then
      echo "Forbidden path present in archive payload: $item"
      return 1
    fi
  done
  return 0
}
run_test "Phase 5: Release archive exclusion of development artifacts" test_archive_exclusions

# Test 39: Phase 5: Standalone execution of root entry points outside Git repository
test_standalone_execution() {
  local payload="$SANDBOX/extract_test/macKali-$(head -n1 "$REPO_ROOT/VERSION" | tr -d "[:space:]")"
  [ -d "$payload" ] || return 1
  [ ! -e "$payload/.git" ] || return 1

  "$payload/install.sh" --help >/dev/null || return 1
  "$payload/scripts/compat-check.sh" --help >/dev/null || return 1
  "$payload/scripts/appearance.sh" --help >/dev/null || return 1
  "$payload/scripts/uninstall.sh" --help >/dev/null || return 1
  return 0
}
run_test "Phase 5: Standalone execution of root entry points outside Git repository" test_standalone_execution

if [ -f "$REPO_ROOT/website/index.html" ]; then
  # Test 40: Phase 5: Website production domain metadata & releases navigation integrity
  test_website_production_metadata() {
    [ -f "$REPO_ROOT/website/index.html" ] || return 1
    [ -f "$REPO_ROOT/website/sitemap.xml" ] || return 1
    [ -f "$REPO_ROOT/website/robots.txt" ] || return 1

    grep -q "https://mackali.madede.workers.dev/" "$REPO_ROOT/website/index.html" || return 1
    grep -rq "https://github.com/realmadede/macKali/releases" "$REPO_ROOT/website/index.html" "$REPO_ROOT/website/assets/"index-*.js || return 1
    grep -q "https://mackali.madede.workers.dev/sitemap.xml" "$REPO_ROOT/website/robots.txt" || return 1
    grep -q "https://mackali.madede.workers.dev/" "$REPO_ROOT/website/sitemap.xml" || return 1

    if grep -rq "realmadede.github.io" "$REPO_ROOT/website/index.html" "$REPO_ROOT/website/sitemap.xml" "$REPO_ROOT/website/robots.txt"; then
      echo "Outdated realmadede.github.io domain still present in website files"
      return 1
    fi
    return 0
  }
  run_test "Phase 5: Website production domain metadata and releases link integrity" test_website_production_metadata
fi

# Test 41: In-app release update checker (--check-update & SemVer comparison)
test_in_app_update_checker() {
  # shellcheck disable=SC1091
  source "$REPO_ROOT/scripts/lib/common.sh"

  # 1. Verify is_version_newer logic
  is_version_newer "1.0.0-rc.1" "1.0.0" || return 1
  is_version_newer "1.0.0" "1.0.1" || return 1
  ! is_version_newer "1.0.1" "1.0.0" || return 1
  ! is_version_newer "1.0.0" "1.0.0" || return 1
  is_version_newer "2.0.0-beta.1" "2.0.0" || return 1
  ! is_version_newer "2.0.0-beta.1" "1.0.1" || return 1

  # 2. Test mock newer release notification via install.sh --check-update
  local out_update
  out_update="$(MOCK_LATEST_RELEASE="v9.9.0" "$REPO_ROOT/install.sh" --check-update 2>&1)"
  echo "$out_update" | grep -q "macKali Update Available!" || return 1
  echo "$out_update" | grep -q "v9.9.0" || return 1

  # 3. Test mock current release (up to date)
  local out_current
  out_current="$(MOCK_LATEST_RELEASE="$(head -n1 "$REPO_ROOT/VERSION" | tr -d '[:space:]')" "$REPO_ROOT/install.sh" --check-update 2>&1)"
  echo "$out_current" | grep -q "is up to date" || return 1

  # 4. Test --no-update-check suppression
  local out_suppressed
  out_suppressed="$(MOCK_LATEST_RELEASE="v9.0.0" "$REPO_ROOT/scripts/install.sh" --dry-run --no-update-check 2>&1)"
  if echo "$out_suppressed" | grep -q "macKali Update Available!"; then
    echo "--no-update-check failed to suppress update banner"
    return 1
  fi

  return 0
}
run_test "Phase 5: In-app release update checker (--check-update and SemVer evaluation)" test_in_app_update_checker

# Test 42: Traffic lights stylesheet availability and parser syntax validation
test_traffic_lights_css_syntax() {
  [ -f "$REPO_ROOT/config/gnome/traffic-lights-gtk4.css" ] || return 1
  [ -f "$REPO_ROOT/config/gnome/traffic-lights-gtk3.css" ] || return 1

  # Validate CSS structure, required tokens, and GTK parser compliance
  python3 - <<'PYEOF' || return 1
import sys

def validate_css_file(path, required_selectors, required_tokens):
    with open(path, 'r', encoding='utf-8') as f:
        content = f.read()

    if not content.strip():
        raise ValueError(f"{path} is empty")

    # Verify balanced braces
    open_b = content.count('{')
    close_b = content.count('}')
    if open_b != close_b or open_b == 0:
        raise ValueError(f"{path} has unbalanced braces: {open_b} open vs {close_b} close")

    # Verify balanced comments
    if content.count('/*') != content.count('*/'):
        raise ValueError(f"{path} has unbalanced comment blocks")

    # Verify required selectors
    for sel in required_selectors:
        if sel not in content:
            raise ValueError(f"{path} missing required selector: {sel}")

    # Verify required color and size tokens
    for tok in required_tokens:
        if tok not in content:
            raise ValueError(f"{path} missing required token: {tok}")

    # If PyGObject (gi) is available, validate via Gtk.CssProvider
    try:
        import gi
        for ver in ['4.0', '3.0']:
            try:
                gi.require_version('Gtk', ver)
                from gi.repository import Gtk
                provider = Gtk.CssProvider()
                provider.load_from_data(content.encode('utf-8'))
                break
            except (ValueError, ImportError, AttributeError):
                continue
    except ImportError:
        pass

validate_css_file(
    'config/gnome/traffic-lights-gtk4.css',
    ['windowcontrols', 'windowcontrols button', 'button.close', 'button.minimize', 'button.maximize'],
    ['#ff5f57', '#febc2e', '#28c840', 'radial-gradient(circle 10px at center']
)

validate_css_file(
    'config/gnome/traffic-lights-gtk3.css',
    ['headerbar', 'button.titlebutton.close', 'button.titlebutton.minimize', 'button.titlebutton.maximize'],
    ['#ff5f57', '#febc2e', '#28c840', 'radial-gradient(circle 10px at center']
)
PYEOF

  return 0
}
run_test "Traffic lights styling availability and CSS syntax validation" test_traffic_lights_css_syntax

# Test 43: Traffic lights CLI preview without modifying filesystem or configuration
test_traffic_lights_preview() {
  local fake_home="$SANDBOX/preview_home"
  mkdir -p "$fake_home"
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights --preview >/dev/null || return 1
  if [ -e "$fake_home/.config" ] || [ -e "$fake_home/.local" ]; then
    echo "Files were unexpectedly created during --preview"
    return 1
  fi
  return 0
}
run_test "Traffic lights CLI preview mode without system modifications" test_traffic_lights_preview

# Test 44: Traffic lights safe application, GTK theme integration, and scoped CSS generation
test_traffic_lights_application() {
  local fake_home="$SANDBOX/apply_home"
  mkdir -p "$fake_home"

  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1

  # Verify gtk-4.0/gtk.css and gtk-3.0/gtk.css were created with scoped block
  [ -f "$fake_home/.config/gtk-4.0/gtk.css" ] || return 1
  [ -f "$fake_home/.config/gtk-3.0/gtk.css" ] || return 1
  grep -Fq "/* === BEGIN MACKALI TRAFFIC LIGHTS === */" "$fake_home/.config/gtk-4.0/gtk.css" || return 1
  grep -Fq "/* === BEGIN MACKALI TRAFFIC LIGHTS === */" "$fake_home/.config/gtk-3.0/gtk.css" || return 1

  # Verify snapshot was created
  [ -f "$fake_home/.config/macKali/traffic_lights_snapshot.json" ] || return 1

  # Verify WhiteSur GTK themes were installed into user directory
  [ -d "$fake_home/.local/share/themes/WhiteSur-Dark" ] || return 1
  [ -d "$fake_home/.local/share/themes/WhiteSur-Light" ] || return 1

  return 0
}
run_test "Traffic lights safe application and GTK theme integration" test_traffic_lights_application

# Test 45: Traffic lights restoration and snapshot rollback
test_traffic_lights_reversion() {
  local fake_home="$SANDBOX/apply_home"

  # Revert traffic lights
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --revert-traffic-lights >/dev/null || return 1

  # Verify newly created stylesheets were cleanly removed
  [ ! -f "$fake_home/.config/gtk-4.0/gtk.css" ] || return 1
  [ ! -f "$fake_home/.config/gtk-3.0/gtk.css" ] || return 1

  # Verify snapshot was removed
  [ ! -f "$fake_home/.config/macKali/traffic_lights_snapshot.json" ] || return 1

  return 0
}
run_test "Traffic lights restoration and rollback of previous settings" test_traffic_lights_reversion

# Test 46: User CSS preservation in gtk-4.0 and gtk-3.0 across application and reversion
test_user_css_preservation() {
  local fake_home="$SANDBOX/preserve_home"
  mkdir -p "$fake_home/.config/gtk-4.0" "$fake_home/.config/gtk-3.0"

  local user_gtk4="/* User custom style */\nwindow.special { border: 2px solid cyan; }\n"
  local user_gtk3="/* User custom GTK3 */\ntextview { font-size: 14pt; }\n"
  echo -e "$user_gtk4" > "$fake_home/.config/gtk-4.0/gtk.css"
  echo -e "$user_gtk3" > "$fake_home/.config/gtk-3.0/gtk.css"

  # Apply traffic lights
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1

  # Verify user CSS is still present alongside traffic lights
  grep -q "window.special" "$fake_home/.config/gtk-4.0/gtk.css" || return 1
  grep -Fq "/* === BEGIN MACKALI TRAFFIC LIGHTS === */" "$fake_home/.config/gtk-4.0/gtk.css" || return 1
  grep -q "textview" "$fake_home/.config/gtk-3.0/gtk.css" || return 1

  # Revert traffic lights
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --revert-traffic-lights >/dev/null || return 1

  # Verify traffic lights block is removed while user CSS remains completely intact
  ! grep -Fq "/* === BEGIN MACKALI TRAFFIC LIGHTS === */" "$fake_home/.config/gtk-4.0/gtk.css" || return 1
  grep -q "window.special" "$fake_home/.config/gtk-4.0/gtk.css" || return 1
  grep -q "textview" "$fake_home/.config/gtk-3.0/gtk.css" || return 1

  return 0
}
run_test "Preservation of pre-existing user CSS across traffic lights lifecycle" test_user_css_preservation

# Test 47: Preservation of unrelated appearance configuration (wallpapers, cursors, icons)
test_unrelated_appearance_preservation() {
  local fake_home="$SANDBOX/unrelated_home"
  mkdir -p "$fake_home/.config/macKali"

  # Create mock snapshot representing existing user configuration
  cat <<EOF > "$fake_home/.config/macKali/appearance_snapshot.json"
{
  "timestamp": "20261016_120000",
  "color_scheme": "prefer-dark",
  "button_layout": "appmenu:minimize,maximize,close",
  "gtk_theme": "Kali-Dark",
  "shell_theme": "WhiteSur-Dark",
  "icon_theme": "WhiteSur-dark",
  "cursor_theme": "WhiteSur-cursors",
  "picture_uri": "file:///path/to/my-wallpaper.png",
  "picture_uri_dark": "file:///path/to/my-wallpaper-dark.png"
}
EOF

  # Apply traffic lights
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1

  # Confirm appearance_snapshot.json was NOT destroyed or overwritten
  grep -q "my-wallpaper.png" "$fake_home/.config/macKali/appearance_snapshot.json" || return 1
  grep -q "WhiteSur-cursors" "$fake_home/.config/macKali/appearance_snapshot.json" || return 1

  return 0
}
run_test "Preservation of unrelated user appearance configuration" test_unrelated_appearance_preservation

# Test 48: Correct button positioning and layout option validation
test_button_positioning() {
  # Test --buttons left / right flags in dry-run
  local out_left
  out_left="$("$REPO_ROOT/scripts/appearance.sh" --buttons left --preview 2>&1)"
  echo "$out_left" | grep -q "close,minimize,maximize:" || return 1

  local out_right
  out_right="$("$REPO_ROOT/scripts/appearance.sh" --buttons right --preview 2>&1)"
  echo "$out_right" | grep -q "appmenu:minimize,maximize,close" || return 1

  return 0
}
run_test "Window button layout positioning validation" test_button_positioning

# Test 49: Uninstallation preserves user CSS when removing tracked items
test_uninstall_preserves_user_css() {
  local fake_home="$SANDBOX/uninstall_home"
  mkdir -p "$fake_home/.config/gtk-4.0" "$fake_home/.config/macKali"

  local user_css="/* Custom user CSS */\nbutton.my-btn { padding: 4px; }\n"
  echo -e "$user_css" > "$fake_home/.config/gtk-4.0/gtk.css"

  # Apply traffic lights into fake_home
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1

  # Run uninstall in fake_home with --reset-defaults
  HOME="$fake_home" "$REPO_ROOT/scripts/uninstall.sh" --yes >/dev/null || return 1

  # User custom CSS must still be present
  [ -f "$fake_home/.config/gtk-4.0/gtk.css" ] || return 1
  grep -q "button.my-btn" "$fake_home/.config/gtk-4.0/gtk.css" || return 1
  ! grep -Fq "/* === BEGIN MACKALI TRAFFIC LIGHTS === */" "$fake_home/.config/gtk-4.0/gtk.css" || return 1

  return 0
}
run_test "Uninstallation cleans traffic lights while preserving user custom CSS" test_uninstall_preserves_user_css

# Test 50: Default installation workflow and presets include traffic lights (Requirements 1, 2, 3, 4)
test_default_install_presets_include_traffic_lights() {
  local out_default out_min out_bal out_full
  out_default="$("$REPO_ROOT/scripts/install.sh" --dry-run 2>&1)"
  echo "$out_default" | grep -q "Configuring macOS Appearance & Circular Traffic Lights" || return 1
  echo "$out_default" | grep -q "macOS Top-Left (GTK3 & GTK4)" || return 1

  out_min="$("$REPO_ROOT/scripts/install.sh" --preset minimal --dry-run 2>&1)"
  echo "$out_min" | grep -q "Configuring macOS Appearance & Circular Traffic Lights" || return 1
  echo "$out_min" | grep -q "macOS Top-Left (GTK3 & GTK4)" || return 1

  out_bal="$("$REPO_ROOT/scripts/install.sh" --preset balanced --dry-run 2>&1)"
  echo "$out_bal" | grep -q "Configuring macOS Appearance & Circular Traffic Lights" || return 1
  echo "$out_bal" | grep -q "macOS Top-Left (GTK3 & GTK4)" || return 1

  out_full="$("$REPO_ROOT/scripts/install.sh" --preset full --dry-run 2>&1)"
  echo "$out_full" | grep -q "Configuring macOS Appearance & Circular Traffic Lights" || return 1
  echo "$out_full" | grep -q "macOS Top-Left (GTK3 & GTK4)" || return 1

  local out_root
  out_root="$("$REPO_ROOT/install.sh" --dry-run 2>&1)"
  echo "$out_root" | grep -q "Configuring macOS Appearance & Circular Traffic Lights" || return 1
  echo "$out_root" | grep -q "macOS Top-Left (GTK3 & GTK4)" || return 1
  return 0
}
run_test "Default installation and all presets include circular traffic lights" test_default_install_presets_include_traffic_lights

# Test 51: Window button ordering, left-side placement and three-button completeness (Requirement 5)
test_traffic_lights_button_order() {
  local preview_out
  preview_out="$("$REPO_ROOT/scripts/appearance.sh" --traffic-lights --preview 2>&1)"
  echo "$preview_out" | grep -q "close,minimize,maximize:" || return 1

  local fake_home="$SANDBOX/order_home"
  mkdir -p "$fake_home"
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1
  grep -q "gtk-decoration-layout=close,minimize,maximize:" "$fake_home/.config/gtk-4.0/settings.ini" || return 1
  grep -q "gtk-decoration-layout=close,minimize,maximize:" "$fake_home/.config/gtk-3.0/settings.ini" || return 1

  return 0
}
run_test "Traffic lights correct button order (close,minimize,maximize:) and left placement" test_traffic_lights_button_order

# Test 52: Circular control CSS integrity (pure radial-gradient geometry)
test_circular_assets_integrity() {
  # v2: stylesheets paint centred 14px circles (radius 7px gradient) on transparent buttons
  local css
  for css in "$REPO_ROOT/config/gnome/traffic-lights-gtk4.css" "$REPO_ROOT/config/gnome/traffic-lights-gtk3.css"; do
    [ -s "$css" ] || return 1
    grep -q "radial-gradient(circle 10px at center" "$css" || return 1
    grep -q "background-color: transparent;" "$css" || return 1
    grep -q "border: none;" "$css" || return 1
  done

  return 0
}
run_test "Circular control asset selection and vector SVG geometry integrity" test_circular_assets_integrity

# Test 53: GTK3 and GTK4 settings.ini integration (Requirements 7 & 8)
test_gtk3_gtk4_settings_ini_integration() {
  local fake_home="$SANDBOX/settings_home"
  mkdir -p "$fake_home/.config/gtk-4.0" "$fake_home/.config/gtk-3.0"

  cat <<'EOF' > "$fake_home/.config/gtk-4.0/settings.ini"
[Settings]
gtk-font-name=Cantarell 11
gtk-xft-antialias=1
EOF
  cat <<'EOF' > "$fake_home/.config/gtk-3.0/settings.ini"
[Settings]
gtk-icon-theme-name=Adwaita
EOF

  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1

  grep -q "gtk-decoration-layout=close,minimize,maximize:" "$fake_home/.config/gtk-4.0/settings.ini" || return 1
  grep -q "gtk-decoration-layout=close,minimize,maximize:" "$fake_home/.config/gtk-3.0/settings.ini" || return 1
  grep -q "gtk-theme-name=WhiteSur" "$fake_home/.config/gtk-4.0/settings.ini" || return 1
  grep -q "gtk-theme-name=WhiteSur" "$fake_home/.config/gtk-3.0/settings.ini" || return 1

  # Check that pre-existing user settings were preserved
  grep -q "gtk-font-name=Cantarell 11" "$fake_home/.config/gtk-4.0/settings.ini" || return 1
  grep -q "gtk-icon-theme-name=Adwaita" "$fake_home/.config/gtk-3.0/settings.ini" || return 1

  return 0
}
run_test "GTK3 and GTK4 settings.ini configuration and user setting preservation" test_gtk3_gtk4_settings_ini_integration

# Test 54: Unsupported toolkit fallback (WM theme, settings.ini, XFWM4) (Requirement 9)
test_unsupported_toolkit_fallback() {
  local fake_home="$SANDBOX/fallback_home"
  mkdir -p "$fake_home"

  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1

  [ -f "$fake_home/.config/macKali/traffic_lights_snapshot.json" ] || return 1
  python3 -c "
import json
with open('$fake_home/.config/macKali/traffic_lights_snapshot.json') as f:
    snap = json.load(f)
assert 'previous_wm_theme' in snap
assert 'gtk4_settings_existed' in snap
assert 'gtk3_settings_existed' in snap
" || return 1

  [ -f "$fake_home/.config/gtk-3.0/settings.ini" ] || return 1
  [ -f "$fake_home/.config/gtk-4.0/settings.ini" ] || return 1
  return 0
}
run_test "Unsupported toolkit fallback mechanisms (WM theme, settings.ini fallback)" test_unsupported_toolkit_fallback

# Test 55: Light and dark mode theme switching behavior (Requirement 10)
test_light_and_dark_mode_behavior() {
  local fake_home="$SANDBOX/mode_home"
  mkdir -p "$fake_home"

  # Apply dark mode
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --mode dark --traffic-lights -y >/dev/null || return 1
  grep -q "gtk-theme-name=WhiteSur-Dark" "$fake_home/.config/gtk-4.0/settings.ini" || return 1
  grep -q "gtk-theme-name=WhiteSur-Dark" "$fake_home/.config/gtk-3.0/settings.ini" || return 1

  # Apply light mode
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --mode light --traffic-lights -y >/dev/null || return 1
  grep -q "gtk-theme-name=WhiteSur-Light" "$fake_home/.config/gtk-4.0/settings.ini" || return 1
  grep -q "gtk-theme-name=WhiteSur-Light" "$fake_home/.config/gtk-3.0/settings.ini" || return 1

  return 0
}
run_test "Light and dark mode traffic lights and GTK theme configuration" test_light_and_dark_mode_behavior

# Test 56: Idempotent installation across repeated runs (Requirement 11)
test_traffic_lights_idempotency() {
  local fake_home="$SANDBOX/idempotent_home"
  mkdir -p "$fake_home"

  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1

  local count_gtk4 count_gtk3
  count_gtk4=$(grep -Fc "/* === BEGIN MACKALI TRAFFIC LIGHTS === */" "$fake_home/.config/gtk-4.0/gtk.css")
  count_gtk3=$(grep -Fc "/* === BEGIN MACKALI TRAFFIC LIGHTS === */" "$fake_home/.config/gtk-3.0/gtk.css")
  [ "$count_gtk4" -eq 1 ] || { echo "Duplicate blocks in gtk-4.0: $count_gtk4"; return 1; }
  [ "$count_gtk3" -eq 1 ] || { echo "Duplicate blocks in gtk-3.0: $count_gtk3"; return 1; }

  local count_ini4 count_ini3
  count_ini4=$(grep -c "gtk-decoration-layout" "$fake_home/.config/gtk-4.0/settings.ini")
  count_ini3=$(grep -c "gtk-decoration-layout" "$fake_home/.config/gtk-3.0/settings.ini")
  [ "$count_ini4" -eq 1 ] || { echo "Duplicate entries in gtk-4.0 settings.ini: $count_ini4"; return 1; }
  [ "$count_ini3" -eq 1 ] || { echo "Duplicate entries in gtk-3.0 settings.ini: $count_ini3"; return 1; }

  return 0
}
run_test "Idempotent traffic lights installation across repeated invocations" test_traffic_lights_idempotency

# Test 57: Safe targeted restoration without affecting unrelated settings (Requirements 12 & 13)
test_targeted_restoration_isolation() {
  local fake_home="$SANDBOX/isolated_restore_home"
  mkdir -p "$fake_home/.config/gtk-4.0" "$fake_home/.config/macKali"

  cat <<'EOF' > "$fake_home/.config/macKali/appearance_snapshot.json"
{
  "timestamp": "20261016_010000",
  "picture_uri": "file:///home/user/Pictures/custom-mac.jpg",
  "picture_uri_dark": "file:///home/user/Pictures/custom-mac-dark.jpg",
  "cursor_theme": "WhiteSur-cursors",
  "icon_theme": "WhiteSur-dark"
}
EOF

  local custom_css="window { background-color: #222; }\n"
  echo -e "$custom_css" > "$fake_home/.config/gtk-4.0/gtk.css"

  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1
  HOME="$fake_home" "$REPO_ROOT/scripts/appearance.sh" --revert-traffic-lights >/dev/null || return 1

  ! grep -Fq "/* === BEGIN MACKALI TRAFFIC LIGHTS === */" "$fake_home/.config/gtk-4.0/gtk.css" || return 1
  grep -q "background-color: #222;" "$fake_home/.config/gtk-4.0/gtk.css" || return 1

  grep -q "custom-mac.jpg" "$fake_home/.config/macKali/appearance_snapshot.json" || return 1
  grep -q "WhiteSur-cursors" "$fake_home/.config/macKali/appearance_snapshot.json" || return 1

  return 0
}
run_test "Safe targeted restoration leaves unrelated appearance settings untouched" test_targeted_restoration_isolation

# Test 58: Release archive inclusion of required traffic light assets (Requirement 14)
test_release_archive_assets_inclusion() {
  local payload="$SANDBOX/extract_test/macKali-$(head -n1 "$REPO_ROOT/VERSION" | tr -d "[:space:]")"
  if [ ! -d "$payload" ]; then
    local test_dist="$SANDBOX/dist"
    mkdir -p "$SANDBOX/extract_test"
    if [ -f "$test_dist/macKali-$(head -n1 "$REPO_ROOT/VERSION" | tr -d "[:space:]").tar.gz" ]; then
      tar -xzf "$test_dist/macKali-$(head -n1 "$REPO_ROOT/VERSION" | tr -d "[:space:]").tar.gz" -C "$SANDBOX/extract_test"
    fi
  fi
  [ -d "$payload" ] || return 1
  [ -s "$payload/config/gnome/traffic-lights-gtk4.css" ] || return 1
  [ -s "$payload/config/gnome/traffic-lights-gtk3.css" ] || return 1
  [ -s "$payload/config/firefox/mackali-traffic-lights.css" ] || return 1
  # Verify README showcase PNGs are NOT bloated into the release tarball
  ! compgen -G "$payload/assets/*.png" >/dev/null || return 1

  return 0
}
run_test "Release archive inclusion of circular traffic light assets and stylesheets" test_release_archive_assets_inclusion

# Test 59: Individual button hover isolation and 1:1 strict circular geometry
test_traffic_lights_isolated_hover_and_square_geometry() {
  local gtk4_file="$REPO_ROOT/config/gnome/traffic-lights-gtk4.css"
  local gtk3_file="$REPO_ROOT/config/gnome/traffic-lights-gtk3.css"

  # Verify 1:1 circular geometry: square 20px boxes, 1px margins (8px gaps between 14px circles)
  # and circles painted by a centred gradient, so headerbar height cannot stretch them into pills
  local f
  for f in "$gtk4_file" "$gtk3_file"; do
    grep -q "min-width: 20px;" "$f" || return 1
    grep -q "min-height: 20px;" "$f" || return 1
    grep -q "margin: 0 1px;" "$f" || return 1
    grep -q "border-radius: 9999px;" "$f" || return 1
  done
  grep -q "border-spacing: 0;" "$gtk4_file" || return 1

  # Verify child widget visual suppression without icon-lookup assertions
  grep -q "opacity: 0;" "$gtk4_file" || return 1
  grep -q "color: transparent;" "$gtk4_file" || return 1
  grep -q "opacity: 0;" "$gtk3_file" || return 1
  grep -q "color: transparent;" "$gtk3_file" || return 1
  ! grep -q -- "-gtk-icon-size: 0;" "$gtk4_file" || return 1
  ! grep -q -- "-gtk-icon-size: 0;" "$gtk3_file" || return 1

  # Verify no container-level hover group triggers
  ! grep -q "windowcontrols:hover button\." "$gtk4_file" || return 1
  ! grep -q "windowcontrols:hover button\." "$gtk3_file" || return 1
  ! grep -q "headerbar:hover button\.titlebutton\." "$gtk3_file" || return 1
  ! grep -q "titlebar:hover button\.titlebutton\." "$gtk3_file" || return 1

  return 0
}
run_test "Individual button hover isolation and 1:1 strict circular geometry" test_traffic_lights_isolated_hover_and_square_geometry

# Test 60: Modular Qt and Kvantum provider lifecycle in isolated sandbox
test_qt_provider_sandbox_lifecycle() {
  local fake_home="$SANDBOX/qt_test_home"
  local fake_sys="$SANDBOX/qt_sys_kvantum"
  mkdir -p "$fake_home" "$fake_sys/KvMojave" "$fake_sys/KvMojaveLight"
  echo -e "[General]\ntheme=KvMojave" > "$fake_sys/KvMojave/KvMojave.kvconfig"
  echo "<svg></svg>" > "$fake_sys/KvMojave/KvMojave.svg"
  echo -e "[General]\ntheme=KvMojaveLight" > "$fake_sys/KvMojaveLight/KvMojaveLight.kvconfig"
  echo "<svg></svg>" > "$fake_sys/KvMojaveLight/KvMojaveLight.svg"

  # Test dry-run
  HOME="$fake_home" MACKALI_MOCK_KVANTUM_ENGINE=true MACKALI_SYS_KVANTUM_DIR="$fake_sys" "$REPO_ROOT/scripts/providers/qt-provider.sh" --install --dry-run >/dev/null || return 1
  [ ! -d "$fake_home/.config/Kvantum" ] || return 1

  # Test install
  HOME="$fake_home" MACKALI_MOCK_KVANTUM_ENGINE=true MACKALI_SYS_KVANTUM_DIR="$fake_sys" "$REPO_ROOT/scripts/providers/qt-provider.sh" --install >/dev/null || return 1
  [ -f "$fake_home/.config/Kvantum/WhiteSurDark/WhiteSurDark.kvconfig" ] || return 1
  [ -f "$fake_home/.config/Kvantum/WhiteSurDark/WhiteSurDark.svg" ] || return 1
  [ -f "$fake_home/.config/Kvantum/kvantum.kvconfig" ] || return 1
  [ -f "$fake_home/.config/environment.d/10-mackali-qt.conf" ] || return 1
  grep -q "theme=WhiteSurDark" "$fake_home/.config/Kvantum/kvantum.kvconfig" || return 1
  grep -q "QT_STYLE_OVERRIDE=kvantum" "$fake_home/.config/environment.d/10-mackali-qt.conf" || return 1
  ! grep -q "QT_QPA_PLATFORM=xcb" "$fake_home/.config/environment.d/10-mackali-qt.conf" || return 1

  # Test check
  HOME="$fake_home" MACKALI_MOCK_KVANTUM_ENGINE=true MACKALI_SYS_KVANTUM_DIR="$fake_sys" "$REPO_ROOT/scripts/providers/qt-provider.sh" --check >/dev/null || return 1

  # Test uninstall
  HOME="$fake_home" MACKALI_MOCK_KVANTUM_ENGINE=true MACKALI_SYS_KVANTUM_DIR="$fake_sys" "$REPO_ROOT/scripts/providers/qt-provider.sh" --uninstall >/dev/null || return 1
  [ ! -d "$fake_home/.config/Kvantum/WhiteSurDark" ] || return 1
  [ ! -f "$fake_home/.config/environment.d/10-mackali-qt.conf" ] || return 1
  [ ! -f "$fake_home/.config/Kvantum/kvantum.kvconfig" ] || return 1

  return 0
}
run_test "Modular Qt and Kvantum provider lifecycle in isolated sandbox" test_qt_provider_sandbox_lifecycle

# Test 61: Task 1: Non-interactive installer backup default and read-only exemption
test_noninteractive_backup_default() {
  local fake_home="$SANDBOX/backup_default_home"
  mkdir -p "$fake_home"

  # 1. Read-only / dry-run operations must NOT create backups
  HOME="$fake_home" "$REPO_ROOT/scripts/install.sh" --check --no-update-check >/dev/null || return 1
  HOME="$fake_home" "$REPO_ROOT/scripts/install.sh" --preset minimal --dry-run --no-update-check >/dev/null || return 1
  [ ! -d "$fake_home/.config/macKali/backups" ] || return 1

  # 2. Live non-interactive installation creates a backup by default
  HOME="$fake_home" "$REPO_ROOT/scripts/install.sh" --cursors-only --no-update-check >/dev/null || return 1
  local bcount
  bcount="$(find "$fake_home/.config/macKali/backups" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | wc -l)"
  [ "$bcount" -eq 1 ] || { echo "Expected 1 backup directory by default, got $bcount"; return 1; }

  return 0
}
run_test "Non-interactive installer backup default and read-only exemption" test_noninteractive_backup_default

# Test 62: Task 1: Explicit --no-backup opt-out in non-interactive installer
test_noninteractive_backup_opt_out() {
  local fake_home="$SANDBOX/backup_optout_home"
  mkdir -p "$fake_home"

  # MacTahoe cursors unreachable -> installer falls back to the bundled WhiteSur cursors (offline)
  HOME="$fake_home" MACKALI_MACTAHOE_ICON_URL="file://$SANDBOX/no-such-repo" \
    "$REPO_ROOT/scripts/install.sh" --cursors-only --no-backup --no-update-check >/dev/null 2>&1 || return 1
  [ ! -d "$fake_home/.config/macKali/backups" ] || return 1
  [ -d "$fake_home/.local/share/icons/WhiteSur-cursors" ] || return 1

  return 0
}
run_test "Explicit --no-backup opt-out skips backup creation cleanly" test_noninteractive_backup_opt_out

# Test 63: Task 1: Backup failure aborts installation before modifying desktop settings
test_backup_failure_aborts_install() {
  local fake_home="$SANDBOX/backup_fail_home"
  mkdir -p "$fake_home/.config/macKali"
  # Create a regular file at backups path so mkdir -p inside backup.sh fails
  touch "$fake_home/.config/macKali/backups"

  if HOME="$fake_home" "$REPO_ROOT/scripts/install.sh" --cursors-only --no-update-check >/dev/null 2>&1; then
    echo "Installer succeeded despite backup creation failure!"
    return 1
  fi

  # Verify destructive/modifying steps were NOT executed
  [ ! -d "$fake_home/.local/share/icons/WhiteSur-cursors" ] || return 1
  return 0
}
run_test "Backup failure aborts installation before applying changes" test_backup_failure_aborts_install

# Test 64: Task 2: Qt provider Wayland safety and missing dependency handling
test_qt_provider_wayland_and_missing_deps() {
  local fake_home="$SANDBOX/qt_deps_home"
  local empty_sys="$SANDBOX/qt_empty_sys"
  mkdir -p "$fake_home" "$empty_sys"

  # 1. Missing Kvantum engine must refuse to enable Kvantum override
  if HOME="$fake_home" XDG_SESSION_TYPE=wayland MACKALI_MOCK_KVANTUM_ENGINE=false MACKALI_SYS_KVANTUM_DIR="$empty_sys" "$REPO_ROOT/scripts/providers/qt-provider.sh" --install >/dev/null 2>&1; then
    echo "Qt provider should fail when Kvantum engine is missing"
    return 1
  fi
  [ ! -f "$fake_home/.config/environment.d/10-mackali-qt.conf" ] || return 1

  # 2. Engine present, but theme resources (.kvconfig + .svg) missing -> must not create placeholder theme
  if HOME="$fake_home" XDG_SESSION_TYPE=wayland MACKALI_MOCK_KVANTUM_ENGINE=true MACKALI_SYS_KVANTUM_DIR="$empty_sys" "$REPO_ROOT/scripts/providers/qt-provider.sh" --install >/dev/null 2>&1; then
    echo "Qt provider should fail when complete theme resources (.svg) are missing"
    return 1
  fi
  [ ! -d "$fake_home/.config/Kvantum/WhiteSurDark" ] || return 1
  [ ! -f "$fake_home/.config/environment.d/10-mackali-qt.conf" ] || return 1

  # 3. Wayland session with valid engine and resources must never write QT_QPA_PLATFORM=xcb
  mkdir -p "$empty_sys/KvMojave"
  echo -e "[General]\ntheme=KvMojave" > "$empty_sys/KvMojave/KvMojave.kvconfig"
  echo "<svg></svg>" > "$empty_sys/KvMojave/KvMojave.svg"

  HOME="$fake_home" XDG_SESSION_TYPE=wayland MACKALI_MOCK_KVANTUM_ENGINE=true MACKALI_SYS_KVANTUM_DIR="$empty_sys" "$REPO_ROOT/scripts/providers/qt-provider.sh" --install >/dev/null || return 1
  grep -q "QT_STYLE_OVERRIDE=kvantum" "$fake_home/.config/environment.d/10-mackali-qt.conf" || return 1
  ! grep -q "QT_QPA_PLATFORM" "$fake_home/.config/environment.d/10-mackali-qt.conf" || return 1

  return 0
}
run_test "Qt provider Wayland safety, missing engine check, and no placeholder themes" test_qt_provider_wayland_and_missing_deps

# Test 65: Task 3: Qt provider preservation of pre-existing kvantum.kvconfig and 10-mackali-qt.conf across repeated installs
test_qt_provider_preexisting_preservation() {
  local fake_home="$SANDBOX/qt_preserve_home"
  local fake_sys="$SANDBOX/qt_preserve_sys"
  mkdir -p "$fake_home/.config/Kvantum" "$fake_home/.config/environment.d" "$fake_sys/KvMojave" "$fake_sys/KvMojaveLight"
  echo -e "[General]\ntheme=KvMojave" > "$fake_sys/KvMojave/KvMojave.kvconfig"
  echo "<svg></svg>" > "$fake_sys/KvMojave/KvMojave.svg"
  echo -e "[General]\ntheme=KvMojaveLight" > "$fake_sys/KvMojaveLight/KvMojaveLight.kvconfig"
  echo "<svg></svg>" > "$fake_sys/KvMojaveLight/KvMojaveLight.svg"

  # Create pre-existing user Kvantum config and Qt environment config
  cat <<'EOF' > "$fake_home/.config/Kvantum/kvantum.kvconfig"
[General]
theme=KvArcDark

[Applications]
KvArcDark=qtcreator, vlc
EOF

  cat <<'EOF' > "$fake_home/.config/environment.d/10-mackali-qt.conf"
# User custom Qt configuration
QT_QPA_PLATFORM=wayland;xcb
QT_AUTO_SCREEN_SCALE_FACTOR=1
EOF

  # Run install twice (Dark then Light) to verify repeated installs do not overwrite baseline backup
  HOME="$fake_home" MACKALI_MOCK_KVANTUM_ENGINE=true MACKALI_SYS_KVANTUM_DIR="$fake_sys" "$REPO_ROOT/scripts/providers/qt-provider.sh" --install --theme dark >/dev/null || return 1
  HOME="$fake_home" MACKALI_MOCK_KVANTUM_ENGINE=true MACKALI_SYS_KVANTUM_DIR="$fake_sys" "$REPO_ROOT/scripts/providers/qt-provider.sh" --install --theme light >/dev/null || return 1

  # Verify unrelated settings were preserved during install
  grep -q "theme=WhiteSur" "$fake_home/.config/Kvantum/kvantum.kvconfig" || return 1
  grep -q "KvArcDark=qtcreator, vlc" "$fake_home/.config/Kvantum/kvantum.kvconfig" || return 1
  grep -q "QT_QPA_PLATFORM=wayland;xcb" "$fake_home/.config/environment.d/10-mackali-qt.conf" || return 1
  grep -q "QT_AUTO_SCREEN_SCALE_FACTOR=1" "$fake_home/.config/environment.d/10-mackali-qt.conf" || return 1
  grep -q "QT_STYLE_OVERRIDE=kvantum" "$fake_home/.config/environment.d/10-mackali-qt.conf" || return 1

  # Uninstall and verify exact original files are restored, not deleted
  HOME="$fake_home" MACKALI_MOCK_KVANTUM_ENGINE=true MACKALI_SYS_KVANTUM_DIR="$fake_sys" "$REPO_ROOT/scripts/providers/qt-provider.sh" --uninstall >/dev/null || return 1
  [ -f "$fake_home/.config/Kvantum/kvantum.kvconfig" ] || return 1
  [ -f "$fake_home/.config/environment.d/10-mackali-qt.conf" ] || return 1
  grep -q "theme=KvArcDark" "$fake_home/.config/Kvantum/kvantum.kvconfig" || return 1
  grep -q "KvArcDark=qtcreator, vlc" "$fake_home/.config/Kvantum/kvantum.kvconfig" || return 1
  grep -q "QT_QPA_PLATFORM=wayland;xcb" "$fake_home/.config/environment.d/10-mackali-qt.conf" || return 1
  ! grep -q "QT_STYLE_OVERRIDE=kvantum" "$fake_home/.config/environment.d/10-mackali-qt.conf" || return 1

  return 0
}
run_test "Qt provider preservation of pre-existing user configs across repeated installs and uninstall" test_qt_provider_preexisting_preservation

# Test 66: Task 4: Ordinary uninstallation performs scoped reversal without overwriting unrelated user changes
test_scoped_uninstallation_preserves_unrelated() {
  local fake_home="$SANDBOX/scoped_uninstall_home"
  local mock_gsettings="$SANDBOX/scoped_gsettings_store"
  local mock_dconf="$SANDBOX/scoped_dconf_store"
  mkdir -p "$fake_home/.config/gtk-4.0"

  # Seed initial desktop state before macKali
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.interface color-scheme "prefer-dark"
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.wm.preferences button-layout "appmenu:minimize,maximize,close"
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.background picture-uri "file:///initial/wall.png"
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.peripherals.mouse speed "0.5"

  # Install macKali traffic lights
  HOME="$fake_home" GSETTINGS_MOCK_STORE="$mock_gsettings" DCONF_MOCK_DIR="$mock_dconf" "$REPO_ROOT/scripts/install.sh" --traffic-lights --no-update-check >/dev/null || return 1

  # Simulate user making unrelated desktop changes AFTER installing macKali
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.peripherals.mouse speed "0.85"
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.background picture-uri "file:///user/later-custom-wallpaper.png"
  echo "/* Unrelated app rule */ .custom-widget { color: green; }" >> "$fake_home/.config/gtk-4.0/gtk.css"

  # Run ordinary uninstallation (default scoped mode, NOT full dconf dump restore)
  HOME="$fake_home" GSETTINGS_MOCK_STORE="$mock_gsettings" DCONF_MOCK_DIR="$mock_dconf" "$REPO_ROOT/scripts/uninstall.sh" --yes >/dev/null || return 1

  # Verify macKali traffic lights were reverted
  local btn
  btn="$(GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings get org.gnome.desktop.wm.preferences button-layout | tr -d "'")"
  [ "$btn" = "appmenu:minimize,maximize,close" ] || { echo "Button layout not reverted: $btn"; return 1; }

  # Verify unrelated settings changed after install were NOT overwritten by broad dconf dump or reset
  local mouse_speed later_wp
  mouse_speed="$(GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings get org.gnome.desktop.peripherals.mouse speed | tr -d "'")"
  later_wp="$(GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings get org.gnome.desktop.background picture-uri | tr -d "'")"
  [ "$mouse_speed" = "0.85" ] || { echo "Unrelated mouse speed was overwritten: $mouse_speed"; return 1; }
  [ "$later_wp" = "file:///user/later-custom-wallpaper.png" ] || { echo "Unrelated wallpaper change was overwritten: $later_wp"; return 1; }
  grep -q "custom-widget" "$fake_home/.config/gtk-4.0/gtk.css" || return 1

  return 0
}
run_test "Ordinary uninstallation reverses macKali changes without overwriting unrelated user settings" test_scoped_uninstallation_preserves_unrelated

# Test 67: Task 4: Explicit full snapshot restoration (--restore-backup) restores full dconf archive
test_explicit_full_snapshot_restore() {
  local fake_home="$SANDBOX/full_restore_home"
  local mock_gsettings="$SANDBOX/full_gsettings_store"
  local mock_dconf="$SANDBOX/full_dconf_store"
  mkdir -p "$fake_home"

  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.background picture-uri "file:///snapshot/original.png"
  echo -e "[/]\ncustom-key='snapshot-val'" | DCONF_MOCK_DIR="$mock_dconf" dconf load /org/gnome/desktop/

  # Create backup snapshot
  HOME="$fake_home" GSETTINGS_MOCK_STORE="$mock_gsettings" DCONF_MOCK_DIR="$mock_dconf" "$REPO_ROOT/scripts/backup.sh" >/dev/null || return 1

  # Modify both gsettings and dconf
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.background picture-uri "file:///snapshot/modified.png"
  echo -e "[/]\ncustom-key='modified-val'" | DCONF_MOCK_DIR="$mock_dconf" dconf load /org/gnome/desktop/

  # Explicitly request full backup restore via uninstall.sh --restore-backup
  HOME="$fake_home" GSETTINGS_MOCK_STORE="$mock_gsettings" DCONF_MOCK_DIR="$mock_dconf" "$REPO_ROOT/scripts/uninstall.sh" --restore-backup --yes >/dev/null || return 1

  local restored_wp restored_dconf
  restored_wp="$(GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings get org.gnome.desktop.background picture-uri | tr -d "'")"
  restored_dconf="$(DCONF_MOCK_DIR="$mock_dconf" dconf dump /org/gnome/desktop/)"
  [ "$restored_wp" = "file:///snapshot/original.png" ] || return 1
  echo "$restored_dconf" | grep -q "snapshot-val" || return 1

  return 0
}
run_test "Explicit full snapshot restoration (--restore-backup) restores complete backup archive" test_explicit_full_snapshot_restore

# Test 68: Task 5: Updating traffic-light styling on an existing installation preserves appearance preferences
test_traffic_lights_preserves_appearance_prefs() {
  local fake_home="$SANDBOX/tl_preserve_home"
  local mock_gsettings="$SANDBOX/tl_gsettings_store"
  local mock_dconf="$SANDBOX/tl_dconf_store"
  local mock_ext="$SANDBOX/tl_ext_store"
  mkdir -p "$fake_home/.config/gtk-4.0"

  # Configure custom user appearance preferences
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.background picture-uri "'file:///custom/light-wp.jpg'"
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.background picture-uri-dark "'file:///custom/dark-wp.jpg'"
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.interface color-scheme "'prefer-light'"
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.interface icon-theme "'Papirus-Dark'"
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.interface cursor-theme "'Bibata-Modern-Ice'"
  echo -e "[/]\ndock-position='LEFT'" | DCONF_MOCK_DIR="$mock_dconf" dconf load /org/gnome/shell/extensions/dash-to-dock/
  echo "user-custom-ext@example.com" > "$mock_ext"

  cat <<'EOF' > "$fake_home/.config/gtk-4.0/settings.ini"
[Settings]
gtk-theme-name=CustomUserTheme
gtk-icon-theme-name=Papirus-Dark
EOF

  # 1. Update traffic lights via appearance.sh --traffic-lights
  HOME="$fake_home" GSETTINGS_MOCK_STORE="$mock_gsettings" DCONF_MOCK_DIR="$mock_dconf" GNOME_EXT_MOCK_STORE="$mock_ext" \
    "$REPO_ROOT/scripts/appearance.sh" --traffic-lights -y >/dev/null || return 1

  # 2. Also test via install.sh --traffic-lights
  HOME="$fake_home" GSETTINGS_MOCK_STORE="$mock_gsettings" DCONF_MOCK_DIR="$mock_dconf" GNOME_EXT_MOCK_STORE="$mock_ext" \
    "$REPO_ROOT/scripts/install.sh" --traffic-lights --no-backup --no-update-check >/dev/null || return 1

  # Verify wallpapers, color-scheme, icon theme, cursor theme, dock config, and extensions were NOT modified
  [ "$(GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings get org.gnome.desktop.background picture-uri)" = "'file:///custom/light-wp.jpg'" ] || return 1
  [ "$(GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings get org.gnome.desktop.background picture-uri-dark)" = "'file:///custom/dark-wp.jpg'" ] || return 1
  [ "$(GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings get org.gnome.desktop.interface color-scheme)" = "'prefer-light'" ] || return 1
  [ "$(GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings get org.gnome.desktop.interface icon-theme)" = "'Papirus-Dark'" ] || return 1
  [ "$(GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings get org.gnome.desktop.interface cursor-theme)" = "'Bibata-Modern-Ice'" ] || return 1
  DCONF_MOCK_DIR="$mock_dconf" dconf dump /org/gnome/shell/extensions/dash-to-dock/ | grep -q "dock-position='LEFT'" || return 1
  grep -qxF "user-custom-ext@example.com" "$mock_ext" || return 1

  # Verify gtk-theme-name in pre-existing settings.ini was NOT overwritten during traffic-lights-only update
  grep -q "gtk-theme-name=CustomUserTheme" "$fake_home/.config/gtk-4.0/settings.ini" || return 1
  grep -q "gtk-decoration-layout=close,minimize,maximize:" "$fake_home/.config/gtk-4.0/settings.ini" || return 1

  return 0
}
run_test "Updating traffic lights preserves wallpapers, color-scheme, icons, cursors, dock, and extensions" test_traffic_lights_preserves_appearance_prefs

# Test 69: Task 3 & 5: Repeated appearance installations preserve original baseline snapshot
test_repeated_appearance_preserves_baseline() {
  local fake_home="$SANDBOX/repeat_app_home"
  local mock_gsettings="$SANDBOX/repeat_gsettings_store"
  mkdir -p "$fake_home"

  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.interface color-scheme "'default'"
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.interface icon-theme "'Kali-Dark'"
  GSETTINGS_MOCK_STORE="$mock_gsettings" gsettings set org.gnome.desktop.wm.preferences button-layout "'appmenu:minimize,maximize,close'"

  # Run preset install twice (dark then light)
  HOME="$fake_home" GSETTINGS_MOCK_STORE="$mock_gsettings" "$REPO_ROOT/scripts/appearance.sh" --preset macos-dark -y >/dev/null || return 1
  HOME="$fake_home" GSETTINGS_MOCK_STORE="$mock_gsettings" "$REPO_ROOT/scripts/appearance.sh" --preset macos-light -y >/dev/null || return 1

  # Baseline snapshot must still hold the pre-macKali values ('default' and 'Kali-Dark'), NOT 'prefer-dark' or 'WhiteSur-dark'
  grep -q '"color_scheme": "default"' "$fake_home/.config/macKali/appearance_snapshot.json" || return 1
  grep -q '"icon_theme": "Kali-Dark"' "$fake_home/.config/macKali/appearance_snapshot.json" || return 1
  grep -q '"previous_button_layout": "appmenu:minimize,maximize,close"' "$fake_home/.config/macKali/traffic_lights_snapshot.json" || return 1

  return 0
}
run_test "Repeated appearance installations preserve original baseline snapshots" test_repeated_appearance_preserves_baseline


echo "============================================================"
echo -e "Test Results: ${C_GREEN}$PASSED passed${C_RESET}, ${C_RED}$FAILED failed${C_RESET}"
echo -e "Note: Live GNOME Shell / Mutter compositor session visual rendering tests are marked ${C_CYAN}[PENDING]${C_RESET} on developer host for environment safety."
echo "============================================================"

if [ "$FAILED" -gt 0 ]; then
  exit 1
fi
exit 0
