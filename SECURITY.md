# Security Policy

## Supported Versions

The **macKali** project provides security updates and maintenance for the following versions:

| Version | Status | Supported |
| :--- | :--- | :---: |
| `v2.2.x` (Stable) | Active Stable Release | Yes |
| `v2.0.x` – `v2.1.x` | Previous v2 Releases | Upgrade to `v2.2.x` |
| `v1.0.x` | Legacy Release | No (Upgrade to `v2.2.x`) |
| `< v1.0.0` | Pre-release / Development | No |

---

## Security Model & Design Guarantees

macKali is designed specifically for **Kali Linux GNOME** users with transparent boundaries between default user-space components and explicit opt-in system components:

1. **Rootless by Default, Explicit Opt-In Elevation**:
   - The default installation (`./install.sh --all`) runs **100% rootless** inside your home directory (`~/.config`, `~/.local/share`, `~/.local/bin`, `~/.icons`). It never invokes `sudo`, `su`, `pkexec`, `apt`, or `dpkg`.
   - Two **strictly opt-in** components require administrator elevation (`sudo` on CLI or `pkexec` in `macKali Settings`) and are **off by default**:
     - **Login Screen (`--with gdm` / `gdm-provider.sh`):** Builds the GDM theme resource as your unprivileged user, backs up `/usr/share/gnome-shell/gnome-shell-theme.gresource` once, installs the login theme/background drop-in, and diverts `/usr/share/desktop-base/kali-theme/login/background-blurred` via `dpkg-divert`. Fully reversible with `./scripts/providers/gdm-provider.sh --revert`.
     - **Super as ⌘ Shortcuts (`--with cmd-shortcuts` / `cmd-shortcuts-provider.sh`):** Writes `/etc/keyd/mackali-cmd.conf` and enables `keyd` (optionally installing `keyd` via `apt-get` only when `--install-keyd` is explicitly passed or requested in `macKali Settings`). Fully reversible with `./scripts/providers/cmd-shortcuts-provider.sh --revert`.
2. **Cryptographic Integrity & Pinned Sources**:
   - Official GitHub Releases (`macKali-v<VERSION>.tar.gz`) ship with `SHA256SUMS`, verified before extraction by `./install.sh --update` and `mackalid-provider.sh`.
   - Third-party themes and extensions (`MacTahoe`, `GlideDock`, `MacOs-CC-Gnome`, `Rounded Window Corners`) are pinned by exact Git commit SHA or release archive SHA-256.
3. **Transparent Background Services & Network Access**:
   - `mackalid` runs as a lightweight user systemd service (`~/.config/systemd/user/mackalid.service`) that only watches GNOME's `color-scheme` key to keep Light/Dark themes and GTK/terminal CSS in sync.
   - `./install.sh --check-update` queries GitHub Releases read-only over HTTPS (skip with `--no-update-check`).
   - When Desktop Widgets are enabled with the Weather widget active, `WeatherService` queries Open-Meteo (and IP geolocation via `ipwho.is` / `get.geojs.io` unless a city is manually set) every 20 minutes. Disable via `macKali Settings → Widgets` or `gsettings set org.gnome.shell.extensions.mackali-shell widget-weather false`.

---

## Reporting a Vulnerability

If you discover a security issue in macKali—such as command injection, unsafe path traversal, symlink vulnerabilities in backup/restore handling, or unintended privilege escalation—**please do not open a public GitHub issue**.

Instead, report it privately using one of the following methods:

1. **GitHub Private Vulnerability Reporting (Preferred)**:
   - Navigate to the **[Security Advisories](https://github.com/realmadede/macKali/security/advisories/new)** page of the `realmadede/macKali` repository and submit a private report.
2. **What to Include in Your Report**:
   - A clear description of the vulnerability and the affected script(s) and line numbers.
   - Step-by-step reproduction instructions in an isolated environment (`--dry-run` or sandboxed `HOME`).
   - Potential impact on a user's Kali Linux GNOME environment.
   - Suggested remediation or patch, if available.

### Response Timeline
- **Initial Acknowledgment**: Within **48–72 hours** of submission.
- **Triage & Fix Verification**: Within **7 days** for confirmed vulnerabilities, followed by a patched point release (`v2.2.x`) and security advisory credit.
