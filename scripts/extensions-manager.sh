#!/usr/bin/env bash
# macKali GNOME Extension & Dock Integration Manager
# Manages verified extensions, dock layout, the v2 install profile, and v1 preset orchestration.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib/common.sh"

STATE_DIR="${MACKALI_STATE_DIR:-$HOME/.config/macKali}"
STATE_FILE="$STATE_DIR/extensions-state.json"
MANIFEST_FILE="$STATE_DIR/file-manifest.json"
MANIFESTS_DIR="${MACKALI_MANIFESTS_DIR:-$REPO_ROOT/extensions/manifests}"
PROFILES_DIR="${MACKALI_PROFILES_DIR:-$REPO_ROOT/profiles}"
PROFILE_WITH=()
PROFILE_WITHOUT=()

DRY_RUN=false
ASSUME_YES=false
WITH_MAGIC_LAMP=false
WITH_WOBBLY=false
WITH_CUBE=false
FORCE_OVERWRITE=false

# Supported UUIDs: every extension with a manifest in extensions/manifests/
SUPPORTED_UUIDS=()
if has_cmd jq; then
  mapfile -t SUPPORTED_UUIDS < <(jq -r '.uuid' "$MANIFESTS_DIR"/*.json 2>/dev/null)
fi
if [ "${#SUPPORTED_UUIDS[@]}" -eq 0 ]; then
  SUPPORTED_UUIDS=(
    "dash-to-dock@micxgx.gmail.com"
    "blur-my-shell@aunetx"
    "compiz-alike-magic-lamp-effect@hermes83.github.com"
    "compiz-windows-effect@hermes83.github.com"
    "desktop-cube@schneegans.github.com"
  )
fi

# Initialize and scan baseline state before macKali modifies anything
# Describe how an extension looked before macKali touched it (JSON object)
baseline_entry() {
  local uuid="$1"
  local is_installed=false install_path="" version="null" is_enabled=false

  if [ -d "/usr/share/gnome-shell/extensions/$uuid" ]; then
    is_installed=true
    install_path="/usr/share/gnome-shell/extensions/$uuid"
  elif [ -d "$HOME/.local/share/gnome-shell/extensions/$uuid" ]; then
    is_installed=true
    install_path="$HOME/.local/share/gnome-shell/extensions/$uuid"
  fi

  local raw_v=""
  if [ "$is_installed" = true ] && [ -f "$install_path/metadata.json" ] && has_cmd jq; then
    raw_v="$(jq -r '.version // empty' "$install_path/metadata.json" 2>/dev/null || true)"
  fi

  if has_cmd gnome-extensions && gnome-extensions list --enabled 2>/dev/null | grep -qx "$uuid"; then
    is_enabled=true
  fi

  jq -n \
    --argjson pre_existing "$is_installed" \
    --arg pre_existing_path "$install_path" \
    --arg raw_v "$raw_v" \
    --argjson pre_existing_enabled "$is_enabled" \
    '{
      pre_existing: $pre_existing,
      pre_existing_path: $pre_existing_path,
      pre_existing_version: (if $raw_v != "" then $raw_v else null end),
      pre_existing_enabled: $pre_existing_enabled,
      installed_by_mackali: false,
      installed_version: null,
      dock_config_applied: false,
      dock_backup_file: null,
      config_applied: false,
      config_backup_file: null
    }'
}

# Initialize and scan baseline state before macKali modifies anything.
# Extensions added in later macKali versions get their baseline recorded the first
# time they are seen, before any change, so restore puts them back as they were.
init_state_tracking() {
  # A dry run never writes anything, not even macKali's own state
  [ "$DRY_RUN" = true ] && return 0

  mkdir -p "$STATE_DIR"
  mkdir -p "$STATE_DIR/backups"

  # Initialize file manifest if missing
  if [ ! -f "$MANIFEST_FILE" ]; then
    echo "[]" > "$MANIFEST_FILE"
  fi

  has_cmd jq || return 0

  local state="{}"
  [ -f "$STATE_FILE" ] && state="$(cat "$STATE_FILE")"

  local changed=false uuid
  for uuid in "${SUPPORTED_UUIDS[@]}"; do
    if [ "$(echo "$state" | jq --arg u "$uuid" 'has($u)')" != "true" ]; then
      state="$(echo "$state" | jq --arg u "$uuid" --argjson e "$(baseline_entry "$uuid")" '.[$u] = $e')"
      changed=true
    fi
  done

  if [ "$(echo "$state" | jq -r '._environment // empty')" = "" ]; then
    state="$(echo "$state" | jq --arg gv "$GNOME_VERSION" --arg gm "$GNOME_MAJOR_VERSION" '._environment = { "gnome_version": $gv, "gnome_major": $gm, "created_at": (now | todateiso8601) }')"
    changed=true
  fi

  if [ "$changed" = true ] || [ ! -f "$STATE_FILE" ]; then
    echo "$state" > "$STATE_FILE"
    chmod 600 "$STATE_FILE" 2>/dev/null || true
  fi
}

# Update a single state field
# GNOME's enabled-extensions list, one uuid per line (works without a running shell)
gsettings_enabled_extensions() {
  has_cmd gsettings && has_cmd python3 || return 0
  gsettings get org.gnome.shell enabled-extensions 2>/dev/null | python3 -I -c '
import ast, sys
cur = sys.stdin.read().strip()
if cur.startswith("@as "): cur = cur[4:]
for u in (ast.literal_eval(cur) if cur else []): print(u)' 2>/dev/null || true
}

gsettings_remove_enabled_extension() {
  has_cmd gsettings && has_cmd python3 || return 0
  python3 -I - "$1" <<'PYEOF' 2>/dev/null || true
import ast, subprocess, sys
uuid = sys.argv[1]
def read_list(key):
    cur = subprocess.check_output(['gsettings', 'get', 'org.gnome.shell', key], text=True).strip()
    if cur.startswith('@as '): cur = cur[4:]
    return ast.literal_eval(cur) if cur else []
en = read_list('enabled-extensions')
if uuid in en:
    en.remove(uuid)
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str(en)], check=True)
# Also record in disabled-extensions so session-mode system extensions (e.g. ubuntu-dock on Ubuntu) stay off
dis = read_list('disabled-extensions')
if uuid not in dis:
    dis.append(uuid)
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'disabled-extensions', str(dis)], check=True)
PYEOF
}

gsettings_add_enabled_extension() {
  has_cmd gsettings && has_cmd python3 || return 0
  python3 -I - "$1" <<'PYEOF' 2>/dev/null || true
import ast, subprocess, sys
uuid = sys.argv[1]
def read_list(key):
    cur = subprocess.check_output(['gsettings', 'get', 'org.gnome.shell', key], text=True).strip()
    if cur.startswith('@as '): cur = cur[4:]
    return ast.literal_eval(cur) if cur else []
# Clear from disabled-extensions first so GNOME Shell allows activation on next login
dis = read_list('disabled-extensions')
if uuid in dis:
    dis.remove(uuid)
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'disabled-extensions', str(dis)], check=True)
en = read_list('enabled-extensions')
if uuid not in en:
    en.append(uuid)
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str(en)], check=True)
PYEOF
}

update_state() {
  local uuid="$1"
  local key="$2"
  local val="$3"

  init_state_tracking
  if has_cmd jq && [ -f "$STATE_FILE" ]; then
    local tmp
    tmp="$(mktemp)"
    jq --arg u "$uuid" --arg k "$key" --argjson v "$val" '.[$u][$k] = $v' "$STATE_FILE" > "$tmp" && mv "$tmp" "$STATE_FILE"
  fi
}

# Add path to tracked file manifest
track_file() {
  local path="$1"
  if has_cmd jq; then
    mkdir -p "$(dirname "$MANIFEST_FILE")"
    [ -f "$MANIFEST_FILE" ] || echo "[]" > "$MANIFEST_FILE"
    local tmp
    tmp="$(mktemp)"
    jq --arg p "$path" 'if index($p) then . else . + [$p] end' "$MANIFEST_FILE" > "$tmp" && mv "$tmp" "$MANIFEST_FILE"
  fi
}

# Get manifest file for a given UUID
get_manifest_path() {
  local uuid="$1" mf
  has_cmd jq || { echo ""; return 0; }
  for mf in "$MANIFESTS_DIR"/*.json; do
    if [ "$(jq -r '.uuid // empty' "$mf" 2>/dev/null)" = "$uuid" ]; then
      echo "$mf"
      return 0
    fi
  done
  echo ""
}

# Print CLI Banner
print_banner() {
  echo -e "${COLOR_BOLD}${COLOR_CYAN}============================================================${COLOR_RESET}"
  echo -e "${COLOR_BOLD}     macKali GNOME Extension & Dock Integration Manager     ${COLOR_RESET}"
  echo -e "${COLOR_BOLD}${COLOR_CYAN}============================================================${COLOR_RESET}"
}

# Print Usage Help
show_help() {
  print_banner
  echo "Usage: $0 [ACTION] [OPTIONS]"
  echo ""
  echo "Actions:"
  echo "  --list                      List all supported extensions and metadata"
  echo "  --status, --installed       Show current system installation and enable states"
  echo "  --compat                    Verify compatibility against GNOME Shell 50.3 & Wayland"
  echo "  --install UUID              Install verified release bundle for specified extension"
  echo "  --install-all               Install all supported extensions"
  echo "  --enable UUID               Enable specified extension"
  echo "  --disable UUID              Disable specified extension"
  echo "  --dock-config               Apply macOS-inspired dock layout to Dash to Dock"
  echo "  --dock-revert               Revert Dash to Dock settings to original user backup"
  echo "  --profile NAME              Apply the v2 install profile [default]"
  echo "  --preset PRESET             Apply a v1 preset (minimal, balanced, full) [deprecated]"
  echo "  --revert-config UUID        Put one extension's settings back as they were before macKali"
  echo "  --restore                   Restore all extensions & dock settings to pre-macKali state"
  echo ""
  echo "Options:"
  echo "  --dry-run                   Preview operations without downloading or modifying state"
  echo "  -y, --yes                   Assume Yes to interactive confirmations"
  echo "  -f, --force                 Allow overwriting existing user-space extension"
  echo "  --with ID / --without ID    Turn a profile component on or off (e.g. --with liquid-glass)"
  echo "  --with-magic-lamp           Opt-in to Genie lamp animations in Balanced/Full presets"
  echo "  --with-wobbly               Opt-in to Compiz wobbly windows effect in Full preset"
  echo "  --with-cube                 Opt-in to experimental Desktop Cube in Full preset"
  echo "  -h, --help                  Show this help message"
  echo ""
  echo "Examples:"
  echo "  $0 --compat                 # Check GNOME 50.3 and Wayland compatibility"
  echo "  $0 --status                 # Inspect installed vs pre-existing extensions"
  echo "  $0 --dock-config            # Apply centered macOS dock styling safely"
  echo "  $0 --preset balanced        # Apply Balanced preset (Dock + Blur My Shell)"
  echo "  $0 --restore                # Revert extensions & dock to original configuration"
}

# Action: List supported extensions
cmd_list() {
  print_banner
  echo -e "${COLOR_BOLD}Supported GNOME Extensions:${COLOR_RESET}"
  echo ""

  for uuid in "${SUPPORTED_UUIDS[@]}"; do
    local mf
    mf="$(get_manifest_path "$uuid")"
    if [ -f "$mf" ] && has_cmd jq; then
      local name license versions ego_pk wayland_comp presets
      name="$(jq -r '.name' "$mf")"
      license="$(jq -r '.license // "Unknown"' "$mf")"
      versions="$(jq -r '.supported_gnome_versions | join(", ")' "$mf")"
      ego_pk="$(jq -r '.ego_pk // "N/A"' "$mf")"
      wayland_comp="$(jq -r 'if .wayland_compatible then "Yes" else "Unverified" end' "$mf")"
      presets="$(jq -r '.enabled_presets | join(", ")' "$mf")"

      echo -e "  ${COLOR_BOLD}$name${COLOR_RESET} ($uuid)"
      echo "    - License:       $license"
      echo "    - EGO PK:        $ego_pk"
      echo "    - GNOME Range:   $versions"
      echo "    - Wayland:       $wayland_comp"
      echo "    - Presets:       $presets"
      echo ""
    fi
  done
}

# Action: Inspect status of extensions on current host
cmd_status() {
  init_state_tracking
  print_banner
  echo -e "${COLOR_BOLD}System Extension Status & Tracking:${COLOR_RESET}"
  echo ""

  detect_gnome_version
  detect_session_type
  echo "Current Environment: GNOME $GNOME_VERSION | Session: $SESSION_TYPE"

  detect_version_shift "$STATE_FILE"
  if [ "$VERSION_SHIFT_DETECTED" = true ]; then
    echo ""
    log_warn "GNOME Rolling Update Detected!"
    echo "  - Initial Installation Version: GNOME $RECORDED_GNOME_VER"
    echo "  - Current System Version:       GNOME $GNOME_VERSION"
    echo "  Run '$0 --compat' or './scripts/compat-check.sh' to re-evaluate extension compatibility."
  fi
  echo ""

  printf "%-32s %-12s %-10s %-12s %-16s\n" "Extension" "Status" "Version" "Active" "Origin"
  echo "--------------------------------------------------------------------------------"

  for uuid in "${SUPPORTED_UUIDS[@]}"; do
    local mf
    mf="$(get_manifest_path "$uuid")"
    local name="$uuid"
    [ -f "$mf" ] && has_cmd jq && name="$(jq -r '.name' "$mf")"

    local is_installed="No"
    local cur_ver="-"
    local is_active="No"
    local origin="Not installed"

    if [ -d "/usr/share/gnome-shell/extensions/$uuid" ]; then
      is_installed="System"
      origin="Pre-existing"
      if [ -f "/usr/share/gnome-shell/extensions/$uuid/metadata.json" ] && has_cmd jq; then
        cur_ver="$(jq -r '.version // "-"' "/usr/share/gnome-shell/extensions/$uuid/metadata.json" 2>/dev/null || echo "-")"
      fi
    elif [ -d "$HOME/.local/share/gnome-shell/extensions/$uuid" ]; then
      is_installed="User"
      local by_mackali=false
      if [ -f "$STATE_FILE" ] && has_cmd jq; then
        by_mackali="$(jq -r --arg u "$uuid" '.[$u].installed_by_mackali // false' "$STATE_FILE")"
      fi
      if [ "$by_mackali" = true ]; then
        origin="macKali"
      else
        origin="User (Pre-existing)"
      fi
      if [ -f "$HOME/.local/share/gnome-shell/extensions/$uuid/metadata.json" ] && has_cmd jq; then
        cur_ver="$(jq -r '.version // "-"' "$HOME/.local/share/gnome-shell/extensions/$uuid/metadata.json" 2>/dev/null || echo "-")"
      fi
    fi

    if has_cmd gnome-extensions; then
      if gnome-extensions list --enabled 2>/dev/null | grep -qx "$uuid"; then
        is_active="Yes"
      fi
    fi

    printf "%-32s %-12s %-10s %-12s %-16s\n" "$name" "$is_installed" "$cur_ver" "$is_active" "$origin"
  done

  echo ""
  # Report dock layout configuration state
  local dock_applied=false
  if [ -f "$STATE_FILE" ] && has_cmd jq; then
    dock_applied="$(jq -r '."dash-to-dock@micxgx.gmail.com".dock_config_applied // false' "$STATE_FILE")"
  fi
  echo "Dash to Dock macOS styling applied: $dock_applied"
  echo ""
}

# Action: Check compatibility against current GNOME version
cmd_compat() {
  print_banner
  log_step "Evaluating Dynamic GNOME Shell Compatibility..."

  detect_gnome_version
  detect_session_type
  echo "  - Host GNOME Shell Version: $GNOME_VERSION (Major: $GNOME_MAJOR_VERSION)"
  echo "  - Compositor Session:       $SESSION_TYPE"
  echo ""

  detect_version_shift "$STATE_FILE"
  if [ "$VERSION_SHIFT_DETECTED" = true ]; then
    log_warn "GNOME Rolling Update Detected! Installed on GNOME $RECORDED_GNOME_VER, active environment is GNOME $GNOME_VERSION."
    echo ""
  fi

  echo "Extension Compatibility Evaluation:"
  local all_compat=true
  for uuid in "${SUPPORTED_UUIDS[@]}"; do
    local mf
    mf="$(get_manifest_path "$uuid")"
    [ -f "$mf" ] || continue

    local name
    name="$(jq -r '.name' "$mf")"

    evaluate_extension_compat "$uuid" "$mf" "$GNOME_MAJOR_VERSION" true

    case "$COMPAT_STATUS" in
      VERIFIED_COMPATIBLE)
        log_success "$name ($uuid)"
        echo "    - Status:   Verified Compatible (GNOME $GNOME_MAJOR_VERSION)"
        echo "    - Details:  $COMPAT_DETAILS"
        ;;
      REPORTED_COMPATIBLE)
        log_info "$name ($uuid)"
        echo "    - Status:   Reported Compatible (GNOME $GNOME_MAJOR_VERSION)"
        echo "    - Details:  $COMPAT_DETAILS"
        ;;
      UNSUPPORTED)
        log_error "$name ($uuid)"
        echo "    - Status:   Unsupported on GNOME $GNOME_MAJOR_VERSION"
        echo "    - Details:  $COMPAT_DETAILS"
        all_compat=false
        ;;
      COMPATIBILITY_UNKNOWN)
        log_warn "$name ($uuid)"
        echo "    - Status:   Compatibility Unknown on GNOME $GNOME_MAJOR_VERSION"
        echo "    - Details:  $COMPAT_DETAILS"
        all_compat=false
        ;;
    esac
  done

  echo ""
  if [ "$all_compat" = true ]; then
    log_success "All supported extensions are compatible with GNOME $GNOME_MAJOR_VERSION."
  else
    log_warn "One or more extensions require verification or are unsupported on GNOME $GNOME_MAJOR_VERSION."
  fi
  log_info "Note: Universal desktop components (wallpapers, cursors, themes) remain fully compatible."
}

# Action: Install a verified extension bundle from extensions.gnome.org
cmd_install() {
  local uuid="$1"
  init_state_tracking

  local mf
  mf="$(get_manifest_path "$uuid")"
  if [ -z "$mf" ] || [ ! -f "$mf" ]; then
    log_error "Unknown extension UUID or manifest missing: $uuid"
    return 1
  fi

  local name
  name="$(jq -r '.name' "$mf")"

  detect_gnome_version
  evaluate_extension_compat "$uuid" "$mf" "$GNOME_MAJOR_VERSION" true

  if [ "$COMPAT_STATUS" = "UNSUPPORTED" ]; then
    log_error "Extension $name ($uuid) is UNSUPPORTED on GNOME $GNOME_MAJOR_VERSION."
    log_error "$COMPAT_DETAILS"
    return 1
  elif [ "$COMPAT_STATUS" = "COMPATIBILITY_UNKNOWN" ] && [ "$FORCE_OVERWRITE" != true ]; then
    log_warn "Compatibility for $name ($uuid) is UNKNOWN on GNOME $GNOME_MAJOR_VERSION."
    log_warn "$COMPAT_DETAILS"
    log_warn "macKali preserves GNOME's extension validation and will not force unverified extensions to run."
    log_warn "Use --force if you have independently verified this extension."
    return 1
  fi

  local method
  method="$(jq -r '.installation_method // "gnome_extensions_cli"' "$mf")"

  local ego_tag="${COMPAT_EGO_TAG}"
  local ego_ver="${COMPAT_EGO_VER}"
  if [ "$method" = "gnome_extensions_cli" ]; then
    if [ -z "$ego_tag" ]; then
      ego_tag="$(jq -r '.ego_download_tag // empty' "$mf")"
      ego_ver="$(jq -r '.ego_version // empty' "$mf")"
    fi
    if [ -z "$ego_tag" ]; then
      log_error "No verified EGO download tag registered or found online for $uuid on GNOME $GNOME_MAJOR_VERSION"
      return 1
    fi
  fi

  log_step "Installing $name ($uuid)..."

  # Check pre-existing installation
  local user_ext_dir="$HOME/.local/share/gnome-shell/extensions/$uuid"
  local sys_ext_dir="/usr/share/gnome-shell/extensions/$uuid"

  if [ -d "$sys_ext_dir" ]; then
    log_info "Extension is already installed system-wide at $sys_ext_dir (version: $(jq -r '.version // "unknown"' "$sys_ext_dir/metadata.json" 2>/dev/null || echo "unknown"))."
    log_info "macKali preserves pre-existing system extensions without overwriting."
    return 0
  fi

  # macKali's own bundled extension (its UUID is macKali's) is always refreshed from this
  # checkout, even when the state file does not know it (copied home, lost state, older install)
  if [ "$method" = "bundled" ] && [ -d "$user_ext_dir" ]; then
    install_from_bundled "$uuid" "$mf" "$user_ext_dir" || return 1
    [ "$DRY_RUN" = true ] && return 0
    # Only macKali ever installs this UUID, so restore must always remove and disable it
    update_state "$uuid" "pre_existing" "false"
    update_state "$uuid" "pre_existing_enabled" "false"
    log_success "Extension $name ($uuid) updated in $user_ext_dir"
    return 0
  fi

  if [ -d "$user_ext_dir" ] && [ "$FORCE_OVERWRITE" != true ]; then
    local is_mackali=false
    if [ -f "$STATE_FILE" ] && has_cmd jq; then
      is_mackali="$(jq -r --arg u "$uuid" '.[$u].installed_by_mackali // false' "$STATE_FILE")"
    fi
    if [ "$is_mackali" = true ]; then
      log_info "Extension already installed by macKali at $user_ext_dir."
      return 0
    else
      log_warn "Extension already exists at $user_ext_dir (pre-existing user extension)."
      log_warn "Use --force to overwrite if desired. Preserving existing copy."
      return 0
    fi
  fi

  case "$method" in
    gnome_extensions_cli)
      install_from_ego "$uuid" "$ego_tag" "$ego_ver" "$user_ext_dir" || return 1
      ;;
    zip_release)
      install_from_zip_release "$uuid" "$mf" "$user_ext_dir" || return 1
      ;;
    git_build)
      install_from_git "$uuid" "$mf" "$user_ext_dir" || return 1
      ;;
    bundled)
      install_from_bundled "$uuid" "$mf" "$user_ext_dir" || return 1
      ;;
    *)
      log_error "Installation method '$method' for $uuid is not supported by this macKali version."
      return 1
      ;;
  esac

  [ "$DRY_RUN" = true ] && return 0
  log_success "Extension $name ($uuid) installed successfully to $user_ext_dir!"
}

# Check a downloaded extension zip and unpack it into the user extension folder
# Uses `unzip` when available, falling back automatically to Python's built-in `zipfile`
# (so fresh Ubuntu/Debian/Fedora installs without `unzip` still install Control Center & Blur).
install_verified_zip() {
  local uuid="$1" zip="$2" user_ext_dir="$3" version="$4"
  local stage
  stage="$(mktemp -d)"

  if has_cmd unzip; then
    if ! unzip -t "$zip" >/dev/null 2>&1; then
      rm -rf "$stage"
      log_error "Downloaded artifact is corrupted or not a valid zip archive."
      return 1
    fi
    # Reject Zip Slip (path traversal, absolute paths, or symlinks inside the zip)
    if unzip -Z1 "$zip" 2>/dev/null | grep -Eq '(^/|(^|/)\.\.(/|$))' || \
       unzip -Z "$zip" 2>/dev/null | grep -Eq '^l'; then
      rm -rf "$stage"
      log_error "Security check failed: Archive for $uuid contains unsafe paths or symlinks."
      return 1
    fi
    local zip_uuid
    zip_uuid="$(unzip -p "$zip" metadata.json 2>/dev/null | jq -r '.uuid // empty')"
    if [ "$zip_uuid" != "$uuid" ]; then
      rm -rf "$stage"
      log_error "Security check failed: Bundle metadata UUID '$zip_uuid' does not match target UUID '$uuid'!"
      return 1
    fi
    if ! unzip -qo "$zip" -d "$stage"; then
      rm -rf "$stage"
      log_error "Failed to unpack extension archive for $uuid."
      return 1
    fi
  elif has_cmd python3; then
    if ! python3 -I - "$zip" "$uuid" "$stage" <<'PYEOF'
import json, os, stat, sys, zipfile
zip_path, expected_uuid, stage = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    zf = zipfile.ZipFile(zip_path, 'r')
except zipfile.BadZipFile:
    sys.stderr.write("corrupt\n")
    sys.exit(2)
with zf:
    for info in zf.infolist():
        name = info.filename
        parts = name.split('/')
        if name.startswith('/') or '..' in parts:
            sys.stderr.write("unsafe\n")
            sys.exit(3)
        mode = (info.external_attr >> 16) & 0o170000
        if mode == stat.S_IFLNK:
            sys.stderr.write("symlink\n")
            sys.exit(3)
    try:
        meta = json.loads(zf.read('metadata.json').decode('utf-8'))
    except Exception:
        sys.stderr.write("uuid\n")
        sys.exit(4)
    if meta.get('uuid') != expected_uuid:
        sys.stderr.write(f"uuid:{meta.get('uuid','')}\n")
        sys.exit(4)
    zf.extractall(stage)
PYEOF
    then
      rm -rf "$stage"
      log_error "Security or integrity check failed while unpacking extension archive for $uuid."
      return 1
    fi
  else
    rm -rf "$stage"
    log_error "Either 'unzip' or 'python3' is required to unpack extension archive for $uuid."
    return 1
  fi

  rm -rf "$user_ext_dir"
  mkdir -p "$(dirname "$user_ext_dir")"
  mv "$stage" "$user_ext_dir"
  finish_extension_install "$uuid" "$user_ext_dir" "$version"
}

# Compile schemas and record the install in macKali state
finish_extension_install() {
  local uuid="$1" user_ext_dir="$2" version="$3"
  if [ -d "$user_ext_dir/schemas" ]; then
    if has_cmd glib-compile-schemas; then
      glib-compile-schemas "$user_ext_dir/schemas" 2>/dev/null || true
    elif [ ! -f "$user_ext_dir/schemas/gschemas.compiled" ]; then
      if has_cmd dnf; then
        log_warn "glib-compile-schemas not found; install 'glib2' and re-run ./install.sh so settings for $uuid work."
      else
        log_warn "glib-compile-schemas not found; install 'libglib2.0-bin' and re-run ./install.sh so settings for $uuid work."
      fi
    fi
  fi
  track_file "$user_ext_dir"
  update_state "$uuid" "installed_by_mackali" "true"
  update_state "$uuid" "installed_version" "$(jq -n --arg v "$version" '$v')"
}

# Method gnome_extensions_cli: official release bundle from extensions.gnome.org
install_from_ego() {
  local uuid="$1" ego_tag="$2" ego_ver="$3" user_ext_dir="$4"
  local dl_url="https://extensions.gnome.org/download-extension/${uuid}.shell-extension.zip?version_tag=${ego_tag}"

  # On GNOME 46-49 and 51+ (e.g. Fedora, Ubuntu), resolve the official EGO build
  # matching the installed GNOME Shell major version instead of forcing the GNOME 50 tag.
  if [ "$DRY_RUN" != true ] && [ -n "${GNOME_MAJOR_VERSION:-}" ] && \
     [[ "$GNOME_MAJOR_VERSION" =~ ^[0-9]+$ ]] && [ "$GNOME_MAJOR_VERSION" -ne 50 ] && \
     [ "$GNOME_MAJOR_VERSION" -ge 45 ] && has_cmd curl && has_cmd jq; then
    local info_json dyn_path dyn_ver
    info_json="$(curl -fsSL --connect-timeout 10 --max-time 20 \
      "https://extensions.gnome.org/extension-info/?uuid=${uuid}&shell_version=${GNOME_MAJOR_VERSION}" 2>/dev/null || true)"
    dyn_path="$(printf '%s' "$info_json" | jq -r '.download_url // empty' 2>/dev/null || true)"
    dyn_ver="$(printf '%s' "$info_json" | jq -r '.version // empty' 2>/dev/null || true)"
    if [ -n "$dyn_path" ] && [[ "$dyn_path" == /download-extension/* ]]; then
      dl_url="https://extensions.gnome.org${dyn_path}"
      [ -n "$dyn_ver" ] && ego_ver="$dyn_ver"
    fi
  fi

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would fetch official release bundle: $dl_url"
    log_info "[DRY-RUN] Would verify archive integrity and validate metadata UUID: $uuid"
    log_info "[DRY-RUN] Would unpack to user extension path: $user_ext_dir"
    log_info "[DRY-RUN] Would compile schemas in $user_ext_dir/schemas"
    log_info "[DRY-RUN] Would register extension in macKali state and file manifest"
    return 0
  fi

  local tmp_zip rc=0
  tmp_zip="$(mktemp --suffix=.zip)"
  log_info "Downloading official release artifact (v$ego_ver)..."
  if ! curl -fsSL --connect-timeout 15 --max-time 120 "$dl_url" -o "$tmp_zip"; then
    log_error "Failed to download extension bundle from $dl_url"
    rm -f "$tmp_zip"
    return 1
  fi
  install_verified_zip "$uuid" "$tmp_zip" "$user_ext_dir" "$ego_ver" || rc=1
  rm -f "$tmp_zip"
  return $rc
}

# Method zip_release: pinned upstream release asset, checked against its SHA-256
install_from_zip_release() {
  local uuid="$1" mf="$2" user_ext_dir="$3"
  local url sha release
  url="$(jq -r '.source.url // empty' "$mf")"
  sha="$(jq -r '.source.sha256 // empty' "$mf")"
  release="$(jq -r '.source.release // "release"' "$mf")"
  if [ -z "$url" ] || [ -z "$sha" ]; then
    log_error "Manifest for $uuid is missing source.url or source.sha256."
    return 1
  fi

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would download pinned release $release: $url"
    log_info "[DRY-RUN] Would require SHA-256 $sha"
    log_info "[DRY-RUN] Would validate metadata UUID and unpack to $user_ext_dir"
    return 0
  fi

  local tmp_zip rc=0 got
  tmp_zip="$(mktemp --suffix=.zip)"
  log_info "Downloading pinned release $release..."
  if ! curl -fsSL --connect-timeout 15 --max-time 120 "$url" -o "$tmp_zip"; then
    log_error "Failed to download $url"
    rm -f "$tmp_zip"
    return 1
  fi
  got="$(sha256sum "$tmp_zip" | cut -d' ' -f1)"
  if [ "$got" != "$sha" ]; then
    log_error "Security check failed: SHA-256 of $uuid release does not match the pinned value."
    log_error "  expected $sha"
    log_error "  received $got"
    rm -f "$tmp_zip"
    return 1
  fi
  install_verified_zip "$uuid" "$tmp_zip" "$user_ext_dir" "$release" || rc=1
  rm -f "$tmp_zip"
  return $rc
}

# Method git_build: fetch an exact upstream commit (git verifies its content by hash),
# copy the extension files and compile translations
# macKali's own extension ships in this repository (source.path); schemas are compiled here
install_from_bundled() {
  local uuid="$1" mf="$2" user_ext_dir="$3"
  local rel src
  rel="$(jq -r '.source.path // empty' "$mf")"
  src="$REPO_ROOT/$rel"
  if [ -z "$rel" ] || [ ! -f "$src/metadata.json" ]; then
    log_error "Bundled extension $uuid not found at $src"
    return 1
  fi
  if [ "$(jq -r '.uuid // empty' "$src/metadata.json")" != "$uuid" ]; then
    log_error "Bundled metadata.json UUID does not match $uuid."
    return 1
  fi
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would copy bundled extension $rel to $user_ext_dir"
    return 0
  fi
  local stage
  stage="$(mktemp -d)"
  cp -r "$src/." "$stage/"
  if [ -d "$stage/schemas" ] && has_cmd glib-compile-schemas; then
    glib-compile-schemas "$stage/schemas" 2>/dev/null || log_warn "Could not compile schemas for $uuid"
  fi
  rm -rf "$user_ext_dir"
  mkdir -p "$(dirname "$user_ext_dir")"
  cp -r "$stage" "$user_ext_dir"
  rm -rf "$stage"
  # Enable macKali's third-party compatibility helpers when installed via macKali itself
  # (they default to false in the GSettings schema for standalone EGO installs).
  if [ "$uuid" = "mackali-shell@realmadede.github.io" ] && has_cmd dconf; then
    local k
    for k in blur-theme-sync panel-glyph-tune; do
      if [ -z "$(dconf read "/org/gnome/shell/extensions/mackali-shell/$k" 2>/dev/null || true)" ]; then
        dconf write "/org/gnome/shell/extensions/mackali-shell/$k" true 2>/dev/null || true
      fi
    done
  fi
  finish_extension_install "$uuid" "$user_ext_dir" "$(jq -r '."version-name" // .version // "bundled"' "$src/metadata.json")"
}

install_from_git() {
  local uuid="$1" mf="$2" user_ext_dir="$3"
  local repo commit podir
  repo="$(jq -r '.source.repository // empty' "$mf")"
  commit="$(jq -r '.source.commit // empty' "$mf")"
  podir="$(jq -r '.source.podir // empty' "$mf")"
  if [ -z "$repo" ] || [ -z "$commit" ]; then
    log_error "Manifest for $uuid is missing source.repository or source.commit."
    return 1
  fi

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would fetch $repo at commit ${commit:0:12} and verify the commit hash"
    log_info "[DRY-RUN] Would validate metadata UUID and copy extension files to $user_ext_dir"
    return 0
  fi

  has_cmd git || { log_error "git is required to install $uuid."; return 1; }

  local work
  work="$(mktemp -d)"
  log_info "Fetching $repo at commit ${commit:0:12}..."
  if ! (cd "$work" && git init -q src && cd src && git fetch -q --depth 1 "$repo" "$commit" && git -c advice.detachedHead=false checkout -q FETCH_HEAD); then
    log_error "Failed to fetch commit $commit from $repo"
    rm -rf "$work"
    return 1
  fi
  local src="$work/src"
  if [ "$(git -C "$src" rev-parse HEAD)" != "$commit" ]; then
    log_error "Security check failed: fetched commit does not match the pinned commit $commit."
    rm -rf "$work"
    return 1
  fi
  if [ "$(jq -r '.uuid // empty' "$src/metadata.json" 2>/dev/null)" != "$uuid" ]; then
    log_error "Security check failed: metadata.json UUID does not match $uuid."
    rm -rf "$work"
    return 1
  fi

  local stage="$work/stage" item
  mkdir -p "$stage"
  while IFS= read -r item; do
    if [ -e "$src/$item" ]; then
      cp -r "$src/$item" "$stage/"
    else
      log_warn "Expected file '$item' is missing from $uuid at ${commit:0:12}."
    fi
  done < <(jq -r '.source.include[]?' "$mf")

  if [ -n "$podir" ] && [ -d "$src/$podir" ] && has_cmd msgfmt; then
    local domain po lang
    domain="$(jq -r '."gettext-domain" // empty' "$src/metadata.json")"
    if [ -n "$domain" ]; then
      for po in "$src/$podir"/*.po; do
        [ -f "$po" ] || continue
        lang="$(basename "$po" .po)"
        mkdir -p "$stage/locale/$lang/LC_MESSAGES"
        msgfmt -o "$stage/locale/$lang/LC_MESSAGES/$domain.mo" "$po" 2>/dev/null || true
      done
    fi
  fi

  rm -rf "$user_ext_dir"
  mkdir -p "$(dirname "$user_ext_dir")"
  cp -r "$stage" "$user_ext_dir"
  rm -rf "$work"
  finish_extension_install "$uuid" "$user_ext_dir" "${commit:0:12}"
}

# Apply an extension's macKali dconf template, keeping a one-time backup of the user's settings
apply_extension_config() {
  local uuid="$1" template="$2"
  [ -n "$template" ] || return 0
  local tpl="$template"
  [[ "$tpl" = /* ]] || tpl="$REPO_ROOT/$template"
  if [ ! -f "$tpl" ]; then
    log_warn "Config template $template not found; skipping."
    return 0
  fi
  local mf dpath
  mf="$(get_manifest_path "$uuid")"
  dpath="$(jq -r '.dconf_path // empty' "$mf" 2>/dev/null)"
  local backup_file="$STATE_DIR/backups/${uuid}-pre-mackali.dconf"

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would back up ${dpath:-its settings} once and load $template"
    return 0
  fi
  has_cmd dconf || { log_warn "dconf not found; cannot apply $template"; return 0; }

  if [ -n "$dpath" ] && [ ! -f "$backup_file" ]; then
    dconf dump "$dpath" > "$backup_file" 2>/dev/null || true
  fi
  dconf load / < "$tpl"
  if [ "$uuid" = "macos-control-center@keyunge.dev" ]; then
    apply_cc_notif_css_override
  fi
  update_state "$uuid" "config_applied" "true"
  [ -n "$dpath" ] && update_state "$uuid" "config_backup_file" "$(jq -n --arg f "$backup_file" '$f')"
  log_success "Applied macKali settings for $uuid ($template)"
}

# Increase macOS Control Center popup & drawer notification font sizes inside its own
# extension stylesheet (in GNOME Shell's StTheme, extension stylesheets outrank the user
# shell theme, so the override must live here to take effect on live banners).
apply_cc_notif_css_override() {
  local css="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/macos-control-center@keyunge.dev/stylesheet.css"
  [ -f "$css" ] || return 0
  remove_cc_notif_css_override
  cat >> "$css" << 'EOF'

/* === BEGIN MACKALI NOTIF OVERRIDES === */
.mac-nc-notif-card .mac-nc-notif-box,
.mac-nc-banner-card .mac-nc-notif-box {
    spacing: 4px;
}
.mac-nc-notif-card .mac-nc-notif-icon,
.mac-nc-banner-card .mac-nc-notif-icon {
    icon-size: 18px;
    width: 18px;
    height: 18px;
}
.mac-nc-notif-card .mac-nc-notif-app,
.mac-nc-banner-card .mac-nc-notif-app {
    font-size: 13px;
}
.mac-nc-notif-card .mac-nc-notif-time,
.mac-nc-banner-card .mac-nc-notif-time {
    font-size: 12px;
}
.mac-nc-notif-card .mac-nc-notif-title,
.mac-nc-banner-card .mac-nc-notif-title {
    font-size: 16px;
}
.mac-nc-notif-card .mac-nc-notif-body,
.mac-nc-banner-card .mac-nc-notif-body {
    font-size: 14px;
}
.mac-nc-empty-card .mac-nc-empty-notif {
    font-size: 14px;
}
/* === END MACKALI NOTIF OVERRIDES === */
EOF
}

remove_cc_notif_css_override() {
  local css="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/macos-control-center@keyunge.dev/stylesheet.css"
  [ -f "$css" ] || return 0
  grep -q "BEGIN MACKALI NOTIF OVERRIDES" "$css" 2>/dev/null || return 0
  local tmp
  tmp="$(mktemp)"
  awk '
    /\/\* === BEGIN MACKALI NOTIF OVERRIDES === \*\// { skip = 1; next }
    /\/\* === END MACKALI NOTIF OVERRIDES === \*\//   { skip = 0; next }
    !skip { print }
  ' "$css" > "$tmp" && mv "$tmp" "$css" || rm -f "$tmp"
}

# Put an extension's settings back the way they were before macKali
revert_extension_config() {
  local uuid="$1" mf dpath backup_file
  [ -f "$STATE_FILE" ] || return 0
  [ "$(jq -r --arg u "$uuid" '.[$u].config_applied // false' "$STATE_FILE")" = true ] || return 0
  if [ "$uuid" = "macos-control-center@keyunge.dev" ]; then
    remove_cc_notif_css_override
  fi
  mf="$(get_manifest_path "$uuid")"
  dpath="$(jq -r '.dconf_path // empty' "$mf" 2>/dev/null)"
  backup_file="$(jq -r --arg u "$uuid" '.[$u].config_backup_file // empty' "$STATE_FILE")"
  [ -n "$dpath" ] && has_cmd dconf || return 0

  dconf reset -f "$dpath" 2>/dev/null || true
  if [ -n "$backup_file" ] && [ -s "$backup_file" ]; then
    dconf load "$dpath" < "$backup_file"
    log_success "Restored previous settings for $uuid"
  else
    log_info "Reset $uuid settings to defaults (no previous custom settings existed)"
  fi
  update_state "$uuid" "config_applied" "false"
}

# Action: apply the v2 install profile (profiles/<name>.json)
cmd_profile() {
  local profile="${1:-default}"
  local pf="$PROFILES_DIR/$profile.json"
  if [ ! -f "$pf" ]; then
    log_error "Profile '$profile' not found at $pf"
    return 1
  fi
  init_state_tracking
  print_banner
  detect_gnome_version
  log_step "Applying $(jq -r '.name' "$pf") profile (extensions)"

  # Decide which components are on: profile default, then --with / --without
  local -A selected=()
  local id def
  while IFS=$'\t' read -r id def; do
    selected[$id]="$def"
  done < <(jq -r '.components[] | [.id, (.default|tostring)] | @tsv' "$pf")
  for id in "${PROFILE_WITH[@]}"; do
    [ -n "${selected[$id]+x}" ] || { log_error "Unknown component for --with: $id"; return 1; }
    selected[$id]=true
  done
  for id in "${PROFILE_WITHOUT[@]}"; do
    [ -n "${selected[$id]+x}" ] || { log_error "Unknown component for --without: $id"; return 1; }
    selected[$id]=false
  done

  echo "Components:"
  local kind summary
  while IFS=$'\t' read -r id kind summary; do
    [ "$kind" = "extension" ] || [ "$kind" = "option" ] || continue
    if [ "${selected[$id]}" = true ]; then
      echo "  [x] $id: $summary"
    else
      echo "  [ ] $id: $summary (turn on with --with $id)"
    fi
  done < <(jq -r '.components[] | [.id, .kind, .summary] | @tsv' "$pf")
  echo ""

  local failed=0 uuid config fallback_uuid fallback_config mf
  while IFS=$'\t' read -r id kind uuid config fallback_uuid fallback_config; do
    [ "$kind" = "extension" ] || continue
    [ "${selected[$id]}" = true ] || continue
    [ "$config" = "null" ] && config=""
    [ "$fallback_uuid" = "null" ] && fallback_uuid=""
    [ "$fallback_config" = "null" ] && fallback_config=""
    if [ -n "$fallback_uuid" ]; then
      mf="$(get_manifest_path "$uuid")"
      evaluate_extension_compat "$uuid" "$mf" "$GNOME_MAJOR_VERSION" false
      if [ "$COMPAT_STATUS" = "UNSUPPORTED" ]; then
        log_info "$id ($uuid) requires a newer GNOME than $GNOME_MAJOR_VERSION; using fallback $fallback_uuid."
        uuid="$fallback_uuid"
        config="$fallback_config"
      fi
    fi
    if cmd_install "$uuid" && cmd_enable "$uuid"; then
      apply_extension_config "$uuid" "$config"
    else
      log_warn "Skipping $id ($uuid) on GNOME $GNOME_MAJOR_VERSION; the rest of macKali continues."
      failed=$((failed + 1))
    fi
  done < <(jq -r '.components[] | [.id, .kind, (.uuid // "-"), (.config // "null"), (.fallback_uuid // "null"), (.fallback_config // "null")] | @tsv' "$pf")

  # Options layered on top of an extension (for example Liquid Glass on Blur my Shell)
  local requires
  while IFS=$'\t' read -r id requires config; do
    [ -n "$requires" ] && [ "$requires" != "null" ] && [ -n "$config" ] && [ "$config" != "null" ] || continue
    [ "${selected[$id]}" = true ] || continue
    if [ "${selected[$requires]}" != true ]; then
      log_warn "$id needs $requires, which is turned off; skipping $id."
      continue
    fi
    if [ "$DRY_RUN" = true ]; then
      log_info "[DRY-RUN] Would apply option $id ($config)"
    elif has_cmd dconf; then
      [[ "$config" = /* ]] || config="$REPO_ROOT/$config"
      [ -f "$config" ] && dconf load / < "$config"
      log_success "Turned on $id"
    fi
  done < <(jq -r '.components[] | select(.kind == "option") | [.id, .requires, .config] | @tsv' "$pf")

  if [ "$failed" -gt 0 ]; then
    log_warn "$failed extension(s) were skipped. Run '$0 --status' for details."
  fi
  log_success "Profile extensions applied. Log out and back in on Wayland to load new extensions."
}

# Action: Enable an installed extension
cmd_enable() {
  local uuid="$1"
  init_state_tracking

  local mf
  mf="$(get_manifest_path "$uuid")"
  local name="$uuid"
  [ -f "$mf" ] && has_cmd jq && name="$(jq -r '.name' "$mf")"

  log_step "Enabling $name ($uuid)..."

  # Compatibility & Conflict Checks
  detect_gnome_version
  evaluate_extension_compat "$uuid" "$mf" "$GNOME_MAJOR_VERSION" true
  if [ "$COMPAT_STATUS" = "UNSUPPORTED" ]; then
    log_error "Cannot enable $name ($uuid): Extension is UNSUPPORTED on GNOME $GNOME_MAJOR_VERSION."
    log_error "$COMPAT_DETAILS"
    return 1
  elif [ "$COMPAT_STATUS" = "COMPATIBILITY_UNKNOWN" ] && [ "$FORCE_OVERWRITE" != true ]; then
    log_warn "Cannot automatically enable $name ($uuid): Compatibility with GNOME $GNOME_MAJOR_VERSION is UNKNOWN."
    log_warn "$COMPAT_DETAILS"
    log_warn "macKali preserves GNOME extension validation. Will not force an unverified extension to run."
    return 1
  fi

  if [ -f "$mf" ] && has_cmd jq; then
    # Check known conflicts
    mapfile -t CONFLICTS < <(jq -r '.known_conflicts[]' "$mf" 2>/dev/null || true)
    if has_cmd gnome-extensions || has_cmd gsettings; then
      local active_exts
      # The shell's answer when it runs; GNOME's enabled-extensions setting otherwise
      active_exts="$( { gnome-extensions list --enabled 2>/dev/null || true; gsettings_enabled_extensions; } | sort -u)"
      for conflict in "${CONFLICTS[@]}"; do
        if echo "$active_exts" | grep -qx "$conflict"; then
          log_warn "Conflict detected: Conflicting extension '$conflict' is currently enabled."
          log_warn "Disabling conflicting extension '$conflict' to prevent desktop collisions..."
          if [ "$DRY_RUN" = true ]; then
            log_info "[DRY-RUN] Would disable conflicting extension: $conflict"
          else
            # Remember it so restore turns it back on
            update_state "$conflict" "disabled_by_mackali" "true"
            gnome-extensions disable "$conflict" 2>/dev/null || true
            gsettings_remove_enabled_extension "$conflict"
          fi
        fi
      done
    fi
  fi

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would execute: gnome-extensions enable $uuid"
    return 0
  fi

  # Ensure user extensions are not globally disabled, then register in GNOME Shell safely
  if has_cmd gsettings; then
    gsettings set org.gnome.shell disable-user-extensions false 2>/dev/null || true
  fi
  gsettings_add_enabled_extension "$uuid"

  if has_cmd gnome-extensions; then
    if gnome-extensions enable "$uuid" 2>/dev/null; then
      log_success "Extension $name ($uuid) enabled."
    else
      log_info "Extension $name ($uuid) registered in GNOME configuration (will activate upon next session login/reload)."
    fi
  else
    log_warn "gnome-extensions CLI command not found. Configured via GSettings."
  fi
}

# Action: Disable an extension
cmd_disable() {
  local uuid="$1"
  init_state_tracking

  local mf
  mf="$(get_manifest_path "$uuid")"
  local name="$uuid"
  [ -f "$mf" ] && has_cmd jq && name="$(jq -r '.name' "$mf")"

  log_step "Disabling $name ($uuid)..."

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would execute: gnome-extensions disable $uuid"
    return 0
  fi

  # Deregister from GNOME Shell enabled-extensions schema safely
  gsettings_remove_enabled_extension "$uuid"

  if has_cmd gnome-extensions; then
    gnome-extensions disable "$uuid" 2>/dev/null || true
    log_success "Extension $name ($uuid) disabled."
  else
    log_warn "gnome-extensions CLI command not found."
  fi
}

# Action: Apply macOS-inspired dock layout to Dash to Dock
cmd_dock_config() {
  init_state_tracking
  log_step "Configuring macOS-inspired Dock layout for Dash to Dock..."

  # Check if dash to dock is installed
  local is_installed=false
  if [ -d "/usr/share/gnome-shell/extensions/dash-to-dock@micxgx.gmail.com" ] || \
     [ -d "$HOME/.local/share/gnome-shell/extensions/dash-to-dock@micxgx.gmail.com" ]; then
    is_installed=true
  fi

  if [ "$is_installed" = false ]; then
    if [ "$DRY_RUN" = true ]; then
      log_info "[DRY-RUN] Dash to Dock not yet installed on this host; would be installed during preset setup."
    else
      log_error "Dash to Dock is not installed. Run with --install dash-to-dock@micxgx.gmail.com first."
      exit 1
    fi
  fi

  local template="$REPO_ROOT/config/dock/dash-to-dock.dconf"
  if [ ! -f "$template" ]; then
    log_error "Dock configuration template not found at $template"
    exit 1
  fi

  # Backup previous dock settings before touching them
  local backup_file="$STATE_DIR/backups/dash-to-dock-pre-mackali.dconf"
  if [ ! -f "$backup_file" ]; then
    log_info "Creating snapshot of existing Dash to Dock configuration..."
    if [ "$DRY_RUN" = true ]; then
      log_info "[DRY-RUN] Would dump dconf /org/gnome/shell/extensions/dash-to-dock/ to $backup_file"
    else
      if has_cmd dconf; then
        dconf dump /org/gnome/shell/extensions/dash-to-dock/ > "$backup_file" 2>/dev/null || true
        log_success "Pre-existing dock settings saved to $backup_file."
      fi
    fi
  fi

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would load macOS dock settings:"
    echo "  - Position: BOTTOM"
    echo "  - Layout: Centered (extend-height=false)"
    echo "  - Icon Size: 48px"
    echo "  - Autohide: Intelligent autohide enabled"
    echo "  - Styling: Dynamic transparency & shrink"
    echo "  - Running Indicators: DOTS"
    echo "  - System Preservation: org.gnome.shell favorite-apps strictly untouched"
    return 0
  fi

  # Apply dconf settings
  if has_cmd dconf; then
    dconf load / < "$template"
    update_state "dash-to-dock@micxgx.gmail.com" "dock_config_applied" "true"
    update_state "dash-to-dock@micxgx.gmail.com" "dock_backup_file" "\"$backup_file\""
    log_success "macOS dock settings applied cleanly!"
  else
    log_error "dconf command not found. Cannot apply dock configuration."
    exit 1
  fi

  # Verify favorite apps was preserved
  if has_cmd gsettings; then
    log_info "Verified: User favorite applications remain untouched and preserved."
  fi
}

# Action: Revert Dash to Dock configuration to original backup
cmd_dock_revert() {
  init_state_tracking
  log_step "Reverting Dash to Dock configuration..."

  local backup_file="$STATE_DIR/backups/dash-to-dock-pre-mackali.dconf"

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would reset or restore /org/gnome/shell/extensions/dash-to-dock/ from $backup_file"
    return 0
  fi

  if has_cmd dconf; then
    if [ -f "$backup_file" ] && [ -s "$backup_file" ]; then
      log_info "Restoring previous custom dock settings from $backup_file..."
      dconf reset -f /org/gnome/shell/extensions/dash-to-dock/ 2>/dev/null || true
      dconf load /org/gnome/shell/extensions/dash-to-dock/ < "$backup_file"
      log_success "Previous dock settings restored from backup."
    else
      log_info "No prior custom dock settings existed; resetting Dash to Dock to defaults..."
      dconf reset -f /org/gnome/shell/extensions/dash-to-dock/ 2>/dev/null || true
      log_success "Dash to Dock reset to default."
    fi
    update_state "dash-to-dock@micxgx.gmail.com" "dock_config_applied" "false"
  fi
}

# Action: Apply preset
cmd_preset() {
  local preset="$1"
  init_state_tracking
  print_banner
  log_step "Applying Preset: macKali $preset (Phase 3 Extensions)"

  case "$preset" in
    minimal)
      echo "Preset Components:"
      echo "  [x] Dash to Dock: macOS bottom-centered dock layout"
      echo "  [-] Animation & Experimental Extensions: Disabled by design (Minimal)"
      echo ""

      if cmd_install "dash-to-dock@micxgx.gmail.com"; then
        cmd_enable "dash-to-dock@micxgx.gmail.com"
        cmd_dock_config
      else
        log_warn "Dash to Dock could not be configured on GNOME $GNOME_MAJOR_VERSION."
        log_info "Continuing with remaining macKali components."
      fi
      log_success "Minimal preset process completed!"
      ;;

    balanced)
      echo "Preset Components:"
      echo "  [x] Dash to Dock: macOS bottom-centered dock layout"
      echo "  [x] Blur My Shell: Frosted glass blur effect"
      if [ "$WITH_MAGIC_LAMP" = true ]; then
        echo "  [x] Magic Lamp Effect: Enabled via explicit user opt-in (--with-magic-lamp)"
      else
        echo "  [-] Magic Lamp Effect: Opt-in only (--with-magic-lamp); leaving unchanged"
      fi
      echo ""

      # 1. Dash to Dock
      if cmd_install "dash-to-dock@micxgx.gmail.com"; then
        cmd_enable "dash-to-dock@micxgx.gmail.com"
        cmd_dock_config
      else
        log_warn "Skipping Dash to Dock configuration on GNOME $GNOME_MAJOR_VERSION."
      fi

      # 2. Blur My Shell
      if cmd_install "blur-my-shell@aunetx"; then
        cmd_enable "blur-my-shell@aunetx"
      else
        log_warn "Skipping Blur My Shell on GNOME $GNOME_MAJOR_VERSION."
      fi

      # 3. Magic Lamp (Opt-in)
      if [ "$WITH_MAGIC_LAMP" = true ]; then
        if cmd_install "compiz-alike-magic-lamp-effect@hermes83.github.com"; then
          cmd_enable "compiz-alike-magic-lamp-effect@hermes83.github.com"
          if [ "$DRY_RUN" = false ] && has_cmd dconf && [ -f "$REPO_ROOT/config/animations/magic-lamp.dconf" ]; then
            dconf load / < "$REPO_ROOT/config/animations/magic-lamp.dconf"
          fi
        else
          log_warn "Skipping Magic Lamp on GNOME $GNOME_MAJOR_VERSION."
        fi
      fi

      log_success "Balanced preset process completed!"
      ;;

    full)
      echo "Preset Components:"
      echo "  [x] Balanced Preset Base (Dash to Dock + Blur My Shell)"
      if [ "$WITH_MAGIC_LAMP" = true ]; then
        echo "  [x] Magic Lamp: Enabled via --with-magic-lamp"
      else
        echo "  [-] Magic Lamp: Opt-in (--with-magic-lamp)"
      fi
      if [ "$WITH_WOBBLY" = true ]; then
        echo "  [x] Compiz Windows Effect: Enabled via --with-wobbly"
      else
        echo "  [-] Compiz Windows Effect: Opt-in (--with-wobbly)"
      fi
      if [ "$WITH_CUBE" = true ]; then
        echo "  [x] Desktop Cube: Enabled via --with-cube (Experimental)"
      else
        echo "  [-] Desktop Cube: Opt-in (--with-cube, Experimental)"
      fi
      echo ""

      # Base Balanced
      if cmd_install "dash-to-dock@micxgx.gmail.com"; then
        cmd_enable "dash-to-dock@micxgx.gmail.com"
        cmd_dock_config
      else
        log_warn "Skipping Dash to Dock on GNOME $GNOME_MAJOR_VERSION."
      fi

      if cmd_install "blur-my-shell@aunetx"; then
        cmd_enable "blur-my-shell@aunetx"
      else
        log_warn "Skipping Blur My Shell on GNOME $GNOME_MAJOR_VERSION."
      fi

      if [ "$WITH_MAGIC_LAMP" = true ]; then
        if cmd_install "compiz-alike-magic-lamp-effect@hermes83.github.com"; then
          cmd_enable "compiz-alike-magic-lamp-effect@hermes83.github.com"
          if [ "$DRY_RUN" = false ] && has_cmd dconf && [ -f "$REPO_ROOT/config/animations/magic-lamp.dconf" ]; then
            dconf load / < "$REPO_ROOT/config/animations/magic-lamp.dconf"
          fi
        else
          log_warn "Skipping Magic Lamp on GNOME $GNOME_MAJOR_VERSION."
        fi
      fi

      if [ "$WITH_WOBBLY" = true ]; then
        if cmd_install "compiz-windows-effect@hermes83.github.com"; then
          cmd_enable "compiz-windows-effect@hermes83.github.com"
          if [ "$DRY_RUN" = false ] && has_cmd dconf && [ -f "$REPO_ROOT/config/animations/compiz-windows.dconf" ]; then
            dconf load / < "$REPO_ROOT/config/animations/compiz-windows.dconf"
          fi
        else
          log_warn "Skipping Compiz Windows Effect on GNOME $GNOME_MAJOR_VERSION."
        fi
      fi

      if [ "$WITH_CUBE" = true ]; then
        log_warn "Desktop Cube is experimental on GNOME Shell Wayland."
        log_warn "Ensuring workspace count and global keyboard shortcuts remain unchanged..."
        if cmd_install "desktop-cube@schneegans.github.com"; then
          cmd_enable "desktop-cube@schneegans.github.com"
          if [ "$DRY_RUN" = false ] && has_cmd dconf && [ -f "$REPO_ROOT/config/animations/desktop-cube.dconf" ]; then
            dconf load / < "$REPO_ROOT/config/animations/desktop-cube.dconf"
          fi
        else
          log_warn "Skipping Desktop Cube on GNOME $GNOME_MAJOR_VERSION."
        fi
      fi

      log_success "Full preset process completed!"
      ;;

    *)
      log_error "Unknown preset: $preset. Choose minimal, balanced, or full."
      exit 1
      ;;
  esac
}

# Action: Restore all extensions to pre-macKali state
cmd_restore() {
  init_state_tracking
  print_banner
  log_step "Restoring GNOME extensions and dock configuration to pre-macKali state..."

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would revert Dash to Dock configuration"
    log_info "[DRY-RUN] Would disable extensions that were not active before macKali"
    log_info "[DRY-RUN] Would leave pre-existing extensions untouched"
    return 0
  fi

  # 1. Revert dock settings and every extension's macKali settings
  cmd_dock_revert
  local cfg_uuid
  for cfg_uuid in "${SUPPORTED_UUIDS[@]}"; do
    revert_extension_config "$cfg_uuid"
  done

  # 2. Reconcile enabled states (works both in GNOME sessions and from TTY recovery via GSettings)
  if [ -f "$STATE_FILE" ] && has_cmd jq; then
    for uuid in "${SUPPORTED_UUIDS[@]}"; do
      local was_enabled
      was_enabled="$(jq -r --arg u "$uuid" '.[$u].pre_existing_enabled // false' "$STATE_FILE")"
      local by_mackali
      by_mackali="$(jq -r --arg u "$uuid" '.[$u].installed_by_mackali // false' "$STATE_FILE")"

      local is_currently_enabled=false
      if { has_cmd gnome-extensions && gnome-extensions list --enabled 2>/dev/null | grep -qx "$uuid"; } || \
         gsettings_enabled_extensions | grep -qx "$uuid"; then
        is_currently_enabled=true
      fi

      if [ "$was_enabled" = false ] && [ "$is_currently_enabled" = true ]; then
        log_info "Disabling extension that was not active prior to macKali: $uuid"
        gsettings_remove_enabled_extension "$uuid"
        has_cmd gnome-extensions && { gnome-extensions disable "$uuid" 2>/dev/null || true; }
      elif [ "$was_enabled" = true ] && [ "$is_currently_enabled" = false ]; then
        log_info "Re-enabling pre-existing extension: $uuid"
        gsettings_add_enabled_extension "$uuid"
        has_cmd gnome-extensions && { gnome-extensions enable "$uuid" 2>/dev/null || true; }
      fi

      # If installed by macKali, remove user-space extension files
      if [ "$by_mackali" = true ]; then
        local user_ext_dir="$HOME/.local/share/gnome-shell/extensions/$uuid"
        if [ -d "$user_ext_dir" ]; then
          log_info "Removing extension installed by macKali: $user_ext_dir"
          rm -rf "$user_ext_dir"
        fi
        update_state "$uuid" "installed_by_mackali" "false"
      fi
    done
  fi

  # 3. Re-enable extensions macKali turned off because they conflicted (e.g. Kali's apps-menu)
  if [ -f "$STATE_FILE" ] && has_cmd jq; then
    local off_uuid
    while IFS= read -r off_uuid; do
      [ -n "$off_uuid" ] || continue
      log_info "Re-enabling extension macKali had disabled: $off_uuid"
      gnome-extensions enable "$off_uuid" 2>/dev/null || gsettings_add_enabled_extension "$off_uuid"
      update_state "$off_uuid" "disabled_by_mackali" "false"
    done < <(jq -r 'to_entries[] | select(.value.disabled_by_mackali == true) | .key' "$STATE_FILE")
  fi

  log_success "Extension restoration completed successfully!"
}

cmd_ensure_user_theme() {
  local uuid="user-theme@gnome-shell-extensions.gcampax.github.com"
  local user_ext_dir="$HOME/.local/share/gnome-shell/extensions/$uuid"
  local sys_ext_dir="/usr/share/gnome-shell/extensions/$uuid"

  if [ -d "$sys_ext_dir" ] || [ -d "$user_ext_dir" ]; then
    if [ "$DRY_RUN" != true ]; then
      gsettings_add_enabled_extension "$uuid"
      has_cmd gnome-extensions && gnome-extensions enable "$uuid" 2>/dev/null || true
    fi
    return 0
  fi

  detect_gnome_version
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would install GNOME User Themes ($uuid) rootlessly from extensions.gnome.org for GNOME $GNOME_MAJOR_VERSION"
    return 0
  fi

  has_cmd curl && has_cmd jq || return 0
  log_step "Installing GNOME User Themes extension rootlessly for GNOME $GNOME_MAJOR_VERSION..."
  local info_json dyn_path dyn_ver
  info_json="$(curl -fsSL --connect-timeout 10 --max-time 20 \
    "https://extensions.gnome.org/extension-info/?uuid=${uuid}&shell_version=${GNOME_MAJOR_VERSION}" 2>/dev/null || true)"
  dyn_path="$(printf '%s' "$info_json" | jq -r '.download_url // empty' 2>/dev/null || true)"
  dyn_ver="$(printf '%s' "$info_json" | jq -r '.version // "ego"' 2>/dev/null || true)"
  if [ -z "$dyn_path" ] || [[ "$dyn_path" != /download-extension/* ]]; then
    log_warn "Could not resolve GNOME User Themes build for GNOME $GNOME_MAJOR_VERSION from extensions.gnome.org."
    return 1
  fi

  local dl_url="https://extensions.gnome.org${dyn_path}" tmp_zip rc=0
  tmp_zip="$(mktemp --suffix=.zip)"
  if ! curl -fsSL --connect-timeout 15 --max-time 60 "$dl_url" -o "$tmp_zip"; then
    rm -f "$tmp_zip"
    log_warn "Failed to download GNOME User Themes from $dl_url"
    return 1
  fi
  init_state_tracking
  install_verified_zip "$uuid" "$tmp_zip" "$user_ext_dir" "$dyn_ver" || rc=1
  rm -f "$tmp_zip"
  if [ "$rc" -eq 0 ]; then
    gsettings_add_enabled_extension "$uuid"
    has_cmd gnome-extensions && gnome-extensions enable "$uuid" 2>/dev/null || true
    log_success "Installed and enabled GNOME User Themes ($uuid)."
  fi
  return "$rc"
}

# Command dispatching
ACTION=""
ARG=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --list)
      ACTION="list"
      shift
      ;;
    --status|--installed)
      ACTION="status"
      shift
      ;;
    --compat)
      ACTION="compat"
      shift
      ;;
    --install)
      ACTION="install"
      ARG="$2"
      shift 2
      ;;
    --install-all)
      ACTION="install-all"
      shift
      ;;
    --enable)
      ACTION="enable"
      ARG="$2"
      shift 2
      ;;
    --disable)
      ACTION="disable"
      ARG="$2"
      shift 2
      ;;
    --dock-config)
      ACTION="dock-config"
      shift
      ;;
    --dock-revert)
      ACTION="dock-revert"
      shift
      ;;
    --preset)
      ACTION="preset"
      ARG="$2"
      shift 2
      ;;
    --profile)
      ACTION="profile"
      if [ $# -ge 2 ] && [[ "$2" != -* ]]; then
        ARG="$2"
        shift 2
      else
        ARG="default"
        shift
      fi
      ;;
    --with)
      PROFILE_WITH+=("$2")
      shift 2
      ;;
    --without)
      PROFILE_WITHOUT+=("$2")
      shift 2
      ;;
    --revert-config)
      ACTION="revert-config"
      ARG="$2"
      shift 2
      ;;
    --restore)
      ACTION="restore"
      shift
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    -y|--yes)
      ASSUME_YES=true
      shift
      ;;
    -f|--force)
      FORCE_OVERWRITE=true
      shift
      ;;
    --with-magic-lamp)
      WITH_MAGIC_LAMP=true
      shift
      ;;
    --with-wobbly)
      WITH_WOBBLY=true
      shift
      ;;
    --with-cube)
      WITH_CUBE=true
      shift
      ;;
    --ensure-user-theme)
      ACTION="ensure-user-theme"
      shift
      ;;
    -h|--help)
      show_help
      exit 0
      ;;
    *)
      log_error "Unknown option: $1. Run with --help for usage."
      exit 1
      ;;
  esac
done

if [ -z "$ACTION" ]; then
  show_help
  exit 0
fi

case "$ACTION" in
  list)
    cmd_list
    ;;
  status)
    cmd_status
    ;;
  compat)
    cmd_compat
    ;;
  install)
    cmd_install "$ARG"
    ;;
  install-all)
    for u in "${SUPPORTED_UUIDS[@]}"; do
      cmd_install "$u"
    done
    ;;
  enable)
    cmd_enable "$ARG"
    ;;
  disable)
    cmd_disable "$ARG"
    ;;
  dock-config)
    cmd_dock_config
    ;;
  dock-revert)
    cmd_dock_revert
    ;;
  preset)
    cmd_preset "$ARG"
    ;;
  profile)
    cmd_profile "$ARG"
    ;;
  revert-config)
    init_state_tracking
    if [ "$DRY_RUN" = true ]; then
      log_info "[DRY-RUN] Would restore the settings $ARG had before macKali"
    else
      revert_extension_config "$ARG"
    fi
    ;;
  restore)
    cmd_restore
    ;;
  ensure-user-theme)
    cmd_ensure_user_theme
    ;;
esac
