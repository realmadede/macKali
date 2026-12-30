#!/usr/bin/env bash
# macKali Native File Sharing Provider (RQuickShare for Android + LocalSend for iPhone/All)
# Rootless, 100% local Wi-Fi TCP (20–80 MB/s, zero external relay servers), SHA-256 verified.
#
# Backends:
#   rquickshare  - Native Android Quick Share (Martichou/rquickshare v0.11.5, GPL-3.0, ~6 MB)
#                  Works directly with Android's built-in Quick Share (zero phone app needed).
#   localsend    - Cross-platform LocalSend (localsend/localsend v1.19.1, MIT, ~31 MB)
#                  Works with iPhone, iPad, Mac, Android, Windows, and Linux.
#   both         - Installs both side-by-side (default for --uninstall).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# shellcheck disable=SC1091
source "$REPO_ROOT/scripts/lib/common.sh"

DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
STATE_DIR="$CONFIG_HOME/macKali"
MANIFEST_FILE="$STATE_DIR/file-manifest.json"
BIN_DIR="$HOME/.local/bin"
APPS_DIR="$DATA_HOME/applications"
ICON_TARGET="$DATA_HOME/icons/hicolor/scalable/apps/mackali-airdrop.svg"
NAUTILUS_DIR="$DATA_HOME/nautilus/scripts"

# RQuickShare targets
RQS_DIR="$DATA_HOME/macKali/rquickshare"
RQS_REAL_BIN="$RQS_DIR/rquickshare-bin"
RQS_BIN="$BIN_DIR/rquickshare"
RQS_DESKTOP="$APPS_DIR/io.github.realmadede.macKali.QuickShare.desktop"
RQS_NAUTILUS="$NAUTILUS_DIR/Share via Quick Share"

# LocalSend targets
LS_DIR="$DATA_HOME/macKali/localsend"
LS_BIN="$BIN_DIR/localsend"
LS_APP_LINK="$BIN_DIR/localsend_app"
LS_DESKTOP="$APPS_DIR/io.github.realmadede.macKali.LocalSend.desktop"
LS_NAUTILUS="$NAUTILUS_DIR/Share via LocalSend"

# Pinned upstream releases with verified SHA-256 digests
RQS_VER="v0.11.5"
RQS_URL_239="${MACKALI_RQS_URL_239:-https://github.com/Martichou/rquickshare/releases/download/${RQS_VER}/r-quick-share-main_${RQS_VER}_glibc-2.39_amd64.deb}"
RQS_SHA_239="${MACKALI_RQS_SHA_239:-49085e77e351bcadcb0aff7707d371435ec1cd5a409a1e146e2cf824f48ff189}"
RQS_URL_231="${MACKALI_RQS_URL_231:-https://github.com/Martichou/rquickshare/releases/download/${RQS_VER}/r-quick-share-legacy_${RQS_VER}_glibc-2.31_amd64.deb}"
RQS_SHA_231="${MACKALI_RQS_SHA_231:-136d4824db3562e59a648eef897c7e1d8bb1e577ac24e87306e0a7125787f8c7}"

LS_VER="1.19.1"
LS_URL_X64="${MACKALI_LS_URL_X64:-https://github.com/localsend/localsend/releases/download/v${LS_VER}/LocalSend-${LS_VER}-linux-x86-64.tar.gz}"
LS_SHA_X64="${MACKALI_LS_SHA_X64:-da61fe11af4ce680082206cd8b59dcad214a960dd2336956fea04a7145b8a28e}"
LS_URL_ARM="${MACKALI_LS_URL_ARM:-https://github.com/localsend/localsend/releases/download/v${LS_VER}/LocalSend-${LS_VER}-linux-arm-64.tar.gz}"
LS_SHA_ARM="${MACKALI_LS_SHA_ARM:-1a264c9a762c039803fbf422f57a93448cc4ebf0a58a69dda87e652de6bf34d0}"

ACTION="check"
BACKEND="both"
DRY_RUN=false

usage() {
  cat <<EOF
macKali Native File Sharing Provider (Quick Share + LocalSend)
Usage: $0 [ACTION] [OPTIONS]

Actions:
  --check                       Show installation status (default)
  --install                     Install selected backend(s) rootlessly with SHA-256 verification
  --uninstall                   Remove selected backend(s) cleanly

Options:
  --backend rquickshare|localsend|both   Target backend [default: both]
  --dry-run                              Preview without downloading or changing anything
  -h, --help                             Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check) ACTION="check"; shift ;;
    --install) ACTION="install"; shift ;;
    --uninstall|--revert) ACTION="uninstall"; shift ;;
    --backend)
      BACKEND="${2:-}"
      case "$BACKEND" in
        rquickshare|localsend|both) ;;
        *) log_error "Invalid backend: '$BACKEND' (expected rquickshare, localsend, or both)"; exit 1 ;;
      esac
      shift 2
      ;;
    --dry-run) DRY_RUN=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) log_error "Unknown option: $1"; usage; exit 1 ;;
  esac
done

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

install_shared_icon() {
  if [ -f "$REPO_ROOT/assets/airdrop.svg" ]; then
    mkdir -p "$(dirname "$ICON_TARGET")"
    install -m 0644 "$REPO_ROOT/assets/airdrop.svg" "$ICON_TARGET"
    manifest_add "$ICON_TARGET"
    if has_cmd gtk-update-icon-cache; then
      gtk-update-icon-cache -q -t -f "$DATA_HOME/icons/hicolor" 2>/dev/null || true
    fi
    echo "mackali-airdrop"
  else
    echo "network-wireless-symbolic"
  fi
}

glibc_at_least_239() {
  local ver major minor
  ver="$(ldd --version 2>/dev/null | awk 'NR==1 { print $NF }')"
  [[ "$ver" =~ ^[0-9]+\.[0-9]+$ ]] || ver="2.39"
  major="${ver%%.*}"
  minor="${ver#*.}"
  [ "$major" -gt 2 ] || { [ "$major" -eq 2 ] && [ "$minor" -ge 39 ]; }
}

# Distro-agnostic rootless .deb extractor (works on Debian/Kali/Ubuntu via dpkg-deb,
# and on Fedora/Arch via pure-Python ar parser + tar with zero extra packages).
extract_deb_rootless() {
  local deb="$1" dest="$2"
  mkdir -p "$dest"
  if has_cmd dpkg-deb; then
    dpkg-deb -x "$deb" "$dest"
    return 0
  fi
  if has_cmd python3; then
    local data_tar
    data_tar="$(python3 - "$deb" "$dest" <<'PYEOF'
import os, sys
deb, outdir = sys.argv[1], sys.argv[2]
with open(deb, "rb") as f:
    if f.read(8) != b"!<arch>\n":
        raise SystemExit("Not a valid .deb archive")
    while True:
        hdr = f.read(60)
        if len(hdr) < 60:
            break
        name = hdr[:16].decode("ascii", errors="ignore").strip().rstrip("/")
        size = int(hdr[48:58].decode("ascii").strip())
        payload = f.read(size)
        if size % 2 == 1:
            f.read(1)
        if name.startswith("data.tar"):
            out = os.path.join(outdir, name)
            with open(out, "wb") as o:
                o.write(payload)
            print(out)
            break
PYEOF
    )"
    [ -n "$data_tar" ] && [ -f "$data_tar" ] || { log_error "Could not find data.tar inside .deb"; return 1; }
    tar -xf "$data_tar" -C "$dest"
    rm -f "$data_tar"
    return 0
  fi
  log_error "Either dpkg-deb or python3 is required to extract $deb."
  return 1
}

install_rquickshare() {
  local arch="${MACKALI_ARCH:-$(uname -m)}"
  if [ "$arch" != "x86_64" ]; then
    log_error "RQuickShare Linux prebuilt binaries currently support x86_64 only (detected: $arch). Use LocalSend on $arch."
    return 1
  fi

  local url sha variant
  if glibc_at_least_239; then
    url="$RQS_URL_239"; sha="$RQS_SHA_239"; variant="glibc-2.39"
  else
    url="$RQS_URL_231"; sha="$RQS_SHA_231"; variant="glibc-2.31"
  fi

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would download RQuickShare ${RQS_VER} (${variant}) from $url"
    log_info "[DRY-RUN] Would verify SHA-256 $sha and install $RQS_BIN, $RQS_DESKTOP, $RQS_NAUTILUS"
    return 0
  fi

  has_cmd curl && has_cmd sha256sum || { log_error "curl and sha256sum are required."; return 1; }

  local work got
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' RETURN

  log_step "Downloading RQuickShare ${RQS_VER} (${variant}, ~6 MB)..."
  if ! curl -fsSL --connect-timeout 15 --max-time 120 "$url" -o "$work/rqs.deb"; then
    log_error "Failed to download RQuickShare from $url"
    return 1
  fi
  got="$(sha256sum "$work/rqs.deb" | cut -d' ' -f1)"
  if [ "$got" != "$sha" ]; then
    log_error "Security check failed: RQuickShare SHA-256 mismatch."
    log_error "  expected $sha"
    log_error "  received $got"
    return 1
  fi

  extract_deb_rootless "$work/rqs.deb" "$work/out"
  local bin_src="$work/out/usr/bin/rquickshare"
  [ -f "$bin_src" ] || { log_error "rquickshare binary not found in package."; return 1; }

  mkdir -p "$RQS_DIR" "$BIN_DIR" "$APPS_DIR" "$NAUTILUS_DIR"
  install -m 0755 "$bin_src" "$RQS_REAL_BIN.new"
  mv -f "$RQS_REAL_BIN.new" "$RQS_REAL_BIN"
  manifest_add "$RQS_DIR"

  # Wrapper works around two upstream Linux issues in RQuickShare (Tauri/tao 0.31.1 + WebKitGTK 4.1):
  #  1) tao's Wayland WlHeader hardcodes right-side window buttons ("menu:minimize,close");
  #     GDK_BACKEND=x11 lets Mutter draw native left-side circular traffic lights.
  #  2) WebKitGTK 4.1 DMA-BUF renderer can stall several seconds on Wayland/Mesa startup.
  cat > "$RQS_BIN.new" <<EOF
#!/usr/bin/env bash
export GDK_BACKEND="\${MACKALI_RQS_GDK_BACKEND:-x11}"
export WEBKIT_DISABLE_DMABUF_RENDERER="\${WEBKIT_DISABLE_DMABUF_RENDERER:-1}"
exec "$RQS_REAL_BIN" "\$@"
EOF
  chmod 0755 "$RQS_BIN.new"
  mv -f "$RQS_BIN.new" "$RQS_BIN"
  manifest_add "$RQS_BIN"

  local icon_name
  icon_name="$(install_shared_icon)"

  cat > "$RQS_DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=Quick Share
GenericName=Android Quick Share (RQuickShare)
Comment=Send and receive files natively with Android phones over Wi-Fi (no phone app required)
Exec="$RQS_BIN" %F
Icon=$icon_name
Categories=Network;FileTransfer;Utility;
Keywords=quickshare;rquickshare;airdrop;android;share;transfer;send;wifi;
StartupNotify=true
StartupWMClass=rquickshare
EOF
  manifest_add "$RQS_DESKTOP"

  cat > "$RQS_NAUTILUS" <<EOF
#!/usr/bin/env bash
set -e
files=()
if [ -n "\${NAUTILUS_SCRIPT_SELECTED_FILE_PATHS:-}" ]; then
  while IFS= read -r line; do
    [ -n "\$line" ] && files+=("\$line")
  done <<< "\$NAUTILUS_SCRIPT_SELECTED_FILE_PATHS"
fi
exec "$RQS_BIN" "\${files[@]}"
EOF
  chmod 0755 "$RQS_NAUTILUS"
  manifest_add "$RQS_NAUTILUS"

  if has_cmd update-desktop-database; then
    update-desktop-database -q "$APPS_DIR" 2>/dev/null || true
  fi
  log_success "Installed Quick Share (RQuickShare ${RQS_VER}) for Android"
}

install_localsend() {
  local arch="${MACKALI_ARCH:-$(uname -m)}"
  [ "$arch" = "arm64" ] && arch="aarch64"

  local url sha
  case "$arch" in
    x86_64)  url="$LS_URL_X64"; sha="$LS_SHA_X64" ;;
    aarch64) url="$LS_URL_ARM"; sha="$LS_SHA_ARM" ;;
    *) log_error "Unsupported architecture for LocalSend: $arch"; return 1 ;;
  esac

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would download LocalSend v${LS_VER} (${arch}) from $url"
    log_info "[DRY-RUN] Would verify SHA-256 $sha and install to $LS_DIR"
    return 0
  fi

  has_cmd curl && has_cmd sha256sum && has_cmd tar || { log_error "curl, sha256sum, and tar are required."; return 1; }

  local work got
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' RETURN

  log_step "Downloading LocalSend v${LS_VER} (${arch}, ~31 MB)..."
  if ! curl -fsSL --connect-timeout 15 --max-time 300 "$url" -o "$work/localsend.tar.gz"; then
    log_error "Failed to download LocalSend from $url"
    return 1
  fi
  got="$(sha256sum "$work/localsend.tar.gz" | cut -d' ' -f1)"
  if [ "$got" != "$sha" ]; then
    log_error "Security check failed: LocalSend SHA-256 mismatch."
    log_error "  expected $sha"
    log_error "  received $got"
    return 1
  fi

  # Guard against path traversal before extracting
  local listing
  listing="$(tar -tzf "$work/localsend.tar.gz")"
  if printf '%s\n' "$listing" | grep -Eq '(^/|(^|/)\.\.(/|$))'; then
    log_error "Security check failed: LocalSend archive contains unsafe paths."
    return 1
  fi

  mkdir -p "$work/out"
  tar -xzf "$work/localsend.tar.gz" -C "$work/out"
  local app_bin=""
  app_bin="$(find "$work/out" -maxdepth 2 -type f -name 'localsend_app' | head -n 1 || true)"
  [ -n "$app_bin" ] || { log_error "localsend_app binary not found in archive."; return 1; }
  local app_root
  app_root="$(dirname "$app_bin")"

  mkdir -p "$(dirname "$LS_DIR")" "$BIN_DIR" "$APPS_DIR" "$NAUTILUS_DIR"
  rm -rf "$LS_DIR"
  mv "$app_root" "$LS_DIR"
  chmod 0755 "$LS_DIR/localsend_app"
  manifest_add "$LS_DIR"

  cat > "$LS_BIN.new" <<EOF
#!/usr/bin/env bash
exec "$LS_DIR/localsend_app" "\$@"
EOF
  chmod 0755 "$LS_BIN.new"
  mv -f "$LS_BIN.new" "$LS_BIN"
  ln -sfn "$LS_BIN" "$LS_APP_LINK"
  manifest_add "$LS_BIN"
  manifest_add "$LS_APP_LINK"

  local icon_name
  icon_name="$(install_shared_icon)"

  cat > "$LS_DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=LocalSend
GenericName=Local File Sharing (iPhone & All Devices)
Comment=Fast local Wi-Fi file sharing with iPhone, iPad, Mac, Android, Windows, and Linux
Exec="$LS_BIN" %F
Icon=$icon_name
Categories=Network;FileTransfer;Utility;
Keywords=localsend;airdrop;iphone;ios;android;share;transfer;send;wifi;
StartupNotify=true
StartupWMClass=localsend_app
EOF
  manifest_add "$LS_DESKTOP"

  cat > "$LS_NAUTILUS" <<EOF
#!/usr/bin/env bash
set -e
files=()
if [ -n "\${NAUTILUS_SCRIPT_SELECTED_FILE_PATHS:-}" ]; then
  while IFS= read -r line; do
    [ -n "\$line" ] && files+=("\$line")
  done <<< "\$NAUTILUS_SCRIPT_SELECTED_FILE_PATHS"
fi
exec "$LS_BIN" "\${files[@]}"
EOF
  chmod 0755 "$LS_NAUTILUS"
  manifest_add "$LS_NAUTILUS"

  if has_cmd update-desktop-database; then
    update-desktop-database -q "$APPS_DIR" 2>/dev/null || true
  fi
  log_success "Installed LocalSend v${LS_VER} (iPhone, Android, Mac, Windows & Linux)"
}

uninstall_rquickshare() {
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would remove Quick Share ($RQS_BIN, $RQS_DESKTOP, $RQS_NAUTILUS)"
    return 0
  fi
  pkill -f "^${RQS_REAL_BIN}" 2>/dev/null || true
  pkill -f "^${RQS_BIN}" 2>/dev/null || true
  rm -rf "$RQS_DIR" "$RQS_BIN" "$RQS_DESKTOP" "$RQS_NAUTILUS"
  manifest_remove "$RQS_DIR"
  manifest_remove "$RQS_BIN"
  manifest_remove "$RQS_DESKTOP"
  manifest_remove "$RQS_NAUTILUS"
  log_success "Removed Quick Share (RQuickShare)"
}

uninstall_localsend() {
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would remove LocalSend ($LS_DIR, $LS_BIN, $LS_DESKTOP, $LS_NAUTILUS)"
    return 0
  fi
  pkill -f "^${LS_DIR}/localsend_app" 2>/dev/null || true
  rm -rf "$LS_DIR" "$LS_BIN" "$LS_APP_LINK" "$LS_DESKTOP" "$LS_NAUTILUS"
  manifest_remove "$LS_DIR"
  manifest_remove "$LS_BIN"
  manifest_remove "$LS_APP_LINK"
  manifest_remove "$LS_DESKTOP"
  manifest_remove "$LS_NAUTILUS"
  log_success "Removed LocalSend"
}

cleanup_icon_if_unused() {
  if [ ! -e "$RQS_BIN" ] && [ ! -e "$LS_BIN" ]; then
    rm -f "$ICON_TARGET"
    manifest_remove "$ICON_TARGET"
    if has_cmd gtk-update-icon-cache; then
      gtk-update-icon-cache -q -t -f "$DATA_HOME/icons/hicolor" 2>/dev/null || true
    fi
  fi
  if has_cmd update-desktop-database; then
    update-desktop-database -q "$APPS_DIR" 2>/dev/null || true
  fi
}

do_check() {
  if [ -x "$RQS_BIN" ] || has_cmd rquickshare; then
    echo "Quick Share (Android): installed"
  else
    echo "Quick Share (Android): not installed"
  fi
  if [ -x "$LS_BIN" ] || has_cmd localsend_app || has_cmd localsend; then
    echo "LocalSend (iPhone & All): installed"
  else
    echo "LocalSend (iPhone & All): not installed"
  fi
}

case "$ACTION" in
  check) do_check ;;
  install)
    case "$BACKEND" in
      rquickshare) install_rquickshare ;;
      localsend)   install_localsend ;;
      both)        install_rquickshare; install_localsend ;;
    esac
    ;;
  uninstall)
    case "$BACKEND" in
      rquickshare) uninstall_rquickshare ;;
      localsend)   uninstall_localsend ;;
      both)        uninstall_rquickshare; uninstall_localsend ;;
    esac
    cleanup_icon_if_unused
    ;;
esac
