(function () {
  'use strict';

  const RELAY_BASE_URL = 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev';
  const versionMeta = document.querySelector('meta[name="amaes-version"]');
  const rootMeta = document.querySelector('meta[name="amaes-root"]');
  const BUILD_VERSION = (versionMeta && versionMeta.getAttribute('content') || '0.1.12').trim();
  const REL_ROOT = (rootMeta && rootMeta.getAttribute('content') || '.').replace(/\/+$/, '');
  let latestVersion = BUILD_VERSION;

  function resolvePortalPath(subpath) {
    const clean = String(subpath || '').replace(/^\/+/, '');
    if (window.location.protocol === 'file:') {
      return `${REL_ROOT}/${clean}`;
    }
    return `/${clean}`;
  }

  // 1. Theme toggle (default: dark, toggleable to light)
  const THEME_STORAGE_KEY = 'amaes_portal_theme';
  function applyPortalTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.textContent = resolved === 'light' ? 'Dark' : 'Light';
      btn.setAttribute('aria-pressed', resolved === 'light' ? 'true' : 'false');
      btn.setAttribute('aria-label', resolved === 'light' ? 'Switch to dark mode' : 'Switch to light mode');
    });
  }

  let savedTheme = 'dark';
  try {
    savedTheme = localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch (_) {}
  applyPortalTheme(savedTheme);

  document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch (_) {}
      applyPortalTheme(next);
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
      else if (rawHref && rawHref.startsWith('/#')) anchor.setAttribute('href', `${REL_ROOT}/index.html${rawHref.slice(1)}`);
    });
  }

  // 4. Lazy video preview loader (zero upfront MP4 download on mobile/saveData)
  const lazyVideos = document.querySelectorAll('video[data-video-src]');
  if (lazyVideos.length > 0) {
    const saveData = Boolean(navigator.connection && navigator.connection.saveData);
    const preferManualPlay = saveData || window.innerWidth <= 760;

    lazyVideos.forEach(function (video) {
      const src = video.getAttribute('data-video-src');
      const stage = video.closest('.demo-stage');
      const playBtn = stage ? stage.querySelector('[data-video-play]') : null;
      let loaded = false;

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
        if (playBtn) playBtn.hidden = true;
        const p = video.play();
        if (p && typeof p.catch === 'function') {
          p.catch(function () {
            if (playBtn) playBtn.hidden = false;
          });
        }
      }

      if (playBtn) {
        playBtn.addEventListener('click', startVideo);
      }

      if (!preferManualPlay && 'IntersectionObserver' in window) {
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

  // 6. Live relay config (/v1/config with cache: 'no-cache', never downgrades to v0.1.0)
  const needsRelayConfig = Boolean(
    releaseVersionEl || heroVersionBadge || heroAnnouncement || relayHealthBadge || downloadLink
  );
  if (needsRelayConfig && window.location.protocol !== 'file:') {
    fetch(`${RELAY_BASE_URL}/v1/config`, {
      cache: 'no-cache',
      headers: { Accept: 'application/json' }
    })
      .then(function (res) {
        if (!res.ok) throw new Error('Config unavailable');
        return res.json();
      })
      .then(function (cfg) {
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
    let localGeneratedAt = '';
    fetch(resolvePortalPath('data/manifest.json'), {
      cache: 'no-cache',
      headers: { Accept: 'application/json' }
    })
      .then(function (res) {
        if (!res.ok) throw new Error('Manifest unavailable');
        return res.json();
      })
      .then(function (manifest) {
        localGeneratedAt = String(manifest.generatedAt || '');
        applyManifestTotals(manifest);
      })
      .catch(function () {})
      .finally(function () {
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
  if (window.location.protocol !== 'file:') {
    let initialBuildKey = null;
    let lastCheckedAt = Date.now();
    let updateBannerShown = false;

    function fetchBuildKey() {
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

  // 9. Smooth scroll for in-page hash anchors
  document.querySelectorAll('a[href^="#"]').forEach(function (anchor) {
    anchor.addEventListener('click', function (e) {
      const target = document.querySelector(this.getAttribute('href'));
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth' });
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
    qrModal.hidden = false;
    requestAnimationFrame(function () {
      qrModal.classList.add('active');
    });
    document.body.style.overflow = 'hidden';
  }

  function closeQrModal() {
    if (!qrModal) return;
    qrModal.classList.remove('active');
    document.body.style.overflow = '';
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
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
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && qrModal && qrModal.classList.contains('active')) closeQrModal();
  });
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
        const showYr = offset === 5 || offset === 0 || d.getUTCMonth() === 0;
        series.push({
          ym,
          views,
          label: showYr ? `${mName} '${String(d.getUTCFullYear()).slice(2)}` : mName,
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
      fetch(resolvePortalPath('data/portal-stats.json'), { cache: 'no-cache', headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (localStats) {
          if (localStats && localStats.months) renderHeroLineChart(mergeHeroMonths(localStats.months));
        })
        .catch(function () {});
    }

    const refreshPageviews = function (bypassCache) {
      if ((pvEls.length === 0 && !heroLineHost) || window.location.protocol === 'file:') return;
      fetch(`${RELAY_BASE_URL}/v1/portal-stats`, {
        cache: bypassCache ? 'no-store' : 'default',
        headers: { Accept: 'application/json' }
      })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) {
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
      let lastPv = 0;
      try { lastPv = Number(sessionStorage.getItem(pvKey) || 0); } catch (_) {}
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
                try { sessionStorage.setItem(pvKey, String(Date.now())); } catch (_) {}
              }
              if (pvEls.length > 0) refreshPageviews(true);
            })
            .catch(function () {
              if (typeof navigator.sendBeacon === 'function') {
                try {
                  if (navigator.sendBeacon(endpoint, new Blob([bodyStr], { type: 'text/plain' }))) {
                    sessionStorage.setItem(pvKey, String(Date.now()));
                  }
                } catch (_) {}
              }
              if (pvEls.length > 0) refreshPageviews(false);
            });
          return;
        }
        if (typeof navigator.sendBeacon === 'function') {
          if (navigator.sendBeacon(endpoint, new Blob([bodyStr], { type: 'text/plain' }))) {
            try { sessionStorage.setItem(pvKey, String(Date.now())); } catch (_) {}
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
    if ((homeActiveEl || homeReqsEl) && window.location.protocol !== 'file:') {
      const loadHomeCommunity = function () {
        Promise.all([
          fetch(`${RELAY_BASE_URL}/v1/community/summary`, { headers: { Accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
          fetch(resolvePortalPath('data/manifest.json'), { cache: 'no-cache', headers: { Accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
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
    const skipGatePages = pageId === 'mod' || pageId === 'privacy' || pageId === 'terms' || pageId === 'about';
    const isLikelyBot = Boolean(navigator && navigator.webdriver) || /bot|crawl|spider|slurp|lighthouse|pagespeed/i.test((navigator && navigator.userAgent) || '');

    if (adIframes.length > 0 && window.location.protocol !== 'file:' && typeof fetch === 'function') {
      const SOFT_GATE_KEY = 'amaes_adblock_soft_ack_at';
      const SOFT_GATE_TTL_MS = 30 * 60 * 1000;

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
        steps.textContent = 'Pause your ad blocker (uBlock, Brave Shields, or browser Tracking Protection) for study-tool-amaes.pages.dev, then reload.';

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
        let remaining = 5;
        skipBtn.textContent = 'Continue anyway (' + remaining + 's)';

        const timer = setInterval(function () {
          remaining -= 1;
          if (remaining <= 0) {
            clearInterval(timer);
            skipBtn.disabled = false;
            skipBtn.textContent = 'Continue anyway';
          } else {
            skipBtn.textContent = 'Continue anyway (' + remaining + 's)';
          }
        }, 1000);

        skipBtn.addEventListener('click', function () {
          if (skipBtn.disabled) return;
          clearInterval(timer);
          try { sessionStorage.setItem(SOFT_GATE_KEY, String(Date.now())); } catch (_) {}
          backdrop.remove();
          document.body.style.overflow = '';
        });

        actions.appendChild(reloadBtn);
        actions.appendChild(skipBtn);
        card.appendChild(kicker);
        card.appendChild(title);
        card.appendChild(lead);
        card.appendChild(steps);
        card.appendChild(actions);
        backdrop.appendChild(card);

        document.body.style.overflow = 'hidden';
        document.body.appendChild(backdrop);
      };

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
}());
