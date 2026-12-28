#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib/common.sh"

BACKUP_BASE_DIR="$HOME/.config/macKali/backups"
SOURCE_DIR=""

DRY_RUN=false

# Parse options
while [[ $# -gt 0 ]]; do
  case "$1" in
    --from|-f)
      [ $# -ge 2 ] || { log_error "--from requires a directory path."; exit 1; }
      SOURCE_DIR="$2"
      shift 2
      ;;
    --list|-l)
      echo "Available backups in $BACKUP_BASE_DIR:"
      if [ -d "$BACKUP_BASE_DIR" ]; then
        dirs="$(find "$BACKUP_BASE_DIR" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null | sort -r || true)"
        if [ -n "$dirs" ]; then
          printf '%s\n' "$dirs"
        else
          echo "  No backups found."
        fi
      else
        echo "  No backups found."
      fi
      exit 0
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --help|-h)
      echo "Usage: $0 [OPTIONS]"
      echo "Restore GNOME desktop settings from a macKali backup."
      echo ""
      echo "Options:"
      echo "  -f, --from PATH   Path to specific backup directory (default: latest)"
      echo "  -l, --list        List available backups"
      echo "      --dry-run     Preview restoration without modifying system"
      echo "  -h, --help        Show this help message"
      exit 0
      ;;
    *)
      echo "Unknown option: $1. Run with --help for usage."
      exit 1
      ;;
  esac
done

# If no directory specified, find the most recent backup
if [ -z "$SOURCE_DIR" ]; then
  if [ ! -d "$BACKUP_BASE_DIR" ]; then
    log_error "No backup directory found at $BACKUP_BASE_DIR"
    exit 1
  fi

  # Ignore flat *.bak / *.dconf files written into backups/ by individual providers
  LATEST_BACKUP="$(find "$BACKUP_BASE_DIR" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -n 1 | cut -d' ' -f2- || true)"
  if [ -z "$LATEST_BACKUP" ] || [ ! -d "$LATEST_BACKUP" ]; then
    log_error "No previous backups found in $BACKUP_BASE_DIR"
    exit 1
  fi
  SOURCE_DIR="$LATEST_BACKUP"
fi

if [ ! -d "$SOURCE_DIR" ]; then
  log_error "Specified backup directory does not exist: $SOURCE_DIR"
  exit 1
fi

log_step "Restoring configuration from: $SOURCE_DIR"

if [ "$DRY_RUN" = true ]; then
  log_info "[DRY-RUN] Validating backup contents in $SOURCE_DIR..."
  if [ -f "$SOURCE_DIR/backup-meta.json" ] && has_cmd jq; then
    cur_theme="$(jq -r '.cursor_theme // "default"' "$SOURCE_DIR/backup-meta.json")"
    cur_wp="$(jq -r '.picture_uri // "default"' "$SOURCE_DIR/backup-meta.json")"
    log_info "[DRY-RUN] Backup metadata verified: Cursor=$cur_theme, Wallpaper=$cur_wp"
  fi
  log_info "[DRY-RUN] Would restore dconf dumps: desktop, shell, and extensions"
  log_info "[DRY-RUN] Would reconcile GNOME extension enabled states"
  log_success "[DRY-RUN] Restoration preview completed without modifying system."
  exit 0
fi
if has_cmd dconf; then
  if [ -f "$SOURCE_DIR/org_gnome_desktop.dconf" ]; then
    log_info "Restoring /org/gnome/desktop/ settings..."
    dconf load /org/gnome/desktop/ < "$SOURCE_DIR/org_gnome_desktop.dconf" 2>/dev/null || true
    log_success "Restored /org/gnome/desktop/"
  fi

  if [ -f "$SOURCE_DIR/org_gnome_shell.dconf" ]; then
    log_info "Restoring /org/gnome/shell/ settings..."
    dconf load /org/gnome/shell/ < "$SOURCE_DIR/org_gnome_shell.dconf" 2>/dev/null || true
    log_success "Restored /org/gnome/shell/"
  fi

  if [ -f "$SOURCE_DIR/org_gnome_shell_extensions.dconf" ]; then
    log_info "Restoring /org/gnome/shell/extensions/ settings..."
    dconf load /org/gnome/shell/extensions/ < "$SOURCE_DIR/org_gnome_shell_extensions.dconf" 2>/dev/null || true
    log_success "Restored /org/gnome/shell/extensions/"
  fi
else
  log_warn "dconf command not available; cannot restore dconf keys."
fi

# 2. Restore interface values from backup-meta.json
if [ -f "$SOURCE_DIR/backup-meta.json" ] && has_cmd jq && has_cmd gsettings; then
  CURSOR_VAL="$(jq -r '.cursor_theme // empty' "$SOURCE_DIR/backup-meta.json")"
  ICON_VAL="$(jq -r '.icon_theme // empty' "$SOURCE_DIR/backup-meta.json")"
  GTK_VAL="$(jq -r '.gtk_theme // empty' "$SOURCE_DIR/backup-meta.json")"

  if [ -n "$CURSOR_VAL" ] && [ "$CURSOR_VAL" != "null" ]; then
    log_info "Restoring cursor theme: $CURSOR_VAL"
    gsettings set org.gnome.desktop.interface cursor-theme "$CURSOR_VAL" || true
  fi

  if [ -n "$ICON_VAL" ] && [ "$ICON_VAL" != "null" ]; then
    log_info "Restoring icon theme: $ICON_VAL"
    gsettings set org.gnome.desktop.interface icon-theme "$ICON_VAL" || true
  fi

  if [ -n "$GTK_VAL" ] && [ "$GTK_VAL" != "null" ]; then
    log_info "Restoring GTK theme: $GTK_VAL"
    gsettings set org.gnome.desktop.interface gtk-theme "$GTK_VAL" || true
  fi

  WM_VAL="$(jq -r '.wm_theme // empty' "$SOURCE_DIR/backup-meta.json")"
  if [ -n "$WM_VAL" ] && [ "$WM_VAL" != "null" ]; then
    log_info "Restoring window manager theme: $WM_VAL"
    gsettings set org.gnome.desktop.wm.preferences theme "$WM_VAL" || true
  fi

  COLOR_VAL="$(jq -r '.color_scheme // empty' "$SOURCE_DIR/backup-meta.json")"
  if [ -n "$COLOR_VAL" ] && [ "$COLOR_VAL" != "null" ]; then
    log_info "Restoring color-scheme: $COLOR_VAL"
    gsettings set org.gnome.desktop.interface color-scheme "$COLOR_VAL" || true
  fi

  BUTTONS_VAL="$(jq -r '.button_layout // empty' "$SOURCE_DIR/backup-meta.json")"
  if [ -n "$BUTTONS_VAL" ] && [ "$BUTTONS_VAL" != "null" ]; then
    log_info "Restoring window button-layout: $BUTTONS_VAL"
    gsettings set org.gnome.desktop.wm.preferences button-layout "$BUTTONS_VAL" || true
  fi

  LIGHT_WP="$(jq -r '.picture_uri // empty' "$SOURCE_DIR/backup-meta.json")"
  if [ -n "$LIGHT_WP" ] && [ "$LIGHT_WP" != "null" ]; then
    log_info "Restoring light wallpaper: $LIGHT_WP"
    gsettings set org.gnome.desktop.background picture-uri "$LIGHT_WP" || true
  fi

  DARK_WP="$(jq -r '.picture_uri_dark // empty' "$SOURCE_DIR/backup-meta.json")"
  if [ -n "$DARK_WP" ] && [ "$DARK_WP" != "null" ]; then
    log_info "Restoring dark wallpaper: $DARK_WP"
    gsettings set org.gnome.desktop.background picture-uri-dark "$DARK_WP" || true
  fi

  SHELL_VAL="$(jq -r '.shell_theme // empty' "$SOURCE_DIR/backup-meta.json")"
  if [ -n "$SHELL_VAL" ] && [ "$SHELL_VAL" != "null" ] && [ "$SHELL_VAL" != "default" ] && gsettings list-schemas | grep -q "org.gnome.shell.extensions.user-theme"; then
    log_info "Restoring user-theme shell name: $SHELL_VAL"
    gsettings set org.gnome.shell.extensions.user-theme name "$SHELL_VAL" || true
  fi
fi

# 2.5 Restore GTK CSS and settings
for ver in 4.0 3.0; do
  major="${ver%%.*}"
  css_file="$HOME/.config/gtk-${ver}/gtk.css"
  bak_css="$SOURCE_DIR/gtk${major}.css"
  [ -f "$bak_css" ] || bak_css="$SOURCE_DIR/gtk${ver//./}.css"
  if [ -f "$bak_css" ]; then
    mkdir -p "$(dirname "$css_file")"
    cp -p "$bak_css" "$css_file"
  elif [ -f "$css_file" ]; then
    python3 -I - "$css_file" <<'PYEOF' 2>/dev/null || true
import os, re, sys, tempfile

p = sys.argv[1]
if os.path.exists(p):
    with open(p, 'r', encoding='utf-8') as f:
        content = f.read()
    new_content = content
    for tag in ('TRAFFIC LIGHTS', 'LIBADWAITA', 'TERMINAL'):
        pattern = r'\n?/\* === BEGIN MACKALI ' + re.escape(tag) + r' === \*/.*?/\* === END MACKALI ' + re.escape(tag) + r' === \*/\n?'
        new_content = re.sub(pattern, '\n', new_content, flags=re.DOTALL)
    if not new_content.strip():
        os.remove(p)
    elif new_content != content:
        d = os.path.dirname(p) or '.'
        fd, tmp = tempfile.mkstemp(dir=d, prefix='.mackali-css-')
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as f:
                f.write(new_content.strip() + '\n')
            os.replace(tmp, p)
        except Exception:
            if os.path.exists(tmp):
                os.remove(tmp)
            raise
PYEOF
  fi

  ini_file="$HOME/.config/gtk-${ver}/settings.ini"
  bak_ini="$SOURCE_DIR/gtk${major}-settings.ini"
  [ -f "$bak_ini" ] || bak_ini="$SOURCE_DIR/gtk${ver//./}-settings.ini"
  if [ -f "$bak_ini" ]; then
    mkdir -p "$(dirname "$ini_file")"
    cp -p "$bak_ini" "$ini_file"
  elif [ -f "$ini_file" ]; then
    python3 -I - "$ini_file" <<'PYEOF' 2>/dev/null || true
import configparser, os, sys, tempfile

p = sys.argv[1]
if os.path.exists(p):
    cfg = configparser.ConfigParser()
    cfg.read(p, encoding='utf-8')
    if cfg.has_section('Settings'):
        for key in ('gtk-decoration-layout', 'gtk-theme-name'):
            if cfg.has_option('Settings', key):
                cfg.remove_option('Settings', key)
        if not cfg.options('Settings'):
            cfg.remove_section('Settings')
        if not cfg.sections():
            os.remove(p)
        else:
            d = os.path.dirname(p) or '.'
            fd, tmp = tempfile.mkstemp(dir=d, prefix='.mackali-ini-')
            try:
                with os.fdopen(fd, 'w', encoding='utf-8') as f:
                    cfg.write(f, space_around_delimiters=False)
                os.replace(tmp, p)
            except Exception:
                if os.path.exists(tmp):
                    os.remove(tmp)
                raise
PYEOF
  fi
done

# 3. Restore extension enabled states (works both in GNOME Shell and TTY recovery via gsettings fallback)
if [ -f "$SOURCE_DIR/enabled_extensions.txt" ] && { has_cmd gnome-extensions || has_cmd gsettings; }; then
  log_info "Reconciling enabled GNOME Shell extensions..."
  mapfile -t BACKUP_ENABLED < "$SOURCE_DIR/enabled_extensions.txt"
  mapfile -t CURRENT_ENABLED < <(
    { gnome-extensions list --enabled 2>/dev/null || true;
      gsettings get org.gnome.shell enabled-extensions 2>/dev/null | grep -oE "'[^']+'" | tr -d "'" || true;
    } | sort -u
  )

  # Reconcile macKali target extensions + any extension present in the backup or disabled_by_mackali
  TARGET_EXTS=(
    "mackali-shell@realmadede.github.io"
    "glidedock@bquangthien25.github.io"
    "macos-control-center@keyunge.dev"
    "rounded-window-corners@ztrahmet.github.io"
    "rounded-window-corners@fxgn"
    "dash-to-dock@micxgx.gmail.com"
    "blur-my-shell@aunetx"
    "compiz-alike-magic-lamp-effect@hermes83.github.com"
    "compiz-windows-effect@hermes83.github.com"
    "desktop-cube@schneegans.github.com"
    "apps-menu@gnome-shell-extensions.gcampax.github.com"
    "places-menu@gnome-shell-extensions.gcampax.github.com"
    "system-monitor@gnome-shell-extensions.gcampax.github.com"
    "Vitals@CoreCoding.com"
    "ubuntu-dock@ubuntu.com"
    "dash-to-panel@jderose9.github.com"
  )
  for item in "${BACKUP_ENABLED[@]}"; do
    [ -n "$item" ] && TARGET_EXTS+=("$item")
  done
  mapfile -t TARGET_EXTS < <(printf '%s\n' "${TARGET_EXTS[@]}" | sort -u)

  for uuid in "${TARGET_EXTS[@]}"; do
    should_enable=false
    for item in "${BACKUP_ENABLED[@]}"; do
      [ "$item" = "$uuid" ] && should_enable=true
    done

    is_enabled=false
    for cur in "${CURRENT_ENABLED[@]}"; do
      [ "$cur" = "$uuid" ] && is_enabled=true
    done

    if [ "$should_enable" = true ] && [ "$is_enabled" = false ]; then
      log_info "Re-enabling extension: $uuid"
      gnome-extensions enable "$uuid" 2>/dev/null || true
    elif [ "$should_enable" = false ] && [ "$is_enabled" = true ]; then
      log_info "Disabling extension: $uuid"
      gnome-extensions disable "$uuid" 2>/dev/null || true
    fi
  done

  # TTY fallback: ensure org.gnome.shell enabled-extensions matches backup list directly when D-Bus is reachable
  if has_cmd gsettings && [ "${#BACKUP_ENABLED[@]}" -gt 0 ]; then
    local_arr="$(printf "'%s', " "${BACKUP_ENABLED[@]}" | sed 's/, $//')"
    gsettings set org.gnome.shell enabled-extensions "[$local_arr]" 2>/dev/null || true
  fi
fi

# 4. Restore extensions-state.json if available
if [ -f "$SOURCE_DIR/extensions-state.json" ]; then
  mkdir -p "$HOME/.config/macKali"
  cp "$SOURCE_DIR/extensions-state.json" "$HOME/.config/macKali/extensions-state.json"
fi

log_success "Restoration completed successfully."
