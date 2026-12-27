#!/usr/bin/env bash
# macKali MacTahoe Provider (v2)
# Installs the macOS Tahoe look for the current user from pinned upstream sources:
#   - MacTahoe GTK 3/4 + GNOME Shell themes (prebuilt release archives, SHA-256 checked)
#   - MacTahoe libadwaita CSS for GTK4 apps (~/.config/gtk-4.0/mackali/, switched by @import)
#   - MacTahoe icons and cursors (exact upstream commit, verified by git)
#   - an optional "macKali" app icon overlay built from local icons when present
# Upstream: github.com/vinceliuice/MacTahoe-gtk-theme (MIT), MacTahoe-icon-theme (GPL-3.0).
# Mirrors and tests may override sources and pins with MACKALI_MACTAHOE_GTK_URL,
# MACKALI_MACTAHOE_SHA256_LIGHT/_DARK, MACKALI_MACTAHOE_ICON_URL and MACKALI_MACTAHOE_ICON_COMMIT.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# shellcheck disable=SC1091
source "$REPO_ROOT/scripts/lib/common.sh"

DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
THEME_DIR="$DATA_HOME/themes"
ICON_DIR="$DATA_HOME/icons"
GTK4_THEME_DIR="$CONFIG_HOME/gtk-4.0/mackali"
STATE_DIR="$HOME/.config/macKali"
MANIFEST_FILE="$STATE_DIR/file-manifest.json"

# Pinned upstream versions
GTK_REPO="vinceliuice/MacTahoe-gtk-theme"
GTK_COMMIT="${MACKALI_MACTAHOE_GTK_COMMIT:-0aa2a2ba1e07277a49dae9a3b90881c899d2afbe}"   # tag 2026-09-10
GTK_ARCHIVES=(
  "MacTahoe-Light:${MACKALI_MACTAHOE_SHA256_LIGHT:-cfbc592771b487e51375f28d4a3d25cb94d3abaaaece57d6b371d8186d308991}"
  "MacTahoe-Dark:${MACKALI_MACTAHOE_SHA256_DARK:-08e816e5352247955d1cfa64b44af0aeee77cfbc52b52b4f4d4becf650cf5e15}"
)
GTK_REPO_URL="${MACKALI_MACTAHOE_GTK_REPO_URL:-https://github.com/$GTK_REPO.git}"
ICON_REPO_URL="https://github.com/vinceliuice/MacTahoe-icon-theme.git"
ICON_COMMIT="${MACKALI_MACTAHOE_ICON_COMMIT:-839848b9a8a38a92a6936e30c4abe35cc6f2546d}"  # tag 2026-09-10

GTK_BASE_URL="${MACKALI_MACTAHOE_GTK_URL:-https://raw.githubusercontent.com/$GTK_REPO/$GTK_COMMIT/release}"
ICON_URL="${MACKALI_MACTAHOE_ICON_URL:-$ICON_REPO_URL}"

if [ -n "${MACKALI_APPLE_ASSETS:-}" ]; then
  APPLE_ROOT="$MACKALI_APPLE_ASSETS"
elif [ -d "$DATA_HOME/macKali/apple" ]; then
  APPLE_ROOT="$DATA_HOME/macKali/apple"
else
  APPLE_ROOT="$REPO_ROOT/local-assets/apple"
fi
APPLE_ICONS="$APPLE_ROOT/icons/goldengate"
APPLE_ICONS_ALT="$APPLE_ROOT/icons/tahoe-macosicons"
OVERLAY_MAP="$REPO_ROOT/config/icons/golden-gate-map.tsv"
SHELL_OVERRIDES="$REPO_ROOT/config/shell/mactahoe-overrides.css"

ACTION="check"
DRY_RUN=false
DO_GTK=false
DO_ICONS=false
DO_CURSORS=false
DO_OVERLAY=false
DO_FIREFOX=false
FIREFOX_ROOTS=(
  "$HOME/.mozilla/firefox"
  "${XDG_CONFIG_HOME:-$HOME/.config}/mozilla/firefox"
  "$HOME/snap/firefox/common/.mozilla/firefox"
  "$HOME/.var/app/org.mozilla.firefox/.mozilla/firefox"
)
FIREFOX_THEME_DIR="$STATE_DIR/firefox-chrome"
USERJS_BEGIN="// === BEGIN MACKALI FIREFOX ==="
USERJS_END="// === END MACKALI FIREFOX ==="

print_usage() {
  echo "macKali MacTahoe Provider"
  echo "Usage: $0 [ACTION] [OPTIONS]"
  echo ""
  echo "Actions:"
  echo "  --check        Show what is installed [default]"
  echo "  --install      Install MacTahoe for the current user"
  echo "  --uninstall    Remove everything this provider installed"
  echo ""
  echo "Parts (default: all):"
  echo "  --gtk          GTK 3/4 and GNOME Shell themes, plus libadwaita CSS"
  echo "  --icons        MacTahoe icon theme"
  echo "  --cursors      MacTahoe cursors"
  echo "  --overlay      macKali icon overlay with Apple's app icons (needs local Apple icons)"
  echo "  --firefox      MacTahoe theme for Firefox / Firefox ESR profiles (restart Firefox after)"
  echo ""
  echo "  --dry-run      Show what would happen without changing anything"
  echo "  -h, --help     Show this help message"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check) ACTION="check"; shift ;;
    --install) ACTION="install"; shift ;;
    --uninstall) ACTION="uninstall"; shift ;;
    --gtk) DO_GTK=true; shift ;;
    --icons) DO_ICONS=true; shift ;;
    --cursors) DO_CURSORS=true; shift ;;
    --overlay) DO_OVERLAY=true; shift ;;
    --firefox) DO_FIREFOX=true; shift ;;
    --dry-run) DRY_RUN=true; shift ;;
    -h|--help) print_usage; exit 0 ;;
    *) log_error "Unknown option: $1. Run with --help for usage."; exit 1 ;;
  esac
done

if [ "$DO_GTK" = false ] && [ "$DO_ICONS" = false ] && [ "$DO_CURSORS" = false ] && [ "$DO_OVERLAY" = false ] && [ "$DO_FIREFOX" = false ]; then
  DO_GTK=true; DO_ICONS=true; DO_CURSORS=true; DO_OVERLAY=true; DO_FIREFOX=true
fi

track_path() {
  mkdir -p "$STATE_DIR"
  [ -f "$MANIFEST_FILE" ] || echo "[]" > "$MANIFEST_FILE"
  if has_cmd jq; then
    local tmp
    tmp="$(mktemp)"
    jq --arg d "$1" '. += [$d] | unique' "$MANIFEST_FILE" > "$tmp" && mv "$tmp" "$MANIFEST_FILE"
  fi
}

untrack_path() {
  if [ -f "$MANIFEST_FILE" ] && has_cmd jq; then
    local tmp
    tmp="$(mktemp)"
    jq --arg d "$1" 'map(select(. != $d))' "$MANIFEST_FILE" > "$tmp" && mv "$tmp" "$MANIFEST_FILE"
  fi
}

# Replace a directory only if it is missing or was explicitly installed by macKali
safe_replace_dir() {
  local target="$1"
  if [ -e "$target" ] || [ -L "$target" ]; then
    if ! has_cmd jq || [ ! -f "$MANIFEST_FILE" ] || \
       [ "$(jq --arg d "$target" 'index($d) != null' "$MANIFEST_FILE" 2>/dev/null)" != "true" ]; then
      log_warn "$target already exists and was not installed by macKali; keeping it."
      return 1
    fi
  fi
  rm -rf "$target"
  return 0
}

WORK=""
cleanup_work() { if [ -n "$WORK" ]; then rm -rf "$WORK"; fi; }
trap cleanup_work EXIT INT TERM

install_gtk() {
  if [ "$DRY_RUN" = true ]; then
    local entry
    for entry in "${GTK_ARCHIVES[@]}"; do
      log_info "[DRY-RUN] Would download ${entry%%:*}.tar.xz (MacTahoe ${GTK_COMMIT:0:12}) and require SHA-256 ${entry#*:}"
    done
    log_info "[DRY-RUN] Would install MacTahoe-Light and MacTahoe-Dark to $THEME_DIR"
    log_info "[DRY-RUN] Would install libadwaita CSS to $GTK4_THEME_DIR"
    return 0
  fi
  has_cmd curl || { log_error "curl is required."; return 1; }
  WORK="${WORK:-$(mktemp -d)}"

  local entry name sha got
  for entry in "${GTK_ARCHIVES[@]}"; do
    name="${entry%%:*}"
    sha="${entry#*:}"
    log_info "Downloading $name (MacTahoe ${GTK_COMMIT:0:12})..."
    if ! curl -fsSL --retry 2 "$GTK_BASE_URL/$name.tar.xz" -o "$WORK/$name.tar.xz"; then
      log_error "Failed to download $name.tar.xz"
      return 1
    fi
    got="$(sha256sum "$WORK/$name.tar.xz" | cut -d' ' -f1)"
    if [ "$got" != "$sha" ]; then
      log_error "Security check failed: $name.tar.xz SHA-256 does not match the pinned value."
      log_error "  expected $sha"
      log_error "  received $got"
      return 1
    fi
    mkdir -p "$WORK/x"
    tar -xJf "$WORK/$name.tar.xz" -C "$WORK/x"
    [ -f "$WORK/x/$name/index.theme" ] || { log_error "$name.tar.xz does not contain the expected theme."; return 1; }

    # macKali fixes for MacTahoe's shell theme on a 24px menu bar
    if [ -f "$SHELL_OVERRIDES" ] && [ -f "$WORK/x/$name/gnome-shell/gnome-shell.css" ]; then
      cat "$SHELL_OVERRIDES" >> "$WORK/x/$name/gnome-shell/gnome-shell.css"
    fi

    # macKali window rim highlight and Finder-style Nautilus sidebar polish
    local variant="${name#MacTahoe-}"
    local vlow="${variant,,}"
    if [ -f "$REPO_ROOT/config/gnome/mactahoe-gtk4-${vlow}.css" ] && [ -f "$WORK/x/$name/gtk-4.0/gtk.css" ]; then
      cat "$REPO_ROOT/config/gnome/mactahoe-gtk4-${vlow}.css" >> "$WORK/x/$name/gtk-4.0/gtk.css"
    fi
    if [ -f "$REPO_ROOT/config/gnome/mactahoe-gtk3-${vlow}.css" ] && [ -f "$WORK/x/$name/gtk-3.0/gtk.css" ]; then
      cat "$REPO_ROOT/config/gnome/mactahoe-gtk3-${vlow}.css" >> "$WORK/x/$name/gtk-3.0/gtk.css"
    fi

    mkdir -p "$THEME_DIR"
    if safe_replace_dir "$THEME_DIR/$name"; then
      cp -r "$WORK/x/$name" "$THEME_DIR/$name"
      track_path "$THEME_DIR/$name"
    fi

    # libadwaita copy: CSS + the assets it references, one folder per variant
    mkdir -p "$GTK4_THEME_DIR"
    rm -rf "${GTK4_THEME_DIR:?}/$variant"
    cp -r "$WORK/x/$name/gtk-4.0" "$GTK4_THEME_DIR/$variant"
  done
  track_path "$GTK4_THEME_DIR"
  log_success "Installed MacTahoe GTK and GNOME Shell themes (light and dark)"
}

fetch_icon_repo() {
  [ -n "${ICON_SRC:-}" ] && return 0
  has_cmd git || { log_error "git is required to fetch MacTahoe icons."; return 1; }
  WORK="${WORK:-$(mktemp -d)}"
  log_info "Fetching MacTahoe icons at commit ${ICON_COMMIT:0:12}..."
  if ! (cd "$WORK" && git init -q icons && cd icons && \
        git fetch -q --depth 1 "$ICON_URL" "$ICON_COMMIT" && \
        git -c advice.detachedHead=false checkout -q FETCH_HEAD); then
    log_error "Failed to fetch MacTahoe icons."
    return 1
  fi
  if [ "$(git -C "$WORK/icons" rev-parse HEAD)" != "$ICON_COMMIT" ]; then
    log_error "Security check failed: MacTahoe icon commit does not match the pinned commit."
    return 1
  fi
  ICON_SRC="$WORK/icons"
}

install_icons() {
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would fetch MacTahoe icons at ${ICON_COMMIT:0:12} and install MacTahoe, MacTahoe-light, MacTahoe-dark to $ICON_DIR"
    return 0
  fi
  fetch_icon_repo || return 1
  local t
  for t in MacTahoe MacTahoe-light MacTahoe-dark; do
    if [ -e "$ICON_DIR/$t" ] && ! safe_replace_dir "$ICON_DIR/$t"; then
      log_warn "Skipping MacTahoe icons: $ICON_DIR/$t is not managed by macKali."
      return 0
    fi
  done
  mkdir -p "$ICON_DIR"
  (cd "$ICON_SRC" && bash ./install.sh -d "$ICON_DIR" >/dev/null 2>&1) || { log_error "MacTahoe icon installer failed."; return 1; }
  for t in MacTahoe MacTahoe-light MacTahoe-dark; do
    [ -d "$ICON_DIR/$t" ] && track_path "$ICON_DIR/$t"
  done
  if has_cmd gtk-update-icon-cache; then
    for t in MacTahoe MacTahoe-light MacTahoe-dark; do
      gtk-update-icon-cache -qf "$ICON_DIR/$t" 2>/dev/null || true
    done
  fi
  log_success "Installed MacTahoe icons"
}

install_cursors() {
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would install MacTahoe-cursors and MacTahoe-dark-cursors to $ICON_DIR"
    return 0
  fi
  fetch_icon_repo || return 1
  local pair src name
  for pair in "dist:MacTahoe-cursors" "dist-dark:MacTahoe-dark-cursors"; do
    src="$ICON_SRC/cursors/${pair%%:*}"
    name="${pair#*:}"
    [ -d "$src" ] || { log_warn "Cursor source ${pair%%:*} missing upstream; skipping $name."; continue; }
    if safe_replace_dir "$ICON_DIR/$name"; then
      mkdir -p "$ICON_DIR"
      cp -r "$src" "$ICON_DIR/$name"
      track_path "$ICON_DIR/$name"
    fi
  done
  log_success "Installed MacTahoe cursors"
}

# macKali-Light / macKali-Dark: tiny overlay themes that only replace core app icons
# with Apple's icons and inherit everything else from MacTahoe
install_overlay() {
  if { [ ! -d "$APPLE_ICONS" ] && [ ! -d "$APPLE_ICONS_ALT" ]; } || [ ! -f "$OVERLAY_MAP" ]; then
    log_warn "No local Apple icons at $APPLE_ICONS; skipping the macKali icon overlay."
    return 0
  fi
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would build macKali-Light and macKali-Dark icon overlays from $APPLE_ICONS"
    return 0
  fi

  local dark="$ICON_DIR/macKali-Dark" light="$ICON_DIR/macKali-Light"
  safe_replace_dir "$dark" || return 0
  safe_replace_dir "$light" || return 0
  mkdir -p "$dark/apps/512" "$light"

  local mapped=0 file names n src_icon
  while IFS=$'\t' read -r file names; do
    [ -z "$file" ] || [[ "$file" = \#* ]] && continue
    src_icon=""
    if [ -f "$APPLE_ICONS/$file" ]; then
      src_icon="$APPLE_ICONS/$file"
    elif [ -f "$APPLE_ICONS_ALT/$file" ]; then
      src_icon="$APPLE_ICONS_ALT/$file"
    else
      continue
    fi
    for n in $names; do
      ln -f "$src_icon" "$dark/apps/512/$n.png" 2>/dev/null || cp -fp "$src_icon" "$dark/apps/512/$n.png"
      mapped=$((mapped + 1))
    done
  done < "$OVERLAY_MAP"

  write_overlay_index() {
    cat > "$1/index.theme" <<EOF
[Icon Theme]
Name=$2
Comment=macKali icon overlay on top of $3
Inherits=$3,MacTahoe,hicolor
Directories=apps/512

[apps/512]
Size=512
MinSize=8
MaxSize=1024
Type=Scalable
Context=Applications
EOF
  }
  write_overlay_index "$dark" "macKali-Dark" "MacTahoe-dark"
  ln -sfn "../macKali-Dark/apps" "$light/apps"
  write_overlay_index "$light" "macKali-Light" "MacTahoe-light"

  track_path "$dark"
  track_path "$light"
  if has_cmd gtk-update-icon-cache; then
    gtk-update-icon-cache -qf "$dark" 2>/dev/null || true
    gtk-update-icon-cache -qf "$light" 2>/dev/null || true
  fi
  log_success "Built macKali icon overlays ($mapped app icons)"
}

# Firefox profiles listed in profiles.ini (absolute paths, one per line)
firefox_profiles() {
  local root ini line path rel
  for root in "${FIREFOX_ROOTS[@]}"; do
    ini="$root/profiles.ini"
    [ -f "$ini" ] || continue
    path=""; rel=1
    while IFS= read -r line || [ -n "$line" ]; do
      line="${line%$'\r'}"
      case "$line" in
        \[*) [ -n "$path" ] && { [ "$rel" = 1 ] && echo "$root/$path" || echo "$path"; }; path=""; rel=1 ;;
        Path=*) path="${line#Path=}" ;;
        IsRelative=*) rel="${line#IsRelative=}" ;;
      esac
    done < "$ini"
    [ -n "$path" ] && { [ "$rel" = 1 ] && echo "$root/$path" || echo "$path"; }
  done | while IFS= read -r d; do [ -d "$d" ] && echo "$d" || true; done
}

install_firefox() {
  local profiles
  profiles="$(firefox_profiles)"
  if [ -z "$profiles" ]; then
    log_info "No Firefox profile found; skipping the Firefox theme."
    return 0
  fi
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would install the MacTahoe Firefox theme (MacTahoe ${GTK_COMMIT:0:12}) into:"
    echo "$profiles" | sed 's/^/    /'
    return 0
  fi
  has_cmd git || { log_error "git is required for the Firefox theme."; return 1; }
  WORK="${WORK:-$(mktemp -d)}"
  log_info "Fetching the MacTahoe Firefox theme at commit ${GTK_COMMIT:0:12}..."
  if ! (cd "$WORK" && git init -q gtksrc && cd gtksrc && \
        git fetch -q --depth 1 "$GTK_REPO_URL" "$GTK_COMMIT" && \
        git -c advice.detachedHead=false checkout -q FETCH_HEAD -- other/firefox); then
    log_error "Failed to fetch the MacTahoe Firefox theme."
    return 1
  fi
  if [ "$(git -C "$WORK/gtksrc" rev-parse FETCH_HEAD)" != "$GTK_COMMIT" ]; then
    log_error "Security check failed: MacTahoe GTK commit does not match the pinned commit."
    return 1
  fi
  local src="$WORK/gtksrc/other/firefox"
  rm -rf "$FIREFOX_THEME_DIR"
  mkdir -p "$FIREFOX_THEME_DIR"
  cp -r "$src/MacTahoe" "$FIREFOX_THEME_DIR/"
  cp "$src/customChrome.css" "$src/userChrome.css" "$src/userContent.css" "$FIREFOX_THEME_DIR/"
  # macKali's own traffic lights (glow on hover, no symbols): customChrome.css is imported last
  if [ -f "$REPO_ROOT/config/firefox/mackali-traffic-lights.css" ]; then
    { echo ""; cat "$REPO_ROOT/config/firefox/mackali-traffic-lights.css"; } >> "$FIREFOX_THEME_DIR/customChrome.css"
  fi
  track_path "$FIREFOX_THEME_DIR"

  local prof count=0
  while IFS= read -r prof; do
    # Keep the user's own chrome folder or custom symlink once, then point chrome at the macKali copy
    if { [ -e "$prof/chrome" ] || [ -L "$prof/chrome" ]; } && \
       { [ ! -L "$prof/chrome" ] || [ "$(readlink "$prof/chrome" 2>/dev/null || true)" != "$FIREFOX_THEME_DIR" ]; } && \
       [ ! -e "$prof/chrome.pre-mackali" ] && [ ! -L "$prof/chrome.pre-mackali" ]; then
      mv "$prof/chrome" "$prof/chrome.pre-mackali"
    fi
    if [ -L "$prof/chrome" ] && [ "$(readlink "$prof/chrome" 2>/dev/null || true)" = "$FIREFOX_THEME_DIR" ]; then
      rm -f "$prof/chrome"
    fi
    if [ -e "$prof/chrome" ] || [ -L "$prof/chrome" ]; then
      log_warn "Leaving $prof/chrome alone (pre-existing folder/symlink and a backup already exists)."
      continue
    fi
    ln -s "$FIREFOX_THEME_DIR" "$prof/chrome"
    python3 -I - "$prof/user.js" <<'PYEOF'
import os, re, sys
path = sys.argv[1]
begin, end = "// === BEGIN MACKALI FIREFOX ===", "// === END MACKALI FIREFOX ==="
content = open(path).read() if os.path.exists(path) else ""
content = re.sub(re.escape(begin) + r".*?" + re.escape(end) + r"\n?", "", content, flags=re.DOTALL)
prefs = [
    ("toolkit.legacyUserProfileCustomizations.stylesheets", "true"),
    ("browser.tabs.drawInTitlebar", "true"),
    # Firefox 133+ replaced drawInTitlebar with inTitlebar (0 = system titlebar, 1 = tabs in titlebar)
    ("browser.tabs.inTitlebar", "1"),
    ("svg.context-properties.content.enabled", "true"),
    ("widget.gtk.rounded-bottom-corners.enabled", "true"),
]
block = begin + "\n" + "".join(f'user_pref("{k}", {v});\n' for k, v in prefs) + end + "\n"
if content and not content.endswith("\n"):
    content += "\n"
open(path, "w").write(content + block)
PYEOF
    count=$((count + 1))
  done <<< "$profiles"
  log_success "Installed the MacTahoe Firefox theme in $count profile(s); restart Firefox to see it"
}

uninstall_firefox() {
  local prof
  while IFS= read -r prof; do
    [ -n "$prof" ] || continue
    if [ "$DRY_RUN" = true ]; then
      log_info "[DRY-RUN] Would remove the macKali Firefox theme from $prof"
      continue
    fi
    if [ -L "$prof/chrome" ] && [ "$(readlink "$prof/chrome")" = "$FIREFOX_THEME_DIR" ]; then
      rm -f "$prof/chrome"
      [ -e "$prof/chrome.pre-mackali" ] && mv "$prof/chrome.pre-mackali" "$prof/chrome"
    fi
    if [ -f "$prof/user.js" ] && grep -qF "$USERJS_BEGIN" "$prof/user.js"; then
      python3 -I - "$prof/user.js" <<'PYEOF'
import os, re, sys
path = sys.argv[1]
begin, end = "// === BEGIN MACKALI FIREFOX ===", "// === END MACKALI FIREFOX ==="
content = re.sub(re.escape(begin) + r".*?" + re.escape(end) + r"\n?", "", open(path).read(), flags=re.DOTALL)
if content.strip():
    open(path, "w").write(content)
else:
    os.remove(path)
PYEOF
    fi
  done <<< "$(firefox_profiles)"
}

uninstall_all() {
  uninstall_firefox
  local d
  for d in "$THEME_DIR/MacTahoe-Light" "$THEME_DIR/MacTahoe-Dark" "$GTK4_THEME_DIR" \
           "$ICON_DIR/MacTahoe" "$ICON_DIR/MacTahoe-light" "$ICON_DIR/MacTahoe-dark" \
           "$ICON_DIR/MacTahoe-cursors" "$ICON_DIR/MacTahoe-dark-cursors" \
           "$ICON_DIR/macKali-Dark" "$ICON_DIR/macKali-Light" "$FIREFOX_THEME_DIR"; do
    [ -e "$d" ] || [ -L "$d" ] || continue
    if ! has_cmd jq || [ ! -f "$MANIFEST_FILE" ] || [ "$(jq --arg d "$d" 'index($d) != null' "$MANIFEST_FILE" 2>/dev/null)" != "true" ]; then
      log_info "Keeping $d (not installed by macKali)"
      continue
    fi
    if [ "$DRY_RUN" = true ]; then
      log_info "[DRY-RUN] Would remove $d"
      continue
    fi
    rm -rf "$d"
    untrack_path "$d"
    log_success "Removed $d"
  done
}

show_status() {
  local d
  echo "============================================================"
  echo "                  macKali MacTahoe Status                   "
  echo "============================================================"
  echo "Pinned: GTK ${GTK_COMMIT:0:12}, icons ${ICON_COMMIT:0:12}"
  for d in "$THEME_DIR/MacTahoe-Light" "$THEME_DIR/MacTahoe-Dark" "$GTK4_THEME_DIR/Light" "$GTK4_THEME_DIR/Dark" \
           "$ICON_DIR/MacTahoe" "$ICON_DIR/MacTahoe-dark" "$ICON_DIR/MacTahoe-cursors" "$ICON_DIR/macKali-Dark"; do
    printf "  %-58s %s\n" "$d" "$( [ -e "$d" ] && echo installed || echo -)"
  done
  echo "============================================================"
}

case "$ACTION" in
  check) show_status ;;
  install)
    check_not_root
    log_step "Installing MacTahoe for $USER..."
    rc=0
    if [ "$DO_GTK" = true ]; then install_gtk || rc=1; fi
    if [ "$DO_ICONS" = true ]; then install_icons || rc=1; fi
    if [ "$DO_CURSORS" = true ]; then install_cursors || rc=1; fi
    if [ "$DO_OVERLAY" = true ]; then install_overlay || rc=1; fi
    if [ "$DO_FIREFOX" = true ]; then install_firefox || rc=1; fi
    [ "$DRY_RUN" = true ] && log_info "[DRY-RUN] No files were changed."
    exit $rc
    ;;
  uninstall) uninstall_all ;;
esac
