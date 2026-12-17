// ==UserScript==
// @name         AMAES Toolkit [DISCONTINUED - Moved to Browser Extension]
// @namespace    https://semestral.amaes.com/
// @version      2.1.0
// @description  Discontinued legacy userscript notice for AMAES Toolkit. Replaced by the official Manifest V3 browser extension at https://study-tool-amaes.pages.dev/.
// @author       RealGoodStudent
// @match        https://semestral.amaes.com/*
// @match        https://semestralexam.amaes.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @connect      amaes-community-relay.study-tool-amaes-relay.workers.dev
// @run-at       document-end
// @license      PolyForm-Noncommercial-1.0.0
// @homepageURL  https://study-tool-amaes.pages.dev/
// @supportURL   https://github.com/Study-Tool/amaes/issues
// ==/UserScript==

(function () {
  'use strict';

  const ALLOWED_HOSTS = new Set([
    'semestral.amaes.com',
    'semestralexam.amaes.com',
  ]);

  if (!window.location || !ALLOWED_HOSTS.has(window.location.hostname)) {
    return;
  }

  const rootEl = document.documentElement;
  if (rootEl && rootEl.getAttribute('data-amaes-discontinued-notice') === '1') {
    return;
  }
  if (window.__amaesDiscontinuedNoticeLoaded === true) {
    return;
  }
  window.__amaesDiscontinuedNoticeLoaded = true;
  if (rootEl) {
    rootEl.setAttribute('data-amaes-discontinued-notice', '1');
  }

  const CONFIG_URL = 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/config';
  const CONFIG_TIMEOUT_MS = 4000;
  const OBSERVER_TIMEOUT_MS = 30000;
  const DISMISS_STORAGE_KEY = 'amaes_legacy_notice_dismissed_sig';
  const NOTICE_ID = 'amaes-legacy-discontinued-notice';
  const STYLE_ID = 'amaes-legacy-discontinued-style';
  const DEFAULT_CTA_URL = 'https://study-tool-amaes.pages.dev/install';

  const DEFAULT_NOTICE = Object.freeze({
    enabled: true,
    standaloneTitle: 'AMAES Toolkit userscript is discontinued',
    standaloneBody: 'Install the official MV3 browser extension for continued updates, verified answers, and AI assistance.',
    standaloneCtaLabel: 'Get Official Extension',
    standaloneCtaUrl: DEFAULT_CTA_URL,
    extensionActiveMode: 'compact',
    extensionActiveTitle: 'Official MV3 Extension Active',
    extensionActiveBody: 'You can safely remove this discontinued userscript from your script manager.',
    dismissible: true,
  });

  function pickNonEmptyString(val, fallback) {
    return typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;
  }

  function pickBoolean(val, fallback) {
    return typeof val === 'boolean' ? val : fallback;
  }

  function normalizeExtensionActiveMode(val) {
    if (typeof val !== 'string') return 'compact';
    const normalized = val.trim().toLowerCase();
    if (normalized === 'suppress' || normalized === 'none' || normalized === 'hidden') {
      return 'suppress';
    }
    return 'compact';
  }

  function sanitizeHttpsUrl(val, fallback) {
    if (typeof val !== 'string') return fallback;
    const trimmed = val.trim();
    if (!trimmed) return fallback;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') {
        return parsed.href;
      }
    } catch {
      // Invalid URL; fall back safely.
    }
    return fallback;
  }

  function mergeNoticeConfig(payload) {
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    const links = data.links && typeof data.links === 'object' && !Array.isArray(data.links) ? data.links : {};
    const fallbackCtaUrl = sanitizeHttpsUrl(links.extension, DEFAULT_NOTICE.standaloneCtaUrl);
    const raw =
      data.userscriptNotice && typeof data.userscriptNotice === 'object' && !Array.isArray(data.userscriptNotice)
        ? data.userscriptNotice
        : {};

    return {
      enabled: pickBoolean(raw.enabled, DEFAULT_NOTICE.enabled),
      standaloneTitle: pickNonEmptyString(raw.standaloneTitle, DEFAULT_NOTICE.standaloneTitle),
      standaloneBody: pickNonEmptyString(raw.standaloneBody, DEFAULT_NOTICE.standaloneBody),
      standaloneCtaLabel: pickNonEmptyString(raw.standaloneCtaLabel, DEFAULT_NOTICE.standaloneCtaLabel),
      standaloneCtaUrl: sanitizeHttpsUrl(raw.standaloneCtaUrl, fallbackCtaUrl),
      extensionActiveMode: normalizeExtensionActiveMode(raw.extensionActiveMode),
      extensionActiveTitle: pickNonEmptyString(raw.extensionActiveTitle, DEFAULT_NOTICE.extensionActiveTitle),
      extensionActiveBody: pickNonEmptyString(raw.extensionActiveBody, DEFAULT_NOTICE.extensionActiveBody),
      dismissible: pickBoolean(raw.dismissible, DEFAULT_NOTICE.dismissible),
    };
  }

  function detectMv3ExtensionActive() {
    const docEl = document.documentElement;
    if (docEl) {
      if (docEl.dataset && docEl.dataset.amaesExtensionActive === '1') return true;
      if (docEl.getAttribute('data-amaes-extension-active') === '1') return true;
      const extVersion = docEl.getAttribute('data-amaes-toolkit-version');
      if (typeof extVersion === 'string' && extVersion.trim().length > 0) return true;
    }
    if (
      document.getElementById('amaes-toolkit-panel') ||
      document.getElementById('amaes-panel') ||
      document.getElementById('amaes-migration-notice')
    ) {
      return true;
    }
    return false;
  }

  let inMemoryDismissedSig = null;

  function readDismissedSignature() {
    if (inMemoryDismissedSig !== null) {
      return inMemoryDismissedSig;
    }
    try {
      return window.localStorage ? window.localStorage.getItem(DISMISS_STORAGE_KEY) : null;
    } catch {
      return null;
    }
  }

  function writeDismissedSignature(sig) {
    inMemoryDismissedSig = sig;
    try {
      if (window.localStorage) {
        window.localStorage.setItem(DISMISS_STORAGE_KEY, sig);
      }
    } catch {
      // Storage may be unavailable in restricted contexts.
    }
  }

  function isOwnElement(node) {
    return Boolean(node && node.nodeType === 1 && (node.id === NOTICE_ID || node.id === STYLE_ID));
  }

  function isInsideOwnElement(node) {
    let cur = node;
    while (cur) {
      if (isOwnElement(cur)) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  function isSelfOnlyMutation(mutation) {
    if (!mutation) return true;
    if (isInsideOwnElement(mutation.target)) return true;
    if (mutation.type === 'childList') {
      const added = mutation.addedNodes ? Array.from(mutation.addedNodes) : [];
      const removed = mutation.removedNodes ? Array.from(mutation.removedNodes) : [];
      const changed = added.concat(removed);
      if (changed.length > 0 && changed.every(isOwnElement)) {
        return true;
      }
    }
    return false;
  }

  function ensureStyleElement() {
    if (document.getElementById(STYLE_ID)) return;
    const mountTarget = document.head || document.documentElement;
    if (!mountTarget) return;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      `#${NOTICE_ID} {`,
      '  position: fixed;',
      '  left: 16px;',
      '  bottom: 16px;',
      '  z-index: 99990;',
      '  box-sizing: border-box;',
      '  width: min(360px, calc(100vw - 32px));',
      '  padding: 12px 14px;',
      '  border-radius: 10px;',
      '  border: 1px solid #334155;',
      '  background: #0f172a;',
      '  color: #e2e8f0;',
      '  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;',
      '  font-size: 12.5px;',
      '  line-height: 1.45;',
      '  box-shadow: 0 10px 25px rgba(2, 6, 23, 0.45);',
      '}',
      `#${NOTICE_ID}[data-notice-mode="standalone"] {`,
      '  border-color: #f59e0b;',
      '}',
      `#${NOTICE_ID}[data-notice-mode="compact"] {`,
      '  border-color: #3b82f6;',
      '}',
      `#${NOTICE_ID}-header {`,
      '  display: flex;',
      '  align-items: flex-start;',
      '  justify-content: space-between;',
      '  gap: 8px;',
      '  margin-bottom: 4px;',
      '}',
      `#${NOTICE_ID}-title {`,
      '  margin: 0;',
      '  font-size: 13px;',
      '  font-weight: 700;',
      '  color: #f8fafc;',
      '}',
      `#${NOTICE_ID}[data-notice-mode="standalone"] #${NOTICE_ID}-title {`,
      '  color: #fcd34d;',
      '}',
      `#${NOTICE_ID}[data-notice-mode="compact"] #${NOTICE_ID}-title {`,
      '  color: #93c5fd;',
      '}',
      `#${NOTICE_ID}-body {`,
      '  margin: 0;',
      '  color: #cbd5e1;',
      '}',
      `#${NOTICE_ID}-actions {`,
      '  display: flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  margin-top: 10px;',
      '}',
      `#${NOTICE_ID}-cta {`,
      '  display: inline-block;',
      '  padding: 6px 10px;',
      '  border-radius: 6px;',
      '  background: #2563eb;',
      '  color: #ffffff;',
      '  font-size: 12px;',
      '  font-weight: 600;',
      '  text-decoration: none;',
      '}',
      `#${NOTICE_ID}-cta:hover {`,
      '  background: #1d4ed8;',
      '}',
      `#${NOTICE_ID}-dismiss {`,
      '  flex-shrink: 0;',
      '  padding: 3px 8px;',
      '  border-radius: 6px;',
      '  border: 1px solid #334155;',
      '  background: #1e293b;',
      '  color: #cbd5e1;',
      '  font-size: 11.5px;',
      '  cursor: pointer;',
      '}',
      `#${NOTICE_ID}-dismiss:hover {`,
      '  background: #334155;',
      '  color: #f8fafc;',
      '}',
    ].join('\n');
    mountTarget.appendChild(style);
  }

  function removeNoticeElement() {
    const existing = document.getElementById(NOTICE_ID);
    if (existing && typeof existing.remove === 'function') {
      existing.remove();
    } else if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
  }

  const state = {
    config: { ...DEFAULT_NOTICE },
    extensionActive: detectMv3ExtensionActive(),
  };

  let renderedSig = null;
  let observer = null;
  let fallbackTimerId = null;
  let watchersActive = false;

  function teardownWatchers() {
    if (!watchersActive) return;
    watchersActive = false;
    document.removeEventListener('amaes-toolkit-detected', onExtensionDetected);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (fallbackTimerId !== null) {
      clearTimeout(fallbackTimerId);
      fallbackTimerId = null;
    }
  }

  function resolveView() {
    const cfg = state.config;
    if (!cfg.enabled) {
      return { kind: 'hidden', sig: 'hidden:disabled' };
    }
    if (state.extensionActive) {
      if (cfg.extensionActiveMode === 'suppress') {
        return { kind: 'hidden', sig: 'hidden:suppressed' };
      }
      const sig = `compact|${cfg.extensionActiveTitle}|${cfg.extensionActiveBody}||`;
      if (cfg.dismissible && readDismissedSignature() === sig) {
        return { kind: 'hidden', sig: `hidden:dismissed:${sig}` };
      }
      return {
        kind: 'compact',
        sig,
        title: cfg.extensionActiveTitle,
        body: cfg.extensionActiveBody,
        ctaLabel: '',
        ctaUrl: '',
        dismissible: cfg.dismissible,
      };
    }

    const sig = `standalone|${cfg.standaloneTitle}|${cfg.standaloneBody}|${cfg.standaloneCtaLabel}|${cfg.standaloneCtaUrl}`;
    if (cfg.dismissible && readDismissedSignature() === sig) {
      return { kind: 'hidden', sig: `hidden:dismissed:${sig}` };
    }
    return {
      kind: 'standalone',
      sig,
      title: cfg.standaloneTitle,
      body: cfg.standaloneBody,
      ctaLabel: cfg.standaloneCtaLabel,
      ctaUrl: cfg.standaloneCtaUrl,
      dismissible: cfg.dismissible,
    };
  }

  function buildNoticeElement(view) {
    const box = document.createElement('div');
    box.id = NOTICE_ID;
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'AMAES Toolkit notice');
    box.setAttribute('data-notice-mode', view.kind);
    box.style.position = 'fixed';
    box.style.left = '16px';
    box.style.bottom = '16px';
    box.style.zIndex = '99990';

    const header = document.createElement('div');
    header.id = `${NOTICE_ID}-header`;

    const titleEl = document.createElement('strong');
    titleEl.id = `${NOTICE_ID}-title`;
    titleEl.textContent = String(view.title);
    header.appendChild(titleEl);

    if (view.dismissible) {
      const dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.id = `${NOTICE_ID}-dismiss`;
      dismissBtn.setAttribute('aria-label', 'Dismiss notice');
      dismissBtn.textContent = 'Dismiss';
      dismissBtn.addEventListener('click', () => {
        writeDismissedSignature(view.sig);
        renderOrUpdate();
      });
      header.appendChild(dismissBtn);
    }

    const bodyEl = document.createElement('p');
    bodyEl.id = `${NOTICE_ID}-body`;
    bodyEl.textContent = String(view.body);

    box.appendChild(header);
    box.appendChild(bodyEl);

    if (view.kind === 'standalone') {
      const actions = document.createElement('div');
      actions.id = `${NOTICE_ID}-actions`;

      const ctaLink = document.createElement('a');
      ctaLink.id = `${NOTICE_ID}-cta`;
      ctaLink.href = view.ctaUrl;
      ctaLink.target = '_blank';
      ctaLink.rel = 'noopener noreferrer';
      ctaLink.textContent = String(view.ctaLabel);

      actions.appendChild(ctaLink);
      box.appendChild(actions);
    }

    return box;
  }

  function isMountReady() {
    return Boolean(document.body || document.documentElement);
  }

  function renderOrUpdate() {
    if (document.documentElement && document.documentElement.getAttribute('data-amaes-discontinued-notice') !== '1') {
      document.documentElement.setAttribute('data-amaes-discontinued-notice', '1');
    }

    if (!state.extensionActive && detectMv3ExtensionActive()) {
      state.extensionActive = true;
    }

    if (state.extensionActive || !state.config.enabled) {
      teardownWatchers();
    }

    if (!isMountReady()) {
      return;
    }

    const view = resolveView();
    const existingEl = document.getElementById(NOTICE_ID);

    if (view.kind === 'hidden') {
      if (existingEl) {
        removeNoticeElement();
      }
      renderedSig = view.sig;
      return;
    }

    if (renderedSig === view.sig && existingEl) {
      return;
    }

    ensureStyleElement();
    const mountTarget = document.body || document.documentElement;
    if (!mountTarget) return;

    const nextEl = buildNoticeElement(view);
    if (existingEl) {
      removeNoticeElement();
    }
    mountTarget.appendChild(nextEl);
    renderedSig = view.sig;
  }

  function onExtensionDetected() {
    if (!state.extensionActive) {
      state.extensionActive = true;
    }
    renderOrUpdate();
  }

  function startWatchers() {
    if (state.extensionActive || !state.config.enabled) return;
    watchersActive = true;
    document.addEventListener('amaes-toolkit-detected', onExtensionDetected);

    if (typeof MutationObserver === 'function' && document.documentElement) {
      observer = new MutationObserver((mutations) => {
        if (mutations && mutations.every(isSelfOnlyMutation)) {
          return;
        }
        if (!state.extensionActive && detectMv3ExtensionActive()) {
          state.extensionActive = true;
          renderOrUpdate();
        }
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-amaes-extension-active', 'data-amaes-toolkit-version'],
        childList: true,
        subtree: true,
      });
    }

    fallbackTimerId = setTimeout(teardownWatchers, OBSERVER_TIMEOUT_MS);
  }

  function fetchViaGm(gmRequestFn, url, timeoutMs) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(guardTimer);
        resolve(value);
      };
      const guardTimer = setTimeout(() => done(null), timeoutMs + 100);

      try {
        const maybePromise = gmRequestFn({
          method: 'GET',
          url,
          timeout: timeoutMs,
          headers: { Accept: 'application/json' },
          onload(res) {
            if (!res || res.status < 200 || res.status >= 300) {
              done(null);
              return;
            }
            try {
              done(JSON.parse(res.responseText));
            } catch {
              done(null);
            }
          },
          onerror() {
            done(null);
          },
          ontimeout() {
            done(null);
          },
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(
            (res) => {
              if (!res || res.status < 200 || res.status >= 300) {
                done(null);
                return;
              }
              try {
                done(JSON.parse(res.responseText));
              } catch {
                done(null);
              }
            },
            () => done(null)
          );
        }
      } catch {
        done(undefined);
      }
    });
  }

  async function fetchViaFetchApi(url, timeoutMs) {
    if (typeof fetch !== 'function') return null;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timerId = null;
    try {
      const timeoutPromise = new Promise((resolve) => {
        timerId = setTimeout(() => {
          if (controller) {
            try {
              controller.abort();
            } catch {
              // Ignore abort error.
            }
          }
          resolve(null);
        }, timeoutMs);
      });
      const fetchPromise = fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: controller ? controller.signal : undefined,
      })
        .then(async (res) => {
          if (!res || !res.ok) return null;
          try {
            return await res.json();
          } catch {
            return null;
          }
        })
        .catch(() => null);

      return await Promise.race([fetchPromise, timeoutPromise]);
    } finally {
      if (timerId !== null) clearTimeout(timerId);
    }
  }

  async function fetchRemoteConfig() {
    const gmFn =
      typeof GM_xmlhttpRequest === 'function'
        ? GM_xmlhttpRequest
        : typeof GM !== 'undefined' && GM && typeof GM.xmlHttpRequest === 'function'
          ? GM.xmlHttpRequest.bind(GM)
          : null;

    if (gmFn) {
      const gmResult = await fetchViaGm(gmFn, CONFIG_URL, CONFIG_TIMEOUT_MS);
      if (gmResult !== undefined) {
        return gmResult;
      }
    }
    return fetchViaFetchApi(CONFIG_URL, CONFIG_TIMEOUT_MS);
  }

  startWatchers();

  if (document.readyState === 'loading' && !isMountReady()) {
    document.addEventListener('DOMContentLoaded', renderOrUpdate, { once: true });
  } else {
    renderOrUpdate();
  }

  fetchRemoteConfig().then((payload) => {
    if (payload) {
      state.config = mergeNoticeConfig(payload);
    }
    renderOrUpdate();
  });
})();
