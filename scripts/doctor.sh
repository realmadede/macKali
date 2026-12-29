#!/usr/bin/env bash
# ==============================================================================
# macKali Doctor — Self-Healing Desktop Health & Diagnostics
# Checks GNOME extension state, GPU/RAM health, Rust tools, traffic lights,
# Flatpak overrides, and optional helpers. Non-destructive unless --fix is given.
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib/common.sh"

FIX_MODE=false
for arg in "$@"; do
  case "$arg" in
    --fix) FIX_MODE=true ;;
    -h|--help)
      echo "macKali Doctor — Desktop Health & Self-Healing Diagnostics"
      echo "Usage: $0 [--fix]"
      echo ""
      echo "  (default)   Run read-only health checks and print recommendations"
      echo "  --fix       Automatically repair safe issues (extension kill-switch, compiled schemas, mackalid service, Flatpak CSS)"
      exit 0
      ;;
    *) log_error "Unknown option: $arg"; exit 1 ;;
  esac
done

DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
EXT_DIR="$DATA_HOME/gnome-shell/extensions/mackali-shell@realmadede.github.io"
ISSUES=0
FIXED=0

ok()   { echo -e "  ${COLOR_GREEN}[OK]${COLOR_RESET}   $*"; }
warn() { echo -e "  ${COLOR_YELLOW}[WARN]${COLOR_RESET} $*"; ISSUES=$((ISSUES + 1)); }
fixd() { echo -e "  ${COLOR_CYAN}[FIX]${COLOR_RESET}  $*"; FIXED=$((FIXED + 1)); }

echo "============================================================"
echo "                     macKali Doctor                         "
echo "============================================================"
echo "Version: v$(get_mackali_version "$REPO_ROOT") | Mode: $([ "$FIX_MODE" = true ] && echo 'Auto-Fix' || echo 'Diagnostic')"
echo ""

# 1. GNOME extension kill-switch (auto-set by GNOME Shell after a compositor crash)
if has_cmd gsettings; then
  disabled_all="$(gsettings get org.gnome.shell disable-user-extensions 2>/dev/null || echo 'false')"
  if [ "$disabled_all" = "true" ]; then
    warn "GNOME has 'disable-user-extensions=true' (extensions were turned off after a crash)."
    if [ "$FIX_MODE" = true ]; then
      gsettings set org.gnome.shell disable-user-extensions false 2>/dev/null || true
      fixd "Re-enabled user extensions (disable-user-extensions=false)."
    else
      echo "         Fix: gsettings set org.gnome.shell disable-user-extensions false  (or run with --fix)"
    fi
  else
    ok "GNOME user extensions are enabled."
  fi
fi

# 2. macKali Shell extension + compiled GSettings schema + core extension activation
if [ -d "$EXT_DIR" ]; then
  if [ ! -f "$EXT_DIR/schemas/gschemas.compiled" ]; then
    warn "macKali Shell extension schema is not compiled."
    if [ "$FIX_MODE" = true ] && has_cmd glib-compile-schemas; then
      glib-compile-schemas "$EXT_DIR/schemas" 2>/dev/null && fixd "Compiled macKali Shell GSettings schema." || true
    fi
  else
    ok "macKali Shell extension installed with compiled schema."
  fi
else
  warn "macKali Shell extension not found in $EXT_DIR."
fi

if has_cmd gsettings; then
  enabled_raw="$(gsettings get org.gnome.shell enabled-extensions 2>/dev/null || echo '[]')"
  for core_uuid in \
    "mackali-shell@realmadede.github.io" \
    "glidedock@bquangthien25.github.io" \
    "macos-control-center@keyunge.dev" \
    "blur-my-shell@aunetx"; do
    if [ ! -d "$DATA_HOME/gnome-shell/extensions/$core_uuid" ] && [ ! -d "/usr/share/gnome-shell/extensions/$core_uuid" ]; then
      continue
    fi
    if [[ "$enabled_raw" != *"'$core_uuid'"* ]]; then
      warn "Core extension '$core_uuid' is installed but disabled."
      if [ "$FIX_MODE" = true ] && has_cmd gnome-extensions; then
        gnome-extensions enable "$core_uuid" 2>/dev/null && fixd "Re-enabled $core_uuid." || true
      else
        echo "         Fix: gnome-extensions enable $core_uuid  (or run Auto-Fix)"
      fi
    elif has_cmd gnome-extensions; then
      ext_state="$(gnome-extensions info "$core_uuid" 2>/dev/null | awk -F': ' '/State:/ {print $2; exit}' || true)"
      if [ "$ext_state" = "ERROR" ]; then
        warn "Extension '$core_uuid' is enabled but in ERROR state — log out and log back in to reload GNOME Shell."
      fi
    fi
  done

  # 2b. Check for enabled conflicting extensions (read dynamically from macKali manifests)
  if has_cmd jq; then
    mapfile -t conflict_uuids < <(
      for mf in \
        "$REPO_ROOT/extensions/manifests/mackali-shell.json" \
        "$REPO_ROOT/extensions/manifests/macos-control-center.json" \
        "$REPO_ROOT/extensions/manifests/glidedock.json"; do
        [ -f "$mf" ] && jq -r '.known_conflicts[]? | select(contains("@"))' "$mf" 2>/dev/null || true
      done | sort -u
    )
    active_conflicts=0
    for cuuid in "${conflict_uuids[@]}"; do
      [ -n "$cuuid" ] || continue
      if [[ "$enabled_raw" == *"'$cuuid'"* ]]; then
        active_conflicts=$((active_conflicts + 1))
        warn "Conflicting extension '$cuuid' is enabled (can interfere with macKali's top bar, dock, or notifications)."
        if [ "$FIX_MODE" = true ] && has_cmd gnome-extensions; then
          gnome-extensions disable "$cuuid" 2>/dev/null && fixd "Disabled conflicting extension $cuuid." || true
        else
          echo "         Fix: gnome-extensions disable $cuuid  (or run Auto-Fix)"
        fi
      fi
    done
    [ "$active_conflicts" -eq 0 ] && ok "No conflicting GNOME extensions enabled."
  fi
fi

# 3. GPU Hardware Acceleration & RAM check
if [ -r /proc/meminfo ]; then
  ram_kb="$(awk '/^MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  ram_gb="$(( (ram_kb + 524288) / 1048576 ))"
  if [ "$ram_gb" -gt 0 ] && [ "$ram_gb" -le 8 ]; then
    ok "System RAM: ~${ram_gb} GB (tip: if you notice lag under heavy apps, enable Low-RAM mode in macKali Settings → Appearance)."
  elif [ "$ram_gb" -gt 0 ]; then
    ok "System RAM: ~${ram_gb} GB."
  fi
fi

if has_cmd glxinfo; then
  renderer="$(glxinfo -B 2>/dev/null | awk -F': ' '/OpenGL renderer string/ {print $2; exit}' || true)"
  if [[ "$renderer" == *llvmpipe* ]] || [[ "$renderer" == *softpipe* ]]; then
    warn "Software OpenGL renderer detected ($renderer) — GPU blur shaders may feel slow."
    echo "         Tip: Enable 'Low-RAM / Performance mode' in macKali Settings → Appearance."
  elif [ -n "$renderer" ]; then
    ok "Hardware GPU acceleration active ($renderer)."
  fi
fi

# 4. Rust companion tools & mackalid service
for bin in mackalid mackali-settings mackali-notes; do
  if [ -x "$HOME/.local/bin/$bin" ]; then
    ok "$bin binary installed (~/.local/bin/$bin)."
  else
    warn "$bin is not installed in ~/.local/bin."
  fi
done

if [ "${MACKALI_NO_SYSTEMD:-0}" != "1" ] && has_cmd systemctl && [ -f "$CONFIG_HOME/systemd/user/mackalid.service" ]; then
  if systemctl --user is-active --quiet mackalid.service 2>/dev/null; then
    ok "mackalid.service is active."
  else
    warn "mackalid.service is installed but not running."
    if [ "$FIX_MODE" = true ]; then
      systemctl --user daemon-reload 2>/dev/null || true
      systemctl --user enable --now mackalid.service 2>/dev/null && fixd "Started mackalid.service." || true
    fi
  fi
fi

# 5. Traffic lights & window button layout
if has_cmd gsettings; then
  layout="$(gsettings get org.gnome.desktop.wm.preferences button-layout 2>/dev/null | tr -d "'" || true)"
  if [[ "$layout" == close,minimize,maximize:* ]]; then
    ok "Window traffic lights layout set ($layout)."
  else
    warn "Window button layout is '$layout' (expected 'close,minimize,maximize:')."
    if [ "$FIX_MODE" = true ]; then
      gsettings set org.gnome.desktop.wm.preferences button-layout 'close,minimize,maximize:' 2>/dev/null && fixd "Restored left traffic-light button layout." || true
    fi
  fi
fi

# 6. Flatpak GTK4 CSS override (rootless)
if has_cmd flatpak; then
  if flatpak override --user --show 2>/dev/null | grep -q 'xdg-config/gtk-4.0'; then
    ok "Flatpak user override for GTK4 traffic lights is active."
  else
    warn "Flatpak apps cannot read ~/.config/gtk-4.0/gtk.css (traffic lights missing in Flatpak apps)."
    if [ "$FIX_MODE" = true ]; then
      flatpak override --user --filesystem=xdg-config/gtk-4.0:ro --filesystem=xdg-config/gtk-3.0:ro 2>/dev/null \
        && fixd "Applied rootless Flatpak GTK3/GTK4 CSS override." || true
    else
      echo "         Fix: flatpak override --user --filesystem=xdg-config/gtk-4.0:ro --filesystem=xdg-config/gtk-3.0:ro"
    fi
  fi
fi

# 7. Optional helpers
if has_cmd sushi || [ -x /usr/libexec/sushi-start ] || [ -x /usr/lib/sushi/sushi-start ]; then
  ok "Quick Look (gnome-sushi) is available."
else
  echo "  [INFO] Quick Look (Space preview in Files) optional: sudo apt install gnome-sushi"
fi
if has_cmd 7z || has_cmd 7zz; then
  ok "7zip is available (for SF Pro & SF Mono font fetching)."
else
  echo "  [INFO] 7zip optional for Apple SF Pro fonts: sudo apt install 7zip"
fi

echo ""
if [ "$ISSUES" -eq 0 ]; then
  log_success "macKali Doctor: Everything looks healthy (0 issues)."
elif [ "$FIX_MODE" = true ]; then
  log_success "macKali Doctor: Repaired $FIXED issue(s) out of $ISSUES found."
else
  log_warn "macKali Doctor found $ISSUES issue(s). Run './install.sh --doctor --fix' to repair safe items automatically."
fi
exit 0
