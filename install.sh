#!/usr/bin/env bash
# macKali: Main installation entry point
# Preserves legacy ./install.sh cursor installation while supporting new modular features

set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# If invoked with macKali specific options, delegate to appropriate script
case "$1" in
  --interactive|-i)
    shift
    exec "$SCRIPT_DIR/scripts/tui-installer.sh" "$@"
    ;;
  --check-update|--check-updates)
    shift
    # shellcheck disable=SC1091
    source "$SCRIPT_DIR/scripts/lib/common.sh"
    REPO_ROOT="$SCRIPT_DIR"
    check_for_updates 6 "check"
    exit 0
    ;;
  --update)
    shift
    exec "$SCRIPT_DIR/scripts/update.sh" "$@"
    ;;
  --check|--profile|--profile=*|--with|--with=*|--without|--without=*|--with-liquid-glass|--no-extensions|--cursors-only|--preset|--preset=*|--dry-run|--backup|--no-backup|--appearance|--no-appearance|--traffic-lights|--no-traffic-lights|--wallpaper|--mode|--mode=*|--extensions|--dock-only|--with-magic-lamp|--with-wobbly|--with-cube|--no-update-check|-y|--yes)
    exec "$SCRIPT_DIR/scripts/install.sh" "$@"
    ;;
  --uninstall)
    shift
    exec "$SCRIPT_DIR/scripts/uninstall.sh" "$@"
    ;;
  --reset-defaults|--purge|--restore-backup)
    exec "$SCRIPT_DIR/scripts/uninstall.sh" "$@"
    ;;
  --doctor)
    shift
    exec "$SCRIPT_DIR/scripts/doctor.sh" "$@"
    ;;
  --pause|--off)
    shift
    exec "$SCRIPT_DIR/scripts/toggle.sh" --off "$@"
    ;;
  --resume|--on)
    shift
    exec "$SCRIPT_DIR/scripts/toggle.sh" --on "$@"
    ;;
  --all|--full)
    shift
    exec "$SCRIPT_DIR/scripts/install.sh" "$@"
    ;;
  --help|-h)
    echo "macKali Installation Entry Point"
    echo "================================"
    echo "Legacy Usage (Cursor Installation):"
    echo "  $0                  Install WhiteSur cursors to ~/.local/share/icons"
    echo "  sudo $0 --system    Install WhiteSur cursors system-wide"
    echo "  ./themes/cursors/install.sh --uninstall  Uninstall WhiteSur cursors only"
    echo ""
    echo "macKali v2 Customization Usage:"
    echo "  $0 --interactive, -i     Run the interactive terminal customization wizard (TUI)"
    echo "  $0 --all                 Install the default macKali v2 profile"
    echo "  $0 --with <id>           Enable an opt-in component (e.g. liquid-glass, gdm, wobbly, cube)"
    echo "  $0 --without <id>        Skip a default component (e.g. dock, blur, control-center)"
    echo "  $0 --with-liquid-glass   Install with Liquid Glass enabled"
    echo "  $0 --mode <dark|light>   Start in dark (default) or light mode"
    echo "  $0 --check               Check system and GNOME extension compatibility"
  echo "  $0 --doctor [--fix]      Run macKali Doctor diagnostics (optional safe auto-fix)"
    echo "  $0 --check-update        Check official GitHub releases for newer version"
    echo "  $0 --update              Download, verify SHA-256, and update macKali"
    echo "  $0 --no-update-check     Skip online release update check"
    echo "  $0 --backup              Create desktop backup before installing (default)"
    echo "  $0 --no-backup           Skip automatic desktop backup before installing"
    echo "  $0 --pause               Turn macKali off temporarily without uninstalling"
    echo "  $0 --resume              Turn macKali back on and restore saved setup"
    echo "  $0 --uninstall           Uninstall macKali and restore desktop settings"
    echo "  $0 --dry-run             Simulate installation without making changes"
    echo ""
    echo "Advanced installer: ./scripts/install.sh --help"
    exit 0
    ;;
  *)
    # Default legacy behavior: install cursors via themes/cursors/install.sh
    echo "Running macKali cursor installer..."
    "$SCRIPT_DIR/themes/cursors/install.sh" "$@"
    echo ""
    echo "Note: macKali is now a modular macOS customization suite for Kali Linux."
    echo "To test system compatibility or explore presets, run: ./scripts/compat-check.sh"
    ;;
esac
