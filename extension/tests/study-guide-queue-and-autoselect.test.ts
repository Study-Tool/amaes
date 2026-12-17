import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

const EXT_DIR = path.resolve(import.meta.dirname, '..');
const SRC_DIR = path.join(EXT_DIR, 'toolkit-src');

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(SRC_DIR, relPath), 'utf8');
}

function makeMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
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
    _map: map,
  };
}

function createLinkedomEnv(url: string, bodyHtml = '') {
  const { window, document } = parseHTML(`<!DOCTYPE html><html><head></head><body>${bodyHtml}</body></html>`);
  if (window.HTMLOptionElement && !('text' in window.HTMLOptionElement.prototype)) {
    Object.defineProperty(window.HTMLOptionElement.prototype, 'text', {
      get() {
        return this.textContent || '';
      },
      set(v: string) {
        this.textContent = v;
      },
      configurable: true,
    });
  }
  if (window.Element && !('innerText' in window.Element.prototype)) {
    Object.defineProperty(window.Element.prototype, 'innerText', {
      get() {
        return this.textContent || '';
      },
      set(v: string) {
        this.textContent = v;
      },
      configurable: true,
    });
  }
  if (window.Element && !('scrollIntoView' in window.Element.prototype)) {
    Object.defineProperty(window.Element.prototype, 'scrollIntoView', {
      value: () => {},
      configurable: true,
    });
  }
  if (window.HTMLInputElement && !('checked' in window.HTMLInputElement.prototype)) {
    Object.defineProperty(window.HTMLInputElement.prototype, 'checked', {
      get() {
        return this._amaesChecked !== undefined ? Boolean(this._amaesChecked) : this.hasAttribute('checked');
      },
      set(v: boolean) {
        this._amaesChecked = Boolean(v);
      },
      configurable: true,
    });
  }
  return { window, document, urlObj: new URL(url) };
}

function createDeferred<T = void>() {
  let resolve!: (val: T | PromiseLike<T>) => void;
  let reject!: (err?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createDashboardQueueHarness(options: {
  cachedByCode?: Record<string, unknown[]>;
  sessionInit?: Record<string, string>;
  autoScrapeAmauoed?: boolean;
  syncAnswersFromCloud?: (code: string, url: unknown, title: string) => Promise<{ count: number }>;
  autoFindAmauoedLink?: (code: string, title: string) => Promise<string | null>;
  loadAllAmauoedAnswers?: (url: string) => Promise<unknown[]>;
} = {}) {
  const initSrc = readSrc('init.js');
  const start = initSrc.indexOf('    const DASHBOARD_SYNC_THROTTLE_MS =');
  const end = initSrc.indexOf('    async function initializeToolkit(', start);
  if (start < 0 || end <= start) {
    throw new Error('Could not slice dashboard sync queue helpers from init.js');
  }
  const queueSlice = initSrc.slice(start, end);

  const cache = new Map<string, unknown[]>(Object.entries(options.cachedByCode || {}));
  const sessionStorage = makeMemoryStorage(options.sessionInit);
  const badgeUpdates = vi.fn();
  const timerDelays: number[] = [];
  const realSetTimeout = setTimeout;

  const sandbox: Record<string, unknown> = {
    sessionStorage,
    autoScrapeAmauoed: options.autoScrapeAmauoed ?? true,
    getCachedAnswers: (code: string) => cache.get(code) ?? null,
    mergeAnswersIntoCache: (code: string, items: unknown[]) => {
      cache.set(code, (cache.get(code) || []).concat(items));
    },
    injectDashboardCourseBadges: badgeUpdates,
    syncAnswersFromCloud: options.syncAnswersFromCloud || (async () => ({ count: 1 })),
    autoFindAmauoedLink: options.autoFindAmauoedLink || (async () => null),
    loadAllAmauoedAnswers: options.loadAllAmauoedAnswers || (async () => []),
    logDebug: () => {},
    setTimeout: (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
      if (typeof ms === 'number') timerDelays.push(ms);
      return realSetTimeout(fn, ms && ms > 20 ? 1 : ms, ...args);
    },
    clearTimeout,
  };

  vm.createContext(sandbox);
  vm.runInContext(
    `${queueSlice}\nthis.__queueApi = { DASHBOARD_SYNC_THROTTLE_MS, enqueueDashboardCourseSync, sortDashboardCoursesMissingFirst };`,
    sandbox,
    { filename: 'dashboard-queue-slice.js' },
  );

  const api = sandbox.__queueApi as {
    DASHBOARD_SYNC_THROTTLE_MS: number;
    enqueueDashboardCourseSync: (courses: Array<{ code: string; title?: string }>, opts?: { throttleMs?: number }) => Promise<void>;
    sortDashboardCoursesMissingFirst: (courses: Array<{ code: string; title?: string }>) => Array<{ code: string; title?: string }>;
  };

  return {
    ...api,
    cache,
    sessionStorage,
    badgeUpdates,
    timerDelays,
  };
}

function createSolverHarness(options: {
  html: string;
  autoPickQuiz?: boolean;
  autoQuizMode?: boolean;
  autoPickStudyGuideFallback?: boolean;
  isRestrictedCourse?: boolean;
}) {
  const { window, document, urlObj } = createLinkedomEnv(
    'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=202&cmid=55',
    options.html,
  );
  const detSrc = readSrc('moodle/detector.js');
  const diagSrc = readSrc('dev/diagnostics.js');
  const solverSrc = readSrc('quiz/solver.js');

  const detSlice = detSrc.slice(
    detSrc.indexOf('    function normalizeText('),
    detSrc.indexOf('    // Auto-closes Moodle 4'),
  );
  const cleanSlice = diagSrc.slice(
    diagSrc.indexOf('    const SUP_MAP ='),
    diagSrc.indexOf('    // Fetch or convert an image URL'),
  );
  const idTypeSlice = diagSrc.slice(
    diagSrc.indexOf('    function mapQuestionTypeCategory('),
    diagSrc.indexOf('    function recordUnknownQuestionType('),
  );

  const localStorage = makeMemoryStorage();
  const sessionStorage = makeMemoryStorage();
  const evidenceLog: Array<{ answer: string; source: string; verified: boolean }> = [];

  const sandbox: Record<string, unknown> = {
    document,
    window: { location: urlObj, addEventListener: () => {} },
    DOMParser: class {
      parseFromString(str: string) {
        return parseHTML(`<!DOCTYPE html><html><body>${str || ''}</body></html>`).document;
      }
    },
    Event: window.Event,
    MouseEvent: window.MouseEvent,
    HTMLInputElement: window.HTMLInputElement,
    URLSearchParams,
    localStorage,
    sessionStorage,
    ICONS: { xCircle: 'X', checkCircle: 'OK', target: 'T', gemini: 'G', copy: 'C', rotateCcw: 'R', external: 'EXT', lightbulb: 'LB' },
    autoPickQuiz: options.autoPickQuiz ?? false,
    autoQuizMode: options.autoQuizMode ?? false,
    autoPickStudyGuideFallback: options.autoPickStudyGuideFallback ?? true,
    autoNextQuiz: false,
    autoNextVerified: false,
    adaptiveProbeQuiz: false,
    fastQuizMode: false,
    autoSubmitQuiz: false,
    aiAutoSelect: false,
    knownWrongAnswerWarningListenersBound: false,
    isTermsAcknowledged: () => true,
    checkIsReviewPage: () => false,
    checkIsQuizAttemptPage: () => true,
    checkIsQuizViewPage: () => false,
    checkIsQuizSummaryPage: () => false,
    detectCourseInfo: () => ({ subjectCode: 'CS6302' }),
    isCourseNonReviewable: () => Boolean(options.isRestrictedCourse),
    isAutoQuizPausedState: () => false,
    isQuestionManuallyEdited: () => false,
    isQuestionAnswered: (que: Element) => Boolean(que.querySelector('input:checked')),
    getRemoteRule: (_k: string, d: unknown) => d,
    getStoredAmauoedUrl: () => 'https://amauoed.com/courses/cs/application-life-cycle-management-6302-cs',
    getQuizAttemptSummary: () => null,
    parseMoodleQuestionGrade: () => ({ isZeroMark: false, earned: null, max: null }),
    hasChoiceCheckmark: () => false,
    hasChoiceCross: () => false,
    recordAttemptAnswerEvidence: (_que: Element, ans: string, source: string, meta: { verified?: boolean }) => {
      evidenceLog.push({ answer: ans, source, verified: Boolean(meta?.verified) });
    },
    recordUnknownQuestionType: () => {},
    detectAndReportQuestionAnomaly: () => {},
    renderNewQuestionFocusBanner: () => {},
    updateNextButtonIndicator: () => {},
    setLog: () => {},
    logDebug: () => {},
    escapeHtml: (s: string) => String(s ?? ''),
    setQuestionAiTag: () => {},
    updateQuestionAiDrawerState: () => {},
    extractQuestionData: (que: Element) => ({
      qText: que.querySelector('.qtext')?.textContent || '',
      choices: Array.from(que.querySelectorAll('.answer label')).map((l) => l.textContent || ''),
    }),
    getCachedAiAnswer: () => null,
    isChoiceRowEliminated: () => false,
    setTimeout,
    clearTimeout,
  };

  vm.createContext(sandbox);
  vm.runInContext(
    `${detSlice}\n${cleanSlice}\n${idTypeSlice}\n${solverSrc}`,
    sandbox,
    { filename: 'study-guide-solver-slice.js' },
  );
  vm.runInContext(
    'recordAttemptAnswerEvidence = __recordSpy;',
    Object.assign(sandbox, {
      __recordSpy: (_que: Element, ans: string, source: string, meta: { verified?: boolean }) => {
        evidenceLog.push({ answer: ans, source, verified: Boolean(meta?.verified) });
      },
    }),
  );

  return {
    document,
    sandbox,
    evidenceLog,
    highlightQuizAnswers: sandbox.highlightQuizAnswers as (
      db: unknown[],
      autoSelect?: boolean,
      isManualSelect?: boolean,
    ) => { matched: number; total: number },
  };
}

describe('R2 Gap A: Sequential dashboard course queueing', () => {
  it('1. processes courses strictly one at a time, prioritizes missing-from-DB courses, throttles between courses, and sets session flag only after success', async () => {
    const started: string[] = [];
    const finished: string[] = [];
    let activeCount = 0;
    let maxInFlight = 0;
    const deferreds = new Map<string, ReturnType<typeof createDeferred<{ count: number }>>>();

    const harness = createDashboardQueueHarness({
      cachedByCode: {
        IT6200: [{ qRaw: 'Cached Q', ansRaw: 'Cached A', verified: true }],
        GE6116: [{ qRaw: 'Cached Q2', ansRaw: 'Cached A2', verified: true }],
      },
      sessionInit: {
        amaes_cloud_synced_ALREADY: '1',
      },
      syncAnswersFromCloud: (code) => {
        activeCount += 1;
        maxInFlight = Math.max(maxInFlight, activeCount);
        started.push(code);
        const def = createDeferred<{ count: number }>();
        deferreds.set(code, def);
        return def.promise.finally(() => {
          activeCount -= 1;
          finished.push(code);
        });
      },
    });

    expect(harness.DASHBOARD_SYNC_THROTTLE_MS).toBe(400);

    // Enqueue cached courses first, missing courses second, plus invalid/duplicate/already-synced codes
    const p1 = harness.enqueueDashboardCourseSync([
      { code: 'DEFAULT', title: 'Ignore' },
      { code: 'GENERAL', title: 'Ignore' },
      { code: 'ALREADY', title: 'Already synced' },
      { code: 'IT6200', title: 'HCI' },
      { code: 'CS6302', title: 'ALM (missing)' },
      { code: 'GE6116', title: 'STS' },
      { code: 'cs6302', title: 'Duplicate case-insensitive' },
      { code: 'CS6209', title: 'SE1 (missing)' },
    ]);

    // First course started immediately should be CS6302 (first missing course, preserving bucket order)
    await vi.waitFor(() => expect(started).toEqual(['CS6302']));
    expect(maxInFlight).toBe(1);
    // Session flag must NOT be written while CS6302 is still in flight
    expect(harness.sessionStorage.getItem('amaes_cloud_synced_CS6302')).toBeNull();

    // Overlapping call from MutationObserver discovers a new missing course MATH6200 while CS6302 is in flight
    const p2 = harness.enqueueDashboardCourseSync([
      { code: 'CS6302', title: 'In-flight should not duplicate' },
      { code: 'IT6200', title: 'Already queued should not duplicate' },
      { code: 'MATH6200', title: 'Data Analysis (newly discovered missing)' },
    ]);
    expect(p2).toBe(p1);

    // Resolve CS6302 -> session flag written, throttle delay (400ms) runs, then CS6209 starts
    deferreds.get('CS6302')!.resolve({ count: 12 });
    await vi.waitFor(() => expect(started).toEqual(['CS6302', 'CS6209']));
    expect(harness.sessionStorage.getItem('amaes_cloud_synced_CS6302')).toBe('1');
    expect(harness.timerDelays).toContain(400);

    // Resolve CS6209 -> newly discovered missing MATH6200 must jump ahead of cached IT6200 & GE6116
    deferreds.get('CS6209')!.resolve({ count: 8 });
    await vi.waitFor(() => expect(started).toEqual(['CS6302', 'CS6209', 'MATH6200']));

    // Simulate transient failure on MATH6200 (syncAnswersFromCloud rejects & AMAUOED returns null)
    deferreds.get('MATH6200')!.reject(new Error('Transient network timeout'));
    await vi.waitFor(() => expect(started).toEqual(['CS6302', 'CS6209', 'MATH6200', 'IT6200']));
    expect(harness.sessionStorage.getItem('amaes_cloud_synced_MATH6200')).toBeNull();

    deferreds.get('IT6200')!.resolve({ count: 5 });
    await vi.waitFor(() => expect(started).toEqual(['CS6302', 'CS6209', 'MATH6200', 'IT6200', 'GE6116']));
    deferreds.get('GE6116')!.resolve({ count: 4 });

    await p1;
    expect(maxInFlight).toBe(1);
    expect(started).toEqual(['CS6302', 'CS6209', 'MATH6200', 'IT6200', 'GE6116']);
    expect(finished).toEqual(['CS6302', 'CS6209', 'MATH6200', 'IT6200', 'GE6116']);
    expect(harness.sessionStorage.getItem('amaes_cloud_synced_IT6200')).toBe('1');
    expect(harness.sessionStorage.getItem('amaes_cloud_synced_GE6116')).toBe('1');
    expect(harness.badgeUpdates).toHaveBeenCalled();

    // Transiently failed MATH6200 remains retryable on subsequent DOM/session trigger
    const retryPromise = harness.enqueueDashboardCourseSync([{ code: 'MATH6200', title: 'Retry' }], { throttleMs: 0 });
    await vi.waitFor(() => expect(started).toEqual(['CS6302', 'CS6209', 'MATH6200', 'IT6200', 'GE6116', 'MATH6200']));
    deferreds.get('MATH6200')!.resolve({ count: 10 });
    await retryPromise;
    expect(harness.sessionStorage.getItem('amaes_cloud_synced_MATH6200')).toBe('1');
  });

  it('2. marks session flag after AMAUOED fallback scrape succeeds when syncAnswersFromCloud throws', async () => {
    const harness = createDashboardQueueHarness({
      autoScrapeAmauoed: true,
      syncAnswersFromCloud: async () => {
        throw new Error('No answer databases found for CS6302');
      },
      autoFindAmauoedLink: async () => 'https://amauoed.com/courses/cs/application-life-cycle-management-6302-cs',
      loadAllAmauoedAnswers: async () => [
        { qRaw: 'What is ALM?', qNorm: 'what is alm', ansRaw: 'Application Lifecycle Management', ansNorm: 'application lifecycle management', source: 'amauoed', verified: false },
      ],
    });

    await harness.enqueueDashboardCourseSync([{ code: 'CS6302', title: 'ALM' }], { throttleMs: 0 });
    expect(harness.sessionStorage.getItem('amaes_cloud_synced_CS6302')).toBe('1');
    expect(harness.cache.get('CS6302')).toHaveLength(1);
    expect(harness.badgeUpdates).toHaveBeenCalledTimes(1);
  });

  it('3. manual btnCloudSync dashboard batch prioritizes missing-from-DB courses, throttles, and does not skip session-synced courses', async () => {
    const eventsSrc = readSrc('quiz/events.js');
    const start = eventsSrc.indexOf('        // Cloud Database Sync Handlers');
    const end = eventsSrc.indexOf('        const btnHarvestGradesDb =', start);
    if (start < 0 || end <= start) {
      throw new Error('Could not slice btnCloudSync from events.js');
    }
    const cloudSyncSlice = eventsSrc.slice(start, end);

    const { document } = createLinkedomEnv(
      'https://semestral.amaes.com/my/courses.php',
      '<button id="btn-cloud-sync"></button>',
    );
    const syncedOrder: string[] = [];
    const delays: number[] = [];
    const realSetTimeout = setTimeout;
    const sessionStorage = makeMemoryStorage({
      amaes_cloud_synced_IT6200: '1',
      amaes_cloud_synced_CS6302: '1',
    });

    const sandbox: Record<string, unknown> = {
      document,
      sessionStorage,
      subCode: 'GENERAL',
      detectedCodes: [],
      fetchBtnLabel: null,
      autoQuizMode: false,
      autoPickQuiz: false,
      DASHBOARD_SYNC_THROTTLE_MS: 400,
      ICONS: { cloud: '', check: '', cloudDownload: '', rotateCcw: '' },
      showToast: () => {},
      setLog: () => {},
      logDebug: () => {},
      detectCourseInfo: () => ({ subjectCode: 'GENERAL', subjectName: '' }),
      detectDashboardCourses: () => [
        { code: 'IT6200', title: 'HCI (cached)' },
        { code: 'CS6302', title: 'ALM (missing)' },
        { code: 'CS6209', title: 'SE1 (missing)' },
      ],
      getCachedAnswers: (code: string) =>
        code === 'IT6200' ? [{ qRaw: 'Q1', ansRaw: 'A1', verified: true }] : null,
      syncAnswersFromCloud: async (code: string) => {
        syncedOrder.push(code);
        return { count: 3 };
      },
      autoFindAmauoedLink: async () => null,
      loadAllAmauoedAnswers: async () => [],
      mergeAnswersIntoCache: () => {},
      injectDashboardCourseBadges: () => {},
      updateTermCoverageUI: () => {},
      checkIsQuizPage: () => false,
      highlightQuizAnswers: () => {},
      loadJennysonlineAnswersForCourse: async () => [],
      prompt: () => null,
      setTimeout: (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
        if (typeof ms === 'number') delays.push(ms);
        return realSetTimeout(fn, ms && ms > 20 ? 1 : ms, ...args);
      },
    };

    vm.createContext(sandbox);
    vm.runInContext(cloudSyncSlice, sandbox, { filename: 'events-cloud-sync-slice.js' });

    const btn = document.getElementById('btn-cloud-sync') as HTMLButtonElement & {
      onclick: () => Promise<void>;
    };
    await btn.onclick();

    expect(syncedOrder).toEqual(['CS6302', 'CS6209', 'IT6200']);
    expect(delays.filter((d) => d === 400)).toHaveLength(2);
  });
});

describe('R3: Unverified AMAUOED study-guide auto-selection fallback & evidenceType protection', () => {
  it('1. auto-selects unverified AMAUOED multichoice answer when no verified answer exists', () => {
    const html = `
      <div class="que multichoice" id="q1">
        <div class="formulation">
          <div class="qtext">Which phase defines system requirements in ALM?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q1" value="0"><label>a. Deployment</label></div>
            <div class="r1"><input type="radio" name="q1" value="1"><label>b. Requirements Gathering</label></div>
            <div class="r0"><input type="radio" name="q1" value="2"><label>c. Retirement</label></div>
          </div>
        </div>
      </div>
    `;

    // Automatic load path: autoSelect = true, autoPickQuiz = true
    const autoHarness = createSolverHarness({
      html,
      autoPickQuiz: true,
      autoQuizMode: false,
      autoPickStudyGuideFallback: true,
    });
    const db = [
      {
        qRaw: 'Which phase defines system requirements in ALM?',
        qNorm: 'which phase defines system requirements in alm',
        ansRaw: 'Requirements Gathering',
        ansNorm: 'requirements gathering',
        verified: false,
        confirmations: 1,
        source: 'amauoed',
        evidenceType: 'study_guide_candidate',
      },
    ];
    const autoRes = autoHarness.highlightQuizAnswers(db, true, false);
    expect(autoRes.matched).toBe(1);
    const autoRadios = Array.from(autoHarness.document.querySelectorAll('input[type="radio"]')) as HTMLInputElement[];
    expect(autoRadios[1].checked).toBe(true);
    expect(autoHarness.evidenceLog[0]).toEqual({
      answer: 'Requirements Gathering',
      source: 'study_guide_suggestion',
      verified: false,
    });

    // Manual "Auto-Select Answers" button path: autoSelect = true, isManualSelect = true even when autoPickQuiz/autoQuizMode are false
    const manualSelectHarness = createSolverHarness({
      html,
      autoPickQuiz: false,
      autoQuizMode: false,
      autoPickStudyGuideFallback: true,
    });
    manualSelectHarness.highlightQuizAnswers(db, true, true);
    const manualRadios = Array.from(manualSelectHarness.document.querySelectorAll('input[type="radio"]')) as HTMLInputElement[];
    expect(manualRadios[1].checked).toBe(true);
  });

  it('2. auto-selects verified answer instead of unverified AMAUOED answer whenever a verified entry matches', () => {
    const html = `
      <div class="que multichoice" id="q1">
        <div class="formulation">
          <div class="qtext">Which metric measures software reliability?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q1" value="0"><label>a. Lines of Code</label></div>
            <div class="r1"><input type="radio" name="q1" value="1"><label>b. Mean Time Between Failures</label></div>
          </div>
        </div>
      </div>
    `;
    const harness = createSolverHarness({
      html,
      autoPickQuiz: true,
      autoQuizMode: true,
      autoPickStudyGuideFallback: true,
    });
    const db = [
      {
        qRaw: 'Which metric measures software reliability?',
        qNorm: 'which metric measures software reliability',
        ansRaw: 'Lines of Code',
        ansNorm: 'lines of code',
        verified: false,
        confirmations: 1,
        source: 'amauoed',
        evidenceType: 'study_guide_candidate',
      },
      {
        qRaw: 'Which metric measures software reliability?',
        qNorm: 'which metric measures software reliability',
        ansRaw: 'Mean Time Between Failures',
        ansNorm: 'mean time between failures',
        verified: true,
        confirmations: 2,
        source: 'review_screen',
        evidenceType: 'moodle_review',
      },
    ];

    harness.highlightQuizAnswers(db, true, false);
    const radios = Array.from(harness.document.querySelectorAll('input[type="radio"]')) as HTMLInputElement[];
    expect(radios[0].checked).toBe(false);
    expect(radios[1].checked).toBe(true);
    expect(harness.evidenceLog[0]).toEqual({
      answer: 'Mean Time Between Failures',
      source: 'verified_db',
      verified: true,
    });
  });

  it('3. highlight-only calls (autoSelect=false, isManualSelect=true) highlight unverified AMAUOED answers without auto-selecting them', () => {
    const html = `
      <div class="que multichoice" id="q1">
        <div class="formulation">
          <div class="qtext">What does CI stand for in DevOps?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q1" value="0"><label>a. Continuous Integration</label></div>
            <div class="r1"><input type="radio" name="q1" value="1"><label>b. Code Inspection</label></div>
          </div>
        </div>
      </div>
    `;
    const harness = createSolverHarness({
      html,
      autoPickQuiz: true,
      autoQuizMode: true,
      autoPickStudyGuideFallback: true,
    });
    const db = [
      {
        qRaw: 'What does CI stand for in DevOps?',
        qNorm: 'what does ci stand for in devops',
        ansRaw: 'Continuous Integration',
        ansNorm: 'continuous integration',
        verified: false,
        confirmations: 1,
        source: 'amauoed',
        evidenceType: 'study_guide_candidate',
      },
    ];

    const res = harness.highlightQuizAnswers(db, false, true);
    expect(res.matched).toBe(1);
    const radios = Array.from(harness.document.querySelectorAll('input[type="radio"]')) as HTMLInputElement[];
    expect(radios[0].checked).toBe(false);
    expect(radios[0].parentElement?.classList.contains('amaes-highlighted-choice')).toBe(true);
    expect(harness.evidenceLog).toHaveLength(0);
  });

  it('4. eliminates wrong study-guide candidate from validCandidates so false study-guide conflict does not block remaining AMAUOED answer', () => {
    const html = `
      <div class="que multichoice" id="q1">
        <div class="formulation">
          <div class="qtext">Which model uses iterative cycles with risk analysis?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q1" value="0"><label>a. Waterfall</label></div>
            <div class="r1"><input type="radio" name="q1" value="1"><label>b. Spiral Model</label></div>
          </div>
        </div>
      </div>
    `;
    const harness = createSolverHarness({
      html,
      autoPickQuiz: true,
      autoQuizMode: false,
      autoPickStudyGuideFallback: true,
    });
    const db = [
      {
        qRaw: 'Which model uses iterative cycles with risk analysis?',
        qNorm: 'which model uses iterative cycles with risk analysis',
        ansRaw: 'Waterfall',
        ansNorm: 'waterfall',
        verified: false,
        source: 'jennysonline',
        evidenceType: 'study_guide_candidate',
        wrongAnswerEvidence: true,
        wrongAnswers: [{ text: 'Waterfall', norm: 'waterfall', count: 1, sources: ['Review'] }],
      },
      {
        qRaw: 'Which model uses iterative cycles with risk analysis?',
        qNorm: 'which model uses iterative cycles with risk analysis',
        ansRaw: 'Spiral Model',
        ansNorm: 'spiral model',
        verified: false,
        source: 'amauoed',
        evidenceType: 'study_guide_candidate',
      },
    ];

    harness.highlightQuizAnswers(db, true, false);
    const radios = Array.from(harness.document.querySelectorAll('input[type="radio"]')) as HTMLInputElement[];
    expect(radios[0].checked).toBe(false);
    expect(radios[1].checked).toBe(true);
    expect(harness.document.querySelector('.amaes-study-guide-conflict-note')).toBeNull();
  });

  it('5. auto-fills unverified AMAUOED short-answer only when autoSelect is enabled and respects highlight-only mode', () => {
    const html = `
      <div class="que shortanswer" id="q1">
        <div class="formulation">
          <div class="qtext">Name the version control system created by Linus Torvalds.</div>
          <div class="answer">
            <input type="text" name="q1_answer" value="">
          </div>
        </div>
      </div>
    `;
    const db = [
      {
        qRaw: 'Name the version control system created by Linus Torvalds.',
        qNorm: 'name the version control system created by linus torvalds',
        ansRaw: 'Git',
        ansNorm: 'git',
        verified: false,
        source: 'amauoed',
        evidenceType: 'study_guide_candidate',
      },
    ];

    const highlightOnlyHarness = createSolverHarness({
      html,
      autoPickQuiz: true,
      autoQuizMode: true,
      autoPickStudyGuideFallback: true,
    });
    highlightOnlyHarness.highlightQuizAnswers(db, false, true);
    const inputHighlightOnly = highlightOnlyHarness.document.querySelector('input[type="text"]') as HTMLInputElement;
    expect(inputHighlightOnly.value).toBe('');

    const autoHarness = createSolverHarness({
      html,
      autoPickQuiz: true,
      autoQuizMode: false,
      autoPickStudyGuideFallback: true,
    });
    autoHarness.highlightQuizAnswers(db, true, false);
    const inputAuto = autoHarness.document.querySelector('input[type="text"]') as HTMLInputElement;
    expect(inputAuto.value).toBe('Git');
  });

  it('6. harvester.js preserves verified evidenceType when merging unverified Study-Guide-Amauoed entries', () => {
    const detSrc = readSrc('moodle/detector.js');
    const solverSrc = readSrc('quiz/solver.js');
    const harvesterSrc = readSrc('sync/harvester.js');

    const detSlice = detSrc.slice(detSrc.indexOf('    function normalizeText('), detSrc.indexOf('    // Auto-closes Moodle 4'));
    const solverPreSlice = solverSrc.slice(solverSrc.indexOf('    function getQuizStorageId('), solverSrc.indexOf('    function isTermsAcknowledged('));
    const solverConfirmSlice = solverSrc.slice(solverSrc.indexOf('    function isConfirmedCandidate('), solverSrc.indexOf('    function setQuestionStudyGuideTag('));
    const mergeSlice = harvesterSrc.slice(harvesterSrc.indexOf('    function getQuestionIdentity('), harvesterSrc.indexOf('    // Direct GitHub REST API'));

    const cacheMap: Record<string, Array<Record<string, unknown>>> = {
      CS6302: [
        {
          qRaw: 'Verified AI question?',
          qNorm: 'verified ai question',
          ansRaw: 'Correct Option',
          ansNorm: 'correct option',
          choices: ['Correct Option', 'Wrong Option'],
          verified: true,
          isAiSuggestion: true,
          source: 'Google Gemini AI',
          evidenceType: 'moodle_review',
        },
      ],
    };

    const sandbox: Record<string, unknown> = {
      localStorage: makeMemoryStorage(),
      getCachedAnswers: (sub: string) => JSON.parse(JSON.stringify(cacheMap[sub] || [])),
      setCachedAnswers: (sub: string, items: Array<Record<string, unknown>>) => {
        cacheMap[sub] = items;
      },
      detectTermFromText: () => 'General',
      logDebug: () => {},
    };
    vm.createContext(sandbox);
    vm.runInContext(`${detSlice}\n${solverPreSlice}\n${solverConfirmSlice}\n${mergeSlice}`, sandbox);

    const mergeAnswersIntoCache = sandbox.mergeAnswersIntoCache as (sub: string, items: unknown[], src: string) => void;
    const isConfirmedCandidate = sandbox.isConfirmedCandidate as (item: Record<string, unknown>) => boolean;

    mergeAnswersIntoCache(
      'CS6302',
      [
        {
          qRaw: 'Verified AI question?',
          qNorm: 'verified ai question',
          ansRaw: 'Wrong Option',
          ansNorm: 'wrong option',
          choices: ['Correct Option', 'Wrong Option'],
          verified: false,
          source: 'amauoed',
          evidenceType: 'study_guide_candidate',
        },
      ],
      'Study-Guide-Amauoed',
    );

    const updated = cacheMap.CS6302[0];
    expect(updated.verified).toBe(true);
    expect(updated.evidenceType).toBe('moodle_review');
    expect(isConfirmedCandidate(updated)).toBe(true);
  });

  it('7. init.js and events.js pass Boolean(autoQuizMode || autoPickQuiz) after AMAUOED/Cloud sync on quiz pages, and solver.js runAutoQuizSolver aligns', () => {
    const initSrc = readSrc('init.js');
    const eventsSrc = readSrc('quiz/events.js');
    const solverSrc = readSrc('quiz/solver.js');

    expect(initSrc).toContain('highlightQuizAnswers(fresh, Boolean(autoQuizMode || autoPickQuiz))');
    expect(eventsSrc).toContain('highlightQuizAnswers(finalDb.concat(archiveAnswers), Boolean(autoQuizMode || autoPickQuiz))');
    expect(eventsSrc).toContain('if (checkIsQuizPage()) highlightQuizAnswers(finalDb, Boolean(autoQuizMode || autoPickQuiz))');
    expect(solverSrc).toContain('const autoPickFallback = !isRestrictedCourse && Boolean(autoQuizMode || autoPickQuiz) && autoPickStudyGuideFallback;');
  });

  it('8. neutralizes UI labels, study-guide badges, and sourceUrl across panel, modals, prompts, and solver', () => {
    const panelSrc = readSrc('ui/panel.js');
    const modalsSrc = readSrc('ui/modals.js');
    const promptsSrc = readSrc('ai/prompts.js');
    const archiveSrc = readSrc('sync/archive-guides.js');

    expect(panelSrc).toContain('Use Study Guides (Fallback)');
    expect(panelSrc).toContain('External Study Guides');
    expect(panelSrc).toContain('Auto-fetch study guides when missing');
    expect(panelSrc).toContain('id="study-guide-status-indicator"');
    expect(panelSrc).toContain('id="study-guide-match-badge"');
    expect(panelSrc).not.toMatch(/amauoed\.com|jennysonline|Jenny/i);
    expect(modalsSrc).toContain('Auto-check online study guides');
    expect(modalsSrc).not.toMatch(/AMAUOED|Jenny|jennysonline/);
    expect(promptsSrc).toContain('Study Guide • 95% Probability');
    expect(archiveSrc).toContain("source: 'study_guide_archive'");

    const html = `
      <div class="que multichoice" id="q1">
        <div class="formulation">
          <div class="qtext">Which diagram shows object interactions over time?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q1" value="0"><label>a. Sequence Diagram</label></div>
            <div class="r1"><input type="radio" name="q1" value="1"><label>b. Class Diagram</label></div>
          </div>
        </div>
      </div>
    `;
    const harness = createSolverHarness({ html, autoPickQuiz: false, autoQuizMode: false });
    const getStudyGuideInfo = harness.sandbox.getStudyGuideInfo as (item: Record<string, unknown>) => { label: string; url: string | null } | null;
    const resolveCandidateSourceMeta = harness.sandbox.resolveCandidateSourceMeta as (item: Record<string, unknown>) => { sourceLabel: string; sourceUrl: string | null };

    expect(getStudyGuideInfo({ source: 'study_guide' })).toEqual({ label: 'Study Guide', url: null });
    expect(getStudyGuideInfo({ source: 'amauoed' })).toEqual({ label: 'Study Guide', url: null });
    expect(getStudyGuideInfo({ source: 'study_guide_archive' })).toEqual({ label: 'Uncategorized Archive', url: null });
    expect(getStudyGuideInfo({ source: 'jennysonline' })).toEqual({ label: 'Uncategorized Archive', url: null });
    expect(resolveCandidateSourceMeta({ verified: false, source: 'study_guide' }).sourceUrl).toBeNull();

    harness.highlightQuizAnswers(
      [
        {
          qRaw: 'Which diagram shows object interactions over time?',
          qNorm: 'which diagram shows object interactions over time',
          ansRaw: 'Sequence Diagram',
          ansNorm: 'sequence diagram',
          verified: false,
          source: 'study_guide',
          evidenceType: 'study_guide_candidate',
        },
      ],
      false,
      true,
    );
    const badge = harness.document.querySelector('.amaes-badge-study-guide');
    expect(badge).not.toBeNull();
    expect(badge?.tagName.toLowerCase()).toBe('span');
    expect(badge?.textContent).toContain('Study Guide');
  });
});
