(function () {
  'use strict';

  const THEME_KEY = 'mackali-theme';
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  const themeBtn = document.getElementById('theme-toggle-btn');

  function applyTheme(theme) {
    const light = theme === 'light';
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
    if (metaTheme) metaTheme.setAttribute('content', light ? '#fafaf9' : '#0b0c0f');
    if (themeBtn) {
      themeBtn.textContent = light ? '☾' : '☀';
      themeBtn.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
    }
  }

  let initial = 'dark';
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') initial = saved;
  } catch (e) {}
  applyTheme(initial);

  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
      applyTheme(next);
    });
  }

  // Mobile nav
  const mobileBtn = document.getElementById('mobile-toggle-btn');
  const nav = document.getElementById('nav-links');
  if (mobileBtn && nav) {
    mobileBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      const open = nav.classList.toggle('active');
      mobileBtn.setAttribute('aria-expanded', String(open));
    });
    nav.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () {
        nav.classList.remove('active');
        mobileBtn.setAttribute('aria-expanded', 'false');
      });
    });
    document.addEventListener('click', function (e) {
      if (nav.classList.contains('active') && !nav.contains(e.target) && e.target !== mobileBtn) {
        nav.classList.remove('active');
        mobileBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // Hero Dark / Light desktop screenshot toggle
  const heroImg = document.getElementById('hero-img');
  const heroCaption = document.getElementById('hero-caption');
  document.querySelectorAll('[data-hero-mode]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const mode = btn.getAttribute('data-hero-mode');
      document.querySelectorAll('[data-hero-mode]').forEach(function (b) {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      if (heroImg) {
        heroImg.src = mode === 'light' ? 'assets/desktop-light.png' : 'assets/desktop-dark.png';
      }
      if (heroCaption) {
        heroCaption.textContent = mode === 'light'
          ? 'Kali Linux GNOME 50 · Light mode'
          : 'Kali Linux GNOME 50 · Dark mode';
      }
    });
  });

  // Install method tabs
  document.querySelectorAll('[data-tab]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const id = btn.getAttribute('data-tab');
      document.querySelectorAll('[data-tab]').forEach(function (b) {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('[data-pane]').forEach(function (pane) {
        pane.classList.toggle('active', pane.getAttribute('data-pane') === id);
      });
    });
  });

  // Copy buttons
  document.querySelectorAll('.copy-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const el = document.getElementById(btn.getAttribute('data-target'));
      if (!el) return;
      const text = el.textContent.trim();
      const done = function () {
        const prev = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(function () { btn.textContent = prev; }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(fallback);
      } else {
        fallback();
      }
      function fallback() {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        document.body.removeChild(ta);
        done();
      }
    });
  });

  // Screenshot lightbox
  const lb = document.getElementById('lightbox');
  const lbImg = document.getElementById('lightbox-img');
  const lbCap = document.getElementById('lightbox-caption');
  const lbClose = document.getElementById('lightbox-close');

  function closeLightbox() {
    if (lb) lb.hidden = true;
  }

  document.querySelectorAll('[data-lightbox]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (!lb || !lbImg) return;
      lbImg.src = btn.getAttribute('data-lightbox');
      lbImg.alt = btn.getAttribute('data-caption') || '';
      if (lbCap) lbCap.textContent = btn.getAttribute('data-caption') || '';
      lb.hidden = false;
    });
  });

  if (lbClose) lbClose.addEventListener('click', closeLightbox);
  if (lb) {
    lb.addEventListener('click', function (e) {
      if (e.target === lb) closeLightbox();
    });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && lb && !lb.hidden) closeLightbox();
  });
})();
