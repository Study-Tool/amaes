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

function createLinkedomEnv(url: string, bodyHtml: string) {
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
  const urlObj = new URL(url);
  return { window, document, urlObj };
}

describe('Gate 2 challenger regression probes', () => {
  it('A1: copy card stays expanded for 1-4 items and collapses at 5-6 items', () => {
    const { window, document, urlObj } = createLinkedomEnv(
      'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=1&cmid=10',
      '<div class="que match"><div class="formulation"><div class="qtext">Match</div></div></div>',
    );
    const detSrc = readSrc('moodle/detector.js');
    const diagSrc = readSrc('dev/diagnostics.js');
    const solverSrc = readSrc('quiz/solver.js');
    const detSlice = detSrc.slice(detSrc.indexOf('    function normalizeText('), detSrc.indexOf('    // Auto-closes Moodle 4'));
    const cleanSlice = diagSrc.slice(diagSrc.indexOf('    const SUP_MAP ='), diagSrc.indexOf('    // Fetch or convert an image URL'));
    const idTypeSlice = diagSrc.slice(diagSrc.indexOf('    function mapQuestionTypeCategory('), diagSrc.indexOf('    function recordUnknownQuestionType('));

    const sandbox: Record<string, unknown> = {
      document,
      window: { location: urlObj, addEventListener: () => {} },
      DOMParser: class {
        parseFromString(s: string) {
          return parseHTML(`<!DOCTYPE html><html><body>${s || ''}</body></html>`).document;
        }
      },
      Event: window.Event,
      MouseEvent: window.MouseEvent,
      HTMLInputElement: window.HTMLInputElement,
      URLSearchParams,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      ICONS: { zap: '', xCircle: '', checkCircle: '', target: '', external: '', lightbulb: '', rotateCcw: '', copy: '', check: '', gemini: '' },
      isTermsAcknowledged: () => true,
      checkIsReviewPage: () => false,
      checkIsQuizAttemptPage: () => true,
      getRemoteRule: (_k: string, d: unknown) => d,
      escapeHtml: (s: string) => s,
      setTimeout,
      clearTimeout,
    };
    vm.runInNewContext(`${detSlice}\n${cleanSlice}\n${idTypeSlice}\n${solverSrc}`, sandbox);

    const que = document.querySelector('.que');
    const renderCard = sandbox.renderQuestionAnswerCopyCard as (
      q: unknown,
      items: Array<{ label: string; answer: string }>,
    ) => HTMLElement;

    for (const count of [1, 2, 3, 4]) {
      const items = Array.from({ length: count }, (_, i) => ({ label: `R${i + 1}`, answer: `A${i + 1}` }));
      const card = renderCard(que, items);
      const list = card.querySelector('.amaes-answer-copy-list') as HTMLElement;
      expect(card.dataset.collapsed).toBe('false');
      expect(list.style.display).toBe('flex');
    }
    for (const count of [5, 6]) {
      const items = Array.from({ length: count }, (_, i) => ({ label: `R${i + 1}`, answer: `A${i + 1}` }));
      const card = renderCard(que, items);
      const list = card.querySelector('.amaes-answer-copy-list') as HTMLElement;
      const toggle = card.querySelector('.amaes-answer-copy-toggle') as HTMLElement;
      expect(card.dataset.collapsed).toBe('true');
      expect(list.style.display).toBe('none');
      expect(toggle.textContent).toBe('Show');
    }
  });

  it('A4: background EXT_NOTIFY cleans up notificationTabMap on onClosed and tabs.onRemoved and preserves tab mapping across explicit-id clear+recreate', async () => {
    const windowsUpdate = vi.fn(async () => {});
    const tabsUpdate = vi.fn(async () => {});
    let onMessageFn: ((msg: unknown, sender: unknown) => Promise<unknown>) | null = null;
    let onClickedFn: ((id: string) => Promise<void>) | null = null;
    let onClosedFn: ((id: string) => void) | null = null;
    let onTabRemovedFn: ((tabId: number) => void) | null = null;

    vi.resetModules();
    vi.stubGlobal('defineBackground', (fn: () => void) => {
      fn();
      return {};
    });
    vi.stubGlobal('browser', {
      runtime: {
        getURL: (p: string) => `chrome-extension://ext${p}`,
        onInstalled: { addListener: () => {} },
        onMessage: { addListener: (fn: typeof onMessageFn) => { onMessageFn = fn; } },
      },
      alarms: { create: vi.fn(), onAlarm: { addListener: () => {} } },
      storage: { local: { get: async () => ({}), set: async () => {} } },
      notifications: {
        create: vi.fn(async (id: string) => id),
        clear: vi.fn(async (id: string) => {
          // Real browsers fire onClosed when clearing an existing notification.
          onClosedFn?.(id);
          return true;
        }),
        onClicked: { addListener: (fn: typeof onClickedFn) => { onClickedFn = fn; } },
        onClosed: { addListener: (fn: typeof onClosedFn) => { onClosedFn = fn; } },
      },
      tabs: {
        update: tabsUpdate,
        onRemoved: { addListener: (fn: typeof onTabRemovedFn) => { onTabRemovedFn = fn; } },
      },
      windows: { update: windowsUpdate },
    });

    await import('../entrypoints/background');

    // 1. onClosed purges mapping so stale click does not focus
    const r1 = (await onMessageFn!(
      { type: 'EXT_NOTIFY', title: 'T1', text: 'B1', dedupeKey: 'k1' },
      { tab: { id: 10, windowId: 20 } },
    )) as { id: string };
    onClosedFn!(r1.id);
    await onClickedFn!(r1.id);
    expect(windowsUpdate).not.toHaveBeenCalled();
    expect(tabsUpdate).not.toHaveBeenCalled();

    // 2. tabs.onRemoved purges mapping
    const r2 = (await onMessageFn!(
      { type: 'EXT_NOTIFY', title: 'T2', text: 'B2', dedupeKey: 'k2' },
      { tab: { id: 11, windowId: 21 } },
    )) as { id: string };
    onTabRemovedFn!(11);
    await onClickedFn!(r2.id);
    expect(windowsUpdate).not.toHaveBeenCalled();
    expect(tabsUpdate).not.toHaveBeenCalled();

    // 3. Reusing explicit id after clear must keep the NEW tab mapping when clear triggers onClosed
    const r3 = (await onMessageFn!(
      { type: 'EXT_NOTIFY', id: 'shared-explicit-id', title: 'T3', text: 'B3', dedupeKey: 'k3' },
      { tab: { id: 99, windowId: 88 } },
    )) as { id: string };
    await new Promise((r) => setTimeout(r, 10));
    await onClickedFn!(r3.id);
    expect(windowsUpdate).toHaveBeenCalledWith(88, { focused: true });
    expect(tabsUpdate).toHaveBeenCalledWith(99, { active: true });

    vi.unstubAllGlobals();
  });

  it('A4: icons.js deduplicates quest_done across summary.php (without cmid) -> review.php (with cmid)', () => {
    const iconsSrc = readSrc('ui/icons.js');
    const playSlice = iconsSrc.slice(
      iconsSrc.indexOf('    function playToolkitSound('),
      iconsSrc.indexOf('    function showToast('),
    );
    const ss = new Map<string, string>();
    const gmNotify = vi.fn();
    const sandbox: Record<string, unknown> = {
      enableAudioAlerts: true,
      lastQuestDoneNotifyKey: '',
      lastQuestDoneNotifyTs: 0,
      sessionStorage: {
        getItem: (k: string) => (ss.has(k) ? ss.get(k)! : null),
        setItem: (k: string, v: string) => ss.set(k, v),
      },
      getQuizStorageId: () => ((sandbox.window as { location: { search: string } }).location.search.includes('cmid=') ? '14773' : ''),
      getAudioContext: () => null,
      window: {
        location: {
          href: 'https://semestral.amaes.com/mod/quiz/summary.php?attempt=362220',
          search: '?attempt=362220',
        },
      },
      URLSearchParams,
      GM_notification: gmNotify,
    };
    vm.runInNewContext(playSlice, sandbox);
    const playSound = sandbox.playToolkitSound as (t: string) => void;
    playSound('quest_done');
    (sandbox.window as { location: { href: string; search: string } }).location.href =
      'https://semestral.amaes.com/mod/quiz/review.php?attempt=362220&cmid=14773';
    (sandbox.window as { location: { href: string; search: string } }).location.search = '?attempt=362220&cmid=14773';
    playSound('quest_done');
    expect(gmNotify).toHaveBeenCalledTimes(1);
  });

  it('A3: fallback Retry AI after manual Ask AI still runs when autoAiStopped is true', async () => {
    const geminiSrc = readSrc('ai/gemini.js');
    const { document } = createLinkedomEnv(
      'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=1&cmid=1',
      '<div class="que multichoice"><div class="formulation"><div class="qtext">Q1</div><div class="answer"><div class="r0"><input type="radio" name="q" value="0"><label>a. Alpha</label></div></div></div></div>',
    );
    const stopIdx = geminiSrc.indexOf('    // Fallback bar with dynamic failure reason');
    const endIdx = geminiSrc.indexOf('    function getCustomGeminiSystemPrompt(');
    const slice = geminiSrc.slice(stopIdx, endIdx);
    let attempts = 0;

    const sandbox: Record<string, unknown> = {
      AbortController,
      activeRateLimitTimerInterval: null,
      GEMINI_TIMEOUT_MS: 5000,
      autoQuizMode: true,
      sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      document,
      Event: class { constructor(public type: string) {} },
      setLog: () => {},
      log: () => {},
      logDebug: () => {},
      showToast: () => {},
      escapeHtml: (s: string) => s,
      recordGeminiRequest: () => {},
      applyAiChoiceHighlight: () => {},
      applyAiTextHighlight: () => {},
      isFeatureDisabledByAdmin: () => false,
      isQuestionAnswered: () => false,
      canAutoSelectAiForQuestion: () => false,
      getCachedAiAnswer: () => null,
      isChoiceRowEliminated: () => false,
      getActiveAiProvider: () => 'gemini',
      getActiveAiProviderLabel: () => 'Google Gemini',
      getCachedWorkingEndpoint: () => null,
      getAiModelHint: () => '',
      getAiRateLimitStatus: () => ({ isLimited: false, remainingSec: 0 }),
      getAiRetryCount: () => 0,
      getAiAutoCopyOnFail: () => false,
      getAvailableAiKey: () => 'test-key',
      detectCourseInfo: () => ({ subjectCode: 'CS6301' }),
      isCourseNonReviewable: () => false,
      isAutoQuizPausedState: () => false,
      isQuestionManuallyEdited: () => false,
      saveAiAnswerToCache: () => {},
      matchAiAnswerToChoice: (_t: string, que: Element) => ({
        choiceIndex: 0,
        choiceText: 'Alpha',
        row: que.querySelector('.r0'),
        input: que.querySelector('input'),
      }),
      renderQuestionAnswerCopyCard: () => null,
      copyQuestionWithOptionalImage: async () => ({}),
      recordAttemptAnswerEvidence: () => {},
      mergeAnswersIntoCache: () => {},
      getEliminatedChoicesForQuestion: () => [],
      setQuestionAiTag: () => {},
      updateQuestionAiDrawerState: () => {},
      ICONS: { gemini: '', gear: '' },
      clearTimeout,
      setTimeout,
      callActiveAiProvider: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('Transient error');
        return { text: 'a. Alpha', endpoint: null };
      },
    };
    vm.runInNewContext(slice, sandbox);

    (sandbox.stopAutomaticAiInference as (r?: string) => void)('Stopped');
    const que = document.querySelector('.que')!;
    await (sandbox.handleGeminiQuestionInference as (o: Record<string, unknown>) => Promise<void>)({
      que,
      qData: { qNum: '1', qText: 'Q1', choices: ['a. Alpha'] },
      promptText: 'prompt',
      isManual: true,
    });
    expect(attempts).toBe(1);
    const retryBtn = que.querySelector('.amaes-ai-retry-btn') as HTMLElement | null;
    expect(retryBtn).not.toBeNull();
    retryBtn!.onclick?.({ preventDefault: () => {}, stopPropagation: () => {} } as unknown as PointerEvent);
    await new Promise((r) => setTimeout(r, 30));
    expect(attempts).toBe(2);
  });

  it('D3: multi-blank review_screen record outranks low-precision single-token amauoed record (CS6205[151])', () => {
    const { window, document, urlObj } = createLinkedomEnv(
      'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=1&cmid=10',
      `<div class="que ddwtos" id="q151">
        <div class="formulation">
          <div class="qtext">Identify the modeling recognition of the word "then" <span class="dropzone place1"></span> <span class="dropzone place2"></span> <span class="dropzone place3"></span> <span class="dropzone place4"></span></div>
          <div class="drags">
            <span class="draghome choice1">Start State</span>
            <span class="draghome choice2">t</span>
            <span class="draghome choice3">h</span>
            <span class="draghome choice4">Final State</span>
          </div>
        </div>
      </div>`,
    );
    const detSrc = readSrc('moodle/detector.js');
    const diagSrc = readSrc('dev/diagnostics.js');
    const solverSrc = readSrc('quiz/solver.js');
    const detSlice = detSrc.slice(detSrc.indexOf('    function normalizeText('), detSrc.indexOf('    // Auto-closes Moodle 4'));
    const cleanSlice = diagSrc.slice(diagSrc.indexOf('    const SUP_MAP ='), diagSrc.indexOf('    // Fetch or convert an image URL'));
    const idTypeSlice = diagSrc.slice(diagSrc.indexOf('    function mapQuestionTypeCategory('), diagSrc.indexOf('    function recordUnknownQuestionType('));

    const sandbox: Record<string, unknown> = {
      document,
      window: { location: urlObj, addEventListener: () => {} },
      DOMParser: class {
        parseFromString(s: string) {
          return parseHTML(`<!DOCTYPE html><html><body>${s || ''}</body></html>`).document;
        }
      },
      Event: window.Event,
      MouseEvent: window.MouseEvent,
      HTMLInputElement: window.HTMLInputElement,
      URLSearchParams,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      ICONS: { zap: '', xCircle: '', checkCircle: '', target: '', external: '', lightbulb: '', rotateCcw: '', copy: '', check: '', gemini: '' },
      autoQuizMode: false,
      autoPickQuiz: true,
      autoPickStudyGuideFallback: true,
      autoNextQuiz: false,
      autoNextVerified: false,
      adaptiveProbeQuiz: false,
      fastQuizMode: false,
      autoSubmitQuiz: false,
      knownWrongAnswerWarningListenersBound: false,
      isTermsAcknowledged: () => true,
      checkIsReviewPage: () => false,
      checkIsQuizAttemptPage: () => true,
      checkIsQuizViewPage: () => false,
      checkIsQuizSummaryPage: () => false,
      detectCourseInfo: () => ({ subjectCode: 'CS6205' }),
      getQuizAttemptSummary: () => null,
      parseMoodleQuestionGrade: () => ({ earned: null, max: null, isFullMark: false, isZeroMark: false, isPartialMark: false }),
      hasChoiceCheckmark: () => false,
      hasChoiceCross: () => false,
      isChoiceRowEliminated: () => false,
      getStoredAmauoedUrl: () => 'https://amauoed.com/courses',
      recordUnknownQuestionType: () => {},
      detectAndReportQuestionAnomaly: () => {},
      getCachedAiAnswer: () => null,
      matchAiAnswerToChoice: () => null,
      setQuestionAiTag: () => {},
      setQuestionStudyGuideTag: () => {},
      updateQuestionAiDrawerState: () => {},
      renderNewQuestionFocusBanner: () => {},
      updateNextButtonIndicator: () => {},
      extractQuestionData: (q: Element) => ({ qText: q.querySelector('.qtext')?.textContent || '' }),
      showToast: () => {},
      setLog: () => {},
      logDebug: () => {},
      escapeHtml: (s: string) => s,
      getRemoteRule: (_k: string, d: unknown) => d,
      setTimeout,
      clearTimeout,
    };
    vm.runInNewContext(`${detSlice}\n${cleanSlice}\n${idTypeSlice}\n${solverSrc}`, sandbox);

    (sandbox.highlightQuizAnswers as (d: unknown[], autoSelect: boolean) => void)(
      [
        {
          qRaw: 'Identify the modeling recognition of the word "then"',
          qNorm: 'identify the modeling recognition of the word "then"',
          ansRaw: 'Start State',
          ansNorm: 'start state',
          choices: ['Start State'],
          verified: true,
          confirmations: 32,
          source: 'amauoed',
        },
        {
          qRaw: 'Identify the modeling recognition of the word "then"',
          qNorm: 'identify the modeling recognition of the word "then"',
          ansRaw: 'Start State, t, h, Final State',
          ansNorm: 'start state, t, h, final state',
          choices: [],
          verified: true,
          confirmations: 5,
          source: 'review_screen',
        },
      ],
      false,
    );

    const cardItems = Array.from(document.querySelectorAll('#q151 .amaes-answer-copy-text')).map((e) => e.textContent);
    expect(cardItems).toEqual(['Start State', 't', 'h', 'Final State']);
  });

  it('C4: runAutoQuizSolver supports active non-Gemini provider keys via getAvailableAiKey', () => {
    const solverSrc = readSrc('quiz/solver.js');
    const autoSolveIdx = solverSrc.indexOf('    async function runAutoQuizSolver(');
    const autoSolveEnd = solverSrc.indexOf('    // Evaluates attempt completeness on Quiz Summary Page', autoSolveIdx);
    expect(autoSolveIdx).toBeGreaterThan(-1);
    expect(autoSolveEnd).toBeGreaterThan(autoSolveIdx);
    const autoSolveSlice = solverSrc.slice(autoSolveIdx, autoSolveEnd);
    expect(autoSolveSlice).not.toContain('getAvailableGeminiKey(');
    expect(autoSolveSlice).toContain('getAvailableAiKey(');
  });
});
