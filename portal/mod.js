(function () {
  'use strict';

  const RELAY_BASE_URL = 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev';
  const STORAGE_SESSION_KEY = 'amaes_mod_key_session';
  const STORAGE_LOCAL_KEY = 'amaes_mod_key_local';
  const STORAGE_AUTO_ARCHIVE = 'amaes_mod_auto_archive';
  const STORAGE_ACTION_LOG = 'amaes_mod_action_log';
  const STORAGE_VIEW_MODE = 'amaes_mod_view_mode';

  const authGate = document.getElementById('modAuthGate');
  const authForm = document.getElementById('modAuthForm');
  const keyInput = document.getElementById('modKeyInput');
  const rememberChk = document.getElementById('modRememberKey');
  const authErr = document.getElementById('modAuthError');
  const unlockBtn = document.getElementById('modUnlockBtn');

  const appShell = document.getElementById('modAppShell');
  const deckFeed = document.getElementById('modDeckFeed');
  const filterTabs = document.getElementById('modFilterTabs');
  const posBadge = document.getElementById('modPositionBadge');
  const statusChip = document.getElementById('modStatusChip');
  const searchInput = document.getElementById('modSearchInput');
  const viewDeckBtn = document.getElementById('modViewDeckBtn');
  const viewListBtn = document.getElementById('modViewListBtn');
  const newPostBtn = document.getElementById('modNewPostBtn');
  const controlsBtn = document.getElementById('modControlsBtn');
  const controlsDrawer = document.getElementById('modControlsDrawer');
  const controlsCloseBtn = document.getElementById('modControlsCloseBtn');
  const archiveAllBtn = document.getElementById('modArchiveAllBtn');
  const writesMeter = document.getElementById('modWritesMeter');
  const writesBar = document.getElementById('modWritesBar');
  const mediaMeter = document.getElementById('modMediaMeter');
  const mediaBar = document.getElementById('modMediaBar');
  const preApproveBtn = document.getElementById('modPreApproveBtn');
  const pauseBtn = document.getElementById('modPauseBtn');
  const autoArchiveBtn = document.getElementById('modAutoArchiveBtn');
  const themeBtn = document.getElementById('modThemeBtn');
  const backupBtn = document.getElementById('modBackupBtn');
  const undoBtn = document.getElementById('modUndoBtn');
  const logBtn = document.getElementById('modLogBtn');
  const logDrawer = document.getElementById('modLogDrawer');
  const logListEl = document.getElementById('modLogList');
  const logClearBtn = document.getElementById('modLogClearBtn');
  const logCloseBtn = document.getElementById('modLogCloseBtn');
  const refreshBtn = document.getElementById('modRefreshBtn');
  const lockBtn = document.getElementById('modLockBtn');
  const toastEl = document.getElementById('modToast');

  const composeModal = document.getElementById('modComposeModal');
  const composeForm = document.getElementById('modComposeForm');
  const composeCloseBtn = document.getElementById('modComposeCloseBtn');
  const composeCancelBtn = document.getElementById('modComposeCancelBtn');
  const composeSubject = document.getElementById('modComposeSubject');
  const composeFlair = document.getElementById('modComposeFlair');
  const composeThreadTitle = document.getElementById('modComposeThreadTitle');
  const composeBody = document.getElementById('modComposeBody');
  const composePin = document.getElementById('modComposePin');
  const composeStatus = document.getElementById('modComposeStatus');
  const composeSubmitBtn = document.getElementById('modComposeSubmitBtn');
  const subjectDatalist = document.getElementById('modSubjectDatalist');

  const countPendingEl = document.getElementById('modCountPending');
  const countMessagesEl = document.getElementById('modCountMessages');
  const countMediaEl = document.getElementById('modCountMedia');
  const countFlaggedEl = document.getElementById('modCountFlagged');
  const countSubsEl = document.getElementById('modCountSubs');
  const countHiddenEl = document.getElementById('modCountHidden');
  const countArchivedEl = document.getElementById('modCountArchived');
  const countDeletedEl = document.getElementById('modCountDeleted');

  let activeKey = '';
  let activeFilter = 'pending';
  let viewMode = 'deck';
  let searchQuery = '';
  let feedItems = [];
  let seenIds = new Set();
  let nextCursor = null;
  let isLoadingFeed = false;
  let safetyState = null;
  let autoArchiveEnabled = true;
  let activeCardIndex = 0;
  let toastTimer = null;
  let cardObserver = null;
  let autoArchiveTimers = new Map();
  let archivedSet = new Set();
  let blobUrlCache = new Map();
  let pendingDeleteConfirm = new Map();
  let inFlightBgCount = 0;
  let actionLog = [];

  try {
    const savedMode = localStorage.getItem(STORAGE_VIEW_MODE);
    if (savedMode === 'list' || savedMode === 'deck') viewMode = savedMode;
  } catch (_) {}

  try {
    const rawLog = sessionStorage.getItem(STORAGE_ACTION_LOG);
    if (rawLog) {
      const parsed = JSON.parse(rawLog);
      if (Array.isArray(parsed)) actionLog = parsed.slice(0, 80);
    }
  } catch (_) {}

  function saveActionLog() {
    try {
      sessionStorage.setItem(STORAGE_ACTION_LOG, JSON.stringify(actionLog.slice(0, 80)));
    } catch (_) {}
  }

  function getLatestUndoableEntry() {
    for (let i = 0; i < actionLog.length; i += 1) {
      if (!actionLog[i].undone && actionLog[i].undoEndpoint && actionLog[i].undoBody) {
        return actionLog[i];
      }
    }
    return null;
  }

  function updateLogHud() {
    if (logBtn) logBtn.textContent = 'Log (' + actionLog.length + ')';
    if (undoBtn) {
      const latest = getLatestUndoableEntry();
      undoBtn.disabled = !latest;
      undoBtn.title = latest ? ('Undo: ' + latest.actionLabel + ' (' + latest.subjectCode + ') [Z]') : 'No action to undo';
    }
    renderLogDrawer();
  }

  function renderLogDrawer() {
    if (!logListEl) return;
    logListEl.textContent = '';
    if (actionLog.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No actions recorded yet in this session.';
      logListEl.appendChild(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    actionLog.forEach(function (entry) {
      const row = document.createElement('div');
      row.className = 'mod-log-item' + (entry.undone ? ' is-undone' : '');

      const top = document.createElement('div');
      top.className = 'mod-log-item-top';
      const badge = document.createElement('span');
      badge.className = 'qa-badge';
      badge.textContent = entry.undone ? (entry.actionLabel + ' (Undone)') : entry.actionLabel;
      const meta = document.createElement('span');
      meta.className = 'comment-time';
      meta.textContent = (entry.subjectCode || '') + (entry.nickname ? (' · ' + entry.nickname) : '') + ' · ' + formatRelTime(entry.ts);
      top.appendChild(badge);
      top.appendChild(meta);

      const snip = document.createElement('div');
      snip.className = 'mod-log-item-body';
      snip.textContent = entry.snippet || entry.targetId;

      row.appendChild(top);
      row.appendChild(snip);

      if (!entry.undone && entry.undoEndpoint && entry.undoBody) {
        const uBtn = document.createElement('button');
        uBtn.type = 'button';
        uBtn.className = 'button outline compact-btn mod-log-undo-btn';
        uBtn.textContent = 'Undo (' + (entry.undoLabel || 'Revert') + ')';
        uBtn.addEventListener('click', function () {
          performUndo(entry);
        });
        row.appendChild(uBtn);
      }
      frag.appendChild(row);
    });
    logListEl.appendChild(frag);
  }

  function recordAction(entry) {
    const rec = Object.assign({
      logId: 'l_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      ts: new Date().toISOString(),
      undone: false
    }, entry);
    actionLog.unshift(rec);
    if (actionLog.length > 80) actionLog.length = 80;
    saveActionLog();
    updateLogHud();
    return rec;
  }

  function performUndo(entry) {
    if (!entry || entry.undone || !entry.undoEndpoint || !entry.undoBody) return;
    entry.undone = true;
    saveActionLog();
    updateLogHud();
    showToast('Undoing ' + entry.actionLabel + '...');

    // If card is still in DOM, un-dim it immediately
    const cardEl = deckFeed.querySelector('.mod-snap-card[data-item-id="' + entry.targetId + '"]');
    if (cardEl) {
      cardEl.classList.remove('is-handled');
      const hp = cardEl.querySelector('.mod-handled-pill');
      if (hp) hp.hidden = true;
      archivedSet.delete(entry.targetId);
    }

    runInBackground(function () {
      return modFetch(entry.undoEndpoint, {
        method: 'POST',
        body: entry.undoBody
      }).then(function (res) {
        if (res.ok) {
          showToast('Undid: ' + entry.actionLabel + ' -> ' + (entry.undoLabel || 'Reverted'));
          loadFeed(true);
        }
        return res;
      });
    }, function () {
      entry.undone = false;
      saveActionLog();
      updateLogHud();
    });
  }

  function setRailBtnLabel(btn, text, hotkey) {
    btn.textContent = '';
    const span = document.createElement('span');
    span.textContent = text;
    btn.appendChild(span);
    if (hotkey) {
      const kbd = document.createElement('kbd');
      kbd.className = 'mod-kbd';
      kbd.textContent = hotkey.toUpperCase();
      btn.appendChild(kbd);
    }
  }

  function runInBackground(reqFn, onFail) {
    inFlightBgCount += 1;
    updatePositionHud();
    Promise.resolve()
      .then(reqFn)
      .then(function (res) {
        if (!res || !res.ok) {
          const errMsg = (res && res.data && res.data.error) || 'Background sync failed';
          showToast(errMsg);
          if (typeof onFail === 'function') onFail();
        }
      })
      .catch(function () {
        showToast('Network error syncing action');
        if (typeof onFail === 'function') onFail();
      })
      .finally(function () {
        inFlightBgCount = Math.max(0, inFlightBgCount - 1);
        updatePositionHud();
      });
  }

  try {
    const savedPref = localStorage.getItem(STORAGE_AUTO_ARCHIVE);
    if (savedPref === '0') autoArchiveEnabled = false;
  } catch (_) {}

  function readSavedKey() {
    try {
      const s = sessionStorage.getItem(STORAGE_SESSION_KEY);
      if (s) return s.trim();
      const l = localStorage.getItem(STORAGE_LOCAL_KEY);
      if (l) return l.trim();
    } catch (_) {}
    return '';
  }

  function saveKey(key, persistLocal) {
    activeKey = key;
    try {
      sessionStorage.setItem(STORAGE_SESSION_KEY, key);
      if (persistLocal) localStorage.setItem(STORAGE_LOCAL_KEY, key);
      else localStorage.removeItem(STORAGE_LOCAL_KEY);
    } catch (_) {}
  }

  function clearKey() {
    activeKey = '';
    try {
      sessionStorage.removeItem(STORAGE_SESSION_KEY);
      localStorage.removeItem(STORAGE_LOCAL_KEY);
    } catch (_) {}
    blobUrlCache.forEach(function (url) {
      try { URL.revokeObjectURL(url); } catch (_) {}
    });
    blobUrlCache.clear();
  }

  let modCourseMap = null;
  let modCourseMapPromise = null;
  const modCourseQCache = new Map();
  const modCourseQPromises = new Map();

  function loadModCourseQuestions(code) {
    const clean = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!clean) return Promise.resolve(null);
    if (modCourseQCache.has(clean)) return Promise.resolve(modCourseQCache.get(clean));
    if (modCourseQPromises.has(clean)) return modCourseQPromises.get(clean);
    const p = fetch('/data/courses/' + encodeURIComponent(clean) + '.json', { cache: 'force-cache', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        modCourseQCache.set(clean, d || null);
        return d || null;
      })
      .catch(function () {
        modCourseQCache.set(clean, null);
        return null;
      });
    modCourseQPromises.set(clean, p);
    return p;
  }

  function renderModQuestionPreviews(hostEl, qRefs) {
    if (!hostEl || !Array.isArray(qRefs) || qRefs.length === 0) return;
    const seen = new Set();
    const uniq = [];
    for (let i = 0; i < qRefs.length && uniq.length < 3; i += 1) {
      const k = qRefs[i].code + '#' + qRefs[i].qRef;
      if (seen.has(k)) continue;
      seen.add(k);
      uniq.push(qRefs[i]);
    }
    if (uniq.length === 0) return;
    const wrap = document.createElement('div');
    wrap.className = 'mention-q-cards';
    hostEl.appendChild(wrap);
    uniq.forEach(function (ref) {
      loadModCourseQuestions(ref.code).then(function (data) {
        if (!wrap.isConnected || !data) return;
        const m = ref.qRef.match(/^(U?)(\d+)$/i);
        if (!m) return;
        const isU = Boolean(m[1]);
        const idx = parseInt(m[2], 10) - 1;
        const list = isU ? (data.unansweredQuestions || []) : (data.questions || []);
        const item = list[idx];
        if (!item) return;

        const card = document.createElement('a');
        card.className = 'mention-q-card';
        card.href = (data.canonicalPath || ('/courses/?q=' + encodeURIComponent(ref.code))) + '#q-' + ref.qRef.toLowerCase();
        card.target = '_blank';
        card.rel = 'noopener noreferrer';

        const top = document.createElement('div');
        top.className = 'mention-q-card-top';
        const refTag = document.createElement('strong');
        refTag.className = 'mention-q-card-ref';
        refTag.textContent = ref.code + ' · #' + ref.qRef;
        const badge = document.createElement('span');
        if (isU) {
          badge.className = item.brokenKey ? 'qa-badge is-broken-key' : 'qa-badge is-known-wrong';
          badge.textContent = item.brokenKey ? 'Broken Key' : 'Known Wrong';
        } else {
          badge.className = item.verified ? 'qa-badge is-verified' : 'qa-badge is-unverified';
          badge.textContent = item.verified ? 'Verified' : 'Unverified';
        }
        const openLbl = document.createElement('span');
        openLbl.className = 'mention-q-card-jump';
        openLbl.textContent = 'Open question';
        top.appendChild(refTag);
        top.appendChild(badge);
        top.appendChild(openLbl);

        const qEl = document.createElement('div');
        qEl.className = 'mention-q-card-q';
        qEl.textContent = String(item.question || '').slice(0, 180);

        const aEl = document.createElement('div');
        aEl.className = 'mention-q-card-a';
        if (!isU && item.answer) {
          const lbl = document.createElement('span');
          lbl.textContent = 'Stored Answer: ';
          const st = document.createElement('strong');
          st.textContent = String(item.answer).slice(0, 120);
          aEl.appendChild(lbl);
          aEl.appendChild(st);
        } else if (Array.isArray(item.wrongAnswers) && item.wrongAnswers.length > 0) {
          const lbl = document.createElement('span');
          lbl.textContent = 'Known Wrong: ';
          const st = document.createElement('strong');
          st.textContent = item.wrongAnswers.join(' | ').slice(0, 120);
          aEl.appendChild(lbl);
          aEl.appendChild(st);
        }

        card.appendChild(top);
        card.appendChild(qEl);
        if (aEl.childNodes.length > 0) card.appendChild(aEl);
        wrap.appendChild(card);
      });
    });
  }

  function loadModCourseMap() {
    if (modCourseMap) return Promise.resolve(modCourseMap);
    if (modCourseMapPromise) return modCourseMapPromise;
    modCourseMapPromise = fetch('/data/manifest.json', { cache: 'force-cache', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        const map = new Map();
        const courses = data && Array.isArray(data.courses) ? data.courses : [];
        courses.forEach(function (c) {
          if (c && c.code) {
            map.set(String(c.code).toUpperCase(), {
              code: String(c.code).toUpperCase(),
              title: String(c.title || c.code),
              href: String(c.canonicalPath || ('/courses/?q=' + encodeURIComponent(c.code)))
            });
          }
        });
        map.set('UNCATEGORIZED', { code: 'UNCATEGORIZED', title: 'Uncategorized Archive', href: '/courses/uncategorized/' });
        map.set('GENERAL', { code: 'GENERAL', title: 'General Forum', href: '/community?channel=GENERAL#siteForumSection' });
        map.set('TOOLKIT', { code: 'TOOLKIT', title: 'Help & Feedback', href: '/community?channel=TOOLKIT#siteForumSection' });
        map.set('HELP', { code: 'TOOLKIT', title: 'Help & Feedback', href: '/community?channel=TOOLKIT#siteForumSection' });
        map.set('SHS', { code: 'SHS', title: 'Senior High (SHS)', href: '/programs/senior-high-school' });
        modCourseMap = map;
        return map;
      })
      .catch(function () {
        modCourseMap = new Map();
        return modCourseMap;
      });
    return modCourseMapPromise;
  }

  function renderModRichText(el, rawText, fallbackSubjectCode, previewHostEl) {
    const text = String(rawText || '');
    el.textContent = text;
    if (!text || (!text.includes('@') && !text.includes('#') && !text.includes('study-tool-amaes.pages.dev'))) return;
    loadModCourseMap().then(function (map) {
      if (!el.isConnected) return;
      el.textContent = '';
      const qRefs = [];
      const tokenRe = /(https:\/\/study-tool-amaes\.pages\.dev\/[^\s<>()]+)|(^|[\s(\["'])@([A-Za-z0-9_-]{2,24})(?:#(U?\d{1,5}))?\b|(^|[\s(\["'])#(U?\d{1,5})\b/gi;
      let lastIdx = 0;
      let match;
      const ctxCode = String(fallbackSubjectCode || '').toUpperCase();
      while ((match = tokenRe.exec(text)) !== null) {
        if (match.index > lastIdx) {
          el.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
        }
        if (match[1]) {
          const urlStr = match[1].replace(/[.,!?;:]+$/, '');
          const trail = match[1].slice(urlStr.length);
          const a = document.createElement('a');
          a.className = 'mention-chip is-portal-link';
          a.href = urlStr;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          try {
            const u = new URL(urlStr);
            a.textContent = 'Portal · ' + u.pathname + (u.hash || '');
          } catch (_) {
            a.textContent = urlStr;
          }
          el.appendChild(a);
          if (trail) el.appendChild(document.createTextNode(trail));
        } else if (match[3]) {
          if (match[2]) el.appendChild(document.createTextNode(match[2]));
          const code = match[3].toUpperCase();
          const qRef = match[4] ? match[4].toUpperCase() : '';
          const entry = map.get(code);
          if (entry) {
            const a = document.createElement('a');
            a.className = 'mention-chip ' + (qRef ? 'is-question' : 'is-subject');
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.href = qRef ? (entry.href + '#q-' + qRef.toLowerCase()) : entry.href;
            a.textContent = qRef ? (entry.code + ' #' + qRef) : (entry.code + ' · ' + entry.title);
            el.appendChild(a);
            if (qRef && entry.code !== 'GENERAL' && entry.code !== 'TOOLKIT' && entry.code !== 'SHS') {
              qRefs.push({ code: entry.code, qRef: qRef });
            }
          } else {
            el.appendChild(document.createTextNode('@' + match[3] + (match[4] ? ('#' + match[4]) : '')));
          }
        } else if (match[6]) {
          if (match[5]) el.appendChild(document.createTextNode(match[5]));
          const qRef = match[6].toUpperCase();
          const entry = map.get(ctxCode);
          if (entry && ctxCode !== 'GENERAL' && ctxCode !== 'TOOLKIT' && ctxCode !== 'SHS') {
            const a = document.createElement('a');
            a.className = 'mention-chip is-question';
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.href = entry.href + '#q-' + qRef.toLowerCase();
            a.textContent = entry.code + ' #' + qRef;
            el.appendChild(a);
            qRefs.push({ code: entry.code, qRef: qRef });
          } else {
            el.appendChild(document.createTextNode('#' + match[6]));
          }
        }
        lastIdx = tokenRe.lastIndex;
      }
      if (lastIdx < text.length) {
        el.appendChild(document.createTextNode(text.slice(lastIdx)));
      }
      if (previewHostEl && qRefs.length > 0) {
        renderModQuestionPreviews(previewHostEl, qRefs);
      }
    });
  }

  function showToast(msg, undoEntry) {
    if (!toastEl) return;
    toastEl.textContent = '';
    const txt = document.createElement('span');
    txt.textContent = msg;
    toastEl.appendChild(txt);
    if (undoEntry && !undoEntry.undone && undoEntry.undoEndpoint) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mod-toast-undo-btn';
      btn.textContent = 'Undo (Z)';
      btn.addEventListener('click', function () {
        performUndo(undoEntry);
      });
      toastEl.appendChild(btn);
    }
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.hidden = true;
    }, undoEntry ? 4200 : 2400);
  }

  function formatRelTime(iso) {
    const ts = Date.parse(iso || '');
    if (!Number.isFinite(ts)) return '';
    const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diff < 60) return 'Just now';
    if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
    if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
    if (diff < 2592000) return Math.floor(diff / 86400) + 'd ago';
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatMb(bytes) {
    const mb = (Number(bytes || 0) / (1024 * 1024));
    return mb < 0.1 && bytes > 0 ? '<0.1 MB' : (mb.toFixed(1) + ' MB');
  }

  function modFetch(path, options) {
    const opts = options || {};
    const headers = Object.assign({
      Accept: 'application/json',
      Authorization: 'Bearer ' + activeKey
    }, opts.headers || {});
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    return fetch(RELAY_BASE_URL + path, {
      method: opts.method || 'GET',
      cache: 'no-store',
      headers: headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { ok: res.ok, status: res.status, data: data };
      });
    });
  }

  function updateAutoArchiveButton() {
    if (!autoArchiveBtn) return;
    autoArchiveBtn.textContent = autoArchiveEnabled ? 'Auto-Archive: ON' : 'Auto-Archive: OFF';
    autoArchiveBtn.setAttribute('aria-pressed', autoArchiveEnabled ? 'true' : 'false');
    autoArchiveBtn.classList.toggle('is-active', autoArchiveEnabled);
  }

  function applyViewMode(nextMode) {
    viewMode = nextMode === 'list' ? 'list' : 'deck';
    try { localStorage.setItem(STORAGE_VIEW_MODE, viewMode); } catch (_) {}
    if (deckFeed) deckFeed.classList.toggle('is-list-mode', viewMode === 'list');
    if (viewDeckBtn) {
      viewDeckBtn.classList.toggle('is-active', viewMode === 'deck');
      viewDeckBtn.setAttribute('aria-pressed', viewMode === 'deck' ? 'true' : 'false');
    }
    if (viewListBtn) {
      viewListBtn.classList.toggle('is-active', viewMode === 'list');
      viewListBtn.setAttribute('aria-pressed', viewMode === 'list' ? 'true' : 'false');
    }
  }

  function applySearchFilter() {
    const q = searchQuery.trim().toLowerCase();
    const cards = deckFeed ? deckFeed.querySelectorAll('.mod-snap-card') : [];
    let visibleCount = 0;
    cards.forEach(function (card) {
      const hay = card.getAttribute('data-search') || '';
      const match = !q || hay.indexOf(q) !== -1;
      card.hidden = !match;
      if (match) visibleCount += 1;
    });
    const prevEmpty = deckFeed ? deckFeed.querySelector('.mod-search-empty') : null;
    if (prevEmpty) prevEmpty.remove();
    if (q && visibleCount === 0 && feedItems.length > 0 && deckFeed) {
      const empty = document.createElement('div');
      empty.className = 'mod-empty-card mod-search-empty';
      empty.textContent = 'No loaded items matched "' + searchQuery.trim() + '".';
      deckFeed.appendChild(empty);
    }
    updateArchiveAllVisibility();
  }

  function updateArchiveAllVisibility() {
    if (!archiveAllBtn) return;
    if (activeFilter !== 'pending') {
      archiveAllBtn.hidden = true;
      return;
    }
    const safeCount = feedItems.filter(function (it) {
      return it.canAutoArchive && !archivedSet.has(it.id) && (it.itemType === 'comment' || it.itemType === 'request');
    }).length;
    archiveAllBtn.hidden = safeCount < 2;
    if (safeCount >= 2) {
      archiveAllBtn.textContent = 'Archive ' + safeCount + ' Safe';
    }
  }

  function resolveLiveUrlForItem(item) {
    if (!item || item.itemType === 'submission') return '';
    if (item.itemType === 'message') return item.pagePath || '';
    const code = String(item.subjectCode || '').toUpperCase();
    if (item.itemType === 'request') return '/community#requests';
    const hash = '#comment-' + encodeURIComponent(item.id);
    if (code === 'GENERAL' || code === 'TOOLKIT' || code === 'SHS') {
      return '/community?channel=' + encodeURIComponent(code) + hash;
    }
    if (modCourseMap && modCourseMap.has(code)) {
      return modCourseMap.get(code).href + hash;
    }
    return '/courses/?q=' + encodeURIComponent(code);
  }

  function syncModThemeColorScheme() {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const resolved = isLight ? 'light' : 'dark';
    if (document.documentElement && document.documentElement.style) {
      document.documentElement.style.colorScheme = resolved;
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isLight ? '#fafafa' : '#0c0d10');
    }
  }

  function updateThemeButtonLabel() {
    syncModThemeColorScheme();
    if (!themeBtn) return;
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    themeBtn.textContent = isLight ? 'Dark Mode' : 'Light Mode';
  }
  syncModThemeColorScheme();

  function collectModBackgroundSiblings(modalEl) {
    const targets = [];
    if (!document.body || !modalEl) return targets;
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

  function getModFocusables(modalEl) {
    if (!modalEl || typeof modalEl.querySelectorAll !== 'function') return [];
    const selector = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), details > summary, [tabindex]:not([tabindex="-1"])';
    let list = [];
    try {
      list = Array.from(modalEl.querySelectorAll(selector));
    } catch (_) {
      return [];
    }
    return list.filter(function (el) {
      if (!el || el.hidden || el.disabled) return false;
      if (el.getAttribute && (el.getAttribute('aria-hidden') === 'true' || el.getAttribute('tabindex') === '-1')) return false;
      if (el.closest && (el.closest('[hidden]') || el.closest('[inert]'))) return false;
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        try {
          const st = window.getComputedStyle(el);
          if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
        } catch (_) {}
      }
      return true;
    });
  }

  function trapModFocus(modalEl, opts) {
    if (!modalEl) return { release: function () {} };
    const options = opts || {};
    const prevActive = document.activeElement || null;
    const onClose = typeof options.onClose === 'function' ? options.onClose : null;

    if (typeof modalEl.setAttribute === 'function') {
      modalEl.setAttribute('aria-modal', 'true');
    }

    const isolated = [];
    collectModBackgroundSiblings(modalEl).forEach(function (sib) {
      const rec = {
        el: sib,
        hadInert: Boolean(sib.inert),
        hadAriaHidden: sib.getAttribute ? sib.getAttribute('aria-hidden') : null,
        canToggleAriaHidden: typeof sib.removeAttribute === 'function'
      };
      if ('inert' in sib || (typeof HTMLElement !== 'undefined' && HTMLElement.prototype && 'inert' in HTMLElement.prototype)) {
        try { sib.inert = true; } catch (_) {}
      }
      if (rec.canToggleAriaHidden && typeof sib.setAttribute === 'function') {
        try { sib.setAttribute('aria-hidden', 'true'); } catch (_) {}
      }
      isolated.push(rec);
    });

    if (options.initialFocus && typeof options.initialFocus.focus === 'function') {
      try { options.initialFocus.focus(); } catch (_) {}
    } else {
      const focusables = getModFocusables(modalEl);
      if (focusables[0] && typeof focusables[0].focus === 'function') {
        try { focusables[0].focus(); } catch (_) {}
      }
    }

    function onKeyDown(ev) {
      if (!ev) return;
      if (ev.key === 'Escape') {
        if (ev.defaultPrevented) return;
        if (onClose) {
          ev.preventDefault();
          onClose();
        }
        return;
      }
      if (ev.key === 'Tab') {
        const focusables = getModFocusables(modalEl);
        if (focusables.length === 0) {
          ev.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        const inside = Boolean(active && modalEl.contains && modalEl.contains(active));
        if (ev.shiftKey) {
          if (!inside || active === first) {
            ev.preventDefault();
            last.focus();
          }
        } else if (!inside || active === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', onKeyDown);
    let released = false;
    return {
      release: function () {
        if (released) return;
        released = true;
        document.removeEventListener('keydown', onKeyDown);
        isolated.forEach(function (rec) {
          if ('inert' in rec.el || (typeof HTMLElement !== 'undefined' && HTMLElement.prototype && 'inert' in HTMLElement.prototype)) {
            try { rec.el.inert = rec.hadInert; } catch (_) {}
          }
          if (rec.canToggleAriaHidden) {
            try {
              if (rec.hadAriaHidden === null) rec.el.removeAttribute('aria-hidden');
              else rec.el.setAttribute('aria-hidden', rec.hadAriaHidden);
            } catch (_) {}
          }
        });
        const target = options.returnFocusTo || prevActive;
        if (target && target.isConnected !== false && typeof target.focus === 'function') {
          try { target.focus(); } catch (_) {}
        }
      }
    };
  }

  function bindModTablistKeyboard(tablistEl, selector) {
    if (!tablistEl || typeof tablistEl.addEventListener !== 'function') return;
    const sel = selector || '[role="tab"]';
    tablistEl.addEventListener('keydown', function (ev) {
      const key = ev && ev.key;
      if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End') return;
      const tabs = Array.from(tablistEl.querySelectorAll(sel)).filter(function (t) { return !t.hidden && !t.disabled; });
      if (tabs.length === 0) return;
      let idx = tabs.indexOf(document.activeElement);
      if (idx === -1 && ev.target && ev.target.closest) idx = tabs.indexOf(ev.target.closest(sel));
      if (idx === -1) return;
      let nextIdx = idx;
      if (key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
      else if (key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (key === 'Home') nextIdx = 0;
      else if (key === 'End') nextIdx = tabs.length - 1;
      ev.preventDefault();
      tabs[nextIdx].focus();
      tabs[nextIdx].click();
    });
  }

  function updateHud(snapshot) {
    if (!snapshot) return;
    if (snapshot.safety) {
      safetyState = snapshot.safety;
      const writes = Number(safetyState.dailyWrites || 0);
      const cap = Number(safetyState.dailyWriteCap || 70000);
      const writePct = Math.min(100, Math.round((writes / Math.max(1, cap)) * 100));
      if (writesMeter) {
        writesMeter.textContent = writes.toLocaleString('en-US') + ' / ' + cap.toLocaleString('en-US');
        writesMeter.classList.toggle('is-warn', writes >= cap * 0.75);
      }
      if (writesBar) {
        writesBar.style.width = writePct + '%';
        writesBar.classList.toggle('is-warn', writes >= cap * 0.75);
      }

      const mBytes = Number(safetyState.mediaBytes || 0);
      const mCap = Number(safetyState.mediaCapBytes || (300 * 1024 * 1024));
      const mediaPct = Math.min(100, Math.round((mBytes / Math.max(1, mCap)) * 100));
      if (mediaMeter) {
        mediaMeter.textContent = formatMb(mBytes) + ' / ' + Math.round(mCap / (1024 * 1024)) + ' MB';
        mediaMeter.classList.toggle('is-warn', mBytes >= mCap * 0.75);
      }
      if (mediaBar) {
        mediaBar.style.width = mediaPct + '%';
        mediaBar.classList.toggle('is-warn', mBytes >= mCap * 0.75);
      }

      const paused = Boolean(safetyState.communityReadOnly);
      if (pauseBtn) {
        pauseBtn.textContent = paused ? 'Community: PAUSED' : 'Community: Live';
        pauseBtn.classList.toggle('is-danger-pill', paused);
      }
      if (statusChip) {
        statusChip.textContent = paused ? 'PAUSED' : 'Live';
        statusChip.classList.toggle('is-warn', paused);
      }

      if (preApproveBtn) {
        const preApprove = Boolean(safetyState.requireImagePreApproval);
        preApproveBtn.textContent = preApprove ? 'Images: Pre-Approve' : 'Images: Auto-Show';
        preApproveBtn.classList.toggle('is-active', preApprove);
      }
    }
    if (snapshot.counts) {
      const c = snapshot.counts;
      const totalQueue = Number(c.unreviewedComments || 0) + Number(c.unreviewedRequests || 0) + Number(c.pendingSubmissions || 0) + Number(c.unreadMessages || 0);
      countPendingEl.textContent = totalQueue > 0 ? (' (' + totalQueue + ')') : '';
      if (countMessagesEl) countMessagesEl.textContent = Number(c.unreadMessages || 0) > 0 ? (' (' + c.unreadMessages + ')') : '';
      countMediaEl.textContent = Number(c.pendingMedia || 0) > 0 ? (' (' + c.pendingMedia + ')') : '';
      countFlaggedEl.textContent = Number(c.flagged || 0) > 0 ? (' (' + c.flagged + ')') : '';
      countSubsEl.textContent = Number(c.pendingSubmissions || 0) > 0 ? (' (' + c.pendingSubmissions + ')') : '';
      if (countHiddenEl) countHiddenEl.textContent = Number(c.hidden || 0) > 0 ? (' (' + c.hidden + ')') : '';
      if (countArchivedEl) countArchivedEl.textContent = Number(c.archived || 0) > 0 ? (' (' + c.archived + ')') : '';
      if (countDeletedEl) countDeletedEl.textContent = Number(c.deleted || 0) > 0 ? (' (' + c.deleted + ')') : '';
    }
  }

  function updatePositionHud() {
    if (!posBadge) return;
    const total = feedItems.length;
    const cur = total === 0 ? 0 : Math.min(total, activeCardIndex + 1);
    posBadge.textContent = cur + ' / ' + total + (inFlightBgCount > 0 ? (' · Syncing ' + inFlightBgCount) : '');
  }

  function scrollToCardIndex(idx, direction) {
    const cards = deckFeed.querySelectorAll('.mod-snap-card');
    if (cards.length === 0) return;
    let target = idx;
    if (direction === 1 || direction === -1) {
      while (target >= 0 && target < cards.length && cards[target].hidden) {
        target += direction;
      }
    }
    if (target < 0 || target >= cards.length || cards[target].hidden) return;
    activeCardIndex = target;
    updatePositionHud();
    cards[target].scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function base64ToBlobUrl(b64, mimeType) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: mimeType || 'image/webp' });
    return URL.createObjectURL(blob);
  }

  function loadProtectedMediaInto(mediaId, imgEl, statusEl) {
    if (blobUrlCache.has(mediaId)) {
      imgEl.src = blobUrlCache.get(mediaId);
      imgEl.hidden = false;
      if (statusEl) statusEl.textContent = '';
      return;
    }
    if (statusEl) statusEl.textContent = 'Loading private preview...';
    modFetch('/admin/community/media/' + encodeURIComponent(mediaId))
      .then(function (res) {
        if (!res.ok || !res.data || !res.data.dataBase64) {
          if (statusEl) statusEl.textContent = 'Preview unavailable or already purged.';
          return;
        }
        const objUrl = base64ToBlobUrl(res.data.dataBase64, res.data.mimeType);
        blobUrlCache.set(mediaId, objUrl);
        imgEl.src = objUrl;
        imgEl.hidden = false;
        if (statusEl) {
          statusEl.textContent = Math.max(1, Math.round((res.data.sizeBytes || 0) / 1024)) + ' KB · ' +
            res.data.mimeType + ' · status: ' + res.data.status;
        }
      })
      .catch(function () {
        if (statusEl) statusEl.textContent = 'Failed to load private preview.';
      });
  }

  function loadProtectedSubmissionFileInto(subId, fileId, hostEl) {
    const cacheKey = subId + ':' + fileId;
    if (blobUrlCache.has(cacheKey)) {
      const img = document.createElement('img');
      img.src = blobUrlCache.get(cacheKey);
      img.className = 'mod-media-preview-img';
      hostEl.textContent = '';
      hostEl.appendChild(img);
      return;
    }
    hostEl.textContent = 'Loading attachment...';
    modFetch('/admin/community/submissions/' + encodeURIComponent(subId) + '/files/' + encodeURIComponent(fileId))
      .then(function (res) {
        if (!res.ok || !res.data || !res.data.dataBase64) {
          hostEl.textContent = 'Attachment unavailable or purged.';
          return;
        }
        const objUrl = base64ToBlobUrl(res.data.dataBase64, res.data.mimeType);
        blobUrlCache.set(cacheKey, objUrl);
        hostEl.textContent = '';
        if (String(res.data.mimeType || '').startsWith('image/')) {
          const img = document.createElement('img');
          img.src = objUrl;
          img.alt = res.data.fileName || 'Submission image';
          img.className = 'mod-media-preview-img';
          hostEl.appendChild(img);
        } else {
          const link = document.createElement('a');
          link.href = objUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.className = 'button outline compact-btn';
          link.textContent = 'Open PDF (' + res.data.fileName + ')';
          hostEl.appendChild(link);
        }
      })
      .catch(function () {
        hostEl.textContent = 'Failed to load attachment.';
      });
  }

  function archiveCardIfEligible(item, cardEl) {
    if (!autoArchiveEnabled || activeFilter !== 'pending') return;
    if (!item || !item.canAutoArchive || archivedSet.has(item.id)) return;
    archivedSet.add(item.id);
    modFetch('/admin/community/review-ack', {
      method: 'POST',
      body: { items: [{ targetType: item.itemType, targetId: item.id }] }
    }).then(function (res) {
      if (res.ok && res.data && res.data.archivedCount > 0) {
        item.reviewedAt = res.data.reviewedAt;
        item.canAutoArchive = false;
        if (cardEl) cardEl.classList.add('is-handled');
        const badge = cardEl ? cardEl.querySelector('.mod-handled-pill') : null;
        if (badge) {
          badge.hidden = false;
          badge.textContent = 'Auto-Archived';
        }
        recordAction({
          itemType: item.itemType,
          targetId: item.id,
          subjectCode: item.subjectCode,
          nickname: item.nickname,
          snippet: String(item.title || item.subjectTitle || item.body || '[Attachment]').replace(/\s+/g, ' ').slice(0, 90),
          actionLabel: 'Auto-Archived',
          undoLabel: 'Unarchive',
          undoEndpoint: '/admin/community/moderate',
          undoBody: { targetType: item.itemType, targetId: item.id, action: 'unarchive' }
        });
      }
    }).catch(function () {});
  }

  function setupCardObserver() {
    if (cardObserver) cardObserver.disconnect();
    if (!('IntersectionObserver' in window)) return;
    cardObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        const cardEl = entry.target;
        const idx = Number(cardEl.getAttribute('data-card-index') || 0);
        const item = feedItems[idx];
        if (!item) return;

        if (entry.isIntersecting && entry.intersectionRatio >= 0.55) {
          activeCardIndex = idx;
          updatePositionHud();
          // Infinite scroll trigger when 3 cards from bottom
          if (nextCursor && !isLoadingFeed && idx >= feedItems.length - 3) {
            loadFeed(false);
          }
          // Cancel pending leave-timer if user scrolled back up
          if (autoArchiveTimers.has(item.id)) {
            clearTimeout(autoArchiveTimers.get(item.id));
            autoArchiveTimers.delete(item.id);
          }
        } else if (!entry.isIntersecting && entry.boundingClientRect.top < 0) {
          // Card scrolled upward out of viewport -> auto-archive safe reviewed items after 1.1s
          if (autoArchiveEnabled && item.canAutoArchive && !archivedSet.has(item.id)) {
            const t = setTimeout(function () {
              autoArchiveTimers.delete(item.id);
              archiveCardIfEligible(item, cardEl);
            }, 1100);
            autoArchiveTimers.set(item.id, t);
          }
        }
      });
    }, { root: deckFeed, threshold: [0.1, 0.55] });

    deckFeed.querySelectorAll('.mod-snap-card').forEach(function (el) {
      cardObserver.observe(el);
    });
  }

  function toggleRepliesDrawer(item, drawerEl, btnEl) {
    if (!drawerEl.hidden) {
      drawerEl.hidden = true;
      return;
    }
    drawerEl.hidden = false;
    if (drawerEl.getAttribute('data-loaded') === '1') return;
    drawerEl.textContent = 'Loading replies...';
    const rootId = item.rootId || item.id;
    modFetch('/admin/community/thread/' + encodeURIComponent(rootId))
      .then(function (res) {
        if (!res.ok || !res.data || !Array.isArray(res.data.comments)) {
          drawerEl.textContent = 'Could not load thread replies.';
          return;
        }
        drawerEl.setAttribute('data-loaded', '1');
        drawerEl.textContent = '';
        const list = res.data.comments;
        if (btnEl) setRailBtnLabel(btnEl, 'Replies (' + Math.max(0, list.length - 1) + ')', 's');
        if (list.length <= 1) {
          const empty = document.createElement('div');
          empty.className = 'comment-time';
          empty.textContent = 'No replies in this thread yet.';
          drawerEl.appendChild(empty);
          return;
        }
        const frag = document.createDocumentFragment();
        list.forEach(function (c) {
          const row = document.createElement('div');
          row.className = 'mod-thread-reply' + (c.id === item.id ? ' is-current' : '') + (c.status !== 'active' ? ' is-dim' : '');
          row.style.marginLeft = (Math.min(3, Number(c.depth || 0)) * 12) + 'px';

          const head = document.createElement('div');
          head.className = 'mod-thread-reply-head';
          const who = document.createElement('strong');
          who.textContent = c.nickname + (c.authorRole === 'maintainer' ? ' [Maintainer]' : '');
          const meta = document.createElement('span');
          meta.className = 'comment-time';
          meta.textContent = formatRelTime(c.createdAt) + (c.status !== 'active' ? (' · ' + c.status) : '');
          head.appendChild(who);
          head.appendChild(meta);

          const body = document.createElement('p');
          body.className = 'mod-thread-reply-body';
          renderModRichText(body, c.body || (c.media ? '[Media attachment]' : ''), item.subjectCode);

          const acts = document.createElement('div');
          acts.className = 'mod-thread-reply-actions';
          const toggleHideBtn = document.createElement('button');
          toggleHideBtn.type = 'button';
          toggleHideBtn.className = 'comment-action-btn';
          toggleHideBtn.textContent = c.status === 'hidden' ? 'Restore' : 'Hide';
          toggleHideBtn.addEventListener('click', function () {
            const act = c.status === 'hidden' ? 'restore' : 'hide';
            toggleHideBtn.disabled = true;
            modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'comment', targetId: c.id, action: act }
            }).then(function (mRes) {
              if (mRes.ok) {
                c.status = act === 'hide' ? 'hidden' : 'active';
                toggleHideBtn.textContent = c.status === 'hidden' ? 'Restore' : 'Hide';
                row.classList.toggle('is-dim', c.status !== 'active');
                showToast('Reply ' + (act === 'hide' ? 'hidden' : 'restored'));
              }
            }).finally(function () { toggleHideBtn.disabled = false; });
          });
          acts.appendChild(toggleHideBtn);

          row.appendChild(head);
          row.appendChild(body);
          row.appendChild(acts);
          frag.appendChild(row);
        });
        drawerEl.appendChild(frag);
      })
      .catch(function () {
        drawerEl.textContent = 'Network error loading replies.';
      });
  }

  function renderModCard(item, idx) {
    const card = document.createElement('article');
    card.className = 'mod-snap-card' + (item.reviewedAt && activeFilter === 'pending' ? ' is-handled' : '');
    card.setAttribute('data-card-index', String(idx));
    card.setAttribute('data-item-id', item.id);
    const repliesSearchText = Array.isArray(item.replies)
      ? item.replies.map(function (r) { return (r && r.body) || ''; }).join(' ')
      : '';
    card.setAttribute('data-search', [
      item.id || '',
      item.category || '',
      item.contactHint || '',
      item.pagePath || '',
      item.subjectCode || '',
      item.subjectTitle || '',
      item.title || '',
      item.flair || '',
      item.nickname || '',
      item.body || '',
      repliesSearchText,
      item.status || ''
    ].join(' ').toLowerCase());

    const inner = document.createElement('div');
    inner.className = 'mod-card-inner';

    const mainCol = document.createElement('div');
    mainCol.className = 'mod-card-main';

    // Top metadata badges
    const metaRow = document.createElement('div');
    metaRow.className = 'mod-card-meta';

    const DM_CATEGORIES = {
      general: 'General',
      bug: 'Bug Report',
      wrong_answer: 'Wrong Answer',
      takedown: 'Takedown',
      feedback: 'Feedback',
      site_rating: 'Site Rating',
      other: 'Other'
    };

    const typePill = document.createElement('span');
    typePill.className = 'qa-badge' + (item.itemType === 'message' && item.category === 'takedown' ? ' is-danger-badge' : '');
    if (item.itemType === 'comment') {
      typePill.textContent = (item.subjectCode || 'FORUM') + (item.parentId ? ' · Reply' : ' · Thread');
    } else if (item.itemType === 'request') {
      typePill.textContent = 'Request · ' + item.subjectCode;
    } else if (item.itemType === 'message') {
      typePill.textContent = item.category === 'site_rating'
        ? 'Rating Feedback'
        : ('Ticket · ' + (DM_CATEGORIES[item.category] || 'General'));
    } else {
      typePill.textContent = 'Contribution · ' + item.subjectCode;
    }
    metaRow.appendChild(typePill);

    if (item.itemType === 'message') {
      const idPill = document.createElement('span');
      idPill.className = 'comment-guest-tag';
      idPill.textContent = item.id;
      metaRow.appendChild(idPill);
    }

    if (item.isPinned) {
      const pinPill = document.createElement('span');
      pinPill.className = 'comment-guest-tag is-pinned';
      pinPill.textContent = 'Pinned';
      metaRow.appendChild(pinPill);
    }
    if (item.flair) {
      const flairPill = document.createElement('span');
      flairPill.className = 'comment-flair-pill' + (item.flair === 'Megathread' ? ' is-megathread' : '');
      flairPill.textContent = item.flair;
      metaRow.appendChild(flairPill);
    }
    if (item.media && (item.media.status === 'pending' || item.media.status === 'unreviewed')) {
      const mPill = document.createElement('span');
      mPill.className = 'qa-badge is-coming-soon';
      mPill.textContent = item.media.status === 'pending' ? 'Pending Image Approval' : 'Unmoderated Image (Blurred)';
      metaRow.appendChild(mPill);
    }
    if (Number(item.flagCount || 0) > 0) {
      const fPill = document.createElement('span');
      fPill.className = 'qa-badge is-danger-badge';
      fPill.textContent = item.flagCount + (item.flagCount === 1 ? ' flag' : ' flags');
      metaRow.appendChild(fPill);
    }
    if (item.status && item.status !== 'active' && item.status !== 'open') {
      const sPill = document.createElement('span');
      sPill.className = 'comment-guest-tag';
      sPill.textContent = item.status;
      metaRow.appendChild(sPill);
    }
    const handledPill = document.createElement('span');
    handledPill.className = 'comment-guest-tag is-maintainer mod-handled-pill';
    handledPill.hidden = !item.reviewedAt;
    handledPill.textContent = 'Archived';
    metaRow.appendChild(handledPill);

    const liveHref = resolveLiveUrlForItem(item);
    if (liveHref) {
      const openLive = document.createElement('a');
      openLive.className = 'mod-open-live-link';
      openLive.href = liveHref;
      openLive.target = '_blank';
      openLive.rel = 'noopener noreferrer';
      openLive.textContent = item.itemType === 'message' ? ('From: ' + liveHref) : 'Open live';
      metaRow.appendChild(openLive);
    }

    const authorRow = document.createElement('div');
    authorRow.className = 'mod-card-author';
    const who = document.createElement('strong');
    who.textContent = item.nickname || 'Guest';
    authorRow.appendChild(who);
    if (item.authorRole === 'maintainer') {
      const mTag = document.createElement('span');
      mTag.className = 'comment-guest-tag is-maintainer';
      mTag.textContent = 'Maintainer';
      authorRow.appendChild(mTag);
    }
    const when = document.createElement('span');
    when.className = 'comment-time';
    when.textContent = formatRelTime(item.createdAt) + (Number.isFinite(item.upvotes) ? (' · ' + item.upvotes + ' upvotes') : '');
    authorRow.appendChild(when);

    mainCol.appendChild(metaRow);
    mainCol.appendChild(authorRow);

    if (item.parentPreview) {
      const parentBox = document.createElement('div');
      parentBox.className = 'mod-parent-quote';
      parentBox.textContent = 'Replying to ' + item.parentPreview.nickname + ': "' + item.parentPreview.body + '"';
      mainCol.appendChild(parentBox);
    }

    if (item.subjectTitle || item.title) {
      const titleH = document.createElement('h3');
      titleH.className = 'mod-card-title';
      titleH.textContent = item.subjectTitle
        ? (item.subjectCode + ' — ' + item.subjectTitle)
        : item.title;
      mainCol.appendChild(titleH);
    }

    if (item.body && item.itemType !== 'message') {
      const bodyP = document.createElement('p');
      bodyP.className = 'mod-card-body';
      const modQHost = document.createElement('div');
      modQHost.className = 'mention-q-host';
      renderModRichText(bodyP, item.body, item.subjectCode, modQHost);
      mainCol.appendChild(bodyP);
      mainCol.appendChild(modQHost);
    }

    // Two-way private support ticket conversation view
    let ticketReplyForm = null;
    let ticketReplyInput = null;
    if (item.itemType === 'message') {
      if (item.contactHint) {
        const infoRow = document.createElement('div');
        infoRow.className = 'mod-ticket-info-row';
        const hintChip = document.createElement('span');
        hintChip.className = 'mod-ticket-chip';
        const isEmailHint = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.contactHint);
        hintChip.textContent = (isEmailHint ? 'Email: ' : 'Contact: ') + item.contactHint;
        const copyContactBtn = document.createElement('button');
        copyContactBtn.type = 'button';
        copyContactBtn.className = 'button outline compact-btn';
        copyContactBtn.textContent = isEmailHint ? 'Copy Email' : 'Copy';
        copyContactBtn.addEventListener('click', function () {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(item.contactHint).then(function () {
              showToast(isEmailHint ? 'Email copied' : 'Contact copied');
            }).catch(function () {});
          }
        });
        infoRow.appendChild(hintChip);
        infoRow.appendChild(copyContactBtn);
        mainCol.appendChild(infoRow);
      }

      const threadBox = document.createElement('div');
      threadBox.className = 'mod-ticket-thread';

      function loadModTicketAttachmentInto(ticketId, att, btnEl, slotEl) {
        const isImg = String(att.mimeType || '').startsWith('image/');
        const cacheKey = 'tk:' + ticketId + ':' + att.fileId;
        if (isImg && blobUrlCache.has(cacheKey)) {
          slotEl.textContent = '';
          const img = document.createElement('img');
          img.src = blobUrlCache.get(cacheKey);
          img.alt = att.fileName || 'Attachment';
          img.className = 'mod-media-preview-img';
          slotEl.appendChild(img);
          btnEl.hidden = true;
          return;
        }
        btnEl.disabled = true;
        modFetch('/admin/community/messages/' + encodeURIComponent(ticketId) + '/files/' + encodeURIComponent(att.fileId))
          .then(function (res) {
            if (!res.ok || !res.data || !res.data.dataBase64) {
              slotEl.textContent = 'Attachment unavailable or already purged.';
              return;
            }
            const url = base64ToBlobUrl(res.data.dataBase64, res.data.mimeType);
            if (isImg) {
              blobUrlCache.set(cacheKey, url);
              slotEl.textContent = '';
              const img = document.createElement('img');
              img.src = url;
              img.alt = res.data.fileName || 'Attachment';
              img.className = 'mod-media-preview-img';
              slotEl.appendChild(img);
              btnEl.hidden = true;
            } else {
              const a = document.createElement('a');
              a.href = url;
              a.download = res.data.fileName || 'document';
              document.body.appendChild(a);
              a.click();
              a.remove();
              setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
            }
          })
          .catch(function () {
            slotEl.textContent = 'Failed to load attachment.';
          })
          .finally(function () {
            if (btnEl.isConnected && !btnEl.hidden) btnEl.disabled = false;
          });
      }

      function appendTicketBubble(senderRole, senderLabel, bodyText, createdAtIso, attachments) {
        const isMaint = senderRole === 'maintainer';
        const bubble = document.createElement('div');
        bubble.className = 'contact-bubble ' + (isMaint ? 'is-maintainer' : 'is-user');
        const bHead = document.createElement('div');
        bHead.className = 'contact-bubble-head';
        const whoEl = document.createElement('strong');
        whoEl.textContent = isMaint ? 'AMAES Maintainer' : (senderLabel || 'Anonymous');
        const tEl = document.createElement('span');
        tEl.textContent = formatRelTime(createdAtIso);
        bHead.appendChild(whoEl);
        bHead.appendChild(tEl);
        const bBody = document.createElement('div');
        bBody.className = 'contact-bubble-body';
        bBody.textContent = bodyText || '';
        bubble.appendChild(bHead);
        bubble.appendChild(bBody);

        if (Array.isArray(attachments) && attachments.length > 0) {
          const attHost = document.createElement('div');
          attHost.className = 'contact-bubble-attachments';
          attachments.forEach(function (att) {
            const attRow = document.createElement('div');
            attRow.className = 'contact-bubble-att-item';
            const isImg = String(att.mimeType || '').startsWith('image/');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'button outline compact-btn';
            btn.textContent = (isImg ? 'Preview ' : 'Download ') + att.fileName + ' (' + Math.max(1, Math.round((att.sizeBytes || 0) / 1024)) + ' KB)';
            const slot = document.createElement('div');
            btn.addEventListener('click', function () {
              loadModTicketAttachmentInto(item.id, att, btn, slot);
            });
            attRow.appendChild(btn);
            attRow.appendChild(slot);
            attHost.appendChild(attRow);
          });
          bubble.appendChild(attHost);
        }

        threadBox.appendChild(bubble);
      }

      appendTicketBubble('user', item.nickname, item.body, item.openedAt || item.createdAt, item.attachments);
      if (Array.isArray(item.replies)) {
        item.replies.forEach(function (rep) {
          appendTicketBubble(rep.senderRole, rep.senderLabel, rep.body, rep.createdAt, rep.attachments);
        });
      }
      mainCol.appendChild(threadBox);

      ticketReplyForm = document.createElement('form');
      ticketReplyForm.className = 'mod-maintainer-reply';
      ticketReplyForm.hidden = item.status === 'archived' || item.status === 'deleted';
      const ticketReplyId = 'modTicketReply_' + String(item.id || idx).replace(/[^a-zA-Z0-9_-]/g, '');
      const ticketReplyLabel = document.createElement('label');
      ticketReplyLabel.className = 'sr-only';
      ticketReplyLabel.setAttribute('for', ticketReplyId);
      ticketReplyLabel.textContent = 'Reply privately to ticket ' + item.id;
      ticketReplyInput = document.createElement('textarea');
      ticketReplyInput.id = ticketReplyId;
      ticketReplyInput.rows = 2;
      ticketReplyInput.maxLength = 2000;
      ticketReplyInput.placeholder = 'Reply privately to this ticket as AMAES Maintainer...';
      ticketReplyInput.setAttribute('aria-label', 'Reply privately to ticket ' + item.id);
      const closeChkRow = document.createElement('label');
      closeChkRow.className = 'guest-remember-row';
      const closeChk = document.createElement('input');
      closeChk.type = 'checkbox';
      const closeSpan = document.createElement('span');
      closeSpan.textContent = 'Close ticket after sending reply';
      closeChkRow.appendChild(closeChk);
      closeChkRow.appendChild(closeSpan);

      const tFoot = document.createElement('div');
      tFoot.className = 'comment-composer-foot';
      const tCancel = document.createElement('button');
      tCancel.type = 'button';
      tCancel.className = 'button outline compact-btn';
      tCancel.textContent = 'Hide Reply';
      tCancel.addEventListener('click', function () { ticketReplyForm.hidden = true; });
      const tSend = document.createElement('button');
      tSend.type = 'submit';
      tSend.className = 'button primary compact-btn';
      tSend.textContent = 'Send Ticket Reply';
      tFoot.appendChild(tCancel);
      tFoot.appendChild(tSend);

      ticketReplyForm.appendChild(ticketReplyLabel);
      ticketReplyForm.appendChild(ticketReplyInput);
      ticketReplyForm.appendChild(closeChkRow);
      ticketReplyForm.appendChild(tFoot);

      ticketReplyForm.addEventListener('submit', function (e) {
        e.preventDefault();
        const bodyVal = ticketReplyInput.value.trim();
        if (!bodyVal) {
          showToast('Enter a reply message.');
          return;
        }
        tSend.disabled = true;
        modFetch('/admin/community/messages/' + encodeURIComponent(item.id) + '/reply', {
          method: 'POST',
          body: { body: bodyVal, closeTicket: closeChk.checked }
        }).then(function (res) {
          if (res.ok && res.data && res.data.reply) {
            appendTicketBubble('maintainer', 'AMAES Maintainer', res.data.reply.body, res.data.reply.createdAt);
            threadBox.scrollTop = threadBox.scrollHeight;
            ticketReplyInput.value = '';
            item.status = res.data.status || 'replied';
            if (closeChk.checked) {
              ticketReplyForm.hidden = true;
              card.classList.add('is-handled');
              handledPill.hidden = false;
              handledPill.textContent = 'Closed';
            } else {
              handledPill.hidden = false;
              handledPill.textContent = 'Replied';
            }
            showToast(closeChk.checked ? 'Replied & closed ticket' : 'Private reply sent to ticket');
            modFetch('/admin/community/health').then(function (hRes) {
              if (hRes.ok && hRes.data) updateHud(hRes.data);
            }).catch(function () {});
          } else {
            showToast((res.data && res.data.error) || 'Failed to send reply');
          }
        }).finally(function () { tSend.disabled = false; });
      });

      mainCol.appendChild(ticketReplyForm);
    }

    // Media preview area (comment GIF / uploaded WebP / image link)
    if (item.media && item.media.type) {
      const mediaBox = document.createElement('div');
      mediaBox.className = 'mod-media-box';
      const mediaStatus = document.createElement('div');
      mediaStatus.className = 'comment-time';
      const img = document.createElement('img');
      img.className = 'mod-media-preview-img';
      img.referrerPolicy = 'no-referrer';
      img.alt = item.media.alt || 'Media attachment';

      if (item.media.type === 'image_upload' && item.media.mediaId) {
        img.hidden = true;
        mediaBox.appendChild(img);
        mediaBox.appendChild(mediaStatus);
        loadProtectedMediaInto(item.media.mediaId, img, mediaStatus);
      } else if (item.media.url) {
        let hostLabel = '';
        try { hostLabel = new URL(item.media.url).hostname; } catch (_) {}
        img.src = item.media.url;
        mediaStatus.textContent = item.media.type + (hostLabel ? (' · Host: ' + hostLabel) : '') + ' · ' + item.media.url;
        img.addEventListener('error', function () {
          img.hidden = true;
          mediaStatus.textContent = 'External image failed to load or expired (' + (hostLabel || 'invalid URL') + ') — safe to Reject Image.';
        });
        mediaBox.appendChild(img);
        mediaBox.appendChild(mediaStatus);
      } else {
        mediaStatus.textContent = 'Media status: ' + item.media.status;
        mediaBox.appendChild(mediaStatus);
      }
      mainCol.appendChild(mediaBox);
    }

    // Contribution details (parsed Q&A + raw text + attachments)
    if (item.itemType === 'submission') {
      const subStats = document.createElement('div');
      subStats.className = 'mod-sub-stats';
      subStats.textContent = 'Format: ' + item.format + ' · Level: ' + item.level +
        ' · Parsed Q&A: ' + item.questionCount + ' · Attachments: ' + item.attachmentCount +
        (item.attachmentBytes > 0 ? (' (' + formatMb(item.attachmentBytes) + ')') : '');
      mainCol.appendChild(subStats);

      if (item.rawTextPreview) {
        const pre = document.createElement('pre');
        pre.className = 'mod-sub-preview';
        pre.textContent = item.rawTextPreview;
        mainCol.appendChild(pre);
      }
      if (Array.isArray(item.attachments) && item.attachments.length > 0) {
        const attList = document.createElement('div');
        attList.className = 'mod-sub-attachments';
        item.attachments.forEach(function (att) {
          const attWrap = document.createElement('div');
          attWrap.className = 'mod-sub-att-item';
          const loadBtn = document.createElement('button');
          loadBtn.type = 'button';
          loadBtn.className = 'button outline compact-btn';
          loadBtn.textContent = 'Preview ' + att.fileName + ' (' + Math.max(1, Math.round((att.sizeBytes || 0) / 1024)) + ' KB)';
          const host = document.createElement('div');
          loadBtn.addEventListener('click', function () {
            loadProtectedSubmissionFileInto(item.id, att.fileId, host);
          });
          attWrap.appendChild(loadBtn);
          attWrap.appendChild(host);
          attList.appendChild(attWrap);
        });
        mainCol.appendChild(attList);
      }
    }

    // Optimized Replies Drawer + Inline Maintainer Reply box for comments
    const repliesDrawer = document.createElement('div');
    repliesDrawer.className = 'mod-replies-drawer';
    repliesDrawer.hidden = true;

    const maintainerReplyBox = document.createElement('form');
    maintainerReplyBox.className = 'mod-maintainer-reply';
    maintainerReplyBox.hidden = true;
    const mTextId = 'modMaintainerReply_' + String(item.id || idx).replace(/[^a-zA-Z0-9_-]/g, '');
    const mTextLabel = document.createElement('label');
    mTextLabel.className = 'sr-only';
    mTextLabel.setAttribute('for', mTextId);
    mTextLabel.textContent = 'Reply officially as AMAES Maintainer';
    const mText = document.createElement('textarea');
    mText.id = mTextId;
    mText.rows = 2;
    mText.maxLength = 1000;
    mText.placeholder = 'Reply officially as AMAES Maintainer...';
    mText.setAttribute('aria-label', 'Reply officially as AMAES Maintainer');
    const mFoot = document.createElement('div');
    mFoot.className = 'comment-composer-foot';
    const mCancel = document.createElement('button');
    mCancel.type = 'button';
    mCancel.className = 'button outline compact-btn';
    mCancel.textContent = 'Cancel';
    mCancel.addEventListener('click', function () { maintainerReplyBox.hidden = true; });
    const mSend = document.createElement('button');
    mSend.type = 'submit';
    mSend.className = 'button primary compact-btn';
    mSend.textContent = 'Post as Maintainer';
    mFoot.appendChild(mCancel);
    mFoot.appendChild(mSend);
    maintainerReplyBox.appendChild(mTextLabel);
    maintainerReplyBox.appendChild(mText);
    maintainerReplyBox.appendChild(mFoot);

    maintainerReplyBox.addEventListener('submit', function (e) {
      e.preventDefault();
      const body = mText.value.trim();
      if (body.length < 1) {
        showToast('Enter a reply message.');
        return;
      }
      mSend.disabled = true;
      modFetch('/admin/community/post', {
        method: 'POST',
        body: { subjectCode: item.subjectCode, body: body, parentId: item.id }
      }).then(function (res) {
        if (res.ok) {
          mText.value = '';
          maintainerReplyBox.hidden = true;
          repliesDrawer.removeAttribute('data-loaded');
          showToast('Posted as AMAES Maintainer');
        } else {
          showToast((res.data && res.data.error) || 'Failed to reply');
        }
      }).finally(function () { mSend.disabled = false; });
    });

    mainCol.appendChild(maintainerReplyBox);
    mainCol.appendChild(repliesDrawer);

    // Right-Side TikTok-Style Floating Action Rail
    const rail = document.createElement('div');
    rail.className = 'mod-action-rail';

    function makeActionBtn(label, cls, hotkey, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mod-rail-btn ' + (cls || '');
      if (hotkey) b.setAttribute('data-hotkey', hotkey.toLowerCase());
      setRailBtnLabel(b, label, hotkey);
      b.addEventListener('click', function () { onClick(b); });
      return b;
    }

    function rollbackHandled(prevHandled) {
      if (!prevHandled) {
        card.classList.remove('is-handled');
        handledPill.hidden = true;
        archivedSet.delete(item.id);
      }
    }

    function markHandledAndAdvance(labelText) {
      card.classList.add('is-handled');
      handledPill.hidden = false;
      handledPill.textContent = labelText;
      item.canAutoArchive = false;
      archivedSet.add(item.id);
      if (nextCursor && !isLoadingFeed && idx >= feedItems.length - 4) {
        loadFeed(false);
      }
      if (idx + 1 < feedItems.length) {
        scrollToCardIndex(idx + 1);
      }
    }

    const snippetText = String(item.title || item.subjectTitle || item.body || '[Attachment]').replace(/\s+/g, ' ').slice(0, 90);

    if (item.itemType === 'comment') {
      if (item.media && (item.media.status === 'pending' || item.media.status === 'unreviewed')) {
        const prevMediaStatus = item.media.status;
        rail.appendChild(makeActionBtn('Approve Image', 'is-approve', 'a', function () {
          const prevHandled = card.classList.contains('is-handled');
          item.media.status = 'approved';
          const logRec = recordAction({
            itemType: 'comment',
            targetId: item.id,
            subjectCode: item.subjectCode,
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: 'Approved Image',
            undoLabel: 'Re-blur Image',
            undoEndpoint: '/admin/community/moderate',
            undoBody: { targetType: 'comment', targetId: item.id, action: 'unapprove_media' }
          });
          showToast('Image approved (blur removed)', logRec);
          markHandledAndAdvance('Approved');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'comment', targetId: item.id, action: 'approve_media' }
            });
          }, function () {
            item.media.status = prevMediaStatus;
            rollbackHandled(prevHandled);
          });
        }));
        rail.appendChild(makeActionBtn('Reject Image', 'is-danger', 'x', function () {
          const prevHandled = card.classList.contains('is-handled');
          item.media.status = 'rejected';
          recordAction({
            itemType: 'comment',
            targetId: item.id,
            subjectCode: item.subjectCode,
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: 'Rejected Image'
          });
          showToast('Image rejected');
          markHandledAndAdvance('Rejected');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'comment', targetId: item.id, action: 'reject_media' }
            });
          }, function () {
            item.media.status = prevMediaStatus;
            rollbackHandled(prevHandled);
          });
        }));
      }

      if (!item.parentId && item.status !== 'deleted') {
        rail.appendChild(makeActionBtn(item.isPinned ? 'Unpin' : 'Pin Thread', '', 'p', function (btn) {
          const prevPinned = Boolean(item.isPinned);
          const act = prevPinned ? 'unpin' : 'pin';
          item.isPinned = !prevPinned;
          setRailBtnLabel(btn, item.isPinned ? 'Unpin' : 'Pin Thread', 'p');
          const logRec = recordAction({
            itemType: 'comment',
            targetId: item.id,
            subjectCode: item.subjectCode,
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: item.isPinned ? 'Pinned' : 'Unpinned',
            undoLabel: item.isPinned ? 'Unpin' : 'Pin',
            undoEndpoint: '/admin/community/moderate',
            undoBody: { targetType: 'comment', targetId: item.id, action: prevPinned ? 'pin' : 'unpin' }
          });
          showToast(item.isPinned ? 'Pinned to top' : 'Unpinned', logRec);
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'comment', targetId: item.id, action: act }
            });
          }, function () {
            item.isPinned = prevPinned;
            setRailBtnLabel(btn, item.isPinned ? 'Unpin' : 'Pin Thread', 'p');
          });
        }));
      }

      const repliesBtn = makeActionBtn('Replies (' + Number(item.replyCount || 0) + ')', '', 's', function (btn) {
        toggleRepliesDrawer(item, repliesDrawer, btn);
      });
      rail.appendChild(repliesBtn);

      if (item.status !== 'deleted') {
        rail.appendChild(makeActionBtn('Reply', '', 'r', function () {
          maintainerReplyBox.hidden = !maintainerReplyBox.hidden;
          if (!maintainerReplyBox.hidden) mText.focus();
        }));
      }

      if (Number(item.flagCount || 0) > 0) {
        rail.appendChild(makeActionBtn('Keep & Clear', 'is-approve', item.media && item.media.status === 'pending' ? '' : 'a', function () {
          const prevHandled = card.classList.contains('is-handled');
          const prevFlags = item.flagCount;
          item.flagCount = 0;
          recordAction({
            itemType: 'comment',
            targetId: item.id,
            subjectCode: item.subjectCode,
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: 'Cleared Flags'
          });
          showToast('Flags cleared');
          markHandledAndAdvance('Kept');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'comment', targetId: item.id, action: 'dismiss_flags' }
            });
          }, function () {
            item.flagCount = prevFlags;
            rollbackHandled(prevHandled);
          });
        }));
      }

      if (item.status === 'active') {
        const isArchivedView = activeFilter === 'archived' || Boolean(item.reviewedAt);
        rail.appendChild(makeActionBtn(isArchivedView ? 'Unarchive' : 'Archive', '', 'n', function (btn) {
          const prevHandled = card.classList.contains('is-handled');
          const willUnarchive = activeFilter === 'archived' || Boolean(item.reviewedAt);
          const act = willUnarchive ? 'unarchive' : 'archive';
          item.reviewedAt = willUnarchive ? null : new Date().toISOString();
          setRailBtnLabel(btn, willUnarchive ? 'Archive' : 'Unarchive', 'n');
          const logRec = recordAction({
            itemType: 'comment',
            targetId: item.id,
            subjectCode: item.subjectCode,
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: willUnarchive ? 'Unarchived' : 'Archived',
            undoLabel: willUnarchive ? 'Archive' : 'Unarchive',
            undoEndpoint: '/admin/community/moderate',
            undoBody: { targetType: 'comment', targetId: item.id, action: willUnarchive ? 'archive' : 'unarchive' }
          });
          showToast(willUnarchive ? 'Moved back to Queue' : 'Archived', logRec);
          markHandledAndAdvance(willUnarchive ? 'Back to Queue' : 'Archived');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'comment', targetId: item.id, action: act }
            });
          }, function () {
            item.reviewedAt = willUnarchive ? new Date().toISOString() : null;
            rollbackHandled(prevHandled);
          });
        }));
      }

      const isHiddenOrDeleted = item.status === 'hidden' || item.status === 'deleted';
      rail.appendChild(makeActionBtn(
        isHiddenOrDeleted ? 'Restore' : 'Hide',
        isHiddenOrDeleted ? 'is-approve' : 'is-warn',
        'h',
        function (btn) {
          const prevStatus = item.status;
          const prevHandled = card.classList.contains('is-handled');
          const act = (prevStatus === 'hidden' || prevStatus === 'deleted') ? 'restore' : 'hide';
          item.status = act === 'hide' ? 'hidden' : 'active';
          setRailBtnLabel(btn, item.status === 'hidden' ? 'Restore' : 'Hide', 'h');
          const logRec = recordAction({
            itemType: 'comment',
            targetId: item.id,
            subjectCode: item.subjectCode,
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: act === 'hide' ? 'Hidden' : (prevStatus === 'deleted' ? 'Restored Deleted' : 'Restored'),
            undoLabel: act === 'hide' ? 'Restore' : (prevStatus === 'deleted' ? 'Delete' : 'Hide'),
            undoEndpoint: '/admin/community/moderate',
            undoBody: { targetType: 'comment', targetId: item.id, action: act === 'hide' ? 'restore' : (prevStatus === 'deleted' ? 'delete' : 'hide') }
          });
          showToast(act === 'hide' ? 'Hidden' : 'Restored live', logRec);
          markHandledAndAdvance(act === 'hide' ? 'Hidden' : 'Restored');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'comment', targetId: item.id, action: act }
            });
          }, function () {
            item.status = prevStatus;
            setRailBtnLabel(btn, (prevStatus === 'hidden' || prevStatus === 'deleted') ? 'Restore' : 'Hide', 'h');
            rollbackHandled(prevHandled);
          });
        }
      ));

      if (item.status !== 'deleted') {
        rail.appendChild(makeActionBtn('Delete', 'is-danger', 'd', function (btn) {
          if (!pendingDeleteConfirm.get(item.id)) {
            pendingDeleteConfirm.set(item.id, true);
            setRailBtnLabel(btn, 'Confirm Delete', 'd');
            showToast('Press D or click Delete again to confirm');
            setTimeout(function () {
              pendingDeleteConfirm.delete(item.id);
              if (btn.isConnected) setRailBtnLabel(btn, 'Delete', 'd');
            }, 3500);
            return;
          }
          pendingDeleteConfirm.delete(item.id);
          setRailBtnLabel(btn, 'Delete', 'd');
          const prevStatus = item.status;
          const prevHandled = card.classList.contains('is-handled');
          item.status = 'deleted';
          const logRec = recordAction({
            itemType: 'comment',
            targetId: item.id,
            subjectCode: item.subjectCode,
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: 'Deleted',
            undoLabel: 'Restore',
            undoEndpoint: '/admin/community/moderate',
            undoBody: { targetType: 'comment', targetId: item.id, action: 'restore' }
          });
          showToast('Deleted (recoverable in Deleted tab)', logRec);
          markHandledAndAdvance('Deleted');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'comment', targetId: item.id, action: 'delete' }
            });
          }, function () {
            item.status = prevStatus;
            rollbackHandled(prevHandled);
          });
        }));
      }
    } else if (item.itemType === 'request') {
      if (item.status !== 'deleted') {
        rail.appendChild(makeActionBtn('Fulfill', 'is-approve', 'a', function () {
          const prevHandled = card.classList.contains('is-handled');
          const logRec = recordAction({
            itemType: 'request',
            targetId: item.id,
            subjectCode: item.subjectCode,
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: 'Fulfilled Request',
            undoLabel: 'Reopen',
            undoEndpoint: '/admin/community/moderate',
            undoBody: { targetType: 'request', targetId: item.id, action: 'restore' }
          });
          showToast('Fulfilled', logRec);
          markHandledAndAdvance('Fulfilled');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'request', targetId: item.id, action: 'fulfill' }
            });
          }, function () { rollbackHandled(prevHandled); });
        }));
        const isReqArch = activeFilter === 'archived' || Boolean(item.reviewedAt);
        rail.appendChild(makeActionBtn(isReqArch ? 'Unarchive' : 'Archive', '', 'n', function () {
          const prevHandled = card.classList.contains('is-handled');
          const act = isReqArch ? 'unarchive' : 'archive';
          const logRec = recordAction({
            itemType: 'request',
            targetId: item.id,
            subjectCode: item.subjectCode,
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: isReqArch ? 'Unarchived Request' : 'Archived Request',
            undoLabel: isReqArch ? 'Archive' : 'Unarchive',
            undoEndpoint: '/admin/community/moderate',
            undoBody: { targetType: 'request', targetId: item.id, action: isReqArch ? 'archive' : 'unarchive' }
          });
          showToast(isReqArch ? 'Moved back to Queue' : 'Archived', logRec);
          markHandledAndAdvance(isReqArch ? 'Back to Queue' : 'Archived');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'request', targetId: item.id, action: act }
            });
          }, function () { rollbackHandled(prevHandled); });
        }));
      }
      const isReqHidden = item.status === 'hidden' || item.status === 'deleted';
      rail.appendChild(makeActionBtn(isReqHidden ? 'Restore' : 'Hide', isReqHidden ? 'is-approve' : 'is-warn', 'h', function (btn) {
        const prevStatus = item.status;
        const prevHandled = card.classList.contains('is-handled');
        const act = isReqHidden ? 'restore' : 'hide';
        item.status = act === 'hide' ? 'hidden' : 'open';
        setRailBtnLabel(btn, item.status === 'hidden' ? 'Restore' : 'Hide', 'h');
        const logRec = recordAction({
          itemType: 'request',
          targetId: item.id,
          subjectCode: item.subjectCode,
          nickname: item.nickname,
          snippet: snippetText,
          actionLabel: act === 'hide' ? 'Hidden Request' : 'Restored Request',
          undoLabel: act === 'hide' ? 'Restore' : 'Hide',
          undoEndpoint: '/admin/community/moderate',
          undoBody: { targetType: 'request', targetId: item.id, action: act === 'hide' ? 'restore' : 'hide' }
        });
        showToast(act === 'hide' ? 'Hidden' : 'Restored', logRec);
        markHandledAndAdvance(act === 'hide' ? 'Hidden' : 'Restored');
        runInBackground(function () {
          return modFetch('/admin/community/moderate', {
            method: 'POST',
            body: { targetType: 'request', targetId: item.id, action: act }
          });
        }, function () {
          item.status = prevStatus;
          setRailBtnLabel(btn, isReqHidden ? 'Restore' : 'Hide', 'h');
          rollbackHandled(prevHandled);
        });
      }));
    } else if (item.itemType === 'message') {
      if (item.status !== 'deleted' && ticketReplyForm) {
        rail.appendChild(makeActionBtn('Reply', 'is-approve', 'r', function () {
          ticketReplyForm.hidden = !ticketReplyForm.hidden;
          if (!ticketReplyForm.hidden && ticketReplyInput) ticketReplyInput.focus();
        }));
      }

      if (item.status !== 'deleted') {
        const isClosed = item.status === 'archived';
        rail.appendChild(makeActionBtn(isClosed ? 'Reopen' : 'Close Ticket', '', 'n', function (btn) {
          const prevStatus = item.status;
          const prevHandled = card.classList.contains('is-handled');
          const willReopen = item.status === 'archived';
          const act = willReopen ? 'unarchive' : 'archive';
          item.status = willReopen ? 'unread' : 'archived';
          setRailBtnLabel(btn, willReopen ? 'Close Ticket' : 'Reopen', 'n');
          if (ticketReplyForm) ticketReplyForm.hidden = !willReopen;
          const logRec = recordAction({
            itemType: 'message',
            targetId: item.id,
            subjectCode: 'TICKET',
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: willReopen ? 'Reopened Ticket' : 'Closed Ticket',
            undoLabel: willReopen ? 'Close Ticket' : 'Reopen',
            undoEndpoint: '/admin/community/moderate',
            undoBody: { targetType: 'message', targetId: item.id, action: willReopen ? 'archive' : 'unarchive' }
          });
          showToast(willReopen ? 'Ticket reopened' : 'Ticket closed', logRec);
          markHandledAndAdvance(willReopen ? 'Reopened' : 'Closed');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'message', targetId: item.id, action: act }
            });
          }, function () {
            item.status = prevStatus;
            setRailBtnLabel(btn, prevStatus === 'archived' ? 'Reopen' : 'Close Ticket', 'n');
            rollbackHandled(prevHandled);
          });
        }));
      } else {
        rail.appendChild(makeActionBtn('Restore', 'is-approve', 'h', function () {
          const prevStatus = item.status;
          const prevHandled = card.classList.contains('is-handled');
          item.status = 'unread';
          const logRec = recordAction({
            itemType: 'message',
            targetId: item.id,
            subjectCode: 'TICKET',
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: 'Restored Ticket',
            undoLabel: 'Delete',
            undoEndpoint: '/admin/community/moderate',
            undoBody: { targetType: 'message', targetId: item.id, action: 'delete' }
          });
          showToast('Ticket restored to Messages', logRec);
          markHandledAndAdvance('Restored');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'message', targetId: item.id, action: 'restore' }
            });
          }, function () {
            item.status = prevStatus;
            rollbackHandled(prevHandled);
          });
        }));
      }

      if (item.status !== 'deleted') {
        rail.appendChild(makeActionBtn('Delete', 'is-danger', 'd', function (btn) {
          if (!pendingDeleteConfirm.get(item.id)) {
            pendingDeleteConfirm.set(item.id, true);
            setRailBtnLabel(btn, 'Confirm Delete', 'd');
            showToast('Press D or click Delete again to confirm');
            setTimeout(function () {
              pendingDeleteConfirm.delete(item.id);
              if (btn.isConnected) setRailBtnLabel(btn, 'Delete', 'd');
            }, 3500);
            return;
          }
          pendingDeleteConfirm.delete(item.id);
          setRailBtnLabel(btn, 'Delete', 'd');
          const prevStatus = item.status;
          const prevHandled = card.classList.contains('is-handled');
          item.status = 'deleted';
          const logRec = recordAction({
            itemType: 'message',
            targetId: item.id,
            subjectCode: 'TICKET',
            nickname: item.nickname,
            snippet: snippetText,
            actionLabel: 'Deleted Ticket',
            undoLabel: 'Restore',
            undoEndpoint: '/admin/community/moderate',
            undoBody: { targetType: 'message', targetId: item.id, action: 'restore' }
          });
          showToast('Ticket deleted (recoverable in Deleted tab)', logRec);
          markHandledAndAdvance('Deleted');
          runInBackground(function () {
            return modFetch('/admin/community/moderate', {
              method: 'POST',
              body: { targetType: 'message', targetId: item.id, action: 'delete' }
            });
          }, function () {
            item.status = prevStatus;
            rollbackHandled(prevHandled);
          });
        }));
      }
    } else if (item.itemType === 'submission') {
      rail.appendChild(makeActionBtn('Merged + Purge', 'is-approve', 'a', function () {
        const prevHandled = card.classList.contains('is-handled');
        showToast('Merged & files purged');
        markHandledAndAdvance('Merged');
        runInBackground(function () {
          return modFetch('/admin/community/submissions/' + encodeURIComponent(item.id) + '/status', {
            method: 'POST',
            body: { status: 'merged', reviewNote: 'Merged via Moderation Deck' }
          });
        }, function () { rollbackHandled(prevHandled); });
      }));
      rail.appendChild(makeActionBtn('Approve', '', 'n', function () {
        const prevHandled = card.classList.contains('is-handled');
        showToast('Approved');
        markHandledAndAdvance('Approved');
        runInBackground(function () {
          return modFetch('/admin/community/submissions/' + encodeURIComponent(item.id) + '/status', {
            method: 'POST',
            body: { status: 'approved', reviewNote: 'Approved for merge' }
          });
        }, function () { rollbackHandled(prevHandled); });
      }));
      rail.appendChild(makeActionBtn('Reject + Purge', 'is-danger', 'd', function () {
        const prevHandled = card.classList.contains('is-handled');
        showToast('Rejected & files purged');
        markHandledAndAdvance('Rejected');
        runInBackground(function () {
          return modFetch('/admin/community/submissions/' + encodeURIComponent(item.id) + '/status', {
            method: 'POST',
            body: { status: 'rejected', reviewNote: 'Declined via Moderation Deck' }
          });
        }, function () { rollbackHandled(prevHandled); });
      }));
    }

    inner.appendChild(mainCol);
    inner.appendChild(rail);
    card.appendChild(inner);
    return card;
  }

  function loadFeed(reset) {
    if (isLoadingFeed) return;
    isLoadingFeed = true;
    if (reset) {
      feedItems = [];
      seenIds.clear();
      nextCursor = null;
      activeCardIndex = 0;
      deckFeed.textContent = '';
      const loading = document.createElement('div');
      loading.className = 'mod-empty-card';
      loading.textContent = 'Loading moderation deck...';
      deckFeed.appendChild(loading);
    }

    const q = '/admin/community/mod-feed?filter=' + encodeURIComponent(activeFilter) +
      '&limit=12' + (nextCursor && !reset ? ('&cursor=' + encodeURIComponent(nextCursor)) : '');

    modFetch(q)
      .then(function (res) {
        if (res.status === 401 || res.status === 429) {
          clearKey();
          appShell.hidden = true;
          authGate.hidden = false;
          authErr.textContent = (res.data && res.data.error) || 'Session unauthorized. Re-enter COMMUNITY_MOD_KEY.';
          return;
        }
        if (!res.ok || !res.data) {
          if (reset) {
            deckFeed.textContent = '';
            const err = document.createElement('div');
            err.className = 'mod-empty-card';
            err.textContent = (res.data && res.data.error) || 'Failed to load feed.';
            deckFeed.appendChild(err);
          }
          return;
        }

        updateHud(res.data);
        nextCursor = res.data.nextCursor || null;
        const incoming = Array.isArray(res.data.items) ? res.data.items : [];
        if (reset) deckFeed.textContent = '';

        const frag = document.createDocumentFragment();
        let appended = 0;
        incoming.forEach(function (item) {
          const uniq = item.itemType + ':' + item.id;
          if (seenIds.has(uniq)) return;
          seenIds.add(uniq);
          const idx = feedItems.length;
          feedItems.push(item);
          frag.appendChild(renderModCard(item, idx));
          appended += 1;
        });

        if (feedItems.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'mod-empty-card';
          empty.textContent = activeFilter === 'pending'
            ? 'Inbox zero. Every comment, image, and contribution is caught up.'
            : ('No items in ' + activeFilter + '.');
          deckFeed.appendChild(empty);
        } else if (appended > 0) {
          deckFeed.appendChild(frag);
          setupCardObserver();
        }
        applySearchFilter();
        updatePositionHud();
      })
      .catch(function () {
        if (reset) {
          deckFeed.textContent = '';
          const err = document.createElement('div');
          err.className = 'mod-empty-card';
          err.textContent = 'Network error connecting to relay.';
          deckFeed.appendChild(err);
        }
      })
      .finally(function () {
        isLoadingFeed = false;
      });
  }

  function unlockWithKey(candidateKey, persistLocal) {
    activeKey = candidateKey;
    unlockBtn.disabled = true;
    authErr.textContent = '';
    modFetch('/admin/community/health')
      .then(function (res) {
        if (!res.ok) {
          activeKey = '';
          authErr.textContent = (res.data && res.data.error) || 'Invalid COMMUNITY_MOD_KEY.';
          return;
        }
        saveKey(candidateKey, persistLocal);
        authGate.hidden = true;
        appShell.hidden = false;
        applyViewMode(viewMode);
        updateThemeButtonLabel();
        updateAutoArchiveButton();
        updateHud(res.data);
        loadModCourseMap().then(function (map) {
          if (subjectDatalist && map && map.size > 0 && !subjectDatalist.getAttribute('data-loaded')) {
            subjectDatalist.setAttribute('data-loaded', '1');
            map.forEach(function (entry, code) {
              if (code === 'GENERAL' || code === 'TOOLKIT' || code === 'SHS' || code === 'HELP') return;
              const opt = document.createElement('option');
              opt.value = code;
              opt.textContent = code + ' — ' + entry.title;
              subjectDatalist.appendChild(opt);
            });
          }
          loadFeed(true);
        });
      })
      .catch(function () {
        activeKey = '';
        authErr.textContent = 'Network error verifying key.';
      })
      .finally(function () {
        unlockBtn.disabled = false;
      });
  }

  if (authForm) {
    authForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const k = keyInput.value.trim();
      if (!k) return;
      unlockWithKey(k, Boolean(rememberChk && rememberChk.checked));
    });
  }

  if (filterTabs) {
    filterTabs.querySelectorAll('[data-mod-filter]').forEach(function (b) {
      b.setAttribute('aria-controls', 'modDeckFeed');
    });
    bindModTablistKeyboard(filterTabs, '[data-mod-filter]');
    filterTabs.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-mod-filter]');
      if (!btn) return;
      const nextF = btn.getAttribute('data-mod-filter') || 'pending';
      if (nextF === activeFilter) return;
      activeFilter = nextF;
      filterTabs.querySelectorAll('[data-mod-filter]').forEach(function (b) {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      loadFeed(true);
    });
  }

  if (autoArchiveBtn) {
    autoArchiveBtn.addEventListener('click', function () {
      autoArchiveEnabled = !autoArchiveEnabled;
      try { localStorage.setItem(STORAGE_AUTO_ARCHIVE, autoArchiveEnabled ? '1' : '0'); } catch (_) {}
      updateAutoArchiveButton();
      showToast(autoArchiveEnabled ? 'Auto-Archive on scroll enabled' : 'Auto-Archive on scroll paused');
    });
  }

  if (preApproveBtn) {
    preApproveBtn.addEventListener('click', function () {
      const nextPreApprove = !(safetyState && safetyState.requireImagePreApproval);
      preApproveBtn.disabled = true;
      modFetch('/admin/community/settings', {
        method: 'POST',
        body: { requireImagePreApproval: nextPreApprove }
      }).then(function (res) {
        if (res.ok && res.data) {
          updateHud(res.data);
          showToast(nextPreApprove
            ? 'Image Pre-Approval ON: guest images wait for approval before display'
            : 'Image Auto-Show ON: guest images display immediately');
        }
      }).finally(function () { preApproveBtn.disabled = false; });
    });
  }

  if (pauseBtn) {
    pauseBtn.addEventListener('click', function () {
      const willPause = !(safetyState && safetyState.communityReadOnly);
      const msg = willPause
        ? 'Pause all public community posting/uploads immediately? Browsing all course answers stays 100% online.'
        : 'Resume public community posting and uploads?';
      if (!window.confirm(msg)) return;
      pauseBtn.disabled = true;
      modFetch('/admin/community/pause', {
        method: 'POST',
        body: { paused: willPause, reason: willPause ? 'Community posting paused by maintainer.' : '' }
      }).then(function (res) {
        if (res.ok && res.data) {
          updateHud(res.data);
          showToast(willPause ? 'Community posting paused (read-only mode)' : 'Community posting resumed');
        }
      }).finally(function () { pauseBtn.disabled = false; });
    });
  }

  if (viewDeckBtn) {
    viewDeckBtn.addEventListener('click', function () { applyViewMode('deck'); });
  }
  if (viewListBtn) {
    viewListBtn.addEventListener('click', function () { applyViewMode('list'); });
  }
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      searchQuery = searchInput.value || '';
      applySearchFilter();
    });
  }

  let activeOverlayTrap = null;

  function closeAllOverlays() {
    if (activeOverlayTrap) {
      activeOverlayTrap.release();
      activeOverlayTrap = null;
    }
    if (logDrawer) logDrawer.hidden = true;
    if (controlsDrawer) controlsDrawer.hidden = true;
    if (composeModal) composeModal.hidden = true;
    if (controlsBtn) controlsBtn.setAttribute('aria-expanded', 'false');
    if (logBtn) logBtn.setAttribute('aria-expanded', 'false');
  }

  function openControlsDrawer() {
    if (!controlsDrawer) return;
    closeAllOverlays();
    controlsDrawer.hidden = false;
    if (controlsBtn) controlsBtn.setAttribute('aria-expanded', 'true');
    activeOverlayTrap = trapModFocus(controlsDrawer, {
      onClose: closeAllOverlays,
      returnFocusTo: controlsBtn,
      initialFocus: controlsCloseBtn
    });
  }

  function openLogDrawer() {
    if (!logDrawer) return;
    closeAllOverlays();
    logDrawer.hidden = false;
    if (logBtn) logBtn.setAttribute('aria-expanded', 'true');
    renderLogDrawer();
    activeOverlayTrap = trapModFocus(logDrawer, {
      onClose: closeAllOverlays,
      returnFocusTo: logBtn,
      initialFocus: logCloseBtn
    });
  }

  if (controlsBtn && controlsDrawer) {
    controlsBtn.setAttribute('aria-expanded', 'false');
    controlsBtn.setAttribute('aria-controls', 'modControlsDrawer');
    controlsBtn.addEventListener('click', function () {
      const opening = controlsDrawer.hidden;
      if (opening) openControlsDrawer();
      else closeAllOverlays();
    });
  }
  if (controlsCloseBtn && controlsDrawer) {
    controlsCloseBtn.addEventListener('click', closeAllOverlays);
  }

  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      if (isLight) {
        document.documentElement.removeAttribute('data-theme');
        try { localStorage.setItem('amaes_portal_theme', 'dark'); } catch (_) {}
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
        try { localStorage.setItem('amaes_portal_theme', 'light'); } catch (_) {}
      }
      updateThemeButtonLabel();
    });
  }

  if (backupBtn) {
    backupBtn.addEventListener('click', function () {
      backupBtn.disabled = true;
      showToast('Generating sanitized JSON backup...');
      modFetch('/admin/community/backup')
        .then(function (res) {
          if (!res.ok || !res.data) {
            showToast((res.data && res.data.error) || 'Backup failed');
            return;
          }
          const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          const day = new Date().toISOString().slice(0, 10);
          a.href = url;
          a.download = 'amaes-community-backup-' + day + '.json';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
          showToast('Backup downloaded');
        })
        .finally(function () { backupBtn.disabled = false; });
    });
  }

  if (archiveAllBtn) {
    archiveAllBtn.addEventListener('click', function () {
      const safeItems = feedItems.filter(function (it) {
        return it.canAutoArchive && !archivedSet.has(it.id) && (it.itemType === 'comment' || it.itemType === 'request');
      });
      if (safeItems.length === 0) return;
      archiveAllBtn.disabled = true;
      safeItems.forEach(function (it) {
        archivedSet.add(it.id);
        it.canAutoArchive = false;
        const cEl = deckFeed.querySelector('.mod-snap-card[data-item-id="' + it.id + '"]');
        if (cEl) {
          cEl.classList.add('is-handled');
          const hp = cEl.querySelector('.mod-handled-pill');
          if (hp) { hp.hidden = false; hp.textContent = 'Archived'; }
        }
      });
      updateArchiveAllVisibility();
      showToast('Archiving ' + safeItems.length + ' safe items...');
      runInBackground(function () {
        return modFetch('/admin/community/review-ack', {
          method: 'POST',
          body: {
            items: safeItems.map(function (it) { return { targetType: it.itemType, targetId: it.id }; })
          }
        }).then(function (res) {
          if (res.ok) {
            safeItems.forEach(function (it) {
              recordAction({
                itemType: it.itemType,
                targetId: it.id,
                subjectCode: it.subjectCode,
                nickname: it.nickname,
                snippet: String(it.title || it.subjectTitle || it.body || '[Attachment]').replace(/\s+/g, ' ').slice(0, 90),
                actionLabel: 'Batch Archived',
                undoLabel: 'Unarchive',
                undoEndpoint: '/admin/community/moderate',
                undoBody: { targetType: it.itemType, targetId: it.id, action: 'unarchive' }
              });
            });
            showToast('Archived ' + safeItems.length + ' safe items');
            loadFeed(true);
          }
          archiveAllBtn.disabled = false;
          return res;
        });
      }, function () {
        archiveAllBtn.disabled = false;
      });
    });
  }

  function openComposeModal() {
    if (!composeModal) return;
    closeAllOverlays();
    composeModal.hidden = false;
    if (composeStatus) composeStatus.textContent = '';
    activeOverlayTrap = trapModFocus(composeModal, {
      onClose: closeAllOverlays,
      returnFocusTo: newPostBtn || document.activeElement,
      initialFocus: composeBody || composeSubject
    });
  }

  if (newPostBtn) newPostBtn.addEventListener('click', openComposeModal);
  if (composeCloseBtn && composeModal) composeCloseBtn.addEventListener('click', closeAllOverlays);
  if (composeCancelBtn && composeModal) composeCancelBtn.addEventListener('click', closeAllOverlays);
  if (composeModal) {
    composeModal.addEventListener('click', function (e) {
      if (e.target === composeModal) closeAllOverlays();
    });
  }
  if (composeForm) {
    composeForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const subj = String(composeSubject && composeSubject.value || '').trim().toUpperCase();
      const body = String(composeBody && composeBody.value || '').trim();
      const title = String(composeThreadTitle && composeThreadTitle.value || '').trim();
      const flair = String(composeFlair && composeFlair.value || '').trim();
      const pinned = Boolean(composePin && composePin.checked);
      if (!subj || !body) {
        if (composeStatus) composeStatus.textContent = 'Subject/channel and message are required.';
        return;
      }
      composeSubmitBtn.disabled = true;
      if (composeStatus) composeStatus.textContent = '';
      modFetch('/admin/community/post', {
        method: 'POST',
        body: {
          subjectCode: subj,
          title: title || undefined,
          flair: flair || undefined,
          body: body,
          pinned: pinned
        }
      }).then(function (res) {
        if (!res.ok || !res.data) {
          if (composeStatus) composeStatus.textContent = (res.data && res.data.error) || 'Failed to publish post.';
          return;
        }
        composeThreadTitle.value = '';
        composeBody.value = '';
        composeFlair.value = '';
        composePin.checked = false;
        closeAllOverlays();
        showToast('Published official post to ' + subj + (pinned ? ' (Pinned)' : ''));
        loadFeed(true);
      }).catch(function () {
        if (composeStatus) composeStatus.textContent = 'Network error publishing post.';
      }).finally(function () {
        composeSubmitBtn.disabled = false;
      });
    });
  }

  if (undoBtn) {
    undoBtn.addEventListener('click', function () {
      const latest = getLatestUndoableEntry();
      if (latest) performUndo(latest);
    });
  }

  if (logBtn && logDrawer) {
    logBtn.setAttribute('aria-expanded', 'false');
    logBtn.setAttribute('aria-controls', 'modLogDrawer');
    logBtn.addEventListener('click', function () {
      const opening = logDrawer.hidden;
      if (opening) openLogDrawer();
      else closeAllOverlays();
    });
  }

  if (logCloseBtn && logDrawer) {
    logCloseBtn.addEventListener('click', closeAllOverlays);
  }

  if (logClearBtn) {
    logClearBtn.addEventListener('click', function () {
      actionLog = [];
      saveActionLog();
      updateLogHud();
    });
  }

  if (refreshBtn) {
    refreshBtn.addEventListener('click', function () {
      loadFeed(true);
    });
  }

  if (lockBtn) {
    lockBtn.addEventListener('click', function () {
      clearKey();
      keyInput.value = '';
      appShell.hidden = true;
      authGate.hidden = false;
    });
  }

  // Desktop keyboard navigation & instant hotkeys for rapid TikTok-style triage
  document.addEventListener('keydown', function (e) {
    if (appShell.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      if (e.key === 'Escape') {
        e.target.blur();
        const form = e.target.closest('.mod-maintainer-reply');
        if (form) form.hidden = true;
      }
      return;
    }
    const key = String(e.key || '').toLowerCase();
    if (activeOverlayTrap) {
      if (key === 'l' && logDrawer && !logDrawer.hidden) {
        e.preventDefault();
        closeAllOverlays();
      }
      return;
    }
    if (key === 'z') {
      const latest = getLatestUndoableEntry();
      if (latest) {
        e.preventDefault();
        performUndo(latest);
      }
      return;
    }
    if (key === 'l' && logDrawer) {
      e.preventDefault();
      if (logDrawer.hidden) openLogDrawer();
      else closeAllOverlays();
      return;
    }
    if (key === 'c' && composeModal) {
      e.preventDefault();
      openComposeModal();
      return;
    }
    if (key === 'v') {
      e.preventDefault();
      applyViewMode(viewMode === 'deck' ? 'list' : 'deck');
      showToast(viewMode === 'list' ? 'Switched to Compact List view' : 'Switched to Snap Deck view');
      return;
    }
    if (e.key === 'Escape') {
      closeAllOverlays();
      return;
    }
    if (key === 'j' || e.key === 'ArrowDown') {
      e.preventDefault();
      scrollToCardIndex(activeCardIndex + 1, 1);
      return;
    }
    if (key === 'k' || e.key === 'ArrowUp') {
      e.preventDefault();
      scrollToCardIndex(activeCardIndex - 1, -1);
      return;
    }
    if (['n', 'h', 'd', 's', 'p', 'a', 'r', 'x'].includes(key)) {
      const activeCard = deckFeed.querySelector('.mod-snap-card[data-card-index="' + activeCardIndex + '"]');
      if (!activeCard) return;
      const btn = activeCard.querySelector('.mod-rail-btn[data-hotkey="' + key + '"]');
      if (btn) {
        e.preventDefault();
        btn.click();
      } else if (key === 'n') {
        e.preventDefault();
        scrollToCardIndex(activeCardIndex + 1);
      }
    }
  });

  updateLogHud();

  // Auto-unlock if key is saved in session/local storage
  const existing = readSavedKey();
  if (existing) {
    unlockWithKey(existing, Boolean(localStorage.getItem(STORAGE_LOCAL_KEY)));
  }
}());
