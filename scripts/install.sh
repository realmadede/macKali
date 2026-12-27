#!/usr/bin/env bash
# macKali Installer Engine (v2: single install profile)

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib/common.sh"

ACTION="interactive"
PROFILE="default"
PRESET=""
WITH_IDS=()
WITHOUT_IDS=()
DRY_RUN=false
DO_BACKUP=true
CURSORS_ONLY=false
APPLY_APPEARANCE=true
TRAFFIC_LIGHTS_ONLY=false
APPEARANCE_MODE="dark"
MODE_EXPLICIT=false
APPLY_EXTENSIONS=true
APPLY_WALLPAPER=false
DOCK_ONLY=false
CHECK_UPDATES=true

# Banner
print_banner() {
  echo -e "${COLOR_BOLD}${COLOR_CYAN}"
  echo "  __  __            ____  __      _ _ "
  echo " |  \/  |          |  _ \ \ \    / / |"
  echo " | \  / | __ _  ___| |_) | \ \  / /| |"
  echo " | |\/| |/ _\` |/ __|  _ <   \ \/ / | |"
  echo " | |  | | (_| | (__| |_) |   \  /  | |"
  echo " |_|  |_|\__,_|\___|____/     \/   |_|"
  echo -e "${COLOR_RESET}"
  echo -e "${COLOR_BOLD}macKali: macOS Desktop Customization for Kali Linux & GNOME${COLOR_RESET}"
  local ver
  ver="$(get_mackali_version "$REPO_ROOT")"
  echo -e "${COLOR_GREEN}Release v${ver}${COLOR_RESET}"
  echo ""
}

# Parse options
while [[ $# -gt 0 ]]; do
  case "$1" in
    --interactive|-i)
      shift
      exec "$SCRIPT_DIR/tui-installer.sh" "$@"
      ;;
    --check)
      ACTION="check"
      shift
      ;;
    --check-update|--check-updates)
      ACTION="check_update"
      shift
      ;;
    --update)
      shift
      exec "$SCRIPT_DIR/update.sh" "$@"
      ;;
    --no-update-check)
      CHECK_UPDATES=false
      shift
      ;;
    --yes|-y)
      # Accepted for compatibility with top-level install.sh (non-interactive by default here)
      shift
      ;;
    --profile)
      [ $# -ge 2 ] || { log_error "Option $1 requires an argument"; exit 1; }
      PROFILE="$2"
      shift 2
      ;;
    --profile=*)
      PROFILE="${1#*=}"
      shift
      ;;
    --preset)
      [ $# -ge 2 ] || { log_error "Option $1 requires an argument"; exit 1; }
      PRESET="$2"
      shift 2
      ;;
    --preset=*)
      PRESET="${1#*=}"
      shift
      ;;
    --with)
      [ $# -ge 2 ] || { log_error "Option $1 requires an argument"; exit 1; }
      WITH_IDS+=("$2")
      shift 2
      ;;
    --with=*)
      WITH_IDS+=("${1#*=}")
      shift
      ;;
    --without)
      [ $# -ge 2 ] || { log_error "Option $1 requires an argument"; exit 1; }
      WITHOUT_IDS+=("$2")
      shift 2
      ;;
    --without=*)
      WITHOUT_IDS+=("${1#*=}")
      shift
      ;;
    --with-liquid-glass)
      WITH_IDS+=("liquid-glass")
      shift
      ;;
    --no-extensions)
      APPLY_EXTENSIONS=false
      shift
      ;;
    --appearance)
      APPLY_APPEARANCE=true
      TRAFFIC_LIGHTS_ONLY=false
      shift
      ;;
    --traffic-lights)
      APPLY_APPEARANCE=true
      TRAFFIC_LIGHTS_ONLY=true
      shift
      ;;
    --no-appearance|--no-traffic-lights)
      APPLY_APPEARANCE=false
      TRAFFIC_LIGHTS_ONLY=false
      shift
      ;;
    --mode)
      [ $# -ge 2 ] || { log_error "Option $1 requires an argument"; exit 1; }
      APPEARANCE_MODE="$2"
      MODE_EXPLICIT=true
      shift 2
      ;;
    --mode=*)
      APPEARANCE_MODE="${1#*=}"
      MODE_EXPLICIT=true
      shift
      ;;
    --wallpaper)
      APPLY_WALLPAPER=true
      shift
      ;;
    --extensions)
      APPLY_EXTENSIONS=true
      shift
      ;;
    --dock-only)
      DOCK_ONLY=true
      APPLY_APPEARANCE=false
      shift
      ;;
    --with-magic-lamp)
      WITH_IDS+=("magic-lamp")
      shift
      ;;
    --with-wobbly)
      WITH_IDS+=("wobbly")
      shift
      ;;
    --with-cube)
      WITH_IDS+=("cube")
      shift
      ;;
    --cursors-only)
      CURSORS_ONLY=true
      APPLY_APPEARANCE=false
      APPLY_WALLPAPER=false
      APPLY_EXTENSIONS=false
      shift
      ;;
    --backup)
      DO_BACKUP=true
      shift
      ;;
    --no-backup)
      DO_BACKUP=false
      shift
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --help|-h)
      print_banner
      echo "Usage: $0 [OPTIONS]"
      echo ""
      echo "Options:"
      echo "  -i, --interactive      Run interactive terminal customization wizard (TUI)"
      echo "      --check            Run environment and GNOME compatibility checks"
      echo "      --check-update     Check official GitHub releases for newer version"
      echo "      --update           Download, verify SHA-256, and update macKali"
      echo "      --no-update-check  Disable automatic online release update checks"
      echo "      --profile NAME     Install profile [default: default]"
      echo "      --with ID          Turn a component on (e.g. liquid-glass, wobbly, cube)"
      echo "      --without ID       Turn a component off (e.g. dock, blur, control-center)"
      echo "      --with-liquid-glass Same as --with liquid-glass"
      echo "      --no-extensions    Skip GNOME extensions entirely"
      echo "      --preset NAME      [deprecated] v1 presets; v2 always uses the profile"
      echo "      --appearance       Apply macOS appearance (color-scheme, window buttons, wallpapers)"
      echo "      --traffic-lights   Apply only macOS circular traffic light window controls"
      echo "      --mode [dark|light] Set appearance color mode [default: dark]"
      echo "      --wallpaper        Apply bundled 4K macOS Light & Dark wallpapers"
      echo "      --extensions       Configure GNOME extensions (on by default in v2)"
      echo "      --dock-only        Install and configure only the dock (GlideDock)"
      echo "      --with-magic-lamp  [deprecated] Same as --with magic-lamp (on by default)"
      echo "      --with-wobbly      [deprecated] Same as --with wobbly"
      echo "      --with-cube        [deprecated] Same as --with cube"
      echo "      --cursors-only     Install only the MacTahoe cursor theme"
      echo "      --backup           Create a timestamped backup before installation [default]"
      echo "      --no-backup        Skip automatic desktop backup before installation"
      echo "      --dry-run          Preview installation operations without modifying system"
      echo "  -h, --help             Show this help message"
      exit 0
      ;;
    *)
      echo "Unknown option: $1. Run with --help for usage."
      exit 1
      ;;
  esac
done

print_banner
check_not_root

# Handle --check-update
if [ "$ACTION" = "check_update" ]; then
  check_for_updates 6 "check"
  exit 0
fi

# Run non-blocking update check notification if enabled
if [ "$CHECK_UPDATES" = true ] && [ "$ACTION" != "check" ]; then
  check_for_updates 2 "notify"
fi

# Handle --check
if [ "$ACTION" = "check" ]; then
  exec "$SCRIPT_DIR/compat-check.sh"
fi

# Detect environment
log_step "Detecting Environment..."
detect_os
detect_de
detect_gnome_version
detect_session_type
echo "  Detected OS:     $OS_NAME"
echo "  Desktop:         $DE_NAME"
echo "  GNOME Version:   $GNOME_VERSION"
echo "  Session Type:    $SESSION_TYPE"
echo ""

# Validate the profile and component choices before making any modifications or backups
if ! has_cmd jq; then
  log_error "'jq' is required to parse profiles."
  log_warn "Install it with: sudo apt install jq"
  exit 1
fi
PROFILE_FILE="$REPO_ROOT/profiles/$PROFILE.json"
if [ ! -f "$PROFILE_FILE" ]; then
  log_error "Profile '$PROFILE' not found at $PROFILE_FILE"
  exit 1
fi

if [ -n "$PRESET" ]; then
  case "$PRESET" in
    minimal|balanced|full)
      log_warn "--preset is deprecated: macKali v2 has one profile with everything on except Liquid Glass."
      log_warn "Installing the '$PROFILE' profile. Use --with / --without to change components."
      ;;
    *)
      log_error "Preset '$PRESET' not found (v1 presets were minimal, balanced, full)"
      exit 1
      ;;
  esac
fi

for cid in "${WITH_IDS[@]}" "${WITHOUT_IDS[@]}"; do
  if ! jq -e --arg c "$cid" '.components | map(.id) | index($c)' "$PROFILE_FILE" >/dev/null; then
    log_error "Unknown component '$cid'. Components: $(jq -r '[.components[].id] | join(", ")' "$PROFILE_FILE")"
    exit 1
  fi
done

# Is a component on? Profile default, then --with, then --without (last word wins)
component_on() {
  local id="$1" state c
  state="$(jq -r --arg c "$id" '.components[] | select(.id == $c) | .default' "$PROFILE_FILE")"
  for c in "${WITH_IDS[@]}"; do [ "$c" = "$id" ] && state=true; done
  for c in "${WITHOUT_IDS[@]}"; do [ "$c" = "$id" ] && state=false; done
  [ "$state" = true ]
}

# Handle backup
if [ "$DO_BACKUP" = true ]; then
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would create backup via scripts/backup.sh"
  else
    if ! "$SCRIPT_DIR/backup.sh"; then
      log_error "Backup creation failed. Aborting installation to protect existing desktop settings."
      exit 1
    fi
    echo ""
  fi
fi

log_step "Profile: $(jq -r '.name' "$PROFILE_FILE")"
echo "  $(jq -r '.description' "$PROFILE_FILE")"
echo ""
echo "------------------------------------------------------------"
echo "Components:"
while IFS=$'\t' read -r cid csummary; do
  if component_on "$cid"; then
    echo "  [x] $cid: $csummary"
  else
    echo "  [ ] $cid: $csummary"
  fi
done < <(jq -r '.components[] | [.id, .summary] | @tsv' "$PROFILE_FILE")
echo "------------------------------------------------------------"
echo ""

if [ "$CURSORS_ONLY" = true ]; then
  APPLY_APPEARANCE=false
  APPLY_EXTENSIONS=false
fi
component_on appearance || APPLY_APPEARANCE=false

# 1. Install Cursors
if [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on cursors; then
  log_step "Installing MacTahoe Cursor Theme..."
  CUR_CMD=("$SCRIPT_DIR/providers/mactahoe-provider.sh" "--install" "--cursors")
  [ "$DRY_RUN" = true ] && CUR_CMD+=("--dry-run")
  if ! "${CUR_CMD[@]}"; then
    log_warn "MacTahoe cursors failed; installing the bundled WhiteSur cursors instead."
    [ "$DRY_RUN" = true ] || "$REPO_ROOT/themes/cursors/install.sh"
  fi
fi

# 2. Install SF fonts, sounds and wallpapers locally
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on apple-assets; then
  echo ""
  log_step "Installing Apple fonts, sounds and wallpapers for this user..."
  AA_CMD=("$SCRIPT_DIR/providers/apple-assets-provider.sh" "--install")
  [ "$DRY_RUN" = true ] && AA_CMD+=("--dry-run")
  "${AA_CMD[@]}" || log_warn "Apple assets were skipped; macKali continues with open fallbacks."
fi

# 2b. Apply bundled wallpaper if requested
if [ "$APPLY_WALLPAPER" = true ]; then
  echo ""
  log_step "Applying macOS 4K Wallpapers..."
  if [ "$DRY_RUN" = true ]; then
    "$SCRIPT_DIR/providers/wallpaper-provider.sh" --bundled --dry-run
  else
    "$SCRIPT_DIR/providers/wallpaper-provider.sh" --bundled
  fi
fi

# 3. Apply Appearance Settings & Circular Traffic Lights
if [ "$APPLY_APPEARANCE" = true ] && [ "$CURSORS_ONLY" != true ]; then
  echo ""
  log_step "Configuring macOS Appearance & Circular Traffic Lights..."
  if [ "$TRAFFIC_LIGHTS_ONLY" = true ]; then
    TL_CMD=("$SCRIPT_DIR/appearance.sh" "--traffic-lights")
    [ "$MODE_EXPLICIT" = true ] && TL_CMD+=("--mode" "$APPEARANCE_MODE")
    if [ "$DRY_RUN" = true ]; then
      "${TL_CMD[@]}" --preview
    else
      "${TL_CMD[@]}" --yes
    fi
  else
    PRESET_NAME="mactahoe-dark"
    [ "$APPEARANCE_MODE" = "light" ] && PRESET_NAME="mactahoe-light"
    MT_CMD=("$SCRIPT_DIR/providers/mactahoe-provider.sh" "--install" "--gtk" "--icons" "--overlay" "--firefox")
    [ "$DRY_RUN" = true ] && MT_CMD+=("--dry-run")
    "${MT_CMD[@]}" || log_warn "Some MacTahoe parts failed to install; the appearance step uses what is available."
    if [ "$DRY_RUN" = true ]; then
      "$SCRIPT_DIR/appearance.sh" --preset "$PRESET_NAME" --preview
    else
      "$SCRIPT_DIR/appearance.sh" --preset "$PRESET_NAME" --yes
    fi
    # If the user explicitly passed --wallpaper, re-apply the bundled pair after preset application
    if [ "$APPLY_WALLPAPER" = true ]; then
      if [ "$DRY_RUN" = true ]; then
        "$SCRIPT_DIR/providers/wallpaper-provider.sh" --bundled --dry-run
      else
        "$SCRIPT_DIR/providers/wallpaper-provider.sh" --bundled
      fi
    fi
  fi
fi

# 3a. mackalid: keeps the MacTahoe themes and libadwaita CSS in step with light/dark
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && [ "$APPLY_APPEARANCE" = true ]; then
  MD_CMD=("$SCRIPT_DIR/providers/mackalid-provider.sh" "--install")
  [ "$DRY_RUN" = true ] && MD_CMD+=("--dry-run")
  "${MD_CMD[@]}" || log_warn "mackalid skipped; switch light/dark themes from Control Center instead."
fi

# 3b. Menu-bar logo, derived locally from the Kali emblem installed on this machine
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on menubar; then
  LOGO_CMD=("$SCRIPT_DIR/providers/logo-provider.sh" "--install")
  [ "$DRY_RUN" = true ] && LOGO_CMD+=("--dry-run")
  "${LOGO_CMD[@]}" || log_warn "Menu-bar logo skipped; the menu bar uses a generic icon."
fi

# 4. GNOME extensions from the profile (dock, blur, Control Center, corners, animations)
if [ "$DOCK_ONLY" = true ] || [ "$APPLY_EXTENSIONS" = true ]; then
  echo ""
  log_step "Applying profile extensions ($PROFILE)..."
  EXT_CMD=("$SCRIPT_DIR/extensions-manager.sh" "--profile" "$PROFILE")
  [ "$DRY_RUN" = true ] && EXT_CMD+=("--dry-run")
  if [ "$DOCK_ONLY" = true ]; then
    while IFS= read -r cid; do
      [ "$cid" = "dock" ] || EXT_CMD+=("--without" "$cid")
    done < <(jq -r '.components[] | select(.kind == "extension" or .kind == "option") | .id' "$PROFILE_FILE")
  else
    for cid in "${WITH_IDS[@]}"; do EXT_CMD+=("--with" "$cid"); done
    for cid in "${WITHOUT_IDS[@]}"; do EXT_CMD+=("--without" "$cid"); done
  fi
  "${EXT_CMD[@]}"
fi

# 5. Quick Look: Files previews the selected file with Space when GNOME Sushi is installed.
#    macKali stays rootless, so it only checks and tells you the one command if it is missing.
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on quick-look; then
  echo ""
  log_step "Checking Quick Look (GNOME Sushi)..."
  # gnome-sushi installs /usr/bin/sushi (MACKALI_SUSHI_BIN lets the tests pretend it is missing)
  if command -v "${MACKALI_SUSHI_BIN:-sushi}" >/dev/null 2>&1; then
    log_success "Quick Look is ready: select a file in Files and press Space."
  else
    log_warn "Quick Look needs GNOME Sushi. Install it with: sudo apt install gnome-sushi"
  fi
fi

# 6. Login screen (opt-in): built as this user, then one sudo copy with a backup of the original
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on gdm; then
  echo ""
  log_step "Installing the macKali login screen (asks for your password once)..."
  GDM_CMD=("$SCRIPT_DIR/providers/gdm-provider.sh" "--install")
  [ "$DRY_RUN" = true ] && GDM_CMD+=("--dry-run")
  "${GDM_CMD[@]}" || log_warn "Login screen skipped; the rest of macKali is installed."
fi

# 7. ⌘ shortcuts (opt-in): Super acts as Cmd via keyd; physical Ctrl+C stays intact
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on cmd-shortcuts; then
  echo ""
  log_step "Enabling macKali ⌘ shortcuts (asks for your password once)..."
  CMD_SC=("$SCRIPT_DIR/providers/cmd-shortcuts-provider.sh" "--install")
  [ "$DRY_RUN" = true ] && CMD_SC+=("--dry-run")
  "${CMD_SC[@]}" || log_warn "⌘ shortcuts skipped; the rest of macKali is installed."
fi

# 8. GNOME Terminal macOS profile (rootless): dedicated profile synced with Light/Dark
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on terminal-profile; then
  echo ""
  log_step "Installing macKali GNOME Terminal profile..."
  TERM_CMD=("$SCRIPT_DIR/providers/terminal-provider.sh" "--install" "--mode" "follow")
  [ "$DRY_RUN" = true ] && TERM_CMD+=("--dry-run")
  "${TERM_CMD[@]}" || log_warn "GNOME Terminal profile skipped; the rest of macKali is installed."
fi

echo ""
log_success "macKali installation tasks completed!"
if [ "$DRY_RUN" != true ]; then
  if [ -n "${XDG_CURRENT_DESKTOP:-}" ] && [[ "${XDG_CURRENT_DESKTOP,,}" != *gnome* ]]; then
    echo ""
    log_warn "Detected desktop session '${XDG_CURRENT_DESKTOP}'. macKali is built for Linux GNOME — switch to a GNOME session at login for Dynamic Island, GlideDock, and circular traffic lights."
  fi
  if [ ! -d "/usr/share/gnome-shell/extensions/user-theme@gnome-shell-extensions.gcampax.github.com" ] \
    && [ ! -d "$HOME/.local/share/gnome-shell/extensions/user-theme@gnome-shell-extensions.gcampax.github.com" ]; then
    echo ""
    if command -v dnf >/dev/null 2>&1; then
      log_warn "GNOME User Themes extension is not installed (needed for the macOS Shell theme). Install it with: sudo dnf install gnome-shell-extension-user-theme && gnome-extensions enable user-theme@gnome-shell-extensions.gcampax.github.com"
    elif command -v pacman >/dev/null 2>&1; then
      log_warn "GNOME User Themes extension is not installed (needed for the macOS Shell theme). Install it with: sudo pacman -S gnome-shell-extensions && gnome-extensions enable user-theme@gnome-shell-extensions.gcampax.github.com"
    else
      log_warn "GNOME User Themes extension is not installed (needed for the macOS Shell theme). Install it with: sudo apt install gnome-shell-extensions && gnome-extensions enable user-theme@gnome-shell-extensions.gcampax.github.com"
    fi
  fi
  echo ""
  echo "Important — finish applying to every app:"
  echo "  1. Log out and log back in once so GNOME Shell loads the extensions and menu bar."
  echo "  2. Close and reopen running apps (Terminal, Firefox, Files, etc.) so circular traffic lights and GTK3/GTK4 themes apply everywhere."
fi
echo ""
echo "Next Steps:"
if [ -x "$HOME/.local/bin/mackali-settings" ] && [[ ":${PATH}:" != *":$HOME/.local/bin:"* ]]; then
  echo "  - Open macKali Settings:   ~/.local/bin/mackali-settings (or launch from the app grid)"
else
  echo "  - Open macKali Settings:   mackali-settings"
fi
echo "  - Check extension status:  ./scripts/extensions-manager.sh --status"
echo "  - Check appearance status: ./scripts/appearance.sh --status"
echo "  - Restore desktop anytime: ./scripts/restore.sh"
echo "  - Full scoped uninstall:   ./scripts/uninstall.sh"
echo "  - Emergency safe recovery: See docs/troubleshooting.md"
