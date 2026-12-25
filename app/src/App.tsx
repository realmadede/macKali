import { useEffect, useState } from 'react';
import {
  Button,
  Glass,
  Modal,
  SegmentedControl,
  Switch,
} from 'glisse';

type ThemeMode = 'dark' | 'light';
type InstallTab = 'git' | 'release' | 'upgrade';

interface Shot {
  src: string;
  title: string;
  caption: string;
  alt: string;
}

const SHOTS: Shot[] = [
  {
    src: './assets/control-center.png',
    title: 'Control Center',
    caption: 'Control Center and Notification Center in dark mode',
    alt: 'macKali Control Center in dark mode',
  },
  {
    src: './assets/desktop-light.png',
    title: 'Light mode',
    caption: 'Automatic MacTahoe light switching via mackalid',
    alt: 'macKali Light mode desktop with Control Center',
  },
  {
    src: './assets/menu-bar.png',
    title: 'Logo menu',
    caption: 'Top-left Kali logo menu with Force Quit and system actions',
    alt: 'macKali top-left logo menu bar',
  },
  {
    src: './assets/mackali-settings.png',
    title: 'macKali Settings',
    caption: 'Native Rust + GTK4/libadwaita Settings app',
    alt: 'macKali Settings GTK4 app window',
  },
];

const FEATURES = [
  {
    title: 'Menu bar & Dynamic Island',
    body: 'Top-left logo menu, focused app name, and a centered Dynamic Island for VPN/tun0, reverse-shell listeners (nc, socat, pwncat, Metasploit), media, downloads, screenshots, timer, system monitor, and memory-only clipboard history. Turn the island off and clipboard history moves to a menu bar icon (Super+Shift+V).',
  },
  {
    title: 'MacTahoe look & auto Light/Dark',
    body: 'Pinned MacTahoe GTK3, GTK4/libadwaita, icons, cursors, and GNOME Shell themes synced automatically by mackalid. WhiteSur stays switchable in Settings. SF Pro and SF Mono download straight from Apple on your machine and are never redistributed.',
  },
  {
    title: 'Circular traffic lights everywhere',
    body: '14px red, yellow, and green circles with a soft hover glow and no glyphs inside across GTK3 (including GNOME Terminal and maximized windows), GTK4/libadwaita, and Firefox. Flip left or right anytime in Settings.',
  },
  {
    title: 'GlideDock & Control Center',
    body: 'Magnifying bottom dock via GlideDock while keeping all pinned Kali apps intact, paired with Control Center pinned to the top-right corner, Notification Center, and Spotlight on Alt+Space.',
  },
  {
    title: 'Native macKali Settings app',
    body: 'Rust + GTK4/libadwaita window to toggle Light/Dark, theme family, GTK4 theming, Liquid Glass, menu bar auto-hide, every island activity, animations, fonts & sounds, opt-in GDM login screen, ⌘ shortcuts, updates, backups, and uninstall.',
  },
  {
    title: 'Rootless safety & instant rollback',
    body: 'Installs under ~/.local, ~/.config, and user dconf with an automatic timestamped backup first. --dry-run touches zero files. Opt-in extras (Liquid Glass, GDM login screen, keyd ⌘ shortcuts, Wobbly, Cube) stay off until you choose them.',
  },
];

const FAQS = [
  {
    q: 'Will this break Kali tools, APT, or GNOME upgrades?',
    a: 'No. macKali never touches APT repositories, system packages, network settings, or pentest tools. Extensions are checked dynamically against your running GNOME version and never forced if incompatible.',
  },
  {
    q: 'What can the Dynamic Island detect, and what are its limits?',
    a: 'Everything runs locally inside GNOME Shell; nothing is sent anywhere, and clipboard history stays in memory and clears on lock. Listeners started with sudo (e.g. sudo nc -lvnp 443) cannot be seen by your user, while non-root listeners (nc -lvnp 4444) are detected. Watched tools: nc/ncat/netcat, socat, pwncat, Metasploit (ruby), and penelope.',
  },
  {
    q: 'Where do I see copied text if I disable the Dynamic Island?',
    a: 'Keep Clipboard history enabled in macKali Settings → Dynamic Island. When the island is off, clipboard history automatically moves to a compact icon in the top-right menu bar and still opens with Super+Shift+V.',
  },
  {
    q: 'Does it need sudo?',
    a: 'Not by default. Only two opt-in extras ask for elevation once: the MacTahoe GDM login screen (--with gdm) and system-wide ⌘ shortcuts (--with cmd-shortcuts). Both revert cleanly.',
  },
  {
    q: 'How are Apple fonts and UI sounds handled?',
    a: 'Apple files are never committed or shipped. During install, apple-assets-provider.sh fetches SF Pro and SF Mono directly from Apple onto your machine and installs macKali’s own open-licensed UI sound theme when local Apple sounds aren’t provided.',
  },
  {
    q: 'Does it work on distros other than Kali?',
    a: 'Yes — Debian, Ubuntu, Fedora, and Arch on GNOME Shell (45–50+) work the same way since macKali relies on standard XDG directories, GSettings, and dconf.',
  },
];

const GIT_CMD =
  'git clone https://github.com/realmadede/macKali.git && cd macKali && ./install.sh --interactive';
const UPGRADE_CMD = 'cd macKali && git pull origin main && ./install.sh --interactive';
const RELEASE_CMD = `curl -sLO https://github.com/realmadede/macKali/releases/download/v2.0.0/macKali-v2.0.0.tar.gz
curl -sLO https://github.com/realmadede/macKali/releases/download/v2.0.0/SHA256SUMS
sha256sum -c SHA256SUMS
tar -xzf macKali-v2.0.0.tar.gz && cd macKali-v2.0.0
./install.sh --interactive`;

function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
  } finally {
    document.body.removeChild(ta);
  }
  return Promise.resolve();
}

function CopyButton({ text, id, filled = true }: { text: string; id: string; filled?: boolean }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void copyText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <Button
      size="sm"
      variant={filled ? 'filled' : 'glass'}
      onClick={handleCopy}
      aria-label={`Copy ${id} command`}
    >
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('mackali-theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore storage errors
    }
    return 'dark';
  });

  const [heroMode, setHeroMode] = useState<ThemeMode>(theme);
  const [installTab, setInstallTab] = useState<InstallTab>('git');
  const [activeShot, setActiveShot] = useState<Shot | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0c10' : '#eef1f6');
    try {
      localStorage.setItem('mackali-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const handleThemeToggle = (isDark: boolean) => {
    const next: ThemeMode = isDark ? 'dark' : 'light';
    setTheme(next);
    setHeroMode(next);
  };

  return (
    <div className="page">
      {/* Ambient wallpaper backdrop marked for Glisse Liquid Glass refraction */}
      <div className="ambient-backdrop" aria-hidden="true">
        <img
          data-glisse-backdrop=""
          src={theme === 'dark' ? './assets/macOS-macKali-Dark.png' : './assets/macOS-macKali-Light.png'}
          alt=""
          className="ambient-img"
        />
        <div className="ambient-scrim" />
      </div>

      {/* Floating Liquid Glass Nav Bar */}
      <header className="nav-wrap">
        <Glass variant="regular" className="nav-glass">
          <a href="#top" className="brand">
            <img src="./favicon.svg" alt="" width={22} height={22} />
            <span>macKali</span>
            <span className="ver-tag">v2.0</span>
          </a>

          <nav className={`nav-links ${menuOpen ? 'open' : ''}`} aria-label="Primary">
            <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
            <a href="#screenshots" onClick={() => setMenuOpen(false)}>Screenshots</a>
            <a href="#install" onClick={() => setMenuOpen(false)}>Install</a>
            <a href="#faq" onClick={() => setMenuOpen(false)}>FAQ</a>
            <a
              href="https://github.com/realmadede/macKali/releases"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMenuOpen(false)}
            >
              Releases
            </a>
          </nav>

          <div className="nav-controls">
            <label className="theme-switch" title={theme === 'dark' ? 'Dark mode' : 'Light mode'}>
              <span className="theme-label">{theme === 'dark' ? 'Dark' : 'Light'}</span>
              <Switch
                aria-label="Toggle dark mode"
                checked={theme === 'dark'}
                onCheckedChange={handleThemeToggle}
              />
            </label>
            <Button
              size="sm"
              variant="filled"
              onClick={() => window.open('https://github.com/realmadede/macKali', '_blank', 'noopener,noreferrer')}
            >
              GitHub
            </Button>
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Toggle navigation"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              {menuOpen ? '×' : '☰'}
            </button>
          </div>
        </Glass>
      </header>

      <main id="top">
        {/* Hero */}
        <section className="hero">
          <div className="wrap">
            <div className="hero-header">
              <h1>macOS look and feel for Kali GNOME.</h1>
              <p className="hero-lead">
                Menu bar, Dynamic Island, Control Center, magnifying GlideDock, circular traffic lights, and a native GTK4 Settings app. Rootless by default, backed up before every change, and never touches your Kali tools.
              </p>

              <Glass variant="regular" className="hero-cmd">
                <code className="cmd-code">{GIT_CMD}</code>
                <CopyButton text={GIT_CMD} id="quick install" />
              </Glass>

              <div className="hero-meta">
                <a href="#install">Release tarball &amp; v1 upgrade</a>
                <span aria-hidden="true">·</span>
                <a
                  href="https://github.com/realmadede/macKali/blob/main/docs/dynamic-island.md"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Dynamic Island guide
                </a>
                <span aria-hidden="true">·</span>
                <span>Kali Rolling · GNOME 50 Wayland · GPL-3.0</span>
              </div>
            </div>

            {/* Hero live desktop stage with real Glisse SegmentedControl over the capture */}
            <div className="hero-stage">
              <img
                data-glisse-backdrop=""
                src={heroMode === 'dark' ? './assets/desktop-dark.png' : './assets/desktop-light.png'}
                alt={`macKali v2 ${heroMode} desktop on Kali Linux GNOME`}
                className="hero-shot"
                width={1920}
                height={1080}
              />
              <div className="stage-overlay-top">
                <Glass variant="regular" className="stage-pill">
                  Kali GNOME 50 · {heroMode === 'dark' ? 'Dark' : 'Light'}
                </Glass>
                <SegmentedControl
                  aria-label="Preview desktop appearance"
                  size="sm"
                  value={heroMode}
                  onValueChange={(v) => setHeroMode(v as ThemeMode)}
                  items={[
                    { value: 'dark', label: 'Dark' },
                    { value: 'light', label: 'Light' },
                  ]}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="section">
          <div className="wrap">
            <Glass variant="regular" className="surface-sheet">
              <div className="section-head">
                <h2>What macKali changes</h2>
                <p>
                  Everything installs in <code>~/.local</code>, <code>~/.config</code>, and user{' '}
                  <code>dconf</code>. Your pentest tools, APT packages, and pinned dock apps stay untouched.
                </p>
              </div>

              <div className="feature-grid">
                {FEATURES.map((f) => (
                  <div key={f.title} className="feature-item">
                    <h3>{f.title}</h3>
                    <p>{f.body}</p>
                  </div>
                ))}
              </div>
            </Glass>
          </div>
        </section>

        {/* Screenshots */}
        <section id="screenshots" className="section">
          <div className="wrap">
            <div className="section-head section-head-plain">
              <h2>Screenshots</h2>
              <p>Captured directly on Kali Linux GNOME 50 Wayland. Click any screenshot to inspect full size.</p>
            </div>

            <div className="shot-grid">
              {SHOTS.map((shot) => (
                <button
                  key={shot.title}
                  type="button"
                  className="shot-card"
                  onClick={() => setActiveShot(shot)}
                >
                  <img data-glisse-backdrop="" src={shot.src} alt={shot.alt} loading="lazy" />
                  <Glass variant="regular" interactive className="shot-label">
                    {shot.title}
                  </Glass>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Install & Upgrade */}
        <section id="install" className="section">
          <div className="wrap">
            <Glass variant="regular" className="surface-sheet">
              <div className="install-top">
                <div className="section-head" style={{ marginBottom: 0 }}>
                  <h2>Install or upgrade</h2>
                  <p>Log out and back in once after installing so GNOME Shell loads the new extensions.</p>
                </div>
                <SegmentedControl
                  aria-label="Install method"
                  size="md"
                  value={installTab}
                  onValueChange={(v) => setInstallTab(v as InstallTab)}
                  items={[
                    { value: 'git', label: 'Git clone' },
                    { value: 'release', label: 'Tarball' },
                    { value: 'upgrade', label: 'Upgrade v1' },
                  ]}
                />
              </div>

              {installTab === 'git' && (
                <div className="install-body">
                  <div className="code-row">
                    <code className="cmd-code">{GIT_CMD}</code>
                    <CopyButton text={GIT_CMD} id="git install" />
                  </div>
                  <p className="note">
                    Non-interactive: <code>./install.sh --all</code> · Opt-in flags:{' '}
                    <code>--with liquid-glass</code>, <code>--with gdm</code>,{' '}
                    <code>--with cmd-shortcuts</code>, <code>--without blur</code>.
                  </p>
                </div>
              )}

              {installTab === 'release' && (
                <div className="install-body">
                  <div className="code-row code-row-multi">
                    <pre className="cmd-pre">
                      <code>{RELEASE_CMD}</code>
                    </pre>
                    <CopyButton text={RELEASE_CMD} id="release tarball" />
                  </div>
                  <p className="note">
                    Release archives bundle prebuilt <code>x86_64</code> binaries for{' '}
                    <code>mackalid</code> and <code>mackali-settings</code> — no Rust toolchain needed.
                  </p>
                </div>
              )}

              {installTab === 'upgrade' && (
                <div className="install-body">
                  <div className="code-row">
                    <code className="cmd-code">{UPGRADE_CMD}</code>
                    <CopyButton text={UPGRADE_CMD} id="v1 upgrade" />
                  </div>
                  <p className="note">
                    No need to uninstall v1.0.0 first. v2 backs up your current desktop, migrates Dash to
                    Dock → GlideDock while preserving pinned Kali apps, and keeps WhiteSur switchable in
                    Settings. Tarball users can download v2.0.0 or run <code>./install.sh --update</code>.
                  </p>
                </div>
              )}

              <div className="quick-grid">
                {[
                  { label: 'Preview without changing anything', cmd: './install.sh --dry-run' },
                  { label: 'Scoped uninstall', cmd: './scripts/uninstall.sh' },
                  { label: 'Restore backup snapshot', cmd: './scripts/restore.sh' },
                ].map((item) => (
                  <div key={item.cmd} className="quick-card">
                    <span className="quick-label">{item.label}</span>
                    <div className="quick-cmd">
                      <code>{item.cmd}</code>
                      <CopyButton text={item.cmd} id={item.label} filled={false} />
                    </div>
                  </div>
                ))}
              </div>
            </Glass>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="section">
          <div className="wrap">
            <Glass variant="regular" className="surface-sheet">
              <div className="section-head">
                <h2>Questions</h2>
              </div>
              <div className="faq-list">
                {FAQS.map((item) => (
                  <details key={item.q} className="faq-item">
                    <summary>{item.q}</summary>
                    <p>{item.a}</p>
                  </details>
                ))}
              </div>
            </Glass>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="wrap footer-inner">
          <div>
            <strong>macKali</strong> · GPL-3.0 ·{' '}
            <a href="https://github.com/realmadede/macKali" target="_blank" rel="noopener noreferrer">
              Source
            </a>
          </div>
          <div className="footer-links">
            <a href="https://github.com/realmadede/macKali/blob/main/docs/installation.md" target="_blank" rel="noopener noreferrer">Install docs</a>
            <a href="https://github.com/realmadede/macKali/blob/main/docs/dynamic-island.md" target="_blank" rel="noopener noreferrer">Dynamic Island</a>
            <a href="https://github.com/realmadede/macKali/blob/main/docs/safety-and-removal.md" target="_blank" rel="noopener noreferrer">Safety</a>
            <a href="https://github.com/realmadede/macKali/blob/main/CHANGELOG.md" target="_blank" rel="noopener noreferrer">Changelog</a>
            <a href="https://github.com/realmadede/macKali/issues" target="_blank" rel="noopener noreferrer">Issues</a>
          </div>
        </div>
      </footer>

      {/* Glisse Liquid Glass Modal for full-size screenshot preview */}
      <Modal
        open={activeShot !== null}
        onOpenChange={(open) => {
          if (!open) setActiveShot(null);
        }}
        title={activeShot?.title ?? 'Screenshot'}
        className="shot-modal"
      >
        {activeShot && (
          <div className="shot-modal-body">
            <img src={activeShot.src} alt={activeShot.alt} className="shot-modal-img" />
            <p className="shot-modal-caption">{activeShot.caption}</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
