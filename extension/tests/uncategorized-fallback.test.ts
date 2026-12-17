import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';
import {
  buildUncategorizedIndex,
  ensureLoaded,
  isEligibleForUncategorizedFallback,
  lookupUncategorizedBatch,
  lookupUncategorizedQuestion,
  normalizeQuestionKey,
  resetUncategorizedDbCacheForTests,
  TTL_MS,
  UNCATEGORIZED_CACHE_KEY,
  UNCATEGORIZED_DB_NAME,
  UNCATEGORIZED_SOURCE_URLS,
  UNCATEGORIZED_STORE_NAME,
  type UncategorizedEntry,
} from '../utils/uncategorized-db';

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
    setItem: vi.fn((k: string, v: string) => {
      map.set(k, String(v));
    }),
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
    _map: map,
  };
}

function createFakeIndexedDB() {
  const databases = new Map<string, Map<string, Map<string, unknown>>>();

  const factory = {
    open(name: string) {
      const req: Record<string, unknown> = {
        result: null,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };

      queueMicrotask(() => {
        let stores = databases.get(name);
        const needsUpgrade = !stores;
        if (!stores) {
          stores = new Map();
          databases.set(name, stores);
        }

        const db = {
          name,
          objectStoreNames: {
            contains: (storeName: string) => stores!.has(storeName),
          },
          createObjectStore: (storeName: string) => {
            if (!stores!.has(storeName)) {
              stores!.set(storeName, new Map());
            }
            return {};
          },
          transaction: (storeName: string) => {
            const storeMap = stores!.get(storeName);
            const tx: Record<string, unknown> = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore: () => ({
                get: (key: string) => {
                  const getReq: Record<string, unknown> = {
                    result: undefined,
                    error: null,
                    onsuccess: null,
                    onerror: null,
                  };
                  queueMicrotask(() => {
                    getReq.result = storeMap ? storeMap.get(key) : undefined;
                    if (typeof getReq.onsuccess === 'function') {
                      (getReq.onsuccess as () => void)();
                    }
                    if (typeof tx.oncomplete === 'function') {
                      (tx.oncomplete as () => void)();
                    }
                  });
                  return getReq;
                },
                put: (value: unknown, key: string) => {
                  const putReq: Record<string, unknown> = {
                    result: key,
                    error: null,
                    onsuccess: null,
                    onerror: null,
                  };
                  queueMicrotask(() => {
                    if (storeMap) {
                      storeMap.set(key, structuredClone(value));
                    }
                    if (typeof putReq.onsuccess === 'function') {
                      (putReq.onsuccess as () => void)();
                    }
                    if (typeof tx.oncomplete === 'function') {
                      (tx.oncomplete as () => void)();
                    }
                  });
                  return putReq;
                },
              }),
            };
            return tx;
          },
          close: () => {},
        };

        req.result = db;
        if (needsUpgrade && typeof req.onupgradeneeded === 'function') {
          (req.onupgradeneeded as () => void)();
        }
        if (typeof req.onsuccess === 'function') {
          (req.onsuccess as () => void)();
        }
      });

      return req as unknown as IDBOpenDBRequest;
    },
  };

  return {
    idb: factory as unknown as IDBFactory,
    databases,
    readRaw(dbName: string, storeName: string, key: string) {
      return databases.get(dbName)?.get(storeName)?.get(key);
    },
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

function createSolverHarness(options: {
  html: string;
  autoPickQuiz?: boolean;
  autoQuizMode?: boolean;
  autoPickStudyGuideFallback?: boolean;
  isRestrictedCourse?: boolean;
  subjectCode?: string;
  sharingDisabledCourses?: string[];
  lookupUncategorized?: (questions: string[]) => Promise<Record<string, unknown>>;
}) {
  const { window, document, urlObj } = createLinkedomEnv(
    'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=303&cmid=77',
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

  const subjectCode = options.subjectCode || 'CS6302';
  const localStorage = makeMemoryStorage(
    options.isRestrictedCourse
      ? {
          [`amaes_course_reviewability_${subjectCode.toUpperCase()}`]: JSON.stringify({
            status: 'restricted-observed',
            observedAt: Date.now(),
          }),
        }
      : {},
  );
  const sessionStorage = makeMemoryStorage();
  const evidenceLog: Array<{ answer: string; source: string; verified: boolean }> = [];
  const winObj: Record<string, unknown> = {
    location: urlObj,
    addEventListener: () => {},
  };
  if (options.lookupUncategorized) {
    winObj.__amaesLookupUncategorized = options.lookupUncategorized;
  }

  const sandbox: Record<string, unknown> = {
    document,
    window: winObj,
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
    ANSWER_SHARING_DISABLED_COURSES: new Set((options.sharingDisabledCourses || []).map((c) => c.toUpperCase())),
    ICONS: { xCircle: 'X', checkCircle: 'OK', target: 'T', gemini: 'G', copy: 'C', rotateCcw: 'R', external: 'EXT', lightbulb: 'LB' },
    autoPickQuiz: options.autoPickQuiz ?? true,
    autoQuizMode: options.autoQuizMode ?? true,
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
    detectCourseInfo: () => ({ subjectCode: options.subjectCode || 'CS6302' }),
    isCourseNonReviewable: () => Boolean(options.isRestrictedCourse),
    isAutoQuizPausedState: () => false,
    isQuestionManuallyEdited: () => false,
    isQuestionAnswered: (que: Element) => Boolean(que.querySelector('input:checked')),
    getRemoteRule: (_k: string, d: unknown) => d,
    getStoredAmauoedUrl: () => 'https://amauoed.com/courses/cs/test',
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
    escapeHtml: (s: string) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;'),
    setQuestionAiTag: () => {},
    updateQuestionAiDrawerState: () => {},
    extractQuestionData: (que: Element) => ({
      qText: que.querySelector('.qtext')?.textContent || '',
      choices: Array.from(que.querySelectorAll('.answer label')).map((l) => l.textContent || ''),
    }),
    getCachedAiAnswer: () => null,
    isChoiceRowEliminated: () => false,
    mergeAnswersIntoCache: () => {},
    setTimeout,
    clearTimeout,
  };
  if (options.lookupUncategorized) {
    sandbox.__amaesLookupUncategorized = options.lookupUncategorized;
  }

  vm.createContext(sandbox);
  vm.runInContext(
    `${detSlice}\n${cleanSlice}\n${idTypeSlice}\n${solverSrc}`,
    sandbox,
    { filename: 'uncategorized-solver-slice.js' },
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
    isAutoSelectableCandidate: sandbox.isAutoSelectableCandidate as (item: unknown) => boolean,
    isConfirmedCandidate: sandbox.isConfirmedCandidate as (item: unknown) => boolean,
  };
}

afterEach(() => {
  resetUncategorizedDbCacheForTests();
  vi.restoreAllMocks();
});

describe('Uncategorized Archive Guardrails (Section 4.2)', () => {
  it('rejects short (< 30 chars), low-token (< 5 words), conflicted, truncated, excelDateSuspect, and short bare boolean entries', () => {
    // < 30 chars
    expect(
      isEligibleForUncategorizedFallback({
        question: 'Short question here now?',
        answer: 'Some answer',
      }),
    ).toBe(false);

    // >= 30 chars but < 5 words
    expect(
      isEligibleForUncategorizedFallback({
        question: 'Supercalifragilisticexpialidocious internationalization thermodynamics?',
        answer: 'Long word answer',
      }),
    ).toBe(false);

    // conflicted: true
    expect(
      isEligibleForUncategorizedFallback({
        question: 'Which architectural pattern separates business logic from presentation views cleanly?',
        answer: 'Model View Controller',
        conflicted: true,
      }),
    ).toBe(false);

    // truncated: true
    expect(
      isEligibleForUncategorizedFallback({
        question: 'Which architectural pattern separates business logic from presentation views cleanly?',
        answer: 'Model View Controller',
        truncated: true,
      }),
    ).toBe(false);

    // excelDateSuspect: true
    expect(
      isEligibleForUncategorizedFallback({
        question: 'Evaluate the exponential expression three raised to the negative fourth power.',
        answer: 'Jan-81',
        excelDateSuspect: true,
      }),
    ).toBe(false);

    // Bare TRUE/FALSE with < 45 chars
    expect(
      isEligibleForUncategorizedFallback({
        question: 'A stack uses FIFO ordering for operations.',
        answer: 'FALSE',
      }),
    ).toBe(false);

    // Bare T/F with >= 45 chars but < 7 tokens
    expect(
      isEligibleForUncategorizedFallback({
        question: 'Microarchitecture hyperthreading virtualization synchronization determinism.',
        answer: 'T',
      }),
    ).toBe(false);

    // Long specific bare TRUE/FALSE (>= 45 chars and >= 7 tokens) is allowed as display-only
    expect(
      isEligibleForUncategorizedFallback({
        question: 'In relational database normalization, third normal form eliminates transitive functional dependencies.',
        answer: 'TRUE',
      }),
    ).toBe(true);

    // Valid long clean non-boolean question (>= 30 chars and >= 5 tokens)
    expect(
      isEligibleForUncategorizedFallback({
        question: 'Which protocol translates domain names into numerical IP addresses?',
        answer: 'Domain Name System',
      }),
    ).toBe(true);
  });

  it('normalizes question keys and returns strict unverified metadata on lookupUncategorizedQuestion', () => {
    const entries: UncategorizedEntry[] = [
      {
        question: '  Which protocol translates domain names into numerical IP addresses?  ',
        answer: 'Domain Name System',
      },
      {
        question: 'Which sorting algorithm guarantees O(n log n) worst-case running time?',
        answer: 'Merge Sort',
      },
      {
        question: 'Which sorting algorithm guarantees O(n log n) worst-case running time?!',
        answer: 'Quick Sort',
      },
    ];

    const index = buildUncategorizedIndex(entries);
    expect(normalizeQuestionKey('  Hello   World?!; ')).toBe('hello world');

    const match = lookupUncategorizedQuestion(
      'which protocol translates   domain names into numerical ip addresses.',
      index,
    );
    expect(match).toEqual({
      question: 'Which protocol translates domain names into numerical IP addresses?',
      answer: 'Domain Name System',
      verified: false,
      source: 'uncategorized_archive',
      evidenceType: 'uncategorized_fallback',
    });

    // Runtime duplicate with conflicting answers must be auto-quarantined and rejected
    const conflictedMatch = lookupUncategorizedQuestion(
      'Which sorting algorithm guarantees O(n log n) worst-case running time?',
      index,
    );
    expect(conflictedMatch).toBeNull();
  });
});

describe('Extension IndexedDB Cache & Lazy Fetch', () => {
  it('fetches lazily on demand, caches in IndexedDB (zero localStorage or GM_setValue writes), deduplicates concurrent loads, and falls back to secondary URL', async () => {
    const fakeIdb = createFakeIndexedDB();
    const localStorageSpy = makeMemoryStorage();
    const gmSetValueSpy = vi.fn();
    (globalThis as Record<string, unknown>).localStorage = localStorageSpy;
    (globalThis as Record<string, unknown>).GM_setValue = gmSetValueSpy;

    const samplePayload = {
      subjectCode: 'UNCATEGORIZED',
      questions: [
        {
          question: 'Which software lifecycle model explicitly incorporates iterative risk analysis in every cycle?',
          answer: 'Spiral Model',
          verified: false,
          source: 'jennysonline_global',
          evidenceType: 'uncategorized_fallback',
        },
      ],
    };

    const fetchCalls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      fetchCalls.push(url);
      if (url === UNCATEGORIZED_SOURCE_URLS[0]) {
        return { ok: false, status: 503, json: async () => ({}) } as Response;
      }
      return { ok: true, status: 200, json: async () => samplePayload } as Response;
    }) as unknown as typeof fetch;

    // Empty batch must NOT trigger any fetch (truly lazy)
    const emptyMatches = await lookupUncategorizedBatch([], {
      indexedDB: fakeIdb.idb,
      fetchFn: mockFetch,
    });
    expect(emptyMatches).toEqual({});
    expect(fetchCalls).toHaveLength(0);

    // Concurrent ensureLoaded calls share a single inFlightPromise
    const now = 1_700_000_000_000;
    const [mapA, mapB] = await Promise.all([
      ensureLoaded({ indexedDB: fakeIdb.idb, fetchFn: mockFetch, nowFn: () => now }),
      ensureLoaded({ indexedDB: fakeIdb.idb, fetchFn: mockFetch, nowFn: () => now }),
    ]);
    expect(mapA).toBe(mapB);
    expect(fetchCalls).toEqual([UNCATEGORIZED_SOURCE_URLS[0], UNCATEGORIZED_SOURCE_URLS[1]]);

    // Verify stored inside IndexedDB archive/v1 and ZERO writes to localStorage or GM_setValue
    const stored = fakeIdb.readRaw(UNCATEGORIZED_DB_NAME, UNCATEGORIZED_STORE_NAME, UNCATEGORIZED_CACHE_KEY) as {
      savedAt: number;
      entries: UncategorizedEntry[];
    };
    expect(stored).toBeDefined();
    expect(stored.savedAt).toBe(now);
    expect(stored.entries).toHaveLength(1);
    expect(localStorageSpy.setItem).not.toHaveBeenCalled();
    expect(gmSetValueSpy).not.toHaveBeenCalled();

    // Cold memory reload within 14-day TTL reads from IndexedDB with zero network requests
    resetUncategorizedDbCacheForTests();
    const fetchAfterCache = vi.fn(async () => {
      throw new Error('Should not hit network while IndexedDB cache is fresh');
    }) as unknown as typeof fetch;

    const matches = await lookupUncategorizedBatch(
      ['Which software lifecycle model explicitly incorporates iterative risk analysis in every cycle?'],
      {
        indexedDB: fakeIdb.idb,
        fetchFn: fetchAfterCache,
        nowFn: () => now + TTL_MS - 10_000,
      },
    );
    expect(fetchAfterCache).not.toHaveBeenCalled();
    expect(matches['Which software lifecycle model explicitly incorporates iterative risk analysis in every cycle?']).toEqual({
      question: 'Which software lifecycle model explicitly incorporates iterative risk analysis in every cycle?',
      answer: 'Spiral Model',
      verified: false,
      source: 'uncategorized_archive',
      evidenceType: 'uncategorized_fallback',
    });

    // After 14-day TTL expires while offline, gracefully falls back to stale IndexedDB cache
    resetUncategorizedDbCacheForTests();
    const offlineFetch = vi.fn(async () => {
      throw new Error('Network offline');
    }) as unknown as typeof fetch;

    const staleMatches = await lookupUncategorizedBatch(
      ['Which software lifecycle model explicitly incorporates iterative risk analysis in every cycle?'],
      {
        indexedDB: fakeIdb.idb,
        fetchFn: offlineFetch,
        nowFn: () => now + TTL_MS + 60_000,
      },
    );
    expect(offlineFetch).toHaveBeenCalledTimes(2);
    expect(
      staleMatches['Which software lifecycle model explicitly incorporates iterative risk analysis in every cycle?']?.answer,
    ).toBe('Spiral Model');
  });
});

describe('solver.js Strict Display-Only Enforcement & Course-First Precedence', () => {
  it('enforces strict autoSelect: false for jennysonline_global / uncategorized_fallback on radio, checkbox, and text inputs even when all auto-pick toggles are true', () => {
    const html = `
      <div class="que multichoice" id="q1">
        <div class="formulation">
          <div class="qtext">Which transport layer protocol provides connection-oriented reliable byte streams?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q1" value="0"><label>a. UDP</label></div>
            <div class="r1"><input type="radio" name="q1" value="1"><label>b. TCP</label></div>
          </div>
        </div>
      </div>
      <div class="que multichoice" id="q2">
        <div class="formulation">
          <div class="qtext">Select the data structure that follows Last In First Out ordering for element retrieval.</div>
          <div class="answer">
            <div class="r0"><input type="checkbox" name="q2_0" value="0"><label>a. Queue</label></div>
            <div class="r1"><input type="checkbox" name="q2_1" value="1"><label>b. Stack</label></div>
          </div>
        </div>
      </div>
      <div class="que shortanswer" id="q3">
        <div class="formulation">
          <div class="qtext">Name the primary protocol used for translating IPv4 addresses into MAC addresses on a LAN.</div>
          <div class="answer">
            <input type="text" name="q3_answer" value="">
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

    const uncatDb = [
      {
        qRaw: 'Which transport layer protocol provides connection-oriented reliable byte streams?',
        qNorm: 'which transport layer protocol provides connection-oriented reliable byte streams',
        ansRaw: 'TCP',
        ansNorm: 'tcp',
        verified: false,
        source: 'jennysonline_global',
        evidenceType: 'uncategorized_fallback',
      },
      {
        qRaw: 'Select the data structure that follows Last In First Out ordering for element retrieval.',
        qNorm: 'select the data structure that follows last in first out ordering for element retrieval',
        ansRaw: 'Stack',
        ansNorm: 'stack',
        verified: false,
        source: 'jennysonline_global',
        evidenceType: 'uncategorized_fallback',
      },
      {
        qRaw: 'Name the primary protocol used for translating IPv4 addresses into MAC addresses on a LAN.',
        qNorm: 'name the primary protocol used for translating ipv4 addresses into mac addresses on a lan',
        ansRaw: 'ARP',
        ansNorm: 'arp',
        verified: false,
        source: 'jennysonline_global',
        evidenceType: 'uncategorized_fallback',
      },
    ];

    expect(harness.isAutoSelectableCandidate(uncatDb[0])).toBe(false);
    expect(harness.isConfirmedCandidate({ ...uncatDb[0], verified: true })).toBe(false);

    harness.highlightQuizAnswers(uncatDb, true, true);

    // Zero inputs selected or filled
    const radios = Array.from(harness.document.querySelectorAll('input[type="radio"]')) as HTMLInputElement[];
    const checkboxes = Array.from(harness.document.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[];
    const textInput = harness.document.querySelector('input[type="text"]') as HTMLInputElement;

    expect(radios.every((r) => !r.checked)).toBe(true);
    expect(checkboxes.every((c) => !c.checked)).toBe(true);
    expect(textInput.value).toBe('');
    expect(harness.document.querySelectorAll('.amaes-highlighted-choice')).toHaveLength(0);
    expect(harness.evidenceLog).toHaveLength(0);

    // Display-only hints rendered on all 3 questions with clear unverified label
    const hints = Array.from(harness.document.querySelectorAll('.amaes-uncategorized-hint'));
    expect(hints).toHaveLength(3);
    expect(hints[0].getAttribute('data-amaes-source') ?? (hints[0] as HTMLElement).dataset?.amaesSource).toBe('jennysonline_global');
    expect(hints[0].textContent).toContain('Uncategorized Archive Hint (Unverified)');
    expect(hints[0].textContent).toContain('TCP');
    expect(hints[1].textContent).toContain('Stack');
    expect(hints[2].textContent).toContain('ARP');
  });

  it('enforces strict autoSelect: false and banner.dataset.amaesSource for uncategorized_archive', () => {
    const html = `
      <div class="que multichoice" id="q1">
        <div class="formulation">
          <div class="qtext">Which transport layer protocol provides connection-oriented reliable byte streams?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q1" value="0"><label>a. UDP</label></div>
            <div class="r1"><input type="radio" name="q1" value="1"><label>b. TCP</label></div>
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
    const uncatDb = [
      {
        qRaw: 'Which transport layer protocol provides connection-oriented reliable byte streams?',
        qNorm: 'which transport layer protocol provides connection-oriented reliable byte streams',
        ansRaw: 'TCP',
        ansNorm: 'tcp',
        verified: false,
        source: 'uncategorized_archive',
        evidenceType: 'uncategorized_fallback',
      },
    ];
    expect(harness.isAutoSelectableCandidate(uncatDb[0])).toBe(false);
    expect(harness.isConfirmedCandidate({ ...uncatDb[0], verified: true })).toBe(false);
    harness.highlightQuizAnswers(uncatDb, true, true);
    const radios = Array.from(harness.document.querySelectorAll('input[type="radio"]')) as HTMLInputElement[];
    expect(radios.every((r) => !r.checked)).toBe(true);
    const hint = harness.document.querySelector('.amaes-uncategorized-hint') as HTMLElement | null;
    expect(hint).not.toBeNull();
    expect(hint?.dataset?.amaesSource).toBe('uncategorized_archive');
  });

  it('invokes __amaesLookupUncategorized asynchronously once per unmatched question, renders escaped display-only hint, and never clicks inputs', async () => {
    const html = `
      <div class="que multichoice" id="q1">
        <div class="formulation">
          <div class="qtext">Which normal form removes partial dependencies on a composite primary key in a relational table?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q1" value="0"><label>a. First Normal Form</label></div>
            <div class="r1"><input type="radio" name="q1" value="1"><label>b. Second Normal Form</label></div>
          </div>
        </div>
      </div>
    `;

    const lookupSpy = vi.fn(async (questions: string[]) => ({
      [questions[0]]: {
        question: questions[0],
        answer: 'Second Normal Form <script>alert(1)</script>',
        verified: false,
        source: 'jennysonline_global',
        evidenceType: 'uncategorized_fallback',
      },
    }));

    const harness = createSolverHarness({
      html,
      autoPickQuiz: true,
      autoQuizMode: true,
      autoPickStudyGuideFallback: true,
      lookupUncategorized: lookupSpy,
    });

    // Run twice to confirm per-element deduplication via dataset.amaesUncatChecked = '1'
    harness.highlightQuizAnswers([], true, true);
    harness.highlightQuizAnswers([], true, true);

    await vi.waitFor(() => {
      expect(harness.document.querySelector('.amaes-uncategorized-hint')).not.toBeNull();
    });

    expect(lookupSpy).toHaveBeenCalledTimes(1);
    const que = harness.document.getElementById('q1') as HTMLElement;
    expect(que.dataset.amaesUncatChecked).toBe('1');

    // No radio selected
    const radios = Array.from(harness.document.querySelectorAll('input[type="radio"]')) as HTMLInputElement[];
    expect(radios.every((r) => !r.checked)).toBe(true);

    // Safe text rendering (no injected <script> element)
    const hint = harness.document.querySelector('.amaes-uncategorized-hint')!;
    expect(hint.querySelector('script')).toBeNull();
    expect(hint.textContent).toContain('Uncategorized Archive Hint (Unverified)');
    expect(hint.textContent).toContain('Second Normal Form <script>alert(1)</script>');
  });

  it('respects course-first precedence: verified or AMAUOED per-course matches prevent uncategorized fallback from running or overriding', async () => {
    const html = `
      <div class="que multichoice" id="q1">
        <div class="formulation">
          <div class="qtext">Which metric measures the average elapsed time between consecutive system failures?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q1" value="0"><label>a. Lines of Code</label></div>
            <div class="r1"><input type="radio" name="q1" value="1"><label>b. Mean Time Between Failures</label></div>
          </div>
        </div>
      </div>
      <div class="que multichoice" id="q2">
        <div class="formulation">
          <div class="qtext">Which lifecycle phase establishes software scope and stakeholder requirements initially?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q2" value="0"><label>a. Requirements Gathering</label></div>
            <div class="r1"><input type="radio" name="q2" value="1"><label>b. Retirement</label></div>
          </div>
        </div>
      </div>
    `;

    const lookupSpy = vi.fn(async () => ({}));
    const harness = createSolverHarness({
      html,
      autoPickQuiz: true,
      autoQuizMode: true,
      autoPickStudyGuideFallback: true,
      lookupUncategorized: lookupSpy,
    });

    const db = [
      {
        qRaw: 'Which metric measures the average elapsed time between consecutive system failures?',
        qNorm: 'which metric measures the average elapsed time between consecutive system failures',
        ansRaw: 'Mean Time Between Failures',
        ansNorm: 'mean time between failures',
        verified: true,
        confirmations: 3,
        source: 'review_screen',
        evidenceType: 'moodle_review',
      },
      {
        qRaw: 'Which metric measures the average elapsed time between consecutive system failures?',
        qNorm: 'which metric measures the average elapsed time between consecutive system failures',
        ansRaw: 'Lines of Code',
        ansNorm: 'lines of code',
        verified: false,
        source: 'jennysonline_global',
        evidenceType: 'uncategorized_fallback',
      },
      {
        qRaw: 'Which lifecycle phase establishes software scope and stakeholder requirements initially?',
        qNorm: 'which lifecycle phase establishes software scope and stakeholder requirements initially',
        ansRaw: 'Requirements Gathering',
        ansNorm: 'requirements gathering',
        verified: false,
        confirmations: 1,
        source: 'amauoed',
        evidenceType: 'study_guide_candidate',
      },
    ];

    const res = harness.highlightQuizAnswers(db, true, false);
    expect(res.matched).toBe(2);

    // Allow microtasks to settle
    await new Promise((r) => setTimeout(r, 10));

    expect(lookupSpy).not.toHaveBeenCalled();
    expect(harness.document.querySelectorAll('.amaes-uncategorized-hint')).toHaveLength(0);

    const q1Radios = Array.from(harness.document.querySelectorAll('#q1 input[type="radio"]')) as HTMLInputElement[];
    const q2Radios = Array.from(harness.document.querySelectorAll('#q2 input[type="radio"]')) as HTMLInputElement[];
    expect(q1Radios[1].checked).toBe(true);
    expect(q2Radios[0].checked).toBe(true);
  });

  it('never overrides wrongAnswers eliminations and respects isCourseNonReviewable and ANSWER_SHARING_DISABLED_COURSES', async () => {
    const html = `
      <div class="que multichoice" id="q1">
        <div class="formulation">
          <div class="qtext">Which sorting algorithm operates by repeatedly swapping adjacent out-of-order elements?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q1" value="0"><label>a. Merge Sort</label></div>
            <div class="r1"><input type="radio" name="q1" value="1"><label>b. Bubble Sort</label></div>
            <div class="r0"><input type="radio" name="q1" value="2"><label>c. Insertion Sort</label></div>
          </div>
        </div>
      </div>
    `;

    // 1. wrongAnswers elimination blocks matching uncategorized hint
    const elimLookup = vi.fn(async (questions: string[]) => ({
      [questions[0]]: {
        question: questions[0],
        answer: 'Merge Sort',
        verified: false,
        source: 'jennysonline_global',
        evidenceType: 'uncategorized_fallback',
      },
    }));
    const elimHarness = createSolverHarness({
      html,
      lookupUncategorized: elimLookup,
    });
    elimHarness.highlightQuizAnswers(
      [
        {
          qRaw: 'Which sorting algorithm operates by repeatedly swapping adjacent out-of-order elements?',
          qNorm: 'which sorting algorithm operates by repeatedly swapping adjacent out-of-order elements',
          ansRaw: '',
          ansNorm: '',
          verified: false,
          wrongAnswerEvidence: true,
          evidenceType: 'moodle_review_elimination',
          wrongAnswers: [{ text: 'Merge Sort', norm: 'merge sort', count: 1, sources: ['Review'] }],
        },
      ],
      true,
      false,
    );
    await new Promise((r) => setTimeout(r, 15));
    expect(elimLookup).toHaveBeenCalledTimes(1);
    expect(elimHarness.document.querySelector('.amaes-uncategorized-hint')).toBeNull();

    // 2. isCourseNonReviewable blocks lookup completely
    const restrictedLookup = vi.fn(async () => ({}));
    const restrictedHarness = createSolverHarness({
      html,
      isRestrictedCourse: true,
      lookupUncategorized: restrictedLookup,
    });
    restrictedHarness.highlightQuizAnswers([], true, false);
    await new Promise((r) => setTimeout(r, 15));
    expect(restrictedLookup).not.toHaveBeenCalled();

    // 3. ANSWER_SHARING_DISABLED_COURSES blocks lookup completely
    const disabledLookup = vi.fn(async () => ({}));
    const disabledHarness = createSolverHarness({
      html,
      subjectCode: 'CS9999',
      sharingDisabledCourses: ['CS9999'],
      lookupUncategorized: disabledLookup,
    });
    disabledHarness.highlightQuizAnswers([], true, false);
    await new Promise((r) => setTimeout(r, 15));
    expect(disabledLookup).not.toHaveBeenCalled();
  });
});
