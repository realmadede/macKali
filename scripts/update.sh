#!/usr/bin/env bash
# macKali Self-Updater (--update)
# Safely updates macKali in either a Git checkout or a standalone release archive,
# verifying SHA-256 checksums before extracting and applying the update.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib/common.sh"

DRY_RUN=false
AUTO_YES=false
APPLY_INSTALL=true
FORCE=false

usage() {
  cat <<EOF
Usage: $0 [OPTIONS]

Checks GitHub Releases for a newer macKali version, verifies integrity, and updates.

Options:
  --dry-run      Preview what would be updated without changing anything
  -y, --yes      Run non-interactively (applies default v2 profile after update)
  --no-apply     Fetch/verify the update without re-running the installer
  --force        Proceed even if already on the latest version
  -h, --help     Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=true; shift ;;
    -y|--yes) AUTO_YES=true; shift ;;
    --no-apply) APPLY_INSTALL=false; shift ;;
    --force) FORCE=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) log_error "Unknown option: $1"; usage; exit 1 ;;
  esac
done

check_not_root

LOCAL_VER="$(get_mackali_version "$REPO_ROOT")"
[ -n "$LOCAL_VER" ] || { log_error "Cannot read local VERSION file."; exit 1; }

fetch_latest_tag() {
  if [ -n "${MACKALI_LATEST_RELEASE:-}" ]; then
    echo "$MACKALI_LATEST_RELEASE"
    return 0
  fi
  if ! has_cmd curl; then
    log_error "'curl' is required to check for updates."
    return 1
  fi
  local resp tag=""
  resp="$(curl -fsSL --max-time 8 -H "Accept: application/vnd.github.v3+json" \
    "https://api.github.com/repos/realmadede/macKali/releases/latest" 2>/dev/null || true)"
  if [ -z "$resp" ]; then
    log_error "Could not reach GitHub Releases API."
    return 1
  fi
  if has_cmd jq; then
    tag="$(printf '%s' "$resp" | jq -r '.tag_name // empty' 2>/dev/null || true)"
  else
    tag="$(printf '%s' "$resp" | grep -oE '"tag_name"[[:space:]]*:[[:space:]]*"[^"]+"' | head -n1 | sed -E 's/.*"([^"]+)"$/\1/' || true)"
  fi
  [ -n "$tag" ] || { log_error "Failed to parse latest release tag."; return 1; }
  echo "$tag"
}

LATEST_TAG="$(fetch_latest_tag)"
LATEST_VER="${LATEST_TAG#v}"
if ! [[ "$LATEST_VER" =~ ^[0-9]+\.[0-9]+\.[0-9]+([.-][0-9A-Za-z.-]+)?$ ]]; then
  log_error "Refusing invalid release version string: '$LATEST_TAG'"
  exit 1
fi

log_info "Installed version: v${LOCAL_VER}"
log_info "Latest release:    v${LATEST_VER}"

if [ "$FORCE" != true ] && ! is_version_newer "$LOCAL_VER" "$LATEST_VER"; then
  log_success "macKali v${LOCAL_VER} is already up to date."
  exit 0
fi

MODE="${MACKALI_UPDATE_MODE:-auto}"
if [ "$MODE" = "auto" ]; then
  if [ -d "$REPO_ROOT/.git" ] && has_cmd git; then
    MODE="git"
  else
    MODE="tarball"
  fi
fi

if [ "$MODE" = "git" ]; then
  if [ -n "$(git -C "$REPO_ROOT" status --porcelain 2>/dev/null)" ]; then
    log_error "Local repository has uncommitted changes. Commit or stash them before running --update."
    exit 1
  fi
  if [ "$DRY_RUN" = true ]; then
    log_info "[dry-run] Would fetch origin tags and fast-forward $REPO_ROOT to v${LATEST_VER}"
    [ "$APPLY_INSTALL" = true ] && log_info "[dry-run] Would re-run installer to apply v${LATEST_VER}"
    exit 0
  fi
  log_step "Updating Git checkout to v${LATEST_VER}..."
  git -C "$REPO_ROOT" fetch --tags origin
  if git -C "$REPO_ROOT" rev-parse --verify "refs/tags/v${LATEST_VER}" >/dev/null 2>&1; then
    if git -C "$REPO_ROOT" merge-base --is-ancestor HEAD "refs/tags/v${LATEST_VER}" 2>/dev/null; then
      git -C "$REPO_ROOT" merge --ff-only "refs/tags/v${LATEST_VER}"
    else
      git -C "$REPO_ROOT" pull --ff-only origin main
    fi
  else
    git -C "$REPO_ROOT" pull --ff-only origin main
  fi
  log_success "Repository updated to $(get_mackali_version "$REPO_ROOT")."

  if [ "$APPLY_INSTALL" = true ]; then
    if [ "$AUTO_YES" = true ] || [ ! -t 0 ]; then
      exec "$REPO_ROOT/scripts/install.sh" --no-update-check
    else
      exec "$REPO_ROOT/install.sh" --interactive --no-update-check
    fi
  fi
  exit 0
fi

# Standalone release archive mode
BASE_URL="${MACKALI_RELEASE_BASE_URL:-https://github.com/realmadede/macKali/releases/download/v${LATEST_VER}}"
ARCHIVE="macKali-v${LATEST_VER}.tar.gz"
DEST_BASE="${MACKALI_UPDATE_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/macKali/releases}"
TARGET_DIR="$DEST_BASE/macKali-v${LATEST_VER}"

if [ "$DRY_RUN" = true ]; then
  log_info "[dry-run] Would download $BASE_URL/$ARCHIVE and SHA256SUMS"
  log_info "[dry-run] Would verify SHA-256 checksum and extract to $TARGET_DIR"
  [ "$APPLY_INSTALL" = true ] && log_info "[dry-run] Would launch $TARGET_DIR/install.sh"
  exit 0
fi

has_cmd curl || { log_error "'curl' is required to download release archives."; exit 1; }
has_cmd sha256sum || { log_error "'sha256sum' is required to verify release integrity."; exit 1; }

TMP_DL="$(mktemp -d)"
cleanup() { rm -rf "$TMP_DL"; }
trap cleanup EXIT INT TERM

log_step "Downloading macKali v${LATEST_VER} release archive and SHA256SUMS..."
curl -fsSL --connect-timeout 15 --max-time 300 "$BASE_URL/$ARCHIVE" -o "$TMP_DL/$ARCHIVE"
curl -fsSL --connect-timeout 15 --max-time 30 "$BASE_URL/SHA256SUMS" -o "$TMP_DL/SHA256SUMS"

log_step "Verifying SHA-256 checksum..."
if ! grep -Eq "^[0-9a-fA-F]{64}[[:space:]]+(\\./)?${ARCHIVE}$" "$TMP_DL/SHA256SUMS"; then
  log_error "SHA256SUMS does not contain an entry for $ARCHIVE. Aborting update."
  exit 1
fi
(cd "$TMP_DL" && grep -E "^[0-9a-fA-F]{64}[[:space:]]+(\\./)?${ARCHIVE}$" SHA256SUMS | sha256sum -c -) || {
  log_error "SHA-256 verification FAILED for $ARCHIVE. Aborting update."
  exit 1
}

# Reject archives containing path traversal or absolute paths before extracting
# (Capture tar listing first so SIGPIPE under set -o pipefail cannot bypass grep -q)
ARCHIVE_LIST="$(tar -tzf "$TMP_DL/$ARCHIVE")"
if printf '%s\n' "$ARCHIVE_LIST" | grep -Eq '(^/|(^|/)\.\.(/|$))'; then
  log_error "Release archive $ARCHIVE contains unsafe paths. Aborting update."
  exit 1
fi

mkdir -p "$DEST_BASE"
STAGE_DIR="$(mktemp -d "$DEST_BASE/.mackali-update-XXXXXX")"
cleanup() { rm -rf "$TMP_DL" "$STAGE_DIR"; }
tar -xzf "$TMP_DL/$ARCHIVE" -C "$STAGE_DIR"
EXTRACTED="$STAGE_DIR/macKali-v${LATEST_VER}"
[ -x "$EXTRACTED/install.sh" ] || { log_error "Extracted archive missing executable install.sh at $EXTRACTED"; exit 1; }
rm -rf "$TARGET_DIR"
mv "$EXTRACTED" "$TARGET_DIR"
rm -rf "$STAGE_DIR"
log_success "Verified and extracted macKali v${LATEST_VER} to $TARGET_DIR"

if [ "$APPLY_INSTALL" = true ]; then
  if [ "$AUTO_YES" = true ] || [ ! -t 0 ]; then
    exec "$TARGET_DIR/scripts/install.sh" --no-update-check
  else
    exec "$TARGET_DIR/install.sh" --interactive --no-update-check
  fi
fi
