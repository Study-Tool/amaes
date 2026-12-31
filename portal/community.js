(function () {
  'use strict';

  const RELAY_BASE_URL = 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev';
  const DEFAULT_TURNSTILE_SITE_KEY = '0x4AAAAAAG58psp-37RA4wRk';
  const STORAGE_GUEST_TOKEN = 'amaes_portal_guest_token';
  const STORAGE_GUEST_SESSION = 'amaes_portal_guest_session';
  const STORAGE_GUEST_NICK = 'amaes_portal_guest_nick';
  const STORAGE_GUEST_EXP = 'amaes_portal_guest_exp';
  const STORAGE_GUEST_LOCKED = 'amaes_portal_guest_locked';
  const STORAGE_REMEMBER = 'amaes_portal_guest_remember';
  const STORAGE_CONSENT_KEY = 'amaes_storage_consent_v1';
  const STORAGE_KLIPY_CUSTOMER_ID = 'amaes_klipy_customer_id';
  const STORAGE_KLIPY_KEY_CACHE = 'amaes_klipy_app_key_cache';
  const KLIPY_ALLOWED_GIF_HOSTS = new Set([
    'static.klipy.com',
    'media.klipy.com'
  ]);

  const ADJECTIVES = [
    'Abala', 'Alerto', 'Aligaga', 'Antok', 'Astig', 'Bagets', 'Bibo', 'Bida',
    'Bigatin', 'Bongga', 'Busog', 'Charot', 'Chika', 'Chill', 'Dalisay', 'Dasurv',
    'Diskarte', 'EdiWow', 'Forda', 'Galing', 'Ganado', 'Gising', 'Goods', 'Gutom',
    'Handa', 'Hataw', 'Hirit', 'Jolly', 'Kabado', 'Kalma', 'Kaya', 'Kikay',
    'Kilig', 'Kulit', 'Kuwela', 'Laban', 'Lakas', 'Lamig', 'Laro', 'Legit',
    'Likas', 'Lodi', 'Lutang', 'Mabait', 'Mabilis', 'Mabisa', 'Mabuhay', 'Magaling',
    'Magiting', 'Mahinahon', 'Mahusay', 'Mainit', 'Maingat', 'Malakas', 'Malamig', 'Malaya',
    'Maliksi', 'Malinaw', 'Masaya', 'Masigla', 'Masipag', 'Matalas', 'Matalino', 'Matapang',
    'Matatag', 'Matibay', 'Matinik', 'Matulin', 'Ngiti', 'Panalo', 'Pasado', 'Petmalu',
    'Pino', 'Polido', 'Presko', 'Puyat', 'Rakista', 'Sabaw', 'Sakto', 'SanaAll',
    'Seryoso', 'Sigla', 'Sigurado', 'Siklab', 'Simple', 'Sipag', 'Solid', 'Solido',
    'Subok', 'Sulit', 'Super', 'Swabe', 'Swerte', 'Tahimik', 'Tapang', 'Tapat',
    'Tunay', 'Wagi', 'Wais', 'Werpa'
  ];
  const NOUNS = [
    // Pet nicknames (20)
    'Aspin', 'Bantay', 'Blackie', 'Bogart', 'Brownie', 'Bruno', 'Choco', 'Cookie',
    'Kuting', 'Max', 'Mingming', 'Mocha', 'Muning', 'Oreo', 'Princess', 'Puspin',
    'Puti', 'Snowy', 'Tagpi', 'Toby',
    // Classic Pinoy palayaw & celeb-style monikers (28)
    'Ate', 'Bebe', 'Besh', 'Beshy', 'Boss', 'Bossing', 'Bunso', 'Dodong',
    'Idol', 'Inday', 'JunJun', 'Kabayan', 'Kapatid', 'Kosa', 'Kuya', 'Mamshie',
    'Mare', 'Marites', 'Master', 'Nene', 'Ninang', 'Ninong', 'Pare', 'Tita',
    'Tito', 'Toto', 'Totoy', 'Tropa',
    // Philippine wildlife & nature (26)
    'Agila', 'Alitaptap', 'Amihan', 'BaboyRamo', 'Bakunawa', 'Bangus', 'Butanding', 'Diwata',
    'Dugong', 'Habagat', 'Haribon', 'Kagwang', 'Kalabaw', 'Kalapati', 'Kambing', 'Lawin',
    'Maya', 'Musang', 'Palaka', 'Paruparo', 'Pawikan', 'Pilandok', 'Sampaguita', 'Tamaraw',
    'Tarsier', 'Tuko',
    // Pinoy food & merienda (46)
    'Adobo', 'ArrozCaldo', 'Balut', 'Bananacue', 'Bibingka', 'Biko', 'Buko', 'Bulalo',
    'Camote', 'Champorado', 'Chicharon', 'Empanada', 'Ensaymada', 'Fishball', 'HaloHalo', 'Isaw',
    'Kaldereta', 'Kape', 'KareKare', 'Kikiam', 'KwekKwek', 'Laing', 'Lechon', 'Lomi',
    'Longganisa', 'Lumpia', 'Maja', 'Mami', 'Palabok', 'Pancit', 'Pandesal', 'Pares',
    'Puto', 'Sago', 'Sardinas', 'Sinigang', 'Siomai', 'Siopao', 'Sisig', 'Suman',
    'Taho', 'Tapsilog', 'Tinola', 'Tocino', 'Turon', 'Ube',
    // Campus, street & cultural icons (15)
    'BahayKubo', 'Balisong', 'Bangka', 'Barong', 'Jeepney', 'Kalesa', 'Kariton', 'Kuliglig',
    'Parol', 'Pedicab', 'SariSari', 'Tambay', 'Traysikel', 'Tsinelas', 'Vinta'
  ];

  let memoryState = {
    guestToken: '',
    sessionToken: '',
    nickname: '',
    expiresAt: 0,
    locked: false
  };
  let activeSiteKey = DEFAULT_TURNSTILE_SITE_KEY;
  let turnstileLoadPromise = null;
  let klipyCustomerIdMemory = '';
  let klipyAppKeyMemory = '';

  function generateUuidV4() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = Math.floor(Math.random() * 16);
      const v = c === 'x' ? r : ((r & 0x3) | 0x8);
      return v.toString(16);
    });
  }

  function getOrCreateKlipyCustomerId() {
    const useLocal = shouldPersistGuestLocal();
    const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    let cid = klipyCustomerIdMemory ||
      (useLocal ? readStorage(ls, STORAGE_KLIPY_CUSTOMER_ID) : '') ||
      readStorage(ss, STORAGE_KLIPY_CUSTOMER_ID) || '';
    if (!cid) {
      cid = generateUuidV4();
    }
    klipyCustomerIdMemory = cid;
    writeStorage(ss, STORAGE_KLIPY_CUSTOMER_ID, cid);
    if (useLocal) {
      writeStorage(ls, STORAGE_KLIPY_CUSTOMER_ID, cid);
    } else {
      removeStorage(ls, STORAGE_KLIPY_CUSTOMER_ID);
    }
    return cid;
  }

  function setKlipyAppKey(rawKey) {
    const cleaned = String(rawKey || '').trim();
    const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    klipyAppKeyMemory = cleaned;
    if (cleaned) {
      writeStorage(ss, STORAGE_KLIPY_KEY_CACHE, cleaned);
    } else {
      removeStorage(ss, STORAGE_KLIPY_KEY_CACHE);
    }
  }

  function getCachedKlipyAppKey() {
    if (klipyAppKeyMemory) return klipyAppKeyMemory;
    const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    const cached = String(readStorage(ss, STORAGE_KLIPY_KEY_CACHE) || '').trim();
    if (cached) klipyAppKeyMemory = cached;
    return klipyAppKeyMemory;
  }

  function syncKlipyAppKeyFromPayload(data) {
    if (!data || typeof data !== 'object') return;
    if (typeof data.klipyAppKey === 'string' && data.klipyAppKey.trim()) {
      setKlipyAppKey(data.klipyAppKey);
    } else if (data.gifPickerEnabled === false) {
      setKlipyAppKey('');
    }
  }

  function isSafeKlipyGifUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > 500) return false;
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (_) {
      return false;
    }
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    return KLIPY_ALLOWED_GIF_HOSTS.has(parsed.hostname.toLowerCase());
  }

  function extractSafeKlipyAdIframeUrl(rawContent) {
    if (typeof rawContent !== 'string') return '';
    const trimmed = rawContent.trim();
    if (!trimmed) return '';
    const normalizeHttps = function (rawUrl) {
      let candidate = String(rawUrl || '').trim().replace(/&amp;/gi, '&');
      if (candidate.indexOf('//') === 0) candidate = 'https:' + candidate;
      if (!/^https:\/\/[^\s"'<>]+$/i.test(candidate)) return '';
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
          return parsed.toString();
        }
      } catch (_) {}
      return '';
    };
    const direct = normalizeHttps(trimmed);
    if (direct) return direct;
    const iframeSrcMatch = trimmed.match(/<iframe\b[^>]*\bsrc\s*=\s*(?:"((?:https:)?\/\/[^"]+)"|'((?:https:)?\/\/[^']+)')/i);
    if (iframeSrcMatch) {
      return normalizeHttps(iframeSrcMatch[1] || iframeSrcMatch[2] || '');
    }
    return '';
  }

  function buildKlipyDirectUrl(appKey, query, opts) {
    const o = opts || {};
    const cleanKey = String(appKey || '').trim();
    const q = String(query || '').trim().slice(0, 64);
    const limit = Math.min(24, Math.max(6, Number(o.limit || 18) || 18));
    const page = Math.max(1, Math.floor(Number(o.page || 1) || 1));
    const customerId = String(o.customerId || getOrCreateKlipyCustomerId()).trim();
    const viewportW = (typeof window !== 'undefined' && Number(window.innerWidth))
      ? Math.floor(window.innerWidth)
      : 400;
    const requestedMaxW = Number(o.maxWidth || 0) >= 50 ? Math.floor(Number(o.maxWidth)) : 400;
    const adMaxWidth = Math.max(50, Math.min(requestedMaxW, Math.max(50, viewportW - 32), 970));
    const base = 'https://api.klipy.com/api/v1/' + encodeURIComponent(cleanKey) + '/gifs/' + (q ? 'search' : 'trending');
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    params.set('per_page', String(limit));
    if (page > 1) params.set('page', String(page));
    params.set('content_filter', 'high');
    params.set('customer_id', customerId);
    params.set('ad-min-width', '50');
    params.set('ad-max-width', String(adMaxWidth));
    params.set('ad-min-height', '50');
    params.set('ad-max-height', '250');
    params.set('ad-iframe', '1');
    return base + '?' + params.toString();
  }

  function parseKlipyDirectResponse(data) {
    const rawList = Array.isArray(data && data.data && data.data.data)
      ? data.data.data
      : (Array.isArray(data && data.data) ? data.data : []);
    const out = [];
    for (let i = 0; i < rawList.length; i += 1) {
      const entry = rawList[i];
      if (!entry || typeof entry !== 'object') continue;
      if (entry.type === 'ad') {
        const content = typeof entry.content === 'string' ? entry.content.trim() : '';
        if (!content) continue;
        const iframeUrl = extractSafeKlipyAdIframeUrl(content);
        out.push({
          type: 'ad',
          iframeUrl: iframeUrl,
          html: iframeUrl ? '' : content,
          width: Math.max(50, Math.min(970, Number(entry.width || 0) || 300)),
          height: Math.max(50, Math.min(320, Number(entry.height || 0) || 250))
        });
        continue;
      }
      const mf = entry.file || entry.media_formats || {};
      const fullUrl =
        (mf.sm && mf.sm.gif && mf.sm.gif.url) ||
        (mf.md && mf.md.gif && mf.md.gif.url) ||
        (mf.gif && mf.gif.url) ||
        (mf.tinygif && mf.tinygif.url) || '';
      const previewUrl =
        (mf.xs && mf.xs.gif && mf.xs.gif.url) ||
        (mf.sm && mf.sm.gif && mf.sm.gif.url) ||
        (mf.tinygif && mf.tinygif.url) || fullUrl;
      const dims =
        (mf.sm && mf.sm.gif && mf.sm.gif.dims) ||
        (mf.gif && mf.gif.dims) ||
        (mf.tinygif && mf.tinygif.dims) || [0, 0];
      if (!isSafeKlipyGifUrl(fullUrl) || !isSafeKlipyGifUrl(previewUrl)) continue;
      out.push({
        type: 'gif',
        id: String(entry.id || entry.slug || out.length),
        title: String(entry.title || entry.content_description || 'GIF').slice(0, 100),
        url: fullUrl,
        previewUrl: previewUrl,
        width: Number((dims && dims[0]) || (mf.sm && mf.sm.gif && mf.sm.gif.width) || 0),
        height: Number((dims && dims[1]) || (mf.sm && mf.sm.gif && mf.sm.gif.height) || 0)
      });
    }
    return out;
  }

  function createKlipyAdNode(adItem) {
    const wrap = document.createElement('div');
    wrap.className = 'gif-picker-ad';
    wrap.setAttribute('role', 'complementary');
    wrap.setAttribute('aria-label', 'Sponsored');

    const label = document.createElement('span');
    label.className = 'gif-picker-ad-label';
    label.textContent = 'Sponsored';

    const iframe = document.createElement('iframe');
    iframe.className = 'gif-picker-ad-frame';
    iframe.title = 'Sponsored advertisement';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.setAttribute('allow', 'autoplay');
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    iframe.setAttribute('scrolling', 'no');
    iframe.width = String(adItem.width);
    iframe.height = String(adItem.height);
    iframe.style.width = adItem.width + 'px';
    iframe.style.maxWidth = '100%';
    iframe.style.height = adItem.height + 'px';
    iframe.style.minHeight = adItem.height + 'px';

    if (adItem.iframeUrl) {
      iframe.src = adItem.iframeUrl;
    } else if (adItem.html) {
      iframe.srcdoc = adItem.html;
    }

    wrap.appendChild(label);
    wrap.appendChild(iframe);
    return wrap;
  }

  function arrangeKlipyGridItems(items, columns) {
    const list = Array.isArray(items) ? items : [];
    const cols = Math.max(2, Math.floor(Number(columns) || 2));
    const out = [];
    const pendingAds = [];
    let gifsPlaced = 0;
    let gifsSinceLastAd = 0;

    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;
      if (item.type === 'ad') {
        if (gifsSinceLastAd >= cols && (gifsPlaced % cols === 0)) {
          out.push(item);
          gifsSinceLastAd = 0;
        } else {
          pendingAds.push(item);
        }
        continue;
      }
      out.push(item);
      gifsPlaced += 1;
      gifsSinceLastAd += 1;
      if (pendingAds.length > 0 && gifsSinceLastAd >= cols && (gifsPlaced % cols === 0)) {
        out.push(pendingAds.shift());
        gifsSinceLastAd = 0;
      }
    }

    if (pendingAds.length > 0 && gifsSinceLastAd > 0) {
      out.push(pendingAds.shift());
    }
    return out;
  }

  function randomInt(max) {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return buf[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  function generateNickname() {
    const adj = ADJECTIVES[randomInt(ADJECTIVES.length)];
    const noun = NOUNS[randomInt(NOUNS.length)];
    const num = 1000 + randomInt(9000);
    return adj + noun + '-' + num;
  }

  function generateGuestToken() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'g_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
  }

  function getStorageConsentMode() {
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    const raw = readStorage(ls, STORAGE_CONSENT_KEY);
    return raw === 'session' ? 'session' : 'local';
  }

  function shouldPersistGuestLocal() {
    return getStorageConsentMode() !== 'session';
  }

  function prefersNoPersistentStorage() {
    return !shouldPersistGuestLocal();
  }

  function readStorage(store, key) {
    try {
      return store ? store.getItem(key) : null;
    } catch (_) {
      return null;
    }
  }

  function writeStorage(store, key, value) {
    try {
      if (store) store.setItem(key, value);
      return true;
    } catch (_) {
      return false;
    }
  }

  function removeStorage(store, key) {
    try {
      if (store) store.removeItem(key);
    } catch (_) {}
  }

  function loadGuestSession() {
    const now = Date.now();
    if (memoryState.sessionToken && memoryState.expiresAt > now + 30000) {
      return { ...memoryState };
    }
    const sources = [
      typeof sessionStorage !== 'undefined' ? sessionStorage : null,
      typeof localStorage !== 'undefined' ? localStorage : null
    ];
    for (let i = 0; i < sources.length; i += 1) {
      const store = sources[i];
      const tok = readStorage(store, STORAGE_GUEST_SESSION);
      const nick = readStorage(store, STORAGE_GUEST_NICK);
      const exp = Number(readStorage(store, STORAGE_GUEST_EXP) || 0);
      const gTok = readStorage(store, STORAGE_GUEST_TOKEN) || '';
      const locked = readStorage(store, STORAGE_GUEST_LOCKED) === '1';
      if (tok && nick && Number.isFinite(exp) && exp > now + 30000) {
        memoryState = { guestToken: gTok, sessionToken: tok, nickname: nick, expiresAt: exp, locked: locked };
        return { ...memoryState };
      }
    }
    return null;
  }

  function getSavedGuestIdentity() {
    const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    const token = memoryState.guestToken ||
      readStorage(ls, STORAGE_GUEST_TOKEN) ||
      readStorage(ss, STORAGE_GUEST_TOKEN) || '';
    const nickname = memoryState.nickname ||
      readStorage(ls, STORAGE_GUEST_NICK) ||
      readStorage(ss, STORAGE_GUEST_NICK) || '';
    const locked = memoryState.locked ||
      readStorage(ls, STORAGE_GUEST_LOCKED) === '1' ||
      readStorage(ss, STORAGE_GUEST_LOCKED) === '1';
    return {
      guestToken: token,
      nickname: nickname,
      locked: locked
    };
  }

  function persistDraftGuestIdentity(nickname, persistLocal) {
    if (!nickname) return;
    const useLocal = typeof persistLocal === 'boolean' ? persistLocal : shouldPersistGuestLocal();
    const gTok = getOrCreateGuestToken(useLocal);
    memoryState.nickname = nickname;
    const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    writeStorage(ss, STORAGE_GUEST_TOKEN, gTok);
    writeStorage(ss, STORAGE_GUEST_NICK, nickname);
    if (useLocal) {
      writeStorage(ls, STORAGE_REMEMBER, '1');
      writeStorage(ls, STORAGE_GUEST_TOKEN, gTok);
      writeStorage(ls, STORAGE_GUEST_NICK, nickname);
    }
  }

  function isPersistentGuestRemembered() {
    if (!shouldPersistGuestLocal()) return false;
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    const flag = readStorage(ls, STORAGE_REMEMBER);
    return flag !== '0';
  }

  function getOrCreateGuestToken(persistLocal) {
    const useLocal = typeof persistLocal === 'boolean' ? persistLocal : shouldPersistGuestLocal();
    let tok = memoryState.guestToken ||
      readStorage(typeof localStorage !== 'undefined' ? localStorage : null, STORAGE_GUEST_TOKEN) ||
      readStorage(typeof sessionStorage !== 'undefined' ? sessionStorage : null, STORAGE_GUEST_TOKEN);
    if (!tok) tok = generateGuestToken();
    memoryState.guestToken = tok;
    writeStorage(typeof sessionStorage !== 'undefined' ? sessionStorage : null, STORAGE_GUEST_TOKEN, tok);
    if (useLocal) {
      writeStorage(typeof localStorage !== 'undefined' ? localStorage : null, STORAGE_GUEST_TOKEN, tok);
    }
    return tok;
  }

  function saveGuestSession({ guestToken, sessionToken, nickname, expiresAt, locked }, persistLocal) {
    const useLocal = typeof persistLocal === 'boolean' ? persistLocal : shouldPersistGuestLocal();
    const expMs = typeof expiresAt === 'number' ? expiresAt : Date.parse(expiresAt || '') || (Date.now() + 24 * 60 * 60 * 1000);
    const isLocked = Boolean(locked);
    memoryState = { guestToken, sessionToken, nickname, expiresAt: expMs, locked: isLocked };
    const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    writeStorage(ss, STORAGE_GUEST_TOKEN, guestToken);
    writeStorage(ss, STORAGE_GUEST_SESSION, sessionToken);
    writeStorage(ss, STORAGE_GUEST_NICK, nickname);
    writeStorage(ss, STORAGE_GUEST_EXP, String(expMs));
    writeStorage(ss, STORAGE_GUEST_LOCKED, isLocked ? '1' : '0');
    if (useLocal) {
      writeStorage(ls, STORAGE_REMEMBER, '1');
      writeStorage(ls, STORAGE_GUEST_TOKEN, guestToken);
      writeStorage(ls, STORAGE_GUEST_SESSION, sessionToken);
      writeStorage(ls, STORAGE_GUEST_NICK, nickname);
      writeStorage(ls, STORAGE_GUEST_EXP, String(expMs));
      writeStorage(ls, STORAGE_GUEST_LOCKED, isLocked ? '1' : '0');
    } else {
      removeStorage(ls, STORAGE_REMEMBER);
      removeStorage(ls, STORAGE_GUEST_TOKEN);
      removeStorage(ls, STORAGE_GUEST_SESSION);
      removeStorage(ls, STORAGE_GUEST_NICK);
      removeStorage(ls, STORAGE_GUEST_EXP);
      removeStorage(ls, STORAGE_GUEST_LOCKED);
    }
  }

  function updateGuestSession(patch) {
    const current = loadGuestSession();
    if (!current || !patch) return current;
    const persistLocal = isPersistentGuestRemembered();
    saveGuestSession({
      guestToken: current.guestToken || getOrCreateGuestToken(persistLocal),
      sessionToken: patch.sessionToken || current.sessionToken,
      nickname: patch.nickname || current.nickname,
      expiresAt: patch.expiresAt || current.expiresAt,
      locked: typeof patch.locked === 'boolean' ? patch.locked : current.locked
    }, persistLocal);
    return loadGuestSession();
  }

  function clearGuestSession(options) {
    const preserveIdentity = !options || options.preserveIdentity !== false;
    const stores = [
      typeof sessionStorage !== 'undefined' ? sessionStorage : null,
      typeof localStorage !== 'undefined' ? localStorage : null
    ];
    if (preserveIdentity) {
      memoryState.sessionToken = '';
      memoryState.expiresAt = 0;
      stores.forEach(function (st) {
        removeStorage(st, STORAGE_GUEST_SESSION);
        removeStorage(st, STORAGE_GUEST_EXP);
      });
      return;
    }
    memoryState = { guestToken: '', sessionToken: '', nickname: '', expiresAt: 0, locked: false };
    klipyCustomerIdMemory = '';
    stores.forEach(function (st) {
      removeStorage(st, STORAGE_GUEST_TOKEN);
      removeStorage(st, STORAGE_GUEST_SESSION);
      removeStorage(st, STORAGE_GUEST_NICK);
      removeStorage(st, STORAGE_GUEST_EXP);
      removeStorage(st, STORAGE_GUEST_LOCKED);
      removeStorage(st, STORAGE_REMEMBER);
      removeStorage(st, STORAGE_KLIPY_CUSTOMER_ID);
    });
  }

  function applyStorageConsentMode(mode) {
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    if (mode === 'session') {
      removeStorage(ls, STORAGE_REMEMBER);
      removeStorage(ls, STORAGE_GUEST_TOKEN);
      removeStorage(ls, STORAGE_GUEST_SESSION);
      removeStorage(ls, STORAGE_GUEST_NICK);
      removeStorage(ls, STORAGE_GUEST_EXP);
      removeStorage(ls, STORAGE_GUEST_LOCKED);
      removeStorage(ls, STORAGE_KLIPY_CUSTOMER_ID);
      return;
    }
    const existingKlipyCid = klipyCustomerIdMemory || readStorage(ss, STORAGE_KLIPY_CUSTOMER_ID);
    if (existingKlipyCid) {
      writeStorage(ls, STORAGE_KLIPY_CUSTOMER_ID, existingKlipyCid);
    }
    const active = loadGuestSession();
    if (active) {
      saveGuestSession(active, true);
    } else {
      const saved = getSavedGuestIdentity();
      if (saved.nickname) {
        persistDraftGuestIdentity(saved.nickname, true);
      }
    }
  }

  function rerollGuestNickname() {
    const current = loadGuestSession();
    if (!current || current.locked) {
      return Promise.resolve({ ok: false, locked: Boolean(current && current.locked), session: current });
    }
    return apiFetch('/v1/guest/reroll', {
      method: 'POST',
      body: { preferredNickname: generateNickname() }
    }).then(function (res) {
      if (res.ok && res.data && res.data.sessionToken) {
        const updated = updateGuestSession({
          sessionToken: res.data.sessionToken,
          nickname: res.data.nickname,
          expiresAt: res.data.expiresAt,
          locked: Boolean(res.data.locked)
        });
        return { ok: true, locked: Boolean(updated && updated.locked), session: updated };
      }
      if (res.status === 409 && res.data && res.data.locked) {
        const updated = updateGuestSession({
          sessionToken: res.data.sessionToken || current.sessionToken,
          nickname: res.data.nickname || current.nickname,
          expiresAt: res.data.expiresAt || current.expiresAt,
          locked: true
        });
        return { ok: false, locked: true, session: updated, error: res.data.error };
      }
      return { ok: false, locked: false, session: loadGuestSession(), error: (res.data && res.data.error) || 'Could not change name right now.' };
    }).catch(function () {
      return { ok: false, locked: false, session: loadGuestSession(), error: 'Network error while changing name.' };
    });
  }

  function renderGuestIdentityActions(actionsEl, sess, onUpdated, updateNickFn) {
    actionsEl.textContent = '';
    if (sess.locked) {
      return;
    }
    const rerollBtn = document.createElement('button');
    rerollBtn.type = 'button';
    rerollBtn.className = 'button outline compact-btn guest-reroll-btn';
    rerollBtn.textContent = 'New Name';
    rerollBtn.addEventListener('click', function () {
      rerollBtn.disabled = true;
      rerollGuestNickname()
        .then(function (result) {
          const updated = loadGuestSession();
          if (updated) {
            if (typeof updateNickFn === 'function') updateNickFn(updated);
            renderGuestIdentityActions(actionsEl, updated, onUpdated, updateNickFn);
          }
          if (typeof onUpdated === 'function') onUpdated(updated, result);
        })
        .finally(function () {
          rerollBtn.disabled = false;
        });
    });
    actionsEl.appendChild(rerollBtn);
  }

  function renderVerifiedInlineBar(hostEl, sess, options) {
    if (!hostEl || !sess) return;
    const opts = options || {};

    // Update existing inline bar or mounted check-in card in place so Turnstile stays visible without flickering
    const existingMounted = hostEl.querySelector('[data-ts-mounted="1"]');
    if (existingMounted) {
      const existingNick = existingMounted.querySelector('.guest-nick-badge');
      if (existingNick) existingNick.textContent = sess.nickname;
      const existingActions = existingMounted.querySelector('.guest-verified-actions');
      if (existingActions) {
        renderGuestIdentityActions(existingActions, sess, opts.onUpdated, function (u) {
          if (existingNick && u) existingNick.textContent = u.nickname;
        });
      }
      return;
    }

    hostEl.textContent = '';

    const bar = document.createElement('div');
    bar.className = 'guest-verified-bar';
    bar.setAttribute('data-ts-mounted', '1');
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Guest identity and spam check');

    const topRow = document.createElement('div');
    topRow.className = 'guest-verified-top';

    const left = document.createElement('div');
    left.className = 'guest-verified-left';

    const postingLabel = document.createElement('span');
    postingLabel.className = 'guest-nick-label';
    postingLabel.textContent = 'Posting as';

    const nickBadge = document.createElement('span');
    nickBadge.className = 'guest-nick-badge';
    nickBadge.textContent = sess.nickname;

    left.appendChild(postingLabel);
    left.appendChild(nickBadge);

    const right = document.createElement('div');
    right.className = 'guest-verified-actions';
    renderGuestIdentityActions(right, sess, opts.onUpdated, function (u) {
      if (u) nickBadge.textContent = u.nickname;
    });

    topRow.appendChild(left);
    topRow.appendChild(right);
    bar.appendChild(topRow);

    if (activeSiteKey && typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:') {
      const widgetWrap = document.createElement('div');
      widgetWrap.className = 'guest-turnstile-wrap';
      bar.appendChild(widgetWrap);

      loadTurnstileScript()
        .then(function (turnstile) {
          if (!hostEl.contains(bar) || !bar.isConnected) return;
          const isLight = document.documentElement.getAttribute('data-theme') === 'light';
          turnstile.render(widgetWrap, {
            sitekey: activeSiteKey,
            theme: isLight ? 'light' : 'dark',
            appearance: 'always',
            callback: function (tsToken) {
              if (loadGuestSession()) return;
              const persistLocal = isPersistentGuestRemembered() || !prefersNoPersistentStorage();
              const guestToken = getOrCreateGuestToken(persistLocal);
              fetch(RELAY_BASE_URL + '/v1/guest/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({
                  turnstileToken: tsToken,
                  guestToken: guestToken,
                  preferredNickname: nickBadge.textContent || sess.nickname
                })
              })
                .then(function (res) { return res.json().then(function (data) { return { ok: res.ok, data: data }; }); })
                .then(function (result) {
                  if (!result.ok || !result.data || !result.data.sessionToken) return;
                  saveGuestSession({
                    guestToken: guestToken,
                    sessionToken: result.data.sessionToken,
                    nickname: result.data.nickname,
                    expiresAt: result.data.expiresAt,
                    locked: Boolean(result.data.locked)
                  }, persistLocal);
                  const latest = loadGuestSession();
                  if (latest) {
                    nickBadge.textContent = latest.nickname;
                    renderGuestIdentityActions(right, latest, opts.onUpdated, function (u) {
                      if (u) nickBadge.textContent = u.nickname;
                    });
                    if (typeof opts.onVerified === 'function') opts.onVerified(latest);
                  }
                })
                .catch(function () {});
            }
          });
        })
        .catch(function () {});
    }

    hostEl.appendChild(bar);
  }

  function setSiteKey(key) {
    if (typeof key === 'string' && key.trim()) {
      activeSiteKey = key.trim();
    }
  }

  function loadTurnstileScript() {
    if (typeof window === 'undefined') return Promise.reject(new Error('No browser window'));
    if (window.turnstile && typeof window.turnstile.render === 'function') {
      return Promise.resolve(window.turnstile);
    }
    if (turnstileLoadPromise) return turnstileLoadPromise;
    turnstileLoadPromise = new Promise(function (resolve, reject) {
      const existing = document.querySelector('script[data-amaes-turnstile]');
      if (existing) {
        existing.addEventListener('load', function () {
          if (window.turnstile) resolve(window.turnstile);
          else reject(new Error('Turnstile unavailable'));
        });
        existing.addEventListener('error', function () {
          turnstileLoadPromise = null;
          reject(new Error('Verification widget blocked or failed to load'));
        });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.setAttribute('data-amaes-turnstile', '1');
      script.onload = function () {
        if (window.turnstile && typeof window.turnstile.render === 'function') {
          resolve(window.turnstile);
        } else {
          turnstileLoadPromise = null;
          reject(new Error('Verification widget failed to initialize'));
        }
      };
      script.onerror = function () {
        turnstileLoadPromise = null;
        reject(new Error('Verification widget could not load. Allow challenges.cloudflare.com to post or vote.'));
      };
      document.head.appendChild(script);
    });
    return turnstileLoadPromise;
  }

  function mountInlineCheckin(hostEl, options) {
    if (!hostEl) return null;
    const opts = options || {};
    const existing = loadGuestSession();
    if (existing) {
      renderVerifiedInlineBar(hostEl, existing, opts);
      return null;
    }
    hostEl.textContent = '';

    const card = document.createElement('div');
    card.className = 'guest-checkin-card is-inline';
    card.setAttribute('data-ts-mounted', '1');
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', 'Guest identity and spam check');

    const savedIdent = getSavedGuestIdentity();
    let chosenNick = savedIdent.nickname || generateNickname();
    persistDraftGuestIdentity(chosenNick, shouldPersistGuestLocal());

    const nickRow = document.createElement('div');
    nickRow.className = 'guest-nick-row';
    const nickLabel = document.createElement('span');
    nickLabel.className = 'guest-nick-label';
    nickLabel.textContent = 'Posting as';
    const nickBadge = document.createElement('span');
    nickBadge.className = 'guest-nick-badge';
    nickBadge.textContent = chosenNick;
    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'guest-verified-actions';
    const rerollBtn = document.createElement('button');
    rerollBtn.type = 'button';
    rerollBtn.className = 'button outline compact-btn guest-reroll-btn';
    rerollBtn.textContent = 'New Name';
    rerollBtn.addEventListener('click', function () {
      chosenNick = generateNickname();
      nickBadge.textContent = chosenNick;
      persistDraftGuestIdentity(chosenNick, rememberChk.checked);
    });
    actionsWrap.appendChild(rerollBtn);
    nickRow.appendChild(nickLabel);
    nickRow.appendChild(nickBadge);
    nickRow.appendChild(actionsWrap);

    const rememberLabel = document.createElement('label');
    rememberLabel.className = 'guest-remember-row';
    const rememberChk = document.createElement('input');
    rememberChk.type = 'checkbox';
    rememberChk.checked = !prefersNoPersistentStorage();
    const rememberText = document.createElement('span');
    rememberText.textContent = 'Remember my guest handle in this browser';
    rememberLabel.appendChild(rememberChk);
    rememberLabel.appendChild(rememberText);

    const widgetWrap = document.createElement('div');
    widgetWrap.className = 'guest-turnstile-wrap';

    const statusEl = document.createElement('div');
    statusEl.className = 'guest-checkin-status';
    statusEl.textContent = 'Loading Cloudflare check...';

    card.appendChild(nickRow);
    card.appendChild(rememberLabel);
    card.appendChild(widgetWrap);
    card.appendChild(statusEl);
    hostEl.appendChild(card);

    let widgetId = null;
    let active = true;

    function showRetryButton(message) {
      statusEl.textContent = message + ' ';
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'button outline compact-btn';
      retryBtn.textContent = 'Retry';
      retryBtn.addEventListener('click', function () {
        mountInlineCheckin(hostEl, opts);
      });
      statusEl.appendChild(retryBtn);
    }

    if (!activeSiteKey) {
      statusEl.textContent = 'Verification is not configured.';
      return null;
    }

    loadTurnstileScript()
      .then(function (turnstile) {
        if (!active || !hostEl.contains(card)) return;
        statusEl.textContent = '';
        const isLight = document.documentElement.getAttribute('data-theme') === 'light';
        widgetId = turnstile.render(widgetWrap, {
          sitekey: activeSiteKey,
          theme: isLight ? 'light' : 'dark',
          appearance: 'always',
          callback: function (tsToken) {
            if (!active) return;
            statusEl.textContent = 'Checking session...';
            const persistLocal = rememberChk.checked;
            const guestToken = getOrCreateGuestToken(persistLocal);
            fetch(RELAY_BASE_URL + '/v1/guest/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({
                turnstileToken: tsToken,
                guestToken: guestToken,
                preferredNickname: chosenNick
              })
            })
              .then(function (res) {
                return res.json().then(function (data) { return { ok: res.ok, data: data }; });
              })
              .then(function (result) {
                if (!active) return;
                if (!result.ok || !result.data || !result.data.sessionToken) {
                  statusEl.textContent = (result.data && result.data.error) || 'Check failed. Please retry.';
                  if (widgetId !== null && turnstile.reset) {
                    try { turnstile.reset(widgetId); } catch (_) {}
                  }
                  return;
                }
                saveGuestSession({
                  guestToken: guestToken,
                  sessionToken: result.data.sessionToken,
                  nickname: result.data.nickname,
                  expiresAt: result.data.expiresAt,
                  locked: Boolean(result.data.locked)
                }, persistLocal);
                active = false;
                const verifiedSession = loadGuestSession();
                statusEl.textContent = '';
                rememberLabel.hidden = true;
                if (verifiedSession) {
                  nickBadge.textContent = verifiedSession.nickname;
                  renderGuestIdentityActions(actionsWrap, verifiedSession, opts.onUpdated, function (u) {
                    if (u) nickBadge.textContent = u.nickname;
                  });
                }
                if (typeof opts.onVerified === 'function') opts.onVerified(verifiedSession);
              })
              .catch(function () {
                if (active) showRetryButton('Network error during check.');
              });
          },
          'error-callback': function () {
            if (active) showRetryButton('Check errored.');
          },
          'expired-callback': function () {
            if (active) statusEl.textContent = 'Check expired. Please try again.';
          }
        });
      })
      .catch(function (err) {
        if (active) {
          showRetryButton((err && err.message) ? err.message : 'Check widget could not load.');
        }
      });

    return function destroy() {
      active = false;
      if (widgetId !== null && window.turnstile && typeof window.turnstile.remove === 'function') {
        try { window.turnstile.remove(widgetId); } catch (_) {}
      }
      hostEl.textContent = '';
    };
  }

  function ensureGuestSession(mountContainer) {
    const existing = loadGuestSession();
    if (existing) return Promise.resolve(existing);

    return new Promise(function (resolve, reject) {
      const host = mountContainer || document.body;
      const oldPanel = host.querySelector('.guest-checkin-card');
      if (oldPanel) oldPanel.remove();

      const card = document.createElement('div');
      card.className = 'guest-checkin-card';
      card.setAttribute('role', 'region');
      card.setAttribute('aria-label', 'Guest verification');

      const header = document.createElement('div');
      header.className = 'guest-checkin-head';
      const title = document.createElement('strong');
      title.textContent = 'Quick Guest Check-In (24h)';
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'guest-checkin-close';
      closeBtn.textContent = 'Cancel';
      header.appendChild(title);
      header.appendChild(closeBtn);

      const savedIdent = getSavedGuestIdentity();
      let chosenNick = savedIdent.nickname || generateNickname();
      persistDraftGuestIdentity(chosenNick, shouldPersistGuestLocal());

      const nickRow = document.createElement('div');
      nickRow.className = 'guest-nick-row';
      const nickLabel = document.createElement('span');
      nickLabel.className = 'guest-nick-label';
      nickLabel.textContent = 'Guest handle:';
      const nickBadge = document.createElement('span');
      nickBadge.className = 'guest-nick-badge';
      nickBadge.textContent = chosenNick;
      const rerollBtn = document.createElement('button');
      rerollBtn.type = 'button';
      rerollBtn.className = 'button outline compact-btn guest-reroll-btn';
      rerollBtn.textContent = 'New Name';
      rerollBtn.addEventListener('click', function () {
        chosenNick = generateNickname();
        nickBadge.textContent = chosenNick;
        persistDraftGuestIdentity(chosenNick, rememberChk.checked);
      });
      nickRow.appendChild(nickLabel);
      nickRow.appendChild(nickBadge);
      nickRow.appendChild(rerollBtn);

      const rememberLabel = document.createElement('label');
      rememberLabel.className = 'guest-remember-row';
      const rememberChk = document.createElement('input');
      rememberChk.type = 'checkbox';
      rememberChk.checked = !prefersNoPersistentStorage();
      const rememberText = document.createElement('span');
      rememberText.textContent = 'Remember my guest handle in this browser (localStorage)';
      rememberLabel.appendChild(rememberChk);
      rememberLabel.appendChild(rememberText);

      const widgetWrap = document.createElement('div');
      widgetWrap.className = 'guest-turnstile-wrap';

      const statusEl = document.createElement('div');
      statusEl.className = 'guest-checkin-status';
      statusEl.textContent = 'Loading human verification...';

      card.appendChild(header);
      card.appendChild(nickRow);
      card.appendChild(rememberLabel);
      card.appendChild(widgetWrap);
      card.appendChild(statusEl);
      host.prepend(card);

      let widgetId = null;
      let settled = false;

      function cleanup() {
        if (widgetId !== null && window.turnstile && typeof window.turnstile.remove === 'function') {
          try { window.turnstile.remove(widgetId); } catch (_) {}
        }
        card.remove();
      }

      closeBtn.addEventListener('click', function () {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('cancelled'));
      });

      if (!activeSiteKey) {
        statusEl.textContent = 'Verification is not configured on this environment.';
        return;
      }

      loadTurnstileScript()
        .then(function (turnstile) {
          if (settled) return;
          statusEl.textContent = 'Complete the check below to continue as ' + chosenNick + '.';
          const isLight = document.documentElement.getAttribute('data-theme') === 'light';
          widgetId = turnstile.render(widgetWrap, {
            sitekey: activeSiteKey,
            theme: isLight ? 'light' : 'dark',
            appearance: 'always',
            callback: function (tsToken) {
              if (settled) return;
              statusEl.textContent = 'Verifying...';
              const persistLocal = rememberChk.checked;
              const guestToken = getOrCreateGuestToken(persistLocal);
              fetch(RELAY_BASE_URL + '/v1/guest/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({
                  turnstileToken: tsToken,
                  guestToken: guestToken,
                  preferredNickname: chosenNick
                })
              })
                .then(function (res) {
                  return res.json().then(function (data) { return { ok: res.ok, data: data }; });
                })
                .then(function (result) {
                  if (settled) return;
                  if (!result.ok || !result.data || !result.data.sessionToken) {
                    statusEl.textContent = (result.data && result.data.error) || 'Verification failed. Please try again.';
                    if (widgetId !== null && turnstile.reset) {
                      try { turnstile.reset(widgetId); } catch (_) {}
                    }
                    return;
                  }
                  const saved = {
                    guestToken: guestToken,
                    sessionToken: result.data.sessionToken,
                    nickname: result.data.nickname,
                    expiresAt: result.data.expiresAt,
                    locked: Boolean(result.data.locked)
                  };
                  saveGuestSession(saved, persistLocal);
                  settled = true;
                  cleanup();
                  resolve(loadGuestSession());
                })
                .catch(function () {
                  if (settled) return;
                  statusEl.textContent = 'Network error during verification. Please try again.';
                });
            },
            'error-callback': function () {
              if (!settled) statusEl.textContent = 'Verification check errored. Refresh or retry.';
            },
            'expired-callback': function () {
              if (!settled) statusEl.textContent = 'Verification expired. Please check the box again.';
            }
          });
        })
        .catch(function (err) {
          if (!settled) {
            statusEl.textContent = err && err.message ? err.message : 'Verification widget could not load.';
          }
        });
    });
  }

  function formatRelativeTime(iso) {
    const ts = Date.parse(iso || '');
    if (!Number.isFinite(ts)) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return Math.floor(diffSec / 60) + 'm ago';
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + 'h ago';
    if (diffSec < 2592000) return Math.floor(diffSec / 86400) + 'd ago';
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  const apiMemoryCache = new Map();
  const apiInFlightGets = new Map();
  const API_CACHE_PREFIX = 'amaes_api_cache:';

  function getApiCacheTtl(path) {
    if (path.indexOf('/v1/community/summary') === 0) return 120 * 1000;
    if (path.indexOf('/v1/comments') === 0) return 60 * 1000;
    if (path.indexOf('/v1/requests') === 0) return 60 * 1000;
    if (path.indexOf('/v1/gifs/') === 0) return 300 * 1000;
    return 0;
  }

  function readApiCache(path, ttlMs) {
    if (!ttlMs) return null;
    const now = Date.now();
    const mem = apiMemoryCache.get(path);
    if (mem && (now - mem.ts) <= ttlMs) return mem.data;
    const isSharedSummary = path.indexOf('/v1/community/summary') === 0;
    const stores = [];
    if (isSharedSummary) {
      try { if (typeof localStorage !== 'undefined') stores.push(localStorage); } catch (_) {}
    }
    try { if (typeof sessionStorage !== 'undefined') stores.push(sessionStorage); } catch (_) {}
    for (let i = 0; i < stores.length; i += 1) {
      try {
        const raw = stores[i].getItem(API_CACHE_PREFIX + path);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (parsed && Number.isFinite(parsed.ts) && (now - parsed.ts) <= ttlMs) {
          apiMemoryCache.set(path, parsed);
          return parsed.data;
        }
      } catch (_) {}
    }
    return null;
  }

  function writeApiCache(path, data) {
    const entry = { ts: Date.now(), data: data };
    apiMemoryCache.set(path, entry);
    const str = JSON.stringify(entry);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(API_CACHE_PREFIX + path, str);
      }
      if (path.indexOf('/v1/community/summary') === 0 && typeof localStorage !== 'undefined') {
        localStorage.setItem(API_CACHE_PREFIX + path, str);
      }
    } catch (_) {}
  }

  function invalidateApiCache() {
    apiMemoryCache.clear();
    const stores = [];
    try { if (typeof sessionStorage !== 'undefined') stores.push(sessionStorage); } catch (_) {}
    try { if (typeof localStorage !== 'undefined') stores.push(localStorage); } catch (_) {}
    stores.forEach(function (st) {
      try {
        for (let i = st.length - 1; i >= 0; i -= 1) {
          const k = st.key(i);
          if (k && k.indexOf(API_CACHE_PREFIX) === 0) {
            st.removeItem(k);
          }
        }
      } catch (_) {}
    });
  }

  function apiFetch(path, options) {
    const opts = options || {};
    const method = String(opts.method || 'GET').toUpperCase();
    const ttlMs = (method === 'GET' && !opts.force) ? getApiCacheTtl(path) : 0;

    if (ttlMs > 0) {
      const cached = readApiCache(path, ttlMs);
      if (cached !== null) {
        return Promise.resolve({ ok: true, status: 200, data: cached, fromCache: true });
      }
      if (apiInFlightGets.has(path)) {
        return apiInFlightGets.get(path);
      }
    }

    const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    // Avoid attaching custom X-AMAES-Guest-Session header on anonymous public GETs (summary/gifs) to prevent wasted CORS OPTIONS preflight Worker invocations
    const needsGuestHeader = method !== 'GET' || path.indexOf('/v1/comments') === 0 || path.indexOf('/v1/requests') === 0;
    const sess = needsGuestHeader ? loadGuestSession() : null;
    if (sess && sess.sessionToken) {
      headers['X-AMAES-Guest-Session'] = sess.sessionToken;
    }
    if (opts.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const reqPromise = fetch(RELAY_BASE_URL + path, {
      method: method,
      cache: opts.cache || (method === 'GET' ? 'default' : 'no-store'),
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 401 && data && data.requiresVerification) {
          clearGuestSession();
        }
        if (method !== 'GET' && res.ok) {
          invalidateApiCache();
        } else if (method === 'GET' && res.ok && getApiCacheTtl(path) > 0) {
          writeApiCache(path, data);
        }
        return { ok: res.ok, status: res.status, data: data };
      });
    }).finally(function () {
      if (method === 'GET') apiInFlightGets.delete(path);
    });

    if (method === 'GET' && ttlMs > 0) {
      apiInFlightGets.set(path, reqPromise);
    }
    return reqPromise;
  }

  // --- Smart @ Mentions, # Question Pinpoints & Internal Portal Link Beautifier ---
  const PORTAL_ORIGIN = 'https://study-tool-amaes.pages.dev';
  let mentionCatalog = null;
  let mentionCatalogPromise = null;
  const courseQuestionCache = new Map();
  const courseQuestionPromises = new Map();

  function loadMentionCatalog() {
    if (mentionCatalog) return Promise.resolve(mentionCatalog);
    if (mentionCatalogPromise) return mentionCatalogPromise;
    if (typeof window === 'undefined' || window.location.protocol === 'file:') {
      mentionCatalog = { byCode: new Map(), byPath: new Map(), entries: [] };
      return Promise.resolve(mentionCatalog);
    }
    mentionCatalogPromise = Promise.all([
      (window.amaesPortal && typeof window.amaesPortal.getManifest === 'function'
        ? window.amaesPortal.getManifest()
        : fetch('/data/manifest.json', { headers: { Accept: 'application/json' } })
            .then(function (r) { return r.ok ? r.json() : null; })
            .catch(function () { return null; })),
      fetch('/data/shs-catalog.json', { cache: 'force-cache', headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; })
    ]).then(function (results) {
      const manifest = results[0];
      const shs = results[1];
      const byCode = new Map();
      const byPath = new Map();
      const entries = [];

      const courses = manifest && Array.isArray(manifest.courses) ? manifest.courses : [];
      courses.forEach(function (c) {
        if (!c || !c.code) return;
        const code = String(c.code).trim().toUpperCase();
        const title = String(c.title || code).trim();
        const aliases = Array.isArray(c.aliases) ? c.aliases.map(String) : [];
        const href = String(c.canonicalPath || ('/courses/?q=' + encodeURIComponent(code)));
        const item = {
          kind: 'course',
          code: code,
          title: title,
          aliases: aliases,
          href: href,
          verifiedCount: Number(c.verifiedCount || 0),
          totalEntries: Number(c.totalEntries || 0),
          unansweredCount: Number(c.unansweredKnownWrongCount || 0),
          searchBlob: (code + ' ' + title + ' ' + aliases.join(' ')).toLowerCase()
        };
        byCode.set(code, item);
        byPath.set(href.replace(/\/+$/, ''), item);
        entries.push(item);
      });

      const uncatItem = {
        kind: 'course',
        code: 'UNCATEGORIZED',
        title: 'Uncategorized Archive',
        aliases: ['Uncategorized', 'Unverified Bank'],
        href: '/courses/uncategorized/',
        verifiedCount: 0,
        totalEntries: Number(manifest && manifest.uncategorized ? manifest.uncategorized.totalEntries : 0),
        unansweredCount: 0,
        searchBlob: 'uncategorized archive unverified bank'
      };
      byCode.set('UNCATEGORIZED', uncatItem);
      byPath.set('/courses/uncategorized', uncatItem);
      entries.push(uncatItem);

      const shsSubjects = shs && Array.isArray(shs.subjects) ? shs.subjects : [];
      shsSubjects.forEach(function (s) {
        if (!s || !s.code) return;
        const code = String(s.code).trim().toUpperCase();
        if (byCode.has(code)) return;
        const title = String(s.title || code).trim();
        const grades = Array.isArray(s.grades) ? s.grades.map(function (g) { return 'Grade ' + g; }).join(' / ') : 'SHS';
        const href = '/programs/senior-high-school?q=' + encodeURIComponent(code);
        const item = {
          kind: 'shs',
          code: code,
          title: title,
          aliases: [],
          subtitle: grades,
          href: href,
          searchBlob: (code + ' ' + title + ' shs senior high ' + grades).toLowerCase()
        };
        byCode.set(code, item);
        entries.push(item);
      });

      const channelDefs = [
        { code: 'GENERAL', handle: 'General', title: 'General Forum', href: '/community?channel=GENERAL#siteForumSection', aliases: ['forum', 'general'] },
        { code: 'TOOLKIT', handle: 'Help', title: 'Help & Feedback Forum', href: '/community?channel=TOOLKIT#siteForumSection', aliases: ['toolkit', 'feedback', 'support', 'bug'] },
        { code: 'REVIEWS', handle: 'Reviews', title: 'Reviews & Ratings Forum', href: '/community?channel=REVIEWS#siteForumSection', aliases: ['reviews', 'rating', 'ratings', 'review'] },
        { code: 'SHS', handle: 'SHS', title: 'Senior High (SHS) Forum', href: '/community?channel=SHS#siteForumSection', aliases: ['senior high', 'grade 11', 'grade 12'] }
      ];
      channelDefs.forEach(function (ch) {
        const item = {
          kind: 'channel',
          code: ch.code,
          handle: ch.handle,
          title: ch.title,
          href: ch.href,
          searchBlob: (ch.code + ' ' + ch.handle + ' ' + ch.title + ' ' + ch.aliases.join(' ')).toLowerCase()
        };
        byCode.set(ch.code, item);
        if (ch.handle.toUpperCase() !== ch.code) byCode.set(ch.handle.toUpperCase(), item);
        entries.push(item);
      });

      mentionCatalog = { byCode: byCode, byPath: byPath, entries: entries };
      return mentionCatalog;
    });
    return mentionCatalogPromise;
  }

  function loadCourseQuestions(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) return Promise.resolve(null);
    if (courseQuestionCache.has(code)) return Promise.resolve(courseQuestionCache.get(code));
    if (courseQuestionPromises.has(code)) return courseQuestionPromises.get(code);
    if (typeof window === 'undefined' || window.location.protocol === 'file:') return Promise.resolve(null);
    const p = fetch('/data/courses/' + encodeURIComponent(code) + '.json', { cache: 'force-cache', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || (!Array.isArray(data.questions) && !Array.isArray(data.unansweredQuestions))) {
          courseQuestionCache.set(code, null);
          return null;
        }
        const normalized = {
          subjectCode: String(data.subjectCode || code).toUpperCase(),
          subjectName: String(data.subjectName || code),
          canonicalPath: String(data.canonicalPath || ('/courses/?q=' + encodeURIComponent(code))),
          questions: Array.isArray(data.questions) ? data.questions : [],
          unansweredQuestions: Array.isArray(data.unansweredQuestions) ? data.unansweredQuestions : []
        };
        courseQuestionCache.set(code, normalized);
        return normalized;
      })
      .catch(function () {
        courseQuestionCache.set(code, null);
        return null;
      });
    courseQuestionPromises.set(code, p);
    return p;
  }

  function resolveQuestionItem(courseData, qRef) {
    if (!courseData || !qRef) return null;
    const clean = String(qRef).trim().toUpperCase();
    const m = clean.match(/^(U?)(\d+)$/);
    if (!m) return null;
    const isUnanswered = Boolean(m[1]);
    const idx = parseInt(m[2], 10) - 1;
    if (!Number.isFinite(idx) || idx < 0) return null;
    if (isUnanswered) {
      const u = courseData.unansweredQuestions[idx];
      if (!u) return null;
      return {
        refLabel: 'U' + (idx + 1),
        hash: '#q-u' + (idx + 1),
        question: String(u.question || ''),
        answer: '',
        wrongAnswers: Array.isArray(u.wrongAnswers) ? u.wrongAnswers : [],
        brokenKey: Boolean(u.brokenKey),
        status: u.brokenKey ? 'broken' : 'unanswered'
      };
    }
    const q = courseData.questions[idx];
    if (!q) return null;
    return {
      refLabel: String(idx + 1),
      hash: '#q-' + (idx + 1),
      question: String(q.question || ''),
      answer: String(q.answer || ''),
      wrongAnswers: [],
      brokenKey: false,
      status: q.verified ? 'verified' : 'unverified'
    };
  }

  function truncateSnippet(str, maxLen) {
    const clean = String(str || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLen) return clean;
    return clean.slice(0, Math.max(1, maxLen - 1)).trimEnd() + '…';
  }

  function createMentionPill(label, href, extraClass, nonInteractive, onSamePageClick) {
    const el = document.createElement(nonInteractive ? 'span' : 'a');
    el.className = 'mention-chip' + (extraClass ? (' ' + extraClass) : '');
    el.textContent = label;
    if (!nonInteractive && href) {
      el.href = href;
      if (typeof onSamePageClick === 'function') {
        el.addEventListener('click', function (ev) {
          if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
          ev.preventDefault();
          onSamePageClick();
        });
      }
    }
    return el;
  }

  function renderQuestionContextCards(hostEl, questionRefs, currentSubjectCode) {
    if (!hostEl || !Array.isArray(questionRefs) || questionRefs.length === 0) return;
    const seen = new Set();
    const uniqueRefs = [];
    for (let i = 0; i < questionRefs.length && uniqueRefs.length < 3; i += 1) {
      const r = questionRefs[i];
      const key = r.code + '#' + r.qRef;
      if (seen.has(key)) continue;
      seen.add(key);
      uniqueRefs.push(r);
    }
    if (uniqueRefs.length === 0) return;

    const wrap = document.createElement('div');
    wrap.className = 'mention-q-cards';
    hostEl.appendChild(wrap);

    uniqueRefs.forEach(function (ref) {
      loadCourseQuestions(ref.code).then(function (courseData) {
        if (!wrap.isConnected || !courseData) return;
        const item = resolveQuestionItem(courseData, ref.qRef);
        if (!item) return;

        const targetHref = courseData.canonicalPath + item.hash;
        const isSameCourse = String(currentSubjectCode || '').toUpperCase() === courseData.subjectCode;

        const card = document.createElement('a');
        card.className = 'mention-q-card';
        card.href = targetHref;
        if (isSameCourse) {
          card.addEventListener('click', function (ev) {
            if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
            ev.preventDefault();
            try {
              window.dispatchEvent(new CustomEvent('amaes:jump-question', { detail: { hash: item.hash } }));
            } catch (_) {}
          });
        }

        const top = document.createElement('div');
        top.className = 'mention-q-card-top';
        const refTag = document.createElement('strong');
        refTag.className = 'mention-q-card-ref';
        refTag.textContent = courseData.subjectCode + ' · #' + item.refLabel;
        const badge = document.createElement('span');
        if (item.status === 'verified') {
          badge.className = 'qa-badge is-verified';
          badge.textContent = 'Verified';
        } else if (item.status === 'broken') {
          badge.className = 'qa-badge is-broken-key';
          badge.textContent = 'Broken Key';
        } else if (item.status === 'unanswered') {
          badge.className = 'qa-badge is-known-wrong';
          badge.textContent = 'Known Wrong';
        } else {
          badge.className = 'qa-badge is-unverified';
          badge.textContent = 'Unverified';
        }
        const jumpLbl = document.createElement('span');
        jumpLbl.className = 'mention-q-card-jump';
        jumpLbl.textContent = 'Jump to question';
        top.appendChild(refTag);
        top.appendChild(badge);
        top.appendChild(jumpLbl);

        const qLine = document.createElement('div');
        qLine.className = 'mention-q-card-q';
        qLine.textContent = truncateSnippet(item.question, 160);

        const aLine = document.createElement('div');
        aLine.className = 'mention-q-card-a';
        if (item.answer) {
          const aLbl = document.createElement('span');
          aLbl.textContent = 'Stored Answer: ';
          const aStrong = document.createElement('strong');
          aStrong.textContent = truncateSnippet(item.answer, 110);
          aLine.appendChild(aLbl);
          aLine.appendChild(aStrong);
        } else if (item.wrongAnswers.length > 0) {
          const wLbl = document.createElement('span');
          wLbl.textContent = 'Known Wrong: ';
          const wStrong = document.createElement('strong');
          wStrong.textContent = truncateSnippet(item.wrongAnswers.join(' | '), 110);
          aLine.appendChild(wLbl);
          aLine.appendChild(wStrong);
        } else {
          aLine.textContent = 'No verified answer recorded yet.';
        }

        card.appendChild(top);
        card.appendChild(qLine);
        card.appendChild(aLine);
        wrap.appendChild(card);
      });
    });
  }

  function renderMentionBody(containerEl, rawText, options) {
    const opts = options || {};
    const text = String(rawText || '');
    const nonInteractive = Boolean(opts.nonInteractive);
    const ctxCode = String(opts.subjectCode || '').trim().toUpperCase();
    const isForumCtx = Boolean(opts.isSiteForum || ctxCode === 'GENERAL' || ctxCode === 'TOOLKIT' || ctxCode === 'SHS' || ctxCode === 'REVIEWS');
    const threadsById = opts.threadsById || null;
    const onThreadJump = typeof opts.onThreadJump === 'function' ? opts.onThreadJump : null;
    const contextHostEl = opts.contextHostEl || null;

    const hasCandidate = text.indexOf('@') !== -1 ||
      text.indexOf('#') !== -1 ||
      text.indexOf('study-tool-amaes.pages.dev') !== -1;

    if (!hasCandidate) {
      containerEl.appendChild(document.createTextNode(text));
      return;
    }

    const placeholder = document.createTextNode(text);
    containerEl.appendChild(placeholder);

    loadMentionCatalog().then(function (catalog) {
      if (!containerEl.isConnected) return;
      const frag = document.createDocumentFragment();
      const questionRefs = [];
      const tokenRe = /(https:\/\/study-tool-amaes\.pages\.dev\/[^\s<>()]+)|(^|[\s(\["'])@thread:([a-zA-Z0-9_-]{3,64})\b|(^|[\s(\["'])@([A-Za-z0-9_-]{2,24})(?:#(U?\d{1,5}))?\b|(^|[\s(\["'])#(U?\d{1,5})\b/gi;
      let lastIdx = 0;
      let match;

      while ((match = tokenRe.exec(text)) !== null) {
        if (match.index > lastIdx) {
          frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
        }

        if (match[1]) {
          const cleanUrl = match[1].replace(/[.,!?;:]+$/, '');
          const trail = match[1].slice(cleanUrl.length);
          let parsed = null;
          try { parsed = new URL(cleanUrl); } catch (_) {}
          if (parsed && parsed.origin === PORTAL_ORIGIN) {
            const normPath = parsed.pathname.replace(/\/+$/, '');
            const courseEntry = catalog.byPath.get(normPath);
            const qHashMatch = (parsed.hash || '').match(/^#q-(u?)(\d+)$/i);
            let label = 'Portal · ' + (parsed.pathname || '/');
            let chipCls = 'is-portal-link';
            let samePageFn = null;
            if (courseEntry) {
              if (qHashMatch) {
                const qRef = (qHashMatch[1] ? 'U' : '') + qHashMatch[2];
                label = courseEntry.code + ' #' + qRef;
                chipCls = 'is-question';
                questionRefs.push({ code: courseEntry.code, qRef: qRef });
                if (!isForumCtx && ctxCode === courseEntry.code) {
                  samePageFn = function () {
                    try { window.dispatchEvent(new CustomEvent('amaes:jump-question', { detail: { hash: '#q-' + qRef.toLowerCase() } })); } catch (_) {}
                  };
                }
              } else if (parsed.hash === '#discussion') {
                label = courseEntry.code + ' · Discussion';
                chipCls = 'is-subject';
              } else {
                label = courseEntry.code + ' · ' + truncateSnippet(courseEntry.title, 34);
                chipCls = 'is-subject';
              }
            } else if (normPath === '/community') {
              const chParam = (parsed.searchParams.get('channel') || '').toUpperCase();
              const chEntry = catalog.byCode.get(chParam);
              label = chEntry ? ('Forum · ' + chEntry.title) : 'Community Forum';
              chipCls = 'is-thread';
            } else if (normPath === '/programs/senior-high-school') {
              label = 'Senior High (SHS)';
              chipCls = 'is-subject';
            }
            frag.appendChild(createMentionPill(label, cleanUrl, chipCls, nonInteractive, samePageFn));
          } else {
            frag.appendChild(document.createTextNode(cleanUrl));
          }
          if (trail) frag.appendChild(document.createTextNode(trail));
        } else if (match[3]) {
          if (match[2]) frag.appendChild(document.createTextNode(match[2]));
          const threadId = match[3];
          const foundThread = threadsById ? threadsById.get(threadId) : null;
          const tLabel = foundThread
            ? ('Thread: ' + truncateSnippet(foundThread.title || foundThread.body || threadId, 38))
            : ('Thread #' + threadId.slice(-6));
          const tHref = '#comment-' + encodeURIComponent(threadId);
          frag.appendChild(createMentionPill(
            tLabel,
            tHref,
            'is-thread',
            nonInteractive,
            onThreadJump ? function () { onThreadJump(threadId); } : null
          ));
        } else if (match[5]) {
          if (match[4]) frag.appendChild(document.createTextNode(match[4]));
          const code = match[5].toUpperCase();
          const qRef = match[6] ? match[6].toUpperCase() : '';
          const entry = catalog.byCode.get(code);
          if (entry) {
            if (qRef && entry.kind === 'course') {
              const qHash = '#q-' + qRef.toLowerCase();
              questionRefs.push({ code: entry.code, qRef: qRef });
              const samePageFn = (!isForumCtx && ctxCode === entry.code)
                ? function () {
                  try { window.dispatchEvent(new CustomEvent('amaes:jump-question', { detail: { hash: qHash } })); } catch (_) {}
                }
                : null;
              frag.appendChild(createMentionPill(
                entry.code + ' #' + qRef,
                entry.href + qHash,
                'is-question',
                nonInteractive,
                samePageFn
              ));
            } else if (entry.kind === 'channel') {
              frag.appendChild(createMentionPill(
                '@' + entry.handle,
                entry.href,
                'is-thread',
                nonInteractive,
                null
              ));
            } else {
              frag.appendChild(createMentionPill(
                entry.code + ' · ' + truncateSnippet(entry.title, 34),
                entry.href,
                'is-subject',
                nonInteractive,
                null
              ));
            }
          } else {
            frag.appendChild(document.createTextNode('@' + match[5] + (match[6] ? ('#' + match[6]) : '')));
          }
        } else if (match[8]) {
          if (match[7]) frag.appendChild(document.createTextNode(match[7]));
          const qRef = match[8].toUpperCase();
          const courseEntry = !isForumCtx ? catalog.byCode.get(ctxCode) : null;
          if (courseEntry && courseEntry.kind === 'course') {
            const qHash = '#q-' + qRef.toLowerCase();
            questionRefs.push({ code: courseEntry.code, qRef: qRef });
            frag.appendChild(createMentionPill(
              courseEntry.code + ' #' + qRef,
              courseEntry.href + qHash,
              'is-question',
              nonInteractive,
              function () {
                try { window.dispatchEvent(new CustomEvent('amaes:jump-question', { detail: { hash: qHash } })); } catch (_) {}
              }
            ));
          } else {
            frag.appendChild(document.createTextNode('#' + match[8]));
          }
        }
        lastIdx = tokenRe.lastIndex;
      }

      if (lastIdx < text.length) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx)));
      }

      if (placeholder.parentNode === containerEl) {
        containerEl.replaceChild(frag, placeholder);
      }
      if (contextHostEl && !nonInteractive && questionRefs.length > 0) {
        renderQuestionContextCards(contextHostEl, questionRefs, ctxCode);
      }
    });
  }

  // Listen for site-wide storage consent changes and guest handle resets
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('amaes:storage-consent-changed', function (ev) {
      const mode = ev && ev.detail && ev.detail.mode === 'session' ? 'session' : 'local';
      applyStorageConsentMode(mode);
      if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
        document.querySelectorAll('.guest-remember-row input[type="checkbox"]').forEach(function (chk) {
          chk.checked = mode !== 'session';
        });
      }
    });
    window.addEventListener('amaes:guest-reset', function () {
      clearGuestSession({ preserveIdentity: false });
      try { window.dispatchEvent(new CustomEvent('amaes:guest-changed')); } catch (_) {}
      const inlineHost = typeof document !== 'undefined' ? document.getElementById('rootCommentCheckinSlot') : null;
      if (inlineHost && typeof window !== 'undefined' && window.location && window.location.protocol !== 'file:') {
        mountInlineCheckin(inlineHost, {});
      }
    });
  }

  // Export shared client API for portal/requests.js
  if (typeof globalThis !== 'undefined') {
    globalThis.AMAESCommunity = {
      RELAY_BASE_URL: RELAY_BASE_URL,
      loadGuestSession: loadGuestSession,
      getSavedGuestIdentity: getSavedGuestIdentity,
      persistDraftGuestIdentity: persistDraftGuestIdentity,
      shouldPersistGuestLocal: shouldPersistGuestLocal,
      applyStorageConsentMode: applyStorageConsentMode,
      updateGuestSession: updateGuestSession,
      clearGuestSession: clearGuestSession,
      rerollGuestNickname: rerollGuestNickname,
      renderVerifiedInlineBar: renderVerifiedInlineBar,
      mountInlineCheckin: mountInlineCheckin,
      ensureGuestSession: ensureGuestSession,
      setSiteKey: setSiteKey,
      formatRelativeTime: formatRelativeTime,
      apiFetch: apiFetch,
      loadMentionCatalog: loadMentionCatalog,
      loadCourseQuestions: loadCourseQuestions,
      renderMentionBody: renderMentionBody,
      getOrCreateKlipyCustomerId: getOrCreateKlipyCustomerId,
      buildKlipyDirectUrl: buildKlipyDirectUrl,
      parseKlipyDirectResponse: parseKlipyDirectResponse,
      createKlipyAdNode: createKlipyAdNode,
      arrangeKlipyGridItems: arrangeKlipyGridItems,
      setKlipyAppKey: setKlipyAppKey,
      getCachedKlipyAppKey: getCachedKlipyAppKey
    };
  }

  // --- Per-Subject & Site Forum Nested Discussion Mount ---
  if (typeof document === 'undefined') return;
  const section = document.getElementById('subjectCommentsSection') || document.getElementById('siteForumSection');
  if (!section) return;

  const isSiteForum = section.id === 'siteForumSection';
  const FORUM_CHANNELS = [
    {
      code: 'GENERAL',
      label: 'General',
      placeholder: 'Start a discussion about AMAOEd, AMAES, exams, or general study tips...',
      flairs: ['Discussion', 'Question', 'Study Tip', 'Exam Alert']
    },
    {
      code: 'TOOLKIT',
      label: 'Help & Feedback',
      placeholder: 'Have a question about the website or extension, or want to suggest a feature?',
      flairs: ['Question', 'Bug Report', 'Feature Idea', 'Answer Key']
    },
    {
      code: 'SHS',
      label: 'Senior High (SHS)',
      placeholder: 'Discuss Grade 11 & 12 strands, subjects, or SHS study tips...',
      flairs: ['Grade 11', 'Grade 12', 'STEM', 'ABM', 'HUMSS', 'TVL']
    },
    {
      code: 'REVIEWS',
      label: 'Reviews & Ratings',
      placeholder: 'Share your review of AMAES Toolkit or a specific course archive (e.g. @ITE6202)...',
      flairs: ['Review', 'Course Review', 'Feature Idea', 'Discussion']
    }
  ];

  function getForumChannelMeta(code) {
    for (let i = 0; i < FORUM_CHANNELS.length; i += 1) {
      if (FORUM_CHANNELS[i].code === code) return FORUM_CHANNELS[i];
    }
    return FORUM_CHANNELS[0];
  }

  let subjectCode = (section.getAttribute('data-subject-code') || '').trim().toUpperCase();
  if (isSiteForum) {
    const reqChannel = String(new URLSearchParams(window.location.search).get('channel') || '').trim().toUpperCase();
    subjectCode = getForumChannelMeta(reqChannel).code;
  }
  if (!subjectCode) return;

  let currentSort = 'top';
  let activeFlairFilter = 'all';
  let commentSearchQuery = '';
  let loadedComments = [];
  let hasMounted = false;
  let collapsedSet = new Set();
  let autoCollapsedInitialized = new Set();
  let isCommunityPaused = false;
  let communityPauseReason = '';
  let requireImagePreApproval = false;
  let gifPickerEnabled = false;

  function attachMentionAutocomplete(textarea) {
    const wrap = document.createElement('div');
    wrap.className = 'mention-composer-wrap';

    const menu = document.createElement('div');
    menu.className = 'mention-suggest-menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', 'Mention suggestions');
    menu.hidden = true;

    let suggestions = [];
    let activeIdx = 0;
    let activeRange = null;
    let queryToken = 0;

    function closeMenu() {
      suggestions = [];
      activeRange = null;
      activeIdx = 0;
      menu.hidden = true;
      menu.textContent = '';
    }

    function insertToken(replacement, keepOpenForHash) {
      if (!activeRange) return;
      const val = textarea.value;
      const before = val.slice(0, activeRange.start);
      const after = val.slice(activeRange.end);
      const nextVal = before + replacement + after;
      const nextCaret = before.length + replacement.length;
      textarea.value = nextVal;
      textarea.focus();
      try { textarea.setSelectionRange(nextCaret, nextCaret); } catch (_) {}
      try { textarea.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) {}
      if (keepOpenForHash) {
        updateMenu();
      } else {
        closeMenu();
      }
    }

    function renderMenu(items, hintText) {
      menu.textContent = '';
      suggestions = items;
      if (items.length === 0) {
        closeMenu();
        return;
      }
      if (activeIdx >= items.length) activeIdx = 0;
      menu.hidden = false;

      items.forEach(function (item, idx) {
        const row = document.createElement('div');
        row.className = 'mention-suggest-item' + (idx === activeIdx ? ' is-active' : '');
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', idx === activeIdx ? 'true' : 'false');

        const main = document.createElement('div');
        main.className = 'mention-suggest-main';

        const codeEl = document.createElement('span');
        codeEl.className = 'mention-suggest-code' + (item.badgeClass ? (' ' + item.badgeClass) : '');
        codeEl.textContent = item.badge;

        const titleEl = document.createElement('span');
        titleEl.className = 'mention-suggest-title';
        titleEl.textContent = item.label;

        main.appendChild(codeEl);
        main.appendChild(titleEl);
        row.appendChild(main);

        if (item.sub) {
          const subEl = document.createElement('div');
          subEl.className = 'mention-suggest-sub';
          subEl.textContent = item.sub;
          row.appendChild(subEl);
        }

        if (item.pinpointCode) {
          const pinBtn = document.createElement('button');
          pinBtn.type = 'button';
          pinBtn.className = 'mention-suggest-pin-btn';
          pinBtn.textContent = '# Question';
          pinBtn.title = 'Pinpoint a specific question inside ' + item.pinpointCode;
          pinBtn.addEventListener('mousedown', function (ev) {
            ev.preventDefault();
          });
          pinBtn.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            insertToken('@' + item.pinpointCode + '#', true);
          });
          main.appendChild(pinBtn);
        }

        row.addEventListener('mousedown', function (ev) {
          ev.preventDefault();
        });
        row.addEventListener('click', function (ev) {
          ev.preventDefault();
          insertToken(item.insertText, false);
        });
        row.addEventListener('mouseenter', function () {
          activeIdx = idx;
          menu.querySelectorAll('.mention-suggest-item').forEach(function (el, i) {
            el.classList.toggle('is-active', i === activeIdx);
            el.setAttribute('aria-selected', i === activeIdx ? 'true' : 'false');
          });
        });
        menu.appendChild(row);
      });

      if (hintText) {
        const hint = document.createElement('div');
        hint.className = 'mention-suggest-hint';
        hint.textContent = hintText;
        menu.appendChild(hint);
      }
    }

    function detectTrigger() {
      const caret = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length;
      const before = textarea.value.slice(0, caret);

      const courseQMatch = before.match(/(^|[\s(\["'])@([A-Za-z0-9_-]{2,20})#([^\n@#]{0,36})$/);
      if (courseQMatch) {
        const prefixLen = courseQMatch[1].length;
        return {
          mode: 'question',
          code: courseQMatch[2].toUpperCase(),
          query: courseQMatch[3],
          start: caret - courseQMatch[0].length + prefixLen,
          end: caret
        };
      }

      if (!isSiteForum && subjectCode) {
        const localQMatch = before.match(/(^|[\s(\["'])#([^\n@#]{0,36})$/);
        if (localQMatch) {
          const prefixLen = localQMatch[1].length;
          return {
            mode: 'question',
            code: subjectCode,
            query: localQMatch[2],
            start: caret - localQMatch[0].length + prefixLen,
            end: caret
          };
        }
      }

      const entityMatch = before.match(/(^|[\s(\["'])@([^\n@#]{0,30})$/);
      if (entityMatch) {
        const prefixLen = entityMatch[1].length;
        return {
          mode: 'entity',
          query: entityMatch[2],
          start: caret - entityMatch[0].length + prefixLen,
          end: caret
        };
      }
      return null;
    }

    function updateMenu() {
      const trigger = detectTrigger();
      if (!trigger) {
        closeMenu();
        return;
      }
      const myToken = ++queryToken;
      activeRange = { start: trigger.start, end: trigger.end };

      if (trigger.mode === 'question') {
        loadMentionCatalog().then(function (catalog) {
          if (myToken !== queryToken) return;
          const entry = catalog.byCode.get(trigger.code);
          if (!entry || entry.kind !== 'course') {
            closeMenu();
            return;
          }
          if (!courseQuestionCache.has(entry.code)) {
            menu.hidden = false;
            menu.textContent = '';
            const loading = document.createElement('div');
            loading.className = 'mention-suggest-hint';
            loading.textContent = 'Loading ' + entry.code + ' questions...';
            menu.appendChild(loading);
          }
          loadCourseQuestions(entry.code).then(function (courseData) {
            if (myToken !== queryToken || !courseData) {
              if (myToken === queryToken) closeMenu();
              return;
            }
            const rawQ = trigger.query.trim().toLowerCase();
            const scored = [];
            const qs = courseData.questions;
            const uqs = courseData.unansweredQuestions;
            const isUQuery = rawQ.startsWith('u');
            const numPrefix = isUQuery ? rawQ.slice(1) : rawQ;
            const isDigitsOnly = /^\d+$/.test(rawQ);

            if (!rawQ) {
              for (let i = 0; i < Math.min(6, qs.length); i += 1) {
                scored.push({
                  score: 100 - i,
                  badge: '#' + (i + 1),
                  badgeClass: qs[i].verified ? 'is-verified' : '',
                  label: truncateSnippet(qs[i].question, 88),
                  sub: 'Answer: ' + truncateSnippet(qs[i].answer, 72),
                  insertText: '@' + entry.code + '#' + (i + 1) + ' '
                });
              }
              if (scored.length < 6) {
                for (let j = 0; j < Math.min(6 - scored.length, uqs.length); j += 1) {
                  scored.push({
                    score: 50 - j,
                    badge: '#U' + (j + 1),
                    badgeClass: 'is-warn',
                    label: truncateSnippet(uqs[j].question, 88),
                    sub: uqs[j].brokenKey ? 'Broken Key Warning' : 'Unanswered (Known Wrong)',
                    insertText: '@' + entry.code + '#U' + (j + 1) + ' '
                  });
                }
              }
            } else {
              for (let i = 0; i < qs.length; i += 1) {
                const numStr = String(i + 1);
                const qLow = String(qs[i].question || '').toLowerCase();
                const aLow = String(qs[i].answer || '').toLowerCase();
                let sc = 0;
                if (isDigitsOnly) {
                  if (numStr === rawQ) sc = 200;
                  else if (numStr.startsWith(rawQ)) sc = 120 - numStr.length;
                } else if (!isUQuery || rawQ.length > 2) {
                  if (qLow.indexOf(rawQ) !== -1) sc = 90 - Math.min(30, qLow.indexOf(rawQ));
                  else if (aLow.indexOf(rawQ) !== -1) sc = 55;
                }
                if (sc > 0) {
                  scored.push({
                    score: sc,
                    badge: '#' + numStr,
                    badgeClass: qs[i].verified ? 'is-verified' : '',
                    label: truncateSnippet(qs[i].question, 88),
                    sub: 'Answer: ' + truncateSnippet(qs[i].answer, 72),
                    insertText: '@' + entry.code + '#' + numStr + ' '
                  });
                }
              }
              for (let j = 0; j < uqs.length; j += 1) {
                const uNumStr = String(j + 1);
                const qLow = String(uqs[j].question || '').toLowerCase();
                let sc = 0;
                if (isUQuery) {
                  if (!numPrefix) sc = 110 - j;
                  else if (uNumStr === numPrefix) sc = 200;
                  else if (uNumStr.startsWith(numPrefix)) sc = 120 - uNumStr.length;
                } else if (!isDigitsOnly && qLow.indexOf(rawQ) !== -1) {
                  sc = 80;
                }
                if (sc > 0) {
                  scored.push({
                    score: sc,
                    badge: '#U' + uNumStr,
                    badgeClass: 'is-warn',
                    label: truncateSnippet(uqs[j].question, 88),
                    sub: uqs[j].brokenKey ? 'Broken Key Warning' : 'Unanswered (Known Wrong)',
                    insertText: '@' + entry.code + '#U' + uNumStr + ' '
                  });
                }
              }
            }

            scored.sort(function (a, b) { return b.score - a.score; });
            renderMenu(
              scored.slice(0, 7),
              entry.code + ': type a question # (e.g. 14 or U1) or keyword from the question'
            );
          });
        });
        return;
      }

      // Entity mode (@subject, @SHS, @channel, @thread)
      loadMentionCatalog().then(function (catalog) {
        if (myToken !== queryToken) return;
        const q = trigger.query.trim().toLowerCase();
        const scored = [];

        // Match loaded root threads in the current view
        const rootThreads = loadedComments.filter(function (c) { return !c.removed && !c.parentId; });
        if (q && (q.startsWith('thread') || q.length >= 2)) {
          const threadQ = q.replace(/^thread[:\s]*/i, '').trim();
          rootThreads.forEach(function (t) {
            const hay = (String(t.title || '') + ' ' + String(t.body || '') + ' ' + String(t.nickname || '')).toLowerCase();
            if (!threadQ || hay.indexOf(threadQ) !== -1) {
              scored.push({
                score: q.startsWith('thread') ? 95 : 42,
                badge: t.isPinned ? 'Megathread' : 'Thread',
                badgeClass: 'is-thread',
                label: truncateSnippet(t.title || t.body || 'Thread', 72),
                sub: 'By ' + t.nickname,
                insertText: '@thread:' + t.id + ' '
              });
            }
          });
        }

        catalog.entries.forEach(function (entry) {
          const codeLow = entry.code.toLowerCase();
          const titleLow = entry.title.toLowerCase();
          let sc = 0;
          if (!q) {
            if (!isSiteForum && entry.code === subjectCode) sc = 130;
            else if (entry.kind === 'channel') sc = 85;
            else if (entry.kind === 'course' && entry.verifiedCount > 0) sc = 60 + Math.min(20, Math.floor(entry.verifiedCount / 40));
          } else {
            if (codeLow === q || (entry.handle && entry.handle.toLowerCase() === q)) sc = 160;
            else if (codeLow.startsWith(q) || (entry.handle && entry.handle.toLowerCase().startsWith(q))) sc = 125;
            else if (codeLow.indexOf(q) !== -1) sc = 95;
            else if (titleLow.startsWith(q)) sc = 88;
            else if (entry.searchBlob.indexOf(q) !== -1) sc = 65;
          }
          if (sc > 0) {
            const isCourse = entry.kind === 'course';
            scored.push({
              score: sc,
              badge: entry.kind === 'channel' ? ('@' + entry.handle) : entry.code,
              badgeClass: entry.kind === 'channel' ? 'is-thread' : (entry.kind === 'shs' ? 'is-shs' : ''),
              label: entry.title,
              sub: isCourse
                ? ((entry.verifiedCount > 0 ? (entry.verifiedCount.toLocaleString('en-US') + ' verified · ') : '') + entry.totalEntries.toLocaleString('en-US') + ' items')
                : (entry.subtitle || (entry.kind === 'channel' ? 'Forum Channel' : 'SHS Subject')),
              pinpointCode: isCourse ? entry.code : '',
              insertText: '@' + (entry.kind === 'channel' ? entry.handle : entry.code) + ' '
            });
          }
        });

        scored.sort(function (a, b) { return b.score - a.score; });
        if (scored.length === 0) {
          closeMenu();
          return;
        }
        renderMenu(
          scored.slice(0, 7),
          'Tip: tap "# Question" or type # after a subject (e.g. @CS6205#14) to pinpoint an exam item'
        );
      });
    }

    textarea.addEventListener('focus', function () {
      loadMentionCatalog();
    });
    textarea.addEventListener('input', updateMenu);
    textarea.addEventListener('click', updateMenu);
    textarea.addEventListener('keydown', function (ev) {
      if (menu.hidden || suggestions.length === 0) return;
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        activeIdx = (activeIdx + 1) % suggestions.length;
        menu.querySelectorAll('.mention-suggest-item').forEach(function (el, i) {
          el.classList.toggle('is-active', i === activeIdx);
          el.setAttribute('aria-selected', i === activeIdx ? 'true' : 'false');
        });
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        activeIdx = (activeIdx - 1 + suggestions.length) % suggestions.length;
        menu.querySelectorAll('.mention-suggest-item').forEach(function (el, i) {
          el.classList.toggle('is-active', i === activeIdx);
          el.setAttribute('aria-selected', i === activeIdx ? 'true' : 'false');
        });
      } else if (ev.key === 'Enter' || ev.key === 'Tab') {
        ev.preventDefault();
        const chosen = suggestions[activeIdx];
        if (chosen) insertToken(chosen.insertText, false);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        closeMenu();
      }
    });
    let menuPointerActive = false;
    menu.addEventListener('touchstart', function () {
      menuPointerActive = true;
    }, { passive: true });
    menu.addEventListener('touchend', function () {
      setTimeout(function () { menuPointerActive = false; }, 260);
    }, { passive: true });
    textarea.addEventListener('blur', function () {
      setTimeout(function () {
        if (menuPointerActive || menu.contains(document.activeElement)) return;
        closeMenu();
      }, 220);
    });

    wrap.appendChild(textarea);
    wrap.appendChild(menu);
    return wrap;
  }

  function jumpToCommentId(commentId) {
    if (!commentId) return false;
    const byId = new Map();
    loadedComments.forEach(function (c) { byId.set(c.id, c); });
    let cur = byId.get(commentId);
    let expanded = false;
    while (cur && cur.parentId) {
      if (collapsedSet.has(cur.parentId)) {
        collapsedSet.delete(cur.parentId);
        expanded = true;
      }
      cur = byId.get(cur.parentId);
    }
    if (expanded) renderCommentsList();
    const target = document.getElementById('comment-' + commentId);
    if (!target) return false;
    try {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (_) {
      target.scrollIntoView();
    }
    target.classList.remove('is-jump-highlight');
    void target.offsetWidth;
    target.classList.add('is-jump-highlight');
    setTimeout(function () {
      target.classList.remove('is-jump-highlight');
    }, 2600);
    return true;
  }

  function buildMediaPayload(mediaObj) {
    if (!mediaObj) return undefined;
    if (mediaObj.type === 'image_upload') {
      return {
        type: 'image_upload',
        mimeType: mediaObj.mimeType,
        dataBase64: mediaObj.dataBase64,
        width: mediaObj.width,
        height: mediaObj.height,
        alt: mediaObj.alt || ''
      };
    }
    return {
      type: mediaObj.type,
      url: mediaObj.url,
      width: mediaObj.width || 0,
      height: mediaObj.height || 0,
      alt: mediaObj.alt || ''
    };
  }

  let dynamicInputSeq = 0;

  function createMediaControls(msgEl) {
    let selectedMedia = null;

    const bar = document.createElement('div');
    bar.className = 'comment-media-bar';

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/jpeg,image/webp';
    fileInput.setAttribute('aria-label', 'Upload image file');
    fileInput.hidden = true;

    const imgBtn = document.createElement('button');
    imgBtn.type = 'button';
    imgBtn.className = 'button outline compact-btn';
    imgBtn.textContent = 'Image';

    const gifBtn = document.createElement('button');
    gifBtn.type = 'button';
    gifBtn.className = 'button outline compact-btn';
    gifBtn.textContent = 'GIF';

    bar.appendChild(fileInput);
    bar.appendChild(imgBtn);
    bar.appendChild(gifBtn);

    const panel = document.createElement('div');
    panel.className = 'comment-media-panel';
    panel.hidden = true;

    const preview = document.createElement('div');
    preview.className = 'comment-media-preview';
    preview.hidden = true;

    function renderPreview() {
      preview.textContent = '';
      if (!selectedMedia) {
        preview.hidden = true;
        return;
      }
      preview.hidden = false;
      const thumb = document.createElement('img');
      thumb.src = selectedMedia.previewUrl || selectedMedia.url;
      thumb.alt = selectedMedia.alt || 'Attached media';
      thumb.referrerPolicy = 'no-referrer';
      thumb.className = 'comment-media-thumb';

      const info = document.createElement('div');
      info.className = 'comment-media-preview-info';
      const title = document.createElement('strong');
      if (selectedMedia.type === 'gif') {
        title.textContent = 'GIF attached';
      } else if (selectedMedia.type === 'image_link') {
        title.textContent = requireImagePreApproval ? 'Image link (pending approval)' : 'Image link attached';
      } else {
        const kb = Math.max(1, Math.round((selectedMedia.sizeBytes || 0) / 1024));
        title.textContent = 'Image attached (' + kb + ' KB)' + (requireImagePreApproval ? ' · pending approval' : '');
      }
      info.appendChild(title);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'button outline compact-btn';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', function () {
        selectedMedia = null;
        renderPreview();
      });

      preview.appendChild(thumb);
      preview.appendChild(info);
      preview.appendChild(removeBtn);
    }

    function closePanel() {
      panel.hidden = true;
      panel.removeAttribute('data-panel-mode');
      panel.textContent = '';
    }

    fileInput.addEventListener('change', function () {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      if (msgEl) msgEl.textContent = 'Optimizing image...';
      compressForumImageToWebp(f)
        .then(function (prepared) {
          selectedMedia = prepared;
          if (msgEl) msgEl.textContent = '';
          closePanel();
          renderPreview();
        })
        .catch(function (err) {
          if (msgEl) msgEl.textContent = (err && err.message) ? err.message : 'Could not optimize image.';
        });
    });

    imgBtn.addEventListener('click', function () {
      const opening = panel.hidden || panel.getAttribute('data-panel-mode') !== 'image';
      panel.textContent = '';
      if (!opening) {
        closePanel();
        return;
      }
      panel.hidden = false;
      panel.setAttribute('data-panel-mode', 'image');

      const row = document.createElement('div');
      row.className = 'media-link-row';

      const uploadBtn = document.createElement('button');
      uploadBtn.type = 'button';
      uploadBtn.className = 'button primary compact-btn';
      uploadBtn.textContent = 'Upload File';
      uploadBtn.addEventListener('click', function () {
        fileInput.value = '';
        fileInput.click();
      });

      const urlInputId = 'commentImgUrl_' + (++dynamicInputSeq);
      const urlLabel = document.createElement('label');
      urlLabel.className = 'sr-only';
      urlLabel.setAttribute('for', urlInputId);
      urlLabel.textContent = 'Image URL';

      const urlInput = document.createElement('input');
      urlInput.id = urlInputId;
      urlInput.type = 'url';
      urlInput.placeholder = 'Or paste image URL (https://...)';
      urlInput.setAttribute('aria-label', 'Image URL');
      urlInput.maxLength = 500;

      const attachBtn = document.createElement('button');
      attachBtn.type = 'button';
      attachBtn.className = 'button outline compact-btn';
      attachBtn.textContent = 'Use Link';

      function attachUrl() {
        const raw = urlInput.value.trim();
        if (!/^https:\/\/[^\s]+$/i.test(raw)) {
          if (msgEl) msgEl.textContent = 'Enter a valid HTTPS image URL.';
          return;
        }
        attachBtn.disabled = true;
        if (msgEl) msgEl.textContent = 'Checking link...';
        testExternalImageUrl(raw)
          .then(function (info) {
            if (msgEl) {
              msgEl.textContent = info.isExpiringHost
                ? 'Note: Discord links expire in 24h. Use Upload File to keep it saved.'
                : '';
            }
            selectedMedia = {
              type: 'image_link',
              url: info.url,
              previewUrl: info.url,
              width: info.width,
              height: info.height,
              alt: ''
            };
            closePanel();
            renderPreview();
          })
          .catch(function (err) {
            if (msgEl) msgEl.textContent = (err && err.message) ? err.message : 'Could not load that image URL.';
          })
          .finally(function () {
            attachBtn.disabled = false;
          });
      }

      attachBtn.addEventListener('click', attachUrl);
      urlInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          attachUrl();
        }
      });

      row.appendChild(uploadBtn);
      row.appendChild(urlLabel);
      row.appendChild(urlInput);
      row.appendChild(attachBtn);
      panel.appendChild(row);
    });

    gifBtn.addEventListener('click', function () {
      const opening = panel.hidden || panel.getAttribute('data-panel-mode') !== 'gif';
      panel.textContent = '';
      if (!opening) {
        closePanel();
        return;
      }
      panel.hidden = false;
      panel.setAttribute('data-panel-mode', 'gif');

      const searchRow = document.createElement('div');
      searchRow.className = 'media-link-row';
      const qInputId = 'commentGifSearch_' + (++dynamicInputSeq);
      const qLabel = document.createElement('label');
      qLabel.className = 'sr-only';
      qLabel.setAttribute('for', qInputId);
      qLabel.textContent = 'Search GIFs';
      const qInput = document.createElement('input');
      qInput.id = qInputId;
      qInput.type = 'search';
      qInput.placeholder = 'Search GIFs...';
      qInput.setAttribute('aria-label', 'Search GIFs');
      qInput.maxLength = 64;
      const searchBtn = document.createElement('button');
      searchBtn.type = 'button';
      searchBtn.className = 'button outline compact-btn';
      searchBtn.textContent = 'Search';
      searchRow.appendChild(qLabel);
      searchRow.appendChild(qInput);
      searchRow.appendChild(searchBtn);

      const scrollWrap = document.createElement('div');
      scrollWrap.className = 'gif-picker-scroll';
      const grid = document.createElement('div');
      grid.className = 'gif-picker-grid';
      scrollWrap.appendChild(grid);
      const status = document.createElement('div');
      status.className = 'comment-time';
      status.textContent = 'Loading GIFs...';

      const moreWrap = document.createElement('div');
      moreWrap.className = 'gif-picker-more-wrap';
      moreWrap.hidden = true;
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'button outline compact-btn';
      moreBtn.textContent = 'Load more';
      moreWrap.appendChild(moreBtn);

      panel.appendChild(searchRow);
      panel.appendChild(status);
      panel.appendChild(scrollWrap);
      panel.appendChild(moreWrap);

      let gifLoadSeq = 0;
      let activeQuery = '';
      let currentPage = 1;
      let seenGifKeys = new Set();

      function renderGifResults(items, providerName, append) {
        const isAppend = Boolean(append);
        const rawList = Array.isArray(items) ? items : [];
        if (!isAppend && rawList.length === 0) {
          status.textContent = 'No GIFs found.';
          return 0;
        }
        const dedupedList = [];
        for (let i = 0; i < rawList.length; i += 1) {
          const g = rawList[i];
          if (!g || typeof g !== 'object') continue;
          if (g.type === 'ad') {
            dedupedList.push(g);
            continue;
          }
          const dedupeKey = String((g.id || g.url) || '');
          if (dedupeKey && seenGifKeys.has(dedupeKey)) continue;
          if (dedupeKey) seenGifKeys.add(dedupeKey);
          dedupedList.push(g);
        }
        const gridW = Math.floor(grid.clientWidth || scrollWrap.clientWidth || panel.clientWidth || 0);
        const approxCols = gridW >= 228 ? Math.max(2, Math.floor((gridW + 8) / 118)) : 2;
        const arranged = arrangeKlipyGridItems(dedupedList, approxCols);
        let addedGifs = 0;
        const frag = document.createDocumentFragment();
        arranged.forEach(function (g) {
          if (g && g.type === 'ad') {
            frag.appendChild(createKlipyAdNode(g));
            return;
          }
          addedGifs += 1;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'gif-picker-item';
          btn.title = g.title || 'Select GIF';
          const img = document.createElement('img');
          img.src = g.previewUrl || g.url;
          img.alt = g.title || 'GIF';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.referrerPolicy = 'no-referrer';
          btn.appendChild(img);
          btn.addEventListener('click', function () {
            selectedMedia = {
              type: 'gif',
              url: g.url,
              previewUrl: g.previewUrl || g.url,
              alt: g.title || 'GIF',
              width: Number(g.width || 0),
              height: Number(g.height || 0)
            };
            closePanel();
            renderPreview();
          });
          frag.appendChild(btn);
        });
        grid.appendChild(frag);
        const providerLabel = providerName === 'giphy' ? 'GIPHY' : 'KLIPY';
        if (!isAppend) {
          status.textContent = addedGifs === 0
            ? ('No GIFs found \u00b7 Powered by ' + providerLabel)
            : ('Powered by ' + providerLabel);
        }
        return addedGifs;
      }

      function fetchViaRelayFallback(query, reqSeq) {
        moreWrap.hidden = true;
        const ep = query
          ? ('/v1/gifs/search?q=' + encodeURIComponent(query) + '&limit=18')
          : '/v1/gifs/trending?limit=18';
        return apiFetch(ep)
          .then(function (res) {
            if (reqSeq !== gifLoadSeq) return;
            if (!res.ok || !res.data) {
              status.textContent = 'Could not load GIFs right now.';
              return;
            }
            if (res.data.configured === false) {
              status.textContent = 'GIF search is unavailable right now.';
              return;
            }
            const items = Array.isArray(res.data.items) ? res.data.items : [];
            renderGifResults(items, res.data.provider, false);
          })
          .catch(function () {
            if (reqSeq === gifLoadSeq) {
              status.textContent = 'Could not load GIFs right now.';
            }
          });
      }

      function fetchDirectKlipy(appKey, query, reqSeq, pageNum, append) {
        const isAppend = Boolean(append);
        const measuredW = Math.floor(grid.clientWidth || scrollWrap.clientWidth || panel.clientWidth || 0);
        const innerMaxW = measuredW >= 66 ? (measuredW - 16) : 400;
        const directUrl = buildKlipyDirectUrl(appKey, query, {
          limit: 18,
          page: pageNum || 1,
          maxWidth: innerMaxW
        });
        if (isAppend) {
          moreBtn.disabled = true;
          moreBtn.textContent = 'Loading...';
        }
        return fetch(directUrl, {
          headers: { Accept: 'application/json' },
          cache: 'no-store'
        })
          .then(function (res) {
            if (res.status === 401 || res.status === 403) {
              setKlipyAppKey('');
            }
            if (!res.ok) throw new Error('KLIPY request failed');
            return res.json();
          })
          .then(function (payload) {
            if (reqSeq !== gifLoadSeq) return;
            const items = parseKlipyDirectResponse(payload);
            const addedGifs = renderGifResults(items, 'klipy', isAppend);
            const hasNext = Boolean(payload && payload.data && payload.data.has_next);
            moreWrap.hidden = !(hasNext && addedGifs > 0);
            moreBtn.disabled = false;
            moreBtn.textContent = 'Load more';
          })
          .catch(function () {
            if (reqSeq !== gifLoadSeq) return;
            if (isAppend) {
              moreBtn.disabled = false;
              moreBtn.textContent = 'Load more';
            } else {
              moreWrap.hidden = true;
              status.textContent = 'Could not load GIFs right now.';
            }
          });
      }

      function loadGifs(query) {
        gifLoadSeq += 1;
        const reqSeq = gifLoadSeq;
        activeQuery = query;
        currentPage = 1;
        seenGifKeys = new Set();
        moreWrap.hidden = true;
        status.textContent = query ? ('Searching "' + query + '"...') : 'Loading trending GIFs...';
        grid.textContent = '';
        scrollWrap.scrollTop = 0;

        const existingKey = getCachedKlipyAppKey();
        if (existingKey) {
          fetchDirectKlipy(existingKey, query, reqSeq, 1, false);
          return;
        }

        // Hydrate KLIPY key from cached community summary (avoids extra Worker invocations)
        apiFetch('/v1/community/summary')
          .then(function (res) {
            if (reqSeq !== gifLoadSeq) return;
            const d = res && res.ok ? res.data : null;
            if (d) {
              syncKlipyAppKeyFromPayload(d);
              if (typeof d.gifPickerEnabled === 'boolean') {
                gifPickerEnabled = d.gifPickerEnabled;
              }
            }
            const hydratedKey = getCachedKlipyAppKey();
            if (hydratedKey) {
              fetchDirectKlipy(hydratedKey, query, reqSeq, 1, false);
              return;
            }
            if (d && d.gifPickerEnabled === false) {
              status.textContent = 'GIF search is unavailable right now.';
              return;
            }
            fetchViaRelayFallback(query, reqSeq);
          })
          .catch(function () {
            if (reqSeq === gifLoadSeq) {
              fetchViaRelayFallback(query, reqSeq);
            }
          });
      }

      moreBtn.addEventListener('click', function () {
        if (moreBtn.disabled) return;
        const key = getCachedKlipyAppKey();
        if (!key) {
          moreWrap.hidden = true;
          return;
        }
        currentPage += 1;
        fetchDirectKlipy(key, activeQuery, gifLoadSeq, currentPage, true);
      });

      searchBtn.addEventListener('click', function () {
        loadGifs(qInput.value.trim());
      });
      qInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          loadGifs(qInput.value.trim());
        }
      });
      loadGifs('');
      qInput.focus();
    });

    return {
      bar: bar,
      panel: panel,
      preview: preview,
      getPayload: function () { return buildMediaPayload(selectedMedia); },
      reset: function () {
        selectedMedia = null;
        closePanel();
        renderPreview();
      }
    };
  }

  function createExpiredMediaPlaceholder(labelText) {
    const box = document.createElement('div');
    box.className = 'comment-media-expired';
    box.setAttribute('role', 'note');

    const svgNs = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(svgNs, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('width', '16');
    icon.setAttribute('height', '16');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '1.8');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.setAttribute('aria-hidden', 'true');
    const rect = document.createElementNS(svgNs, 'rect');
    rect.setAttribute('x', '3');
    rect.setAttribute('y', '5');
    rect.setAttribute('width', '18');
    rect.setAttribute('height', '14');
    rect.setAttribute('rx', '2');
    const slash = document.createElementNS(svgNs, 'line');
    slash.setAttribute('x1', '3');
    slash.setAttribute('y1', '19');
    slash.setAttribute('x2', '21');
    slash.setAttribute('y2', '5');
    icon.appendChild(rect);
    icon.appendChild(slash);

    const text = document.createElement('span');
    text.textContent = labelText || 'Image link expired or unavailable';
    box.appendChild(icon);
    box.appendChild(text);
    return box;
  }

  function testExternalImageUrl(rawUrl) {
    return new Promise(function (resolve, reject) {
      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch (_) {
        reject(new Error('Enter a valid HTTPS image URL.'));
        return;
      }
      if (parsed.protocol !== 'https:') {
        reject(new Error('Image link must start with https://'));
        return;
      }
      if (/\.(?:svgz?|html?|php|js|css|pdf|zip)$/i.test(parsed.pathname || '')) {
        reject(new Error('Only direct static image links (PNG, JPG, WebP, GIF) are allowed — not SVG or webpage links.'));
        return;
      }
      const host = parsed.hostname.toLowerCase();
      if (/^(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|rb\.gy|is\.gd|cutt\.ly|grabify\.link|iplogger\.)/i.test(host)) {
        reject(new Error('Shortened or redirect links are not allowed. Paste the direct image URL instead.'));
        return;
      }
      const isExpiringHost = host === 'cdn.discordapp.com' || host === 'media.discordapp.net';
      const probe = new Image();
      let settled = false;
      const timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        probe.src = '';
        reject(new Error('Timed out loading that image URL. Check that it is a public direct image link, or use Add Image instead.'));
      }, 6500);
      probe.referrerPolicy = 'no-referrer';
      probe.onload = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!probe.naturalWidth || !probe.naturalHeight) {
          reject(new Error('That URL did not return a valid image.'));
          return;
        }
        resolve({
          url: rawUrl,
          width: probe.naturalWidth,
          height: probe.naturalHeight,
          isExpiringHost: isExpiringHost
        });
      };
      probe.onerror = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('Could not load that image URL (it may be a webpage link, expired, or hotlink-blocked). Use Add Image to upload directly instead.'));
      };
      probe.src = rawUrl;
    });
  }

  let activeLightboxTrap = null;
  let activeLightboxFallbackCleanup = null;

  function openMediaLightbox(imgUrl, caption) {
    if (activeLightboxTrap) {
      activeLightboxTrap.release();
      activeLightboxTrap = null;
    }
    if (activeLightboxFallbackCleanup) {
      activeLightboxFallbackCleanup();
      activeLightboxFallbackCleanup = null;
    }
    const existing = document.getElementById('amaesMediaLightbox');
    if (existing) existing.remove();
    const overlay = document.createElement('div');
    overlay.id = 'amaesMediaLightbox';
    overlay.className = 'media-lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', caption ? ('Image preview: ' + caption) : 'Image preview');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'button outline compact-btn media-lightbox-close';
    closeBtn.textContent = 'Close';
    const img = document.createElement('img');
    img.src = imgUrl;
    img.alt = caption || 'Attachment preview';
    img.referrerPolicy = 'no-referrer';
    img.className = 'media-lightbox-img';
    overlay.appendChild(closeBtn);
    overlay.appendChild(img);
    function close() {
      if (activeLightboxTrap) {
        activeLightboxTrap.release();
        activeLightboxTrap = null;
      }
      if (activeLightboxFallbackCleanup) {
        activeLightboxFallbackCleanup();
        activeLightboxFallbackCleanup = null;
      }
      overlay.remove();
    }
    function onKey(e) {
      if (e.key === 'Escape') close();
    }
    closeBtn.addEventListener('click', close);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });
    document.body.appendChild(overlay);
    if (typeof window !== 'undefined' && window.amaesPortal && typeof window.amaesPortal.trapModalFocus === 'function') {
      activeLightboxTrap = window.amaesPortal.trapModalFocus(overlay, {
        onClose: close,
        initialFocus: closeBtn
      });
    } else {
      document.addEventListener('keydown', onKey);
      activeLightboxFallbackCleanup = function () {
        document.removeEventListener('keydown', onKey);
      };
      if (typeof closeBtn.focus === 'function') closeBtn.focus();
    }
  }

  function compressForumImageToWebp(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\/(?:png|jpeg|webp)$/i.test(file.type || '')) {
        reject(new Error('Only PNG, JPEG, or WebP images are supported.'));
        return;
      }
      if (file.size > 12 * 1024 * 1024) {
        reject(new Error('Image file is too large (max 12 MB before compression).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read image file.')); };
      reader.onload = function () {
        const img = new Image();
        img.onerror = function () { reject(new Error('Invalid image file.')); };
        img.onload = function () {
          try {
            let maxSide = 1280;
            const natW = img.naturalWidth || img.width || 640;
            const natH = img.naturalHeight || img.height || 480;
            let bestDataUrl = '';
            let bestW = natW;
            let bestH = natH;
            let bestMime = 'image/webp';
            const qualities = [0.78, 0.65, 0.52, 0.4, 0.3];
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('Browser canvas is unavailable for image optimization.'));
              return;
            }
            for (let pass = 0; pass < 3; pass += 1) {
              const scale = Math.min(1, maxSide / Math.max(natW, natH));
              const w = Math.max(1, Math.round(natW * scale));
              const h = Math.max(1, Math.round(natH * scale));
              canvas.width = w;
              canvas.height = h;
              ctx.clearRect(0, 0, w, h);
              ctx.drawImage(img, 0, 0, w, h);
              for (let qi = 0; qi < qualities.length; qi += 1) {
                let dataUrl = canvas.toDataURL('image/webp', qualities[qi]);
                let mime = 'image/webp';
                if (!dataUrl.startsWith('data:image/webp;base64,')) {
                  dataUrl = canvas.toDataURL('image/jpeg', qualities[qi]);
                  mime = 'image/jpeg';
                }
                const b64 = dataUrl.split(',')[1] || '';
                const approxBytes = Math.floor((b64.length * 3) / 4);
                bestDataUrl = dataUrl;
                bestW = w;
                bestH = h;
                bestMime = mime;
                if (approxBytes <= 122_000) {
                  resolve({
                    type: 'image_upload',
                    mimeType: mime,
                    dataBase64: b64,
                    previewUrl: dataUrl,
                    sizeBytes: approxBytes,
                    width: w,
                    height: h,
                    alt: String(file.name || '').replace(/\.[^.]+$/, '').slice(0, 80)
                  });
                  return;
                }
              }
              maxSide = Math.round(maxSide * 0.72);
            }
            const finalB64 = (bestDataUrl.split(',')[1] || '');
            const finalBytes = Math.floor((finalB64.length * 3) / 4);
            if (finalBytes > 134_000) {
              reject(new Error('Image could not be compressed under 120 KB. Try cropping it first.'));
              return;
            }
            resolve({
              type: 'image_upload',
              mimeType: bestMime,
              dataBase64: finalB64,
              previewUrl: bestDataUrl,
              sizeBytes: finalBytes,
              width: bestW,
              height: bestH,
              alt: String(file.name || '').replace(/\.[^.]+$/, '').slice(0, 80)
            });
          } catch (_) {
            reject(new Error('Image optimization failed.'));
          }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function buildCommentTree(flatList, sortMode) {
    const byId = new Map();
    flatList.forEach(function (c) {
      byId.set(c.id, Object.assign({}, c, { children: [] }));
    });
    const roots = [];
    byId.forEach(function (node) {
      if (node.parentId && byId.has(node.parentId)) {
        const parent = byId.get(node.parentId);
        node.parentNickname = parent.nickname;
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    });
    const sortRoots = function (a, b) {
      const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
      if (pinDiff !== 0) return pinDiff;
      if (sortMode === 'new') return String(b.createdAt).localeCompare(String(a.createdAt));
      return (b.upvotes - a.upvotes) || String(b.createdAt).localeCompare(String(a.createdAt));
    };
    roots.sort(sortRoots);
    byId.forEach(function (node) {
      if (node.children.length > 1) {
        node.children.sort(function (a, b) {
          return String(a.createdAt).localeCompare(String(b.createdAt));
        });
      }
    });
    return roots;
  }

  function renderGuestBar(guestBarEl) {
    guestBarEl.textContent = '';
    const sess = loadGuestSession();
    if (!sess) return;
    const badge = document.createElement('span');
    badge.className = 'guest-session-pill';
    badge.textContent = 'Guest: ' + sess.nickname;
    guestBarEl.appendChild(badge);
  }

  function notifyGuestChanged() {
    try {
      window.dispatchEvent(new CustomEvent('amaes:guest-changed'));
    } catch (_) {}
  }

  function syncRootInlineBar() {
    const inlineHost = document.getElementById('rootCommentCheckinSlot');
    const guestBar = document.getElementById('discussionGuestBar');
    if (guestBar) renderGuestBar(guestBar);
    if (!inlineHost || window.location.protocol === 'file:') return;
    mountInlineCheckin(inlineHost, {
      onVerified: function () {
        if (guestBar) renderGuestBar(guestBar);
        notifyGuestChanged();
        fetchComments();
      },
      onUpdated: function () {
        if (guestBar) renderGuestBar(guestBar);
        notifyGuestChanged();
      }
    });
  }

  function renderSectionShell() {
    section.textContent = '';

    const head = document.createElement('div');
    head.className = 'discussion-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'discussion-title-wrap';
    const h2 = document.createElement('h2');
    h2.textContent = isSiteForum ? 'Forum' : 'Course Discussion';
    const countBadge = document.createElement('span');
    countBadge.className = 'discussion-count-pill';
    countBadge.id = 'discussionCountBadge';
    countBadge.textContent = '0';
    titleWrap.appendChild(h2);
    titleWrap.appendChild(countBadge);

    const controls = document.createElement('div');
    controls.className = 'discussion-controls';

    const guestBar = document.createElement('div');
    guestBar.className = 'discussion-guest-bar';
    guestBar.id = 'discussionGuestBar';

    const sortGroup = document.createElement('div');
    sortGroup.className = 'qa-filter-group';
    ['top', 'new'].forEach(function (mode) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qa-filter-pill' + (currentSort === mode ? ' active' : '');
      btn.setAttribute('data-comment-sort', mode);
      btn.textContent = mode === 'top' ? 'Top' : 'Newest';
      btn.addEventListener('click', function () {
        if (currentSort === mode) return;
        currentSort = mode;
        sortGroup.querySelectorAll('[data-comment-sort]').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        renderCommentsList();
      });
      sortGroup.appendChild(btn);
    });

    controls.appendChild(guestBar);
    controls.appendChild(sortGroup);
    head.appendChild(titleWrap);
    head.appendChild(controls);

    const checkinHost = document.createElement('div');
    checkinHost.id = 'discussionCheckinHost';

    const pauseBanner = document.createElement('div');
    pauseBanner.id = 'discussionPauseBanner';
    pauseBanner.className = 'req-existing-banner';
    pauseBanner.hidden = true;

    const form = document.createElement('form');
    form.className = 'comment-composer';
    form.id = 'rootCommentForm';

    let titleInput = null;
    let selectedFlair = '';
    let flairPickerEl = null;

    function renderComposerFlairs() {
      if (!flairPickerEl) return;
      flairPickerEl.textContent = '';
      const flairs = getForumChannelMeta(subjectCode).flairs || [];
      flairs.forEach(function (fl) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'forum-flair-choice' + (selectedFlair === fl ? ' is-selected' : '');
        pill.textContent = fl;
        pill.addEventListener('click', function () {
          selectedFlair = selectedFlair === fl ? '' : fl;
          renderComposerFlairs();
        });
        flairPickerEl.appendChild(pill);
      });
    }

    let titleLabel = null;
    if (isSiteForum) {
      titleLabel = document.createElement('label');
      titleLabel.className = 'sr-only';
      titleLabel.setAttribute('for', 'forumThreadTitleInput');
      titleLabel.textContent = 'Optional thread title';

      titleInput = document.createElement('input');
      titleInput.id = 'forumThreadTitleInput';
      titleInput.type = 'text';
      titleInput.maxLength = 100;
      titleInput.className = 'forum-title-input';
      titleInput.placeholder = 'Optional title (e.g. Midterm schedule tips, Chrome setup question)...';
      titleInput.setAttribute('aria-label', 'Optional thread title');

      flairPickerEl = document.createElement('div');
      flairPickerEl.className = 'forum-flair-picker';
      flairPickerEl.setAttribute('aria-label', 'Optional topic flair');
      renderComposerFlairs();
    }

    const textareaLabel = document.createElement('label');
    textareaLabel.className = 'sr-only';
    textareaLabel.setAttribute('for', 'rootCommentTextarea');
    textareaLabel.textContent = isSiteForum ? 'Post in Site Forum' : ('Add a comment for ' + subjectCode);

    const textarea = document.createElement('textarea');
    textarea.id = 'rootCommentTextarea';
    textarea.rows = 3;
    textarea.maxLength = 600;
    textarea.placeholder = isSiteForum
      ? getForumChannelMeta(subjectCode).placeholder + ' (type @ to link a subject or @CODE# to pinpoint a question)'
      : ('Share a study tip, exam update, or type # to pinpoint a ' + subjectCode + ' question...');
    textarea.setAttribute('aria-label', isSiteForum ? 'Post in Site Forum' : ('Add a comment for ' + subjectCode));
    const textareaWrap = attachMentionAutocomplete(textarea);

    const honeypot = document.createElement('input');
    honeypot.type = 'text';
    honeypot.name = 'website';
    honeypot.tabIndex = -1;
    honeypot.autocomplete = 'off';
    honeypot.className = 'hp-field';
    honeypot.setAttribute('aria-hidden', 'true');
    if ('inert' in honeypot) honeypot.inert = true;

    const foot = document.createElement('div');
    foot.className = 'comment-composer-foot';
    const counter = document.createElement('span');
    counter.className = 'comment-char-count';
    counter.textContent = '0 / 600';
    const msgEl = document.createElement('span');
    msgEl.className = 'comment-form-msg';
    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.className = 'button primary compact-btn';
    submitBtn.textContent = isSiteForum ? 'Post Thread' : 'Post Comment';

    const rootMedia = createMediaControls(msgEl);

    if (!isSiteForum) {
      const flagWrongBtn = document.createElement('button');
      flagWrongBtn.type = 'button';
      flagWrongBtn.className = 'button outline compact-btn flag-wrong-preset-btn';
      flagWrongBtn.textContent = 'Flag Wrong Answer';
      flagWrongBtn.title = 'Prefill a wrong or outdated answer report';
      flagWrongBtn.addEventListener('click', function () {
        const current = textarea.value.trim();
        const tag = '[Wrong Answer]';
        if (current.indexOf(tag) === -1) {
          textarea.value = current ? (tag + ' ' + current + ' — Expected: ') : (tag + ' #');
        }
        try { textarea.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) {}
        textarea.focus();
        try { textarea.setSelectionRange(textarea.value.length, textarea.value.length); } catch (_) {}
      });
      rootMedia.bar.appendChild(flagWrongBtn);
    }

    textarea.addEventListener('input', function () {
      counter.textContent = textarea.value.length + ' / 600';
    });

    const inlineCheckinSlot = document.createElement('div');
    inlineCheckinSlot.id = 'rootCommentCheckinSlot';

    foot.appendChild(counter);
    foot.appendChild(msgEl);
    foot.appendChild(submitBtn);
    if (titleLabel && titleInput) {
      form.appendChild(titleLabel);
      form.appendChild(titleInput);
    }
    if (flairPickerEl) form.appendChild(flairPickerEl);
    form.appendChild(textareaLabel);
    form.appendChild(textareaWrap);
    form.appendChild(rootMedia.bar);
    form.appendChild(rootMedia.panel);
    form.appendChild(rootMedia.preview);
    form.appendChild(honeypot);
    form.appendChild(inlineCheckinSlot);
    form.appendChild(foot);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      submitComment({
        title: titleInput ? titleInput.value : '',
        flair: selectedFlair,
        body: textarea.value,
        media: rootMedia.getPayload(),
        website: honeypot.value,
        parentId: null,
        msgEl: msgEl,
        submitBtn: submitBtn,
        checkinHost: inlineCheckinSlot,
        onSuccess: function () {
          if (titleInput) titleInput.value = '';
          selectedFlair = '';
          renderComposerFlairs();
          textarea.value = '';
          counter.textContent = '0 / 600';
          rootMedia.reset();
        }
      });
    });

    let flairFilterBar = null;
    function renderFlairFilterBar() {
      if (!flairFilterBar) return;
      flairFilterBar.textContent = '';
      const flairs = ['all'].concat(getForumChannelMeta(subjectCode).flairs || []);
      flairs.forEach(function (fl) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'qa-filter-pill' + (activeFlairFilter === fl ? ' active' : '');
        btn.textContent = fl === 'all' ? 'All Topics' : fl;
        btn.addEventListener('click', function () {
          activeFlairFilter = fl;
          renderFlairFilterBar();
          renderCommentsList();
        });
        flairFilterBar.appendChild(btn);
      });
    }
    if (isSiteForum) {
      flairFilterBar = document.createElement('div');
      flairFilterBar.className = 'qa-filter-group forum-flair-filter-bar';
      flairFilterBar.setAttribute('aria-label', 'Filter threads by topic');
      renderFlairFilterBar();
    }

    const searchRow = document.createElement('div');
    searchRow.className = 'discussion-search-row';
    const discSearchLabel = document.createElement('label');
    discSearchLabel.className = 'sr-only';
    discSearchLabel.setAttribute('for', 'discussionSearchInput');
    discSearchLabel.textContent = isSiteForum ? 'Search forum discussions' : ('Search ' + subjectCode + ' discussion');
    const discSearchInput = document.createElement('input');
    discSearchInput.type = 'search';
    discSearchInput.id = 'discussionSearchInput';
    discSearchInput.className = 'discussion-search-input';
    discSearchInput.placeholder = isSiteForum
      ? 'Search threads, replies, or guest handles...'
      : ('Search ' + subjectCode + ' discussion...');
    discSearchInput.setAttribute('aria-label', isSiteForum ? 'Search forum discussions' : ('Search ' + subjectCode + ' discussion'));
    const discSearchClear = document.createElement('button');
    discSearchClear.type = 'button';
    discSearchClear.className = 'button outline compact-btn';
    discSearchClear.textContent = 'Clear';
    discSearchClear.hidden = true;
    discSearchInput.addEventListener('input', function () {
      commentSearchQuery = discSearchInput.value.trim().toLowerCase();
      discSearchClear.hidden = !commentSearchQuery;
      renderCommentsList();
    });
    discSearchClear.addEventListener('click', function () {
      discSearchInput.value = '';
      commentSearchQuery = '';
      discSearchClear.hidden = true;
      renderCommentsList();
      discSearchInput.focus();
    });
    searchRow.appendChild(discSearchLabel);
    searchRow.appendChild(discSearchInput);
    searchRow.appendChild(discSearchClear);

    const listEl = document.createElement('div');
    listEl.className = 'comment-thread-list';
    listEl.id = 'discussionList';
    const loadingEl = document.createElement('div');
    loadingEl.className = 'empty-state';
    loadingEl.textContent = 'Loading discussion...';
    listEl.appendChild(loadingEl);

    section.appendChild(head);
    if (isSiteForum) {
      const channelBar = document.createElement('div');
      channelBar.className = 'qa-filter-group site-forum-channels';
      channelBar.setAttribute('role', 'tablist');
      channelBar.setAttribute('aria-label', 'Site forum channels');
      FORUM_CHANNELS.forEach(function (ch) {
        const chBtn = document.createElement('button');
        chBtn.type = 'button';
        chBtn.className = 'qa-filter-pill' + (subjectCode === ch.code ? ' active' : '');
        chBtn.setAttribute('role', 'tab');
        chBtn.setAttribute('aria-selected', subjectCode === ch.code ? 'true' : 'false');
        chBtn.setAttribute('aria-controls', 'discussionList');
        chBtn.setAttribute('data-forum-channel', ch.code);
        chBtn.textContent = ch.label;
        chBtn.addEventListener('click', function () {
          if (subjectCode === ch.code) return;
          subjectCode = ch.code;
          activeFlairFilter = 'all';
          selectedFlair = '';
          commentSearchQuery = '';
          discSearchInput.value = '';
          discSearchClear.hidden = true;
          collapsedSet.clear();
          autoCollapsedInitialized.clear();
          channelBar.querySelectorAll('[data-forum-channel]').forEach(function (b) {
            const on = b === chBtn;
            b.classList.toggle('active', on);
            b.setAttribute('aria-selected', on ? 'true' : 'false');
          });
          textarea.placeholder = ch.placeholder;
          renderComposerFlairs();
          renderFlairFilterBar();
          const listNode = document.getElementById('discussionList');
          if (listNode) {
            listNode.textContent = '';
            const loading = document.createElement('div');
            loading.className = 'empty-state';
            loading.textContent = 'Loading ' + ch.label + '...';
            listNode.appendChild(loading);
          }
          fetchComments();
        });
        channelBar.appendChild(chBtn);
      });
      if (typeof window !== 'undefined' && window.amaesPortal && typeof window.amaesPortal.bindTablistKeyboard === 'function') {
        window.amaesPortal.bindTablistKeyboard(channelBar, '[data-forum-channel]');
      }
      section.appendChild(channelBar);
    }
    section.appendChild(pauseBanner);
    section.appendChild(checkinHost);
    section.appendChild(form);
    if (flairFilterBar) section.appendChild(flairFilterBar);
    section.appendChild(searchRow);
    section.appendChild(listEl);

    syncRootInlineBar();
    window.addEventListener('amaes:guest-changed', function () {
      const gb = document.getElementById('discussionGuestBar');
      if (gb) renderGuestBar(gb);
      const inlineHost = document.getElementById('rootCommentCheckinSlot');
      const sess = loadGuestSession();
      if (inlineHost && sess) {
        renderVerifiedInlineBar(inlineHost, sess, {
          onUpdated: function () {
            if (gb) renderGuestBar(gb);
            notifyGuestChanged();
          }
        });
      }
    });
  }

  function submitComment(opts) {
    const cleanText = String(opts.body || '').trim();
    const cleanTitle = String(opts.title || '').trim();
    const cleanFlair = String(opts.flair || '').trim();
    if (!opts.media && !cleanTitle && cleanText.length < 1) {
      opts.msgEl.textContent = 'Enter a message or attach an image/GIF.';
      return;
    }
    if (isCommunityPaused) {
      opts.msgEl.textContent = communityPauseReason || 'Community posting is temporarily paused.';
      return;
    }
    opts.msgEl.textContent = '';
    opts.submitBtn.disabled = true;

    ensureGuestSession(opts.checkinHost)
      .then(function () {
        syncRootInlineBar();
        return apiFetch('/v1/comments', {
          method: 'POST',
          body: {
            subjectCode: subjectCode,
            title: cleanTitle || undefined,
            flair: cleanFlair || undefined,
            body: cleanText,
            media: opts.media || undefined,
            parentId: opts.parentId || undefined,
            website: opts.website || ''
          }
        });
      })
      .then(function (res) {
        if (!res.ok || !res.data || !res.data.comment) {
          opts.msgEl.textContent = (res.data && res.data.error) || 'Could not post comment.';
          return;
        }
        if (res.data.guestSession) {
          updateGuestSession(res.data.guestSession);
          syncRootInlineBar();
        }
        loadedComments.push(res.data.comment);
        if (opts.onSuccess) opts.onSuccess();
        renderCommentsList();
      })
      .catch(function (err) {
        if (err && err.message !== 'cancelled') {
          opts.msgEl.textContent = 'Could not post comment.';
        }
      })
      .finally(function () {
        opts.submitBtn.disabled = false;
      });
  }

  function countDescendants(node) {
    let n = 0;
    for (let i = 0; i < node.children.length; i += 1) {
      n += 1 + countDescendants(node.children[i]);
    }
    return n;
  }

  function renderCommentNode(node, visualDepth, threadsById) {
    const wrap = document.createElement('div');
    wrap.className = 'comment-node' + (visualDepth > 0 ? ' is-reply' : '');
    wrap.setAttribute('data-depth', String(Math.min(visualDepth, 4)));

    const card = document.createElement('article');
    card.id = 'comment-' + node.id;
    card.className = 'comment-card' +
      (node.removed ? ' is-removed' : '') +
      (!node.removed && visualDepth === 0 && node.isPinned ? ' is-pinned-card' : '');

    const top = document.createElement('div');
    top.className = 'comment-card-top';
    const authorWrap = document.createElement('div');
    authorWrap.className = 'comment-author-wrap';
    const nick = document.createElement('strong');
    nick.className = 'comment-author';
    nick.textContent = node.removed ? 'Removed' : node.nickname;
    authorWrap.appendChild(nick);
    if (!node.removed) {
      const role = node.authorRole || (node.nickname === 'AMAES Maintainer' ? 'maintainer' : 'guest');
      const roleTag = document.createElement('span');
      if (role === 'maintainer') {
        roleTag.className = 'comment-guest-tag is-maintainer';
        roleTag.textContent = 'Maintainer';
      } else if (role === 'member') {
        roleTag.className = 'comment-guest-tag is-member';
        roleTag.textContent = node.isOwn ? 'You' : 'Member';
      } else {
        roleTag.className = 'comment-guest-tag';
        roleTag.textContent = node.isOwn ? 'You' : 'Guest';
      }
      authorWrap.appendChild(roleTag);
      if (node.isPinned) {
        const pinTag = document.createElement('span');
        pinTag.className = 'comment-guest-tag is-pinned';
        pinTag.textContent = 'Pinned';
        authorWrap.appendChild(pinTag);
      }
      if (node.flair) {
        const flairTag = document.createElement('span');
        flairTag.className = 'comment-flair-pill' + (node.flair === 'Megathread' ? ' is-megathread' : '');
        flairTag.textContent = node.flair;
        authorWrap.appendChild(flairTag);
      }
    }
    const timeEl = document.createElement('span');
    timeEl.className = 'comment-time';
    timeEl.textContent = formatRelativeTime(node.createdAt);
    top.appendChild(authorWrap);
    top.appendChild(timeEl);

    card.appendChild(top);
    if (!node.removed && node.title) {
      const titleEl = document.createElement('h3');
      titleEl.className = 'comment-thread-title';
      titleEl.textContent = node.title;
      card.appendChild(titleEl);
    }
    if (node.body || node.removed) {
      const bodyEl = document.createElement('p');
      bodyEl.className = 'comment-body';
      if (!node.removed && visualDepth >= 3 && node.parentNickname) {
        const replyRef = document.createElement('span');
        replyRef.className = 'comment-reply-ref';
        replyRef.textContent = '@' + node.parentNickname + ' ';
        bodyEl.appendChild(replyRef);
      }
      const qContextHost = document.createElement('div');
      qContextHost.className = 'mention-q-host';
      if (node.removed) {
        bodyEl.appendChild(document.createTextNode(node.body));
      } else {
        renderMentionBody(bodyEl, node.body, {
          subjectCode: subjectCode,
          isSiteForum: isSiteForum,
          threadsById: threadsById,
          onThreadJump: jumpToCommentId,
          contextHostEl: qContextHost
        });
      }
      card.appendChild(bodyEl);
      card.appendChild(qContextHost);
    }

    if (!node.removed && node.media) {
      if ((node.media.status === 'approved' || node.media.status === 'unreviewed') && node.media.url) {
        const resolvedUrl = node.media.url.startsWith('/v1/media/')
          ? (RELAY_BASE_URL + node.media.url)
          : node.media.url;
        const needsSpoiler = node.media.status === 'unreviewed' && node.media.type !== 'gif';
        const mediaWrap = document.createElement('div');
        mediaWrap.className = 'comment-media-wrap' + (needsSpoiler ? ' is-spoiler' : '');
        const imgEl = document.createElement('img');
        imgEl.src = resolvedUrl;
        imgEl.alt = node.media.alt || (node.media.type === 'gif' ? 'GIF' : 'Attached image');
        imgEl.loading = 'lazy';
        imgEl.decoding = 'async';
        imgEl.referrerPolicy = 'no-referrer';
        imgEl.className = 'comment-media-img' + (needsSpoiler ? ' is-blurred' : '');
        imgEl.addEventListener('click', function () {
          if (imgEl.classList.contains('is-blurred')) return;
          openMediaLightbox(resolvedUrl, imgEl.alt);
        });
        imgEl.addEventListener('error', function () {
          mediaWrap.classList.remove('is-spoiler');
          mediaWrap.textContent = '';
          mediaWrap.appendChild(createExpiredMediaPlaceholder(
            node.media.type === 'gif'
              ? 'GIF unavailable'
              : 'Image link expired or unavailable'
          ));
        });
        mediaWrap.appendChild(imgEl);

        if (needsSpoiler) {
          const shield = document.createElement('div');
          shield.className = 'comment-media-shield';

          function showStep1() {
            shield.textContent = '';
            const lbl = document.createElement('strong');
            lbl.textContent = 'Unmoderated Image';
            const sub = document.createElement('span');
            sub.className = 'comment-media-shield-sub';
            sub.textContent = 'Not yet reviewed by a moderator.';
            const step1Btn = document.createElement('button');
            step1Btn.type = 'button';
            step1Btn.className = 'button outline compact-btn';
            step1Btn.textContent = 'Click to view';
            step1Btn.addEventListener('click', function (ev) {
              ev.stopPropagation();
              showStep2();
            });
            shield.appendChild(lbl);
            shield.appendChild(sub);
            shield.appendChild(step1Btn);
          }

          function showStep2() {
            shield.textContent = '';
            const warn = document.createElement('strong');
            warn.textContent = 'Viewer Disclaimer';
            const desc = document.createElement('span');
            desc.className = 'comment-media-shield-sub';
            desc.textContent = 'This user-submitted image has not been checked by a moderator yet and may contain unexpected content. Show anyway?';
            const btnRow = document.createElement('div');
            btnRow.className = 'comment-media-shield-actions';
            const confirmBtn = document.createElement('button');
            confirmBtn.type = 'button';
            confirmBtn.className = 'button primary compact-btn';
            confirmBtn.textContent = 'Show Image';
            confirmBtn.addEventListener('click', function (ev) {
              ev.stopPropagation();
              imgEl.classList.remove('is-blurred');
              mediaWrap.classList.remove('is-spoiler');
              shield.remove();
            });
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'button outline compact-btn';
            cancelBtn.textContent = 'Cancel';
            cancelBtn.addEventListener('click', function (ev) {
              ev.stopPropagation();
              showStep1();
            });
            btnRow.appendChild(confirmBtn);
            btnRow.appendChild(cancelBtn);
            shield.appendChild(warn);
            shield.appendChild(desc);
            shield.appendChild(btnRow);
          }

          showStep1();
          mediaWrap.appendChild(shield);
        }

        card.appendChild(mediaWrap);
      } else if (node.media.status === 'pending') {
        const pendingNote = document.createElement('div');
        pendingNote.className = 'comment-media-pending';
        pendingNote.textContent = 'Image attached · pending moderator approval before public display.';
        card.appendChild(pendingNote);
      } else if (node.media.status === 'expired') {
        const mediaWrap = document.createElement('div');
        mediaWrap.className = 'comment-media-wrap';
        mediaWrap.appendChild(createExpiredMediaPlaceholder('Archived image expired after 120-day retention window'));
        card.appendChild(mediaWrap);
      }
    }

    const replySlot = document.createElement('div');
    replySlot.className = 'comment-reply-slot';

    if (!node.removed) {
      const actions = document.createElement('div');
      actions.className = 'comment-actions';

      const voteBtn = document.createElement('button');
      voteBtn.type = 'button';
      voteBtn.className = 'vote-btn' + (node.votedByMe ? ' is-voted' : '');
      voteBtn.setAttribute('aria-pressed', node.votedByMe ? 'true' : 'false');
      voteBtn.textContent = 'Upvote (' + Number(node.upvotes || 0).toLocaleString('en-US') + ')';
      voteBtn.addEventListener('click', function () {
        const checkinHost = document.getElementById('discussionCheckinHost');
        voteBtn.disabled = true;
        ensureGuestSession(checkinHost)
          .then(function () {
            syncRootInlineBar();
            return apiFetch('/v1/comments/' + encodeURIComponent(node.id) + '/vote', { method: 'POST' });
          })
          .then(function (res) {
            if (res.ok && res.data) {
              for (let i = 0; i < loadedComments.length; i += 1) {
                if (loadedComments[i].id === node.id) {
                  loadedComments[i].upvotes = Number(res.data.upvotes || 0);
                  loadedComments[i].votedByMe = Boolean(res.data.voted);
                  break;
                }
              }
              renderCommentsList();
            }
          })
          .catch(function () {})
          .finally(function () { voteBtn.disabled = false; });
      });

      const replyBtn = document.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'comment-action-btn';
      replyBtn.textContent = 'Reply';
      replyBtn.addEventListener('click', function () {
        if (replySlot.childElementCount > 0) {
          replySlot.textContent = '';
          return;
        }
        const rForm = document.createElement('form');
        rForm.className = 'comment-composer is-inline-reply';
        const rTextId = 'replyTextarea_' + String(node.id || 'item').replace(/[^a-zA-Z0-9_-]/g, '') + '_' + (++dynamicInputSeq);
        const rLabel = document.createElement('label');
        rLabel.className = 'sr-only';
        rLabel.setAttribute('for', rTextId);
        rLabel.textContent = 'Reply to ' + node.nickname;
        const rText = document.createElement('textarea');
        rText.id = rTextId;
        rText.rows = 2;
        rText.maxLength = 600;
        rText.placeholder = 'Reply to ' + node.nickname + '... (type @ to mention a subject or # to pinpoint a question)';
        rText.setAttribute('aria-label', 'Reply to ' + node.nickname);
        const rTextWrap = attachMentionAutocomplete(rText);
        const rHp = document.createElement('input');
        rHp.type = 'text';
        rHp.name = 'website';
        rHp.className = 'hp-field';
        rHp.tabIndex = -1;
        rHp.setAttribute('aria-hidden', 'true');
        if ('inert' in rHp) rHp.inert = true;
        const rFoot = document.createElement('div');
        rFoot.className = 'comment-composer-foot';
        const rMsg = document.createElement('span');
        rMsg.className = 'comment-form-msg';
        const rMedia = createMediaControls(rMsg);
        const rCancel = document.createElement('button');
        rCancel.type = 'button';
        rCancel.className = 'button outline compact-btn';
        rCancel.textContent = 'Cancel';
        rCancel.addEventListener('click', function () { replySlot.textContent = ''; });
        const rSubmit = document.createElement('button');
        rSubmit.type = 'submit';
        rSubmit.className = 'button primary compact-btn';
        rSubmit.textContent = 'Post Reply';
        rFoot.appendChild(rMsg);
        rFoot.appendChild(rCancel);
        rFoot.appendChild(rSubmit);
        rForm.appendChild(rLabel);
        rForm.appendChild(rTextWrap);
        rForm.appendChild(rMedia.bar);
        rForm.appendChild(rMedia.panel);
        rForm.appendChild(rMedia.preview);
        rForm.appendChild(rHp);
        rForm.appendChild(rFoot);
        rForm.addEventListener('submit', function (e) {
          e.preventDefault();
          submitComment({
            body: rText.value,
            media: rMedia.getPayload(),
            website: rHp.value,
            parentId: node.id,
            msgEl: rMsg,
            submitBtn: rSubmit,
            checkinHost: replySlot,
            onSuccess: function () {
              collapsedSet.delete(node.id);
              replySlot.textContent = '';
            }
          });
        });
        replySlot.appendChild(rForm);
        rText.focus();
      });

      actions.appendChild(voteBtn);
      actions.appendChild(replyBtn);

      if (node.isOwn) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'comment-action-btn is-danger';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', function () {
          delBtn.disabled = true;
          apiFetch('/v1/comments/' + encodeURIComponent(node.id), { method: 'DELETE' })
            .then(function (res) {
              if (res.ok) fetchComments();
            })
            .finally(function () { delBtn.disabled = false; });
        });
        actions.appendChild(delBtn);
      } else if ((node.authorRole || (node.nickname === 'AMAES Maintainer' ? 'maintainer' : 'guest')) !== 'maintainer') {
        const reportBtn = document.createElement('button');
        reportBtn.type = 'button';
        reportBtn.className = 'comment-action-btn';
        reportBtn.textContent = 'Report';
        reportBtn.addEventListener('click', function () {
          const checkinHost = document.getElementById('discussionCheckinHost');
          reportBtn.disabled = true;
          ensureGuestSession(checkinHost)
            .then(function () {
              syncRootInlineBar();
              return apiFetch('/v1/community/flag', {
                method: 'POST',
                body: { targetType: 'comment', targetId: node.id, reason: 'spam' }
              });
            })
            .then(function (res) {
              if (res.ok) {
                reportBtn.textContent = 'Reported';
                if (res.data && res.data.hidden) fetchComments();
              } else {
                reportBtn.disabled = false;
              }
            })
            .catch(function () { reportBtn.disabled = false; });
        });
        actions.appendChild(reportBtn);
      }

      if (node.children.length > 0) {
        const totalDesc = countDescendants(node);
        const isCollapsed = collapsedSet.has(node.id);
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'comment-action-btn';
        toggleBtn.textContent = isCollapsed
          ? ('Show ' + totalDesc + (totalDesc === 1 ? ' reply' : ' replies'))
          : ('Hide ' + totalDesc + (totalDesc === 1 ? ' reply' : ' replies'));
        toggleBtn.addEventListener('click', function () {
          if (collapsedSet.has(node.id)) collapsedSet.delete(node.id);
          else collapsedSet.add(node.id);
          renderCommentsList();
        });
        actions.appendChild(toggleBtn);
      }

      card.appendChild(actions);
    }

    wrap.appendChild(card);
    wrap.appendChild(replySlot);

    if (node.children.length > 0 && !collapsedSet.has(node.id)) {
      const childBox = document.createElement('div');
      childBox.className = 'comment-children' + (visualDepth >= 3 ? ' is-clamped' : '');
      for (let i = 0; i < node.children.length; i += 1) {
        childBox.appendChild(renderCommentNode(node.children[i], visualDepth + 1, threadsById));
      }
      wrap.appendChild(childBox);
    }

    return wrap;
  }

  function renderCommentsList() {
    const listEl = document.getElementById('discussionList');
    const countBadge = document.getElementById('discussionCountBadge');
    if (!listEl) return;

    const activeTotal = loadedComments.filter(function (c) { return !c.removed; }).length;
    if (countBadge) countBadge.textContent = activeTotal.toLocaleString('en-US');
    const tabCountEl = document.getElementById('courseDiscussionTabCount');
    if (tabCountEl) tabCountEl.textContent = ' (' + activeTotal.toLocaleString('en-US') + ')';

    listEl.textContent = '';
    if (loadedComments.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = isSiteForum
        ? ('No posts in ' + getForumChannelMeta(subjectCode).label + ' yet. Start the conversation above.')
        : ('No comments yet for ' + subjectCode + '. Start the thread above.');
      listEl.appendChild(empty);
      return;
    }

    const allRoots = buildCommentTree(loadedComments, currentSort);
    // Smart auto-collapse busy pinned megathreads (>= 3 replies) on first load so student threads stay visible
    allRoots.forEach(function (root) {
      if (root.isPinned && countDescendants(root) >= 3 && !autoCollapsedInitialized.has(root.id)) {
        autoCollapsedInitialized.add(root.id);
        collapsedSet.add(root.id);
      }
    });

    function nodeMatchesSearch(node, query) {
      if (!query) return true;
      const hay = [node.title || '', node.body || '', node.flair || '', node.nickname || ''].join(' ').toLowerCase();
      if (hay.indexOf(query) !== -1) return true;
      if (Array.isArray(node.children)) {
        for (let i = 0; i < node.children.length; i += 1) {
          if (nodeMatchesSearch(node.children[i], query)) return true;
        }
      }
      return false;
    }

    const pinnedRoots = [];
    const regularRoots = [];
    allRoots.forEach(function (root) {
      if (!nodeMatchesSearch(root, commentSearchQuery)) return;
      if (root.isPinned) {
        if (activeFlairFilter === 'all' || root.flair === activeFlairFilter) pinnedRoots.push(root);
      } else {
        if (activeFlairFilter === 'all' || root.flair === activeFlairFilter) regularRoots.push(root);
      }
    });

    if (pinnedRoots.length === 0 && regularRoots.length === 0) {
      const emptyFilter = document.createElement('div');
      emptyFilter.className = 'empty-state';
      emptyFilter.textContent = commentSearchQuery
        ? ('No posts matched "' + commentSearchQuery + '".')
        : ('No threads tagged "' + activeFlairFilter + '" yet.');
      listEl.appendChild(emptyFilter);
      return;
    }

    const threadsById = new Map();
    loadedComments.forEach(function (c) {
      if (!c.removed) threadsById.set(c.id, c);
    });

    const frag = document.createDocumentFragment();
    if (pinnedRoots.length > 0) {
      const pinHeading = document.createElement('div');
      pinHeading.className = 'forum-tier-label';
      pinHeading.textContent = isSiteForum ? 'Pinned Megathreads' : 'Pinned';
      frag.appendChild(pinHeading);

      const pinGroup = document.createElement('div');
      pinGroup.className = 'forum-tier-group is-pinned-group';
      pinnedRoots.forEach(function (root) {
        pinGroup.appendChild(renderCommentNode(root, 0, threadsById));
      });
      frag.appendChild(pinGroup);
    }

    if (regularRoots.length > 0) {
      if (pinnedRoots.length > 0) {
        const regHeading = document.createElement('div');
        regHeading.className = 'forum-tier-label';
        regHeading.textContent = isSiteForum ? 'Community Threads' : 'Discussion';
        frag.appendChild(regHeading);
      }
      regularRoots.forEach(function (root) {
        frag.appendChild(renderCommentNode(root, 0, threadsById));
      });
    } else if (pinnedRoots.length > 0 && isSiteForum && activeFlairFilter === 'all') {
      const regHeading = document.createElement('div');
      regHeading.className = 'forum-tier-label';
      regHeading.textContent = 'Community Threads';
      frag.appendChild(regHeading);
      const emptyReg = document.createElement('div');
      emptyReg.className = 'empty-state';
      emptyReg.textContent = 'No student threads yet — start one above or reply inside a pinned megathread.';
      frag.appendChild(emptyReg);
    }
    listEl.appendChild(frag);

    const hashMatch = String(window.location.hash || '').match(/^#comment-([a-zA-Z0-9_-]+)$/);
    if (hashMatch && threadsById.has(hashMatch[1]) && !listEl.getAttribute('data-jumped-' + hashMatch[1])) {
      listEl.setAttribute('data-jumped-' + hashMatch[1], '1');
      setTimeout(function () { jumpToCommentId(hashMatch[1]); }, 60);
    }
  }

  function applyCommentsPayload(data) {
    if (data.turnstileSiteKey) setSiteKey(data.turnstileSiteKey);
    syncKlipyAppKeyFromPayload(data);
    gifPickerEnabled = Boolean(data.gifPickerEnabled);
    requireImagePreApproval = Boolean(data.requireImagePreApproval);
    isCommunityPaused = Boolean(data.communityReadOnly);
    communityPauseReason = String(data.pauseReason || '');
    const banner = document.getElementById('discussionPauseBanner');
    if (banner) {
      banner.hidden = !isCommunityPaused;
      banner.textContent = isCommunityPaused
        ? (communityPauseReason || 'Community posting is temporarily paused \u2014 browsing all course answers still works 100%.')
        : '';
    }
    loadedComments = Array.isArray(data.comments) ? data.comments : [];
    renderCommentsList();
  }

  function fetchComments() {
    if (window.location.protocol === 'file:' || isSiteForum || /^#comment-/.test(window.location.hash || '')) {
      fetchCommentsFromRelay();
      return;
    }
    // Course pages: use the shared (cached) community summary to skip the
    // /v1/comments request entirely when this course has zero comments.
    apiFetch('/v1/community/summary')
      .then(function (res) {
        const d = res && res.ok ? res.data : null;
        const counts = d && d.subjectCommentCounts;
        if (counts && typeof counts === 'object' && Number(counts[subjectCode] || 0) === 0) {
          applyCommentsPayload({
            comments: [],
            turnstileSiteKey: d.turnstileSiteKey,
            klipyAppKey: d.klipyAppKey,
            gifPickerEnabled: d.gifPickerEnabled,
            requireImagePreApproval: d.requireImagePreApproval,
            communityReadOnly: d.communityReadOnly,
            pauseReason: d.pauseReason
          });
          return;
        }
        if (d) syncKlipyAppKeyFromPayload(d);
        fetchCommentsFromRelay();
      })
      .catch(function () { fetchCommentsFromRelay(); });
  }

  function fetchCommentsFromRelay() {
    if (window.location.protocol === 'file:') {
      const listEl = document.getElementById('discussionList');
      if (listEl) {
        listEl.textContent = '';
        const msg = document.createElement('div');
        msg.className = 'empty-state';
        msg.textContent = 'Comments load on the live portal.';
        listEl.appendChild(msg);
      }
      return;
    }
    apiFetch('/v1/comments?subject=' + encodeURIComponent(subjectCode) + '&sort=' + encodeURIComponent(currentSort))
      .then(function (res) {
        if (!res.ok || !res.data) throw new Error('Failed');
        if (res.data.turnstileSiteKey) setSiteKey(res.data.turnstileSiteKey);
        syncKlipyAppKeyFromPayload(res.data);
        gifPickerEnabled = Boolean(res.data.gifPickerEnabled);
        requireImagePreApproval = Boolean(res.data.requireImagePreApproval);
        isCommunityPaused = Boolean(res.data.communityReadOnly);
        communityPauseReason = String(res.data.pauseReason || '');
        const banner = document.getElementById('discussionPauseBanner');
        if (banner) {
          banner.hidden = !isCommunityPaused;
          banner.textContent = isCommunityPaused
            ? (communityPauseReason || 'Community posting is temporarily paused — browsing all course answers still works 100%.')
            : '';
        }
        loadedComments = Array.isArray(res.data.comments) ? res.data.comments : [];
        renderCommentsList();
      })
      .catch(function () {
        const listEl = document.getElementById('discussionList');
        if (listEl) {
          listEl.textContent = '';
          const err = document.createElement('div');
          err.className = 'empty-state is-retryable';
          const txt = document.createElement('span');
          txt.textContent = 'Could not load discussion right now.';
          const retryBtn = document.createElement('button');
          retryBtn.type = 'button';
          retryBtn.className = 'button outline compact-btn';
          retryBtn.textContent = 'Retry';
          retryBtn.addEventListener('click', function () {
            retryBtn.disabled = true;
            if (!loadGuestSession()) syncRootInlineBar();
            fetchComments();
          });
          err.appendChild(txt);
          err.appendChild(retryBtn);
          listEl.appendChild(err);
        }
      });
  }

  function mountDiscussion() {
    if (hasMounted) return;
    hasMounted = true;
    renderSectionShell();
    fetchComments();
  }

  // Course-page Questions | Discussion top tab switcher (avoids scrolling past 1,000 questions)
  const courseViewTabs = document.getElementById('courseViewTabs');
  const stickyQaBar = document.querySelector('.sticky-qa-search');
  const qaCollapsedNoticeEl = document.getElementById('qaCollapsedNotice');
  const qaListEl = document.getElementById('qaList');
  const qaPaginationBarEl = document.getElementById('qaPaginationBar');
  const qaUnansweredEl = document.getElementById('qaUnansweredList');
  const noMatchEl = document.getElementById('noMatchState');

  function setCourseView(viewName, updateHash) {
    const showDiscussion = viewName === 'discussion';
    if (courseViewTabs) {
      courseViewTabs.querySelectorAll('[data-course-view]').forEach(function (btn) {
        const isActive = btn.getAttribute('data-course-view') === (showDiscussion ? 'discussion' : 'questions');
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }
    if (stickyQaBar) stickyQaBar.hidden = showDiscussion;
    if (qaCollapsedNoticeEl) {
      if (showDiscussion) {
        qaCollapsedNoticeEl.setAttribute('data-was-hidden', qaCollapsedNoticeEl.hidden ? '1' : '0');
        qaCollapsedNoticeEl.hidden = true;
      } else {
        qaCollapsedNoticeEl.hidden = qaCollapsedNoticeEl.getAttribute('data-was-hidden') === '1';
      }
    }
    if (qaListEl) qaListEl.hidden = showDiscussion;
    if (qaPaginationBarEl) {
      if (showDiscussion) {
        qaPaginationBarEl.setAttribute('data-was-hidden', qaPaginationBarEl.hidden ? '1' : '0');
        qaPaginationBarEl.hidden = true;
      } else {
        qaPaginationBarEl.hidden = qaPaginationBarEl.getAttribute('data-was-hidden') === '1';
      }
    }
    if (qaUnansweredEl) {
      if (showDiscussion) qaUnansweredEl.hidden = true;
      else qaUnansweredEl.hidden = false;
    }
    if (noMatchEl && showDiscussion) noMatchEl.hidden = true;
    section.hidden = false;
    if (showDiscussion) {
      mountDiscussion();
      section.classList.add('is-primary-view');
    } else {
      section.classList.remove('is-primary-view');
    }
    if (updateHash) {
      try {
        if (showDiscussion) window.history.replaceState(null, '', '#discussion');
        else if (window.location.hash === '#discussion') window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch (_) {}
    }
  }

  if (courseViewTabs) {
    courseViewTabs.querySelectorAll('[data-course-view]').forEach(function (btn) {
      const targetView = btn.getAttribute('data-course-view') || 'questions';
      btn.setAttribute('aria-controls', targetView === 'discussion' ? 'subjectCommentsSection' : 'qaList');
    });
    if (typeof window !== 'undefined' && window.amaesPortal && typeof window.amaesPortal.bindTablistKeyboard === 'function') {
      window.amaesPortal.bindTablistKeyboard(courseViewTabs, '[data-course-view]');
    }
    courseViewTabs.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-course-view]');
      if (!btn) return;
      setCourseView(btn.getAttribute('data-course-view') || 'questions', true);
    });
    if (window.location.hash === '#discussion' || window.location.hash === '#subjectCommentsSection' || /^#comment-[a-zA-Z0-9_-]+$/.test(window.location.hash || '')) {
      setCourseView('discussion', false);
    }
  }

  window.addEventListener('amaes:show-questions', function () {
    if (courseViewTabs) setCourseView('questions', false);
  });

  window.addEventListener('amaes:discuss-question', function (ev) {
    const ref = ev && ev.detail && ev.detail.ref ? String(ev.detail.ref).trim() : '';
    if (!ref) return;
    if (courseViewTabs) {
      setCourseView('discussion', true);
    } else {
      mountDiscussion();
    }
    setTimeout(function () {
      const rootForm = document.getElementById('rootCommentForm');
      const ta = rootForm ? rootForm.querySelector('textarea') : null;
      if (!ta) return;
      const token = '@' + ref + ' ';
      if (ta.value.indexOf('@' + ref) === -1) {
        ta.value = ta.value ? (ta.value.trimEnd() + ' ' + token) : token;
        try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) {}
      }
      try { section.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
      ta.focus();
      try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (_) {}
    }, 60);
  });

  if (isSiteForum) {
    mountDiscussion();
  } else if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(function (entries) {
      for (let i = 0; i < entries.length; i += 1) {
        if (entries[i].isIntersecting) {
          io.disconnect();
          mountDiscussion();
          break;
        }
      }
    }, { rootMargin: '260px' });
    io.observe(section);
  } else {
    mountDiscussion();
  }
}());
