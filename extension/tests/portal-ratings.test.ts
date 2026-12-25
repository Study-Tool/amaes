import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PORTAL_DIR = path.join(ROOT_DIR, 'portal');

class MiniEl {
  tagName: string;
  id = '';
  className = '';
  textContent = '';
  hidden = false;
  disabled = false;
  type = '';
  style: Record<string, string> = {};
  attrs: Record<string, string> = {};
  children: MiniEl[] = [];
  listeners: Record<string, Array<(ev?: unknown) => void>> = {};
  parent: MiniEl | null = null;
  scrolledIntoView = false;
  classList = {
    toggle: (cls: string, force?: boolean) => {
      const parts = this.className.split(/\s+/).filter(Boolean);
      const has = parts.includes(cls);
      const next = force === undefined ? !has : Boolean(force);
      if (next && !has) parts.push(cls);
      if (!next && has) parts.splice(parts.indexOf(cls), 1);
      this.className = parts.join(' ');
    },
    contains: (cls: string) => this.className.split(/\s+/).filter(Boolean).includes(cls),
    add: (cls: string) => this.classList.toggle(cls, true),
    remove: (cls: string) => this.classList.toggle(cls, false)
  };
  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = String(v);
    if (k === 'id') this.id = String(v);
    if (k === 'class') this.className = String(v);
  }
  getAttribute(k: string) {
    return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
  }
  appendChild(child: MiniEl) {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child: MiniEl, ref: MiniEl | null) {
    child.parent = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx === -1) this.children.push(child);
    else this.children.splice(idx, 0, child);
    return child;
  }
  remove() {
    if (this.parent) {
      const idx = this.parent.children.indexOf(this);
      if (idx !== -1) this.parent.children.splice(idx, 1);
      this.parent = null;
    }
  }
  addEventListener(ev: string, fn: (e?: unknown) => void) {
    if (!this.listeners[ev]) this.listeners[ev] = [];
    this.listeners[ev].push(fn);
  }
  dispatch(ev: string, payload?: Record<string, unknown>) {
    (this.listeners[ev] || []).forEach((fn) => fn(Object.assign({ preventDefault() {}, target: this }, payload || {})));
  }
  click() {
    this.dispatch('click');
  }
  focus() {}
  scrollIntoView() {
    this.scrolledIntoView = true;
  }
  closest(sel: string): MiniEl | null {
    let cur: MiniEl | null = this;
    while (cur) {
      if (sel === '[hidden]' && cur.hidden) return cur;
      cur = cur.parent;
    }
    return null;
  }
  querySelectorAll(sel: string): MiniEl[] {
    const out: MiniEl[] = [];
    const walk = (n: MiniEl) => {
      for (const c of n.children) {
        if (sel.startsWith('.') && c.classList.contains(sel.slice(1))) out.push(c);
        else if (sel.startsWith('#') && c.id === sel.slice(1)) out.push(c);
        else if (sel.startsWith('[') && sel.endsWith(']')) {
          const inner = sel.slice(1, -1);
          const eqIdx = inner.indexOf('=');
          if (eqIdx === -1) {
            if (c.getAttribute(inner) !== null) out.push(c);
          } else {
            const attr = inner.slice(0, eqIdx);
            const expected = inner.slice(eqIdx + 1).replace(/^"|"$/g, '');
            if (c.getAttribute(attr) === expected) out.push(c);
          }
        } else if (c.tagName.toLowerCase() === sel.toLowerCase()) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel: string): MiniEl | null {
    return this.querySelectorAll(sel)[0] || null;
  }
}

function bootSiteJsForShareRate(options: {
  page?: string;
  bot?: boolean;
  dismissedAt?: number | null;
  fetchImpl?: (url: string, init?: Record<string, unknown>) => Promise<unknown>;
}) {
  const siteJs = fs.readFileSync(path.join(PORTAL_DIR, 'site.js'), 'utf8');
  const body = new MiniEl('body');
  body.setAttribute('data-page', options.page || 'home');
  const shareStep = new MiniEl('section');
  shareStep.id = 'share-step';
  body.appendChild(shareStep);

  const storage = new Map<string, string>();
  if (typeof options.dismissedAt === 'number') {
    storage.set('amaes_share_rate_dismissed_at', String(options.dismissedAt));
  }

  const timers: Array<{ fn: () => void; ms: number }> = [];
  const docEl = new MiniEl('html');
  const docListeners: Record<string, Array<(e?: unknown) => void>> = {};
  const documentStub = {
    documentElement: docEl,
    body,
    hidden: false,
    readyState: 'complete',
    visibilityState: 'visible',
    activeElement: null,
    querySelector: (sel: string) => {
      if (sel === 'meta[name="amaes-version"]' || sel === 'meta[name="amaes-root"]') return null;
      return body.querySelector(sel);
    },
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
    getElementById: (id: string) => body.querySelector('#' + id),
    createElement: (tag: string) => new MiniEl(tag),
    addEventListener: (ev: string, fn: (e?: unknown) => void) => {
      if (!docListeners[ev]) docListeners[ev] = [];
      docListeners[ev].push(fn);
    },
    removeEventListener: (ev: string, fn: (e?: unknown) => void) => {
      if (docListeners[ev]) docListeners[ev] = docListeners[ev].filter((f) => f !== fn);
    }
  };

  const windowStub: Record<string, unknown> = {
    location: { protocol: 'https:', hostname: 'study-tool-amaes.pages.dev', pathname: '/', hash: '', search: '' },
    innerWidth: 1280,
    scrollY: 0,
    addEventListener: () => {},
    removeEventListener: () => {},
    amaesPortal: {}
  };

  const sandbox: Record<string, unknown> = {
    window: windowStub,
    document: documentStub,
    navigator: {
      userAgent: options.bot ? 'Googlebot/2.1' : 'Mozilla/5.0 Chrome/131.0.0.0',
      webdriver: Boolean(options.bot)
    },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, String(v)),
      removeItem: (k: string) => storage.delete(k)
    },
    sessionStorage: { getItem: () => null, setItem: () => {} },
    fetch: options.fetchImpl || (() => Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, count: 12, average: 4.8 }) })),
    setTimeout: (fn: () => void, ms: number) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    URLSearchParams,
    Object,
    Array,
    Map,
    Set,
    Date,
    Number,
    String,
    Boolean,
    Math,
    JSON,
    Promise,
    RegExp,
    Error
  };

  vm.runInNewContext(siteJs, sandbox, { filename: 'portal/site.js' });
  return {
    body,
    shareStep,
    storage,
    timers,
    windowStub,
    docListeners,
    api: windowStub.amaesPortal as {
      SHARE_RATE_COOLDOWN_MS: number;
      SHARE_RATE_DELAY_MS: number;
      canTriggerShareRatePrompt: (now?: number) => boolean;
      openShareRateModal: () => MiniEl | null;
    }
  };
}

describe('Phase 4 Ratings & Feedback (#12 & #13)', () => {
  it('#12: enforces 30s delay, bot guard, 30-day cooldown, share jump, rating submission, and honest failure handling', async () => {
    // Bot guard
    const botCtx = bootSiteJsForShareRate({ page: 'home', bot: true });
    expect(botCtx.api.canTriggerShareRatePrompt()).toBe(false);
    expect(botCtx.timers.some((t) => t.ms === 30000)).toBe(false);

    // Non-home page guard
    const nonHome = bootSiteJsForShareRate({ page: 'course-detail' });
    expect(nonHome.api.canTriggerShareRatePrompt()).toBe(false);

    // Cooldown guard (dismissed 5 days ago)
    const cooled = bootSiteJsForShareRate({ page: 'home', dismissedAt: Date.now() - 5 * 24 * 60 * 60 * 1000 });
    expect(cooled.api.canTriggerShareRatePrompt()).toBe(false);

    // Share action opens inline share panel (desktop fallback) and sets cooldown
    const shareCtx = bootSiteJsForShareRate({ page: 'home' });
    expect(shareCtx.timers.some((t) => t.ms === 30000)).toBe(true);
    const modal = shareCtx.api.openShareRateModal();
    expect(modal).not.toBeNull();
    const shareBtn = modal!.querySelectorAll('button').find((b) => b.textContent === 'Share');
    expect(shareBtn).toBeDefined();
    shareBtn!.click();
    const sharePanel = modal!.querySelector('.share-rate-share-panel');
    expect(sharePanel).not.toBeNull();
    expect(sharePanel!.hidden).toBe(false);
    expect(shareCtx.storage.has('amaes_share_rate_dismissed_at')).toBe(true);

    // Rating submission succeeds with explicit score & honest error on failure
    let postedBody = '';
    let shouldFail = true;
    const rateCtx = bootSiteJsForShareRate({
      page: 'home',
      fetchImpl: (_url, init) => {
        postedBody = String((init && init.body) || '');
        if (shouldFail) return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({ ok: false }) });
        return Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve({ ok: true, count: 7, average: 4.7 }) });
      }
    });
    const rModal = rateCtx.api.openShareRateModal()!;
    const rateBtn = rModal.querySelectorAll('button').find((b) => b.textContent === 'Rate the site')!;
    rateBtn.click();
    const form = rModal.querySelector('.share-rate-form')!;
    expect(form.hidden).toBe(false);
    const star4 = rModal.querySelector('[data-star-value="4"]')!;
    star4.click();
    expect(star4.getAttribute('aria-checked')).toBe('true');

    // First submit fails -> must NOT show success or store dismissal
    form.dispatch('submit');
    await new Promise((r) => setTimeout(r, 15));
    expect(postedBody).toBe(JSON.stringify({ score: 4 }));
    const status = rModal.querySelector('.share-rate-status')!;
    expect(status.classList.contains('is-err')).toBe(true);
    expect(rateCtx.storage.has('amaes_share_rate_dismissed_at')).toBe(false);

    // Retry succeeds -> shows thank-you + community average, stores permanent site rating & prevents future auto-prompts
    shouldFail = false;
    form.dispatch('submit');
    await new Promise((r) => setTimeout(r, 15));
    expect(status.classList.contains('is-ok')).toBe(true);
    expect(status.textContent).toContain('4/5');
    expect(rateCtx.storage.has('amaes_share_rate_dismissed_at')).toBe(true);
    expect(rateCtx.storage.get('amaes_site_rated_v1')).toBe('4');
    expect(rateCtx.api.canTriggerShareRatePrompt(Date.now() + 365 * 24 * 60 * 60 * 1000)).toBe(false);

    // Floating site prompt bar opens cleanly when no storage notice/modal is open, and never overlaps storage notice
    const floatCtx = bootSiteJsForShareRate({ page: 'home' });
    // Storage notice is open on first visit -> site prompt bar must not overlap it
    expect(floatCtx.api.canTriggerShareRatePrompt()).toBe(false);
    const storageNoticeEl = floatCtx.body.querySelector('#amaesStorageNotice')!;
    storageNoticeEl.querySelector('[data-storage-choice="local"]')!.click();
    expect(floatCtx.api.canTriggerShareRatePrompt()).toBe(true);
    const floatBar = (floatCtx.api as unknown as { openSitePromptBar: () => MiniEl | null }).openSitePromptBar();
    expect(floatBar).not.toBeNull();
    expect(floatBar!.classList.contains('is-floating')).toBe(true);
    // Clicking Rate replaces the bottom bar with the centered rating modal (no overlap)
    const floatRateBtn = floatBar!.querySelectorAll('button').find((b) => b.textContent === 'Rate')!;
    floatRateBtn.click();
    expect(floatCtx.body.querySelector('#amaesSitePromptBar')).toBeNull();
    const rateCard = floatCtx.body.querySelector('#amaesShareRateModal')!;
    expect(rateCard).not.toBeNull();

    // Selecting any star (1-5) reveals the optional feedback box with tailored prompt copy
    const fbWrap = rateCard.querySelector('.share-rate-feedback-wrap')!;
    const fbLabel = rateCard.querySelector('.share-rate-feedback-label')!;
    expect(fbWrap.hidden).toBe(true);
    rateCard.querySelector('[data-star-value="2"]')!.click();
    expect(fbWrap.hidden).toBe(false);
    expect(fbLabel.textContent).toContain('improve');
    rateCard.querySelector('[data-star-value="5"]')!.click();
    expect(fbWrap.hidden).toBe(false);
    expect(fbLabel.textContent).toContain('like');
  });

  it('#13: wires per-course usefulness widget with course code association, duplicate prevention, and failure retry', async () => {
    const coursesJs = fs.readFileSync(path.join(PORTAL_DIR, 'courses.js'), 'utf8');
    const storage = new Map<string, string>();
    const sandbox: Record<string, unknown> = {
      globalThis: {},
      window: { location: { protocol: 'https:' } },
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, String(v))
      },
      Object,
      Array,
      Map,
      Set,
      Number,
      String,
      Boolean,
      JSON,
      Promise,
      Error
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(coursesJs, sandbox, { filename: 'portal/courses.js' });
    const api = sandbox.AMAESPortalCourses as {
      initCourseUsefulnessWidget: (
        el: MiniEl,
        fetchImpl: (url: string, init?: Record<string, unknown>) => Promise<unknown>
      ) => { submitChoice: (choice: 'yes' | 'no') => Promise<void> | void };
    };

    const widget = new MiniEl('section');
    widget.setAttribute('data-course-code', 'ITE6202');
    const yesBtn = new MiniEl('button');
    yesBtn.setAttribute('data-useful-choice', 'yes');
    const noBtn = new MiniEl('button');
    noBtn.setAttribute('data-useful-choice', 'no');
    const statusEl = new MiniEl('p');
    statusEl.id = 'courseUsefulnessStatus';
    statusEl.className = 'course-usefulness-status';
    statusEl.hidden = true;
    widget.appendChild(yesBtn);
    widget.appendChild(noBtn);
    widget.appendChild(statusEl);

    let callCount = 0;
    let lastPayload = '';
    let failNext = true;
    const ctrl = api.initCourseUsefulnessWidget(widget, (_url, init) => {
      callCount += 1;
      lastPayload = String((init && init.body) || '');
      if (failNext) return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({ ok: false }) });
      return Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve({ ok: true, subjectCode: 'ITE6202', yes: 1, no: 0 }) });
    });

    // Failure leaves buttons enabled and does not mark recorded
    await ctrl.submitChoice('yes');
    expect(callCount).toBe(1);
    expect(lastPayload).toBe(JSON.stringify({ subjectCode: 'ITE6202', useful: true }));
    expect(yesBtn.disabled).toBe(false);
    expect(statusEl.classList.contains('is-err')).toBe(true);
    expect(storage.has('amaes_course_useful_v1')).toBe(false);

    // Retry succeeds -> records course in localStorage and blocks duplicates
    failNext = false;
    await ctrl.submitChoice('yes');
    expect(callCount).toBe(2);
    expect(yesBtn.disabled).toBe(true);
    expect(yesBtn.getAttribute('aria-pressed')).toBe('true');
    expect(statusEl.classList.contains('is-ok')).toBe(true);
    expect(statusEl.textContent).toContain('ITE6202');

    // Second submission for same course is ignored
    await ctrl.submitChoice('no');
    expect(callCount).toBe(2);

    // Re-visiting an already-rated course hides the floating bar immediately, while a different unrated course still shows it
    const ratedAgainWidget = new MiniEl('section');
    ratedAgainWidget.setAttribute('data-course-code', 'ITE6202');
    const rYes = new MiniEl('button'); rYes.setAttribute('data-useful-choice', 'yes');
    const rNo = new MiniEl('button'); rNo.setAttribute('data-useful-choice', 'no');
    ratedAgainWidget.appendChild(rYes); ratedAgainWidget.appendChild(rNo);
    api.initCourseUsefulnessWidget(ratedAgainWidget, () => Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) }));
    expect(ratedAgainWidget.hidden).toBe(true);

    const newCourseWidget = new MiniEl('section');
    newCourseWidget.setAttribute('data-course-code', 'ACTG6257');
    const nYes = new MiniEl('button'); nYes.setAttribute('data-useful-choice', 'yes');
    const nNo = new MiniEl('button'); nNo.setAttribute('data-useful-choice', 'no');
    newCourseWidget.appendChild(nYes); newCourseWidget.appendChild(nNo);
    api.initCourseUsefulnessWidget(newCourseWidget, () => Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) }));
    expect(newCourseWidget.hidden).toBe(false);

    // Verify landing page does NOT contain the per-course widget, while built course page DOES
    const indexHtml = fs.readFileSync(path.join(PORTAL_DIR, 'index.html'), 'utf8');
    expect(indexHtml).not.toContain('courseUsefulnessWidget');
  });

  it('shows first-visit browser storage notice and keeps persistent guest handles in localStorage across 24h expiry', () => {
    // 1. First visit shows storage notice; bots and mod page do not
    const botCtx = bootSiteJsForShareRate({ page: 'home', bot: true });
    expect(botCtx.body.querySelector('#amaesStorageNotice')).toBeNull();

    const modCtx = bootSiteJsForShareRate({ page: 'mod' });
    expect(modCtx.body.querySelector('#amaesStorageNotice')).toBeNull();

    const firstVisit = bootSiteJsForShareRate({ page: 'home' });
    const banner = firstVisit.body.querySelector('#amaesStorageNotice');
    expect(banner).not.toBeNull();
    const acceptBtn = banner!.querySelector('[data-storage-choice="local"]')!;
    acceptBtn.click();
    expect(firstVisit.storage.get('amaes_storage_consent_v1')).toBe('local');
    expect(firstVisit.body.querySelector('#amaesStorageNotice')).toBeNull();

    // Session-only choice clears persistent guest keys from localStorage
    const sessionVisit = bootSiteJsForShareRate({ page: 'home' });
    sessionVisit.storage.set('amaes_portal_guest_nick', 'SharpHawk-9792');
    sessionVisit.storage.set('amaes_portal_guest_token', 'tok-1234567890ab');
    const sessionBanner = sessionVisit.body.querySelector('#amaesStorageNotice')!;
    const sessionBtn = sessionBanner.querySelector('[data-storage-choice="session"]')!;
    sessionBtn.click();
    expect(sessionVisit.storage.get('amaes_storage_consent_v1')).toBe('session');
    expect(sessionVisit.storage.has('amaes_portal_guest_nick')).toBe(false);
    expect(sessionVisit.storage.has('amaes_portal_guest_token')).toBe(false);

    // 2. community.js preserves guest handle in localStorage even with DNT enabled and across session expiry
    const communityJs = fs.readFileSync(path.join(PORTAL_DIR, 'community.js'), 'utf8');
    const lsMap = new Map<string, string>();
    const ssMap = new Map<string, string>();
    const commSandbox: Record<string, unknown> = {
      globalThis: {},
      window: { location: { protocol: 'https:' }, addEventListener: () => {}, dispatchEvent: () => {} },
      navigator: { doNotTrack: '1', globalPrivacyControl: true },
      localStorage: {
        getItem: (k: string) => lsMap.get(k) ?? null,
        setItem: (k: string, v: string) => lsMap.set(k, String(v)),
        removeItem: (k: string) => lsMap.delete(k)
      },
      sessionStorage: {
        getItem: (k: string) => ssMap.get(k) ?? null,
        setItem: (k: string, v: string) => ssMap.set(k, String(v)),
        removeItem: (k: string) => ssMap.delete(k)
      },
      Object,
      Array,
      Map,
      Set,
      Date,
      Number,
      String,
      Boolean,
      Math,
      JSON,
      Promise,
      RegExp,
      Error
    };
    commSandbox.globalThis = commSandbox;
    vm.runInNewContext(communityJs, commSandbox, { filename: 'portal/community.js' });
    const commApi = commSandbox.AMAESCommunity as {
      shouldPersistGuestLocal: () => boolean;
      persistDraftGuestIdentity: (nick: string, persistLocal?: boolean) => void;
      getSavedGuestIdentity: () => { guestToken: string; nickname: string; locked: boolean };
      clearGuestSession: (opts?: { preserveIdentity?: boolean }) => void;
      applyStorageConsentMode: (mode: string) => void;
    };

    expect(commApi.shouldPersistGuestLocal()).toBe(true);
    commApi.persistDraftGuestIdentity('SharpHawk-9792');
    expect(lsMap.get('amaes_portal_guest_nick')).toBe('SharpHawk-9792');
    expect(Boolean(lsMap.get('amaes_portal_guest_token'))).toBe(true);

    // Expiring session preserves guest identity so name does not randomize
    lsMap.set('amaes_portal_guest_session', 'expired-session-tok');
    commApi.clearGuestSession();
    expect(lsMap.has('amaes_portal_guest_session')).toBe(false);
    expect(commApi.getSavedGuestIdentity().nickname).toBe('SharpHawk-9792');

    // Switching to session-only removes localStorage guest keys
    lsMap.set('amaes_storage_consent_v1', 'session');
    commApi.applyStorageConsentMode('session');
    expect(commApi.shouldPersistGuestLocal()).toBe(false);
    expect(lsMap.has('amaes_portal_guest_nick')).toBe(false);
  });
});
