#!/usr/bin/env bash
# macKali Interactive Terminal UI (TUI) Installer
# Phase 4A: Guided terminal customization wizard with whiptail/dialog and plain-terminal fallback.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib/common.sh"

MACKALI_VERSION="$(get_mackali_version "$REPO_ROOT")"

# Options & defaults
DRY_RUN=false
NON_INTERACTIVE=false
FORCE_BACKEND=""
PRESELECTED_PRESET=""
PRE_WITH=()
PRE_WITHOUT=()
PROFILE="default"
PRESELECTED_MODE=""
DO_BACKUP=true
CHECK_UPDATES=true

# Parse CLI arguments
while [[ $# -gt 0 ]]; do
  case "$1" in
    --plain|--text)
      FORCE_BACKEND="plain"
      shift
      ;;
    --whiptail)
      FORCE_BACKEND="whiptail"
      shift
      ;;
    --dialog)
      FORCE_BACKEND="dialog"
      shift
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --non-interactive)
      NON_INTERACTIVE=true
      shift
      ;;
    --preset)
      # v1 tiers (minimal, balanced, full) are gone: v2 has one profile with on/off components
      PRESELECTED_PRESET="$2"
      log_warn "--preset is ignored in v2; use --with/--without ID instead."
      shift 2
      ;;
    --with)
      PRE_WITH+=("$2")
      shift 2
      ;;
    --without)
      PRE_WITHOUT+=("$2")
      shift 2
      ;;
    --profile)
      PROFILE="$2"
      shift 2
      ;;
    --mode)
      PRESELECTED_MODE="$2"
      shift 2
      ;;
    --no-backup)
      DO_BACKUP=false
      shift
      ;;
    --no-update-check)
      CHECK_UPDATES=false
      shift
      ;;
    --help|-h)
      echo "macKali Interactive Terminal (TUI) Installer"
      echo "==========================================="
      echo "Usage: $0 [OPTIONS]"
      echo ""
      echo "Options:"
      echo "  --plain, --text      Force plain-terminal text mode (no whiptail/dialog)"
      echo "  --whiptail           Force whiptail dialog backend"
      echo "  --dialog             Force dialog backend"
      echo "  --dry-run            Simulate installation without modifying desktop settings"
      echo "  --non-interactive    Run without interactive prompts (uses defaults/flags)"
      echo "  --with ID            Pre-select a component (e.g. liquid-glass, wobbly, cube)"
      echo "  --without ID         Pre-deselect a component (e.g. dock, blur)"
      echo "  --profile NAME       Profile to use [default: default]"
      echo "  --mode MODE          Pre-select appearance mode (dark, light)"
      echo "  --no-backup          Disable automatic desktop settings backup"
      echo "  --no-update-check    Disable automatic online release update checks"
      echo "  -h, --help           Show this help message"
      echo ""
      echo "Entry points:"
      echo "  ./install.sh --interactive"
      echo "  ./scripts/install.sh --interactive"
      echo "  ./scripts/tui-installer.sh"
      exit 0
      ;;
    *)
      log_error "Unknown option: $1. Run with --help for usage."
      exit 1
      ;;
  esac
done

# Backend Detection
detect_backend() {
  local requested=""
  [ -n "$FORCE_BACKEND" ] && requested="$FORCE_BACKEND"
  [ -z "$requested" ] && [ -n "$TUI_BACKEND" ] && requested="$TUI_BACKEND"

  if [ -n "$requested" ]; then
    case "$requested" in
      whiptail)
        if has_cmd whiptail; then
          UI_BACKEND="whiptail"
          return 0
        else
          log_warn "whiptail is not installed. Falling back to plain-terminal mode."
          UI_BACKEND="plain"
          return 0
        fi
        ;;
      dialog)
        if has_cmd dialog; then
          UI_BACKEND="dialog"
          return 0
        else
          log_warn "dialog is not installed. Falling back to plain-terminal mode."
          UI_BACKEND="plain"
          return 0
        fi
        ;;
      plain|text)
        UI_BACKEND="plain"
        return 0
        ;;
      *)
        log_warn "Unknown UI backend '$requested'. Falling back to plain-terminal mode."
        UI_BACKEND="plain"
        return 0
        ;;
    esac
  fi

  # Non-interactive runs must never open blocking whiptail/dialog popups on a TTY
  if [ "$NON_INTERACTIVE" = true ]; then
    UI_BACKEND="plain"
    return 0
  fi

  # Auto-detect best available interactive backend
  if [ -t 0 ] && [ -t 1 ]; then
    if has_cmd whiptail; then
      UI_BACKEND="whiptail"
    elif has_cmd dialog; then
      UI_BACKEND="dialog"
    else
      UI_BACKEND="plain"
    fi
  else
    UI_BACKEND="plain"
  fi
}

detect_backend

# -------------------------------------------------------------
# UI Primitive Helpers (Whiptail / Dialog / Plain Fallback)
# -------------------------------------------------------------

ui_msgbox() {
  local title="$1"
  local text="$2"

  if [ "$UI_BACKEND" = "whiptail" ]; then
    whiptail --title "$title" --msgbox "$text" 20 76
  elif [ "$UI_BACKEND" = "dialog" ]; then
    dialog --title "$title" --msgbox "$text" 20 76
  else
    echo -e "\n${COLOR_BOLD}${COLOR_CYAN}=== $title ===${COLOR_RESET}" >&2
    echo -e "$text" >&2
    echo "" >&2
    if [ "$NON_INTERACTIVE" != true ] && [ -t 0 ]; then
      read -r -p "Press [Enter] to continue..." || true
    fi
  fi
}

ui_yesno() {
  local title="$1"
  local text="$2"
  local default_yes="${3:-true}"

  if [ "$UI_BACKEND" = "whiptail" ]; then
    if [ "$default_yes" = true ]; then
      whiptail --title "$title" --yesno "$text" 16 76
    else
      whiptail --title "$title" --defaultno --yesno "$text" 16 76
    fi
  elif [ "$UI_BACKEND" = "dialog" ]; then
    if [ "$default_yes" = true ]; then
      dialog --title "$title" --yesno "$text" 16 76
    else
      dialog --title "$title" --defaultno --yesno "$text" 16 76
    fi
  else
    echo -e "\n${COLOR_BOLD}${COLOR_CYAN}=== $title ===${COLOR_RESET}" >&2
    echo -e "$text" >&2
    local prompt_hint="[Y/n]"
    [ "$default_yes" = false ] && prompt_hint="[y/N]"

    if [ "$NON_INTERACTIVE" = true ]; then
      [ "$default_yes" = true ] && return 0 || return 1
    fi

    local ans=""
    read -r -p "Choice $prompt_hint: " ans || ans=""
    ans="$(echo "$ans" | tr '[:upper:]' '[:lower:]')"
    if [ -z "$ans" ]; then
      [ "$default_yes" = true ] && return 0 || return 1
    fi
    if [[ "$ans" =~ ^(y|yes)$ ]]; then
      return 0
    else
      return 1
    fi
  fi
}

ui_menu() {
  local title="$1"
  local text="$2"
  local default_item="$3"
  shift 3
  local options=("$@")

  if [ "$UI_BACKEND" = "whiptail" ]; then
    local choice
    choice=$(whiptail --title "$title" --default-item "$default_item" --menu "$text" 20 76 6 "${options[@]}" 3>&1 1>&2 2>&3) || return 1
    echo "$choice"
  elif [ "$UI_BACKEND" = "dialog" ]; then
    local choice
    choice=$(dialog --title "$title" --default-item "$default_item" --menu "$text" 20 76 6 "${options[@]}" 3>&1 1>&2 2>&3) || return 1
    echo "$choice"
  else
    echo -e "\n${COLOR_BOLD}${COLOR_CYAN}=== $title ===${COLOR_RESET}" >&2
    echo -e "$text\n" >&2

    local idx=1
    declare -A num_to_tag
    local default_num=1

    for ((i=0; i<${#options[@]}; i+=2)); do
      local tag="${options[i]}"
      local desc="${options[i+1]}"
      num_to_tag[$idx]="$tag"
      if [ "$tag" = "$default_item" ]; then
        default_num=$idx
        echo -e "  ${COLOR_BOLD}$idx)${COLOR_RESET} ${COLOR_GREEN}$tag${COLOR_RESET} (Default) - $desc" >&2
      else
        echo -e "  ${COLOR_BOLD}$idx)${COLOR_RESET} $tag - $desc" >&2
      fi
      idx=$((idx + 1))
    done

    if [ "$NON_INTERACTIVE" = true ]; then
      echo "$default_item"
      return 0
    fi

    local max_num=$((idx - 1))
    local sel=""
    read -r -p "Enter selection [1-$max_num, default: $default_num] (or 'q' to cancel): " sel || sel=""
    if [[ "$sel" =~ ^(q|quit|cancel)$ ]]; then
      return 1
    fi
    if [ -z "$sel" ]; then
      echo "${num_to_tag[$default_num]}"
      return 0
    fi
    if [ -n "${num_to_tag[$sel]}" ]; then
      echo "${num_to_tag[$sel]}"
      return 0
    fi

    # Fallback to direct tag match if user typed tag name
    for ((i=0; i<${#options[@]}; i+=2)); do
      if [ "${options[i]}" = "$sel" ]; then
        echo "$sel"
        return 0
      fi
    done

    echo "${num_to_tag[$default_num]}"
  fi
}

ui_radiolist() {
  local title="$1"
  local text="$2"
  local default_item="$3"
  shift 3
  local options=("$@")

  if [ "$UI_BACKEND" = "whiptail" ]; then
    local choice
    choice=$(whiptail --title "$title" --radiolist "$text" 16 76 4 "${options[@]}" 3>&1 1>&2 2>&3) || return 1
    echo "$choice"
  elif [ "$UI_BACKEND" = "dialog" ]; then
    local choice
    choice=$(dialog --title "$title" --radiolist "$text" 16 76 4 "${options[@]}" 3>&1 1>&2 2>&3) || return 1
    echo "$choice"
  else
    echo -e "\n${COLOR_BOLD}${COLOR_CYAN}=== $title ===${COLOR_RESET}" >&2
    echo -e "$text\n" >&2

    local idx=1
    declare -A num_to_tag
    local default_num=1

    for ((i=0; i<${#options[@]}; i+=3)); do
      local tag="${options[i]}"
      local desc="${options[i+1]}"
      local status="${options[i+2]}"
      num_to_tag[$idx]="$tag"
      if [ "$status" = "ON" ] || [ "$tag" = "$default_item" ]; then
        default_num=$idx
        echo -e "  ${COLOR_BOLD}$idx)${COLOR_RESET} ${COLOR_GREEN}$tag${COLOR_RESET} (Default) - $desc" >&2
      else
        echo -e "  ${COLOR_BOLD}$idx)${COLOR_RESET} $tag - $desc" >&2
      fi
      idx=$((idx + 1))
    done

    if [ "$NON_INTERACTIVE" = true ]; then
      echo "$default_item"
      return 0
    fi

    local max_num=$((idx - 1))
    local sel=""
    read -r -p "Enter selection [1-$max_num, default: $default_num] (or 'q' to cancel): " sel || sel=""
    if [[ "$sel" =~ ^(q|quit|cancel)$ ]]; then
      return 1
    fi
    if [ -z "$sel" ]; then
      echo "${num_to_tag[$default_num]}"
      return 0
    fi
    if [ -n "${num_to_tag[$sel]}" ]; then
      echo "${num_to_tag[$sel]}"
      return 0
    fi

    echo "${num_to_tag[$default_num]}"
  fi
}

# -------------------------------------------------------------
# v2 flow: one profile, a checklist of its components, light or dark, one confirmation.
# Everything is driven by profiles/default.json, so the TUI never drifts from the installer.
# -------------------------------------------------------------
PROFILE_FILE="$REPO_ROOT/profiles/${PROFILE:-default}.json"
SELECTED_MODE="${PRESELECTED_MODE:-dark}"
declare -A COMPONENT_ON=()
COMPONENT_IDS=()

load_components() {
  if [ ! -f "$PROFILE_FILE" ] || ! has_cmd jq; then
    log_error "Profile $PROFILE_FILE (or jq) is missing."
    exit 1
  fi
  local id def
  while IFS=$'\t' read -r id def; do
    COMPONENT_IDS+=("$id")
    COMPONENT_ON[$id]="$def"
  done < <(jq -r '.components[] | [.id, (.default | tostring)] | @tsv' "$PROFILE_FILE")
  for id in "${PRE_WITH[@]}"; do COMPONENT_ON[$id]=true; done
  for id in "${PRE_WITHOUT[@]}"; do COMPONENT_ON[$id]=false; done
  for id in "${PRE_WITH[@]}" "${PRE_WITHOUT[@]}"; do
    [ -n "${COMPONENT_ON[$id]+set}" ] && printf '%s\n' "${COMPONENT_IDS[@]}" | grep -qx "$id" || {
      log_error "Unknown component '$id'. Components: ${COMPONENT_IDS[*]}"
      exit 1
    }
  done
}

summary_of() {
  jq -r --arg c "$1" '.components[] | select(.id == $c) | .summary' "$PROFILE_FILE"
}

step_welcome() {
  ui_msgbox "macKali v${MACKALI_VERSION#v}" "macKali makes Kali GNOME look and work like macOS:
MacTahoe theme, menu bar with the logo menu, Dynamic Island, GlideDock,
Control Center, rounded corners and window animations.

Next you can switch parts on or off, then confirm once.
Nothing is changed before you confirm.$( [ "$DRY_RUN" = true ] && printf '\n\nDRY RUN: the installer only shows what it would do.')"
}

# Checklist of every profile component (whiptail/dialog), or numbered toggles (plain)
step_components() {
  [ "$NON_INTERACTIVE" = true ] && return 0
  local id
  if [ "$UI_BACKEND" = "whiptail" ] || [ "$UI_BACKEND" = "dialog" ]; then
    local items=() picked
    for id in "${COMPONENT_IDS[@]}"; do
      items+=("$id" "$(summary_of "$id" | cut -c1-58)" "$( [ "${COMPONENT_ON[$id]}" = true ] && echo ON || echo OFF)")
    done
    picked=$("$UI_BACKEND" --title "Components" --separate-output --checklist \
      "Space toggles, Enter accepts. Liquid Glass, wobbly and cube are off by default." \
      22 78 12 "${items[@]}" 3>&1 1>&2 2>&3) || { log_info "Cancelled. Nothing was changed."; exit 0; }
    for id in "${COMPONENT_IDS[@]}"; do COMPONENT_ON[$id]=false; done
    while IFS= read -r id; do
      id="${id//\"/}"
      [ -n "$id" ] && COMPONENT_ON[$id]=true
    done <<< "$picked"
    return 0
  fi

  local sel n
  while true; do
    echo -e "\n${COLOR_BOLD}${COLOR_CYAN}=== Components ===${COLOR_RESET}" >&2
    n=1
    for id in "${COMPONENT_IDS[@]}"; do
      printf '  %2d) [%s] %-15s %s\n' "$n" "$( [ "${COMPONENT_ON[$id]}" = true ] && echo x || echo ' ')" "$id" "$(summary_of "$id" | cut -c1-52)" >&2
      n=$((n + 1))
    done
    read -r -p "Numbers to toggle (e.g. '6 12'), Enter to accept, q to cancel: " sel || sel=""
    [ -z "$sel" ] && return 0
    if [[ "$sel" =~ ^(q|quit|cancel)$ ]]; then
      log_info "Cancelled. Nothing was changed."
      exit 0
    fi
    for n in $sel; do
      if [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le "${#COMPONENT_IDS[@]}" ]; then
        id="${COMPONENT_IDS[$((n - 1))]}"
        if [ "${COMPONENT_ON[$id]}" = true ]; then COMPONENT_ON[$id]=false; else COMPONENT_ON[$id]=true; fi
      fi
    done
  done
}

step_mode() {
  [ "$NON_INTERACTIVE" = true ] && return 0
  [ "${COMPONENT_ON[appearance]}" = true ] || return 0
  local on_dark=ON on_light=OFF choice
  [ "$SELECTED_MODE" = light ] && { on_dark=OFF; on_light=ON; }
  choice="$(ui_radiolist "Appearance" "Start in light or dark? You can switch any time in Control Center." "$SELECTED_MODE" \
    "dark" "Dark (MacTahoe Dark, Tahoe night wallpaper)" "$on_dark" \
    "light" "Light (MacTahoe Light, Tahoe day wallpaper)" "$on_light")" || { log_info "Cancelled. Nothing was changed."; exit 0; }
  SELECTED_MODE="${choice//\"/}"
}

step_confirm() {
  local on="" off="" id conflicts="" active_exts=""
  for id in "${COMPONENT_IDS[@]}"; do
    if [ "${COMPONENT_ON[$id]}" = true ]; then on+="  + $id"$'\n'; else off+="$id "; fi
  done
  # Detect currently enabled extensions that conflict with selected macKali extensions
  if has_cmd jq && { has_cmd gnome-extensions || has_cmd gsettings; }; then
    active_exts="$( { gnome-extensions list --enabled 2>/dev/null || true;
                      gsettings get org.gnome.shell enabled-extensions 2>/dev/null | grep -oE "'[^']+'" | tr -d "'" || true;
                    } | sort -u )"
    if [ -n "$active_exts" ]; then
      local uuid mf c found=()
      for id in "${COMPONENT_IDS[@]}"; do
        [ "${COMPONENT_ON[$id]}" = true ] || continue
        uuid="$(jq -r --arg c "$id" '.components[] | select(.id == $c and .kind == "extension") | .uuid // empty' "$PROFILE_FILE")"
        [ -n "$uuid" ] || continue
        for mf in "$REPO_ROOT"/extensions/manifests/*.json; do
          [ -f "$mf" ] || continue
          [ "$(jq -r '.uuid // empty' "$mf" 2>/dev/null)" = "$uuid" ] || continue
          while IFS= read -r c; do
            [ -n "$c" ] || continue
            if printf '%s\n' "$active_exts" | grep -qx "$c"; then
              found+=("$c")
            fi
          done < <(jq -r '.known_conflicts[]? // empty' "$mf" 2>/dev/null || true)
        done
      done
      if [ "${#found[@]}" -gt 0 ]; then
        conflicts="$(printf '  ! %s\n' "${found[@]}" | sort -u)"
      fi
    fi
  fi
  local conflict_block=""
  if [ -n "$conflicts" ]; then
    conflict_block="
Conflicting active extensions (will be disabled & restored on uninstall):
$conflicts"
  fi
  local text="Will install:
$on
Left out: ${off:-nothing}
Start in: $SELECTED_MODE
Backup first: $( [ "$DO_BACKUP" = true ] && echo yes || echo no )${conflict_block}
$( [ "$DRY_RUN" = true ] && echo "Mode: DRY RUN (nothing is changed)" || echo "After installing, log out and back in once so GNOME loads the new extensions.")

Go ahead?"
  if ! ui_yesno "Confirm" "$text" true; then
    log_info "Cancelled. Nothing was changed."
    exit 0
  fi
}

step_execute() {
  local cmd=("$REPO_ROOT/scripts/install.sh" "--profile" "${PROFILE:-default}" "--mode" "$SELECTED_MODE") id default
  for id in "${COMPONENT_IDS[@]}"; do
    default="$(jq -r --arg c "$id" '.components[] | select(.id == $c) | .default' "$PROFILE_FILE")"
    if [ "${COMPONENT_ON[$id]}" = true ] && [ "$default" != true ]; then cmd+=("--with" "$id"); fi
    if [ "${COMPONENT_ON[$id]}" != true ] && [ "$default" = true ]; then cmd+=("--without" "$id"); fi
  done
  [ "$DO_BACKUP" = true ] || cmd+=("--no-backup")
  [ "$DRY_RUN" = true ] && cmd+=("--dry-run")
  [ "$CHECK_UPDATES" = false ] && cmd+=("--no-update-check")

  log_step "Running: ${cmd[*]#"$REPO_ROOT/"}"
  local code=0
  "${cmd[@]}" || code=$?

  if [ "$code" -ne 0 ]; then
    ui_msgbox "Something went wrong" "The installer stopped with an error (exit $code).

Undo what macKali changed:   ./scripts/uninstall.sh
Restore the full backup:     ./scripts/uninstall.sh --restore-backup"
    return "$code"
  fi
  if [ "$DRY_RUN" = true ]; then
    ui_msgbox "Dry run finished" "Nothing was changed. Run again without --dry-run to install."
    return 0
  fi
  ui_msgbox "macKali installed" "Log out and back in once so GNOME loads the new extensions.

Change things later:   macKali Settings (logo menu > macKali Settings…)
Undo macKali:          ./scripts/uninstall.sh
Restore full backup:   ./scripts/uninstall.sh --restore-backup
Desktop broken? Press Ctrl+Alt+F3, log in, run:
  gsettings set org.gnome.shell disable-user-extensions true"
}

main() {
  check_not_root
  if [ "$CHECK_UPDATES" = true ]; then
    check_for_updates 2 "notify"
  fi
  load_components
  step_welcome
  step_components
  step_mode
  step_confirm
  step_execute
}

main "$@"
