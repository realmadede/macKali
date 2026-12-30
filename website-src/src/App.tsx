import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
  ContextMenu,
  Glass,
  Menu,
  Modal,
  SearchField,
  SegmentedControl,
  Sheet,
  Switch,
  TabBar,
  Toolbar,
  ToolbarTitle,
  type MenuEntry,
} from 'glisse';

type ThemeMode = 'dark' | 'light';
type InstallTab = 'git' | 'release' | 'extension' | 'upgrade';
type InstallMode = 'interactive' | 'all' | 'dry-run';

interface Shot {
  src: string;
  title: string;
  caption: string;
  alt: string;
}

const ALL_SHOTS: Shot[] = [
  {
    src: './assets/desktop-dark.png',
    title: 'Desktop & Live Widgets',
    caption: 'Kali Linux GNOME 50 Wayland with Alpine Meadow wallpaper, World Clocks, live animated Weather, Sunset arc, Analog Clock, Calendar, Dynamic Island, and GlideDock',
    alt: 'macKali desktop on Kali Linux GNOME with live widgets and GlideDock',
  },
  {
    src: './assets/notes-app.jpg',
    title: 'macKali Notes (GTK4)',
    caption: 'Native 3-pane Rust + GTK4 offline zero-telemetry Markdown Notes app with folders, pinning, checklists, and live sync',
    alt: 'macKali Notes native GTK4 app window with circular traffic lights over desktop widgets',
  },
  {
    src: './assets/notes-widget.jpg',
    title: 'Tahoe Liquid Glass Notes Widget',
    caption: 'Offline zero-telemetry Markdown Notes app paired with a macOS Tahoe Liquid Glass desktop widget, live checkboxes, and smart auto-packing grid',
    alt: 'macKali desktop showing macOS Tahoe Liquid Glass Notes widget with Dynamic Island and GlideDock',
  },
  {
    src: './assets/dynamic-island.png',
    title: 'Dynamic Island · Now Playing',
    caption: 'Seamless top-bar notch Dynamic Island with live media artwork, playback controls, and glassy tab bar',
    alt: 'macKali Dynamic Island expanded showing Now Playing with album artwork',
  },
  {
    src: './assets/island-calendar.png',
    title: 'Dynamic Island · Calendar',
    caption: 'Built-in monthly calendar grid with holidays and quick local reminders inside the Dynamic Island',
    alt: 'macKali Dynamic Island Calendar tab',
  },
  {
    src: './assets/island-notes.png',
    title: 'Dynamic Island · Quick Notes',
    caption: 'Quick scratchpad for IPs, commands, and snippets with one-click clipboard copy',
    alt: 'macKali Dynamic Island Quick Notes tab',
  },
  {
    src: './assets/control-center.png',
    title: 'Control Center',
    caption: 'Liquid Glass Control Center with Wi-Fi, Bluetooth, Focus, media controls, and display/sound/keyboard sliders',
    alt: 'macKali Control Center panel over desktop with live widgets',
  },
  {
    src: './assets/app-folder.png',
    title: 'Kali App Overview & Folder',
    caption: 'Blurred GNOME App Overview with glassy search pill and translucent Kali pentest tool folders',
    alt: 'macKali App Overview showing Kali Command and Control folder',
  },
  {
    src: './assets/mackali-settings.png',
    title: 'macKali Settings (GTK4)',
    caption: 'Native Rust + GTK4/libadwaita Settings app with circular traffic lights, About dialog, updates, Doctor, backups, and uninstall',
    alt: 'macKali Settings GTK4 app window showing About macKali v2.6.3',
  },
  {
    src: './assets/vpn-island-glass.jpg',
    title: 'Live VPN Island & Crystal Tray Glass',
    caption: 'Dynamic Island live VPN status (proton0), crystal Tahoe Liquid Glass tray menus, and all 6 desktop widgets including Notes',
    alt: 'macKali desktop showing live VPN IP in Dynamic Island, crystal Liquid Glass Proton VPN menu, and Tahoe widgets',
  },
  {
    src: './assets/accent-colors.jpg',
    title: 'Live Accent Colors',
    caption: '9-color macOS accent switcher tinting sidebar selections, switches, buttons, and wallpaper frames live across MacTahoe GTK4 apps',
    alt: 'macKali Settings Appearance showing live green accent color across switches and sidebar',
  },
  {
    src: './assets/battery-menu.png',
    title: 'Glass Menu Bar Popovers',
    caption: 'Translucent macOS-style status popovers, power mode selector, and live Dynamic Island pill',
    alt: 'macKali translucent battery menu popover on desktop',
  },
];

const GALLERY_SHOTS = ALL_SHOTS.slice(1);

const FEATURES = [
  {
    kicker: 'Top Bar',
    title: 'Menu bar & Dynamic Island',
    body: 'Full-color GNOME + Apple or distro logo, focused app menu, and a live notch pill for VPN, calls, media, timers, system stats, and clipboard history.',
    tags: ['VPN & Listeners', 'System Stats', 'Super+Shift+V'],
  },
  {
    kicker: 'Desktop & Notes',
    title: 'Tahoe Glass Widgets & Notes',
    body: 'Curved-bevel Liquid Glass widgets (Notes, Clocks, Weather, Sunset, Calendar) with smart auto-packing, offline Markdown Notes app, and crystal glass top-bar & tray menus.',
    tags: ['Offline Notes', 'Liquid Glass', 'Auto-Pack'],
  },
  {
    kicker: 'Window Chrome',
    title: 'Circular traffic lights',
    body: '14px red, yellow, and green controls with hover glow across GTK3, GTK4/libadwaita, GNOME Terminal, Firefox, and Flatpak apps out of the box.',
    tags: ['GTK3 & GTK4', 'Firefox', 'Flatpak & Snap'],
  },
  {
    kicker: 'Workspace',
    title: 'Dock, Control Center & Motion',
    body: 'Magnifying GlideDock with Stacks, macOS Control Center with Glass notifications, Spotlight search, Rounded Window Corners Native, Magic Lamp, and 3D Cube.',
    tags: ['GlideDock', 'Alt+Space', 'Rounded Native'],
  },
  {
    kicker: 'GTK4 App',
    title: 'Searchable macKali Settings',
    body: 'Native Rust + libadwaita control panel with typo-tolerant Ctrl+F search, 1-click Low-RAM mode, native Dock & Control Center tabs, updates, backups, and Pause/Resume.',
    tags: ['Ctrl+F Search', 'Low-RAM Mode', 'Pause / Resume'],
  },
  {
    kicker: 'Safety',
    title: 'Cross-distro & Reversible',
    body: 'Runs rootless on GNOME 46–51 (Kali, Ubuntu, Fedora, Debian, Arch) with verified x86_64 & ARM64 binaries, snapshots, and instant rollback.',
    tags: ['GNOME 46–51', 'x86_64 & ARM64', '--dry-run'],
  },
];

const FAQS = [
  {
    q: 'Can I turn macKali off without uninstalling it?',
    a: 'Yes. Flip the macKali switch off in macKali Settings → General (or run ./install.sh --pause) to return cleanly to your stock GNOME desktop without deleting any themes, extensions, or customizations. Flip it back on anytime to restore your exact macKali setup.',
  },
  {
    q: 'Will this break system tools, APT/DNF, or GNOME upgrades?',
    a: 'No. macKali never touches system repositories, system packages, network settings, or pentest tools. Extensions are resolved dynamically for GNOME 46–51 and never forced if incompatible.',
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
    a: 'Not by default. Only two opt-in extras ask for elevation once: the MacTahoe GDM login screen (--with gdm) and system-wide ⌘ shortcuts (--with cmd-shortcuts, supporting apt, dnf, and pacman). Both revert cleanly.',
  },
  {
    q: 'How are Apple fonts and UI sounds handled?',
    a: 'During install, apple-assets-provider.sh fetches SF Pro and SF Mono directly onto your machine when 7zip is installed and installs macKali’s UI sound theme. If you have your own local apple/ folder, place it in ~/.local/share/macKali/apple to import extra assets automatically.',
  },
  {
    q: 'Does it work on distros other than Kali?',
    a: 'Yes — Ubuntu (24.04 LTS+), Fedora (41+), Debian, and Arch on GNOME Shell 46–51 are first-class targets, with automatic Flatpak/Snap support, rootless User Themes install, and prebuilt x86_64 & ARM64 binaries.',
  },
  {
    q: 'Can I share files locally with Android or iPhone (AirDrop-style)?',
    a: 'Yes — macKali includes opt-in, rootless, SHA-256-verified installers for Quick Share (RQuickShare, works with Android’s built-in Quick Share with zero phone app) and LocalSend (for iPhone, iPad, Mac, Android, Windows & Linux). Pick them in ./install.sh --interactive, pass --with quick-share / --with localsend, or click Install in macKali Settings → General.',
  },
  {
    q: 'Can I install just the macKali GNOME Shell extension?',
    a: 'Yes — the standalone mackali-shell@realmadede.github.io extension (Menu Bar, Dynamic Island, and Liquid Glass Widgets) is currently under review on GNOME Extensions (extensions.gnome.org). While review is in progress, use the "Extension only" tab above to download the direct .zip bundle from GitHub Releases.',
  },
];

const BASE_CLONE = 'git clone https://github.com/realmadede/macKali.git && cd macKali && ./install.sh';
const UPGRADE_CMD = 'cd macKali && git fetch origin main && git reset --hard origin/main && ./install.sh --interactive';
const EXTENSION_ZIP_URL =
  'https://github.com/realmadede/macKali/releases/latest/download/mackali-shell@realmadede.github.io.shell-extension.zip';
const EXTENSION_CMD = `curl -sLO ${EXTENSION_ZIP_URL}
gnome-extensions install --force mackali-shell@realmadede.github.io.shell-extension.zip
gnome-extensions enable mackali-shell@realmadede.github.io`;
const RELEASE_CMD = `curl -sLO https://github.com/realmadede/macKali/releases/download/v2.6.3/macKali-v2.6.3.tar.gz
curl -sLO https://github.com/realmadede/macKali/releases/download/v2.6.3/SHA256SUMS
sha256sum -c SHA256SUMS
tar -xzf macKali-v2.6.3.tar.gz && cd macKali-v2.6.3
./install.sh --interactive`;

const OPEN_EXTERNAL = (url: string) =>
  window.open(url, '_blank', 'noopener,noreferrer');

const MODE_OPTIONS: { value: InstallMode; label: string; short: string }[] = [
  { value: 'interactive', label: 'Interactive prompts', short: 'Interactive (--interactive)' },
  { value: 'all', label: 'Full unattended', short: 'Full (--all)' },
  { value: 'dry-run', label: 'Safe preview', short: 'Dry-run (--dry-run)' },
];

const CHEVRON_ICON = (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 6.2 8 3.2l3 3M5 9.8 8 12.8l3-3" />
  </svg>
);

const CHECK_ICON = (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
  </svg>
);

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

function CopyButton({
  text,
  id,
  filled = true,
  size = 'sm',
}: {
  text: string;
  id: string;
  filled?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void copyText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <Button
      size={size}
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

  const [activeNav, setActiveNav] = useState<string>('features');
  const [heroMode, setHeroMode] = useState<ThemeMode>(theme);
  const [installTab, setInstallTab] = useState<InstallTab>('git');
  const [installMode, setInstallMode] = useState<InstallMode>('interactive');
  const [optLiquidGlass, setOptLiquidGlass] = useState(false);
  const [optGdm, setOptGdm] = useState(false);
  const [optCmdShortcuts, setOptCmdShortcuts] = useState(false);
  const [optNoBlur, setOptNoBlur] = useState(false);
  const [faqQuery, setFaqQuery] = useState('');
  const [activeShotIndex, setActiveShotIndex] = useState<number | null>(null);
  const [safetySheetOpen, setSafetySheetOpen] = useState(false);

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

  const builtGitCmd = useMemo(() => {
    const flags: string[] = [];
    if (installMode === 'interactive') flags.push('--interactive');
    if (installMode === 'all') flags.push('--all');
    if (installMode === 'dry-run') flags.push('--dry-run');
    if (optLiquidGlass) flags.push('--with liquid-glass');
    if (optGdm) flags.push('--with gdm');
    if (optCmdShortcuts) flags.push('--with cmd-shortcuts');
    if (optNoBlur) flags.push('--without blur');
    return `${BASE_CLONE} ${flags.join(' ')}`;
  }, [installMode, optLiquidGlass, optGdm, optCmdShortcuts, optNoBlur]);

  const filteredFaqs = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    if (!q) return FAQS;
    return FAQS.filter(
      (item) =>
        item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q),
    );
  }, [faqQuery]);

  const navMenuItems: MenuEntry[] = [
    { label: 'Features', onSelect: () => { setActiveNav('features'); location.hash = '#features'; } },
    ...(GALLERY_SHOTS.length > 0 ? [{ label: 'Screenshots', onSelect: () => { setActiveNav('screenshots'); location.hash = '#screenshots'; } }] : []),
    { label: 'Install & Upgrade', onSelect: () => { setActiveNav('install'); location.hash = '#install'; } },
    { label: 'FAQ', onSelect: () => { setActiveNav('faq'); location.hash = '#faq'; } },
    'separator',
    { label: 'Safety & Rollback', onSelect: () => setSafetySheetOpen(true) },
    { label: 'v2.6.3 Release Notes', onSelect: () => OPEN_EXTERNAL('https://github.com/realmadede/macKali/releases/tag/v2.6.3') },
    { label: 'Dynamic Island Guide', onSelect: () => OPEN_EXTERNAL('https://github.com/realmadede/macKali/blob/main/docs/dynamic-island.md') },
    { label: 'Report an Issue', onSelect: () => OPEN_EXTERNAL('https://github.com/realmadede/macKali/issues') },
  ];

  const modeMenuItems: MenuEntry[] = MODE_OPTIONS.map((opt) => ({
    label: opt.short,
    icon: installMode === opt.value ? CHECK_ICON : undefined,
    onSelect: () => setInstallMode(opt.value),
  }));

  const currentModeShort =
    MODE_OPTIONS.find((opt) => opt.value === installMode)?.short ?? 'Interactive (--interactive)';

  const activeShot = activeShotIndex !== null ? ALL_SHOTS[activeShotIndex] : null;
  const openShot = (src: string) => {
    const idx = ALL_SHOTS.findIndex((s) => s.src === src);
    setActiveShotIndex(idx >= 0 ? idx : 0);
  };
  const stepShot = (delta: number) => {
    setActiveShotIndex((curr) =>
      curr === null ? null : (curr + delta + ALL_SHOTS.length) % ALL_SHOTS.length,
    );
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

      {/* macOS Tahoe Floating Liquid Glass Toolbar */}
      <header className="nav-wrap">
        <div className="wrap">
          <Toolbar
            className="top-toolbar"
            items={[
              <a key="brand" href="#top" className="brand-link">
                <Glass variant="regular" interactive className="brand-pill">
                  <img src="./favicon.svg" alt="" width={22} height={22} />
                  <ToolbarTitle title="macKali" subtitle="v2.6.3 · Linux GNOME" />
                </Glass>
              </a>,
              'spacer',
              <TabBar
                key="nav"
                className="nav-tabbar"
                aria-label="Primary navigation"
                value={activeNav}
                onValueChange={setActiveNav}
                items={[
                  { value: 'features', label: 'Features', href: '#features' },
                  ...(GALLERY_SHOTS.length > 0 ? [{ value: 'screenshots', label: 'Shots', href: '#screenshots' }] : []),
                  { value: 'install', label: 'Install', href: '#install' },
                  { value: 'faq', label: 'FAQ', href: '#faq' },
                ]}
              />,
              'spacer',
              <Glass key="theme" variant="regular" className="theme-pill">
                <label className="theme-switch" title={theme === 'dark' ? 'Dark mode' : 'Light mode'}>
                  <span className="theme-label">{theme === 'dark' ? 'Dark' : 'Light'}</span>
                  <Switch
                    aria-label="Toggle dark mode"
                    checked={theme === 'dark'}
                    onCheckedChange={handleThemeToggle}
                  />
                </label>
              </Glass>,
              <Button
                key="github"
                size="md"
                variant="filled"
                onClick={() => OPEN_EXTERNAL('https://github.com/realmadede/macKali')}
              >
                GitHub
              </Button>,
              <Menu
                key="menu"
                aria-label="More links and navigation"
                align="end"
                items={navMenuItems}
              />,
            ]}
          />
        </div>
      </header>

      <main id="top">
        {/* Hero */}
        <section className="hero">
          <div className="wrap">
            <div className="hero-header">
              <h1>macOS look and feel for Linux GNOME.</h1>
              <p className="hero-lead">
                Menu bar, Dynamic Island, Liquid Glass widgets, Control Center, magnifying GlideDock, circular traffic lights, and a searchable GTK4 Settings app with one-click Pause/Resume. Built for Linux GNOME 46–51 (Kali, Ubuntu, Fedora, Arch), rootless by default.
              </p>

              <Glass variant="regular" className="hero-cmd">
                <code className="cmd-code">{`${BASE_CLONE} --interactive`}</code>
                <CopyButton text={`${BASE_CLONE} --interactive`} id="quick install" />
              </Glass>

              <div className="hero-actions">
                <Button size="md" variant="glass" onClick={() => setSafetySheetOpen(true)}>
                  Safety &amp; Rollback
                </Button>
                <Button
                  size="md"
                  variant="glass"
                  onClick={() => OPEN_EXTERNAL('https://github.com/realmadede/macKali/releases/tag/v2.6.3')}
                >
                  Download v2.6.3
                </Button>
                <Button
                  size="md"
                  variant="glass"
                  onClick={() => OPEN_EXTERNAL('https://github.com/realmadede/macKali')}
                >
                  ★ Star on GitHub
                </Button>
              </div>
            </div>

            {/* Hero live desktop stage with Glisse ContextMenu + SegmentedControl */}
            {ALL_SHOTS.length > 0 && (
              <ContextMenu
                aria-label="Desktop preview actions"
                items={[
                  {
                    label: heroMode === 'dark' ? 'Preview Dynamic Island' : 'Preview Desktop & Widgets',
                    onSelect: () => setHeroMode((m) => (m === 'dark' ? 'light' : 'dark')),
                  },
                  {
                    label: 'Inspect full size',
                    onSelect: () => openShot(heroMode === 'dark' ? './assets/desktop-dark.png' : './assets/dynamic-island.png'),
                  },
                  'separator',
                  {
                    label: 'Open v2.6.3 on GitHub',
                    onSelect: () => OPEN_EXTERNAL('https://github.com/realmadede/macKali/releases/tag/v2.6.3'),
                  },
                ]}
              >
                <div className="hero-stage">
                  <img
                    data-glisse-backdrop=""
                    src={heroMode === 'dark' ? './assets/desktop-dark.png' : './assets/dynamic-island.png'}
                    alt={heroMode === 'dark' ? 'macKali desktop on Kali Linux GNOME with live widgets' : 'macKali Dynamic Island expanded on Kali Linux GNOME'}
                    className="hero-shot"
                    width={1920}
                    height={1080}
                    onClick={() => openShot(heroMode === 'dark' ? './assets/desktop-dark.png' : './assets/dynamic-island.png')}
                  />
                  <div className="stage-overlay-top">
                    <Glass variant="regular" className="stage-pill">
                      Linux GNOME 46–51 · {heroMode === 'dark' ? 'Desktop' : 'Dynamic Island'}
                    </Glass>
                    <SegmentedControl
                      aria-label="Preview desktop appearance"
                      size="sm"
                      value={heroMode}
                      onValueChange={(v) => setHeroMode(v as ThemeMode)}
                      items={[
                        { value: 'dark', label: 'Desktop' },
                        { value: 'light', label: 'Island' },
                      ]}
                    />
                  </div>
                </div>
              </ContextMenu>
            )}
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
                  <code>dconf</code>. Your system packages, tools, and pinned dock apps stay untouched.
                </p>
              </div>

              <div className="feature-grid">
                {FEATURES.map((f) => (
                  <article key={f.title} className="feature-item">
                    <span className="feature-kicker">{f.kicker}</span>
                    <h3>{f.title}</h3>
                    <p>{f.body}</p>
                    <div className="feature-tags">
                      {f.tags.map((tag) => (
                        <span key={tag} className="feature-tag">{tag}</span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </Glass>
          </div>
        </section>

        {/* Screenshots */}
        {GALLERY_SHOTS.length > 0 && (
          <section id="screenshots" className="section">
            <div className="wrap">
              <div className="section-head section-head-plain">
                <h2>Screenshots</h2>
                <p>Captured directly on Kali Linux GNOME 50 Wayland. Click or right-click any shot to inspect.</p>
              </div>

              <div className="shot-grid">
                {GALLERY_SHOTS.map((shot, idx) => (
                  <ContextMenu
                    key={shot.title}
                    className={idx === 0 ? 'shot-featured' : undefined}
                    aria-label={`${shot.title} actions`}
                    items={[
                      { label: 'Inspect full size', onSelect: () => openShot(shot.src) },
                      { label: 'Open image in new tab', onSelect: () => OPEN_EXTERNAL(shot.src) },
                    ]}
                  >
                    <button
                      type="button"
                      className="shot-card"
                      onClick={() => openShot(shot.src)}
                    >
                      <img data-glisse-backdrop="" src={shot.src} alt={shot.alt} loading="lazy" />
                      <Glass variant="regular" interactive className="shot-label">
                        {shot.title}
                      </Glass>
                    </button>
                  </ContextMenu>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Install & Upgrade with interactive Glisse Command Builder */}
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
                    { value: 'extension', label: 'Extension only' },
                    { value: 'upgrade', label: 'Upgrade v1' },
                  ]}
                />
              </div>

              {installTab === 'git' && (
                <div className="install-body">
                  <div className="builder-row">
                    <div className="builder-field">
                      <div className="mode-meta">
                        <span className="builder-label">Mode</span>
                        <span className="mode-value">{currentModeShort}</span>
                      </div>
                      <Menu
                        aria-label="Choose install mode"
                        align="end"
                        icon={CHEVRON_ICON}
                        className="mode-menu"
                        items={modeMenuItems}
                      />
                    </div>
                    <div className="builder-checks">
                      <label className="check-item">
                        <Checkbox checked={optLiquidGlass} onCheckedChange={setOptLiquidGlass} />
                        <span>Liquid Glass</span>
                      </label>
                      <label className="check-item">
                        <Checkbox checked={optGdm} onCheckedChange={setOptGdm} />
                        <span>GDM login</span>
                      </label>
                      <label className="check-item">
                        <Checkbox checked={optCmdShortcuts} onCheckedChange={setOptCmdShortcuts} />
                        <span>⌘ shortcuts</span>
                      </label>
                      <label className="check-item">
                        <Checkbox checked={optNoBlur} onCheckedChange={setOptNoBlur} />
                        <span>Disable blur</span>
                      </label>
                    </div>
                  </div>

                  <div className="code-row">
                    <code className="cmd-code">{builtGitCmd}</code>
                    <CopyButton text={builtGitCmd} id="git install" />
                  </div>
                  <p className="note">
                    All opt-in flags can also be toggled anytime later inside <code>macKali Settings</code>.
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
                    Release archives bundle prebuilt <code>x86_64</code> and <code>arm64</code> binaries for{' '}
                    <code>mackalid</code> and <code>mackali-settings</code> — no Rust toolchain needed.
                  </p>
                </div>
              )}

              {installTab === 'extension' && (
                <div className="install-body">
                  <div className="code-row code-row-multi">
                    <pre className="cmd-pre">
                      <code>{EXTENSION_CMD}</code>
                    </pre>
                    <CopyButton text={EXTENSION_CMD} id="extension install" />
                  </div>
                  <p className="note">
                    <strong>GNOME Extensions (extensions.gnome.org) review is currently in progress.</strong>{' '}
                    Want just the Menu Bar, Dynamic Island, and Liquid Glass Widgets right now?{' '}
                    <a href={EXTENSION_ZIP_URL} target="_blank" rel="noopener noreferrer">
                      Direct download <code>mackali-shell@realmadede.github.io.shell-extension.zip</code> (v2.6.3)
                    </a>
                    , then log out and back in once on Wayland.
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
                    Dock → GlideDock while preserving pinned dock apps, and keeps WhiteSur switchable in
                    Settings. Tarball users can download v2.6.3 or run <code>./install.sh --update</code>.
                  </p>
                </div>
              )}

              <div className="quick-grid">
                {[
                  { label: 'Preview without changing anything', cmd: './install.sh --dry-run' },
                  { label: 'Turn off / on without uninstalling', cmd: './install.sh --pause' },
                  { label: 'Scoped uninstall', cmd: './scripts/uninstall.sh' },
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

        {/* FAQ with Glisse SearchField */}
        <section id="faq" className="section">
          <div className="wrap">
            <Glass variant="regular" className="surface-sheet">
              <div className="faq-top">
                <div className="section-head" style={{ marginBottom: 0 }}>
                  <h2>Questions</h2>
                </div>
                <SearchField
                  aria-label="Filter questions"
                  size="sm"
                  placeholder="Filter questions…"
                  value={faqQuery}
                  onValueChange={setFaqQuery}
                  className="faq-search"
                />
              </div>

              <div className="faq-list">
                {filteredFaqs.length > 0 ? (
                  filteredFaqs.map((item) => (
                    <details key={item.q} className="faq-item">
                      <summary>{item.q}</summary>
                      <p>{item.a}</p>
                    </details>
                  ))
                ) : (
                  <p className="faq-empty">No questions match “{faqQuery}”.</p>
                )}
              </div>
            </Glass>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="wrap footer-inner">
          <div>
            <strong>macKali</strong> · GPL-3.0 · Like the project?{' '}
            <a href="https://github.com/realmadede/macKali" target="_blank" rel="noopener noreferrer">
              Star it on GitHub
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
          if (!open) setActiveShotIndex(null);
        }}
        title={activeShot?.title ?? 'Screenshot'}
        className="shot-modal"
        footer={
          <>
            <Button size="sm" variant="glass" onClick={() => stepShot(-1)}>
              Previous
            </Button>
            <Button size="sm" variant="glass" onClick={() => stepShot(1)}>
              Next
            </Button>
            <Button size="sm" variant="filled" onClick={() => setActiveShotIndex(null)}>
              Done
            </Button>
          </>
        }
      >
        {activeShot && (
          <div className="shot-modal-body">
            <img src={activeShot.src} alt={activeShot.alt} className="shot-modal-img" />
            <p className="shot-modal-caption">{activeShot.caption}</p>
          </div>
        )}
      </Modal>

      {/* Glisse Liquid Glass Sheet for Safety, Backup & Rollback */}
      <Sheet
        open={safetySheetOpen}
        onOpenChange={setSafetySheetOpen}
        title="Safety, backup & rollback"
        handle
        closeButton
      >
        <div className="sheet-body">
          <p className="sheet-lead">
            macKali installs strictly inside your home directory (<code>~/.local</code>, <code>~/.config</code>, and user <code>dconf</code>) and snapshots your current GNOME setup before touching anything.
          </p>
          <div className="sheet-cmds">
            {[
              { label: '1. Dry-run (touches zero files)', cmd: './install.sh --dry-run' },
              { label: '2. Pause / resume without uninstalling', cmd: './install.sh --pause && ./install.sh --resume' },
              { label: '3. Restore pre-install snapshot', cmd: './scripts/restore.sh' },
              { label: '4. Full scoped uninstall', cmd: './scripts/uninstall.sh' },
            ].map((row) => (
              <div key={row.cmd} className="quick-card">
                <span className="quick-label">{row.label}</span>
                <div className="quick-cmd">
                  <code>{row.cmd}</code>
                  <CopyButton text={row.cmd} id={row.label} filled={false} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </Sheet>
    </div>
  );
}
