(function () {
  'use strict';

  const RELAY_BASE_URL = 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev';
  const versionMeta = document.querySelector('meta[name="amaes-version"]');
  const rootMeta = document.querySelector('meta[name="amaes-root"]');
  const BUILD_VERSION = (versionMeta && versionMeta.getAttribute('content') || '0.1.12').trim();
  const REL_ROOT = (rootMeta && rootMeta.getAttribute('content') || '.').replace(/\/+$/, '');
  let latestVersion = BUILD_VERSION;

  function readPortalCache(key, ttlMs) {
    const stores = [];
    try { if (typeof localStorage !== 'undefined') stores.push(localStorage); } catch (_) {}
    try { if (typeof sessionStorage !== 'undefined') stores.push(sessionStorage); } catch (_) {}
    for (let i = 0; i < stores.length; i += 1) {
      try {
        const raw = stores[i].getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || !Number.isFinite(parsed.ts)) continue;
        if (Date.now() - parsed.ts <= ttlMs) return parsed.data;
      } catch (_) {}
    }
    return null;
  }

  function writePortalCache(key, data) {
    const str = JSON.stringify({ ts: Date.now(), data: data });
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, str); } catch (_) {}
    try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(key, str); } catch (_) {}
  }

  function clearPortalCache(key) {
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(key); } catch (_) {}
    try { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(key); } catch (_) {}
  }

  let sharedRelayConfigPromise = null;
  function getRelayConfig(forceRefresh) {
    if (!forceRefresh) {
      const cached = readPortalCache('amaes_cache_config_v1', 30 * 60 * 1000);
      if (cached) return Promise.resolve(cached);
      if (sharedRelayConfigPromise) return sharedRelayConfigPromise;
    }
    if (window.location.protocol === 'file:' || typeof fetch !== 'function') {
      return Promise.resolve(null);
    }
    sharedRelayConfigPromise = fetch(`${RELAY_BASE_URL}/v1/config`, {
      cache: forceRefresh ? 'no-cache' : 'default',
      headers: { Accept: 'application/json' }
    })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (cfg) {
        if (cfg && typeof cfg === 'object') {
          writePortalCache('amaes_cache_config_v1', cfg);
          return cfg;
        }
        sharedRelayConfigPromise = null;
        return null;
      })
      .catch(function () {
        sharedRelayConfigPromise = null;
        return null;
      });
    return sharedRelayConfigPromise;
  }

  function resolvePortalPath(subpath) {
    const clean = String(subpath || '').replace(/^\/+/, '');
    if (window.location.protocol === 'file:') {
      return `${REL_ROOT}/${clean}`;
    }
    return `/${clean}`;
  }

  // Shared memoized manifest loader so all modules share a single /data/manifest.json fetch
  let sharedManifestPromise = null;
  function getManifest() {
    if (sharedManifestPromise) return sharedManifestPromise;
    if (typeof fetch !== 'function') return Promise.resolve(null);
    sharedManifestPromise = fetch(resolvePortalPath('data/manifest.json'), {
      headers: { Accept: 'application/json' }
    })
      .then(function (res) {
        if (!res.ok) throw new Error('Manifest unavailable');
        return res.json();
      })
      .catch(function () {
        sharedManifestPromise = null;
        return null;
      });
    return sharedManifestPromise;
  }
  // Shared accessibility helpers: modal focus trap (LIFO stack) + tablist keyboard navigation
  const activeModalStack = [];
  const modalIsolationState = typeof Map === 'function' ? new Map() : null;

  function collectModalBackgroundSiblings(modalEl) {
    const targets = [];
    if (typeof document === 'undefined' || !document.body || !modalEl) return targets;
    let cur = modalEl;
    while (cur && cur !== document.body) {
      const parent = cur.parentNode || cur.parent;
      if (!parent || !parent.children) break;
      const kids = parent.children;
      for (let i = 0; i < kids.length; i += 1) {
        const sib = kids[i];
        if (!sib || sib === cur) continue;
        const tag = sib.tagName ? String(sib.tagName).toUpperCase() : '';
        if (tag === 'SCRIPT' || tag === 'STYLE') continue;
        targets.push(sib);
      }
      cur = parent;
    }
    return targets;
  }

  function isModalElementFocusable(el) {
    if (!el || el.hidden || el.disabled) return false;
    if (typeof el.getAttribute === 'function') {
      if (el.getAttribute('aria-hidden') === 'true') return false;
      const tabAttr = el.getAttribute('tabindex');
      if (tabAttr === '-1') return false;
    }
    if (typeof el.closest === 'function') {
      if (el.closest('[hidden]') || el.closest('[inert]')) return false;
    }
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      try {
        const st = window.getComputedStyle(el);
        if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
      } catch (_) {}
    }
    return true;
  }

  function getModalFocusables(modalEl) {
    if (!modalEl || typeof modalEl.querySelectorAll !== 'function') return [];
    const selector = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), details > summary, [tabindex]:not([tabindex="-1"])';
    let list = [];
    try {
      list = Array.from(modalEl.querySelectorAll(selector));
    } catch (_) {
      return [];
    }
    return list.filter(isModalElementFocusable);
  }

  function trapModalFocus(modalEl, opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    if (!modalEl) {
      return { release: function () {} };
    }
    const prevActive = (typeof document !== 'undefined' && document.activeElement) ? document.activeElement : null;
    const onClose = typeof options.onClose === 'function' ? options.onClose : null;

    if (typeof modalEl.setAttribute === 'function') {
      modalEl.setAttribute('aria-modal', 'true');
    }

    const stackEntry = {
      modalEl: modalEl,
      isolatedEls: []
    };
    activeModalStack.push(stackEntry);

    const siblings = collectModalBackgroundSiblings(modalEl);
    for (let i = 0; i < siblings.length; i += 1) {
      const sib = siblings[i];
      if (modalIsolationState) {
        let state = modalIsolationState.get(sib);
        if (!state) {
          state = {
            origInert: Boolean(sib.inert),
            origAriaHidden: typeof sib.getAttribute === 'function' ? sib.getAttribute('aria-hidden') : null,
            canToggleAriaHidden: typeof sib.removeAttribute === 'function',
            owners: new Set()
          };
          modalIsolationState.set(sib, state);
          if ('inert' in sib || (typeof HTMLElement !== 'undefined' && HTMLElement.prototype && 'inert' in HTMLElement.prototype)) {
            try { sib.inert = true; } catch (_) {}
          }
          if (state.canToggleAriaHidden && typeof sib.setAttribute === 'function') {
            try { sib.setAttribute('aria-hidden', 'true'); } catch (_) {}
          }
        }
        state.owners.add(stackEntry);
        stackEntry.isolatedEls.push(sib);
      }
    }

    if (options.autoFocus !== false) {
      const activeNow = (typeof document !== 'undefined' && document.activeElement) ? document.activeElement : null;
      const alreadyInside = Boolean(activeNow && typeof modalEl.contains === 'function' && modalEl.contains(activeNow));
      if (options.initialFocus && typeof options.initialFocus.focus === 'function') {
        try { options.initialFocus.focus(); } catch (_) {}
      } else if (!alreadyInside) {
        const focusables = getModalFocusables(modalEl);
        if (focusables[0] && typeof focusables[0].focus === 'function') {
          try { focusables[0].focus(); } catch (_) {}
        } else if (typeof modalEl.focus === 'function') {
          if (typeof modalEl.getAttribute === 'function' && !modalEl.getAttribute('tabindex') && typeof modalEl.setAttribute === 'function') {
            modalEl.setAttribute('tabindex', '-1');
          }
          try { modalEl.focus(); } catch (_) {}
        }
      }
    }

    function onKeyDown(ev) {
      if (!ev) return;
      if (activeModalStack.length === 0 || activeModalStack[activeModalStack.length - 1] !== stackEntry) return;
      if (ev.key === 'Escape') {
        if (ev.defaultPrevented) return;
        if (onClose) {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          onClose();
        }
        return;
      }
      if (ev.key === 'Tab') {
        const focusables = getModalFocusables(modalEl);
        if (focusables.length === 0) {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          if (typeof modalEl.focus === 'function') {
            try { modalEl.focus(); } catch (_) {}
          }
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = (typeof document !== 'undefined' && document.activeElement) ? document.activeElement : null;
        const inside = Boolean(
          active && (typeof modalEl.contains === 'function' ? modalEl.contains(active) : focusables.indexOf(active) !== -1)
        );
        if (ev.shiftKey) {
          if (!inside || active === first) {
            if (typeof ev.preventDefault === 'function') ev.preventDefault();
            if (typeof last.focus === 'function') {
              try { last.focus(); } catch (_) {}
            }
          }
        } else if (!inside || active === last) {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          if (typeof first.focus === 'function') {
            try { first.focus(); } catch (_) {}
          }
        }
      }
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('keydown', onKeyDown);
    }

    let released = false;
    return {
      release: function () {
        if (released) return;
        released = true;
        const stackIdx = activeModalStack.indexOf(stackEntry);
        if (stackIdx !== -1) activeModalStack.splice(stackIdx, 1);
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('keydown', onKeyDown);
        }
        if (modalIsolationState) {
          for (let i = 0; i < stackEntry.isolatedEls.length; i += 1) {
            const sib = stackEntry.isolatedEls[i];
            const state = modalIsolationState.get(sib);
            if (!state) continue;
            state.owners.delete(stackEntry);
            if (state.owners.size === 0) {
              modalIsolationState.delete(sib);
              if ('inert' in sib || (typeof HTMLElement !== 'undefined' && HTMLElement.prototype && 'inert' in HTMLElement.prototype)) {
                try { sib.inert = state.origInert; } catch (_) {}
              }
              if (state.canToggleAriaHidden) {
                try {
                  if (state.origAriaHidden === null) sib.removeAttribute('aria-hidden');
                  else sib.setAttribute('aria-hidden', state.origAriaHidden);
                } catch (_) {}
              }
            }
          }
        }
        if (options.restoreFocus !== false) {
          const target = options.returnFocusTo || prevActive;
          if (target && target.isConnected !== false && typeof target.focus === 'function') {
            try { target.focus(); } catch (_) {}
          }
        }
      }
    };
  }

  function bindTablistKeyboard(tablistEl, selector) {
    if (!tablistEl || typeof tablistEl.addEventListener !== 'function') return null;
    const tabSelector = selector || '[role="tab"]';
    if (tablistEl.getAttribute && tablistEl.getAttribute('data-tablist-kbd-bound') === '1') return null;
    if (typeof tablistEl.setAttribute === 'function') {
      tablistEl.setAttribute('data-tablist-kbd-bound', '1');
    }

    function onKeyDown(ev) {
      if (!ev) return;
      const key = ev.key;
      if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End') return;
      if (typeof tablistEl.querySelectorAll !== 'function') return;
      let tabs = [];
      try {
        tabs = Array.from(tablistEl.querySelectorAll(tabSelector));
      } catch (_) {
        return;
      }
      tabs = tabs.filter(function (t) { return t && !t.hidden && !t.disabled; });
      if (tabs.length === 0) return;

      const active = (typeof document !== 'undefined' && document.activeElement) ? document.activeElement : null;
      let idx = active ? tabs.indexOf(active) : -1;
      if (idx === -1 && ev.target) {
        const targetTab = (typeof ev.target.closest === 'function') ? ev.target.closest(tabSelector) : ev.target;
        idx = tabs.indexOf(targetTab);
      }
      if (idx === -1) return;

      let nextIdx = idx;
      if (key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
      else if (key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (key === 'Home') nextIdx = 0;
      else if (key === 'End') nextIdx = tabs.length - 1;

      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      const nextTab = tabs[nextIdx];
      if (!nextTab) return;
      if (typeof nextTab.focus === 'function') {
        try { nextTab.focus(); } catch (_) {}
      }
      if (typeof nextTab.click === 'function') {
        try { nextTab.click(); } catch (_) {}
      }
    }

    tablistEl.addEventListener('keydown', onKeyDown);
    return function unbind() {
      if (typeof tablistEl.removeEventListener === 'function') {
        tablistEl.removeEventListener('keydown', onKeyDown);
      }
    };
  }

  window.amaesPortal = Object.assign(window.amaesPortal || {}, {
    getManifest: getManifest,
    trapModalFocus: trapModalFocus,
    bindTablistKeyboard: bindTablistKeyboard
  });

  // 1. Theme toggle (default: dark, toggleable to light; respects prefers-color-scheme)
  const THEME_STORAGE_KEY = 'amaes_portal_theme';
  function applyPortalTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    if (resolved === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else if (typeof document.documentElement.removeAttribute === 'function') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
    }
    if (document.documentElement && document.documentElement.style) {
      document.documentElement.style.colorScheme = resolved;
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', resolved === 'light' ? '#fafafa' : '#0c0d10');
    }
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.textContent = resolved === 'light' ? 'Dark' : 'Light';
      btn.setAttribute('aria-pressed', resolved === 'light' ? 'true' : 'false');
      btn.setAttribute('aria-label', resolved === 'light' ? 'Switch to dark mode' : 'Switch to light mode');
    });
  }

  let savedTheme = 'dark';
  try {
    const storedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    if (storedTheme === 'light' || storedTheme === 'dark') {
      savedTheme = storedTheme;
    } else if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches) {
      savedTheme = 'light';
    }
  } catch (_) {}
  applyPortalTheme(savedTheme);

  document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch (_) {}
      document.documentElement.classList.add('theme-switching');
      applyPortalTheme(next);
      void document.documentElement.offsetHeight;
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () {
          document.documentElement.classList.remove('theme-switching');
        });
      } else {
        document.documentElement.classList.remove('theme-switching');
      }
    });
  });

  // 2. Unified mobile navigation drawer
  const navToggle = document.querySelector('[data-nav-toggle]');
  const siteNav = document.getElementById('site-nav');
  if (navToggle && siteNav) {
    const closeNav = function () {
      siteNav.classList.remove('is-open');
      navToggle.setAttribute('aria-expanded', 'false');
    };
    navToggle.addEventListener('click', function () {
      const willOpen = !siteNav.classList.contains('is-open');
      siteNav.classList.toggle('is-open', willOpen);
      navToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
    siteNav.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', closeNav);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && siteNav.classList.contains('is-open')) {
        closeNav();
        navToggle.focus();
      }
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 760 && siteNav.classList.contains('is-open')) {
        closeNav();
      }
    }, { passive: true });
  }

  // 3. Local file:// preview link rewriting
  if (window.location.protocol === 'file:') {
    document.querySelectorAll('a[data-local-href]').forEach(function (anchor) {
      const localHref = anchor.getAttribute('data-local-href');
      if (localHref) anchor.setAttribute('href', localHref);
    });
    document.querySelectorAll('a[href]').forEach(function (anchor) {
      if (anchor.hasAttribute('data-local-href')) return;
      const rawHref = anchor.getAttribute('href');
      if (rawHref === '/') anchor.setAttribute('href', `${REL_ROOT}/index.html`);
      else if (rawHref === '/install') anchor.setAttribute('href', `${REL_ROOT}/install.html`);
      else if (rawHref === '/search') anchor.setAttribute('href', `${REL_ROOT}/search.html`);
      else if (rawHref === '/community') anchor.setAttribute('href', `${REL_ROOT}/community.html`);
      else if (rawHref === '/requests') anchor.setAttribute('href', `${REL_ROOT}/community.html#requests`);
      else if (rawHref === '/courses' || rawHref === '/courses/') anchor.setAttribute('href', `${REL_ROOT}/courses/index.html`);
      else if (rawHref === '/programs' || rawHref === '/programs/') anchor.setAttribute('href', `${REL_ROOT}/programs/index.html`);
      else if (rawHref && /^\/programs\/([a-z0-9-]+)\/?$/i.test(rawHref)) {
        const slug = rawHref.replace(/^\/programs\/|\/+$/g, '');
        anchor.setAttribute('href', `${REL_ROOT}/programs/${slug}.html`);
      }
      else if (rawHref === '/dashboard') anchor.setAttribute('href', `${REL_ROOT}/dashboard.html`);
      else if (rawHref === '/changelog') anchor.setAttribute('href', `${REL_ROOT}/changelog.html`);
      else if (rawHref && rawHref.startsWith('/#')) anchor.setAttribute('href', `${REL_ROOT}/index.html${rawHref.slice(1)}`);
    });
  }

  // 4. Lazy video preview loader (zero upfront MP4 download on mobile/saveData; honors prefers-reduced-motion)
  const lazyVideos = document.querySelectorAll('video[data-video-src]');
  if (lazyVideos.length > 0) {
    const saveData = Boolean(navigator.connection && navigator.connection.saveData);
    const reducedMotion = Boolean(typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const preferManualPlay = saveData || reducedMotion || window.innerWidth <= 760;

    lazyVideos.forEach(function (video) {
      const src = video.getAttribute('data-video-src');
      const stage = video.closest('.demo-stage');
      const playBtn = stage ? stage.querySelector('[data-video-play]') : null;
      let loaded = false;

      function syncVideoButton(playing) {
        if (!playBtn) return;
        playBtn.hidden = false;
        playBtn.classList.toggle('is-playing', playing);
        playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
        playBtn.textContent = playing ? 'Pause preview' : 'Play preview';
        playBtn.setAttribute('aria-label', playing ? 'Pause interface preview video' : 'Play interface preview video');
      }

      function startVideo() {
        if (!src) return;
        if (!loaded) {
          loaded = true;
          const source = document.createElement('source');
          source.src = src;
          source.type = 'video/mp4';
          video.appendChild(source);
          video.load();
        }
        syncVideoButton(true);
        const p = video.play();
        if (p && typeof p.catch === 'function') {
          p.catch(function () {
            syncVideoButton(false);
          });
        }
      }

      function pauseVideo() {
        if (typeof video.pause === 'function') video.pause();
        syncVideoButton(false);
      }

      if (playBtn) {
        syncVideoButton(false);
        playBtn.addEventListener('click', function () {
          if (!loaded || video.paused) startVideo();
          else pauseVideo();
        });
      }

      video.addEventListener('play', function () { syncVideoButton(true); });
      video.addEventListener('pause', function () { syncVideoButton(false); });

      if (!preferManualPlay && 'IntersectionObserver' in window) {
        const attachVideoObserver = function () {
          if (loaded) return;
          const io = new IntersectionObserver(function (entries) {
            for (let i = 0; i < entries.length; i += 1) {
              if (entries[i].isIntersecting) {
                io.disconnect();
                startVideo();
                break;
              }
            }
          }, { rootMargin: '120px' });
          io.observe(video);
        };
        const scheduleDesktopVideo = function () {
          if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(attachVideoObserver, { timeout: 2500 });
          } else {
            setTimeout(attachVideoObserver, 1200);
          }
        };
        if (document.readyState === 'complete') {
          scheduleDesktopVideo();
        } else {
          window.addEventListener('load', scheduleDesktopVideo, { once: true });
        }
      }
    });
  }

  // 5. Install page helpers
  function getDownloadMeta(browser, version) {
    const cleanVer = String(version || BUILD_VERSION).replace(/^v/i, '');
    const isFirefox = browser === 'firefox';
    const target = isFirefox ? 'firefox' : 'chrome';
    const filename = `amaes-toolkit-${target}-v${cleanVer}.zip`;
    const href = `downloads/${filename}`;
    if (browser === 'chrome') {
      return {
        href,
        filename,
        label: `Download AMAES Toolkit v${cleanVer} for Chrome`,
        extPage: 'chrome://extensions',
        steps: '<strong>Chrome, Brave &amp; Opera:</strong> Copy the Extensions link above and paste it into a new tab address bar. Turn <strong>Developer mode</strong> ON (top-right switch), click <strong>Load unpacked</strong>, and select the unzipped folder.'
      };
    }
    if (browser === 'edge') {
      return {
        href,
        filename,
        label: `Download AMAES Toolkit v${cleanVer} for Edge`,
        extPage: 'edge://extensions',
        steps: '<strong>Microsoft Edge:</strong> Copy the Extensions link above and paste it into a new tab address bar. Turn <strong>Developer mode</strong> ON, click <strong>Load unpacked</strong>, and select the unzipped folder.'
      };
    }
    if (isFirefox) {
      return {
        href,
        filename,
        label: `Download AMAES Toolkit v${cleanVer} for Firefox`,
        extPage: 'about:debugging#/runtime/this-firefox',
        steps: '<strong>Firefox:</strong> Copy the link above and paste it into a new tab address bar. Click <strong>Load Temporary Add-on...</strong> and select <code>manifest.json</code> inside the unzipped folder. <em>Tip: Chrome, Edge, and Brave keep unpacked extensions saved after restart.</em>'
      };
    }
    return {
      href,
      filename,
      label: `Download AMAES Toolkit v${cleanVer} (.zip)`,
      extPage: 'chrome://extensions',
      steps: 'Unzip the downloaded folder into Documents, open your browser extensions page, turn on Developer mode, and click <strong>Load unpacked</strong>.'
    };
  }

  const names = {
    chrome: 'Chrome / Chromium',
    edge: 'Microsoft Edge',
    firefox: 'Firefox',
    other: 'your browser'
  };

  const browserName = document.getElementById('browser-name');
  const downloadLink = document.getElementById('download-link');
  const reinstallLink = document.getElementById('reinstall-link');
  const extPageUrlEl = document.getElementById('ext-page-url');
  const copyExtUrlBtn = document.getElementById('copy-ext-url-btn');
  const copyExtUrlFeedback = document.getElementById('copy-ext-url-feedback');
  const browserLoadText = document.getElementById('browser-load-text');
  const checkResult = document.getElementById('check-result');
  const versionResult = document.getElementById('version-result');
  const activeActions = document.getElementById('active-actions');
  const toolkitStepTitle = document.getElementById('toolkit-step-title');
  const statusCopy = document.getElementById('status-copy');
  const browserStep = document.getElementById('browser-step');
  const installStep = document.getElementById('install-step');
  const releaseVersionEl = document.getElementById('release-version');
  const heroVersionBadge = document.getElementById('hero-version-badge');
  const heroAnnouncement = document.getElementById('hero-announcement');
  const relayHealthBadge = document.getElementById('relay-health-badge');
  const inlineUpdateBanner = document.getElementById('inline-update-banner');
  const inlineUpdateTitle = document.getElementById('inline-update-title');
  const inlineUpdateBtn = document.getElementById('inline-update-btn');
  const inlineUpdateSteps = document.getElementById('inline-update-steps');
  const inlineCopyExtBtn = document.getElementById('inline-copy-ext-btn');

  let detectedVersion = null;
  let activeBrowser = 'chrome';

  function parseVersion(version) {
    const match = String(version || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)$/);
    return match ? match.slice(1).map(Number) : null;
  }

  function compareVersions(left, right) {
    const a = parseVersion(left);
    const b = parseVersion(right);
    if (!a || !b) return null;
    for (let i = 0; i < 3; i += 1) {
      if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
    }
    return 0;
  }

  function renderVersionStatus() {
    if (!detectedVersion || !latestVersion || !versionResult) return;
    const comparison = compareVersions(detectedVersion, latestVersion);
    if (comparison === null) {
      versionResult.className = 'version-result outdated';
      versionResult.textContent = 'Installed version could not be compared with latest.';
      if (inlineUpdateBanner) inlineUpdateBanner.hidden = true;
      return;
    }
    if (comparison < 0) {
      versionResult.className = 'version-result outdated';
      versionResult.textContent = `Update available: v${latestVersion}`;
      if (inlineUpdateBanner) {
        if (inlineUpdateTitle) {
          inlineUpdateTitle.textContent = `AMAES Toolkit v${latestVersion} is available (you have v${detectedVersion})`;
        }
        const cfg = getDownloadMeta(activeBrowser, latestVersion);
        if (inlineUpdateBtn) {
          inlineUpdateBtn.href = cfg.href;
          inlineUpdateBtn.setAttribute('download', cfg.filename);
          inlineUpdateBtn.textContent = `Download v${latestVersion}`;
        }
        if (inlineUpdateSteps) {
          const isFx = activeBrowser === 'firefox';
          inlineUpdateSteps.innerHTML = isFx
            ? `<li>Click <strong>Download v${latestVersion}</strong> below.</li><li>Unzip the files into your existing AMAES folder (replacing old files).</li><li>Open <code>${cfg.extPage}</code> and click <strong>Reload</strong> (or <strong>Load Temporary Add-on</strong> &rarr; <code>manifest.json</code>).</li>`
            : `<li>Click <strong>Download v${latestVersion}</strong> below.</li><li>Unzip the files into your existing AMAES folder (replacing old files so settings stay saved).</li><li>Open <code>${cfg.extPage}</code> and click <strong>Reload</strong> on AMAES Toolkit.</li>`;
        }
        if (inlineCopyExtBtn) {
          inlineCopyExtBtn.textContent = `Copy ${cfg.extPage}`;
        }
        inlineUpdateBanner.hidden = false;
      }
    } else {
      versionResult.className = 'version-result current';
      versionResult.textContent = comparison === 0 ? 'Up to date' : 'Ahead of release';
      if (inlineUpdateBanner) inlineUpdateBanner.hidden = true;
    }
  }

  function announceDetected(versionValue) {
    detectedVersion = versionValue || 'installed';
    document.body.classList.add('toolkit-active');
    if (toolkitStepTitle) toolkitStepTitle.textContent = 'AMAES Toolkit Ready';
    if (statusCopy) statusCopy.textContent = `AMAES Toolkit v${detectedVersion} is active in this browser.`;
    if (activeActions) activeActions.hidden = false;
    if (browserStep) browserStep.classList.add('completed');
    if (installStep) installStep.classList.add('completed');
    if (checkResult) {
      checkResult.style.color = 'var(--status-ok)';
      checkResult.textContent = `AMAES Toolkit v${detectedVersion} detected.`;
    }
    renderVersionStatus();
  }

  function detectFromPageMarker() {
    const marker = document.documentElement.getAttribute('data-amaes-toolkit-version');
    if (marker) {
      announceDetected(marker);
      return true;
    }
    return false;
  }

  document.addEventListener('amaes-toolkit-detected', function (event) {
    let ver = null;
    try {
      ver = event && event.detail && event.detail.version;
    } catch (_) {
      ver = null;
    }
    announceDetected(ver || document.documentElement.getAttribute('data-amaes-toolkit-version'));
  });

  function chooseBrowser(browser) {
    activeBrowser = browser;
    document.querySelectorAll('.browser-choice').forEach(function (button) {
      button.classList.toggle('selected', button.dataset.browser === browser);
    });
    const cfg = getDownloadMeta(browser, latestVersion);
    if (browserName) browserName.textContent = names[browser] || names.other;
    if (downloadLink) {
      downloadLink.href = cfg.href;
      downloadLink.setAttribute('download', cfg.filename);
      downloadLink.textContent = cfg.label;
    }
    if (reinstallLink) {
      reinstallLink.href = cfg.href;
      reinstallLink.setAttribute('download', cfg.filename);
    }
    if (inlineUpdateBtn) {
      inlineUpdateBtn.href = cfg.href;
      inlineUpdateBtn.setAttribute('download', cfg.filename);
    }
    if (extPageUrlEl) extPageUrlEl.textContent = cfg.extPage;
    if (copyExtUrlFeedback) copyExtUrlFeedback.textContent = '';
    if (browserLoadText) browserLoadText.innerHTML = cfg.steps;
    if (inlineCopyExtBtn) inlineCopyExtBtn.textContent = `Copy ${cfg.extPage}`;
    renderVersionStatus();
  }

  if (document.querySelector('.browser-choice')) {
    const ua = navigator.userAgent.toLowerCase();
    const detectedBrowser = ua.includes('edg/')
      ? 'edge'
      : ua.includes('firefox')
      ? 'firefox'
      : ua.includes('chrome') || ua.includes('chromium')
      ? 'chrome'
      : 'other';

    document.querySelectorAll('.browser-choice').forEach(function (button) {
      button.addEventListener('click', function () {
        chooseBrowser(button.dataset.browser);
      });
    });
    chooseBrowser(detectedBrowser);
  }

  if (copyExtUrlBtn && extPageUrlEl) {
    const copyCurrentExtUrl = function (onDone) {
      const targetUrl = extPageUrlEl.textContent.trim();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(targetUrl).then(onDone).catch(function () {});
      } else {
        const tmp = document.createElement('textarea');
        tmp.value = targetUrl;
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        tmp.remove();
        onDone();
      }
    };
    copyExtUrlBtn.addEventListener('click', function () {
      copyCurrentExtUrl(function () {
        if (copyExtUrlFeedback) {
          copyExtUrlFeedback.textContent = 'Copied. Paste it into a new tab address bar and press Enter.';
        }
      });
    });
    if (inlineCopyExtBtn) {
      inlineCopyExtBtn.addEventListener('click', function () {
        copyCurrentExtUrl(function () {
          inlineCopyExtBtn.textContent = 'Copied';
          setTimeout(function () {
            const cfg = getDownloadMeta(activeBrowser, latestVersion);
            inlineCopyExtBtn.textContent = `Copy ${cfg.extPage}`;
          }, 2000);
        });
      });
    }
  }

  const checkButton = document.getElementById('check-button');
  if (checkButton) {
    checkButton.addEventListener('click', function () {
      if (checkResult) {
        checkResult.style.color = '';
        checkResult.textContent = 'Checking...';
      }
      if (!detectFromPageMarker()) {
        setTimeout(function () {
          if (!detectFromPageMarker() && checkResult) {
            checkResult.style.color = 'var(--status-warn)';
            checkResult.textContent = 'Extension not detected yet — load the unzipped folder and refresh this page.';
          }
        }, 200);
      }
    });
  }

  if (releaseVersionEl) {
    releaseVersionEl.textContent = `v${BUILD_VERSION}`;
  }

  window.addEventListener('load', function () {
    detectFromPageMarker();
  });

  // 6. Live relay config (10-minute sessionStorage cache, shared across page views, never downgrades to v0.1.0)
  const needsRelayConfig = Boolean(
    releaseVersionEl || heroVersionBadge || heroAnnouncement || relayHealthBadge || downloadLink
  );
  if (needsRelayConfig && window.location.protocol !== 'file:') {
    getRelayConfig(false)
      .then(function (cfg) {
        if (!cfg) throw new Error('Config unavailable');
        latestVersion = cfg.latestVersion || BUILD_VERSION;
        if (releaseVersionEl) releaseVersionEl.textContent = `v${latestVersion}`;
        if (heroVersionBadge) heroVersionBadge.textContent = `v${latestVersion}`;
        document.querySelectorAll('[data-live-version]').forEach(function (el) {
          el.textContent = `v${latestVersion}`;
        });
        if (relayHealthBadge) {
          relayHealthBadge.textContent = 'Online';
          relayHealthBadge.style.color = 'var(--status-ok)';
        }
        if (heroAnnouncement && cfg.announcement) {
          heroAnnouncement.textContent = cfg.announcement;
          heroAnnouncement.hidden = false;
        }
        const links = cfg.links || {};
        const map = {
          'about-database-link': links.database,
          'footer-db-link': links.database,
          'footer-repo-link': links.repo,
          'footer-support-link': links.support
        };
        Object.entries(map).forEach(function ([id, url]) {
          const el = document.getElementById(id);
          if (!el || !url) return;
          if (id === 'footer-db-link' && String(el.getAttribute('href') || '').includes('/blob/main/data/')) return;
          el.href = url;
        });
        if (document.querySelector('.browser-choice')) {
          chooseBrowser(activeBrowser);
        }
        renderVersionStatus();
      })
      .catch(function () {
        if (releaseVersionEl) releaseVersionEl.textContent = `v${BUILD_VERSION}`;
        if (relayHealthBadge) {
          relayHealthBadge.textContent = 'Offline';
          relayHealthBadge.style.color = 'var(--status-warn)';
        }
      });
  }

  // 7. Canonical same-origin manifest hydration + live GitHub freshness check
  const liveCourseEls = document.querySelectorAll('[data-live-courses]');
  const liveVerifiedEls = document.querySelectorAll('[data-live-verified]');
  const liveTotalEls = document.querySelectorAll('[data-live-total]');
  const liveUnverifiedEls = document.querySelectorAll('[data-live-unverified]');
  const liveUncatEls = document.querySelectorAll('[data-live-uncategorized]');
  const liveGlobalTotalEls = document.querySelectorAll('[data-live-global-total]');
  const liveAllQuestionsEls = document.querySelectorAll('[data-live-all-questions]');
  const REMOTE_MANIFEST_URL = 'https://raw.githubusercontent.com/Study-Tool/database/main/data/manifest.json';

  function applyManifestTotals(manifest) {
    const totals = manifest && manifest.totals;
    if (!totals) return;
    if (Number.isFinite(totals.courses) && totals.courses > 0) {
      const formattedCourses = totals.courses.toLocaleString();
      liveCourseEls.forEach(function (el) {
        el.textContent = formattedCourses;
      });
    }
    if (Number.isFinite(totals.verifiedAnswers) && totals.verifiedAnswers >= 0) {
      const formattedVerified = totals.verifiedAnswers.toLocaleString();
      liveVerifiedEls.forEach(function (el) {
        el.textContent = formattedVerified;
      });
    }
    if (Number.isFinite(totals.totalEntries) && totals.totalEntries > 0) {
      const formattedTotal = totals.totalEntries.toLocaleString();
      liveTotalEls.forEach(function (el) {
        el.textContent = formattedTotal;
      });
    }
    const unverifiedVal = Number.isFinite(totals.studyGuideEntries)
      ? totals.studyGuideEntries
      : (Number.isFinite(totals.totalEntries) && Number.isFinite(totals.verifiedAnswers))
      ? Math.max(0, totals.totalEntries - totals.verifiedAnswers)
      : NaN;
    if (Number.isFinite(unverifiedVal) && unverifiedVal >= 0) {
      const formattedUnverified = unverifiedVal.toLocaleString();
      liveUnverifiedEls.forEach(function (el) {
        el.textContent = formattedUnverified;
      });
    }
    if (Number.isFinite(totals.uncategorizedEntries) && totals.uncategorizedEntries >= 0) {
      const formattedUncat = totals.uncategorizedEntries.toLocaleString();
      liveUncatEls.forEach(function (el) {
        el.textContent = formattedUncat;
      });
    }
    const globalTotalVal = Number.isFinite(totals.globalTotalEntries)
      ? totals.globalTotalEntries
      : (Number.isFinite(totals.totalEntries) && Number.isFinite(totals.uncategorizedEntries))
      ? totals.totalEntries + totals.uncategorizedEntries
      : NaN;
    if (Number.isFinite(globalTotalVal) && globalTotalVal > 0) {
      const formattedGlobal = globalTotalVal.toLocaleString();
      liveGlobalTotalEls.forEach(function (el) {
        el.textContent = formattedGlobal;
      });
      const unansweredVal = Number.isFinite(totals.unansweredKnownWrongEntries)
        ? totals.unansweredKnownWrongEntries
        : 0;
      const formattedAllQ = (globalTotalVal + Math.max(0, unansweredVal)).toLocaleString('en-US');
      liveAllQuestionsEls.forEach(function (el) {
        el.textContent = formattedAllQ;
      });
    }
  }

  if ((liveCourseEls.length > 0 || liveVerifiedEls.length > 0 || liveTotalEls.length > 0 || liveUnverifiedEls.length > 0 || liveUncatEls.length > 0 || liveGlobalTotalEls.length > 0 || liveAllQuestionsEls.length > 0) && window.location.protocol !== 'file:') {
    getManifest()
      .then(function (manifest) {
        const localGeneratedAt = String(manifest && manifest.generatedAt || '');
        if (manifest) {
          applyManifestTotals(manifest);
        }
        const localMs = localGeneratedAt ? Date.parse(localGeneratedAt) : NaN;
        const isFreshLocal = Boolean(manifest && manifest.totals && Number.isFinite(localMs) && (Date.now() - localMs) < 24 * 60 * 60 * 1000);
        if (isFreshLocal || typeof fetch !== 'function') return;
        fetch(REMOTE_MANIFEST_URL, { cache: 'no-cache' })
          .then(function (res) {
            return res.ok ? res.json() : null;
          })
          .then(function (remoteManifest) {
            if (!remoteManifest || !remoteManifest.totals) return;
            const remoteAt = String(remoteManifest.generatedAt || '');
            if (!localGeneratedAt || (remoteAt && remoteAt > localGeneratedAt)) {
              applyManifestTotals(remoteManifest);
            }
          })
          .catch(function () {});
      });
  }

  // 8. Non-intrusive live update detection when returning to an open tab
  if (window.location.protocol !== 'file:' && typeof fetch === 'function') {
    let initialBuildKey = null;
    let lastCheckedAt = Date.now();
    let updateBannerShown = false;

    function fetchBuildKey() {
      if (typeof fetch !== 'function') return Promise.resolve(null);
      return fetch(resolvePortalPath('data/build-meta.json'), {
        cache: 'no-cache',
        headers: { Accept: 'application/json' }
      })
        .then(function (res) {
          return res.ok ? res.json() : null;
        })
        .then(function (meta) {
          if (!meta) return null;
          return `${meta.portalBuildId || ''}|${meta.manifestGeneratedAt || ''}|${meta.latestVersion || ''}`;
        })
        .catch(function () {
          return null;
        });
    }

    function showUpdateNotice() {
      if (updateBannerShown) return;
      updateBannerShown = true;
      const bar = document.createElement('div');
      bar.className = 'portal-update-bar';
      bar.setAttribute('role', 'status');
      const text = document.createElement('span');
      text.textContent = 'New answers or site updates are available.';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Refresh Page';
      btn.addEventListener('click', function () {
        window.location.reload();
      });
      bar.appendChild(text);
      bar.appendChild(btn);
      document.body.insertBefore(bar, document.body.firstChild);
    }

    fetchBuildKey().then(function (key) {
      initialBuildKey = key;
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible' || !initialBuildKey || updateBannerShown) return;
      if (Date.now() - lastCheckedAt < 60000) return;
      lastCheckedAt = Date.now();
      fetchBuildKey().then(function (nextKey) {
        if (nextKey && nextKey !== initialBuildKey) {
          showUpdateNotice();
        }
      });
    });
  }

  // 9. Smooth scroll for in-page hash anchors (honors prefers-reduced-motion) & focus target
  function focusHashTarget(target) {
    if (!target) return;
    if (typeof target.hasAttribute === 'function' && !target.hasAttribute('tabindex') && typeof target.setAttribute === 'function') {
      target.setAttribute('tabindex', '-1');
    }
    if (typeof target.focus === 'function') {
      try {
        target.focus({ preventScroll: true });
      } catch (_) {
        try { target.focus(); } catch (_) {}
      }
    }
  }

  document.querySelectorAll('a[href^="#"]').forEach(function (anchor) {
    anchor.addEventListener('click', function (e) {
      const href = typeof this.getAttribute === 'function' ? this.getAttribute('href') : '';
      if (!href || href.length < 2) return;
      let target = null;
      try { target = document.querySelector(href); } catch (_) { target = null; }
      if (target) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
        }
        focusHashTarget(target);
      }
    });
  });

  // 10. Simple Share Actions & QR Modal
  const SHARE_URL = 'https://study-tool-amaes.pages.dev/';
  const shareCopyBtn = document.getElementById('share-copy-link-btn');
  const shareNativeBtn = document.getElementById('share-native-btn');
  const shareQrOpenBtn = document.getElementById('share-qr-open-btn');
  const qrLink = document.getElementById('qr-card-link');
  const qrModal = document.getElementById('qr-modal');
  const qrModalClose = document.getElementById('qr-modal-close');
  const qrModalDismiss = document.getElementById('qr-modal-dismiss-btn');
  const qrModalFullscreen = document.getElementById('qr-modal-fullscreen-btn');
  const qrModalFullscreenText = document.getElementById('qr-modal-fullscreen-text');
  let qrModalTrap = null;

  if (shareCopyBtn) {
    shareCopyBtn.addEventListener('click', function () {
      const markCopied = function () {
        shareCopyBtn.textContent = 'Link Copied';
        setTimeout(function () { shareCopyBtn.textContent = 'Copy Link'; }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(SHARE_URL).then(markCopied).catch(function () {
          const tmp = document.createElement('textarea');
          tmp.value = SHARE_URL;
          tmp.style.position = 'fixed';
          tmp.style.opacity = '0';
          document.body.appendChild(tmp);
          tmp.select();
          try { if (document.execCommand('copy')) markCopied(); } catch (_) {}
          tmp.remove();
        });
      } else {
        const tmp = document.createElement('textarea');
        tmp.value = SHARE_URL;
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        try { if (document.execCommand('copy')) markCopied(); } catch (_) {}
        tmp.remove();
      }
    });
  }

  if (shareNativeBtn && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    shareNativeBtn.hidden = false;
    shareNativeBtn.addEventListener('click', function () {
      navigator.share({
        title: 'AMAES Toolkit',
        text: 'Free AMAOEd & AMAES course answers and study toolkit',
        url: SHARE_URL
      }).catch(function () {});
    });
  }

  function openQrModal(e) {
    if (!qrModal) return;
    e.preventDefault();
    const triggerEl = (e && e.currentTarget) || document.activeElement;
    qrModal.hidden = false;
    if (qrModalTrap) {
      qrModalTrap.release();
      qrModalTrap = null;
    }
    qrModalTrap = trapModalFocus(qrModal, {
      onClose: closeQrModal,
      returnFocusTo: triggerEl,
      initialFocus: qrModalClose || qrModalDismiss
    });
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        qrModal.classList.add('active');
      });
    } else {
      qrModal.classList.add('active');
    }
    document.body.style.overflow = 'hidden';
  }

  function closeQrModal() {
    if (!qrModal) return;
    qrModal.classList.remove('active');
    document.body.style.overflow = '';
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }
    if (qrModalTrap) {
      qrModalTrap.release();
      qrModalTrap = null;
    }
    setTimeout(function () {
      if (!qrModal.classList.contains('active')) qrModal.hidden = true;
    }, 250);
  }

  function toggleFullscreen() {
    if (!qrModal) return;
    if (!document.fullscreenElement) {
      const req = qrModal.requestFullscreen || qrModal.webkitRequestFullscreen;
      if (req) req.call(qrModal).catch(function () {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }
  }

  if (qrLink) qrLink.addEventListener('click', openQrModal);
  if (shareQrOpenBtn) shareQrOpenBtn.addEventListener('click', openQrModal);
  if (qrModalClose) qrModalClose.addEventListener('click', closeQrModal);
  if (qrModalDismiss) qrModalDismiss.addEventListener('click', closeQrModal);
  if (qrModalFullscreen) qrModalFullscreen.addEventListener('click', toggleFullscreen);
  if (qrModal) {
    qrModal.addEventListener('click', function (e) {
      if (e.target === qrModal || e.target.classList.contains('qr-modal-container')) closeQrModal();
    });
  }
  document.addEventListener('fullscreenchange', function () {
    if (qrModalFullscreenText) {
      qrModalFullscreenText.textContent = document.fullscreenElement ? 'Exit Fullscreen' : 'Fullscreen';
    }
  });

  // 11. Deferred cookieless aggregate pageview beacon + hybrid Site Visits refresh & Home 6-month line graph
  try {
    const pvEls = document.querySelectorAll('[data-live-pageviews]');
    const heroLineHost = document.getElementById('heroVisitsLineChart');
    const HERO_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const renderHeroLineChart = function (monthsMap) {
      if (!heroLineHost) return;
      const now = new Date();
      const curY = now.getUTCFullYear();
      const curM = now.getUTCMonth();
      const series = [];
      for (let offset = 5; offset >= 0; offset -= 1) {
        const d = new Date(Date.UTC(curY, curM - offset, 1));
        const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        const rawV = Number(monthsMap && monthsMap[ym] && monthsMap[ym].pageviews);
        const views = Number.isFinite(rawV) && rawV > 0 ? Math.floor(rawV) : 0;
        const mName = HERO_MONTHS[d.getUTCMonth()];
        series.push({
          ym,
          views,
          label: mName,
          fullLabel: `${mName} ${d.getUTCFullYear()}`,
          isCurrent: offset === 0
        });
      }

      const maxVal = series.reduce(function (acc, p) { return Math.max(acc, p.views); }, 0);
      const scaleMax = maxVal > 0 ? maxVal : 10;
      const svgW = 540;
      const svgH = 128;
      const padL = 26;
      const padR = 26;
      const padT = 24;
      const padB = 26;
      const plotW = svgW - padL - padR;
      const plotH = svgH - padT - padB;
      const stepX = plotW / (series.length - 1);
      const baseY = padT + plotH;

      const pts = series.map(function (p, i) {
        const x = padL + stepX * i;
        const y = p.views > 0 ? (baseY - Math.max(4, (p.views / scaleMax) * plotH)) : baseY;
        return { ...p, x, y };
      });

      const linePoints = pts.map(function (p) { return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(' ');
      const areaPath =
        `M ${pts[0].x.toFixed(1)} ${baseY.toFixed(1)} ` +
        pts.map(function (p) { return `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`; }).join(' ') +
        ` L ${pts[pts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} Z`;

      const gridHtml = [0, 0.5, 1].map(function (frac) {
        const gy = (padT + plotH * (1 - frac)).toFixed(1);
        return `<line class="hero-line-grid" x1="${padL}" y1="${gy}" x2="${svgW - padR}" y2="${gy}"></line>`;
      }).join('');

      const nodesHtml = pts.map(function (p) {
        const exact = p.views.toLocaleString('en-US');
        const tip = `${p.fullLabel}: ${exact} visits`;
        const cls = p.isCurrent ? ' is-current' : '';
        return (
          `<g class="hero-line-pt">` +
            `<title>${tip}</title>` +
            `<circle class="hero-line-dot${cls}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.isCurrent ? '4.2' : '3.2'}"></circle>` +
            `<text class="hero-line-val${cls}" x="${p.x.toFixed(1)}" y="${Math.max(13, p.y - 9).toFixed(1)}" text-anchor="middle">${exact}</text>` +
            `<text class="hero-line-lbl${cls}" x="${p.x.toFixed(1)}" y="${svgH - 7}" text-anchor="middle">${p.label}</text>` +
          `</g>`
        );
      }).join('');

      heroLineHost.innerHTML =
        `<svg class="hero-line-svg" viewBox="0 0 ${svgW} ${svgH}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">` +
          `<defs><linearGradient id="heroVisitsAreaGrad" x1="0" y1="0" x2="0" y2="1">` +
            `<stop offset="0%" stop-color="currentColor" stop-opacity="0.22"></stop>` +
            `<stop offset="100%" stop-color="currentColor" stop-opacity="0.01"></stop>` +
          `</linearGradient></defs>` +
          gridHtml +
          `<path class="hero-line-area" d="${areaPath}" fill="url(#heroVisitsAreaGrad)"></path>` +
          `<polyline class="hero-line-stroke" points="${linePoints}" fill="none"></polyline>` +
          nodesHtml +
        `</svg>`;
      heroLineHost.setAttribute(
        'aria-label',
        'Last 6 months site visits: ' + pts.map(function (p) { return `${p.fullLabel} ${p.views.toLocaleString('en-US')}`; }).join(', ')
      );
    };

    let heroMergedMonths = {};
    const mergeHeroMonths = function (incoming) {
      if (!incoming || typeof incoming !== 'object') return heroMergedMonths;
      Object.keys(incoming).forEach(function (ym) {
        const v = Number(incoming[ym] && incoming[ym].pageviews);
        if (!Number.isFinite(v) || v < 0) return;
        const prev = Number(heroMergedMonths[ym] && heroMergedMonths[ym].pageviews) || 0;
        heroMergedMonths[ym] = { pageviews: Math.max(prev, Math.floor(v)) };
      });
      return heroMergedMonths;
    };

    if (heroLineHost) {
      renderHeroLineChart(heroMergedMonths);
      if (typeof fetch === 'function') {
        fetch(resolvePortalPath('data/portal-stats.json'), { cache: 'no-cache', headers: { Accept: 'application/json' } })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (localStats) {
            if (localStats && localStats.months) renderHeroLineChart(mergeHeroMonths(localStats.months));
          })
          .catch(function () {});
      }
    }

    const refreshPageviews = function (bypassCache) {
      if ((pvEls.length === 0 && !heroLineHost) || window.location.protocol === 'file:' || typeof fetch !== 'function') return;
      const applyStats = function (data) {
        if (!data || !data.months || typeof data.months !== 'object') return;
        const merged = mergeHeroMonths(data.months);
        let remoteTotal = 0;
        Object.keys(merged).forEach(function (m) {
          const v = Number(merged[m] && merged[m].pageviews);
          if (Number.isFinite(v) && v > 0) remoteTotal += Math.floor(v);
        });
        pvEls.forEach(function (el) {
          const currentRaw = Number(el.getAttribute('data-raw-pageviews') || 0);
          const best = Math.max(Number.isFinite(currentRaw) ? currentRaw : 0, remoteTotal);
          if (best > currentRaw) {
            const exact = best.toLocaleString('en-US');
            el.setAttribute('data-raw-pageviews', String(best));
            el.setAttribute('title', `${exact} total portal pageviews`);
            el.textContent = exact;
          }
        });
        if (heroLineHost) renderHeroLineChart(merged);
        try { document.dispatchEvent(new CustomEvent('amaes-portal-stats-updated', { detail: data })); } catch (_) {}
      };
      if (!bypassCache) {
        const cachedStats = readPortalCache('amaes_cache_stats_v1', 5 * 60 * 1000);
        if (cachedStats) {
          applyStats(cachedStats);
          return;
        }
      }
      fetch(`${RELAY_BASE_URL}/v1/portal-stats`, {
        cache: bypassCache ? 'no-store' : 'default',
        headers: { Accept: 'application/json' }
      })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) {
          if (!data || !data.months || typeof data.months !== 'object') return;
          writePortalCache('amaes_cache_stats_v1', data);
          applyStats(data);
        })
        .catch(function () {});
    };

    (function () {
      const hasTransport = typeof fetch === 'function' || typeof navigator.sendBeacon === 'function';
      const canBeacon =
        window.location.hostname === 'study-tool-amaes.pages.dev' &&
        !navigator.webdriver &&
        hasTransport;
      const PAGE_MAP = {
        home: 'home', 'courses-index': 'courses', 'programs-index': 'programs',
        'global-search': 'search', community: 'community', requests: 'requests', install: 'install', dashboard: 'dashboard',
        'course-detail': 'course', 'program-detail': 'program'
      };
      const body = document.body;
      const pageType = PAGE_MAP[body ? body.getAttribute('data-page') : ''];
      const subjectCode = (body && body.getAttribute('data-course-code') || '').trim().toUpperCase();
      const programSlug = (body && body.getAttribute('data-program-slug') || '').trim();
      if (!canBeacon || !pageType || (pageType === 'course' && !subjectCode)) {
        if (pvEls.length > 0 && window.location.protocol !== 'file:') {
          if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(function () { refreshPageviews(false); }, { timeout: 1500 });
          else setTimeout(function () { refreshPageviews(false); }, 900);
        }
        return;
      }
      const pvKey = `amaes_pv2:${pageType}:${subjectCode || programSlug || 'root'}`;
      function useLocalPvStore() {
        try { return localStorage.getItem('amaes_storage_consent_v1') !== 'session'; } catch (_) { return true; }
      }
      function readLastPv() {
        let best = 0;
        try { best = Math.max(best, Number(sessionStorage.getItem(pvKey) || 0) || 0); } catch (_) {}
        if (useLocalPvStore()) {
          try { best = Math.max(best, Number(localStorage.getItem(pvKey) || 0) || 0); } catch (_) {}
        }
        return best;
      }
      function saveLastPv(ts) {
        const str = String(ts);
        try { sessionStorage.setItem(pvKey, str); } catch (_) {}
        if (useLocalPvStore()) {
          try { localStorage.setItem(pvKey, str); } catch (_) {}
        }
      }
      const lastPv = readLastPv();
      if (Number.isFinite(lastPv) && lastPv > 0 && Date.now() - lastPv < 1800000) {
        if (pvEls.length > 0) {
          if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(function () { refreshPageviews(false); }, { timeout: 1500 });
          else setTimeout(function () { refreshPageviews(false); }, 900);
        }
        return;
      }
      let sent = false;
      function sendPageview() {
        if (sent) return;
        sent = true;
        const payload = { pageType };
        if (pageType === 'course') payload.subjectCode = subjectCode;
        if (pageType === 'program' && programSlug) payload.programSlug = programSlug;
        const bodyStr = JSON.stringify(payload);
        const endpoint = `${RELAY_BASE_URL}/v1/portal-views`;
        if (typeof fetch === 'function') {
          fetch(endpoint, {
            method: 'POST',
            mode: 'cors',
            credentials: 'omit',
            keepalive: true,
            headers: { 'Content-Type': 'text/plain' },
            body: bodyStr
          })
            .then(function (res) {
              if (res && res.ok) {
                saveLastPv(Date.now());
              }
              if (pvEls.length > 0) refreshPageviews(true);
            })
            .catch(function () {
              if (typeof navigator.sendBeacon === 'function') {
                try {
                  if (navigator.sendBeacon(endpoint, new Blob([bodyStr], { type: 'text/plain' }))) {
                    saveLastPv(Date.now());
                  }
                } catch (_) {}
              }
              if (pvEls.length > 0) refreshPageviews(false);
            });
          return;
        }
        if (typeof navigator.sendBeacon === 'function') {
          if (navigator.sendBeacon(endpoint, new Blob([bodyStr], { type: 'text/plain' }))) {
            saveLastPv(Date.now());
          }
          if (pvEls.length > 0) setTimeout(function () { refreshPageviews(true); }, 650);
        }
      }
      function schedulePageview() {
        if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(sendPageview, { timeout: 1200 });
        else setTimeout(sendPageview, 900);
      }
      if (document.visibilityState === 'prerender') {
        const onVis = function () {
          if (document.visibilityState !== 'prerender') { document.removeEventListener('visibilitychange', onVis); schedulePageview(); }
        };
        document.addEventListener('visibilitychange', onVis);
      } else schedulePageview();
    }());
  } catch (_) {}

  // 12. Home page live Community Activity strip (Most Active Discussions + Top Open Requests)
  try {
    const homeActiveEl = document.getElementById('homeActiveDiscussions');
    const homeReqsEl = document.getElementById('homeTopRequests');
    if ((homeActiveEl || homeReqsEl) && window.location.protocol !== 'file:' && typeof fetch === 'function') {
      const loadHomeCommunity = function () {
        if (typeof fetch !== 'function') return;
        const cachedSummary = readPortalCache('amaes_api_cache:/v1/community/summary', 120 * 1000);
        const summaryPromise = cachedSummary
          ? Promise.resolve(cachedSummary)
          : fetch(`${RELAY_BASE_URL}/v1/community/summary`, { headers: { Accept: 'application/json' } })
              .then(function (r) { return r.ok ? r.json() : null; })
              .then(function (d) {
                if (d) writePortalCache('amaes_api_cache:/v1/community/summary', d);
                return d;
              })
              .catch(function () { return null; });
        Promise.all([
          summaryPromise,
          getManifest()
        ]).then(function (pair) {
          const summary = pair[0];
          const manifest = pair[1];
          if (!summary) return;
          const byCode = Object.create(null);
          if (manifest && Array.isArray(manifest.courses)) {
            manifest.courses.forEach(function (c) {
              if (c && c.code) byCode[String(c.code).toUpperCase()] = c;
            });
          }
          if (homeActiveEl && Array.isArray(summary.mostActiveSubjects) && summary.mostActiveSubjects.length > 0) {
            homeActiveEl.textContent = '';
            summary.mostActiveSubjects.slice(0, 6).forEach(function (item) {
              const meta = byCode[item.subjectCode];
              const a = document.createElement('a');
              a.className = 'metrics-subject-chip';
              a.href = meta && meta.canonicalPath ? (meta.canonicalPath + '#discussion') : ('/courses/?q=' + encodeURIComponent(item.subjectCode));
              const s = document.createElement('strong');
              s.textContent = item.subjectCode;
              const sp = document.createElement('span');
              const cnt = Number(item.commentCount || 0);
              sp.textContent = cnt.toLocaleString('en-US') + (cnt === 1 ? ' comment' : ' comments');
              a.appendChild(s);
              a.appendChild(sp);
              homeActiveEl.appendChild(a);
            });
          }
          if (homeReqsEl && Array.isArray(summary.topRequests) && summary.topRequests.length > 0) {
            homeReqsEl.textContent = '';
            summary.topRequests.slice(0, 6).forEach(function (req) {
              const a = document.createElement('a');
              a.className = 'metrics-subject-chip';
              a.href = '/community#requests';
              const s = document.createElement('strong');
              s.textContent = req.subjectCode;
              const sp = document.createElement('span');
              const up = Number(req.upvotes || 0);
              sp.textContent = up.toLocaleString('en-US') + (up === 1 ? ' upvote' : ' upvotes');
              a.appendChild(s);
              a.appendChild(sp);
              homeReqsEl.appendChild(a);
            });
          }
        });
      };
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(loadHomeCommunity, { timeout: 1500 });
      else setTimeout(loadHomeCommunity, 600);
    }
  } catch (_) {}

  // 13. Non-intrusive ad-blocker / tracking-shield detection + 5-second Soft Gate
  try {
    const adIframes = document.querySelectorAll('.sponsor-banner-frame iframe[data-aa]');
    const pageId = (document.body && document.body.getAttribute('data-page')) || '';
    const skipGatePages = pageId === 'mod' || pageId === 'privacy' || pageId === 'terms' || pageId === 'about' || pageId === 'not-found';
    const isLikelyBot = Boolean(navigator && navigator.webdriver) || /bot|crawl|spider|slurp|lighthouse|pagespeed/i.test((navigator && navigator.userAgent) || '');

    if (adIframes.length > 0 && window.location.protocol !== 'file:' && typeof fetch === 'function') {
      const SOFT_GATE_KEY = 'amaes_adblock_soft_ack_at';
      const SOFT_GATE_TTL_MS = 30 * 60 * 1000;
      const ADBLOCK_SITE_HOST = (window.location && window.location.hostname) || 'study-tool-amaes.pages.dev';

      const ADBLOCK_BROWSER_GUIDES = [
        {
          id: 'chrome',
          category: 'browser',
          label: 'Chrome',
          steps: [
            'Click your ad-blocker extension icon in the Chrome toolbar (or click the puzzle-piece Extensions icon to find it).',
            'Pause or allowlist ' + ADBLOCK_SITE_HOST + ' only — leave blocking active on all other websites.',
            'Reload this page.'
          ]
        },
        {
          id: 'edge',
          category: 'browser',
          label: 'Edge',
          steps: [
            'Click the lock/shield icon at the left of the Edge address bar and turn off Tracking prevention for ' + ADBLOCK_SITE_HOST + ' (if set to Strict).',
            'If you also use an ad-blocker extension, allowlist ' + ADBLOCK_SITE_HOST + ' only in its toolbar popup.',
            'Reload this page.'
          ]
        },
        {
          id: 'brave',
          category: 'browser',
          label: 'Brave',
          steps: [
            'Click the Brave Shields lion icon at the right side of the address bar.',
            'Switch "Shields are UP for this site" to OFF for ' + ADBLOCK_SITE_HOST + ' only.',
            'Brave reloads automatically while keeping Shields active everywhere else.'
          ]
        },
        {
          id: 'opera',
          category: 'browser',
          label: 'Opera',
          steps: [
            'Click the blue shield icon on the right side of the Opera address bar.',
            'Turn off "Block ads" (and "Block trackers" if needed) for ' + ADBLOCK_SITE_HOST + ' only.',
            'Click Reload to refresh this page.'
          ]
        },
        {
          id: 'firefox',
          category: 'browser',
          label: 'Firefox',
          steps: [
            'Click the shield icon at the left of the Firefox address bar and toggle Enhanced Tracking Protection OFF for ' + ADBLOCK_SITE_HOST + '.',
            'If you also run an extension like uBlock Origin or AdGuard, allowlist ' + ADBLOCK_SITE_HOST + ' only.',
            'Reload this page.'
          ]
        },
        {
          id: 'safari',
          category: 'browser',
          label: 'Safari / Orion',
          steps: [
            'Open Website Settings for ' + ADBLOCK_SITE_HOST + ' (click the page menu / AA icon in the address bar).',
            'Turn off Content Blockers for this website only (leaving blockers enabled globally).',
            'Reload this page.'
          ]
        },
        {
          id: 'other',
          category: 'browser',
          label: 'Other Browser',
          steps: [
            'Open your browser\'s built-in site shield or ad-blocker menu while on ' + ADBLOCK_SITE_HOST + '.',
            'Add ' + ADBLOCK_SITE_HOST + ' to the per-site allowlist or pause blocking for this site only.',
            'Reload this page. Do not disable protection globally.'
          ]
        },
        {
          id: 'ublock',
          category: 'extension',
          label: 'uBlock Origin / Lite',
          steps: [
            'Click the uBlock Origin (or uBlock Origin Lite) shield icon in your browser toolbar.',
            'Click the large blue power button (or slide filtering to "No filtering" in Lite) for ' + ADBLOCK_SITE_HOST + ' only.',
            'Click the refresh icon inside uBlock or reload this page.'
          ]
        },
        {
          id: 'adblock',
          category: 'extension',
          label: 'AdBlock / ABP',
          steps: [
            'Click the red AdBlock or Adblock Plus (ABP) icon in your browser toolbar.',
            'Select "Pause on this site" (AdBlock) or toggle "Block ads on this website" OFF (ABP) for ' + ADBLOCK_SITE_HOST + '.',
            'Reload this page. Blocking remains enabled on all other sites.'
          ]
        },
        {
          id: 'adguard',
          category: 'extension',
          label: 'AdGuard',
          steps: [
            'Click the green AdGuard shield icon in your browser toolbar.',
            'Toggle "Protection on this website" OFF for ' + ADBLOCK_SITE_HOST + ' only.',
            'Reload this page.'
          ]
        },
        {
          id: 'privacy-badger',
          category: 'extension',
          label: 'Ghostery / Privacy Badger',
          steps: [
            'Click the Ghostery or Privacy Badger icon in your browser toolbar.',
            'Choose "Trust site" (Ghostery) or "Disable for this site" (Privacy Badger) for ' + ADBLOCK_SITE_HOST + ' only.',
            'Reload this page.'
          ]
        }
      ];

      function detectBrowserGuideKey(rawUa, navObj) {
        const ua = String(rawUa || '');
        const nav = navObj || (typeof navigator !== 'undefined' ? navigator : null);
        if (nav && nav.brave) return 'brave';
        const brands = nav && nav.userAgentData && Array.isArray(nav.userAgentData.brands)
          ? nav.userAgentData.brands.map(function (b) { return String((b && b.brand) || ''); }).join(' ')
          : '';
        if (/\bBrave\b/i.test(brands) || /\bBrave\b/i.test(ua)) return 'brave';
        if (/\bOpera\b/i.test(brands) || /\bOPR\/|\bOpera\b/i.test(ua)) return 'opera';
        if (/\bMicrosoft Edge\b|\bEdge\b/i.test(brands) || /\bEdg(?:A|iOS)?\//i.test(ua)) return 'edge';
        if (/\bFirefox\/|\bFxiOS\//i.test(ua)) return 'firefox';
        if (/\bGoogle Chrome\b/i.test(brands) || (/\b(?:Chrome|CriOS)\//i.test(ua) && !/\b(?:Edg|OPR|SamsungBrowser|DuckDuckGo)\b/i.test(ua))) return 'chrome';
        if (/\bSafari\//i.test(ua) && !/\b(?:Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android)\b/i.test(ua)) return 'safari';
        return 'other';
      }

      const openSoftAdblockGate = function () {
        if (skipGatePages || isLikelyBot || document.getElementById('amaesAdblockGate')) return;
        try {
          const ackAt = Number(sessionStorage.getItem(SOFT_GATE_KEY) || 0);
          if (Number.isFinite(ackAt) && (Date.now() - ackAt) < SOFT_GATE_TTL_MS) return;
        } catch (_) {}

        const backdrop = document.createElement('div');
        backdrop.id = 'amaesAdblockGate';
        backdrop.className = 'adblock-gate-backdrop';
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');
        backdrop.setAttribute('aria-labelledby', 'amaesAdblockGateTitle');

        const card = document.createElement('div');
        card.className = 'adblock-gate-card';

        const kicker = document.createElement('span');
        kicker.className = 'eyebrow';
        kicker.textContent = 'SUPPORT FREE ACCESS';

        const title = document.createElement('h2');
        title.id = 'amaesAdblockGateTitle';
        title.textContent = 'Ad Blocker or Tracking Shield Detected';

        const lead = document.createElement('p');
        lead.textContent = 'AMAES Toolkit is 100% free with zero login and zero popups, supported only by static, tracker-free banner ads (no cookies, no redirects).';

        const steps = document.createElement('p');
        steps.className = 'adblock-gate-steps';
        steps.textContent = 'Allowlist ' + ADBLOCK_SITE_HOST + ' in your ad blocker or browser shield (keep protection active on all other sites), then reload.';

        const helpToggleBtn = document.createElement('button');
        helpToggleBtn.type = 'button';
        helpToggleBtn.className = 'button outline compact-btn adblock-help-toggle';
        helpToggleBtn.setAttribute('aria-expanded', 'false');
        helpToggleBtn.setAttribute('aria-controls', 'amaesAdblockHelpPanel');
        helpToggleBtn.textContent = 'How to unblock';

        const helpPanel = document.createElement('div');
        helpPanel.id = 'amaesAdblockHelpPanel';
        helpPanel.className = 'adblock-help-panel';
        helpPanel.hidden = true;

        const detectedBrowserId = detectBrowserGuideKey((navigator && navigator.userAgent) || '', navigator);
        const browserLabelEl = document.createElement('div');
        browserLabelEl.className = 'adblock-picker-label';
        browserLabelEl.textContent = detectedBrowserId !== 'other'
          ? 'Browser shields (auto-detected)'
          : 'Browser shields';

        const picker = document.createElement('div');
        picker.className = 'adblock-browser-picker';
        picker.setAttribute('role', 'group');
        picker.setAttribute('aria-label', 'Choose your browser for site-only allowlist steps');

        const extLabelEl = document.createElement('div');
        extLabelEl.className = 'adblock-picker-label';
        extLabelEl.textContent = 'Popular ad-blocker extensions';

        const extPicker = document.createElement('div');
        extPicker.className = 'adblock-browser-picker';
        extPicker.setAttribute('role', 'group');
        extPicker.setAttribute('aria-label', 'Choose your ad-blocker extension for site-only allowlist steps');

        const guideList = document.createElement('ol');
        guideList.className = 'adblock-guide-list';

        let activeBrowserId = detectedBrowserId;
        const browserButtons = [];

        function renderBrowserGuide(browserId) {
          let guide = ADBLOCK_BROWSER_GUIDES[6];
          for (let i = 0; i < ADBLOCK_BROWSER_GUIDES.length; i += 1) {
            if (ADBLOCK_BROWSER_GUIDES[i].id === browserId) {
              guide = ADBLOCK_BROWSER_GUIDES[i];
              break;
            }
          }
          activeBrowserId = guide.id;
          browserButtons.forEach(function (btn) {
            const selected = btn.getAttribute('data-browser-guide') === activeBrowserId;
            btn.classList.toggle('active', selected);
            btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
          });
          guideList.textContent = '';
          guide.steps.forEach(function (stepText) {
            const li = document.createElement('li');
            li.textContent = stepText;
            guideList.appendChild(li);
          });
        }

        ADBLOCK_BROWSER_GUIDES.forEach(function (g) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'adblock-browser-btn';
          btn.setAttribute('data-browser-guide', g.id);
          btn.setAttribute('aria-pressed', g.id === activeBrowserId ? 'true' : 'false');
          const isDetected = g.category === 'browser' && g.id === detectedBrowserId && detectedBrowserId !== 'other';
          btn.textContent = isDetected ? (g.label + ' (Detected)') : g.label;
          btn.addEventListener('click', function () {
            renderBrowserGuide(g.id);
          });
          browserButtons.push(btn);
          if (g.category === 'extension') extPicker.appendChild(btn);
          else picker.appendChild(btn);
        });

        const helpCloseBtn = document.createElement('button');
        helpCloseBtn.type = 'button';
        helpCloseBtn.className = 'inline-text-link adblock-help-close';
        helpCloseBtn.textContent = 'Hide instructions';
        helpCloseBtn.addEventListener('click', function () {
          helpPanel.hidden = true;
          helpToggleBtn.setAttribute('aria-expanded', 'false');
          helpToggleBtn.textContent = 'How to unblock';
          helpToggleBtn.focus();
        });

        renderBrowserGuide(activeBrowserId);
        helpPanel.appendChild(browserLabelEl);
        helpPanel.appendChild(picker);
        helpPanel.appendChild(extLabelEl);
        helpPanel.appendChild(extPicker);
        helpPanel.appendChild(guideList);
        helpPanel.appendChild(helpCloseBtn);

        helpToggleBtn.addEventListener('click', function () {
          const willOpen = helpPanel.hidden;
          helpPanel.hidden = !willOpen;
          helpToggleBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
          helpToggleBtn.textContent = willOpen ? 'Hide instructions' : 'How to unblock';
        });

        const actions = document.createElement('div');
        actions.className = 'adblock-gate-actions';

        const reloadBtn = document.createElement('button');
        reloadBtn.type = 'button';
        reloadBtn.className = 'button primary';
        reloadBtn.textContent = "I've Paused It — Reload";
        reloadBtn.addEventListener('click', function () {
          window.location.reload();
        });

        const skipBtn = document.createElement('button');
        skipBtn.type = 'button';
        skipBtn.className = 'button outline adblock-gate-skip';
        skipBtn.disabled = true;
        let adblockTrap = null;
        let timer = null;
        function closeAdblockGate(markAck) {
          if (timer) {
            clearInterval(timer);
            timer = null;
          }
          if (markAck) {
            try { sessionStorage.setItem(SOFT_GATE_KEY, String(Date.now())); } catch (_) {}
          }
          if (adblockTrap) {
            adblockTrap.release();
            adblockTrap = null;
          }
          backdrop.remove();
          document.body.style.overflow = '';
        }

        let remaining = 5;
        skipBtn.textContent = 'Continue anyway (' + remaining + 's)';

        timer = setInterval(function () {
          remaining -= 1;
          if (remaining <= 0) {
            clearInterval(timer);
            timer = null;
            skipBtn.disabled = false;
            skipBtn.textContent = 'Continue anyway';
          } else {
            skipBtn.textContent = 'Continue anyway (' + remaining + 's)';
          }
        }, 1000);

        skipBtn.addEventListener('click', function () {
          if (skipBtn.disabled) return;
          closeAdblockGate(true);
        });

        actions.appendChild(reloadBtn);
        actions.appendChild(skipBtn);
        card.appendChild(kicker);
        card.appendChild(title);
        card.appendChild(lead);
        card.appendChild(steps);
        card.appendChild(helpToggleBtn);
        card.appendChild(helpPanel);
        card.appendChild(actions);
        backdrop.appendChild(card);

        document.body.style.overflow = 'hidden';
        document.body.appendChild(backdrop);
        adblockTrap = trapModalFocus(backdrop, {
          onClose: function () { closeAdblockGate(!skipBtn.disabled); },
          initialFocus: helpToggleBtn
        });
      };

      window.amaesPortal = Object.assign(window.amaesPortal || {}, {
        detectBrowserGuideKey: detectBrowserGuideKey,
        adblockBrowserGuides: ADBLOCK_BROWSER_GUIDES,
        openSoftAdblockGate: openSoftAdblockGate
      });

      const onBlocked = function () {
        adIframes.forEach(function (frame) {
          frame.hidden = true;
        });
        openSoftAdblockGate();
      };

      const checkDomCollapse = function () {
        if (navigator && navigator.onLine === false) return false;
        for (let i = 0; i < adIframes.length; i += 1) {
          const f = adIframes[i];
          if (f.hidden) return true;
          const st = window.getComputedStyle ? window.getComputedStyle(f) : null;
          if ((st && (st.display === 'none' || st.visibility === 'hidden')) || f.offsetHeight === 0) {
            return true;
          }
        }
        return false;
      };

      fetch('https://acceptable.a-ads.com/favicon.ico', { mode: 'no-cors', cache: 'no-store' })
        .then(function () {
          setTimeout(function () {
            if (checkDomCollapse()) onBlocked();
          }, 900);
        })
        .catch(function () {
          if (navigator && navigator.onLine === false) return;
          onBlocked();
        });
    }
  } catch (_) {}

  // 14. Private "Contact Maintainer" Two-Way Ticket Chat (saved in localStorage)
  try {
    const pageIdForContact = (document.body && document.body.getAttribute('data-page')) || '';
    if (pageIdForContact !== 'mod') {
      const TICKETS_STORAGE_KEY = 'amaes_maintainer_tickets_v1';
      const TURNSTILE_SITE_KEY = '0x4AAAAAAG58psp-37RA4wRk';
      const CATEGORY_LABELS = {
        general: 'General Question',
        bug: 'Bug Report',
        wrong_answer: 'Wrong Answer / Key',
        takedown: 'Copyright / Privacy Takedown',
        feedback: 'Feature Suggestion',
        other: 'Other'
      };

      let contactTsPromise = null;
      let contactModalEl = null;
      let contactModalTrap = null;
      let activeTicketId = null;
      let activeModalMode = 'chat'; // 'chat' | 'new' | 'restore'
      let prefillCategory = '';
      let loadedTicketsMap = Object.create(null);
      let activeTsWidgetId = null;
      let activeTsToken = '';

      function arrayBufferToBase64(buf) {
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 8192) {
          const slice = bytes.subarray(i, Math.min(bytes.length, i + 8192));
          for (let j = 0; j < slice.length; j += 1) bin += String.fromCharCode(slice[j]);
        }
        return btoa(bin);
      }

      function base64ToBlob(b64, mimeType) {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
      }

      function inferTicketMime(file) {
        const t = String((file && file.type) || '').toLowerCase();
        if (t) return t;
        const n = String((file && file.name) || '').toLowerCase();
        if (n.endsWith('.pdf')) return 'application/pdf';
        if (n.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        if (n.endsWith('.txt')) return 'text/plain';
        if (n.endsWith('.png')) return 'image/png';
        if (n.endsWith('.webp')) return 'image/webp';
        if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
        return '';
      }

      function prepareTicketFile(file) {
        const ALLOWED = [
          'image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        ];
        const mime = inferTicketMime(file);
        if (ALLOWED.indexOf(mime) === -1) {
          return Promise.reject(new Error('Unsupported file type. Use PNG, JPG, WebP, PDF, DOCX, or TXT.'));
        }
        if (mime.startsWith('image/') && typeof createImageBitmap === 'function') {
          return createImageBitmap(file)
            .then(function (bmp) {
              const maxDim = 1280;
              let w = bmp.width;
              let h = bmp.height;
              if (w > maxDim || h > maxDim) {
                const scale = Math.min(maxDim / w, maxDim / h);
                w = Math.max(1, Math.round(w * scale));
                h = Math.max(1, Math.round(h * scale));
              }
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(bmp, 0, 0, w, h);
              if (bmp.close) bmp.close();
              return new Promise(function (resolve, reject) {
                canvas.toBlob(function (blob) {
                  if (!blob) { reject(new Error('Image optimization failed.')); return; }
                  const outMime = blob.type || 'image/webp';
                  if (blob.size > 1200000) { reject(new Error('Image is still over 1.2 MB after compression.')); return; }
                  blob.arrayBuffer().then(function (ab) {
                    const baseName = String(file.name || 'screenshot').replace(/\.[^.]+$/, '') + (outMime === 'image/webp' ? '.webp' : '.jpg');
                    resolve({ fileName: baseName, mimeType: outMime, sizeBytes: blob.size, dataBase64: arrayBufferToBase64(ab) });
                  }, reject);
                }, 'image/webp', 0.82);
              });
            })
            .catch(function () {
              if (file.size > 1200000) return Promise.reject(new Error('Image exceeds 1.2 MB limit.'));
              return file.arrayBuffer().then(function (ab) {
                return { fileName: file.name || 'image', mimeType: mime, sizeBytes: file.size, dataBase64: arrayBufferToBase64(ab) };
              });
            });
        }
        if (file.size > 1200000) {
          return Promise.reject(new Error('File "' + (file.name || 'attachment') + '" exceeds the 1.2 MB per-file limit.'));
        }
        return file.arrayBuffer().then(function (ab) {
          return { fileName: file.name || 'document', mimeType: mime, sizeBytes: file.size, dataBase64: arrayBufferToBase64(ab) };
        });
      }

      function createAttachmentPicker(errEl) {
        const pendingFiles = [];
        const wrap = document.createElement('div');
        wrap.className = 'contact-attach-wrap';

        const bar = document.createElement('div');
        bar.className = 'contact-attach-bar';
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.multiple = true;
        fileInput.accept = 'image/png,image/jpeg,image/webp,application/pdf,.docx,.txt';
        fileInput.setAttribute('aria-label', 'Attach image or document');
        fileInput.hidden = true;

        const pickBtn = document.createElement('button');
        pickBtn.type = 'button';
        pickBtn.className = 'button outline compact-btn';
        pickBtn.textContent = '+ Attach Image / Document';
        pickBtn.addEventListener('click', function () { fileInput.click(); });

        const hint = document.createElement('span');
        hint.className = 'contact-muted-note';
        hint.textContent = 'Optional · up to 2 files (PNG/JPG/WebP, PDF, DOCX, TXT · max 1.2 MB each)';

        bar.appendChild(fileInput);
        bar.appendChild(pickBtn);
        bar.appendChild(hint);

        const chips = document.createElement('div');
        chips.className = 'contact-attach-chips';

        function renderChips() {
          chips.textContent = '';
          pendingFiles.forEach(function (f, i) {
            const chip = document.createElement('span');
            chip.className = 'contact-attach-chip';
            const lbl = document.createElement('span');
            lbl.textContent = f.fileName + ' (' + Math.max(1, Math.round(f.sizeBytes / 1024)) + ' KB)';
            const rm = document.createElement('button');
            rm.type = 'button';
            rm.className = 'contact-attach-remove';
            rm.textContent = 'Remove';
            rm.addEventListener('click', function () {
              pendingFiles.splice(i, 1);
              renderChips();
            });
            chip.appendChild(lbl);
            chip.appendChild(rm);
            chips.appendChild(chip);
          });
          pickBtn.disabled = pendingFiles.length >= 2;
        }

        fileInput.addEventListener('change', function () {
          const picked = Array.from(fileInput.files || []);
          fileInput.value = '';
          if (picked.length === 0) return;
          if (errEl) errEl.textContent = '';
          const slots = Math.max(0, 2 - pendingFiles.length);
          const toProcess = picked.slice(0, slots);
          if (picked.length > slots && errEl) {
            errEl.textContent = 'Maximum 2 files per message.';
          }
          pickBtn.disabled = true;
          pickBtn.textContent = 'Preparing...';
          Promise.all(toProcess.map(function (f) {
            return prepareTicketFile(f).then(function (prep) {
              const totalNow = pendingFiles.reduce(function (s, x) { return s + x.sizeBytes; }, 0);
              if (totalNow + prep.sizeBytes > 1500000) {
                throw new Error('Total attachments exceed 1.5 MB.');
              }
              pendingFiles.push(prep);
            });
          }))
            .catch(function (err) {
              if (errEl) errEl.textContent = (err && err.message) || 'Could not attach file.';
            })
            .finally(function () {
              pickBtn.textContent = '+ Attach Image / Document';
              renderChips();
            });
        });

        wrap.appendChild(bar);
        wrap.appendChild(chips);

        return {
          el: wrap,
          getAttachments: function () {
            return pendingFiles.map(function (f) {
              return { fileName: f.fileName, mimeType: f.mimeType, dataBase64: f.dataBase64 };
            });
          },
          clear: function () {
            pendingFiles.length = 0;
            renderChips();
          }
        };
      }

      function renderTicketBubbleAttachments(container, ticketId, accessToken, attachments) {
        if (!Array.isArray(attachments) || attachments.length === 0) return;
        const host = document.createElement('div');
        host.className = 'contact-bubble-attachments';
        attachments.forEach(function (att) {
          const item = document.createElement('div');
          item.className = 'contact-bubble-att-item';
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'button outline compact-btn';
          const isImg = String(att.mimeType || '').startsWith('image/');
          btn.textContent = (isImg ? 'View ' : 'Download ') + att.fileName + ' (' + Math.max(1, Math.round((att.sizeBytes || 0) / 1024)) + ' KB)';
          const previewSlot = document.createElement('div');
          btn.addEventListener('click', function () {
            btn.disabled = true;
            fetch(`${RELAY_BASE_URL}/v1/contact/${encodeURIComponent(ticketId)}/files/${encodeURIComponent(att.fileId)}`, {
              method: 'GET',
              cache: 'no-store',
              headers: { Accept: 'application/json', 'X-AMAES-Ticket-Token': accessToken }
            })
              .then(function (r) { return r.ok ? r.json() : null; })
              .then(function (data) {
                if (!data || !data.dataBase64) {
                  previewSlot.textContent = 'File unavailable or expired.';
                  return;
                }
                const blob = base64ToBlob(data.dataBase64, data.mimeType);
                const url = URL.createObjectURL(blob);
                if (isImg) {
                  previewSlot.textContent = '';
                  const img = document.createElement('img');
                  img.src = url;
                  img.alt = data.fileName;
                  img.className = 'contact-att-preview-img';
                  previewSlot.appendChild(img);
                  btn.hidden = true;
                } else {
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = data.fileName || 'document';
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
                }
              })
              .catch(function () { previewSlot.textContent = 'Failed to load attachment.'; })
              .finally(function () { if (btn.isConnected && !btn.hidden) btn.disabled = false; });
          });
          item.appendChild(btn);
          item.appendChild(previewSlot);
          host.appendChild(item);
        });
        container.appendChild(host);
      }

      function readStoredTickets() {
        let raw = null;
        try { raw = localStorage.getItem(TICKETS_STORAGE_KEY); } catch (_) {}
        if (!raw) {
          try { raw = sessionStorage.getItem(TICKETS_STORAGE_KEY); } catch (_) {}
        }
        if (!raw) return [];
        try {
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) return [];
          return parsed.filter(function (t) {
            return t && typeof t.id === 'string' && typeof t.accessToken === 'string' && t.id.startsWith('tk_');
          }).slice(0, 12);
        } catch (_) {
          return [];
        }
      }

      function writeStoredTickets(list) {
        const trimmed = (Array.isArray(list) ? list : []).slice(0, 12);
        const serialized = JSON.stringify(trimmed);
        let savedLocal = false;
        try {
          localStorage.setItem(TICKETS_STORAGE_KEY, serialized);
          savedLocal = true;
        } catch (_) {}
        if (!savedLocal) {
          try { sessionStorage.setItem(TICKETS_STORAGE_KEY, serialized); } catch (_) {}
        }
        updateContactTriggerBadges();
      }

      function upsertStoredTicket(ticketEntry) {
        const list = readStoredTickets().filter(function (t) { return t.id !== ticketEntry.id; });
        list.unshift({
          id: ticketEntry.id,
          accessToken: ticketEntry.accessToken,
          category: ticketEntry.category || 'general',
          status: ticketEntry.status || 'unread',
          lastSender: ticketEntry.lastSender || 'user',
          lastMessageAt: ticketEntry.lastMessageAt || ticketEntry.createdAt || new Date().toISOString(),
          createdAt: ticketEntry.createdAt || new Date().toISOString()
        });
        writeStoredTickets(list);
      }

      function removeStoredTicket(ticketId) {
        const list = readStoredTickets().filter(function (t) { return t.id !== ticketId; });
        writeStoredTickets(list);
      }

      function updateContactTriggerBadges() {
        const list = readStoredTickets();
        const openCount = list.filter(function (t) { return t.status !== 'archived' && t.status !== 'deleted'; }).length;
        const hasReply = list.some(function (t) { return t.status === 'replied' || t.lastSender === 'maintainer'; });
        document.querySelectorAll('footer a[data-open-contact]').forEach(function (a) {
          a.textContent = openCount > 0
            ? ('Contact Maintainer (' + openCount + (hasReply ? ' · Replied' : '') + ')')
            : 'Contact Maintainer';
        });
      }

      function getSavedGuestSession() {
        const now = Date.now();
        const stores = [];
        try { stores.push(sessionStorage); } catch (_) {}
        try { stores.push(localStorage); } catch (_) {}
        for (let i = 0; i < stores.length; i += 1) {
          try {
            const st = stores[i];
            const token = st.getItem('amaes_portal_guest_session') || '';
            const exp = Number(st.getItem('amaes_portal_guest_exp') || 0);
            const nick = st.getItem('amaes_portal_guest_nick') || '';
            if (token && Number.isFinite(exp) && exp > now + 60000) {
              return { sessionToken: token, nickname: nick };
            }
          } catch (_) {}
        }
        let fallbackNick = '';
        try { fallbackNick = localStorage.getItem('amaes_portal_guest_nick') || sessionStorage.getItem('amaes_portal_guest_nick') || ''; } catch (_) {}
        return { sessionToken: '', nickname: fallbackNick };
      }

      function loadContactTurnstile() {
        if (window.turnstile && typeof window.turnstile.render === 'function') {
          return Promise.resolve(window.turnstile);
        }
        if (contactTsPromise) return contactTsPromise;
        contactTsPromise = new Promise(function (resolve, reject) {
          const existing = document.querySelector('script[data-amaes-turnstile]');
          if (existing) {
            existing.addEventListener('load', function () {
              if (window.turnstile) resolve(window.turnstile);
              else { contactTsPromise = null; reject(new Error('Verification widget unavailable')); }
            }, { once: true });
            existing.addEventListener('error', function () {
              contactTsPromise = null;
              reject(new Error('Verification widget failed to load'));
            }, { once: true });
            return;
          }
          const script = document.createElement('script');
          script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
          script.async = true;
          script.defer = true;
          script.setAttribute('data-amaes-turnstile', '1');
          script.onload = function () {
            if (window.turnstile && typeof window.turnstile.render === 'function') resolve(window.turnstile);
            else { contactTsPromise = null; reject(new Error('Verification widget unavailable')); }
          };
          script.onerror = function () {
            contactTsPromise = null;
            reject(new Error('Verification widget failed to load'));
          };
          document.head.appendChild(script);
        });
        return contactTsPromise;
      }

      function formatTicketTime(iso) {
        const ts = Date.parse(iso || '');
        if (!Number.isFinite(ts)) return '';
        const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
        if (diff < 60) return 'Just now';
        if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
        if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
        return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      }

      function clearContactTurnstile() {
        if (activeTsWidgetId !== null && window.turnstile && typeof window.turnstile.remove === 'function') {
          try { window.turnstile.remove(activeTsWidgetId); } catch (_) {}
        }
        activeTsWidgetId = null;
        activeTsToken = '';
      }

      function closeContactModal() {
        clearContactTurnstile();
        if (contactModalTrap) {
          contactModalTrap.release();
          contactModalTrap = null;
        }
        if (contactModalEl) {
          contactModalEl.remove();
          contactModalEl = null;
        }
        if (!document.getElementById('amaesAdblockGate')) {
          document.body.style.overflow = '';
        }
        if (window.location.hash === '#contact-maintainer') {
          try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (_) {}
        }
      }

      function fetchTicketLive(ticketMeta) {
        return fetch(`${RELAY_BASE_URL}/v1/contact/${encodeURIComponent(ticketMeta.id)}`, {
          method: 'GET',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'X-AMAES-Ticket-Token': ticketMeta.accessToken
          }
        }).then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            return { ok: res.ok, status: res.status, data: data };
          });
        });
      }

      function renderContactModalBody() {
        if (!contactModalEl) return;
        const bodyHost = contactModalEl.querySelector('[data-contact-body]');
        const navHost = contactModalEl.querySelector('[data-contact-nav]');
        if (!bodyHost || !navHost) return;

        clearContactTurnstile();
        const stored = readStoredTickets();
        if (activeModalMode === 'chat' && (!activeTicketId || !stored.some(function (t) { return t.id === activeTicketId; }))) {
          if (stored.length > 0) activeTicketId = stored[0].id;
          else activeModalMode = 'new';
        }

        // Top modal navigation strip
        navHost.textContent = '';
        if (stored.length > 0) {
          const ticketSelectLabel = document.createElement('label');
          ticketSelectLabel.className = 'sr-only';
          ticketSelectLabel.setAttribute('for', 'amaesContactTopic');
          ticketSelectLabel.textContent = 'Saved tickets';
          const ticketSelect = document.createElement('select');
          ticketSelect.id = 'amaesContactTopic';
          ticketSelect.className = 'contact-ticket-select';
          ticketSelect.setAttribute('aria-label', 'Saved tickets');
          stored.forEach(function (t) {
            const opt = document.createElement('option');
            opt.value = t.id;
            const stLabel = t.status === 'archived' ? 'Closed' : (t.status === 'replied' ? 'Replied' : 'Open');
            opt.textContent = t.id + ' · ' + (CATEGORY_LABELS[t.category] || 'General') + ' (' + stLabel + ')';
            if (t.id === activeTicketId && activeModalMode === 'chat') opt.selected = true;
            ticketSelect.appendChild(opt);
          });
          ticketSelect.addEventListener('change', function () {
            activeTicketId = ticketSelect.value;
            activeModalMode = 'chat';
            renderContactModalBody();
          });
          navHost.appendChild(ticketSelectLabel);
          navHost.appendChild(ticketSelect);
        }

        const btnGroup = document.createElement('div');
        btnGroup.className = 'contact-nav-btns';
        if (stored.length > 0 && activeModalMode !== 'chat') {
          const backBtn = document.createElement('button');
          backBtn.type = 'button';
          backBtn.className = 'button outline compact-btn';
          backBtn.textContent = 'My Tickets (' + stored.length + ')';
          backBtn.addEventListener('click', function () {
            activeModalMode = 'chat';
            if (!activeTicketId && stored[0]) activeTicketId = stored[0].id;
            renderContactModalBody();
          });
          btnGroup.appendChild(backBtn);
        }
        if (activeModalMode !== 'new') {
          const newBtn = document.createElement('button');
          newBtn.type = 'button';
          newBtn.className = 'button outline compact-btn';
          newBtn.textContent = '+ New Ticket';
          newBtn.addEventListener('click', function () {
            activeModalMode = 'new';
            renderContactModalBody();
          });
          btnGroup.appendChild(newBtn);
        }
        if (activeModalMode !== 'restore') {
          const restoreBtn = document.createElement('button');
          restoreBtn.type = 'button';
          restoreBtn.className = 'button outline compact-btn';
          restoreBtn.textContent = 'Restore Key';
          restoreBtn.addEventListener('click', function () {
            activeModalMode = 'restore';
            renderContactModalBody();
          });
          btnGroup.appendChild(restoreBtn);
        }
        navHost.appendChild(btnGroup);

        bodyHost.textContent = '';

        // MODE A: RESTORE TICKET KEY
        if (activeModalMode === 'restore') {
          const form = document.createElement('form');
          form.className = 'contact-form';
          const info = document.createElement('p');
          info.className = 'contact-muted-note';
          info.textContent = 'Paste a Ticket Key copied from another browser or device (format: tk_...:token) to reopen your private conversation here.';
          const label = document.createElement('label');
          label.className = 'request-field';
          const span = document.createElement('span');
          span.textContent = 'Ticket Key';
          const input = document.createElement('input');
          input.type = 'text';
          input.required = true;
          input.placeholder = 'tk_xxxxxxxxxxxxxx:xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
          input.autocomplete = 'off';
          input.spellcheck = false;
          label.appendChild(span);
          label.appendChild(input);

          const statusMsg = document.createElement('div');
          statusMsg.id = 'amaesContactRestoreMsg';
          statusMsg.className = 'comment-form-msg';
          statusMsg.setAttribute('role', 'alert');

          const foot = document.createElement('div');
          foot.className = 'comment-composer-foot';
          const submitBtn = document.createElement('button');
          submitBtn.type = 'submit';
          submitBtn.className = 'button primary';
          submitBtn.textContent = 'Open Ticket';
          foot.appendChild(submitBtn);

          form.appendChild(info);
          form.appendChild(label);
          form.appendChild(statusMsg);
          form.appendChild(foot);

          input.addEventListener('input', function () {
            input.removeAttribute('aria-invalid');
            input.removeAttribute('aria-describedby');
          });

          form.addEventListener('submit', function (e) {
            e.preventDefault();
            input.removeAttribute('aria-invalid');
            input.removeAttribute('aria-describedby');
            const parts = input.value.trim().split(':');
            if (parts.length !== 2 || !/^tk_[a-f0-9]{10,24}$/.test(parts[0]) || parts[1].length < 24) {
              statusMsg.textContent = 'Enter a valid Ticket Key in the format tk_...:token.';
              input.setAttribute('aria-invalid', 'true');
              input.setAttribute('aria-describedby', 'amaesContactRestoreMsg');
              if (typeof input.focus === 'function') input.focus();
              return;
            }
            submitBtn.disabled = true;
            statusMsg.textContent = 'Verifying ticket...';
            const candidate = { id: parts[0], accessToken: parts[1] };
            fetchTicketLive(candidate)
              .then(function (res) {
                if (!res.ok || !res.data || !res.data.ticket) {
                  statusMsg.textContent = (res.data && res.data.error) || 'Ticket not found or key invalid.';
                  return;
                }
                const tk = res.data.ticket;
                loadedTicketsMap[tk.id] = tk;
                upsertStoredTicket({
                  id: tk.id,
                  accessToken: candidate.accessToken,
                  category: tk.category,
                  status: tk.status,
                  lastSender: tk.lastSender,
                  lastMessageAt: tk.lastMessageAt,
                  createdAt: tk.createdAt
                });
                activeTicketId = tk.id;
                activeModalMode = 'chat';
                renderContactModalBody();
              })
              .catch(function () {
                statusMsg.textContent = 'Network error. Please try again.';
              })
              .finally(function () {
                submitBtn.disabled = false;
              });
          });

          bodyHost.appendChild(form);
          return;
        }

        // MODE B: NEW TICKET FORM
        if (activeModalMode === 'new') {
          const formOpenedAt = Date.now();
          const guestSession = getSavedGuestSession();
          const form = document.createElement('form');
          form.className = 'contact-form';

          const intro = document.createElement('p');
          intro.className = 'contact-muted-note';
          intro.textContent = 'Opens a private support ticket sent directly to the maintainer console. Your ticket is saved automatically in this browser so you can check replies and continue chatting anytime.';
          form.appendChild(intro);

          const row = document.createElement('div');
          row.className = 'contact-form-row';

          const catField = document.createElement('label');
          catField.className = 'request-field';
          const catLbl = document.createElement('span');
          catLbl.textContent = 'Topic';
          const catSel = document.createElement('select');
          Object.keys(CATEGORY_LABELS).forEach(function (k) {
            const o = document.createElement('option');
            o.value = k;
            o.textContent = CATEGORY_LABELS[k];
            if (prefillCategory && prefillCategory === k) o.selected = true;
            catSel.appendChild(o);
          });
          prefillCategory = '';
          catField.appendChild(catLbl);
          catField.appendChild(catSel);

          const nameField = document.createElement('label');
          nameField.className = 'request-field';
          const nameLbl = document.createElement('span');
          nameLbl.textContent = 'Name / Handle (optional)';
          const nameInput = document.createElement('input');
          nameInput.type = 'text';
          nameInput.maxLength = 60;
          nameInput.placeholder = 'Anonymous';
          if (guestSession.nickname) nameInput.value = guestSession.nickname;
          nameField.appendChild(nameLbl);
          nameField.appendChild(nameInput);

          row.appendChild(catField);
          row.appendChild(nameField);
          form.appendChild(row);

          const hintField = document.createElement('label');
          hintField.className = 'request-field';
          const hintLbl = document.createElement('span');
          hintLbl.textContent = 'Email (optional)';
          const hintInput = document.createElement('input');
          hintInput.type = 'email';
          hintInput.maxLength = 120;
          hintInput.autocomplete = 'email';
          hintInput.placeholder = 'Optional email or handle — you can also chat right here in this ticket';
          hintField.appendChild(hintLbl);
          hintField.appendChild(hintInput);
          form.appendChild(hintField);

          const msgField = document.createElement('label');
          msgField.className = 'request-field';
          const msgLbl = document.createElement('span');
          msgLbl.textContent = 'Message';
          const msgArea = document.createElement('textarea');
          msgArea.rows = 4;
          msgArea.maxLength = 1500;
          msgArea.minLength = 10;
          msgArea.required = true;
          msgArea.placeholder = 'Describe your question, bug, wrong answer, or takedown request...';
          const counter = document.createElement('span');
          counter.className = 'contact-char-count';
          counter.textContent = '0 / 1500';
          msgArea.addEventListener('input', function () {
            counter.textContent = msgArea.value.length + ' / 1500';
            msgArea.removeAttribute('aria-invalid');
            msgArea.removeAttribute('aria-describedby');
          });
          hintInput.addEventListener('input', function () {
            hintInput.removeAttribute('aria-invalid');
            hintInput.removeAttribute('aria-describedby');
          });
          msgField.appendChild(msgLbl);
          msgField.appendChild(msgArea);
          msgField.appendChild(counter);
          form.appendChild(msgField);

          const errEl = document.createElement('div');
          errEl.id = 'amaesContactFormMsg';
          errEl.className = 'comment-form-msg';
          errEl.setAttribute('role', 'alert');

          const newAttachPicker = createAttachmentPicker(errEl);
          form.appendChild(newAttachPicker.el);

          // Hidden honeypot
          const hp = document.createElement('input');
          hp.type = 'text';
          hp.name = 'website';
          hp.tabIndex = -1;
          hp.autocomplete = 'off';
          hp.setAttribute('aria-hidden', 'true');
          if ('inert' in hp) hp.inert = true;
          hp.style.display = 'none';
          form.appendChild(hp);

          const disclaimer = document.createElement('p');
          disclaimer.className = 'contact-disclaimer';
          disclaimer.textContent = 'Private to the maintainer — not shown publicly. Attachments are stored privately and auto-purged within 30 days. Do not share passwords.';
          form.appendChild(disclaimer);

          const tsWrap = document.createElement('div');
          tsWrap.className = 'contact-turnstile-wrap';
          function mountContactTurnstile() {
            clearContactTurnstile();
            tsWrap.textContent = '';
            const loadingNote = document.createElement('span');
            loadingNote.className = 'contact-muted-note';
            loadingNote.textContent = 'Loading human check...';
            tsWrap.appendChild(loadingNote);
            loadContactTurnstile()
              .then(function (ts) {
                if (!tsWrap.isConnected) return;
                tsWrap.textContent = '';
                activeTsWidgetId = ts.render(tsWrap, {
                  sitekey: TURNSTILE_SITE_KEY,
                  theme: document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark',
                  appearance: 'always',
                  callback: function (tok) { activeTsToken = tok || ''; },
                  'expired-callback': function () { activeTsToken = ''; },
                  'error-callback': function () { activeTsToken = ''; }
                });
              })
              .catch(function () {
                if (tsWrap.isConnected) {
                  tsWrap.textContent = 'Could not load human check. Disable script blockers or refresh and try again.';
                }
              });
          }
          if (guestSession.sessionToken) {
            const okBadge = document.createElement('span');
            okBadge.className = 'contact-verified-note';
            okBadge.textContent = 'Verified session active — ready to send.';
            tsWrap.appendChild(okBadge);
          } else {
            mountContactTurnstile();
          }
          form.appendChild(tsWrap);
          form.appendChild(errEl);

          const foot = document.createElement('div');
          foot.className = 'comment-composer-foot';
          const sendBtn = document.createElement('button');
          sendBtn.type = 'submit';
          sendBtn.className = 'button primary';
          sendBtn.textContent = 'Create Private Ticket';
          foot.appendChild(sendBtn);
          form.appendChild(foot);

          form.addEventListener('submit', function (e) {
            e.preventDefault();
            errEl.textContent = '';
            msgArea.removeAttribute('aria-invalid');
            msgArea.removeAttribute('aria-describedby');
            hintInput.removeAttribute('aria-invalid');
            hintInput.removeAttribute('aria-describedby');
            const msgVal = msgArea.value.trim();
            if (msgVal.length < 10) {
              errEl.textContent = 'Please enter at least 10 characters.';
              msgArea.setAttribute('aria-invalid', 'true');
              msgArea.setAttribute('aria-describedby', 'amaesContactFormMsg');
              if (typeof msgArea.focus === 'function') msgArea.focus();
              return;
            }
            const emailVal = hintInput.value.trim();
            if (emailVal && !/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,24}$/.test(emailVal)) {
              errEl.textContent = 'Enter a valid email address or leave Email blank.';
              hintInput.setAttribute('aria-invalid', 'true');
              hintInput.setAttribute('aria-describedby', 'amaesContactFormMsg');
              if (typeof hintInput.focus === 'function') hintInput.focus();
              return;
            }
            const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
            const payload = {
              category: catSel.value,
              senderLabel: nameInput.value.trim(),
              email: emailVal,
              pagePath: (window.location.pathname || '/') + (window.location.hash && window.location.hash !== '#contact-maintainer' ? window.location.hash : ''),
              message: msgVal,
              attachments: newAttachPicker.getAttachments(),
              website: hp.value,
              formOpenedAt: formOpenedAt
            };
            if (guestSession.sessionToken) {
              headers['X-AMAES-Guest-Session'] = guestSession.sessionToken;
            } else {
              if (!activeTsToken) {
                errEl.textContent = 'Please complete the human check first.';
                return;
              }
              payload.turnstileToken = activeTsToken;
            }

            sendBtn.disabled = true;
            sendBtn.textContent = 'Sending...';
            fetch(`${RELAY_BASE_URL}/v1/contact`, {
              method: 'POST',
              headers: headers,
              body: JSON.stringify(payload)
            })
              .then(function (res) {
                return res.json().catch(function () { return {}; }).then(function (data) {
                  return { ok: res.ok, status: res.status, data: data };
                });
              })
              .then(function (res) {
                if (!res.ok || !res.data || !res.data.ticket) {
                  if (res.status === 401 && res.data && res.data.requiresVerification && guestSession.sessionToken) {
                    guestSession.sessionToken = '';
                    mountContactTurnstile();
                    errEl.textContent = 'Session expired. Complete the quick human check below and click Create Private Ticket again.';
                    return;
                  }
                  errEl.textContent = (res.data && res.data.error) || 'Could not send message. Please try again.';
                  if (activeTsWidgetId !== null && window.turnstile && window.turnstile.reset) {
                    try { window.turnstile.reset(activeTsWidgetId); } catch (_) {}
                    activeTsToken = '';
                  }
                  return;
                }
                const tk = res.data.ticket;
                loadedTicketsMap[tk.id] = tk;
                upsertStoredTicket({
                  id: tk.id,
                  accessToken: tk.accessToken,
                  category: tk.category,
                  status: tk.status,
                  lastSender: tk.lastSender,
                  lastMessageAt: tk.lastMessageAt,
                  createdAt: tk.createdAt
                });
                activeTicketId = tk.id;
                activeModalMode = 'chat';
                renderContactModalBody();
              })
              .catch(function () {
                errEl.textContent = 'Network error. Please try again.';
              })
              .finally(function () {
                sendBtn.disabled = false;
                sendBtn.textContent = 'Create Private Ticket';
              });
          });

          bodyHost.appendChild(form);
          return;
        }

        // MODE C: ACTIVE TICKET CHAT VIEW
        const meta = stored.find(function (t) { return t.id === activeTicketId; }) || stored[0];
        if (!meta) {
          activeModalMode = 'new';
          renderContactModalBody();
          return;
        }

        const headerBar = document.createElement('div');
        headerBar.className = 'contact-chat-meta';

        const metaLeft = document.createElement('div');
        metaLeft.className = 'contact-chat-meta-left';
        const idTag = document.createElement('code');
        idTag.textContent = meta.id;
        const catTag = document.createElement('span');
        catTag.className = 'qa-badge';
        catTag.textContent = CATEGORY_LABELS[meta.category] || 'General';
        const statusTag = document.createElement('span');
        statusTag.className = 'comment-guest-tag';
        metaLeft.appendChild(idTag);
        metaLeft.appendChild(catTag);
        metaLeft.appendChild(statusTag);

        const metaActions = document.createElement('div');
        metaActions.className = 'contact-chat-meta-actions';
        const refreshBtn = document.createElement('button');
        refreshBtn.type = 'button';
        refreshBtn.className = 'button outline compact-btn';
        refreshBtn.textContent = 'Refresh';
        const copyKeyBtn = document.createElement('button');
        copyKeyBtn.type = 'button';
        copyKeyBtn.className = 'button outline compact-btn';
        copyKeyBtn.textContent = 'Copy Key';
        copyKeyBtn.title = 'Copy backup key to reopen this ticket on another browser or device';
        copyKeyBtn.addEventListener('click', function () {
          const fullKey = meta.id + ':' + meta.accessToken;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(fullKey).then(function () {
              copyKeyBtn.textContent = 'Key Copied';
              setTimeout(function () { if (copyKeyBtn.isConnected) copyKeyBtn.textContent = 'Copy Key'; }, 2000);
            }).catch(function () {});
          }
        });
        metaActions.appendChild(refreshBtn);
        metaActions.appendChild(copyKeyBtn);

        headerBar.appendChild(metaLeft);
        headerBar.appendChild(metaActions);
        bodyHost.appendChild(headerBar);

        const feedEl = document.createElement('div');
        feedEl.className = 'contact-chat-feed';
        bodyHost.appendChild(feedEl);

        const replyHost = document.createElement('div');
        replyHost.className = 'contact-reply-host';
        bodyHost.appendChild(replyHost);

        function paintTicketConversation(tk) {
          if (!feedEl.isConnected) return;
          const stText = tk.status === 'archived'
            ? 'Closed'
            : (tk.status === 'replied' ? 'Maintainer Replied' : 'Open · Waiting for Reply');
          statusTag.textContent = stText;
          statusTag.className = 'comment-guest-tag' + (tk.status === 'replied' ? ' is-maintainer' : '');

          upsertStoredTicket({
            id: tk.id,
            accessToken: meta.accessToken,
            category: tk.category,
            status: tk.status,
            lastSender: tk.lastSender,
            lastMessageAt: tk.lastMessageAt,
            createdAt: tk.createdAt
          });

          feedEl.textContent = '';
          const msgs = Array.isArray(tk.messages) ? tk.messages : [];
          msgs.forEach(function (m) {
            const isMaint = m.senderRole === 'maintainer';
            const bubble = document.createElement('div');
            bubble.className = 'contact-bubble ' + (isMaint ? 'is-maintainer' : 'is-user');

            const bHead = document.createElement('div');
            bHead.className = 'contact-bubble-head';
            const who = document.createElement('strong');
            who.textContent = isMaint ? 'AMAES Maintainer' : (m.senderLabel || 'You');
            const time = document.createElement('span');
            time.textContent = formatTicketTime(m.createdAt);
            bHead.appendChild(who);
            bHead.appendChild(time);

            const bBody = document.createElement('div');
            bBody.className = 'contact-bubble-body';
            bBody.textContent = m.body || '';

            bubble.appendChild(bHead);
            bubble.appendChild(bBody);
            if (Array.isArray(m.attachments) && m.attachments.length > 0) {
              renderTicketBubbleAttachments(bubble, tk.id, meta.accessToken, m.attachments);
            }
            feedEl.appendChild(bubble);
          });
          feedEl.scrollTop = feedEl.scrollHeight;

          replyHost.textContent = '';
          if (tk.status === 'archived') {
            const closedBox = document.createElement('div');
            closedBox.className = 'contact-closed-banner';
            closedBox.textContent = 'This ticket has been closed by the maintainer. Start a new ticket if you need further help.';
            replyHost.appendChild(closedBox);
            return;
          }

          const replyForm = document.createElement('form');
          replyForm.className = 'contact-reply-form';
          const rInputId = 'contactReplyInput_' + String(tk.id || 'ticket').replace(/[^a-zA-Z0-9_-]/g, '');
          const rLabel = document.createElement('label');
          rLabel.className = 'sr-only';
          rLabel.setAttribute('for', rInputId);
          rLabel.textContent = 'Follow-up reply message';
          const rInput = document.createElement('textarea');
          rInput.id = rInputId;
          rInput.rows = 2;
          rInput.maxLength = 1500;
          rInput.placeholder = 'Write a follow-up message...';
          rInput.setAttribute('aria-label', 'Follow-up reply message');
          const rErrId = 'amaesContactReplyMsg_' + String(tk.id || 'ticket').replace(/[^a-zA-Z0-9_-]/g, '');
          const rErr = document.createElement('div');
          rErr.id = rErrId;
          rErr.className = 'comment-form-msg';
          rErr.setAttribute('role', 'alert');
          const replyAttachPicker = createAttachmentPicker(rErr);
          const rFoot = document.createElement('div');
          rFoot.className = 'contact-reply-foot';
          const rNote = document.createElement('span');
          rNote.className = 'contact-muted-note';
          rNote.textContent = 'Saved in this browser. Copy Key to access on another device.';
          const rBtn = document.createElement('button');
          rBtn.type = 'submit';
          rBtn.className = 'button primary compact-btn';
          rBtn.textContent = 'Send Reply';
          rFoot.appendChild(rNote);
          rFoot.appendChild(rBtn);
          replyForm.appendChild(rLabel);
          replyForm.appendChild(rInput);
          replyForm.appendChild(replyAttachPicker.el);
          replyForm.appendChild(rErr);
          replyForm.appendChild(rFoot);

          rInput.addEventListener('input', function () {
            rInput.removeAttribute('aria-invalid');
            rInput.removeAttribute('aria-describedby');
          });

          replyForm.addEventListener('submit', function (e) {
            e.preventDefault();
            rErr.textContent = '';
            rInput.removeAttribute('aria-invalid');
            rInput.removeAttribute('aria-describedby');
            const val = rInput.value.trim();
            const replyAtts = replyAttachPicker.getAttachments();
            if (val.length < 2 && replyAtts.length === 0) {
              rErr.textContent = 'Enter a message or attach a file before sending.';
              rInput.setAttribute('aria-invalid', 'true');
              rInput.setAttribute('aria-describedby', rErrId);
              if (typeof rInput.focus === 'function') rInput.focus();
              return;
            }
            rBtn.disabled = true;
            rBtn.textContent = 'Sending...';
            fetch(`${RELAY_BASE_URL}/v1/contact/${encodeURIComponent(tk.id)}/reply`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-AMAES-Ticket-Token': meta.accessToken
              },
              body: JSON.stringify({ message: val, attachments: replyAtts })
            })
              .then(function (res) {
                return res.json().catch(function () { return {}; }).then(function (data) {
                  return { ok: res.ok, status: res.status, data: data };
                });
              })
              .then(function (res) {
                if (!res.ok || !res.data || !res.data.reply) {
                  rErr.textContent = (res.data && res.data.error) || 'Failed to send reply.';
                  return;
                }
                tk.messages = (tk.messages || []).concat([res.data.reply]);
                tk.status = res.data.status || 'unread';
                tk.lastSender = 'user';
                tk.lastMessageAt = res.data.reply.createdAt;
                loadedTicketsMap[tk.id] = tk;
                rInput.value = '';
                paintTicketConversation(tk);
              })
              .catch(function () {
                rErr.textContent = 'Network error. Please try again.';
              })
              .finally(function () {
                rBtn.disabled = false;
                rBtn.textContent = 'Send Reply';
              });
          });

          replyHost.appendChild(replyForm);
        }

        function syncTicket() {
          refreshBtn.disabled = true;
          if (!loadedTicketsMap[meta.id]) {
            feedEl.textContent = '';
            const loading = document.createElement('div');
            loading.className = 'contact-muted-note';
            loading.textContent = 'Loading ticket conversation...';
            feedEl.appendChild(loading);
          }
          fetchTicketLive(meta)
            .then(function (res) {
              if (!res.ok || !res.data || !res.data.ticket) {
                if (res.status === 404) {
                  feedEl.textContent = '';
                  const gone = document.createElement('div');
                  gone.className = 'contact-closed-banner';
                  gone.textContent = 'This ticket is no longer available (it may have been deleted).';
                  const removeBtn = document.createElement('button');
                  removeBtn.type = 'button';
                  removeBtn.className = 'button outline compact-btn';
                  removeBtn.style.marginTop = '8px';
                  removeBtn.textContent = 'Remove from browser';
                  removeBtn.addEventListener('click', function () {
                    removeStoredTicket(meta.id);
                    delete loadedTicketsMap[meta.id];
                    activeTicketId = null;
                    renderContactModalBody();
                  });
                  feedEl.appendChild(gone);
                  feedEl.appendChild(removeBtn);
                }
                return;
              }
              loadedTicketsMap[meta.id] = res.data.ticket;
              paintTicketConversation(res.data.ticket);
            })
            .catch(function () {
              if (!loadedTicketsMap[meta.id] && feedEl.isConnected) {
                feedEl.textContent = 'Could not reach server. Click Refresh to retry.';
              }
            })
            .finally(function () {
              if (refreshBtn.isConnected) refreshBtn.disabled = false;
            });
        }

        refreshBtn.addEventListener('click', syncTicket);
        if (loadedTicketsMap[meta.id]) {
          paintTicketConversation(loadedTicketsMap[meta.id]);
        }
        syncTicket();
      }

      function openContactModal(requestedCategory) {
        if (window.location.protocol === 'file:') return;
        if (contactModalEl) return;

        const stored = readStoredTickets();
        if (requestedCategory && CATEGORY_LABELS[requestedCategory]) {
          prefillCategory = requestedCategory;
          activeModalMode = 'new';
        } else if (stored.length > 0) {
          activeTicketId = activeTicketId || stored[0].id;
          activeModalMode = 'chat';
        } else {
          activeModalMode = 'new';
        }

        const backdrop = document.createElement('div');
        backdrop.id = 'amaesContactModal';
        backdrop.className = 'contact-modal-backdrop';
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');
        backdrop.setAttribute('aria-labelledby', 'amaesContactModalTitle');

        const card = document.createElement('div');
        card.className = 'contact-modal-card';

        const head = document.createElement('div');
        head.className = 'contact-modal-head';
        const titleWrap = document.createElement('div');
        const kicker = document.createElement('span');
        kicker.className = 'eyebrow';
        kicker.textContent = 'PRIVATE SUPPORT TICKET';
        const h2 = document.createElement('h2');
        h2.id = 'amaesContactModalTitle';
        h2.textContent = 'Contact Maintainer';
        titleWrap.appendChild(kicker);
        titleWrap.appendChild(h2);

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'button outline compact-btn';
        closeBtn.textContent = 'Close';
        closeBtn.addEventListener('click', closeContactModal);

        head.appendChild(titleWrap);
        head.appendChild(closeBtn);

        const navHost = document.createElement('div');
        navHost.className = 'contact-modal-nav';
        navHost.setAttribute('data-contact-nav', '1');

        const bodyHost = document.createElement('div');
        bodyHost.className = 'contact-modal-body';
        bodyHost.setAttribute('data-contact-body', '1');

        card.appendChild(head);
        card.appendChild(navHost);
        card.appendChild(bodyHost);
        backdrop.appendChild(card);

        backdrop.addEventListener('click', function (e) {
          if (e.target === backdrop) closeContactModal();
        });

        contactModalEl = backdrop;
        document.body.style.overflow = 'hidden';
        document.body.appendChild(backdrop);
        contactModalTrap = trapModalFocus(backdrop, {
          onClose: closeContactModal,
          initialFocus: closeBtn
        });
        renderContactModalBody();
      }

      document.addEventListener('click', function (e) {
        const trigger = e.target && e.target.closest ? e.target.closest('[data-open-contact]') : null;
        if (!trigger) return;
        e.preventDefault();
        const cat = trigger.getAttribute('data-open-contact') || '';
        openContactModal(cat);
      });

      updateContactTriggerBadges();
      if (window.location.hash === '#contact-maintainer') {
        openContactModal();
      }
    }
  } catch (_) {}

  // 15. Accessibility Skip-to-Content link + Back-to-Top button + Global Quick-Search (Ctrl+K / /)
  try {
    const pageIdUx = (document.body && document.body.getAttribute('data-page')) || '';

    // 15a. Skip-to-content link for keyboard navigation
    const mainEl = document.querySelector('main');
    if (mainEl && !document.querySelector('.skip-to-content')) {
      if (!mainEl.id) mainEl.id = 'main-content';
      if (typeof mainEl.hasAttribute === 'function' && !mainEl.hasAttribute('tabindex')) mainEl.setAttribute('tabindex', '-1');
      const skip = document.createElement('a');
      skip.className = 'skip-to-content';
      skip.href = '#' + mainEl.id;
      skip.textContent = 'Skip to content';
      skip.addEventListener('click', function (e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (typeof mainEl.scrollIntoView === 'function') {
          mainEl.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
        }
        focusHashTarget(mainEl);
      });
      document.body.insertBefore(skip, document.body.firstChild);
    }

    // 15b. Back-to-Top button on long public pages (skip if page already provides #backToTopBtn)
    if (pageIdUx !== 'mod' && pageIdUx !== 'not-found' && !document.getElementById('backToTopBtn')) {
      const topBtn = document.createElement('button');
      topBtn.type = 'button';
      topBtn.className = 'back-to-top-btn';
      topBtn.setAttribute('aria-label', 'Back to top');
      topBtn.textContent = 'Top';
      topBtn.hidden = true;
      topBtn.addEventListener('click', function () {
        const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      });
      document.body.appendChild(topBtn);

      let bttVisible = false;
      const syncBackToTop = function () {
        const show = window.scrollY > 520;
        if (show !== bttVisible) {
          bttVisible = show;
          topBtn.hidden = !show;
        }
      };
      window.addEventListener('scroll', syncBackToTop, { passive: true });
      syncBackToTop();
    }

    // 15c. Global Quick-Search Command Palette (Ctrl+K / Cmd+K / /)
    if (pageIdUx !== 'mod') {
      const STATIC_ITEMS = [
        { type: 'Page', title: 'Home', subtitle: 'AMAES Toolkit overview', href: '/' },
        { type: 'Page', title: 'Courses Directory', subtitle: 'Browse all 134 college courses', href: '/courses/' },
        { type: 'Page', title: 'Academic Programs', subtitle: 'BSCS, BSIT, Engineering, Business, GE, PE & SHS', href: '/programs/' },
        { type: 'Page', title: 'Search All Questions', subtitle: 'Full-text question & answer search', href: '/search' },
        { type: 'Page', title: 'Forum & Requests', subtitle: 'Student discussions and subject requests', href: '/community' },
        { type: 'Page', title: 'Contribute Answers', subtitle: 'Upload graded Moodle reviews or notes', href: '/community#contribute' },
        { type: 'Page', title: 'Get Browser Extension', subtitle: 'Install AMAES Toolkit for Chrome, Edge, or Firefox', href: '/install' },
        { type: 'Page', title: 'Dashboard', subtitle: 'Archive coverage and live community stats', href: '/dashboard' },
        { type: 'Page', title: 'Changelog & Status', subtitle: 'Web portal & extension release notes + live status', href: '/changelog' },
        { type: 'Page', title: 'About & Contact', subtitle: 'Project info, verification tiers, and takedowns', href: '/about' },
        { type: 'Page', title: 'Privacy Policy', subtitle: 'Zero accounts, retention, and static ads', href: '/privacy' },
        { type: 'Page', title: 'Terms of Use', subtitle: 'Educational reference and takedown policy', href: '/terms' },
        { type: 'Program', title: 'Computer Science (BSCS)', subtitle: 'Academic program track', href: '/programs/computer-science' },
        { type: 'Program', title: 'Information Technology (BSIT)', subtitle: 'Academic program track', href: '/programs/information-technology' },
        { type: 'Program', title: 'Engineering & Computer Engineering', subtitle: 'Academic program track', href: '/programs/engineering' },
        { type: 'Program', title: 'Business & Accountancy', subtitle: 'Academic program track', href: '/programs/business-and-accountancy' },
        { type: 'Program', title: 'General Education & Arts', subtitle: 'Academic program track', href: '/programs/arts-and-sciences' },
        { type: 'Program', title: 'PE & NSTP', subtitle: 'Academic program track', href: '/programs/pe-and-nstp' },
        { type: 'Program', title: 'Senior High School (SHS)', subtitle: 'Grade 11 & 12 Academic and TVL strands', href: '/programs/senior-high-school' }
      ];

      let qsCoursesCache = null;
      let qsCoursesPromise = null;
      let qsBackdrop = null;
      let qsTrap = null;
      let qsActiveIdx = 0;
      let qsResults = [];

      function loadQuickSearchCourses() {
        if (qsCoursesCache) return Promise.resolve(qsCoursesCache);
        if (qsCoursesPromise) return qsCoursesPromise;
        qsCoursesPromise = getManifest()
          .then(function (data) {
            const list = [];
            if (data && Array.isArray(data.courses)) {
              data.courses.forEach(function (c) {
                if (!c || !c.code || !c.canonicalPath) return;
                const v = Number(c.verifiedCount || 0);
                const t = Number(c.totalCount || 0);
                list.push({
                  type: 'Course',
                  code: String(c.code),
                  title: String(c.code) + ' — ' + String(c.title || c.code),
                  subtitle: v.toLocaleString('en-US') + ' verified · ' + t.toLocaleString('en-US') + ' total',
                  href: c.canonicalPath,
                  haystack: (String(c.code) + ' ' + String(c.title || '')).toLowerCase()
                });
              });
            }
            qsCoursesCache = list;
            return list;
          })
          .catch(function () {
            qsCoursesPromise = null;
            return [];
          });
        return qsCoursesPromise;
      }

      function closeQuickSearch() {
        if (qsTrap) {
          qsTrap.release();
          qsTrap = null;
        }
        if (qsBackdrop) {
          qsBackdrop.remove();
          qsBackdrop = null;
        }
        if (!document.getElementById('amaesAdblockGate') && !document.getElementById('amaesContactModal')) {
          document.body.style.overflow = '';
        }
      }

      function openQuickSearch() {
        if (qsBackdrop) return;
        const backdrop = document.createElement('div');
        backdrop.id = 'amaesQuickSearch';
        backdrop.className = 'quick-search-backdrop';
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');
        backdrop.setAttribute('aria-label', 'Quick search');

        const panel = document.createElement('div');
        panel.className = 'quick-search-card';

        const head = document.createElement('div');
        head.className = 'quick-search-input-row';
        const inputLabel = document.createElement('label');
        inputLabel.className = 'sr-only';
        inputLabel.setAttribute('for', 'amaesQuickSearchInput');
        inputLabel.textContent = 'Quick search courses, programs, and questions';
        const input = document.createElement('input');
        input.id = 'amaesQuickSearchInput';
        input.type = 'search';
        input.className = 'quick-search-input';
        input.placeholder = 'Jump to a course code, program, or search questions...';
        input.setAttribute('aria-label', 'Quick search courses, programs, and questions');
        input.autocomplete = 'off';
        input.spellcheck = false;
        const escHint = document.createElement('kbd');
        escHint.className = 'quick-search-kbd';
        escHint.textContent = 'ESC';
        head.appendChild(inputLabel);
        head.appendChild(input);
        head.appendChild(escHint);

        const listEl = document.createElement('div');
        listEl.className = 'quick-search-list';
        listEl.setAttribute('role', 'listbox');

        const foot = document.createElement('div');
        foot.className = 'quick-search-foot';
        foot.textContent = 'Up/Down to move · Enter to open · Press / or Ctrl+K anywhere';

        panel.appendChild(head);
        panel.appendChild(listEl);
        panel.appendChild(foot);
        backdrop.appendChild(panel);

        function paintResults(qRaw) {
          const q = String(qRaw || '').trim();
          const ql = q.toLowerCase();
          const out = [];

          if (q.length >= 2) {
            out.push({
              type: 'Search',
              title: 'Search all questions for "' + q + '"',
              subtitle: 'Open full-text question & answer search',
              href: '/search?q=' + encodeURIComponent(q)
            });
          }

          const courses = qsCoursesCache || [];
          if (ql) {
            const exact = [];
            const partial = [];
            for (let i = 0; i < courses.length; i += 1) {
              const c = courses[i];
              if (c.code.toLowerCase().startsWith(ql)) exact.push(c);
              else if (c.haystack.indexOf(ql) !== -1) partial.push(c);
            }
            exact.concat(partial).slice(0, 8).forEach(function (c) { out.push(c); });
            STATIC_ITEMS.forEach(function (st) {
              if ((st.title + ' ' + st.subtitle).toLowerCase().indexOf(ql) !== -1) out.push(st);
            });
          } else {
            STATIC_ITEMS.slice(0, 8).forEach(function (st) { out.push(st); });
          }

          qsResults = out.slice(0, 12);
          qsActiveIdx = 0;
          listEl.textContent = '';

          if (qsResults.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'quick-search-empty';
            empty.textContent = 'No matching courses or pages.';
            listEl.appendChild(empty);
            return;
          }

          const frag = document.createDocumentFragment();
          qsResults.forEach(function (item, idx) {
            const a = document.createElement('a');
            a.className = 'quick-search-item' + (idx === 0 ? ' is-active' : '');
            a.href = item.href;
            a.setAttribute('role', 'option');
            a.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');

            const badge = document.createElement('span');
            badge.className = 'quick-search-type';
            badge.textContent = item.type;

            const textWrap = document.createElement('div');
            textWrap.className = 'quick-search-text';
            const titleEl = document.createElement('strong');
            titleEl.textContent = item.title;
            const subEl = document.createElement('span');
            subEl.textContent = item.subtitle;
            textWrap.appendChild(titleEl);
            textWrap.appendChild(subEl);

            a.appendChild(badge);
            a.appendChild(textWrap);
            a.addEventListener('mouseenter', function () {
              qsActiveIdx = idx;
              syncActiveRow();
            });
            a.addEventListener('click', function () {
              closeQuickSearch();
            });
            frag.appendChild(a);
          });
          listEl.appendChild(frag);
        }

        function syncActiveRow() {
          const rows = listEl.querySelectorAll('.quick-search-item');
          rows.forEach(function (r, idx) {
            const active = idx === qsActiveIdx;
            r.classList.toggle('is-active', active);
            r.setAttribute('aria-selected', active ? 'true' : 'false');
            if (active && r.scrollIntoView) r.scrollIntoView({ block: 'nearest' });
          });
        }

        input.addEventListener('input', function () {
          paintResults(input.value);
        });

        input.addEventListener('keydown', function (e) {
          if (e.key === 'Escape') {
            e.preventDefault();
            closeQuickSearch();
            return;
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (qsResults.length > 0) {
              qsActiveIdx = (qsActiveIdx + 1) % qsResults.length;
              syncActiveRow();
            }
            return;
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (qsResults.length > 0) {
              qsActiveIdx = (qsActiveIdx - 1 + qsResults.length) % qsResults.length;
              syncActiveRow();
            }
            return;
          }
          if (e.key === 'Enter' && qsResults[qsActiveIdx]) {
            e.preventDefault();
            const dest = qsResults[qsActiveIdx].href;
            closeQuickSearch();
            window.location.href = dest;
          }
        });

        backdrop.addEventListener('click', function (e) {
          if (e.target === backdrop) closeQuickSearch();
        });

        qsBackdrop = backdrop;
        document.body.style.overflow = 'hidden';
        document.body.appendChild(backdrop);
        paintResults('');
        qsTrap = trapModalFocus(backdrop, {
          onClose: closeQuickSearch,
          initialFocus: input
        });
        loadQuickSearchCourses().then(function () {
          if (qsBackdrop && input.isConnected) paintResults(input.value);
        });
      }

      document.addEventListener('keydown', function (e) {
        const otherModalOpen = activeModalStack.some(function (entry) {
          return entry && entry.modalEl !== qsBackdrop;
        });
        if (otherModalOpen || document.getElementById('amaesContactModal') || document.getElementById('amaesAdblockGate')) return;
        const k = String(e.key || '').toLowerCase();
        if ((e.ctrlKey || e.metaKey) && k === 'k') {
          e.preventDefault();
          if (qsBackdrop) closeQuickSearch();
          else openQuickSearch();
          return;
        }
        if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const tag = (e.target && e.target.tagName || '').toLowerCase();
          const editable = tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable);
          if (!editable && !qsBackdrop) {
            e.preventDefault();
            openQuickSearch();
          }
        }
      });
    }

    // 15d. 1-Click Print / PDF button + localStorage Saved Courses bookmarks
    const printBtn = document.getElementById('printCourseBtn');
    if (printBtn) {
      printBtn.addEventListener('click', function () {
        window.print();
      });
    }

    const SAVED_COURSES_KEY = 'amaes_saved_courses_v1';
    function readSavedCourses() {
      try {
        const raw = localStorage.getItem(SAVED_COURSES_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(function (c) {
          return c && typeof c.code === 'string' && typeof c.href === 'string' && c.href.startsWith('/');
        }).slice(0, 20);
      } catch (_) {
        return [];
      }
    }

    function writeSavedCourses(list) {
      try {
        localStorage.setItem(SAVED_COURSES_KEY, JSON.stringify((list || []).slice(0, 20)));
      } catch (_) {}
    }

    const saveBtn = document.getElementById('saveCourseBtn');
    if (saveBtn) {
      const code = (saveBtn.getAttribute('data-course-code') || '').trim().toUpperCase();
      const title = (saveBtn.getAttribute('data-course-title') || code).trim();
      const href = (saveBtn.getAttribute('data-course-href') || window.location.pathname || '').trim();

      function syncSaveBtn() {
        const saved = readSavedCourses().some(function (c) { return c.code === code; });
        saveBtn.textContent = saved ? 'Saved' : 'Save Course';
        saveBtn.classList.toggle('is-saved', saved);
        saveBtn.setAttribute('aria-pressed', saved ? 'true' : 'false');
      }

      saveBtn.addEventListener('click', function () {
        const list = readSavedCourses();
        const exists = list.some(function (c) { return c.code === code; });
        const next = exists
          ? list.filter(function (c) { return c.code !== code; })
          : [{ code: code, title: title, href: href }].concat(list);
        writeSavedCourses(next);
        syncSaveBtn();
      });
      syncSaveBtn();
    }

    const savedStrip = document.getElementById('savedCoursesSection');
    if (savedStrip) {
      function renderSavedCoursesStrip() {
        const list = readSavedCourses();
        savedStrip.textContent = '';
        if (list.length === 0) {
          savedStrip.hidden = true;
          return;
        }
        savedStrip.hidden = false;

        const head = document.createElement('div');
        head.className = 'saved-courses-head';
        const label = document.createElement('strong');
        label.textContent = 'Saved Courses (' + list.length + ')';
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'saved-courses-clear';
        clearBtn.textContent = 'Clear all';
        clearBtn.addEventListener('click', function () {
          writeSavedCourses([]);
          renderSavedCoursesStrip();
        });
        head.appendChild(label);
        head.appendChild(clearBtn);

        const chips = document.createElement('div');
        chips.className = 'saved-courses-chips';
        list.forEach(function (item) {
          const pill = document.createElement('div');
          pill.className = 'saved-course-pill';
          const link = document.createElement('a');
          link.href = item.href;
          const strong = document.createElement('strong');
          strong.textContent = item.code;
          const span = document.createElement('span');
          span.textContent = item.title && item.title !== item.code ? item.title : 'Open course';
          link.appendChild(strong);
          link.appendChild(span);

          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'saved-course-rm';
          rm.setAttribute('aria-label', 'Remove ' + item.code);
          rm.textContent = 'x';
          rm.addEventListener('click', function () {
            writeSavedCourses(readSavedCourses().filter(function (c) { return c.code !== item.code; }));
            renderSavedCoursesStrip();
          });

          pill.appendChild(link);
          pill.appendChild(rm);
          chips.appendChild(pill);
        });

        savedStrip.appendChild(head);
        savedStrip.appendChild(chips);
      }
      renderSavedCoursesStrip();
    }
  } catch (_) {}

  // 16. Live Site Rating, Turnstile Helper & Optional Share-and-Rate Modal (Issue #12)
  try {
    const shareRatePageId = (document.body && document.body.getAttribute('data-page')) || '';
    const SHARE_RATE_DISMISS_KEY = 'amaes_share_rate_dismissed_at';
    const SITE_RATED_KEY = 'amaes_site_rated_v1';
    const SHARE_RATE_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
    const SHARE_RATE_DELAY_MS = 30 * 1000;
    const DEFAULT_TURNSTILE_SITE_KEY = '0x4AAAAAAG58psp-37RA4wRk';
    const isShareRateBot = Boolean(navigator && navigator.webdriver) || /bot|crawl|spider|slurp|lighthouse|pagespeed/i.test((navigator && navigator.userAgent) || '');

    let sharedTurnstilePromise = null;
    let sharedTurnstileSiteKeyPromise = null;
    let sharedRatingsSummaryPromise = null;

    function loadTurnstileScript() {
      if (window.turnstile && typeof window.turnstile.render === 'function') {
        return Promise.resolve(window.turnstile);
      }
      if (sharedTurnstilePromise) return sharedTurnstilePromise;
      sharedTurnstilePromise = new Promise(function (resolve, reject) {
        const existing = document.querySelector('script[data-amaes-turnstile]');
        if (existing) {
          existing.addEventListener('load', function () {
            if (window.turnstile && typeof window.turnstile.render === 'function') resolve(window.turnstile);
            else { sharedTurnstilePromise = null; reject(new Error('Verification widget unavailable')); }
          }, { once: true });
          existing.addEventListener('error', function () {
            sharedTurnstilePromise = null;
            reject(new Error('Verification widget failed to load'));
          }, { once: true });
          return;
        }
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.setAttribute('data-amaes-turnstile', '1');
        script.onload = function () {
          if (window.turnstile && typeof window.turnstile.render === 'function') resolve(window.turnstile);
          else { sharedTurnstilePromise = null; reject(new Error('Verification widget unavailable')); }
        };
        script.onerror = function () {
          sharedTurnstilePromise = null;
          reject(new Error('Verification widget failed to load'));
        };
        if (document.head) document.head.appendChild(script);
        else document.body.appendChild(script);
      });
      return sharedTurnstilePromise;
    }

    function getTurnstileSiteKey() {
      if (sharedTurnstileSiteKeyPromise) return sharedTurnstileSiteKeyPromise;
      sharedTurnstileSiteKeyPromise = getRelayConfig(false)
        .then(function (cfg) {
          const key = cfg && typeof cfg.turnstileSiteKey === 'string' ? cfg.turnstileSiteKey.trim() : '';
          return key || DEFAULT_TURNSTILE_SITE_KEY;
        })
        .catch(function () { return DEFAULT_TURNSTILE_SITE_KEY; });
      return sharedTurnstileSiteKeyPromise;
    }

    function getRatingsSummary(forceRefresh) {
      if (!forceRefresh) {
        const cached = readPortalCache('amaes_cache_ratings_v1', 10 * 60 * 1000);
        if (cached) return Promise.resolve(cached);
        if (sharedRatingsSummaryPromise) return sharedRatingsSummaryPromise;
      }
      if (window.location.protocol === 'file:' || typeof fetch !== 'function') {
        return Promise.resolve(null);
      }
      sharedRatingsSummaryPromise = fetch(`${RELAY_BASE_URL}/v1/portal/ratings-summary`, {
        headers: { Accept: 'application/json' }
      })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (d) writePortalCache('amaes_cache_ratings_v1', d);
          return d;
        })
        .catch(function () {
          sharedRatingsSummaryPromise = null;
          return null;
        });
      return sharedRatingsSummaryPromise;
    }

    function renderHeroRatingsPanel(siteRating) {
      const host = document.getElementById('heroRatingsPanel');
      if (!host) return;
      const count = Number((siteRating && siteRating.count) || 0);
      const avg = siteRating && typeof siteRating.average === 'number' && Number.isFinite(siteRating.average)
        ? siteRating.average
        : null;
      const breakdown = (siteRating && siteRating.breakdown && typeof siteRating.breakdown === 'object')
        ? siteRating.breakdown
        : {};
      const filledStars = avg !== null ? Math.round(avg) : 0;

      host.textContent = '';

      const summaryCol = document.createElement('div');
      summaryCol.className = 'hero-ratings-summary';

      const scoreEl = document.createElement('div');
      scoreEl.className = 'hero-ratings-score';
      scoreEl.textContent = count > 0 && avg !== null ? (avg.toFixed(1) + ' / 5') : 'No ratings yet';

      const starsRow = document.createElement('div');
      starsRow.className = 'hero-ratings-stars';
      starsRow.setAttribute('role', 'group');
      starsRow.setAttribute('aria-label', 'Click a star to rate AMAES Toolkit');
      const starBtns = [];
      let heroHover = 0;

      function syncHeroStars() {
        const lit = heroHover > 0 ? heroHover : filledStars;
        starBtns.forEach(function (btn, idx) {
          btn.classList.toggle('is-filled', (idx + 1) <= lit);
        });
      }

      for (let i = 1; i <= 5; i += 1) {
        (function (starVal) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'hero-ratings-star-btn' + (starVal <= filledStars ? ' is-filled' : '');
          btn.setAttribute('data-hero-star', String(starVal));
          btn.setAttribute('aria-label', 'Rate ' + starVal + (starVal === 1 ? ' star' : ' stars'));
          if (typeof document.createElementNS === 'function') {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 0 24 24');
            svg.setAttribute('aria-hidden', 'true');
            svg.setAttribute('class', 'hero-ratings-star');
            const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
            poly.setAttribute('points', '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2');
            svg.appendChild(poly);
            btn.appendChild(svg);
          }
          btn.addEventListener('mouseenter', function () {
            heroHover = starVal;
            syncHeroStars();
          });
          btn.addEventListener('click', function () {
            openShareRateModal('rate', starVal);
          });
          starBtns.push(btn);
          starsRow.appendChild(btn);
        }(i));
      }
      starsRow.addEventListener('mouseleave', function () {
        heroHover = 0;
        syncHeroStars();
      });

      const countEl = document.createElement('div');
      countEl.className = 'hero-ratings-count';
      countEl.textContent = count > 0
        ? (count.toLocaleString('en-US') + (count === 1 ? ' student rating' : ' student ratings'))
        : 'Be the first to rate this site';

      const ctas = document.createElement('div');
      ctas.className = 'hero-ratings-ctas';
      const rateBtn = document.createElement('button');
      rateBtn.type = 'button';
      rateBtn.className = 'button outline compact-btn';
      rateBtn.setAttribute('data-open-share-rate', 'rate');
      rateBtn.textContent = 'Rate Site';
      const revLink = document.createElement('a');
      revLink.className = 'button outline compact-btn';
      revLink.href = resolvePortalPath('community') + '?channel=REVIEWS#siteForumSection';
      revLink.textContent = 'Reviews';
      ctas.appendChild(rateBtn);
      ctas.appendChild(revLink);

      summaryCol.appendChild(scoreEl);
      summaryCol.appendChild(starsRow);
      summaryCol.appendChild(countEl);
      summaryCol.appendChild(ctas);

      const barsCol = document.createElement('div');
      barsCol.className = 'hero-ratings-bars';
      for (let star = 5; star >= 1; star -= 1) {
        const starCount = Math.max(0, Number(breakdown[star] || breakdown[String(star)] || 0));
        const pct = count > 0 ? Math.round((starCount / count) * 100) : 0;
        const row = document.createElement('div');
        row.className = 'hero-rating-bar-row';
        const lbl = document.createElement('span');
        lbl.className = 'hero-rating-bar-lbl';
        lbl.textContent = star + '/5';
        const track = document.createElement('div');
        track.className = 'hero-rating-bar-track';
        const fill = document.createElement('div');
        fill.className = 'hero-rating-bar-fill';
        fill.style.width = pct + '%';
        track.appendChild(fill);
        const val = document.createElement('span');
        val.className = 'hero-rating-bar-val';
        val.textContent = starCount.toLocaleString('en-US');
        row.appendChild(lbl);
        row.appendChild(track);
        row.appendChild(val);
        barsCol.appendChild(row);
      }

      host.appendChild(summaryCol);
      host.appendChild(barsCol);
    }

    const HERO_PULSE_AUTO_MIN_RATINGS = 100;
    let heroPulseActive = 'visits';
    let heroPulseUserLocked = false;
    let heroPulsePaused = false;
    let heroPulseAutoEnabled = false;
    let heroPulseTimer = null;

    function setHeroPulseView(view, isManual) {
      const card = document.getElementById('heroPulseCard');
      const visitsPanel = document.getElementById('heroVisitsLineChart');
      const ratingsPanel = document.getElementById('heroRatingsPanel');
      const kicker = document.getElementById('heroPulseKicker');
      if (!card || !visitsPanel || !ratingsPanel) return;
      heroPulseActive = view === 'ratings' ? 'ratings' : 'visits';
      if (isManual) heroPulseUserLocked = true;
      visitsPanel.hidden = heroPulseActive !== 'visits';
      ratingsPanel.hidden = heroPulseActive !== 'ratings';
      if (kicker) {
        kicker.textContent = heroPulseActive === 'ratings'
          ? 'COMMUNITY RATING · LIVE FEEDBACK'
          : 'SITE VISITS · 6-MONTH TREND';
      }
      card.querySelectorAll('[data-hero-pulse-tab]').forEach(function (btn) {
        const on = btn.getAttribute('data-hero-pulse-tab') === heroPulseActive;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }

    (function initHeroPulseCard() {
      const card = document.getElementById('heroPulseCard');
      if (!card) return;
      renderHeroRatingsPanel(null);
      const pulseTabsEl = document.getElementById('heroPulseTabs') || (typeof card.querySelector === 'function' ? card.querySelector('.hero-pulse-tabs') : null);
      if (pulseTabsEl) {
        if (typeof pulseTabsEl.querySelectorAll === 'function') {
          pulseTabsEl.querySelectorAll('[data-hero-pulse-tab]').forEach(function (btn) {
            const view = btn.getAttribute('data-hero-pulse-tab') === 'ratings' ? 'ratings' : 'visits';
            btn.setAttribute('aria-controls', view === 'ratings' ? 'heroRatingsPanel' : 'heroVisitsLineChart');
          });
        }
        bindTablistKeyboard(pulseTabsEl, '[data-hero-pulse-tab]');
      }
      card.addEventListener('click', function (ev) {
        const tab = ev.target && ev.target.closest ? ev.target.closest('[data-hero-pulse-tab]') : null;
        if (!tab) return;
        setHeroPulseView(tab.getAttribute('data-hero-pulse-tab') || 'visits', true);
      });
      card.addEventListener('mouseenter', function () { heroPulsePaused = true; });
      card.addEventListener('mouseleave', function () { heroPulsePaused = false; });
      card.addEventListener('focusin', function () { heroPulsePaused = true; });
      card.addEventListener('focusout', function () { heroPulsePaused = false; });

      const prefersReducedMotion = typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!prefersReducedMotion && typeof setInterval === 'function') {
        heroPulseTimer = setInterval(function () {
          if (!heroPulseAutoEnabled || heroPulseUserLocked || heroPulsePaused || document.hidden) return;
          setHeroPulseView(heroPulseActive === 'visits' ? 'ratings' : 'visits', false);
        }, 7000);
      }
    }());

    function applySiteRatingUi(siteRating) {
      if (!siteRating || typeof siteRating !== 'object') return;
      const count = Number(siteRating.count || 0);
      const avg = typeof siteRating.average === 'number' && Number.isFinite(siteRating.average) ? siteRating.average : null;
      const mainEls = document.querySelectorAll('[data-live-site-rating]');
      const subEls = document.querySelectorAll('[data-live-site-rating-sub]');
      const pillEls = document.querySelectorAll('[data-live-site-rating-pill]');
      if (count > 0 && avg !== null) {
        const avgStr = avg.toFixed(1) + ' / 5';
        const countLabel = count.toLocaleString('en-US') + (count === 1 ? ' rating' : ' ratings');
        mainEls.forEach(function (el) { el.textContent = avgStr; });
        subEls.forEach(function (el) { el.textContent = countLabel; });
        pillEls.forEach(function (el) {
          el.textContent = avgStr + ' (' + countLabel + ')';
          el.hidden = false;
        });
      }
      renderHeroRatingsPanel(siteRating);
      if (count >= HERO_PULSE_AUTO_MIN_RATINGS) {
        heroPulseAutoEnabled = true;
        if (!heroPulseUserLocked) {
          setHeroPulseView('ratings', false);
        }
      }
    }

    function getSavedSiteRating() {
      try {
        const val = localStorage.getItem(SITE_RATED_KEY);
        return /^[1-5]$/.test(String(val || '')) ? Number(val) : null;
      } catch (_) {
        return null;
      }
    }

    function markSiteRated(score) {
      try {
        localStorage.setItem(SITE_RATED_KEY, String(score));
      } catch (_) {}
      markShareRateDismissed();
    }

    function isShareRateCoolingDown(nowMs) {
      if (getSavedSiteRating() !== null) return true;
      const now = typeof nowMs === 'number' ? nowMs : Date.now();
      try {
        const dismissedAt = Number(localStorage.getItem(SHARE_RATE_DISMISS_KEY) || 0);
        if (Number.isFinite(dismissedAt) && dismissedAt > 0 && (now - dismissedAt) < SHARE_RATE_COOLDOWN_MS) {
          return true;
        }
      } catch (_) {}
      return false;
    }

    function markShareRateDismissed(nowMs) {
      const now = typeof nowMs === 'number' ? nowMs : Date.now();
      try {
        localStorage.setItem(SHARE_RATE_DISMISS_KEY, String(now));
      } catch (_) {}
    }

    function hasBlockingOverlayOpen() {
      const qr = document.getElementById('qr-modal');
      return Boolean(
        document.getElementById('amaesShareRateModal') ||
        document.getElementById('amaesSitePromptBar') ||
        document.getElementById('amaesStorageNotice') ||
        document.getElementById('amaesAdblockGate') ||
        document.getElementById('amaesContactModal') ||
        document.getElementById('amaesQuickSearch') ||
        document.getElementById('quickSearchBackdrop') ||
        document.getElementById('amaesMediaLightbox') ||
        document.getElementById('share-qr-modal') ||
        (qr && !qr.hidden)
      );
    }

    function canTriggerShareRatePrompt(nowMs) {
      if (shareRatePageId !== 'home') return false;
      if (window.location.protocol === 'file:') return false;
      if (isShareRateBot) return false;
      if (getSavedSiteRating() !== null) return false;
      if (isShareRateCoolingDown(nowMs)) return false;
      if (hasBlockingOverlayOpen()) return false;
      return true;
    }

    function closeSitePromptBar() {
      const bar = document.getElementById('amaesSitePromptBar');
      if (bar) bar.remove();
    }

    function openSitePromptBar() {
      if (!document || typeof document.createElement !== 'function' || !document.body) return null;
      if (getSavedSiteRating() !== null) return null;
      if (hasBlockingOverlayOpen()) return null;

      const bar = document.createElement('aside');
      bar.id = 'amaesSitePromptBar';
      bar.className = 'course-usefulness-card is-floating site-prompt-bar';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', 'Share or rate AMAES Toolkit');

      const top = document.createElement('div');
      top.className = 'course-usefulness-top';

      const copy = document.createElement('div');
      copy.className = 'course-usefulness-copy';
      const promptTitle = document.createElement('strong');
      promptTitle.textContent = 'Finding AMAES Toolkit useful?';
      copy.appendChild(promptTitle);

      const actions = document.createElement('div');
      actions.className = 'course-usefulness-actions';

      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'button primary compact-btn';
      shareBtn.textContent = 'Share';
      shareBtn.addEventListener('click', function () {
        markShareRateDismissed();
        bar.remove();
        if (navigator && typeof navigator.share === 'function') {
          navigator.share({
            title: 'AMAES Toolkit',
            text: 'Free AMAOEd / AMAES Moodle course answer archive and study toolkit:',
            url: 'https://study-tool-amaes.pages.dev/'
          }).catch(function () {
            openShareRateModal('share');
          });
          return;
        }
        openShareRateModal('share');
      });

      const rateBtn = document.createElement('button');
      rateBtn.type = 'button';
      rateBtn.className = 'button outline compact-btn';
      rateBtn.textContent = 'Rate';
      rateBtn.addEventListener('click', function () {
        bar.remove();
        openShareRateModal('rate');
      });

      const reviewLink = document.createElement('a');
      reviewLink.className = 'button outline compact-btn';
      reviewLink.href = resolvePortalPath('community') + '?channel=REVIEWS#siteForumSection';
      reviewLink.textContent = 'Review';
      reviewLink.addEventListener('click', function () {
        markShareRateDismissed();
      });

      const dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'course-usefulness-dismiss';
      dismissBtn.setAttribute('aria-label', 'Dismiss site prompt');
      dismissBtn.textContent = 'x';
      dismissBtn.addEventListener('click', function () {
        markShareRateDismissed();
        bar.remove();
      });

      actions.appendChild(shareBtn);
      actions.appendChild(rateBtn);
      actions.appendChild(reviewLink);
      actions.appendChild(dismissBtn);

      top.appendChild(copy);
      top.appendChild(actions);
      bar.appendChild(top);
      document.body.appendChild(bar);
      return bar;
    }

    let activeShareRateTrap = null;

    function openShareRateModal(initialView, preselectScore) {
      if (!document || typeof document.createElement !== 'function' || !document.body) return null;
      closeSitePromptBar();
      const existingModal = document.getElementById('amaesShareRateModal');
      if (existingModal) {
        if (typeof preselectScore === 'number' && preselectScore >= 1 && preselectScore <= 5) {
          if (activeShareRateTrap) {
            activeShareRateTrap.release();
            activeShareRateTrap = null;
          }
          existingModal.remove();
        } else {
          return null;
        }
      }

      const prevActive = document.activeElement;
      const backdrop = document.createElement('div');
      backdrop.id = 'amaesShareRateModal';
      backdrop.className = 'share-rate-backdrop';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.setAttribute('aria-labelledby', 'amaesShareRateTitle');

      const card = document.createElement('div');
      card.className = 'share-rate-card';

      const head = document.createElement('div');
      head.className = 'share-rate-head';

      const title = document.createElement('h2');
      title.id = 'amaesShareRateTitle';
      title.textContent = 'Did you like AMAES Toolkit?';

      const xBtn = document.createElement('button');
      xBtn.type = 'button';
      xBtn.className = 'button outline compact-btn share-rate-close';
      xBtn.setAttribute('aria-label', 'Close share and rating prompt');
      xBtn.textContent = 'Close';

      head.appendChild(title);
      head.appendChild(xBtn);

      const lead = document.createElement('p');
      lead.className = 'share-rate-lead';
      lead.textContent = 'Share it with classmates, leave a quick star rating, or post a review in the forum.';

      const promptActions = document.createElement('div');
      promptActions.className = 'share-rate-actions';

      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'button primary';
      shareBtn.textContent = (navigator && typeof navigator.share === 'function') ? 'Share (iOS / Android)' : 'Share';

      const rateBtn = document.createElement('button');
      rateBtn.type = 'button';
      rateBtn.className = 'button outline';
      rateBtn.textContent = 'Rate the site';

      const forumLink = document.createElement('a');
      forumLink.className = 'button outline';
      forumLink.href = resolvePortalPath('community') + '?channel=REVIEWS#siteForumSection';
      forumLink.textContent = 'Reviews Forum';

      const laterBtn = document.createElement('button');
      laterBtn.type = 'button';
      laterBtn.className = 'button outline';
      laterBtn.textContent = 'Not now';

      promptActions.appendChild(shareBtn);
      promptActions.appendChild(rateBtn);
      promptActions.appendChild(forumLink);
      promptActions.appendChild(laterBtn);

      // Inline accessible 1-5 star rating form with Turnstile spam protection
      const rateForm = document.createElement('form');
      rateForm.className = 'share-rate-form';
      rateForm.hidden = true;

      const starsGroup = document.createElement('div');
      starsGroup.className = 'share-rate-stars';
      starsGroup.setAttribute('role', 'radiogroup');
      starsGroup.setAttribute('aria-label', 'Site rating from 1 to 5 stars');

      let selectedScore = 0;
      let rateTsToken = '';
      let rateTsWidgetId = null;
      let rateTsMounted = false;
      const starButtons = [];

      const tsWrap = document.createElement('div');
      tsWrap.className = 'share-rate-turnstile';
      tsWrap.hidden = true;

      let tsHideTimer = null;

      function syncSubmitDisabled() {
        const needsTs = rateTsMounted && !rateTsToken;
        submitBtn.disabled = selectedScore < 1 || selectedScore > 5 || needsTs;
      }

      function mountRateTurnstile() {
        if (rateTsMounted || window.location.protocol === 'file:' || !document.head) return;
        tsWrap.hidden = false;
        Promise.all([getTurnstileSiteKey(), loadTurnstileScript()])
          .then(function (pair) {
            if (!backdrop.isConnected) return;
            const siteKey = pair[0];
            const ts = pair[1];
            if (!siteKey || !ts || typeof ts.render !== 'function') return;
            rateTsMounted = true;
            syncSubmitDisabled();
            const theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
            rateTsWidgetId = ts.render(tsWrap, {
              sitekey: siteKey,
              theme: theme,
              appearance: 'always',
              callback: function (token) {
                rateTsToken = String(token || '');
                syncSubmitDisabled();
                if (tsHideTimer) clearTimeout(tsHideTimer);
                tsHideTimer = setTimeout(function () {
                  if (rateTsToken && backdrop.isConnected) {
                    tsWrap.hidden = true;
                  }
                }, 700);
              },
              'expired-callback': function () {
                if (tsHideTimer) clearTimeout(tsHideTimer);
                rateTsToken = '';
                tsWrap.hidden = false;
                syncSubmitDisabled();
              },
              'error-callback': function () {
                if (tsHideTimer) clearTimeout(tsHideTimer);
                rateTsToken = '';
                tsWrap.hidden = false;
                syncSubmitDisabled();
              }
            });
          })
          .catch(function () {});
      }

      let hoverScore = 0;
      function updateStarVisuals() {
        const litUpTo = hoverScore > 0 ? hoverScore : selectedScore;
        starButtons.forEach(function (btn, idx) {
          const scoreVal = idx + 1;
          const isChecked = scoreVal === selectedScore;
          btn.setAttribute('aria-checked', isChecked ? 'true' : 'false');
          btn.classList.toggle('is-selected', scoreVal <= selectedScore);
          btn.classList.toggle('is-lit', scoreVal <= litUpTo);
          btn.setAttribute('tabindex', (selectedScore === 0 ? idx === 0 : isChecked) ? '0' : '-1');
        });
      }

      function setSelectedScore(val) {
        selectedScore = val;
        updateStarVisuals();
        if (feedbackWrap) {
          const isValid = val >= 1 && val <= 5;
          feedbackWrap.hidden = !isValid;
          if (isValid) {
            if (val <= 3) {
              feedbackLabel.textContent = 'What could we improve? (optional)';
              feedbackInput.placeholder = 'Missing a course, wrong answer, layout issue, or suggestion...';
            } else {
              feedbackLabel.textContent = 'What did you like most? (optional)';
              feedbackInput.placeholder = 'Quick note or feedback about AMAES Toolkit...';
            }
          }
        }
        if (val >= 1 && val <= 5 && !rateTsToken) {
          mountRateTurnstile();
        }
        syncSubmitDisabled();
      }

      starsGroup.addEventListener('mouseleave', function () {
        hoverScore = 0;
        updateStarVisuals();
      });

      function createStarSvg() {
        if (typeof document.createElementNS === 'function') {
          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('viewBox', '0 0 24 24');
          svg.setAttribute('width', '22');
          svg.setAttribute('height', '22');
          svg.setAttribute('aria-hidden', 'true');
          svg.setAttribute('class', 'share-rate-star-svg');
          const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
          poly.setAttribute('points', '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2');
          svg.appendChild(poly);
          return svg;
        }
        const span = document.createElement('span');
        span.setAttribute('aria-hidden', 'true');
        span.className = 'share-rate-star-svg';
        return span;
      }

      for (let s = 1; s <= 5; s += 1) {
        (function (scoreVal) {
          const starBtn = document.createElement('button');
          starBtn.type = 'button';
          starBtn.className = 'share-rate-star-btn';
          starBtn.setAttribute('role', 'radio');
          starBtn.setAttribute('aria-checked', 'false');
          starBtn.setAttribute('aria-label', scoreVal + (scoreVal === 1 ? ' star' : ' stars'));
          starBtn.setAttribute('data-star-value', String(scoreVal));
          starBtn.setAttribute('tabindex', scoreVal === 1 ? '0' : '-1');
          starBtn.appendChild(createStarSvg());
          starBtn.addEventListener('mouseenter', function () {
            hoverScore = scoreVal;
            updateStarVisuals();
          });
          starBtn.addEventListener('click', function () {
            setSelectedScore(scoreVal);
          });
          starBtn.addEventListener('keydown', function (ev) {
            if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') {
              ev.preventDefault();
              const next = Math.min(5, (selectedScore || scoreVal) + 1);
              setSelectedScore(next);
              starButtons[next - 1].focus();
            } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
              ev.preventDefault();
              const prev = Math.max(1, (selectedScore || scoreVal) - 1);
              setSelectedScore(prev);
              starButtons[prev - 1].focus();
            }
          });
          starButtons.push(starBtn);
          starsGroup.appendChild(starBtn);
        }(s));
      }

      const feedbackWrap = document.createElement('div');
      feedbackWrap.className = 'share-rate-feedback-wrap';
      feedbackWrap.hidden = true;
      const feedbackLabel = document.createElement('label');
      feedbackLabel.className = 'share-rate-feedback-label';
      feedbackLabel.setAttribute('for', 'amaesSiteRatingFeedback');
      feedbackLabel.textContent = 'What could we improve? (optional)';
      const feedbackInput = document.createElement('textarea');
      feedbackInput.id = 'amaesSiteRatingFeedback';
      feedbackInput.className = 'share-rate-feedback';
      feedbackInput.rows = 2;
      feedbackInput.maxLength = 300;
      feedbackInput.placeholder = 'Missing a course, wrong answer, layout issue, or suggestion...';
      feedbackWrap.appendChild(feedbackLabel);
      feedbackWrap.appendChild(feedbackInput);

      const statusEl = document.createElement('p');
      statusEl.className = 'share-rate-status';
      statusEl.setAttribute('role', 'status');
      statusEl.setAttribute('aria-live', 'polite');
      statusEl.hidden = true;

      const formActions = document.createElement('div');
      formActions.className = 'share-rate-actions';

      const submitBtn = document.createElement('button');
      submitBtn.type = 'submit';
      submitBtn.className = 'button primary';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Submit rating';

      const cancelRateBtn = document.createElement('button');
      cancelRateBtn.type = 'button';
      cancelRateBtn.className = 'button outline';
      cancelRateBtn.textContent = 'Cancel';

      formActions.appendChild(submitBtn);
      formActions.appendChild(cancelRateBtn);
      rateForm.appendChild(starsGroup);
      rateForm.appendChild(feedbackWrap);
      rateForm.appendChild(tsWrap);
      rateForm.appendChild(statusEl);
      rateForm.appendChild(formActions);

      function closeModal(persistDismiss) {
        if (persistDismiss !== false) markShareRateDismissed();
        if (rateTsWidgetId !== null && window.turnstile && typeof window.turnstile.remove === 'function') {
          try { window.turnstile.remove(rateTsWidgetId); } catch (_) {}
        }
        if (activeShareRateTrap) {
          activeShareRateTrap.release();
          activeShareRateTrap = null;
        }
        backdrop.remove();
        if (prevActive && typeof prevActive.focus === 'function') {
          try { prevActive.focus(); } catch (_) {}
        }
      }

      // Inline Share panel (for desktop browsers without native navigator.share, or direct share mode)
      const sharePanel = document.createElement('div');
      sharePanel.className = 'share-rate-share-panel';
      sharePanel.hidden = true;

      const shareUrlValue = 'https://study-tool-amaes.pages.dev/';
      const shareCopyText = 'AMAES Toolkit — Free AMAOEd / AMAES Moodle course answer archive: ' + shareUrlValue;

      const shareUrlBox = document.createElement('div');
      shareUrlBox.className = 'share-modal-url-row';
      const shareCodeEl = document.createElement('code');
      shareCodeEl.textContent = 'study-tool-amaes.pages.dev';
      const copyShareBtn = document.createElement('button');
      copyShareBtn.type = 'button';
      copyShareBtn.className = 'button primary compact-btn';
      copyShareBtn.textContent = 'Copy Link';
      copyShareBtn.addEventListener('click', function () {
        const done = function () {
          copyShareBtn.textContent = 'Copied!';
          setTimeout(function () { copyShareBtn.textContent = 'Copy Link'; }, 1800);
        };
        if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(shareUrlValue).then(done).catch(function () {});
        } else {
          try {
            const ta = document.createElement('textarea');
            ta.value = shareUrlValue;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            if (typeof ta.select === 'function') ta.select();
            if (typeof document.execCommand === 'function') document.execCommand('copy');
            ta.remove();
            done();
          } catch (_) {}
        }
      });
      shareUrlBox.appendChild(shareCodeEl);
      shareUrlBox.appendChild(copyShareBtn);

      const shareAppsRow = document.createElement('div');
      shareAppsRow.className = 'share-mobile-row';

      const appTargets = [
        { label: 'WhatsApp', href: 'https://wa.me/?text=' + encodeURIComponent(shareCopyText), blank: true },
        { label: 'Telegram', href: 'https://t.me/share/url?url=' + encodeURIComponent(shareUrlValue) + '&text=' + encodeURIComponent('AMAES Toolkit — Free AMAOEd / AMAES Moodle course answer archive'), blank: true },
        { label: 'SMS / iMessage', href: 'sms:?&body=' + encodeURIComponent(shareCopyText), blank: false }
      ];
      appTargets.forEach(function (item) {
        const a = document.createElement('a');
        a.className = 'share-app-chip';
        a.href = item.href;
        if (item.blank) {
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        a.textContent = item.label;
        shareAppsRow.appendChild(a);
      });

      const qrJumpBtn = document.createElement('button');
      qrJumpBtn.type = 'button';
      qrJumpBtn.className = 'share-app-chip';
      qrJumpBtn.textContent = 'QR Code';
      qrJumpBtn.addEventListener('click', function () {
        closeModal(true);
        const existingQrBtn = document.getElementById('share-qr-open-btn');
        if (existingQrBtn && typeof existingQrBtn.click === 'function') {
          existingQrBtn.click();
          return;
        }
        const shareTarget = document.getElementById('share-step');
        if (shareTarget && typeof shareTarget.scrollIntoView === 'function') {
          try { shareTarget.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { shareTarget.scrollIntoView(); }
        }
      });
      shareAppsRow.appendChild(qrJumpBtn);

      const shareBackRow = document.createElement('div');
      shareBackRow.className = 'share-rate-actions';
      if (navigator && typeof navigator.share === 'function') {
        const nativeNowBtn = document.createElement('button');
        nativeNowBtn.type = 'button';
        nativeNowBtn.className = 'button primary';
        nativeNowBtn.textContent = 'System Share Sheet (iOS / Android)';
        nativeNowBtn.addEventListener('click', function () {
          navigator.share({
            title: 'AMAES Toolkit',
            text: 'Free AMAOEd / AMAES Moodle course answer archive and study toolkit:',
            url: shareUrlValue
          }).catch(function () {});
        });
        shareBackRow.appendChild(nativeNowBtn);
      }
      const shareDoneBtn = document.createElement('button');
      shareDoneBtn.type = 'button';
      shareDoneBtn.className = 'button outline';
      shareDoneBtn.textContent = 'Done';
      shareDoneBtn.addEventListener('click', function () { closeModal(true); });
      shareBackRow.appendChild(shareDoneBtn);

      sharePanel.appendChild(shareUrlBox);
      sharePanel.appendChild(shareAppsRow);
      sharePanel.appendChild(shareBackRow);

      function openShareView() {
        markShareRateDismissed();
        promptActions.hidden = true;
        rateForm.hidden = true;
        sharePanel.hidden = false;
        copyShareBtn.focus();
      }

      function openRateView() {
        promptActions.hidden = true;
        sharePanel.hidden = true;
        rateForm.hidden = false;
        const alreadyRated = getSavedSiteRating();
        if (alreadyRated !== null) {
          starsGroup.hidden = true;
          tsWrap.hidden = true;
          submitBtn.hidden = true;
          cancelRateBtn.textContent = 'Close';
          statusEl.classList.remove('is-err');
          statusEl.classList.add('is-ok');
          statusEl.textContent = 'You already rated AMAES Toolkit (' + alreadyRated + '/5) — thanks!';
          statusEl.hidden = false;
          cancelRateBtn.focus();
          return;
        }
        statusEl.hidden = true;
        starButtons[0].focus();
      }

      xBtn.addEventListener('click', function () { closeModal(true); });
      laterBtn.addEventListener('click', function () { closeModal(true); });
      cancelRateBtn.addEventListener('click', function () {
        if (submitBtn.hidden) {
          closeModal(true);
          return;
        }
        rateForm.hidden = true;
        promptActions.hidden = false;
        statusEl.hidden = true;
        rateBtn.focus();
      });
      backdrop.addEventListener('click', function (ev) {
        if (ev.target === backdrop) closeModal(true);
      });

      shareBtn.addEventListener('click', function () {
        markShareRateDismissed();
        if (navigator && typeof navigator.share === 'function') {
          closeModal(true);
          navigator.share({
            title: 'AMAES Toolkit',
            text: 'Free AMAOEd / AMAES Moodle course answer archive and study toolkit:',
            url: shareUrlValue
          }).catch(function () {});
          return;
        }
        openShareView();
      });

      rateBtn.addEventListener('click', openRateView);

      rateForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (selectedScore < 1 || selectedScore > 5) return;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Submitting...';
        statusEl.hidden = true;
        statusEl.classList.remove('is-err', 'is-ok');

        const payload = { score: selectedScore };
        const fbVal = String(feedbackInput.value || '').trim();
        if (fbVal) {
          payload.feedback = fbVal;
          payload.pagePath = (window.location && window.location.pathname) || '/';
        }
        if (rateTsToken) payload.turnstileToken = rateTsToken;

        fetch(`${RELAY_BASE_URL}/v1/portal/site-rating`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload)
        })
          .then(function (res) {
            return res.json().catch(function () { return null; }).then(function (data) {
              if (!res.ok) {
                const msg = (data && data.error) || ('HTTP ' + res.status);
                throw new Error(msg);
              }
              return data;
            });
          })
          .then(function (data) {
            if (!data || data.ok !== true) throw new Error('Unexpected response');
            markSiteRated(selectedScore);
            clearPortalCache('amaes_cache_ratings_v1');
            sharedRatingsSummaryPromise = null;
            applySiteRatingUi({ count: data.count, average: data.average });
            lead.hidden = true;
            starsGroup.hidden = true;
            feedbackWrap.hidden = true;
            tsWrap.hidden = true;
            submitBtn.hidden = true;
            cancelRateBtn.textContent = 'Done';
            statusEl.classList.add('is-ok');
            const avgText = typeof data.average === 'number' && typeof data.count === 'number'
              ? ' Community average: ' + data.average + '/5 (' + data.count.toLocaleString('en-US') + (data.count === 1 ? ' rating).' : ' ratings).')
              : '';
            statusEl.textContent = 'Thanks for rating AMAES Toolkit (' + selectedScore + '/5).' + avgText;
            statusEl.hidden = false;
            const postReviewLink = document.createElement('a');
            postReviewLink.className = 'button primary';
            postReviewLink.href = resolvePortalPath('community') + '?channel=REVIEWS#siteForumSection';
            postReviewLink.textContent = 'Write a Review';
            formActions.insertBefore(postReviewLink, cancelRateBtn);
          })
          .catch(function (err) {
            if (tsHideTimer) clearTimeout(tsHideTimer);
            if (rateTsWidgetId !== null && window.turnstile && typeof window.turnstile.reset === 'function') {
              try { window.turnstile.reset(rateTsWidgetId); } catch (_) {}
              rateTsToken = '';
              tsWrap.hidden = false;
            }
            submitBtn.disabled = rateTsMounted && !rateTsToken;
            submitBtn.textContent = 'Retry';
            statusEl.classList.add('is-err');
            statusEl.textContent = (err && err.message && err.message.indexOf('HTTP ') !== 0)
              ? err.message
              : 'Could not submit your rating right now. Please complete the check and try again.';
            statusEl.hidden = false;
          });
      });

      card.appendChild(head);
      card.appendChild(lead);
      card.appendChild(promptActions);
      card.appendChild(sharePanel);
      card.appendChild(rateForm);
      backdrop.appendChild(card);

      document.body.appendChild(backdrop);
      activeShareRateTrap = trapModalFocus(backdrop, {
        onClose: function () { closeModal(true); },
        autoFocus: false,
        restoreFocus: false
      });
      if (initialView === 'rate') {
        openRateView();
        if (typeof preselectScore === 'number' && Number.isInteger(preselectScore) && preselectScore >= 1 && preselectScore <= 5 && getSavedSiteRating() === null) {
          setSelectedScore(preselectScore);
        }
      } else if (initialView === 'share') {
        openShareView();
      } else {
        shareBtn.focus();
      }
      return backdrop;
    }

    // Direct triggers for visible Site Rating badge, Share card "Rate the Site", and Hero "Share this site"
    document.addEventListener('click', function (ev) {
      const heroShare = ev.target && ev.target.closest ? ev.target.closest('.cta-share[href="#share-step"]') : null;
      if (heroShare) {
        ev.preventDefault();
        if (navigator && typeof navigator.share === 'function') {
          navigator.share({
            title: 'AMAES Toolkit',
            text: 'Free AMAOEd / AMAES Moodle course answer archive and study toolkit:',
            url: 'https://study-tool-amaes.pages.dev/'
          }).catch(function () {
            openShareRateModal('share');
          });
        } else {
          openShareRateModal('share');
        }
        return;
      }
      const trigger = ev.target && ev.target.closest ? ev.target.closest('[data-open-share-rate]') : null;
      if (!trigger) return;
      ev.preventDefault();
      const mode = trigger.getAttribute('data-open-share-rate') || '';
      openShareRateModal(mode === 'rate' ? 'rate' : '');
    });

    // Hydrate live Site Rating display on pages with [data-live-site-rating]
    if (document.querySelector('[data-live-site-rating], [data-live-site-rating-pill]') && window.location.protocol !== 'file:') {
      getRatingsSummary(false).then(function (summary) {
        if (summary && summary.siteRating) {
          applySiteRatingUi(summary.siteRating);
        }
      });
    }

    if (shareRatePageId === 'home' && window.location.protocol !== 'file:' && !isShareRateBot && !isShareRateCoolingDown()) {
      let visibleAccumMs = 0;
      let visibleStartMs = document.hidden ? 0 : Date.now();
      let promptTimer = null;
      let deferredForNotice = false;

      function clearPromptTimer() {
        if (promptTimer !== null) {
          clearTimeout(promptTimer);
          promptTimer = null;
        }
      }

      function tryShowSitePromptBar() {
        try {
          if (document.hidden || isShareRateCoolingDown()) return;
          if (document.getElementById('amaesStorageNotice')) {
            deferredForNotice = true;
            return;
          }
          if (canTriggerShareRatePrompt()) {
            openSitePromptBar();
          }
        } catch (_) {}
      }

      function scheduleRemaining() {
        clearPromptTimer();
        if (document.hidden || isShareRateCoolingDown()) return;
        const remaining = Math.max(0, SHARE_RATE_DELAY_MS - visibleAccumMs);
        visibleStartMs = Date.now();
        promptTimer = setTimeout(function () {
          promptTimer = null;
          tryShowSitePromptBar();
        }, remaining);
      }

      window.addEventListener('amaes:storage-notice-closed', function () {
        if (!deferredForNotice) return;
        deferredForNotice = false;
        setTimeout(tryShowSitePromptBar, 900);
      });

      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          if (visibleStartMs > 0) {
            visibleAccumMs += Math.max(0, Date.now() - visibleStartMs);
            visibleStartMs = 0;
          }
          clearPromptTimer();
        } else {
          scheduleRemaining();
        }
      });

      scheduleRemaining();
    }

    // --- Browser Storage Notice & Preferences (No Tracking Cookies / No Accounts) ---
    const STORAGE_CONSENT_KEY = 'amaes_storage_consent_v1';
    const GUEST_LOCAL_KEYS = [
      'amaes_portal_guest_token',
      'amaes_portal_guest_session',
      'amaes_portal_guest_nick',
      'amaes_portal_guest_exp',
      'amaes_portal_guest_locked',
      'amaes_portal_guest_remember',
      'amaes_klipy_customer_id'
    ];

    function getStorageConsent() {
      try {
        const val = localStorage.getItem(STORAGE_CONSENT_KEY);
        return val === 'local' || val === 'session' ? val : null;
      } catch (_) {
        return null;
      }
    }

    function clearGuestLocalKeys(alsoSession) {
      GUEST_LOCAL_KEYS.forEach(function (k) {
        try { localStorage.removeItem(k); } catch (_) {}
        if (alsoSession) {
          try { sessionStorage.removeItem(k); } catch (_) {}
        }
      });
    }

    function setStorageConsent(mode) {
      const normalized = mode === 'session' ? 'session' : 'local';
      try {
        localStorage.setItem(STORAGE_CONSENT_KEY, normalized);
      } catch (_) {}
      if (normalized === 'session') {
        clearGuestLocalKeys(false);
      }
      try {
        window.dispatchEvent(new CustomEvent('amaes:storage-consent-changed', { detail: { mode: normalized } }));
      } catch (_) {}
      return normalized;
    }

    function openStorageNotice(options) {
      if (!document || typeof document.createElement !== 'function' || !document.body) return null;
      const opts = options || {};
      const isPrefs = Boolean(opts.preferences);
      closeSitePromptBar();
      const existing = document.getElementById('amaesStorageNotice');
      if (existing) existing.remove();

      const banner = document.createElement('aside');
      banner.id = 'amaesStorageNotice';
      banner.className = 'storage-notice-banner' + (isPrefs ? ' is-prefs' : '');
      banner.setAttribute('role', 'region');
      banner.setAttribute('aria-label', isPrefs ? 'Browser storage preferences' : 'Browser storage notice');

      function closeNotice() {
        banner.remove();
        try {
          window.dispatchEvent(new CustomEvent('amaes:storage-notice-closed'));
        } catch (_) {}
      }

      const copy = document.createElement('p');
      copy.className = 'storage-notice-text';
      if (isPrefs) {
        const currentMode = getStorageConsent() === 'session'
          ? 'Session only (clears when you close the tab)'
          : 'Local browser storage (remembers your guest name and preferences)';
        copy.textContent = 'Storage mode: ' + currentMode + '. No accounts or tracking cookies are used.';
      } else {
        copy.textContent = 'This site uses local browser storage (no accounts or tracking cookies) to remember your guest handle, theme, saved courses, and search cache.';
      }

      const actions = document.createElement('div');
      actions.className = 'storage-notice-actions';

      const acceptBtn = document.createElement('button');
      acceptBtn.type = 'button';
      acceptBtn.className = 'button primary compact-btn';
      acceptBtn.setAttribute('data-storage-choice', 'local');
      acceptBtn.textContent = isPrefs ? 'Use Local Storage' : 'Accept';
      acceptBtn.addEventListener('click', function () {
        setStorageConsent('local');
        closeNotice();
      });

      const sessionBtn = document.createElement('button');
      sessionBtn.type = 'button';
      sessionBtn.className = 'button outline compact-btn';
      sessionBtn.setAttribute('data-storage-choice', 'session');
      sessionBtn.textContent = 'Session only';
      sessionBtn.addEventListener('click', function () {
        setStorageConsent('session');
        closeNotice();
      });

      actions.appendChild(acceptBtn);
      actions.appendChild(sessionBtn);

      if (isPrefs) {
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'button outline compact-btn';
        resetBtn.setAttribute('data-storage-reset-guest', '1');
        resetBtn.textContent = 'Reset Guest Name';
        resetBtn.addEventListener('click', function () {
          clearGuestLocalKeys(true);
          try {
            window.dispatchEvent(new CustomEvent('amaes:guest-reset'));
          } catch (_) {}
          copy.textContent = 'Saved guest name cleared. A fresh random guest handle will be assigned when you post.';
        });

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'button outline compact-btn';
        closeBtn.textContent = 'Close';
        closeBtn.addEventListener('click', function () {
          closeNotice();
        });

        actions.appendChild(resetBtn);
        actions.appendChild(closeBtn);
      } else {
        const privacyLink = document.createElement('a');
        privacyLink.className = 'storage-notice-link';
        privacyLink.href = resolvePortalPath('privacy');
        privacyLink.textContent = 'Privacy';
        actions.appendChild(privacyLink);
      }

      banner.appendChild(copy);
      banner.appendChild(actions);
      document.body.appendChild(banner);
      try {
        window.dispatchEvent(new CustomEvent('amaes:storage-notice-opened'));
      } catch (_) {}
      return banner;
    }

    document.addEventListener('click', function (ev) {
      const prefsTrigger = ev.target && ev.target.closest ? ev.target.closest('[data-open-storage-prefs]') : null;
      if (!prefsTrigger) return;
      ev.preventDefault();
      openStorageNotice({ preferences: true });
    });

    if (
      shareRatePageId !== 'mod' &&
      window.location.protocol !== 'file:' &&
      !isShareRateBot &&
      getStorageConsent() === null
    ) {
      openStorageNotice({ preferences: false });
    }

    // Register lightweight offline PWA Service Worker for visited course pages & static bundles
    if (
      shareRatePageId !== 'mod' &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      navigator.serviceWorker &&
      typeof navigator.serviceWorker.register === 'function' &&
      (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {});
      });
    }

    window.amaesPortal = Object.assign(window.amaesPortal || {}, {
      SHARE_RATE_COOLDOWN_MS: SHARE_RATE_COOLDOWN_MS,
      SHARE_RATE_DELAY_MS: SHARE_RATE_DELAY_MS,
      canTriggerShareRatePrompt: canTriggerShareRatePrompt,
      openShareRateModal: openShareRateModal,
      openSitePromptBar: openSitePromptBar,
      getSavedSiteRating: getSavedSiteRating,
      STORAGE_CONSENT_KEY: STORAGE_CONSENT_KEY,
      getStorageConsent: getStorageConsent,
      setStorageConsent: setStorageConsent,
      openStorageNotice: openStorageNotice,
      getRelayConfig: getRelayConfig,
      readPortalCache: readPortalCache,
      writePortalCache: writePortalCache,
      clearPortalCache: clearPortalCache,
      loadTurnstile: loadTurnstileScript,
      getTurnstileSiteKey: getTurnstileSiteKey,
      getRatingsSummary: getRatingsSummary
    });
  } catch (_) {}
}());
