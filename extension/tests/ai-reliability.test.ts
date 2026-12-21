import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

const EXT_DIR = path.resolve(import.meta.dirname, '..');
const SRC_DIR = path.join(EXT_DIR, 'toolkit-src');
const BUNDLE_PATH = path.join(EXT_DIR, 'utils', 'toolkit-bundle.js');

function readExtFile(relPath: string): string {
  return fs.readFileSync(path.join(EXT_DIR, relPath), 'utf8');
}

function listJsFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listJsFilesRecursive(full));
    } else if (entry.isFile() && /\.(js|ts|mjs)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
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

function makeToolkitStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get: (k: string, def: unknown = null) => (map.has(k) ? map.get(k)! : def),
    set: (k: string, v: unknown) => {
      map.set(k, typeof v === 'string' ? v : JSON.stringify(v));
    },
    remove: (k: string) => {
      map.delete(k);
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
  if (window.HTMLSelectElement) {
    Object.defineProperty(window.HTMLSelectElement.prototype, 'value', {
      get() {
        const opts = Array.from(this.querySelectorAll('option')) as HTMLOptionElement[];
        const sel = opts.find((o) => o.hasAttribute('selected') || o.selected);
        const target = sel || opts[0];
        return target ? (target.getAttribute('value') ?? target.value ?? '') : '';
      },
      set(val: string) {
        const strVal = String(val ?? '');
        const opts = Array.from(this.querySelectorAll('option')) as HTMLOptionElement[];
        const target = opts.find((opt) => (opt.getAttribute('value') ?? opt.value ?? '') === strVal);
        if (target) {
          target.selected = true;
        }
      },
      configurable: true,
    });
  }
  return { window, document, urlObj: new URL(url) };
}

function loadDetectorSlice(): string {
  const detSrc = readExtFile('toolkit-src/moodle/detector.js');
  const start = detSrc.indexOf('    function normalizeText(');
  const end = detSrc.indexOf('    // Auto-closes Moodle 4', start);
  if (start < 0 || end <= start) throw new Error('Could not slice detector.js');
  return detSrc.slice(start, end);
}

function loadThemeAiSlice(): string {
  const themeSrc = readExtFile('toolkit-src/ui/theme.js');
  const start = themeSrc.indexOf('    const GEMINI_API_KEY_STORAGE_KEY =');
  const end = themeSrc.indexOf('    function isChoiceRowEliminated(', start);
  if (start < 0 || end <= start) throw new Error('Could not slice theme.js');
  return themeSrc.slice(start, end);
}

function loadDiagnosticsCleanSlice(): string {
  const diagSrc = readExtFile('toolkit-src/dev/diagnostics.js');
  const start = diagSrc.indexOf('    const SUP_MAP =');
  const end = diagSrc.indexOf('    // Fetch or convert an image URL', start);
  if (start < 0 || end <= start) throw new Error('Could not slice diagnostics.js');
  return diagSrc.slice(start, end);
}

function loadAutoSelectFromAiClipboardSlice(): string {
  const solverSrc = readExtFile('toolkit-src/quiz/solver.js');
  const start = solverSrc.indexOf('    async function autoSelectFromAiClipboard(');
  const end = solverSrc.indexOf('    // Quiz & Exam Sequential Cycle Navigation', start);
  if (start < 0 || end <= start) {
    throw new Error('Could not slice autoSelectFromAiClipboard from solver.js');
  }
  return solverSrc.slice(start, end);
}

function loadSolverInputHelpersSlice(): string {
  const solverSrc = readExtFile('toolkit-src/quiz/solver.js');
  const textStart = solverSrc.indexOf('    function getQuestionTextInputs(');
  const textEnd = solverSrc.indexOf('    function extractQuestionMatchPrompt(', textStart);
  const selStart = solverSrc.indexOf('    function safelySelectInput(');
  const selEnd = solverSrc.indexOf('    function isElementVisible(', selStart);
  if (textStart < 0 || textEnd <= textStart || selStart < 0 || selEnd <= selStart) {
    throw new Error('Could not slice solver.js input helpers');
  }
  return `${solverSrc.slice(textStart, textEnd)}\n${solverSrc.slice(selStart, selEnd)}`;
}

function createGeminiHarness(options: {
  html?: string;
  toolkitInit?: Record<string, string>;
  localInit?: Record<string, string>;
  sessionInit?: Record<string, string>;
  overrides?: Record<string, unknown>;
} = {}) {
  const { window, document, urlObj } = createLinkedomEnv(
    'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=901&cmid=42',
    options.html || '',
  );
  const localStorage = makeMemoryStorage(options.localInit);
  const sessionStorage = makeMemoryStorage(options.sessionInit);
  const toolkitStorage = makeToolkitStorage(options.toolkitInit);

  const detSlice = loadDetectorSlice();
  const cleanSlice = loadDiagnosticsCleanSlice();
  const themeSlice = loadThemeAiSlice();
  const inputHelpersSlice = loadSolverInputHelpersSlice();
  const geminiSrc = readExtFile('toolkit-src/ai/gemini.js');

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
    AbortController,
    AbortSignal,
    URLSearchParams,
    TextEncoder,
    crypto: globalThis.crypto,
    localStorage,
    sessionStorage,
    toolkitStorage,
    CLIENT_VERSION: '0.1.11',
    COMMUNITY_RELAY_URL: 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev',
    communityRelayUrl: 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev',
    CONTRIBUTOR_ID_STORAGE_KEY: 'amaes_anonymous_contributor_id',
    getAnonymousContributorId: () => 'anon-contrib-1234',
    getQuizSessionKey: () => 'attempt_901',
    ICONS: { gemini: '', gear: '', external: '', alertTriangle: '', sparkles: '', copy: '', check: '' },
    autoQuizMode: true,
    setLog: () => {},
    log: () => {},
    logDebug: () => {},
    showToast: () => {},
    escapeHtml: (s: string) => String(s ?? ''),
    isFeatureDisabledByAdmin: () => false,
    isQuestionAnswered: (que: Element) =>
      Boolean(que.querySelector('.answer input[type="radio"]:checked, .answer input[type="checkbox"]:checked')),
    isChoiceRowEliminated: (row: Element) => Boolean(row?.classList?.contains('amaes-eliminated-choice')),
    getEliminatedChoicesForQuestion: () => new Set<string>(),
    detectCourseInfo: () => ({ subjectCode: 'CS6301', subjectName: 'Architecture', currentActivityTitle: 'Quiz 1' }),
    isCourseNonReviewable: () => false,
    isAutoQuizPausedState: () => false,
    isQuestionManuallyEdited: () => false,
    getRemoteRule: (_k: string, d: unknown) => d,
    getCachedAnswers: () => [],
    mergeAnswersIntoCache: () => {},
    recordAttemptAnswerEvidence: () => {},
    copyQuestionWithOptionalImage: async () => ({}),
    renderQuestionAnswerCopyCard: () => null,
    createAnswerCopyButton: () => document.createElement('button'),
    setActiveQuestion: () => {},
    updateQuestionAiDrawerState: () => {},
    extractQuestionData: (que: Element) => {
      const qText = (que.querySelector('.qtext')?.textContent || '').trim();
      const choices = Array.from(que.querySelectorAll('.answer label')).map((l) => (l.textContent || '').trim());
      return {
        qNum: '1',
        qText,
        choices,
        questionType: choices.length > 0 ? 'multichoice' : 'shortanswer',
        isShortAnswer: choices.length === 0,
      };
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    fetch: async () => {
      throw new Error('Unexpected live fetch in offline test');
    },
    ...options.overrides,
  };

  vm.createContext(sandbox);
  vm.runInContext(
    `${detSlice}\n${cleanSlice}\n${inputHelpersSlice}\n${themeSlice}\n${geminiSrc}`,
    sandbox,
    { filename: 'ai-reliability-gemini-harness.js' },
  );

  return { sandbox, document, window, localStorage, sessionStorage, toolkitStorage };
}

describe('AI reliability & TypeSafe Jev removal acceptance suite', () => {
  it('1. TypeSafe Jev removal: removes jev.js, host permission, and all active references while keeping standard providers & Community Shared AI', () => {
    expect(fs.existsSync(path.join(SRC_DIR, 'ai', 'jev.js'))).toBe(false);

    const wxtConfig = readExtFile('wxt.config.ts');
    expect(wxtConfig).not.toMatch(/typesafe|jev|systemone/i);
    expect(wxtConfig).toContain('https://generativelanguage.googleapis.com/*');
    expect(wxtConfig).toContain('https://api.anthropic.com/*');
    expect(wxtConfig).toContain('https://api.openai.com/*');

    const bundleCode = fs.readFileSync(BUNDLE_PATH, 'utf8');
    expect(bundleCode).not.toMatch(/jev|typesafe|systemone/i);

    const srcFiles = listJsFilesRecursive(SRC_DIR);
    expect(srcFiles.length).toBeGreaterThan(0);
    for (const filePath of srcFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content, `Active Jev reference in ${filePath}`).not.toMatch(/jev|typesafe|systemone/i);
    }

    expect(bundleCode).toContain('callSharedAiFallback');
    for (const provider of ['gemini', 'anthropic', 'openai', 'openai_compatible']) {
      expect(bundleCode).toContain(provider);
    }
  });

  it('2. C1: sends thinkingBudget: 0 and >=128/16 maxOutputTokens on Gemini 2.5+, extracts non-thought parts, rejects empty MAX_TOKENS without caching endpoint, and keeps 800ms backoff', async () => {
    const gmCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    let mockMode: 'multipart' | 'max_tokens_thought_only' | 'fail_once_then_ok' = 'multipart';
    let callCount = 0;

    const { sandbox, localStorage } = createGeminiHarness({
      toolkitInit: {
        amaes_gemini_api_key: 'AIzaTestKey123',
        amaes_ai_retry_count: '2',
      },
      overrides: {
        GM_xmlhttpRequest: (req: {
          url: string;
          data: string;
          onload?: (res: { status: number; statusText: string; responseText: string }) => void;
        }) => {
          callCount += 1;
          gmCalls.push({ url: req.url, body: JSON.parse(req.data) });

          if (mockMode === 'multipart') {
            req.onload?.({
              status: 200,
              statusText: 'OK',
              responseText: JSON.stringify({
                candidates: [
                  {
                    finishReason: 'STOP',
                    content: {
                      parts: [
                        { thought: true, text: 'Internal reasoning about memory types.' },
                        { text: 'b. ROM' },
                      ],
                    },
                  },
                ],
              }),
            });
            return;
          }

          if (mockMode === 'max_tokens_thought_only') {
            req.onload?.({
              status: 200,
              statusText: 'OK',
              responseText: JSON.stringify({
                candidates: [
                  {
                    finishReason: 'MAX_TOKENS',
                    content: {
                      parts: [{ thought: true, text: 'Truncated hidden thinking...' }],
                    },
                  },
                ],
              }),
            });
            return;
          }

          if (callCount === 1) {
            req.onload?.({
              status: 200,
              statusText: 'OK',
              responseText: JSON.stringify({
                candidates: [
                  {
                    finishReason: 'MAX_TOKENS',
                    content: { parts: [{ thought: true, text: 'thinking...' }] },
                  },
                ],
              }),
            });
          } else {
            req.onload?.({
              status: 200,
              statusText: 'OK',
              responseText: JSON.stringify({
                candidates: [
                  {
                    finishReason: 'STOP',
                    content: { parts: [{ text: 'b. ROM' }] },
                  },
                ],
              }),
            });
          }
        },
      },
    });

    const executeGeminiRequest = sandbox.executeGeminiRequest as (opts: Record<string, unknown>) => Promise<{
      success: boolean;
      text: string;
    }>;
    const callGeminiApi = sandbox.callGeminiApi as (opts: Record<string, unknown>) => Promise<{
      success: boolean;
      text: string;
    }>;

    // 2a. Gemini 2.5+ non-Pro request config & multi-part extraction
    const resMulti = await executeGeminiRequest({
      apiKey: 'AIzaTestKey123',
      prompt: 'Which is read-only?',
      model: 'gemini-2.5-flash',
    });
    expect(resMulti.success).toBe(true);
    expect(resMulti.text).toBe('b. ROM');
    const genCfg = gmCalls[0].body.generationConfig as {
      maxOutputTokens: number;
      thinkingConfig?: { thinkingBudget: number };
    };
    expect(genCfg.thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(genCfg.maxOutputTokens).toBeGreaterThanOrEqual(128);

    // Probe request respects >= 16 floor
    await executeGeminiRequest({
      apiKey: 'AIzaTestKey123',
      prompt: 'Ping',
      maxOutputTokens: 16,
      model: 'gemini-2.5-flash',
    });
    const probeCfg = gmCalls[1].body.generationConfig as { maxOutputTokens: number };
    expect(probeCfg.maxOutputTokens).toBeGreaterThanOrEqual(16);

    // 2b. MAX_TOKENS with only thought parts rejects & does NOT cascade remaining models or cache broken endpoint
    gmCalls.length = 0;
    mockMode = 'max_tokens_thought_only';
    await expect(callGeminiApi({ apiKey: 'AIzaTestKey123', prompt: 'Solve Q' })).rejects.toThrow(/EMPTY|MAX_TOKENS|empty output/i);
    expect(gmCalls).toHaveLength(1);
    expect(localStorage.getItem('amaes_gemini_working_endpoint')).toBeNull();

    // 2c. _executeGeminiQuestionInference preserves 800ms retry backoff after MAX_TOKENS empty output
    const delays: number[] = [];
    const realSetTimeout = setTimeout;
    const backoffHarness = createGeminiHarness({
      html: `
        <div class="que multichoice" id="q1">
          <div class="formulation">
            <div class="qtext">Which is non-volatile?</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="q1" value="0"><label>a. RAM</label></div>
              <div class="r1"><input type="radio" name="q1" value="1"><label>b. ROM</label></div>
            </div>
          </div>
        </div>
      `,
      toolkitInit: {
        amaes_gemini_api_key: 'AIzaTestKey123',
        amaes_ai_retry_count: '1',
      },
      overrides: {
        setTimeout: (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
          if (typeof ms === 'number') delays.push(ms);
          return realSetTimeout(fn, ms === 800 ? 1 : ms, ...args);
        },
        GM_xmlhttpRequest: (() => {
          let n = 0;
          return (req: { onload?: (r: { status: number; statusText: string; responseText: string }) => void }) => {
            n += 1;
            req.onload?.({
              status: 200,
              statusText: 'OK',
              responseText: JSON.stringify({
                candidates: [
                  n === 1
                    ? { finishReason: 'MAX_TOKENS', content: { parts: [{ thought: true, text: 'thinking' }] } }
                    : { finishReason: 'STOP', content: { parts: [{ text: 'b. ROM' }] } },
                ],
              }),
            });
          };
        })(),
      },
    });

    const que = backoffHarness.document.querySelector('#q1')!;
    const onSuccess = vi.fn();
    await (backoffHarness.sandbox.handleGeminiQuestionInference as (o: Record<string, unknown>) => Promise<void>)({
      que,
      qData: { qNum: '1', qText: 'Which is non-volatile?', choices: ['a. RAM', 'b. ROM'] },
      promptText: 'prompt',
      isManual: false,
      onSuccess,
    });
    expect(delays).toContain(800);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess.mock.calls[0][0].choiceIndex).toBe(1);
  });

  it('3. C3: runAutoQuizSolver and fastQuizMode background loop use Community Shared AI when unkeyed, skip getAiRateLimitStatus, and suppress setup modal when !isManual', async () => {
    const solverSrc = readExtFile('toolkit-src/quiz/solver.js');
    const autoSolveStart = solverSrc.indexOf('    async function runAutoQuizSolver(');
    const autoSolveEnd = solverSrc.indexOf('    // Evaluates attempt completeness on Quiz Summary Page', autoSolveStart);
    const autoSolveSlice = solverSrc.slice(autoSolveStart, autoSolveEnd);

    const { window, document, urlObj } = createLinkedomEnv(
      'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=501&cmid=77',
      `
        <div class="que multichoice" id="q1">
          <div class="formulation">
            <div class="qtext">Unknown question 1</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="q1" value="0"><label>a. Alpha</label></div>
              <div class="r1"><input type="radio" name="q1" value="1"><label>b. Beta</label></div>
            </div>
          </div>
        </div>
        <div class="que multichoice" id="q2">
          <div class="formulation">
            <div class="qtext">Unknown question 2</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="q2" value="0"><label>a. Gamma</label></div>
              <div class="r1"><input type="radio" name="q2" value="1"><label>b. Delta</label></div>
            </div>
          </div>
        </div>
      `,
    );

    const inferenceCalls: Array<{ id: string; isManual: boolean }> = [];
    const rateLimitSpy = vi.fn(() => ({ isLimited: true, remainingSec: 45 }));

    const solverSandbox: Record<string, unknown> = {
      document,
      window: { location: urlObj, addEventListener: () => {} },
      localStorage: makeMemoryStorage(),
      sessionStorage: makeMemoryStorage({ amaes_ai_cooldown_until: String(Date.now() + 60_000) }),
      Event: window.Event,
      ICONS: { stop: '', play: '', zap: '', gemini: '' },
      autoQuizMode: true,
      autoPickQuiz: true,
      autoPickStudyGuideFallback: false,
      autoNextQuiz: false,
      autoNextVerified: false,
      autoSubmitQuiz: false,
      fastQuizMode: true,
      aiQuizEnabled: true,
      aiAutoSelect: false,
      aiAutoNextOnAiAnswer: false,
      aiPromptHint: true,
      aiAutoCopyOnFail: false,
      autoCloudSync: false,
      isSolverRunning: false,
      isWaitingForUserAnswer: false,
      autoNextTimer: null,
      pageLoadSolverTimer: null,
      studyGuideFallbackRunPending: false,
      quizStudyGuideCheckedUrls: new Set<string>(),
      quizStudyGuideLoads: new Map<string, Promise<unknown>>(),
      isTermsAcknowledged: () => true,
      isFeatureDisabledByAdmin: () => false,
      checkIsQuizAttemptPage: () => true,
      detectCourseInfo: () => ({ subjectCode: 'CS6301' }),
      isCourseNonReviewable: () => false,
      ensureCourseReviewabilityStatus: async () => false,
      getCachedAnswers: () => [{ qRaw: 'Dummy', ansRaw: 'Dummy', verified: true }],
      highlightQuizAnswers: () => ({ matched: 0, total: 2 }),
      syncAutoQuizUI: () => {},
      getQuestionTextInputs: () => [],
      findQuizNextButton: () => null,
      areAllPageQuestionsAnswered: () => false,
      extractQuestionData: (que: Element) => ({
        qNum: que.id === 'q1' ? '1' : '2',
        qText: que.querySelector('.qtext')?.textContent || '',
        choices: Array.from(que.querySelectorAll('.answer label')).map((l) => l.textContent || ''),
        questionType: 'multichoice',
      }),
      shouldInjectAiContext: () => false,
      formatQuestionForAI: (que: Element) => que.querySelector('.qtext')?.textContent || '',
      copyQuestionWithOptionalImage: async () => ({}),
      setActiveQuestion: () => {},
      recordUnknownQuestionType: () => {},
      detectMoodleServerError: () => false,
      getQuizNavQuestionStates: () => ({}),
      isQuestionAnswered: () => false,
      isQuestionManuallyEdited: () => false,
      isAutoQuizPausedState: () => false,
      isEligibleForAiSolver: () => true,
      isChoiceRowEliminated: () => false,
      getActiveAiProvider: () => 'gemini',
      getAvailableAiKey: () => '',
      isSharedAiFallbackEnabled: () => true,
      isSharedAiPoolTemporarilyExhausted: () => false,
      getAiRateLimitStatus: rateLimitSpy,
      buildGeminiCompactPrompt: (qData: { qText: string }) => qData.qText,
      isAutoAiStopped: () => false,
      setQuestionAiTag: () => {},
      applyAiChoiceHighlight: () => {},
      updateQuestionAiDrawerState: () => {},
      recordAttemptAnswerEvidence: () => {},
      playToolkitSound: () => {},
      updateNextButtonIndicator: () => {},
      setLog: () => {},
      logDebug: (msg: string) => {
        if (String(msg).includes('Auto-Solver Error')) throw new Error(msg);
      },
      showToast: () => {},
      console,
      escapeHtml: (s: string) => s,
      setTimeout,
      clearTimeout,
      handleGeminiQuestionInference: async (opts: { que: Element; isManual: boolean }) => {
        inferenceCalls.push({ id: opts.que.id, isManual: opts.isManual });
      },
    };

    vm.createContext(solverSandbox);
    vm.runInContext(autoSolveSlice, solverSandbox, { filename: 'ai-reliability-c3-solver.js' });

    await (solverSandbox.runAutoQuizSolver as () => Promise<void>)();
    await new Promise((r) => setTimeout(r, 10));

    expect(rateLimitSpy).not.toHaveBeenCalled();
    expect(inferenceCalls).toEqual([
      { id: 'q1', isManual: false },
      { id: 'q2', isManual: false },
    ]);

    // Also verify _executeGeminiQuestionInference skips getAiRateLimitStatus with stale cooldown
    // and suppresses showGeminiSetupModal when !isManual and shared pool fails
    const modalSpy = vi.fn();
    const sharedFetchSpy = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: 'Pool busy' }),
    }));
    const geminiHarness = createGeminiHarness({
      html: `
        <div class="que multichoice" id="q1">
          <div class="formulation">
            <div class="qtext">Unknown question</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="q1" value="0"><label>a. Alpha</label></div>
              <div class="r1"><input type="radio" name="q1" value="1"><label>b. Beta</label></div>
            </div>
          </div>
        </div>
      `,
      toolkitInit: { amaes_shared_ai_fallback_enabled: 'true' },
      sessionInit: { amaes_ai_cooldown_until: String(Date.now() + 60_000) },
      overrides: {
        fetch: sharedFetchSpy,
      },
    });
    // Replace showGeminiSetupModal inside the VM context to spy on automatic suppression
    vm.runInContext('showGeminiSetupModal = __modalSpy;', Object.assign(geminiHarness.sandbox, { __modalSpy: modalSpy }));

    await (geminiHarness.sandbox.handleGeminiQuestionInference as (o: Record<string, unknown>) => Promise<void>)({
      que: geminiHarness.document.querySelector('#q1')!,
      qData: { qNum: '1', qText: 'Unknown question', choices: ['a. Alpha', 'b. Beta'] },
      promptText: 'prompt',
      isManual: false,
    });

    expect(sharedFetchSpy).toHaveBeenCalledTimes(1);
    expect(modalSpy).not.toHaveBeenCalled();
  });

  it('4. C6: scopes modelHint per provider, strips leading models/ on Gemini, switches hints on modal provider change, and clears Gemini modelHintVal on save', async () => {
    const { sandbox, document, toolkitStorage } = createGeminiHarness({
      toolkitInit: {
        amaes_ai_provider: 'openai',
        amaes_ai_keys_by_provider: JSON.stringify({ openai: ['sk-openai-test'], gemini: ['AIzaTestKey'] }),
      },
    });

    const normalizeModelHint = sandbox.normalizeModelHintForProvider as (p: string, h: string) => string;
    const isCompatible = sandbox.isModelHintCompatibleWithProvider as (p: string, h: string) => boolean;
    const setAiModelHint = sandbox.setAiModelHint as (v: string, p?: string) => void;
    const getAiModelHint = sandbox.getAiModelHint as (p?: string) => string;

    expect(normalizeModelHint('gemini', 'models/gemini-2.5-flash')).toBe('gemini-2.5-flash');
    expect(isCompatible('gemini', 'models/gemini-2.5-flash')).toBe(true);
    expect(isCompatible('gemini', 'gpt-4o-mini')).toBe(false);
    expect(isCompatible('anthropic', 'claude-3-5-haiku-latest')).toBe(true);
    expect(isCompatible('anthropic', 'gemini-2.5-flash')).toBe(false);
    expect(isCompatible('openai', 'gpt-4o-mini')).toBe(true);

    setAiModelHint('gpt-4o-mini', 'openai');
    setAiModelHint('claude-3-5-haiku-latest', 'anthropic');
    setAiModelHint('models/gemini-2.5-flash', 'gemini');
    expect(getAiModelHint('openai')).toBe('gpt-4o-mini');
    expect(getAiModelHint('anthropic')).toBe('claude-3-5-haiku-latest');
    expect(getAiModelHint('gemini')).toBe('gemini-2.5-flash');

    // Incompatible hint is rejected/cleared
    setAiModelHint('gpt-4o-mini', 'gemini');
    expect(getAiModelHint('gemini')).toBe('');

    // Setup modal provider change & save behavior
    (sandbox.showGeminiSetupModal as () => void)();
    const providerSelect = document.querySelector('#amaes-ai-provider-select') as HTMLSelectElement;
    const modelHintInput = document.querySelector('#amaes-ai-model-hint') as HTMLInputElement;
    const testSaveBtn = document.querySelector('#amaes-gemini-btn-test-save') as HTMLButtonElement;

    expect(providerSelect.value).toBe('openai');
    expect(modelHintInput.value).toBe('gpt-4o-mini');

    providerSelect.value = 'anthropic';
    providerSelect.onchange?.(new Event('change'));
    expect(modelHintInput.value).toBe('claude-3-5-haiku-latest');

    // Switching to Gemini clears visible hint input (even if user had typed a stale value before switching/saving)
    providerSelect.value = 'gemini';
    providerSelect.onchange?.(new Event('change'));
    expect(modelHintInput.value).toBe('');

    // Inject a stale non-empty hint on Gemini before clicking Save -> must be cleared on save
    modelHintInput.value = 'gpt-4o-mini';
    setAiModelHint('models/gemini-2.5-flash', 'gemini');
    await (testSaveBtn.onclick as ((e?: unknown) => Promise<void>))({});

    expect(getAiModelHint('gemini')).toBe('');
    const storedByProv = JSON.parse(String(toolkitStorage.get('amaes_ai_model_hints_by_provider') || '{}'));
    expect(storedByProv.gemini).toBeUndefined();
    expect(storedByProv.openai).toBe('gpt-4o-mini');
  });

  it('5. C7: uses per-attempt timeout controllers, stops 5xx/timeout 6-model cascade, cleans abort listeners on settle, and passes non-aborted signal to callSharedAiFallback', async () => {
    // 5a. callGeminiApi stops immediately on 500 without cascading all 6 models
    const candidateCalls: string[] = [];
    const c7GateHarness = createGeminiHarness({
      toolkitInit: { amaes_gemini_api_key: 'AIzaTestKey' },
      overrides: {
        GM_xmlhttpRequest: (req: {
          url: string;
          onload?: (r: { status: number; statusText: string; responseText: string }) => void;
        }) => {
          candidateCalls.push(req.url);
          req.onload?.({
            status: 503,
            statusText: 'Service Unavailable',
            responseText: JSON.stringify({ error: { message: 'Backend overloaded' } }),
          });
        },
      },
    });
    await expect(
      (c7GateHarness.sandbox.callGeminiApi as (o: Record<string, unknown>) => Promise<unknown>)({
        apiKey: 'AIzaTestKey',
        prompt: 'Test',
      }),
    ).rejects.toThrow(/Backend overloaded|503/);
    expect(candidateCalls).toHaveLength(1);

    // 5b. executeGeminiRequest and executeJsonPostRequest remove abort listeners on settle (onload & onerror)
    for (const outcome of ['onload', 'onerror'] as const) {
      const listenerHarness = createGeminiHarness({
        overrides: {
          GM_xmlhttpRequest: (req: {
            onload?: (r: { status: number; statusText: string; responseText: string }) => void;
            onerror?: (e: { error: string }) => void;
          }) => {
            if (outcome === 'onload') {
              req.onload?.({
                status: 200,
                statusText: 'OK',
                responseText: JSON.stringify({
                  candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'a. OK' }] } }],
                }),
              });
            } else {
              req.onerror?.({ error: 'Network down' });
            }
          },
        },
      });
      const ctrl = new AbortController();
      const addSpy = vi.spyOn(ctrl.signal, 'addEventListener');
      const removeSpy = vi.spyOn(ctrl.signal, 'removeEventListener');

      const execGem = listenerHarness.sandbox.executeGeminiRequest as (o: Record<string, unknown>) => Promise<unknown>;
      if (outcome === 'onload') {
        await execGem({ apiKey: 'k', prompt: 'p', signal: ctrl.signal });
      } else {
        await expect(execGem({ apiKey: 'k', prompt: 'p', signal: ctrl.signal })).rejects.toThrow('Network down');
      }
      expect(addSpy).toHaveBeenCalledTimes(1);
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(removeSpy.mock.calls[0][1]).toBe(addSpy.mock.calls[0][1]);

      const postCtrl = new AbortController();
      const postAddSpy = vi.spyOn(postCtrl.signal, 'addEventListener');
      const postRemoveSpy = vi.spyOn(postCtrl.signal, 'removeEventListener');
      const execPost = listenerHarness.sandbox.executeJsonPostRequest as (o: Record<string, unknown>) => Promise<unknown>;
      if (outcome === 'onload') {
        await execPost({ url: 'https://api.openai.com/v1/chat/completions', headers: {}, bodyObj: {}, signal: postCtrl.signal });
      } else {
        await expect(
          execPost({ url: 'https://api.openai.com/v1/chat/completions', headers: {}, bodyObj: {}, signal: postCtrl.signal }),
        ).rejects.toThrow('Network down');
      }
      expect(postAddSpy).toHaveBeenCalledTimes(1);
      expect(postRemoveSpy).toHaveBeenCalledTimes(1);
      expect(postRemoveSpy.mock.calls[0][1]).toBe(postAddSpy.mock.calls[0][1]);
    }

    // 5c. Attempt 1 timeout preserves Attempt 2 retry with 800ms backoff, and Attempt 2 hitting 429 passes non-aborted signal to callSharedAiFallback
    const attemptSignals: boolean[] = [];
    let sharedSignalAborted: boolean | null = null;
    const delays: number[] = [];
    let attemptNum = 0;

    const retryHarness = createGeminiHarness({
      html: `
        <div class="que multichoice" id="q1">
          <div class="formulation">
            <div class="qtext">What is TCP?</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="q1" value="0"><label>a. Transport protocol</label></div>
              <div class="r1"><input type="radio" name="q1" value="1"><label>b. Physical cable</label></div>
            </div>
          </div>
        </div>
      `,
      toolkitInit: {
        amaes_gemini_api_key: 'AIzaTestKey',
        amaes_ai_retry_count: '1',
        amaes_shared_ai_fallback_enabled: 'true',
      },
      overrides: {
        setTimeout: (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
          if (typeof ms === 'number') delays.push(ms);
          const fastMs = ms === 8000 ? 15 : (ms === 800 ? 1 : ms);
          return setTimeout(fn, fastMs, ...args);
        },
        fetch: async (_url: string, init?: { signal?: AbortSignal }) => {
          sharedSignalAborted = Boolean(init?.signal?.aborted);
          return {
            ok: true,
            status: 200,
            json: async () => ({ text: 'a. Transport protocol' }),
          };
        },
      },
    });

    vm.runInContext(
      `callActiveAiProvider = async ({ signal }) => {
        return await __customProvider(signal);
      };`,
      Object.assign(retryHarness.sandbox, {
        __customProvider: (signal: AbortSignal) =>
          new Promise((_resolve, reject) => {
            attemptNum += 1;
            attemptSignals.push(signal.aborted);
            if (attemptNum === 1) {
              signal.addEventListener('abort', () => reject(new Error('Request aborted')), { once: true });
            } else {
              reject(new Error('429 RESOURCE_EXHAUSTED'));
            }
          }),
      }),
    );

    const onSuccess = vi.fn();
    await (retryHarness.sandbox.handleGeminiQuestionInference as (o: Record<string, unknown>) => Promise<void>)({
      que: retryHarness.document.querySelector('#q1')!,
      qData: { qNum: '1', qText: 'What is TCP?', choices: ['a. Transport protocol', 'b. Physical cable'] },
      promptText: 'prompt',
      isManual: false,
      onSuccess,
    });

    expect(attemptNum).toBe(2);
    expect(attemptSignals).toEqual([false, false]);
    expect(delays).toContain(800);
    expect(sharedSignalAborted).toBe(false);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('6. C8: Retry AI via manualSolveWithAi and showAiFallbackBar clears stale DOM markers and aiAnswerSessionCache and runs a fresh provider request', async () => {
    const providerPrompts: string[] = [];
    let responseIndex = 0;

    const harness = createGeminiHarness({
      html: `
        <div class="que multichoice" id="q1">
          <div class="formulation">
            <div class="amaes-ai-question-tag">Stale tag</div>
            <div class="qtext">Which layer routes packets?</div>
            <div class="answer">
              <div class="r0 amaes-ai-suggested-choice"><input type="radio" name="q1" value="0"><label>a. Data Link<span class="amaes-ai-suggested-badge">AI Suggestion (Gemini)</span></label></div>
              <div class="r1"><input type="radio" name="q1" value="1"><label>b. Network</label></div>
            </div>
          </div>
        </div>
      `,
      toolkitInit: {
        amaes_gemini_api_key: 'AIzaTestKey',
      },
    });

    vm.runInContext(
      `callActiveAiProvider = async ({ prompt }) => {
        __providerPrompts.push(prompt);
        const idx = __nextIdx();
        return { success: true, text: idx === 0 ? 'b. Network' : 'b. Network', endpoint: null };
      };`,
      Object.assign(harness.sandbox, {
        __providerPrompts: providerPrompts,
        __nextIdx: () => responseIndex++,
      }),
    );

    const que = harness.document.querySelector('#q1')!;
    const qData = {
      qNum: '1',
      qText: 'Which layer routes packets?',
      choices: ['a. Data Link', 'b. Network'],
      questionType: 'multichoice',
    };

    // Populate both memory and sessionStorage AI cache with stale answer
    (harness.sandbox.saveAiAnswerToCache as (q: unknown, m: unknown) => void)(qData, {
      choiceIndex: 0,
      choiceText: 'a. Data Link',
    });
    expect((harness.sandbox.getCachedAiAnswer as (q: unknown) => unknown)(qData)).not.toBeNull();

    // 6a. manualSolveWithAi passes bypassCache: true, clears stale markers/cache, and calls provider
    await (harness.sandbox.manualSolveWithAi as (el: Element) => Promise<void>)(que);
    expect(providerPrompts).toHaveLength(1);
    expect(que.querySelector('.r0')?.classList.contains('amaes-ai-suggested-choice')).toBe(false);
    expect(que.querySelector('.r1')?.classList.contains('amaes-ai-suggested-choice')).toBe(true);
    expect(que.querySelectorAll('.amaes-ai-suggested-badge')).toHaveLength(1);

    // 6b. showAiFallbackBar Retry AI button clears stale markers/cache and triggers fresh request
    (harness.sandbox.saveAiAnswerToCache as (q: unknown, m: unknown) => void)(qData, {
      choiceIndex: 0,
      choiceText: 'a. Data Link',
    });
    (harness.sandbox.showAiFallbackBar as (
      q: Element,
      qd: unknown,
      p: string,
      onRetry: () => Promise<void>,
      opts: Record<string, unknown>,
    ) => void)(
      que,
      qData,
      'prompt',
      async () => {
        await (harness.sandbox.handleGeminiQuestionInference as (o: Record<string, unknown>) => Promise<void>)({
          que,
          qData,
          promptText: 'retry-prompt',
          isManual: true,
          bypassCache: true,
        });
      },
      { reason: 'Temporary error' },
    );

    const retryBtn = que.querySelector('.amaes-ai-retry-btn') as HTMLButtonElement;
    expect(retryBtn).not.toBeNull();
    await (retryBtn.onclick as (e: unknown) => Promise<void>)({
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(providerPrompts).toHaveLength(2);
    expect(que.querySelector('.r1')?.classList.contains('amaes-ai-suggested-choice')).toBe(true);
  });

  it('7. C9: exact-before-letter matching, input-anchored choice rows, multi-select checkboxes, and safe input routing', async () => {
    const harness = createGeminiHarness({
      html: `
        <div class="que multichoice" id="q-exact">
          <div class="formulation">
            <div class="qtext">Pick exact match</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="qe" value="0"><label>a. Option Alpha</label></div>
              <div class="r1"><input type="radio" name="qe" value="1"><label>b. Option Beta</label></div>
              <div class="r0"><input type="radio" name="qe" value="2"><label>c. A network protocol</label></div>
              <div class="r1"><input type="radio" name="qe" value="3"><label>d. C++</label></div>
              <div class="r0"><input type="radio" name="qe" value="4"><label>e. E-learning</label></div>
            </div>
          </div>
        </div>
        <div class="que multichoice" id="q-dedup">
          <div class="formulation">
            <div class="qtext">Deduplicated rows</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="qd" value="0"><label>a. First</label></div>
              <div class="r1"><input type="radio" name="qd" value="1"><label>b. Second</label></div>
            </div>
          </div>
        </div>
        <div class="que multichoice" id="q-multi">
          <div class="formulation">
            <div class="qtext">Select all programming languages</div>
            <div class="answer">
              <div class="r0"><input type="checkbox" name="qm1" value="1"><label>a. Python</label></div>
              <div class="r1"><input type="checkbox" name="qm2" value="1"><label>b. HTML</label></div>
              <div class="r0"><input type="checkbox" name="qm3" value="1"><label>c. TypeScript</label></div>
            </div>
          </div>
        </div>
      `,
    });

    const matchFn = harness.sandbox.matchAiAnswerToChoice as (
      text: string,
      que: Element,
      qData: { choices: string[] },
    ) => { choiceIndex: number; matches?: Array<{ choiceIndex: number; input: HTMLInputElement; row: Element }> } | null;
    const getChoiceRows = harness.sandbox.getChoiceRows as (que: Element) => Element[];

    // Exact-before-letter matching at non-A/C/E indices
    const qExact = harness.document.querySelector('#q-exact')!;
    const exactChoices = ['a. Option Alpha', 'b. Option Beta', 'c. A network protocol', 'd. C++', 'e. E-learning'];
    const exactCases: Array<[string, number | null]> = [
      ['A network protocol', 2],
      ['C++', 3],
      ['E-learning', 4],
      ['It is a stack', null],
    ];
    for (const [aiText, expectedIdx] of exactCases) {
      const matched = matchFn(aiText, qExact, { choices: exactChoices });
      if (expectedIdx === null) {
        expect(matched, aiText).toBeNull();
      } else {
        expect(matched?.choiceIndex, aiText).toBe(expectedIdx);
      }
    }

    // Input-anchored row deduplication (div.r0 + child <label> must not double count)
    const qDedup = harness.document.querySelector('#q-dedup')!;
    expect(getChoiceRows(qDedup)).toHaveLength(2);

    // Multi-select checkboxes highlight and select all matched options via matched.matches + safelySelectInput
    const qMulti = harness.document.querySelector('#q-multi')!;
    const multiChoices = ['a. Python', 'b. HTML', 'c. TypeScript'];
    const multiMatch = matchFn('Python\nTypeScript', qMulti, { choices: multiChoices });
    expect(multiMatch?.matches?.map((m) => m.choiceIndex)).toEqual([0, 2]);

    // End-to-end manualSolveWithAi selects both checkboxes via safelySelectInput
    const selectedInputs: string[] = [];
    const multiHarness = createGeminiHarness({
      html: `
        <div class="que multichoice" id="q-multi">
          <div class="formulation">
            <div class="qtext">Select all programming languages</div>
            <div class="answer">
              <div class="r0"><input type="checkbox" name="qm1" value="1"><label>a. Python</label></div>
              <div class="r1"><input type="checkbox" name="qm2" value="1"><label>b. HTML</label></div>
              <div class="r0"><input type="checkbox" name="qm3" value="1"><label>c. TypeScript</label></div>
            </div>
          </div>
        </div>
        <div class="que shortanswer" id="q-short">
          <div class="info"><input type="image" class="questionflagimage"></div>
          <div class="formulation">
            <div class="qtext">Name the protocol</div>
            <div class="answer"><input type="text" class="form-control" name="qshort"></div>
          </div>
        </div>
      `,
      toolkitInit: {
        amaes_gemini_api_key: 'AIzaTestKey',
        amaes_ai_auto_select: 'true',
      },
      overrides: {
        aiAutoSelect: true,
      },
    });

    vm.runInContext(
      `const origSafelySelect = safelySelectInput;
       safelySelectInput = (inp) => { __selected.push(inp.name); return origSafelySelect(inp); };
       callActiveAiProvider = async ({ prompt }) => {
         return { success: true, text: prompt.includes('programming languages') ? 'Python\\nTypeScript' : 'TCP', endpoint: null };
       };`,
      Object.assign(multiHarness.sandbox, { __selected: selectedInputs }),
    );

    const mQue = multiHarness.document.querySelector('#q-multi')!;
    await (multiHarness.sandbox.manualSolveWithAi as (q: Element) => Promise<void>)(mQue);
    expect(selectedInputs).toEqual(['qm1', 'qm3']);
    expect(mQue.querySelectorAll('.amaes-ai-suggested-choice')).toHaveLength(2);
    expect((mQue.querySelector('input[name="qm1"]') as HTMLInputElement).checked).toBe(true);
    expect(Boolean((mQue.querySelector('input[name="qm2"]') as HTMLInputElement).checked)).toBe(false);
    expect((mQue.querySelector('input[name="qm3"]') as HTMLInputElement).checked).toBe(true);

    // Short-answer fill via gemini.js routes through getQuestionTextInputs + setInputValueWithEvents
    const sQue = multiHarness.document.querySelector('#q-short')!;
    const sInput = sQue.querySelector('input[name="qshort"]') as HTMLInputElement;
    const sEvents: string[] = [];
    sInput.addEventListener('input', () => sEvents.push('input'));
    sInput.addEventListener('change', () => sEvents.push('change'));
    sInput.addEventListener('blur', () => sEvents.push('blur'));
    await (multiHarness.sandbox.manualSolveWithAi as (q: Element) => Promise<void>)(sQue);
    expect(sInput.value).toBe('TCP');
    expect(sEvents).toEqual(['input', 'change', 'blur']);

    // Clipboard solver autoSelectFromAiClipboard exact-before-letter, multi-select, and safe text routing
    const exactClipFn = loadAutoSelectFromAiClipboardSlice();

    let clipText = '';
    const clipEnv = createLinkedomEnv(
      'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=902&cmid=42',
      `
        <div class="que multichoice" id="clip-exact">
          <div class="formulation">
            <div class="qtext">Select one</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="ce" value="0"><label>a. Option Alpha</label></div>
              <div class="r1"><input type="radio" name="ce" value="1"><label>b. Option Beta</label></div>
              <div class="r0"><input type="radio" name="ce" value="2"><label>c. A network protocol</label></div>
              <div class="r1"><input type="radio" name="ce" value="3"><label>d. C++</label></div>
            </div>
          </div>
        </div>
        <div class="que shortanswer" id="clip-short">
          <div class="info"><input type="image" class="questionflagimage"></div>
          <div class="formulation">
            <div class="qtext">Fill blank</div>
            <div class="answer"><input type="text" class="form-control" name="cs"></div>
          </div>
        </div>
      `,
    );

    const clipSandbox: Record<string, unknown> = {
      document: clipEnv.document,
      window: { location: clipEnv.urlObj },
      Event: clipEnv.window.Event,
      MouseEvent: clipEnv.window.MouseEvent,
      HTMLInputElement: clipEnv.window.HTMLInputElement,
      navigator: {
        clipboard: {
          readText: async () => clipText,
        },
      },
      autoNextQuiz: false,
      identifyQuestionType: () => 'multichoice',
      showToast: () => {},
      setLog: () => {},
      escapeHtml: (s: string) => s,
      scheduleAutoNextAfterAnswer: () => {},
    };
    vm.createContext(clipSandbox);
    vm.runInContext(
      `${loadDetectorSlice()}\n${loadDiagnosticsCleanSlice()}\n${loadSolverInputHelpersSlice()}\n${exactClipFn}`,
      clipSandbox,
    );

    const runClip = clipSandbox.autoSelectFromAiClipboard as (q: Element) => Promise<void>;
    const ceQue = clipEnv.document.querySelector('#clip-exact')!;

    // "It is a stack" must NOT select Option A
    clipText = 'It is a stack';
    await runClip(ceQue);
    expect(ceQue.querySelector('input:checked')).toBeNull();

    // "C++" placed at index 3 (Option D) matches exact text rather than Option C
    clipText = 'C++';
    await runClip(ceQue);
    expect((ceQue.querySelector('input[value="3"]') as HTMLInputElement).checked).toBe(true);

    // "A network protocol" placed at index 2 (Option C) matches exact text rather than Option A
    (ceQue.querySelector('input[value="3"]') as HTMLInputElement).checked = false;
    clipText = 'A network protocol';
    await runClip(ceQue);
    expect((ceQue.querySelector('input[value="2"]') as HTMLInputElement).checked).toBe(true);

    // Short-answer clipboard fill uses getQuestionTextInputs + setInputValueWithEvents
    const csQue = clipEnv.document.querySelector('#clip-short')!;
    const csInput = csQue.querySelector('input[name="cs"]') as HTMLInputElement;
    const csEvents: string[] = [];
    csInput.addEventListener('input', () => csEvents.push('input'));
    csInput.addEventListener('change', () => csEvents.push('change'));
    csInput.addEventListener('blur', () => csEvents.push('blur'));
    clipText = 'Answer: UDP';
    await runClip(csQue);
    expect(csInput.value).toBe('UDP');
    expect(csEvents).toEqual(['input', 'change', 'blur']);
  });

  it('8. C9 regressions: guards short/single-char choices from substring collision and preserves prefixed letter choices like B) Stack', async () => {
    const harness = createGeminiHarness({
      html: `
        <div class="que multichoice" id="q-single-abcd">
          <div class="formulation">
            <div class="qtext">Pick single letter</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="qa" value="0"><label>a. A</label></div>
              <div class="r1"><input type="radio" name="qa" value="1"><label>b. B</label></div>
              <div class="r0"><input type="radio" name="qa" value="2"><label>c. C</label></div>
              <div class="r1"><input type="radio" name="qa" value="3"><label>d. D</label></div>
            </div>
          </div>
        </div>
        <div class="que multichoice" id="q-elements">
          <div class="formulation">
            <div class="qtext">Chemical symbol</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="qel" value="0"><label>a. C</label></div>
              <div class="r1"><input type="radio" name="qel" value="1"><label>b. O</label></div>
              <div class="r0"><input type="radio" name="qel" value="2"><label>c. N</label></div>
              <div class="r1"><input type="radio" name="qel" value="3"><label>d. H</label></div>
            </div>
          </div>
        </div>
        <div class="que multichoice" id="q-bstack">
          <div class="formulation">
            <div class="qtext">Pick stack option</div>
            <div class="answer">
              <div class="r0"><input type="radio" name="qb" value="0"><label>a. Option Alpha</label></div>
              <div class="r1"><input type="radio" name="qb" value="1"><label>b. Option Beta</label></div>
              <div class="r0"><input type="radio" name="qb" value="2"><label>c. C++</label></div>
              <div class="r1"><input type="radio" name="qb" value="3"><label>d. B) Stack</label></div>
            </div>
          </div>
        </div>
        <div class="que multichoice" id="q-bstack-multi">
          <div class="formulation">
            <div class="qtext">Pick multiple options</div>
            <div class="answer">
              <div class="r0"><input type="checkbox" name="qbm1" value="1"><label>a. Option Alpha</label></div>
              <div class="r1"><input type="checkbox" name="qbm2" value="1"><label>b. Option Beta</label></div>
              <div class="r0"><input type="checkbox" name="qbm3" value="1"><label>c. C++</label></div>
              <div class="r1"><input type="checkbox" name="qbm4" value="1"><label>d. B) Stack</label></div>
            </div>
          </div>
        </div>
      `,
    });

    const matchFn = harness.sandbox.matchAiAnswerToChoice as (
      text: string,
      que: Element,
      qData: { choices: string[] },
    ) => { choiceIndex: number; matches?: Array<{ choiceIndex: number }> } | null;

    const abcdQue = harness.document.querySelector('#q-single-abcd')!;
    const abcdChoices = ['a. A', 'b. B', 'c. C', 'd. D'];
    expect(matchFn('It is a stack', abcdQue, { choices: abcdChoices })).toBeNull();

    const elemQue = harness.document.querySelector('#q-elements')!;
    const elemChoices = ['a. C', 'b. O', 'c. N', 'd. H'];
    expect(matchFn('Nitrogen', elemQue, { choices: elemChoices })).toBeNull();
    expect(matchFn('N', elemQue, { choices: elemChoices })?.choiceIndex).toBe(2);

    const bStackQue = harness.document.querySelector('#q-bstack')!;
    const bStackChoices = ['a. Option Alpha', 'b. Option Beta', 'c. C++', 'd. B) Stack'];
    expect(matchFn('B) Stack', bStackQue, { choices: bStackChoices })?.choiceIndex).toBe(3);
    expect(matchFn('d. B) Stack', bStackQue, { choices: bStackChoices })?.choiceIndex).toBe(3);
    expect(matchFn('B', bStackQue, { choices: bStackChoices })?.choiceIndex).toBe(1);

    const bStackMultiQue = harness.document.querySelector('#q-bstack-multi')!;
    const bStackMultiMatch = matchFn('a. Option Alpha, B) Stack', bStackMultiQue, { choices: bStackChoices });
    expect(bStackMultiMatch?.matches?.map((m) => m.choiceIndex)).toEqual([0, 3]);

    // Verify autoSelectFromAiClipboard parity for all regression cases
    const exactClipFn = loadAutoSelectFromAiClipboardSlice();

    let clipText = '';
    const clipSandbox: Record<string, unknown> = {
      document: harness.document,
      window: { location: harness.window.location },
      Event: harness.window.Event,
      MouseEvent: harness.window.MouseEvent,
      HTMLInputElement: harness.window.HTMLInputElement,
      navigator: { clipboard: { readText: async () => clipText } },
      autoNextQuiz: false,
      identifyQuestionType: () => 'multichoice',
      showToast: () => {},
      setLog: () => {},
      escapeHtml: (s: string) => s,
      scheduleAutoNextAfterAnswer: () => {},
    };
    vm.createContext(clipSandbox);
    vm.runInContext(
      `${loadDetectorSlice()}\n${loadDiagnosticsCleanSlice()}\n${loadSolverInputHelpersSlice()}\n${exactClipFn}`,
      clipSandbox,
    );
    const runClip = clipSandbox.autoSelectFromAiClipboard as (q: Element) => Promise<void>;

    const resetInputs = (que: Element) => {
      que.querySelectorAll('input').forEach((inp) => {
        (inp as HTMLInputElement).checked = false;
      });
    };

    // Short/single-char collision checks
    resetInputs(abcdQue);
    clipText = 'It is a stack';
    await runClip(abcdQue);
    expect(abcdQue.querySelector('input:checked')).toBeNull();

    resetInputs(elemQue);
    clipText = 'Nitrogen';
    await runClip(elemQue);
    expect(elemQue.querySelector('input:checked')).toBeNull();

    resetInputs(elemQue);
    clipText = 'N';
    await runClip(elemQue);
    expect((elemQue.querySelector('input[value="2"]') as HTMLInputElement).checked).toBe(true);

    // Prefixed Moodle choice starting with a letter marker checks
    for (const [clipVal, expectedVal] of [
      ['B) Stack', '3'],
      ['d. B) Stack', '3'],
      ['B', '1'],
    ] as const) {
      resetInputs(bStackQue);
      clipText = clipVal;
      await runClip(bStackQue);
      expect((bStackQue.querySelector(`input[value="${expectedVal}"]`) as HTMLInputElement).checked, clipVal).toBe(true);
    }
  });

  it('9. Elimination & broken-key guards: gemini.js never auto-deduces when validRows.length === 1, bypasses wrong-choice rejection on amaesBrokenKey, and prompts.js suppresses [CONFIRMED WRONG ...]', async () => {
    const mergeCalls: Array<{ sub: string; items: Array<Record<string, unknown>>; src: string }> = [];
    const harness = createGeminiHarness({
      html: `
        <div class="que multichoice" id="q-elim-one">
          <div class="formulation">
            <div class="qtext">Which port does HTTPS use?</div>
            <div class="answer">
              <div class="r0 amaes-eliminated-choice"><input type="radio" name="qeo" value="0"><label>a. 80<span class="amaes-eliminated-badge">Incorrect Choice</span></label></div>
              <div class="r1 amaes-eliminated-choice"><input type="radio" name="qeo" value="1"><label>b. 21<span class="amaes-eliminated-badge">Incorrect Choice</span></label></div>
              <div class="r0 amaes-eliminated-choice"><input type="radio" name="qeo" value="2"><label>c. 22<span class="amaes-eliminated-badge">Incorrect Choice</span></label></div>
              <div class="r1"><input type="radio" name="qeo" value="3"><label>d. 443</label></div>
            </div>
          </div>
        </div>
        <div class="que multichoice" id="q-broken-key" data-amaes-broken-key="true" data-amaes-known-wrong-answers='[{"norm":"alpha","text":"Alpha"},{"norm":"beta","text":"Beta"}]'>
          <div class="formulation">
            <div class="qtext">Broken key question?</div>
            <div class="answer">
              <div class="r0 amaes-eliminated-choice"><input type="radio" name="qbk" value="0"><label>a. Alpha</label></div>
              <div class="r1"><input type="radio" name="qbk" value="1"><label>b. Beta</label></div>
            </div>
          </div>
        </div>
      `,
      toolkitInit: {
        amaes_gemini_api_key: 'AIzaTestKey',
        amaes_ai_auto_select: 'true',
      },
      overrides: {
        aiAutoSelect: true,
        getCachedAnswers: () => [
          {
            qRaw: 'Broken key question?',
            qNorm: 'broken key question',
            ansRaw: '',
            verified: false,
            brokenKey: true,
            wrongAnswers: [{ text: 'Alpha', norm: 'alpha' }, { text: 'Beta', norm: 'beta' }],
          },
        ],
        mergeAnswersIntoCache: (sub: string, items: Array<Record<string, unknown>>, src: string) => {
          mergeCalls.push({ sub, items, src });
        },
      },
    });

    let aiReply = 'a. 80';
    vm.runInContext(
      `callActiveAiProvider = async () => ({ success: true, text: __getAiReply(), endpoint: null });`,
      Object.assign(harness.sandbox, { __getAiReply: () => aiReply }),
    );

    // 9a. 3-of-4 eliminated (validRows.length === 1) + AI picks eliminated "a. 80":
    // must reject via fallback bar without auto-deducing, auto-selecting, or saving verified: true
    const qElim = harness.document.querySelector('#q-elim-one')!;
    const onSuccess1 = vi.fn();
    const onFallback1 = vi.fn();
    await (harness.sandbox.handleGeminiQuestionInference as (o: Record<string, unknown>) => Promise<void>)({
      que: qElim,
      qData: { qNum: '1', qText: 'Which port does HTTPS use?', choices: ['a. 80', 'b. 21', 'c. 22', 'd. 443'] },
      promptText: 'prompt',
      isManual: true,
      onSuccess: onSuccess1,
      onFallback: onFallback1,
    });

    expect(onSuccess1).not.toHaveBeenCalled();
    expect(onFallback1).toHaveBeenCalledTimes(1);
    expect(qElim.querySelector('.amaes-ai-fallback-bar')).not.toBeNull();
    expect(Boolean((qElim.querySelector('input[value="3"]') as HTMLInputElement).checked)).toBe(false);
    expect(qElim.querySelector('.r1:last-child')?.classList.contains('amaes-ai-suggested-choice')).toBe(false);
    expect(mergeCalls.some((c) => c.items.some((it) => it.verified === true))).toBe(false);

    // 9b. Broken key question (que.dataset.amaesBrokenKey === 'true'):
    // bypasses wrong-choice rejection even if row carries .amaes-eliminated-choice and clears wrongAnswers
    aiReply = 'a. Alpha';
    const qBroken = harness.document.querySelector('#q-broken-key')!;
    const onSuccess2 = vi.fn();
    const onFallback2 = vi.fn();
    await (harness.sandbox.handleGeminiQuestionInference as (o: Record<string, unknown>) => Promise<void>)({
      que: qBroken,
      qData: { qNum: '2', qText: 'Broken key question?', choices: ['a. Alpha', 'b. Beta'] },
      promptText: 'prompt',
      isManual: true,
      onSuccess: onSuccess2,
      onFallback: onFallback2,
    });

    expect(onFallback2).not.toHaveBeenCalled();
    expect(onSuccess2).toHaveBeenCalledTimes(1);
    expect(qBroken.querySelector('.r0')?.classList.contains('amaes-ai-suggested-choice')).toBe(true);
    const brokenMerge = mergeCalls.find((c) => c.items.some((it) => it.qRaw === 'Broken key question?'));
    expect(brokenMerge?.items[0]?.wrongAnswers).toEqual([]);

    // 9c. prompts.js formatQuestionForAI suppresses [CONFIRMED WRONG ...] when amaesBrokenKey === 'true'
    const promptsSrc = readExtFile('toolkit-src/ai/prompts.js');
    const fmtStart = promptsSrc.indexOf('    function getQuizSessionKey(');
    const fmtEnd = promptsSrc.indexOf('    // Format all questions on current quiz page for AI', fmtStart);
    const promptsSlice = promptsSrc.slice(fmtStart, fmtEnd);

    const pSandbox: Record<string, unknown> = {
      window: harness.window,
      document: harness.document,
      sessionStorage: makeMemoryStorage(),
      URLSearchParams,
      copyIncludeConfidence: true,
      checkIsQuizPage: () => true,
      detectCourseInfo: () => ({ subjectCode: 'CS6301', subjectName: 'Architecture', currentActivityTitle: 'Quiz 1' }),
      getCachedAnswers: () => [
        {
          qRaw: 'Broken key question?',
          qNorm: 'broken key question',
          ansRaw: '',
          verified: false,
          brokenKey: true,
          wrongAnswers: [{ text: 'Alpha', norm: 'alpha' }, { text: 'Beta', norm: 'beta' }],
        },
        {
          qRaw: 'Which port does HTTPS use?',
          qNorm: 'which port does https use',
          ansRaw: '',
          verified: false,
          wrongAnswers: [{ text: '80', norm: '80' }],
        },
      ],
      extractQuestionData: (que: Element) => ({
        qNum: que.id === 'q-broken-key' ? '2' : '1',
        qText: (que.querySelector('.qtext')?.textContent || '').trim(),
        choices: Array.from(que.querySelectorAll('.answer label')).map((l) => (l.textContent || '').trim()),
        questionType: 'multichoice',
      }),
      cleanDOMToAI: (el: Element) => (el?.textContent || '').trim(),
      normalizeChoice: harness.sandbox.normalizeChoice,
      normalizeText: harness.sandbox.normalizeText,
      questionTextMatches: harness.sandbox.questionTextMatches,
      unscriptDigits: harness.sandbox.unscriptDigits,
    };
    vm.createContext(pSandbox);
    vm.runInContext(promptsSlice, pSandbox);

    const formatQ = pSandbox.formatQuestionForAI as (q: Element, h?: boolean, f?: boolean | null) => string;
    const normalPrompt = formatQ(qElim, true, false);
    expect(normalPrompt).toContain('[CONFIRMED WRONG');

    const brokenPrompt = formatQ(qBroken, true, false);
    expect(brokenPrompt).not.toContain('CONFIRMED WRONG');
    expect(brokenPrompt).not.toContain('DO NOT SELECT');
  });
});
