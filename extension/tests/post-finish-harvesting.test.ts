import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

const EXT_DIR = path.resolve(import.meta.dirname, '..');
const SRC_DIR = path.join(EXT_DIR, 'toolkit-src');

function readSrc(rel: string): string {
  return fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
}

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
}

interface MockObserverRecord {
  callback: (mutations: Array<{ addedNodes: unknown[] }>) => void;
  target: unknown;
  disconnected: boolean;
}

interface HarnessOptions {
  url: string;
  bodyHtml?: string;
  title?: string;
  bodyClass?: string;
  useGm?: boolean;
  localStorageSeed?: Record<string, string>;
  sessionStorageSeed?: Record<string, string>;
  remoteConfig?: Record<string, unknown>;
  fetchHandler?: (url: string, init?: RequestInit) => Promise<Response | Record<string, unknown>>;
  gmHandler?: (opts: {
    method?: string;
    url: string;
    headers?: Record<string, string>;
    data?: string;
    onload?: (res: { status: number; statusText: string; responseText: string }) => void;
    onerror?: (err: { error?: string; statusText?: string }) => void;
    ontimeout?: () => void;
  }) => void;
}

function createToolkitHarness(opts: HarnessOptions) {
  const html = `<!DOCTYPE html><html><head><title>${opts.title || 'AMAES Quiz'}</title></head><body class="${opts.bodyClass || ''}">${opts.bodyHtml || ''}</body></html>`;
  const { window: domWindow, document: domDocument } = parseHTML(html);

  if (domWindow.Element && !('innerText' in domWindow.Element.prototype)) {
    Object.defineProperty(domWindow.Element.prototype, 'innerText', {
      get() {
        return this.textContent || '';
      },
      set(v: string) {
        this.textContent = v;
      },
      configurable: true,
    });
  }
  if (domWindow.HTMLOptionElement && !('text' in domWindow.HTMLOptionElement.prototype)) {
    Object.defineProperty(domWindow.HTMLOptionElement.prototype, 'text', {
      get() {
        return this.textContent || '';
      },
      set(v: string) {
        this.textContent = v;
      },
      configurable: true,
    });
  }
  if (domWindow.HTMLInputElement) {
    const checkedOverride = new WeakMap<object, boolean>();
    Object.defineProperty(domWindow.HTMLInputElement.prototype, 'checked', {
      get() {
        if (checkedOverride.has(this)) return checkedOverride.get(this)!;
        return this.hasAttribute('checked');
      },
      set(v: boolean) {
        const bool = Boolean(v);
        checkedOverride.set(this, bool);
        if (bool) this.setAttribute('checked', '');
        else this.removeAttribute('checked');
      },
      configurable: true,
    });
  }
  if (domWindow.HTMLSelectElement) {
    const selectedIndexOverride = new WeakMap<object, number>();
    Object.defineProperty(domWindow.HTMLSelectElement.prototype, 'selectedIndex', {
      get() {
        if (selectedIndexOverride.has(this)) return selectedIndexOverride.get(this)!;
        const optsList = Array.from(this.querySelectorAll('option')) as Element[];
        const idx = optsList.findIndex((o) => o.hasAttribute('selected'));
        if (idx >= 0) return idx;
        return optsList.length > 0 ? 0 : -1;
      },
      set(v: number) {
        selectedIndexOverride.set(this, Number(v));
      },
      configurable: true,
    });
  }

  const localStorage = makeMemoryStorage();
  localStorage.setItem('amaes_terms_acknowledged', 'true');
  localStorage.setItem('amaes_ge6301_unblock_v1', '1');
  if (opts.localStorageSeed) {
    for (const [k, v] of Object.entries(opts.localStorageSeed)) {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    }
  }

  const sessionStorage = makeMemoryStorage();
  if (opts.sessionStorageSeed) {
    for (const [k, v] of Object.entries(opts.sessionStorageSeed)) {
      sessionStorage.setItem(k, v);
    }
  }

  const gmStore = new Map<string, unknown>();
  const urlObj = new URL(opts.url);
  const windowListeners: Record<string, Array<(ev?: unknown) => void>> = {};
  const docListeners: Record<string, Array<(ev?: unknown) => void>> = {};
  const observers: MockObserverRecord[] = [];
  const toasts: Array<{ msg: string; duration?: number }> = [];
  const logs: string[] = [];
  const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
  const gmCalls: Array<{ url: string; method?: string; data?: string; headers?: Record<string, string> }> = [];
  const copiedTexts: string[] = [];
  let hiddenFlag = false;

  Object.defineProperty(domDocument, 'hidden', {
    get: () => hiddenFlag,
    set: (v: boolean) => {
      hiddenFlag = Boolean(v);
    },
    configurable: true,
  });

  const origDocAddEvent = domDocument.addEventListener.bind(domDocument);
  domDocument.addEventListener = (type: string, fn: (ev?: unknown) => void, ...rest: unknown[]) => {
    if (!docListeners[type]) docListeners[type] = [];
    docListeners[type].push(fn);
    return origDocAddEvent(type, fn as EventListener, ...(rest as [boolean?]));
  };

  const windowObj = {
    location: {
      href: urlObj.href,
      origin: urlObj.origin,
      hostname: urlObj.hostname,
      pathname: urlObj.pathname,
      search: urlObj.search,
      hash: urlObj.hash,
    },
    innerWidth: 1280,
    addEventListener: (type: string, fn: (ev?: unknown) => void) => {
      if (!windowListeners[type]) windowListeners[type] = [];
      windowListeners[type].push(fn);
    },
    removeEventListener: () => {},
    dispatchEvent: () => true,
    open: () => null,
  };

  class MockMutationObserver {
    record: MockObserverRecord;
    constructor(cb: (mutations: Array<{ addedNodes: unknown[] }>) => void) {
      this.record = { callback: cb, target: null, disconnected: false };
      observers.push(this.record);
    }
    observe(target: unknown) {
      this.record.target = target;
      this.record.disconnected = false;
    }
    disconnect() {
      this.record.disconnected = true;
    }
  }

  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    fetchCalls.push({ url: String(url), init });
    if (opts.fetchHandler) {
      return opts.fetchHandler(String(url), init);
    }
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({ success: true, stored: 'd1', count: 1 }),
      text: async () => JSON.stringify({ success: true, stored: 'd1', count: 1 }),
    };
  });

  const gmXmlhttpRequestMock =
    opts.useGm === false
      ? undefined
      : vi.fn((reqOpts: Parameters<NonNullable<HarnessOptions['gmHandler']>>[0]) => {
          gmCalls.push({
            url: reqOpts.url,
            method: reqOpts.method,
            data: reqOpts.data,
            headers: reqOpts.headers,
          });
          if (opts.gmHandler) {
            opts.gmHandler(reqOpts);
            return;
          }
          reqOpts.onload?.({
            status: 200,
            statusText: 'OK',
            responseText: JSON.stringify({ success: true, stored: 'd1', count: 1 }),
          });
        });

  const exportsObj: Record<string, unknown> = {};

  const sandbox: Record<string, unknown> = {
    window: windowObj,
    document: domDocument,
    localStorage,
    sessionStorage,
    URL,
    URLSearchParams,
    AbortController,
    TextEncoder,
    TextDecoder,
    Event: domWindow.Event,
    MouseEvent: domWindow.MouseEvent,
    CustomEvent: class {
      type: string;
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    HTMLInputElement: domWindow.HTMLInputElement,
    HTMLSelectElement: domWindow.HTMLSelectElement,
    HTMLOptionElement: domWindow.HTMLOptionElement,
    MutationObserver: MockMutationObserver,
    DOMParser: class {
      parseFromString(str: string) {
        const parsed = parseHTML(`<!DOCTYPE html><html><body>${str || ''}</body></html>`).document;
        if (parsed.defaultView?.Element && !('innerText' in parsed.defaultView.Element.prototype)) {
          Object.defineProperty(parsed.defaultView.Element.prototype, 'innerText', {
            get() {
              return this.textContent || '';
            },
            set(v: string) {
              this.textContent = v;
            },
            configurable: true,
          });
        }
        return parsed;
      }
    },
    navigator: {
      clipboard: {
        writeText: async (txt: string) => {
          copiedTexts.push(txt);
        },
      },
    },
    crypto: globalThis.crypto,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    fetch: fetchMock,
    GM_getValue: (k: string, d?: unknown) => (gmStore.has(k) ? gmStore.get(k) : d),
    GM_setValue: (k: string, v: unknown) => {
      gmStore.set(k, v);
    },
    GM_deleteValue: (k: string) => {
      gmStore.delete(k);
    },
    GM_xmlhttpRequest: gmXmlhttpRequestMock,
    globalThis: undefined as unknown,
    __AMAES_REMOTE_CONFIG__: opts.remoteConfig,
    __exports: exportsObj,
    // Default UI / external helper fallbacks (shadowed if defined in loaded modules)
    ICONS: {
      zap: '',
      xCircle: '',
      checkCircle: '',
      target: '',
      external: '',
      lightbulb: '',
      rotateCcw: '',
      copy: '',
      check: '',
      gemini: '',
      lock: '',
      alertTriangle: '',
      help: '',
      upload: '',
      shieldCheck: '',
      github: '',
    },
    copyToClipboard: async (txt: string) => {
      copiedTexts.push(txt);
      return true;
    },
    communityRelayUrl: 'https://relay.example.workers.dev',
    DEFAULT_COMMUNITY_RELAY_URL: 'https://relay.example.workers.dev',
    autoHighlightQuiz: false,
    autoCopyQuizForAI: false,
    autoQuizMode: false,
    fastQuizMode: true,
    autoPickQuiz: false,
    autoNextVerified: false,
    autoPickStudyGuideFallback: false,
    autoNextQuiz: false,
    adaptiveProbeQuiz: false,
    adaptiveProbeBudget: 2,
    isWaitingForUserAnswer: false,
    autoSubmitQuiz: false,
    autoSubmitDelay: 10,
    autoMarkDoneOn100: false,
    autoNextTimer: null,
    pageLoadSolverTimer: null,
    summaryAutoSubmitTimer: null,
    smartSkipQuiz: true,
    autoCloudSync: false,
    autoScrapeAmauoed: false,
    autoHarvestGrades: false,
    aiPromptHint: true,
    copyIncludeConfidence: true,
    showInQuestionAiBtns: false,
    enableKeyboardShortcuts: false,
    autoCommunityShare: true,
    autoMinimizeQuiz: false,
    enableAudioAlerts: false,
    GEMINI_TIMEOUT_MS: 8000,
    showToast: (msg: string, duration?: number) => {
      toasts.push({ msg, duration });
    },
    playToolkitSound: () => {},
    escapeHtml: (s: string) => String(s || ''),
    getAnonymousContributorId: () => 'anon-contrib-test-001',
    getAnonInstallId: () => 'anon-install-test-001',
    isFeatureDisabledByAdmin: () => false,
    applyRemoteStyleOverrides: () => {},
    noteContributorActivity: async () => {},
    updateAiAssistantUI: () => {},
    syncAutoQuizUI: () => {},
    createPanel: () => {},
    showWelcomeOnboardingModal: () => {},
    injectTopNavUpdateNotification: () => {},
    injectDashboardCourseBadges: () => {},
    injectCourseConfidenceCard: () => {},
    injectCourseReviewabilityNotice: () => {},
    checkPendingUpdateInstallation: () => {},
    setupPendingUpdateFocusListener: () => {},
    checkForScriptUpdates: () => {},
    startCapabilityTips: () => {},
    setupQuizKeyboardShortcuts: () => {},
    injectQuizBottomNavigation: () => {},
    decorateNativeActivityNavigation: () => {},
    setupAutoViewBadges: () => {},
    scanAndAutoMark100PercentQuizzesOnCoursePage: () => {},
    triggerManualCompletionOnPage: () => {},
    autoCloseCourseIndexDrawer: () => {},
    handleAccountSwitcherNavigation: async () => {},
    isUserLoggedIn: () => true,
    completeAccountSwitcherLoginCapture: async () => {},
    completeAccountSwitcherReturn: async () => false,
    setupAccountSwitcherLoginCapture: async () => {},
    setupQuizAnswerListeners: () => {},
    injectQuizFloatingHUD: () => {},
    handleQuizSummaryAutoSubmit: () => {},
    getAvailableAiKey: () => null,
    getAvailableGeminiKey: () => null,
    handleGeminiQuestionInference: async () => {},
    stopAutomaticAiInference: () => {},
    loadJennysonlineAnswersForCourse: async () => [],
    autoFetchCloudAnswersIfMissing: async () => {},
    syncRecentFromRelay: async () => ({ count: 0 }),
    ensureCourseReviewabilityStatus: async () => {},
    sendPassiveTelemetryPulse: () => {},
    recordSessionQuizCompleted: () => {},
    detectAndReportQuestionAnomaly: () => {},
    reportCourseReviewRestriction: () => {},
    showBugReportModal: () => {},
    getCachedAiAnswer: () => null,
    matchAiAnswerToChoice: () => null,
    setQuestionAiTag: () => {},
    setQuestionStudyGuideTag: () => {},
    updateQuestionAiDrawerState: () => {},
    renderNewQuestionFocusBanner: () => {},
    updateNextButtonIndicator: () => {},
    injectQuestionCopyButtons: () => {},
    injectQuestionTopToolbars: () => {},
    getCourseQuizzesList: () => [],
    parseQuizLandingData: () => null,
  };
  sandbox.globalThis = sandbox;

  const configSrc = readSrc('core/config.js').replace(/^\s*\(function\s*\(\)\s*\{\s*'use strict';/, '');
  const detectorSrc = readSrc('moodle/detector.js');
  const studyGuidesSrc = readSrc('sync/study-guides.js');
  const diagSrc = readSrc('dev/diagnostics.js');
  const solverSrc = readSrc('quiz/solver.js');
  const harvesterSrc = readSrc('sync/harvester.js');
  const promptsSrc = readSrc('ai/prompts.js');
  const initSrc = readSrc('init.js')
    .replace(/if\s*\(\s*document\.readyState\s*===\s*'loading'\s*\)\s*\{[\s\S]*?\}\s*\}\)\(\);\s*$/, '');

  const combined = `
(function(__exports) {
  'use strict';
  ${configSrc}
  ${detectorSrc}
  ${studyGuidesSrc}
  ${diagSrc}
  ${solverSrc}
  ${harvesterSrc}
  ${promptsSrc}
  ${initSrc}

  const origSetLog = typeof setLog === 'function' ? setLog : null;
  function _captureLog(msg) {
    if (msg) __exports._logs.push(String(msg));
    if (origSetLog) return origSetLog.apply(this, arguments);
  }
  __exports._logs = [];
  __exports.initializeToolkit = initializeToolkit;
  __exports.setupQuizAutomation = setupQuizAutomation;
  __exports.verifyClientCompatibility = verifyClientCompatibility;
  __exports.showCompatibilityBlock = showCompatibilityBlock;
  __exports.detectCourseInfo = detectCourseInfo;
  __exports.cleanDOMToAI = cleanDOMToAI;
  __exports.getQuizStorageId = getQuizStorageId;
  __exports.getAttemptEvidenceKey = getAttemptEvidenceKey;
  __exports.recordAttemptAnswerEvidence = recordAttemptAnswerEvidence;
  __exports.syncCurrentPageSelectionsToEvidence = syncCurrentPageSelectionsToEvidence;
  __exports.promoteAttemptEvidenceFromScore = promoteAttemptEvidenceFromScore;
  __exports.setupBreadcrumbListeners = setupBreadcrumbListeners;
  __exports.mergeAnswersIntoCache = mergeAnswersIntoCache;
  __exports.getCachedAnswers = getCachedAnswers;
  __exports.setCachedAnswers = setCachedAnswers;
  __exports.parseMoodleQuestionGrade = parseMoodleQuestionGrade;
  __exports.hasChoiceCheckmark = hasChoiceCheckmark;
  __exports.hasChoiceCross = hasChoiceCross;
  __exports.evaluateReviewPageReviewability = evaluateReviewPageReviewability;
  __exports.harvestFromReviewDOM = harvestFromReviewDOM;
  __exports.harvestReviewAnswers = harvestReviewAnswers;
  __exports.queueCommunityContribution = queueCommunityContribution;
  __exports.flushCommunityContributions = flushCommunityContributions;
  __exports.dispatchCommunityContribution = dispatchCommunityContribution;
  __exports.harvestQuizzesFromGradesDoc = harvestQuizzesFromGradesDoc;
  __exports.batchHarvestCourseReviews = batchHarvestCourseReviews;
  __exports.injectReviewQuestionMarkers = injectReviewQuestionMarkers;
  __exports.getReviewQuestionStateSignature = getReviewQuestionStateSignature;
  __exports.handleQuizReviewPageLoad = handleQuizReviewPageLoad;
  __exports.highlightQuizAnswers = highlightQuizAnswers;
  __exports.showCommunityContributionModal = showCommunityContributionModal;
  __exports.getState = () => ({
    shouldStop: typeof shouldStop !== 'undefined' ? shouldStop : false,
    autoQuizMode: typeof autoQuizMode !== 'undefined' ? autoQuizMode : false,
  });
  __exports.setAutoQuizMode = (val) => {
    autoQuizMode = Boolean(val);
  };
})(__exports);
`;

  vm.createContext(sandbox);
  vm.runInContext(combined, sandbox, { filename: 'toolkit-combined.js' });

  return {
    exports: exportsObj as Record<string, (...args: unknown[]) => unknown>,
    window: windowObj,
    document: domDocument,
    localStorage,
    sessionStorage,
    fetchCalls,
    gmCalls,
    copiedTexts,
    toasts,
    logs,
    observers,
    windowListeners,
    docListeners,
    setHidden(v: boolean) {
      hiddenFlag = v;
    },
    fireWindowEvent(type: string) {
      (windowListeners[type] || []).forEach((fn) => fn({ type }));
    },
    fireDocumentEvent(type: string) {
      (docListeners[type] || []).forEach((fn) => fn({ type }));
    },
  };
}

function getCommunitySharePosts(
  calls: Array<{ url: string; method?: string; data?: string }>,
) {
  return calls.filter(
    (c) =>
      c.method === 'POST' &&
      (c.url === 'https://relay.example.workers.dev' || c.url === 'https://relay.example.workers.dev/'),
  );
}

function buildReviewQuestionHtml(opts: {
  id?: string;
  qText?: string;
  gradeText?: string;
  queClass?: string;
  rightAnswerHtml?: string;
  choicesHtml: string;
}) {
  return `
    <div class="que multichoice ${opts.queClass || ''}" id="${opts.id || 'question-1'}">
      <div class="info">
        <div class="grade">${opts.gradeText || 'Mark 1.00 out of 1.00'}</div>
      </div>
      <div class="content">
        <div class="formulation">
          <div class="qtext">${opts.qText || 'What is the capital of France?'}</div>
          <div class="answer">${opts.choicesHtml}</div>
        </div>
        ${opts.rightAnswerHtml ? `<div class="outcome clearfix"><div class="feedback"><div class="rightanswer">${opts.rightAnswerHtml}</div></div></div>` : ''}
      </div>
    </div>
  `;
}

describe('Post-finish quiz answer harvesting acceptance and regression tests', () => {
  // 1. Non-blocking init + immediate review dispatch + compatibility block halt
  describe('1. Non-blocking init and immediate review dispatch', () => {
    it('runs review harvest and dispatches immediately without blocking on /version or waiting 1200ms', async () => {
      let resolveVersionFetch!: (v: Record<string, unknown>) => void;
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=7001&cmid=401',
        title: 'CS6204 Quiz 1 Review',
        bodyHtml: `
          <div class="page-header-headings"><h1>CS6204 Computer Architecture</h1></div>
          <div id="region-main">
            ${buildReviewQuestionHtml({
              qText: 'Which unit executes arithmetic operations?',
              gradeText: 'Mark 1.00 out of 1.00',
              queClass: 'correct',
              rightAnswerHtml: 'The correct answer is: ALU',
              choicesHtml: `
                <div class="r0 correct"><input type="radio" checked><label>a. ALU</label></div>
                <div class="r1"><input type="radio"><label>b. Cache</label></div>
              `,
            })}
          </div>
        `,
        remoteConfig: { minimumVersion: '0.1.0', latestVersion: '0.1.9' },
        fetchHandler: (url) => {
          if (url.includes('/version')) {
            return new Promise((resolve) => {
              resolveVersionFetch = resolve;
            });
          }
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ success: true }),
            text: async () => '{}',
          });
        },
      });

      const initPromise = harness.exports.initializeToolkit() as Promise<void>;
      await new Promise((r) => setTimeout(r, 40));

      // Dispatch must have already happened via GM_xmlhttpRequest WITHOUT waiting for /version or 1200ms
      const relayPosts = harness.gmCalls.filter((c) => c.method === 'POST' && c.url.includes('relay'));
      expect(relayPosts).toHaveLength(1);
      const body = JSON.parse(relayPosts[0].data || '{}');
      expect(body.subjectCode).toBe('CS6204');
      expect(body.source).toBe('review_screen');
      expect(body.questions[0].answer).toBe('ALU');
      expect(String(body.contributionId).length).toBeLessThanOrEqual(96);

      // Resolve pending /version fetch cleanly
      resolveVersionFetch?.({
        ok: true,
        status: 200,
        json: async () => ({ minimumVersion: '0.1.0', latestVersion: '0.1.9' }),
      });
      await initPromise;
    });

    it('halts active automation and disconnects quiz MutationObserver when showCompatibilityBlock triggers', async () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=7002&cmid=402',
        title: 'CS6204 Quiz 1',
        bodyHtml: '<div id="amaes-panel"></div><div id="region-main"><div class="que multichoice"><div class="qtext">Q1</div></div></div>',
      });

      harness.exports.setAutoQuizMode(true);
      harness.exports.setupQuizAutomation();
      const quizObservers = harness.observers.filter((o) => !o.disconnected);
      expect(quizObservers.length).toBeGreaterThan(0);

      harness.exports.showCompatibilityBlock('version', '9.9.9');
      const state = (harness.exports.getState as () => { shouldStop: boolean; autoQuizMode: boolean })();
      expect(state.shouldStop).toBe(true);
      expect(state.autoQuizMode).toBe(false);
      expect(harness.document.getElementById('amaes-compat-banner')).not.toBeNull();
      expect(harness.observers.every((o) => o.disconnected)).toBe(true);
    });
  });

  // 2. Durable outbox, opt-out enforcement, keepalive threshold & structured errors
  describe('2. Durable outbox, opt-out enforcement, keepalive, and error handling', () => {
    it('persists failed relay submission in durable outbox and replays on next toolkit init', async () => {
      let shouldFailRelay = true;
      const bodyHtml = `
        <div class="page-header-headings"><h1>IT6203 Web Systems</h1></div>
        <div id="region-main">
          ${buildReviewQuestionHtml({
            qText: 'Which protocol secures HTTP?',
            gradeText: 'Mark 1.00 out of 1.00',
            queClass: 'correct',
            rightAnswerHtml: 'The correct answer is: TLS',
            choicesHtml: '<div class="r0 correct"><input type="radio" checked><label>TLS</label></div>',
          })}
        </div>
      `;

      const h1 = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8100&cmid=501',
        bodyHtml,
        gmHandler: (req) => {
          if (shouldFailRelay) {
            req.onload?.({ status: 500, statusText: 'Server Error', responseText: JSON.stringify({ error: 'D1 transient' }) });
          } else {
            req.onload?.({ status: 200, statusText: 'OK', responseText: JSON.stringify({ success: true, stored: 'd1', count: 1 }) });
          }
        },
      });

      h1.exports.handleQuizReviewPageLoad();
      await new Promise((r) => setTimeout(r, 30));

      const outboxRaw = h1.localStorage.getItem('amaes_pending_relay_outbox_v1');
      expect(outboxRaw).toBeTruthy();
      const outbox = JSON.parse(outboxRaw!);
      expect(Array.isArray(outbox) && outbox.length).toBeGreaterThan(0);

      // Simulate next navigation / reload where relay recovers
      shouldFailRelay = false;
      const seed: Record<string, string> = {};
      for (let i = 0; i < h1.localStorage.length; i++) {
        const k = h1.localStorage.key(i)!;
        seed[k] = h1.localStorage.getItem(k)!;
      }

      const h2 = createToolkitHarness({
        url: 'https://semestral.amaes.com/my/',
        bodyHtml: '<div id="region-main">Dashboard</div>',
        localStorageSeed: seed,
        gmHandler: (req) => {
          req.onload?.({ status: 200, statusText: 'OK', responseText: JSON.stringify({ success: true, stored: 'd1', count: 1 }) });
        },
      });

      await (h2.exports.initializeToolkit() as Promise<void>);
      await new Promise((r) => setTimeout(r, 30));

      const replayPosts = h2.gmCalls.filter((c) => c.method === 'POST' && c.url.includes('relay'));
      expect(replayPosts.length).toBeGreaterThanOrEqual(1);
      const outboxAfter = JSON.parse(h2.localStorage.getItem('amaes_pending_relay_outbox_v1') || '[]');
      expect(outboxAfter).toEqual([]);
    });

    it('enforces amaes_auto_community_share=false opt-out across review, 100%, grades, batch, direct queue, and outbox replay', async () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8200&cmid=502',
        localStorageSeed: {
          amaes_auto_community_share: 'false',
          amaes_pending_relay_outbox_v1: JSON.stringify([
            {
              id: 'stale-outbox-1',
              subCode: 'IT6203',
              questions: [{ qRaw: 'Cached Q', ansRaw: 'Cached A', verified: true }],
              options: {
                source: 'review_screen',
                evidenceType: 'moodle_review',
              },
              createdAt: Date.now(),
              attempts: 0,
              lastAttemptAt: 0,
            },
          ]),
        },
        sessionStorageSeed: {
          amaes_attempt_evidence_8200: JSON.stringify([
            { qRaw: 'Q 100', ansRaw: 'A 100', verified: false },
          ]),
        },
        bodyHtml: `
          <div class="page-header-headings"><h1>IT6203 Web Systems</h1></div>
          <div id="region-main">
            ${buildReviewQuestionHtml({
              qText: 'What port does HTTPS use?',
              gradeText: 'Mark 1.00 out of 1.00',
              queClass: 'correct',
              rightAnswerHtml: 'The correct answer is: 443',
              choicesHtml: '<div class="r0 correct"><input type="radio" checked><label>443</label></div>',
            })}
          </div>
        `,
      });

      await (harness.exports.initializeToolkit() as Promise<void>);
      harness.exports.handleQuizReviewPageLoad();
      harness.exports.queueCommunityContribution('IT6203', [{ qRaw: 'Direct Q', ansRaw: 'Direct A', verified: true }], {
        source: 'review_screen',
      });
      await (harness.exports.flushCommunityContributions('IT6203', { source: 'review_screen' }) as Promise<unknown>);

      // Local cache still saves review answers even when community share is off
      const cached = harness.exports.getCachedAnswers('IT6203') as Array<{ ansRaw: string }>;
      expect(cached.some((x) => x.ansRaw === '443')).toBe(true);

      // Zero community relay POSTs
      const relayPosts = harness.gmCalls.filter((c) => c.method === 'POST' && c.url.includes('relay'));
      expect(relayPosts).toHaveLength(0);

      // Also check 100% score view page opt-out
      const viewHarness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/view.php?id=502',
        localStorageSeed: { amaes_auto_community_share: 'false' },
        sessionStorageSeed: {
          amaes_current_attempt_502: '8201',
          amaes_attempt_evidence_8201: JSON.stringify([{ qRaw: 'Q 100', ansRaw: 'A 100' }]),
        },
        bodyHtml: `
          <div class="page-header-headings"><h1>IT6203 Web Systems</h1></div>
          <table class="generaltable quizattemptsummary">
            <tr><th>State</th><th>Marks / 10.00</th><th>Grade / 100.00</th></tr>
            <tr><td>Finished</td><td>10.00</td><td>100.00</td></tr>
          </table>
        `,
      });
      viewHarness.exports.promoteAttemptEvidenceFromScore();
      await new Promise((r) => setTimeout(r, 30));
      expect((viewHarness.exports.getCachedAnswers('IT6203') as Array<{ ansRaw: string }>).some((x) => x.ansRaw === 'A 100')).toBe(true);
      expect(viewHarness.gmCalls.filter((c) => c.method === 'POST' && c.url.includes('relay'))).toHaveLength(0);
    });

    it('uses fetch keepalive=true only under 60KB on pagehide flush when GM_xmlhttpRequest is absent', async () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8300&cmid=503',
        useGm: false,
        bodyHtml: '<div class="page-header-headings"><h1>CS6204</h1></div>',
      });

      // Small payload (< 60 KB) queued in pending batch -> flushed on pagehide with keepalive: true
      harness.exports.queueCommunityContribution(
        'CS6204',
        [{ qRaw: 'Small question?', ansRaw: 'Small answer', verified: true }],
        { source: 'review_screen', evidenceType: 'moodle_review' },
      );
      harness.fireWindowEvent('pagehide');
      await new Promise((r) => setTimeout(r, 20));

      const smallPost = harness.fetchCalls.find((c) => c.init?.method === 'POST' && c.url.includes('relay'));
      expect(smallPost).toBeDefined();
      expect(smallPost?.init?.keepalive).toBe(true);

      // Large payload (> 60 KB) -> must NOT set keepalive: true
      const bigText = 'X'.repeat(65 * 1024);
      const harnessBig = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8301&cmid=503',
        useGm: false,
        bodyHtml: '<div class="page-header-headings"><h1>CS6204</h1></div>',
      });
      harnessBig.exports.queueCommunityContribution(
        'CS6204',
        [{ qRaw: bigText, ansRaw: 'Big answer', verified: true }],
        { source: 'review_screen', evidenceType: 'moodle_review' },
      );
      harnessBig.fireWindowEvent('pagehide');
      await new Promise((r) => setTimeout(r, 20));

      const bigPost = harnessBig.fetchCalls.find((c) => c.init?.method === 'POST' && c.url.includes('relay'));
      expect(bigPost).toBeDefined();
      expect(bigPost?.init?.keepalive).not.toBe(true);
    });

    it('handles 403 restricted, 400 non-retryable, and 426 update errors cleanly in dispatchCommunityContribution', async () => {
      // 403 course_reviewability_restricted -> drops outbox & caches restricted status
      const h403 = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8400&cmid=504',
        bodyHtml: `
          <div class="page-header-headings"><h1>GE6106 STS</h1></div>
          <div id="region-main">
            ${buildReviewQuestionHtml({
              qText: 'Sample restricted question',
              gradeText: 'Mark 1.00 out of 1.00',
              queClass: 'correct',
              rightAnswerHtml: 'The correct answer is: Sample',
              choicesHtml: '<div class="r0 correct"><input type="radio" checked><label>Sample</label></div>',
            })}
          </div>
        `,
        gmHandler: (req) => {
          req.onload?.({
            status: 403,
            statusText: 'Forbidden',
            responseText: JSON.stringify({ code: 'course_reviewability_restricted', error: 'Restricted' }),
          });
        },
      });
      h403.exports.handleQuizReviewPageLoad();
      await new Promise((r) => setTimeout(r, 30));
      expect(JSON.parse(h403.localStorage.getItem('amaes_pending_relay_outbox_v1') || '[]')).toEqual([]);
      expect(h403.localStorage.getItem('amaes_course_reviewability_GE6106')).toContain('restricted');

      // 400 malformed -> drops outbox so it never retries forever
      const h400 = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8401&cmid=504',
        bodyHtml: `
          <div class="page-header-headings"><h1>IT6203 Web</h1></div>
          <div id="region-main">
            ${buildReviewQuestionHtml({
              qText: 'Sample bad payload question',
              gradeText: 'Mark 1.00 out of 1.00',
              queClass: 'correct',
              rightAnswerHtml: 'The correct answer is: Sample',
              choicesHtml: '<div class="r0 correct"><input type="radio" checked><label>Sample</label></div>',
            })}
          </div>
        `,
        gmHandler: (req) => {
          req.onload?.({
            status: 400,
            statusText: 'Bad Request',
            responseText: JSON.stringify({ error: 'No verified answers found in payload' }),
          });
        },
      });
      h400.exports.handleQuizReviewPageLoad();
      await new Promise((r) => setTimeout(r, 30));
      expect(JSON.parse(h400.localStorage.getItem('amaes_pending_relay_outbox_v1') || '[]')).toEqual([]);

      // 426 upgrade required -> notifies user with minimumVersion
      const h426 = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8402&cmid=504',
        bodyHtml: '<div class="page-header-headings"><h1>IT6203 Web</h1></div>',
        gmHandler: (req) => {
          req.onload?.({
            status: 426,
            statusText: 'Upgrade Required',
            responseText: JSON.stringify({ error: 'Client update required', minimumVersion: '2.0.0' }),
          });
        },
      });
      await expect(
        h426.exports.dispatchCommunityContribution('IT6203', [{ qRaw: 'Q', ansRaw: 'A', verified: true }], { source: 'review_screen' }),
      ).rejects.toThrow();
      const toastContainerText = h426.document.getElementById('amaes-toast-notification')?.textContent || '';
      const combinedToastText = `${h426.toasts.map((t) => t.msg).join(' ')} ${toastContainerText}`;
      expect(combinedToastText).toContain('2.0.0');

      // Also verify dispatchCommunityContribution preserves answers and isMultiChoice on multi-choice questions
      const hMulti = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8403&cmid=504',
        bodyHtml: '<div class="page-header-headings"><h1>IT6203 Web</h1></div>',
      });
      await hMulti.exports.dispatchCommunityContribution(
        'IT6203',
        [
          {
            qRaw: 'Select all valid protocols',
            ansRaw: 'HTTPS, TLS',
            answers: ['HTTPS', 'TLS'],
            isMultiChoice: true,
            verified: true,
          },
        ],
        { source: 'review_screen', evidenceType: 'moodle_review' },
      );
      const multiPosts = getCommunitySharePosts(hMulti.gmCalls);
      expect(multiPosts).toHaveLength(1);
      const multiBody = JSON.parse(multiPosts[0].data || '{}');
      expect(multiBody.questions[0].isMultiChoice).toBe(true);
      expect(multiBody.questions[0].answers).toEqual(['HTTPS', 'TLS']);
    });
  });

  // 3. 100% score promotion, mergeAnswersIntoCache delta-only, quizattemptsummary & attempt bridging
  describe('3. 100% score promotion, delta-only merge, date-slash immunity, and attempt bridging', () => {
    it('dispatches only 100% promoted answers immediately without mergeAnswersIntoCache overwriting with existing cache', async () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/view.php?id=601',
        localStorageSeed: {
          amaes_amauoed_cache_CS6204: JSON.stringify([
            {
              qRaw: 'Old pre-existing cloud question',
              qNorm: 'old pre existing cloud question',
              ansRaw: 'Old Answer',
              ansNorm: 'old answer',
              verified: true,
              source: 'Cloud-Verified',
            },
            {
              qRaw: 'Jenny suggestion question',
              qNorm: 'jenny suggestion question',
              ansRaw: 'Jenny Answer',
              ansNorm: 'jenny answer',
              verified: false,
              source: 'jennysonline',
            },
          ]),
        },
        sessionStorageSeed: {
          amaes_current_attempt_601: '9101',
          amaes_attempt_evidence_9101: JSON.stringify([
            { qRaw: 'Fresh 100% question', ansRaw: 'Fresh 100% Answer', choices: ['Fresh 100% Answer', 'Wrong'] },
          ]),
        },
        bodyHtml: `
          <div class="page-header-headings"><h1>CS6204 Computer Architecture</h1></div>
          <table class="generaltable">
            <tr><th>Date</th></tr>
            <tr><td>Submitted 12/15/2026</td></tr>
          </table>
          <table class="generaltable quizattemptsummary">
            <tr><th>Attempt</th><th>State</th><th>Marks</th><th>Grade / 100.00</th><th>Review</th></tr>
            <tr><td>1</td><td>Finished</td><td>10.00</td><td>100.00</td><td>Not permitted</td></tr>
          </table>
        `,
      });

      harness.exports.promoteAttemptEvidenceFromScore();
      await new Promise((r) => setTimeout(r, 40));

      const relayPosts = harness.gmCalls.filter((c) => c.method === 'POST' && c.url.includes('relay'));
      expect(relayPosts).toHaveLength(1);
      const body = JSON.parse(relayPosts[0].data || '{}');
      expect(body.source).toBe('moodle_100_percent');
      expect(body.evidenceType).toBe('moodle_100_percent');
      expect(body.questions).toHaveLength(1);
      expect(body.questions[0].question).toBe('Fresh 100% question');
      expect(body.questions[0].answer).toBe('Fresh 100% Answer');

      // Ensure 1500ms timer from mergeAnswersIntoCache does not fire a second community_report upload
      await new Promise((r) => setTimeout(r, 1600));
      expect(harness.gmCalls.filter((c) => c.method === 'POST' && c.url.includes('relay'))).toHaveLength(1);
    });

    it('keeps sessionStorage attempt evidence if outbox/dispatch fails or does not run before navigation, and ignores date slashes like 12/15/2026', async () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/view.php?id=602',
        bodyHtml: `
          <div class="page-header-headings"><h1>CS6204 Computer Architecture</h1></div>
          <table class="generaltable">
            <tr><th>Attempt</th><th>State</th><th>Submitted</th></tr>
            <tr><td>1</td><td>Finished</td><td>12/15/2026</td></tr>
          </table>
          <table class="generaltable quizattemptsummary">
            <tr><th>State</th><th>Marks / 20.00</th><th>Grade / 100.00</th></tr>
            <tr><td>Finished</td><td>12.00</td><td>60.00</td></tr>
          </table>
        `,
        sessionStorageSeed: {
          amaes_current_attempt_602: '9102',
          amaes_attempt_evidence_9102: JSON.stringify([{ qRaw: 'Q 60%', ansRaw: 'Selected A' }]),
        },
      });

      harness.exports.promoteAttemptEvidenceFromScore();
      await new Promise((r) => setTimeout(r, 30));

      // Must NOT misread "12/15/2026" as 12/15 (80%) or 100%, and must NOT promote 60% score
      expect(getCommunitySharePosts(harness.gmCalls)).toHaveLength(0);
    });

    it('bridges attemptId <-> quizId via hidden input / navbar and captures Moodle 4 + drag-and-drop selections', () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=9201&page=0',
        bodyHtml: `
          <div id="page-navbar"><a href="https://semestral.amaes.com/mod/quiz/view.php?id=603">Quiz 3</a></div>
          <form>
            <input type="hidden" name="cmid" value="603">
            <div class="que multichoice">
              <div class="formulation">
                <div class="qtext">Moodle 4 wrapped question</div>
                <div class="answer">
                  <div class="r0">
                    <span class="mr-1"><input type="radio" name="q1" value="0" checked></span>
                    <div data-region="answer-label">Wrapped Answer</div>
                  </div>
                </div>
              </div>
            </div>
            <div class="que ddwtos">
              <div class="formulation">
                <div class="qtext">Drop <span class="dropzone place1">Placed Token</span> here</div>
                <input type="hidden" class="placeinput place1" value="1">
              </div>
            </div>
            <div class="submitbtns">
              <button type="submit" name="next">Finish attempt</button>
            </div>
            <a class="endtestlink" href="/mod/quiz/summary.php?attempt=9201">Finish attempt...</a>
          </form>
        `,
      });

      expect(harness.exports.getQuizStorageId()).toBe('603');
      harness.exports.syncCurrentPageSelectionsToEvidence();
      harness.exports.setupBreadcrumbListeners();

      expect(harness.sessionStorage.getItem('amaes_current_attempt_603')).toBe('9201');
      const evidence = JSON.parse(harness.sessionStorage.getItem('amaes_attempt_evidence_9201') || '[]');
      expect(evidence.some((e: { ansRaw: string }) => e.ansRaw.includes('Wrapped Answer'))).toBe(true);
      expect(evidence.some((e: { ansRaw: string }) => e.ansRaw.includes('Placed Token'))).toBe(true);
    });
  });

  // 4. harvestQuizzesFromGradesDoc & batchHarvestCourseReviews immediate flush
  describe('4. Grades and batch course harvesters flush immediately as review_screen', () => {
    it('flushes harvestQuizzesFromGradesDoc and batchHarvestCourseReviews immediately with source=review_screen', async () => {
      const reviewHtml = `
        <html><body>
          ${buildReviewQuestionHtml({
            qText: 'Elimination-only review question from grades',
            gradeText: 'Mark 0.00 out of 1.00',
            queClass: 'incorrect',
            choicesHtml: '<div class="r0 incorrect"><input type="radio" checked><label>Wrong Option</label></div><div class="r1"><input type="radio"><label>Option B</label></div><div class="r0"><input type="radio"><label>Option C</label></div>',
          })}
        </body></html>
      `;
      const quizLandingHtml = `
        <html><body>
          <a href="https://semestral.amaes.com/mod/quiz/review.php?attempt=5501">Review</a>
        </body></html>
      `;

      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/grade/report/user/index.php?id=70',
        bodyHtml: '<div class="page-header-headings"><h1>IT6205 Information Assurance</h1></div>',
        fetchHandler: async (url) => {
          if (url.includes('review.php')) {
            return { ok: true, status: 200, text: async () => reviewHtml };
          }
          if (url.includes('/view.php')) {
            return { ok: true, status: 200, text: async () => quizLandingHtml };
          }
          return { ok: true, status: 200, text: async () => '<html><body></body></html>' };
        },
      });

      const gradesDoc = parseHTML(`<!DOCTYPE html><html><body>
          <table class="user-grade">
            <tr><th>Grade item</th><th>Grade</th></tr>
            <tr><td><a href="https://semestral.amaes.com/mod/quiz/view.php?id=701">Quiz 1</a></td><td>0.00</td></tr>
          </table>
        </body></html>`).document;
      if (gradesDoc.defaultView?.Element && !('innerText' in gradesDoc.defaultView.Element.prototype)) {
        Object.defineProperty(gradesDoc.defaultView.Element.prototype, 'innerText', {
          get() { return this.textContent || ''; },
          configurable: true,
        });
      }

      const res = await (harness.exports.harvestQuizzesFromGradesDoc(gradesDoc, 'IT6205', 'IT6205') as Promise<{ success: boolean }>);
      expect(res.success).toBe(true);

      // Must flush immediately (no 1500ms+2000ms timer race) and use source='review_screen'
      const posts = getCommunitySharePosts(harness.gmCalls);
      expect(posts).toHaveLength(1);
      const body = JSON.parse(posts[0].data || '{}');
      expect(body.source).toBe('review_screen');
      expect(body.questions[0].evidenceType).toBe('moodle_review_elimination');

      // Also verify batchHarvestCourseReviews flushes immediately with source='review_screen'
      const batchHarness = createToolkitHarness({
        url: 'https://semestral.amaes.com/course/view.php?id=70',
        bodyHtml: `
          <div class="page-header-headings"><h1>IT6205 Information Assurance</h1></div>
          <a href="https://semestral.amaes.com/mod/quiz/view.php?id=701">Quiz 1</a>
        `,
        fetchHandler: async (url) => {
          if (url.includes('review.php')) {
            return { ok: true, status: 200, text: async () => reviewHtml };
          }
          if (url.includes('/view.php')) {
            return { ok: true, status: 200, text: async () => quizLandingHtml };
          }
          return { ok: true, status: 200, text: async () => '<html><body></body></html>' };
        },
      });
      const batchRes = await (batchHarness.exports.batchHarvestCourseReviews('70', 'IT6205', null, true) as Promise<{ success: boolean }>);
      expect(batchRes.success).toBe(true);
      const batchPosts = getCommunitySharePosts(batchHarness.gmCalls);
      expect(batchPosts).toHaveLength(1);
      const batchBody = JSON.parse(batchPosts[0].data || '{}');
      expect(batchBody.source).toBe('review_screen');
    });
  });

  // 5. DOM extraction & course detection edge cases
  describe('5. Review DOM extraction, marker persistence, and course detection edge cases', () => {
    it('extracts Moodle 4 [data-region="answer-label"], strips .specificfeedback & badges, keeps 1-char choices, preserves partial .rightanswer, handles multi-blank full marks, .drop.incorrect, X/Y grades, and ignores partiallycorrect', () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8500&cmid=801',
        title: 'UGRD_CS6204 | 2612S',
        bodyHtml: `
          <nav id="page-navbar"><span class="breadcrumb-item">UGRD_CS6204</span><span class="breadcrumb-item">Quiz 2</span></nav>
          <div id="region-main">
            ${buildReviewQuestionHtml({
              id: 'q-m4',
              qText: 'Moodle 4 nested choice with feedback',
              gradeText: '1.00 / 1.00',
              queClass: 'correct',
              choicesHtml: `
                <div class="r0 correct">
                  <span class="mr-1"><input type="radio" checked></span>
                  <div data-region="answer-label">C<span class="amaes-verified-badge">Verified</span></div>
                  <div class="specificfeedback">Your answer is correct.</div>
                </div>
              `,
            })}
            ${buildReviewQuestionHtml({
              id: 'q-partial',
              qText: 'Select all prime numbers.',
              gradeText: 'Mark 0.33 out of 1.00',
              queClass: 'partiallycorrect',
              rightAnswerHtml: 'The correct answers are: 2, 3, 5',
              choicesHtml: `
                <div class="r0 correct"><input type="checkbox" checked><label>2</label></div>
                <div class="r1"><input type="checkbox"><label>3</label></div>
                <div class="r0"><input type="checkbox"><label>5</label></div>
                <div class="r1" title="Select the correct answer"><input type="checkbox"><label>4</label></div>
              `,
            })}
            ${buildReviewQuestionHtml({
              id: 'q-multiblank',
              qText: 'Fill both blanks',
              gradeText: 'Mark 2.00 out of 2.00',
              queClass: 'correct',
              choicesHtml: `
                <input type="text" value="alpha">
                <input type="text" value="beta">
              `,
            })}
            ${buildReviewQuestionHtml({
              id: 'q-drop',
              qText: 'Drop zone incorrect inside table',
              gradeText: 'Mark 0.00 out of 1.00',
              queClass: 'incorrect',
              choicesHtml: `
                <table><tr><td>Sentence prefix <span class="drop incorrect">WrongToken</span> sentence suffix</td></tr></table>
              `,
            })}
          </div>
        `,
      });

      const course = harness.exports.detectCourseInfo() as { subjectCode: string; subjectName: string };
      expect(course.subjectCode).toBe('CS6204');
      expect(course.subjectName).not.toBe('2612S');

      const harvested = harness.exports.harvestReviewAnswers() as {
        success: boolean;
        subjectCode: string;
        questions: Array<{ qRaw: string; ansRaw: string; wrongAnswers: Array<{ text: string }> }>;
      };
      expect(harvested.success).toBe(true);
      expect(harvested.subjectCode).toBe('CS6204');

      const qM4 = harvested.questions.find((q) => q.qRaw.includes('Moodle 4'));
      expect(qM4?.ansRaw).toBe('C');

      const qPartial = harvested.questions.find((q) => q.qRaw.includes('prime numbers'));
      expect(qPartial?.ansRaw).toBe('2, 3, 5');

      const qMulti = harvested.questions.find((q) => q.qRaw.includes('Fill both blanks'));
      expect(qMulti?.ansRaw).toContain('alpha');
      expect(qMulti?.ansRaw).toContain('beta');

      const qDrop = harvested.questions.find((q) => q.qRaw.includes('Drop zone incorrect'));
      expect(qDrop?.wrongAnswers.map((w) => w.text)).toContain('WrongToken');
      expect(qDrop?.wrongAnswers.some((w) => w.text.includes('Sentence prefix'))).toBe(false);

      // injectReviewQuestionMarkers must NOT overwrite partial-mark .rightanswer in localStorage
      harness.exports.mergeAnswersIntoCache('CS6204', harvested.questions, 'Review');
      harness.exports.injectReviewQuestionMarkers(harvested);
      const cached = harness.exports.getCachedAnswers('CS6204') as Array<{ qRaw: string; ansRaw: string }>;
      const cachedPartial = cached.find((q) => q.qRaw.includes('prime numbers'));
      expect(cachedPartial?.ansRaw).toBe('2, 3, 5');

      // Check grade parsing with slash & non-false-positive partiallycorrect
      const partialEl = harness.document.getElementById('q-partial')!;
      const m4El = harness.document.getElementById('q-m4')!;
      expect((harness.exports.parseMoodleQuestionGrade(m4El) as { isFullMark: boolean }).isFullMark).toBe(true);
      const decoyWrongRow = partialEl.querySelector('.r1[title="Select the correct answer"]')!;
      expect(harness.exports.hasChoiceCheckmark(decoyWrongRow)).toBe(false);
    });

    it('uses courseId-scoped fallback and avoids hardcoded CS6301 fallback when subjectCode is unknown', () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8600&cmid=802',
        title: 'Unknown Course Review',
        localStorageSeed: {
          amaes_course_code_by_id_999: 'PHYED6104',
        },
        bodyHtml: `
          <div id="region-main">
            ${buildReviewQuestionHtml({
              qText: 'Mystery course question',
              gradeText: 'Mark 1.00 out of 1.00',
              queClass: 'correct',
              rightAnswerHtml: 'The correct answer is: Answer X',
              choicesHtml: '<div class="r0 correct"><input type="radio" checked><label>Answer X</label></div>',
            })}
          </div>
        `,
      });

      const info = harness.exports.detectCourseInfo() as { subjectCode: string };
      expect(info.subjectCode).toBe('');

      const harvested = harness.exports.harvestReviewAnswers() as { subjectCode: string };
      expect(harvested.subjectCode).not.toBe('CS6301');
      expect(harvested.subjectCode).toBe('GENERAL');

      // Must skip community relay dispatch when subjectCode is GENERAL/undetected
      harness.exports.handleQuizReviewPageLoad();
      expect(harness.gmCalls.filter((c) => c.method === 'POST' && c.url.includes('relay'))).toHaveLength(0);
    });
  });

  // 6. Single-pass review efficiency & MutationObserver non-loop
  describe('6. Single-pass review efficiency and MutationObserver non-loop', () => {
    it('keeps getReviewQuestionStateSignature stable across highlight/marker injections and prevents MutationObserver re-scans', async () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=8700&cmid=803',
        title: 'CS6204 Review',
        bodyHtml: `
          <div class="page-header-headings"><h1>CS6204 Computer Architecture</h1></div>
          <div id="region-main">
            ${buildReviewQuestionHtml({
              qText: 'Which register holds the next instruction address?',
              gradeText: 'Mark 1.00 out of 1.00',
              queClass: 'correct',
              rightAnswerHtml: 'The correct answer is: Program Counter',
              choicesHtml: `
                <div class="r0 correct"><input type="radio" checked><label>Program Counter</label></div>
                <div class="r1"><input type="radio"><label>Accumulator</label></div>
              `,
            })}
          </div>
        `,
      });

      const que = harness.document.querySelector('.que')!;
      const sigBefore = harness.exports.getReviewQuestionStateSignature(que);

      harness.exports.setupQuizAutomation();
      await new Promise((r) => setTimeout(r, 30));

      const sigAfter = harness.exports.getReviewQuestionStateSignature(que);
      expect(sigAfter).toBe(sigBefore);

      // Any newly created .outcome box must carry an amaes- class so MutationObserver ignores it
      const outcomeBoxes = Array.from(harness.document.querySelectorAll('.outcome'));
      expect(outcomeBoxes.length).toBeGreaterThan(0);
      expect(outcomeBoxes.some((el) => String(el.className || '').includes('amaes-'))).toBe(true);

      // Second call with unchanged signature must not dispatch again
      const postsAfterFirst = harness.gmCalls.filter((c) => c.method === 'POST' && c.url.includes('relay')).length;
      expect(postsAfterFirst).toBe(1);
      harness.exports.handleQuizReviewPageLoad();
      await new Promise((r) => setTimeout(r, 20));
      const postsAfterSecond = harness.gmCalls.filter((c) => c.method === 'POST' && c.url.includes('relay')).length;
      expect(postsAfterSecond).toBe(1);
    });
  });

  // 7. No-auto-deduction, matching visual-only deduction, wrongAnswers-only modal export, & recovery reconciliation
  describe('7. Elimination non-promotion, matching visual-only deduction, modal export, and Cloud-Recent/Community reconciliation', () => {
    it('never auto-promotes 3-of-4 wrong choices in harvestFromReviewDOM, mergeAnswersIntoCache, or injectReviewQuestionMarkers', () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=9501&cmid=901',
        title: 'IT6205 Review',
        bodyHtml: `
          <div class="page-header-headings"><h1>IT6205 Information Assurance</h1></div>
          <div id="region-main">
            ${buildReviewQuestionHtml({
              id: 'q-3of4',
              qText: 'Which port is used for HTTPS?',
              gradeText: 'Mark 0.00 out of 1.00',
              queClass: 'incorrect',
              choicesHtml: `
                <div class="r0 incorrect"><input type="radio" checked><label>a. 80</label></div>
                <div class="r1"><input type="radio"><label>b. 21</label></div>
                <div class="r0"><input type="radio"><label>c. 22</label></div>
                <div class="r1"><input type="radio"><label>d. 443</label></div>
              `,
            })}
          </div>
        `,
        localStorageSeed: {
          amaes_amauoed_cache_IT6205: JSON.stringify([
            {
              qRaw: 'Which port is used for HTTPS?',
              qNorm: 'which port is used for https',
              ansRaw: '',
              ansNorm: '',
              choices: ['80', '21', '22', '443'],
              wrongAnswers: [
                { text: '21', norm: '21', count: 1, sources: ['Review'] },
                { text: '22', norm: '22', count: 1, sources: ['Review'] },
              ],
              wrongAnswerEvidence: true,
              verified: false,
            },
          ]),
        },
      });

      const harvested = harness.exports.harvestReviewAnswers() as {
        questions: Array<{
          qRaw: string;
          ansRaw: string;
          verified: boolean;
          deduced?: boolean;
          evidenceType: string;
          wrongAnswers: Array<{ text: string }>;
        }>;
      };
      expect(harvested.questions).toHaveLength(1);
      expect(harvested.questions[0].ansRaw).toBe('');
      expect(harvested.questions[0].verified).toBe(false);
      expect(harvested.questions[0].deduced).toBe(false);
      expect(harvested.questions[0].evidenceType).toBe('moodle_review_elimination');

      harness.exports.mergeAnswersIntoCache('IT6205', harvested.questions, 'Review');
      harness.exports.injectReviewQuestionMarkers(harvested);

      const cached = harness.exports.getCachedAnswers('IT6205') as Array<{
        ansRaw: string;
        verified: boolean;
        deduced?: boolean;
        source?: string;
        wrongAnswers: Array<{ text: string; norm: string }>;
      }>;
      expect(cached).toHaveLength(1);
      expect(cached[0].ansRaw).toBe('');
      expect(cached[0].verified).toBe(false);
      expect(cached[0].deduced).not.toBe(true);
      expect(cached[0].source).not.toBe('Elimination Deduction');
      expect(cached[0].wrongAnswers.map((w) => w.norm).sort()).toEqual(['21', '22', '80']);
    });

    it('keeps multi-row matching permutation deduction visual-only without persisting unconfirmed rows', () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/mod/quiz/review.php?attempt=9502&cmid=902',
        title: 'CS6204 Review',
        bodyHtml: `
          <div class="page-header-headings"><h1>CS6204 Computer Architecture</h1></div>
          <div id="region-main">
            <div class="que match" id="q-match">
              <div class="info"><div class="grade">Mark 1.00 out of 2.00</div></div>
              <div class="content">
                <div class="formulation">
                  <div class="qtext">Match each layer to its unit:</div>
                  <div class="answer">
                    <table class="answer">
                      <tbody>
                        <tr class="correct">
                          <td class="text">Transport Layer</td>
                          <td class="control">
                            <select>
                              <option value="0">Choose...</option>
                              <option value="1" selected>Segment</option>
                              <option value="2">Packet</option>
                            </select>
                            <i class="fa fa-check"></i>
                          </td>
                        </tr>
                        <tr class="incorrect">
                          <td class="text">Network Layer</td>
                          <td class="control">
                            <select>
                              <option value="0">Choose...</option>
                              <option value="1" selected>Segment</option>
                              <option value="2">Packet</option>
                            </select>
                            <i class="fa fa-remove"></i>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        `,
      });

      const harvested = harness.exports.harvestReviewAnswers() as {
        questions: Array<{
          qRaw: string;
          ansRaw: string;
          verified: boolean;
          wrongAnswers: Array<{ text: string }>;
        }>;
      };
      const transport = harvested.questions.find((q) => q.qRaw.includes('Transport Layer'));
      const network = harvested.questions.find((q) => q.qRaw.includes('Network Layer'));

      expect(transport?.verified).toBe(true);
      expect(transport?.ansRaw).toBe('Segment');
      expect(network?.verified).toBe(false);
      expect(network?.ansRaw).toBe('');
      expect(network?.wrongAnswers.map((w) => w.text)).toContain('Segment');
    });

    it('exports wrongAnswers-only items from showCommunityContributionModal()', async () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/my/',
        localStorageSeed: {
          amaes_amauoed_cache_IT6205: JSON.stringify([
            {
              qRaw: 'Unanswered question with wrong choice?',
              qNorm: 'unanswered question with wrong choice',
              ansRaw: '',
              ansNorm: '',
              choices: ['Wrong A', 'Choice B'],
              wrongAnswers: [{ text: 'Wrong A', norm: 'wrong a', count: 1 }],
              wrongAnswerEvidence: true,
              verified: false,
            },
          ]),
        },
      });

      harness.exports.showCommunityContributionModal('IT6205');
      const copyBtn = harness.document.getElementById('amaes-contribute-copy-btn') as HTMLElement & {
        onclick?: () => void;
      };
      expect(copyBtn).not.toBeNull();
      copyBtn.onclick?.();
      await new Promise((r) => setTimeout(r, 10));

      expect(harness.copiedTexts.length).toBe(1);
      const exported = JSON.parse(harness.copiedTexts[0]);
      expect(exported.totalQuestions).toBe(1);
      expect(exported.questions[0]).toMatchObject({
        question: 'Unanswered question with wrong choice?',
        answer: '',
        wrongAnswers: ['Wrong A'],
        wrongAnswerEvidence: true,
        evidenceType: 'moodle_review_elimination',
      });
    });

    it('reconciles Cloud-Community anomaly_demoted/brokenKey and allows Cloud-Recent recovery only when distinctContributors >= 2', () => {
      const harness = createToolkitHarness({
        url: 'https://semestral.amaes.com/my/',
        localStorageSeed: {
          amaes_amauoed_cache_IT6202: JSON.stringify([
            {
              qRaw: 'Stale unverified question?',
              qNorm: 'stale unverified question',
              ansRaw: 'Old Wrong',
              ansNorm: 'old wrong',
              choices: ['Old Wrong', 'Option B'],
              wrongAnswers: [],
              verified: false,
              source: 'study_guide',
            },
          ]),
        },
      });

      // 1. Cloud-Community demotes unverified local entry when incoming is anomaly_demoted / brokenKey
      harness.exports.mergeAnswersIntoCache(
        'IT6202',
        [
          {
            qRaw: 'Stale unverified question?',
            qNorm: 'stale unverified question',
            ansRaw: '',
            ansNorm: '',
            wrongAnswers: ['Old Wrong', 'Option B'],
            verified: false,
            brokenKey: true,
            source: 'anomaly_demoted',
          },
        ],
        'Cloud-Community',
      );

      let cached = harness.exports.getCachedAnswers('IT6202') as Array<{
        ansRaw: string;
        verified: boolean;
        brokenKey?: boolean;
        source?: string;
        keyHistory?: Array<{ event: string }>;
      }>;
      expect(cached[0].ansRaw).toBe('');
      expect(cached[0].verified).toBe(false);
      expect(cached[0].brokenKey).toBe(true);
      expect(cached[0].source).toBe('anomaly_demoted');
      expect(cached[0].keyHistory?.some((h) => h.event === 'demoted')).toBe(true);

      // 2. Single-contributor Cloud-Recent submission must NOT break anomaly_demoted / brokenKey
      harness.exports.mergeAnswersIntoCache(
        'IT6202',
        [
          {
            qRaw: 'Stale unverified question?',
            qNorm: 'stale unverified question',
            ansRaw: 'Option B',
            ansNorm: 'option b',
            verified: true,
            evidenceType: 'moodle_review',
            distinctContributors: 1,
            source: 'review_screen',
          },
        ],
        'Cloud-Recent',
      );
      cached = harness.exports.getCachedAnswers('IT6202') as typeof cached;
      expect(cached[0].verified).toBe(false);
      expect(cached[0].brokenKey).toBe(true);

      // 3. Multi-contributor Cloud-Recent (>= 2) recovers cleanly, clearing brokenKey and logging keyHistory
      harness.exports.mergeAnswersIntoCache(
        'IT6202',
        [
          {
            qRaw: 'Stale unverified question?',
            qNorm: 'stale unverified question',
            ansRaw: 'Option B',
            ansNorm: 'option b',
            verified: true,
            evidenceType: 'moodle_review',
            distinctContributors: 2,
            source: 'review_screen',
          },
        ],
        'Cloud-Recent',
      );
      cached = harness.exports.getCachedAnswers('IT6202') as typeof cached;
      expect(cached[0].ansRaw).toBe('Option B');
      expect(cached[0].verified).toBe(true);
      expect(cached[0].brokenKey).toBe(false);
      expect(cached[0].keyHistory?.some((h) => h.event === 'recovered')).toBe(true);
    });
  });
});
