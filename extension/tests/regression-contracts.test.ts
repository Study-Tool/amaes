import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

const GENERIC_EMOJI_RE = /[\u{2600}-\u{27BF}\u{1F300}-\u{1FAFF}]/u;

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'toolkit-src');

class MiniNode {
  textContent = '';
  parentElement: MiniElement | null = null;
  nodeType = 3;
  constructor(text = '') {
    this.textContent = text;
  }
}

class MiniElement {
  tagName: string;
  attributes: Record<string, string> = {};
  children: MiniElement[] = [];
  parentElement: MiniElement | null = null;
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  value = '';
  checked = false;
  disabled = false;
  type = '';
  name = '';
  selectedIndex = 0;
  classList: {
    add: (...c: string[]) => void;
    remove: (...c: string[]) => void;
    contains: (c: string) => boolean;
  };
  onclick: ((e?: unknown) => unknown) | null = null;
  private _text = '';

  constructor(tag: string, attrs: Record<string, string> = {}, text = '') {
    this.tagName = tag.toUpperCase();
    Object.assign(this.attributes, attrs);
    if (attrs.value !== undefined) this.value = attrs.value;
    if (attrs.type !== undefined) this.type = attrs.type;
    if (attrs.name !== undefined) this.name = attrs.name;
    this._text = text;
    this.classList = {
      add: (...cls: string[]) => {
        const set = new Set((this.attributes.class || '').split(/\s+/).filter(Boolean));
        cls.forEach(c => set.add(c));
        this.attributes.class = Array.from(set).join(' ');
      },
      remove: (...cls: string[]) => {
        const set = new Set((this.attributes.class || '').split(/\s+/).filter(Boolean));
        cls.forEach(c => set.delete(c));
        this.attributes.class = Array.from(set).join(' ');
      },
      contains: (c: string) => (this.attributes.class || '').split(/\s+/).includes(c),
    };
  }

  get className(): string {
    return this.attributes.class || '';
  }
  set className(val: string) {
    this.attributes.class = val;
  }
  get id(): string {
    return this.attributes.id || '';
  }
  set id(val: string) {
    this.attributes.id = val;
  }
  get textContent(): string {
    if (this.children.length === 0) return this._text;
    return this._text + this.children.map(c => c.textContent).join(' ');
  }
  set textContent(val: string) {
    this._text = String(val || '');
    this.children = [];
  }
  get innerText(): string {
    return this.textContent;
  }
  set innerText(val: string) {
    this.textContent = val;
  }
  set innerHTML(val: string) {
    this._text = String(val || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  get options(): MiniElement[] {
    return this.children.filter(c => c.tagName === 'OPTION');
  }
  getAttribute(k: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null;
  }
  setAttribute(k: string, v: string): void {
    this.attributes[k] = String(v);
  }
  appendChild(child: MiniElement): MiniElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child: MiniElement, ref: MiniElement | null): MiniElement {
    child.parentElement = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, child);
    else this.children.push(child);
    return child;
  }
  insertAdjacentElement(_pos: string, el: MiniElement): MiniElement {
    if (this.parentElement) {
      this.parentElement.appendChild(el);
    }
    return el;
  }
  remove(): void {
    if (this.parentElement) {
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
  }
  cloneNode(): MiniElement {
    const clone = new MiniElement(this.tagName, { ...this.attributes }, this._text);
    clone.checked = this.checked;
    clone.value = this.value;
    this.children.forEach(c => clone.appendChild(c.cloneNode()));
    return clone;
  }
  dispatchEvent(): boolean {
    return true;
  }
  addEventListener(): void {}
  matches(sel: string): boolean {
    const parts = sel.split(',').map(s => s.trim()).filter(Boolean);
    return parts.some(p => {
      if (p.includes('>')) {
        const segs = p.split('>').map(s => s.trim());
        return this.matchesSingle(segs[segs.length - 1]) && Boolean(this.parentElement?.matchesSingle(segs[segs.length - 2]));
      }
      if (p.includes(' ')) {
        const segs = p.split(/\s+/);
        if (!this.matchesSingle(segs[segs.length - 1])) return false;
        let cur = this.parentElement;
        for (let i = segs.length - 2; i >= 0; i -= 1) {
          while (cur && !cur.matchesSingle(segs[i])) cur = cur.parentElement;
          if (!cur) return false;
          cur = cur.parentElement;
        }
        return true;
      }
      return this.matchesSingle(p);
    });
  }
  matchesSingle(sel: string): boolean {
    let s = sel;
    const attrMatches = [...s.matchAll(/\[([^\]=*~^$|]+)(\*?=)?(?:"([^"]*)")?\]/g)];
    s = s.replace(/\[[^\]]+\]/g, '');
    for (const m of attrMatches) {
      const k = m[1];
      const op = m[2];
      const v = m[3];
      if (k === 'checked') {
        if (!this.checked && this.getAttribute('checked') === null) return false;
      } else if (v !== undefined) {
        const actual = k === 'type' ? this.type || this.getAttribute(k) : this.getAttribute(k);
        if (op === '*=') {
          if (!actual || !actual.includes(v)) return false;
        } else if (actual !== v) {
          return false;
        }
      } else if (this.getAttribute(k) === null) {
        return false;
      }
    }
    const classes = [...s.matchAll(/\.([A-Za-z0-9_-]+)/g)].map(m => m[1]);
    s = s.replace(/\.[A-Za-z0-9_-]+/g, '');
    const idMatch = s.match(/#([A-Za-z0-9_-]+)/);
    s = s.replace(/#[A-Za-z0-9_-]+/g, '').trim();
    if (s && s !== '*' && this.tagName !== s.toUpperCase()) return false;
    if (idMatch && this.id !== idMatch[1]) return false;
    return classes.every(c => this.classList.contains(c));
  }
  querySelectorAll(sel: string): MiniElement[] {
    const out: MiniElement[] = [];
    const walk = (el: MiniElement) => {
      for (const child of el.children) {
        if (child.matches(sel)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel: string): MiniElement | null {
    return this.querySelectorAll(sel)[0] || null;
  }
  closest(sel: string): MiniElement | null {
    let cur: MiniElement | null = this;
    while (cur) {
      if (cur.matches(sel)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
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

describe('Regression contracts across M3 modules', () => {
  it('D5: prioritizes explicit review elimination over stale/lower-trust verified entries on IT6322A Q48', () => {
    const detectorSrc = fs.readFileSync(path.join(SRC_DIR, 'moodle', 'detector.js'), 'utf8');
    const solverSrc = fs.readFileSync(path.join(SRC_DIR, 'quiz', 'solver.js'), 'utf8');

    const detSlice = detectorSrc.slice(
      detectorSrc.indexOf('    function normalizeText('),
      detectorSrc.indexOf('    // Auto-closes Moodle 4'),
    );
    const solverSlice = solverSrc.slice(
      solverSrc.indexOf('    function getQuizStorageId('),
      solverSrc.indexOf('    function isTermsAcknowledged('),
    );
    const solverConfirmSlice = solverSrc.slice(
      solverSrc.indexOf('    function isConfirmedCandidate('),
      solverSrc.indexOf('    function setQuestionStudyGuideTag('),
    );
    const highlightSlice = solverSrc.slice(
      solverSrc.indexOf('    function cleanDOMToAI('),
      solverSrc.length,
    );

    const doc = new MiniElement('div');
    const que = new MiniElement('div', { class: 'que multichoice' });
    const form = new MiniElement('div', { class: 'formulation' });
    form.appendChild(new MiniElement('div', { class: 'qtext' }, 'Which platform was introduced in 2000 for mobile devices?'));
    const ans = new MiniElement('div', { class: 'answer' });

    const rows = [
      { label: 'PocketWifi', val: '0' },
      { label: 'PocketCD', val: '1' },
      { label: 'Pocket PC', val: '2' },
      { label: 'PocketPC2000', val: '3' },
    ];
    const inputs: MiniElement[] = [];
    rows.forEach((r, idx) => {
      const row = new MiniElement('div', { class: idx % 2 === 0 ? 'r0' : 'r1' });
      const inp = new MiniElement('input', { type: 'radio', name: 'q48_ans', value: r.val });
      inputs.push(inp);
      row.appendChild(inp);
      row.appendChild(new MiniElement('label', {}, r.label));
      ans.appendChild(row);
    });
    form.appendChild(ans);
    que.appendChild(form);
    doc.appendChild(que);

    const localStorage = makeMemoryStorage();
    const sessionStorage = makeMemoryStorage();
    const sandbox: Record<string, unknown> = {
      document: {
        title: 'IT6322A Quiz',
        querySelectorAll: (s: string) => doc.querySelectorAll(s),
        querySelector: (s: string) => doc.querySelector(s),
        createElement: (t: string) => new MiniElement(t),
        addEventListener: () => {},
      },
      window: {
        location: { href: 'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=48&cmid=101', origin: 'https://semestral.amaes.com' },
        addEventListener: () => {},
      },
      localStorage,
      sessionStorage,
      DOMParser: class {
        parseFromString(str: string) {
          return {
            body: {
              textContent: String(str || '').replace(/<[^>]+>/g, ' '),
              querySelectorAll: () => [],
            },
          };
        }
      },
      Navigator: undefined,
      navigator: { clipboard: { writeText: vi.fn(async () => {}) } },
      Event: class { constructor(public type: string) {} },
      ICONS: { xCircle: 'X', checkCircle: 'OK', target: 'T', gemini: 'G', copy: 'C', rotateCcw: 'R' },
      autoPickQuiz: true,
      autoQuizMode: false,
      autoPickStudyGuideFallback: false,
      aiAutoSelect: false,
      isTermsAcknowledged: () => true,
      checkIsReviewPage: () => false,
      checkIsQuizAttemptPage: () => true,
      detectCourseInfo: () => ({ subjectCode: 'IT6322A' }),
      isCourseNonReviewable: () => false,
      isAutoQuizPausedState: () => false,
      isQuestionManuallyEdited: () => false,
      isQuestionAnswered: () => inputs.some(i => i.checked),
      getRemoteRule: (_k: string, d: unknown) => d,
      safelySelectInput: (el: MiniElement) => { el.checked = true; },
      recordAttemptAnswerEvidence: () => {},
      bindKnownWrongAnswerWarningListeners: () => {},
      updateKnownWrongAnswerWarning: () => {},
      renderNewQuestionFocusBanner: () => {},
      updateNextButtonIndicator: () => {},
      setLog: () => {},
      escapeHtml: (s: string) => s,
      getStoredAmauoedUrl: () => '',
      detectAndReportQuestionAnomaly: () => {},
      identifyQuestionType: () => 'multichoice',
      extractQuestionMatchPrompt: (q: MiniElement) => (q.querySelector('.qtext')?.textContent || '').trim(),
      cleanDOMToAI: (el: MiniElement) => (el?.textContent || '').trim(),
      parseMoodleQuestionGrade: () => ({ isZeroMark: false, earned: null, max: null }),
      hasChoiceCheckmark: () => false,
      hasChoiceCross: () => false,
      getQuestionTextInputs: () => [],
      setQuestionAiTag: () => {},
      setQuestionStudyGuideTag: () => {},
      updateQuestionAiDrawerState: () => {},
      extractQuestionData: () => ({ qText: '' }),
      getCachedAiAnswer: () => null,
      isChoiceRowEliminated: () => false,
      resolveCandidateSourceMeta: () => ({ sourceLabel: 'Verified', sourceColor: '#10b981', sourceBg: 'rgba(16,185,129,0.08)', sourceUrl: null, isVerified: true, isStudyGuide: false, isAi: false }),
      createAnswerCopyButton: () => new MiniElement('button', {}, 'Copy'),
    };
    vm.createContext(sandbox);
    vm.runInContext(
      `${detSlice}\n${solverSlice}\n${solverConfirmSlice}\n` +
      `function getQuizAttemptSummary() { return null; }\n` +
      highlightSlice.slice(0, highlightSlice.indexOf('    // ── Auto-Quiz Master')),
      sandbox,
    );

    const db = [
      {
        qRaw: 'Which platform was introduced in 2000 for mobile devices?',
        qNorm: 'which platform was introduced in 2000 for mobile devices',
        ansRaw: 'Pocket PC',
        ansNorm: 'pocket pc',
        verified: true,
        source: 'amauoed',
      },
      {
        qRaw: 'Which platform was introduced in 2000 for mobile devices?',
        qNorm: 'which platform was introduced in 2000 for mobile devices',
        ansRaw: 'PocketPC2000',
        ansNorm: 'pocketpc2000',
        verified: true,
        source: 'review_screen',
        wrongAnswerEvidence: true,
        evidenceType: 'moodle_review_elimination',
        wrongAnswers: [
          { text: 'PocketWifi', norm: 'pocketwifi', count: 1, sources: ['Review'] },
          { text: 'PocketCD', norm: 'pocketcd', count: 1, sources: ['Review'] },
          { text: 'Pocket PC', norm: 'pocket pc', count: 1, sources: ['Review'] },
        ],
      },
    ];

    const highlight = sandbox.highlightQuizAnswers as (d: unknown[], autoSelect: boolean) => { matched: number; total: number };
    const res = highlight(db, true);
    expect(res.matched).toBe(1);
    expect(inputs[2].checked).toBe(false); // Pocket PC eliminated
    expect(inputs[3].checked).toBe(true); // PocketPC2000 selected
    expect(inputs[2].parentElement?.classList.contains('amaes-eliminated-choice')).toBe(true);
    expect(inputs[3].parentElement?.classList.contains('amaes-highlighted-choice')).toBe(true);

    // Also test harvester.js cross-entry qNorm demotion & ground-truth guard
    const harvesterSrc = fs.readFileSync(path.join(SRC_DIR, 'sync', 'harvester.js'), 'utf8');
    const mergeSlice = harvesterSrc.slice(
      harvesterSrc.indexOf('    function getQuestionIdentity('),
      harvesterSrc.indexOf('    // Direct GitHub REST API'),
    );
    const cacheMap: Record<string, unknown[]> = {
      IT6322A: [
        {
          qRaw: 'Which platform was introduced in 2000 for mobile devices?',
          qNorm: 'which platform was introduced in 2000 for mobile devices',
          ansRaw: 'Pocket PC',
          ansNorm: 'pocket pc',
          choices: ['PocketWifi', 'PocketCD', 'Pocket PC'],
          verified: true,
          source: 'amauoed',
        },
      ],
    };
    const hSandbox: Record<string, unknown> = {
      localStorage,
      getCachedAnswers: (sub: string) => JSON.parse(JSON.stringify(cacheMap[sub] || [])),
      setCachedAnswers: (sub: string, items: unknown[]) => {
        cacheMap[sub] = items;
      },
      normalizeText: sandbox.normalizeText,
      normalizeChoice: sandbox.normalizeChoice,
      normalizeWrongAnswers: sandbox.normalizeWrongAnswers,
      questionTextMatches: sandbox.questionTextMatches,
      normalizeQuestionMatchKey: sandbox.normalizeQuestionMatchKey,
      unscriptDigits: sandbox.unscriptDigits,
      isConfirmedCandidate: sandbox.isConfirmedCandidate,
      detectTermFromText: () => 'General',
      logDebug: () => {},
    };
    vm.createContext(hSandbox);
    vm.runInContext(mergeSlice, hSandbox);

    const mergeAnswers = hSandbox.mergeAnswersIntoCache as (sub: string, items: unknown[], src: string) => { total: number };
    mergeAnswers(
      'IT6322A',
      [
        {
          qRaw: 'Which platform was introduced in 2000 for mobile devices?',
          qNorm: 'which platform was introduced in 2000 for mobile devices',
          ansRaw: 'PocketPC2000',
          ansNorm: 'pocketpc2000',
          choices: ['PocketWifi', 'PocketCD', 'Pocket PC', 'PocketPC2000'],
          verified: true,
          source: 'Review',
          wrongAnswerEvidence: true,
          evidenceType: 'moodle_review_elimination',
          wrongAnswers: ['Pocket PC'],
        },
      ],
      'Review',
    );

    // Lower-trust stale re-imports (even with verified: true) cannot re-promote eliminated answer or purge cur.wrongAnswers
    for (const lowSource of ['study_guide', 'study_guide_archive', 'uncategorized_archive', 'amauoed', 'Cloud-Community', 'Cloud-Recent']) {
      mergeAnswers(
        'IT6322A',
        [
          {
            qRaw: 'Which platform was introduced in 2000 for mobile devices?',
            qNorm: 'which platform was introduced in 2000 for mobile devices',
            ansRaw: 'Pocket PC',
            ansNorm: 'pocket pc',
            choices: ['PocketWifi', 'PocketCD', 'Pocket PC', 'PocketPC2000'],
            verified: true,
            source: lowSource,
          },
        ],
        lowSource,
      );
    }

    const merged = cacheMap.IT6322A as Array<{
      ansRaw: string;
      answer?: string;
      source?: string;
      verified: boolean;
      wrongAnswerEvidence?: boolean;
      wrongAnswers?: Array<{ norm: string }>;
    }>;
    const staleEntry = merged.find(e => e.source !== 'Review' && e.ansRaw !== 'PocketPC2000');
    const reviewEntry = merged.find(e => e.ansRaw === 'PocketPC2000');
    expect(staleEntry?.verified).toBe(false);
    expect(staleEntry?.ansRaw).toBe('');
    expect(staleEntry?.answer).toBeUndefined();
    expect(staleEntry?.wrongAnswerEvidence).toBe(true);
    expect(reviewEntry?.verified).toBe(true);
    expect(reviewEntry?.ansRaw).toBe('PocketPC2000');
    expect(reviewEntry?.wrongAnswers?.some(w => w.norm === 'pocket pc')).toBe(true);
  });

  it('D4: unblocks GE6301 in config.js & study-guides.js cache, provides breadcrumb getQuizStorageId fallback, and clears stale reviewability block', () => {
    const configSrc = fs.readFileSync(path.join(SRC_DIR, 'core', 'config.js'), 'utf8');
    const studyGuidesSrc = fs.readFileSync(path.join(SRC_DIR, 'sync', 'study-guides.js'), 'utf8');
    const detSrc = fs.readFileSync(path.join(SRC_DIR, 'moodle', 'detector.js'), 'utf8');
    expect(configSrc).not.toContain("'GE6301'");
    expect(configSrc).toContain('amaes_ge6301_unblock_v1');

    // Execute real config.js unblock slice + study-guides.js getCachedAnswers/setCachedAnswers
    const localStorage = makeMemoryStorage();
    localStorage.setItem('amaes_course_reviewability_GE6301', JSON.stringify({ status: 'non-reviewable', isReviewPermitted: false }));
    localStorage.setItem('amaes_course_reviewability_shared_GE6301', JSON.stringify({ status: 'restricted-observed' }));

    const cfgSlice = configSrc.slice(
      configSrc.indexOf('    const ANSWER_DB_SCHEMA_VERSION ='),
      configSrc.indexOf('    const CONTRIBUTOR_ID_STORAGE_KEY ='),
    );
    const unblockSlice = configSrc.slice(
      configSrc.indexOf('    try {\n        if (typeof localStorage !== \'undefined\' && !localStorage.getItem(\'amaes_ge6301_unblock_v1\'))'),
      configSrc.indexOf('    function isTermsAcknowledged('),
    );
    const cacheSlice = studyGuidesSrc.slice(
      studyGuidesSrc.indexOf('    function getCachedAnswers('),
    );
    const detSlice = detSrc.slice(
      detSrc.indexOf('    function normalizeText('),
      detSrc.indexOf('    // Auto-closes Moodle 4'),
    );

    const cfgSandbox: Record<string, unknown> = {
      localStorage,
      DOMParser: class {
        parseFromString(str: string) {
          return {
            body: {
              textContent: String(str || '').replace(/<[^>]+>/g, ' '),
              querySelectorAll: () => [],
            },
          };
        }
      },
      logDebug: () => {},
    };
    vm.createContext(cfgSandbox);
    vm.runInContext(`${detSlice}\n${cfgSlice}\n${unblockSlice}\n${cacheSlice}`, cfgSandbox);

    expect(localStorage.getItem('amaes_ge6301_unblock_v1')).toBe('1');
    expect(localStorage.getItem('amaes_course_reviewability_GE6301')).toBeNull();
    expect(localStorage.getItem('amaes_course_reviewability_shared_GE6301')).toBeNull();

    const setCached = cfgSandbox.setCachedAnswers as (code: string, items: unknown[]) => void;
    const getCached = cfgSandbox.getCachedAnswers as (code: string) => Array<{ ansRaw: string; verified: boolean }> | null;
    setCached('GE6301', [
      { qRaw: 'GE question', ansRaw: 'GE verified answer', verified: true, source: 'Review' },
    ]);
    const geItems = getCached('GE6301');
    expect(geItems).toHaveLength(1);
    expect(geItems?.[0]?.verified).toBe(true);
    expect(geItems?.[0]?.ansRaw).toBe('GE verified answer');

    const solverSrc = fs.readFileSync(path.join(SRC_DIR, 'quiz', 'solver.js'), 'utf8');
    const d4Slice = solverSrc.slice(
      solverSrc.indexOf('    function saveQuizAttemptSummary('),
      solverSrc.indexOf('    function isTermsAcknowledged('),
    );
    localStorage.setItem('amaes_course_reviewability_GE6301', JSON.stringify({ status: 'non-reviewable', isReviewPermitted: false }));

    const doc = new MiniElement('div');
    const nav = new MiniElement('nav');
    nav.appendChild(new MiniElement('a', { href: 'https://semestral.amaes.com/mod/quiz/view.php?id=8812' }, 'Quiz 1'));
    doc.appendChild(nav);

    const sandbox: Record<string, unknown> = {
      document: {
        title: 'GE6301 Quiz',
        querySelector: (s: string) => doc.querySelector(s),
      },
      window: {
        location: { href: 'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=777&page=1', search: '?attempt=777&page=1' },
        addEventListener: () => {},
      },
      localStorage,
      URLSearchParams,
      detectCourseInfo: () => ({ subjectCode: 'GE6301' }),
    };
    vm.createContext(sandbox);
    vm.runInContext(d4Slice, sandbox);

    const getQuizStorageId = sandbox.getQuizStorageId as () => string;
    expect(getQuizStorageId()).toBe('8812');

    const saveQuizAttemptSummary = sandbox.saveQuizAttemptSummary as (sub: string, summary: Record<string, unknown>) => void;
    saveQuizAttemptSummary('GE6301', { percentage: 100, isReviewPermitted: true, totalQuestions: 10 });
    expect(localStorage.getItem('amaes_course_reviewability_GE6301')).toBeNull();
  });

  it('D3: protects PHP Array([n] => ...) while unwrapping sentence-wrapped [tokens] and preserving braces in splitDragDropAnswers', () => {
    const harvesterSrc = fs.readFileSync(path.join(SRC_DIR, 'sync', 'harvester.js'), 'utf8');
    const unwrapStart = harvesterSrc.indexOf('    function unwrapSentenceWrappedAnswer(');
    const unwrapEnd = harvesterSrc.indexOf('    function getAttemptReviewMeta(', unwrapStart);
    const unwrapSlice = harvesterSrc.slice(unwrapStart, unwrapEnd);

    const sandbox: Record<string, unknown> = {};
    vm.createContext(sandbox);
    vm.runInContext(unwrapSlice, sandbox);
    const unwrap = sandbox.unwrapSentenceWrappedAnswer as (s: string, q?: string) => string;

    const phpArray = 'Array ( [3] => blue [5] => green )';
    expect(unwrap(phpArray)).toBe(phpArray);
    expect(
      unwrap(
        'To prove a language is non-regular, we apply the [Pumping Lemma] theorem.',
        'To prove a language is non-regular, we apply the [____] theorem.',
      ),
    ).toBe('Pumping Lemma');
    expect(
      unwrap(
        'The finite automaton corresponds cleanly to regular expression [(a+b)*].',
        'The finite automaton corresponds cleanly to regular expression [____].',
      ),
    ).toBe('(a+b)*');

    const detectorSrc = fs.readFileSync(path.join(SRC_DIR, 'moodle', 'detector.js'), 'utf8');
    const solverSrc = fs.readFileSync(path.join(SRC_DIR, 'quiz', 'solver.js'), 'utf8');
    const detSlice = detectorSrc.slice(
      detectorSrc.indexOf('    function normalizeText('),
      detectorSrc.indexOf('    // Auto-closes Moodle 4'),
    );
    const splitDdSlice = solverSrc.slice(
      solverSrc.indexOf('    function splitDragDropAnswers('),
      solverSrc.indexOf('    function parseBundledAnswersForCard('),
    );
    const ddSandbox: Record<string, unknown> = {
      DOMParser: undefined,
      cleanDOMToAI: (el: MiniElement) => el.textContent.trim(),
    };
    vm.createContext(ddSandbox);
    vm.runInContext(`${detSlice}\n${splitDdSlice}`, ddSandbox);
    const splitDd = ddSandbox.splitDragDropAnswers as (raw: string, n: number, chips: MiniElement[]) => string[];
    const chips = [new MiniElement('span', {}, '{3, 6}'), new MiniElement('span', {}, '{a,b}')];
    expect(splitDd('{3, 6}, {a,b}', 2, chips)).toEqual(['{3, 6}', '{a,b}']);
  });

  it('A3: Stop AI aborts & halts automatic AI batches without blocking manual Ask AI (isManual: true)', async () => {
    const geminiSrc = fs.readFileSync(path.join(SRC_DIR, 'ai', 'gemini.js'), 'utf8');
    expect(geminiSrc).toContain('stopAutomaticAiInference');
    expect(geminiSrc).toContain('resumeAutomaticAiInference');
    expect(geminiSrc).toContain('autoAiGeneration');
    expect(geminiSrc).toContain('activeAutoAiAbortControllers');

    const stopIdx = geminiSrc.indexOf('    let activeAiInferenceQueue = Promise.resolve();');
    const endIdx = geminiSrc.indexOf('    function getCustomGeminiSystemPrompt(');
    const ctrlSlice = geminiSrc.slice(stopIdx, endIdx);
    const executedPrompts: string[] = [];

    const sandbox: Record<string, unknown> = {
      AbortController,
      GEMINI_TIMEOUT_MS: 5000,
      autoQuizMode: true,
      sessionStorage: makeMemoryStorage(),
      document: {
        querySelectorAll: () => [],
        getElementById: () => null,
        createElement: (t: string) => new MiniElement(t),
      },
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
      matchAiAnswerToChoice: () => null,
      renderQuestionAnswerCopyCard: () => null,
      copyQuestionWithOptionalImage: async () => ({}),
      showAiFallbackBar: () => {},
      clearTimeout,
      setTimeout,
      callActiveAiProvider: async (opts: { prompt: string }) => {
        executedPrompts.push(opts.prompt);
        return { text: 'Answer: A', endpoint: null };
      },
    };
    vm.createContext(sandbox);
    vm.runInContext(
      `${ctrlSlice}\nthis.__testAiControls = { activeAutoAiAbortControllers, getGen: () => autoAiGeneration };`,
      sandbox,
    );

    const ctrls = sandbox.__testAiControls as { activeAutoAiAbortControllers: Set<AbortController>; getGen: () => number };
    const stopAuto = sandbox.stopAutomaticAiInference as (reason?: string) => void;
    const isStopped = sandbox.isAutoAiStopped as () => boolean;
    const isRunning = sandbox.isAutomaticAiRunning as () => boolean;
    const resumeAuto = sandbox.resumeAutomaticAiInference as () => void;
    const handleInf = sandbox.handleGeminiQuestionInference as (opts: Record<string, unknown>) => Promise<void>;

    const fakeCtrl = new AbortController();
    ctrls.activeAutoAiAbortControllers.add(fakeCtrl);
    expect(isRunning()).toBe(true);

    const genBefore = ctrls.getGen();
    stopAuto('User clicked Stop AI');
    expect(fakeCtrl.signal.aborted).toBe(true);
    expect(isStopped()).toBe(true);
    expect(isRunning()).toBe(false);
    expect(ctrls.getGen()).toBe(genBefore + 1);

    // Stopped auto-AI skips automatic inference (isManual: false)
    const mockQue = new MiniElement('div', { class: 'que multichoice' });
    mockQue.appendChild(new MiniElement('div', { class: 'formulation' }));
    await handleInf({ que: mockQue, qData: { qNum: '1' }, promptText: 'auto prompt', isManual: false });
    expect(executedPrompts).toEqual([]);

    // Manual Ask AI (isManual: true) bypasses autoAiStopped
    await handleInf({ que: mockQue, qData: { qNum: '1' }, promptText: 'manual prompt', isManual: true });
    expect(executedPrompts).toEqual(['manual prompt']);

    resumeAuto();
    expect(isStopped()).toBe(false);
  });

  it('A4: background EXT_NOTIFY uses 2-arg notifications.create, deduplicates, activates tab on click, and icons.js deduplicates quest_done across summary/review', async () => {
    const manifestSrc = fs.readFileSync(path.join(ROOT_DIR, 'wxt.config.ts'), 'utf8');
    expect(manifestSrc).toContain('https://api.anthropic.com/*');
    expect(manifestSrc).toContain('https://api.openai.com/*');
    expect(manifestSrc).not.toContain("'tabs'");

    const createdNotifications: Array<[string, Record<string, unknown>]> = [];
    const clearedIds: string[] = [];
    const updatedTabs: Array<[number, Record<string, unknown>]> = [];
    const focusedWindows: Array<[number, Record<string, unknown>]> = [];
    let onMessageFn: ((msg: unknown, sender: unknown) => Promise<unknown> | unknown) | null = null;
    let onClickedFn: ((id: string) => Promise<void> | void) | null = null;

    vi.resetModules();
    vi.stubGlobal('defineBackground', (fn: () => void) => {
      fn();
      return {};
    });
    vi.stubGlobal('browser', {
      runtime: {
        getURL: (p: string) => `chrome-extension://test-ext${p}`,
        onInstalled: { addListener: () => {} },
        onStartup: { addListener: () => {} },
        onMessage: { addListener: (fn: typeof onMessageFn) => { onMessageFn = fn; } },
      },
      alarms: {
        create: vi.fn(),
        onAlarm: { addListener: () => {} },
      },
      storage: {
        local: {
          get: async () => ({}),
          set: async () => {},
        },
      },
      notifications: {
        create: vi.fn(async (id: string, opts: Record<string, unknown>) => {
          createdNotifications.push([id, opts]);
          return id;
        }),
        clear: vi.fn(async (id: string) => {
          clearedIds.push(id);
          return true;
        }),
        onClicked: { addListener: (fn: typeof onClickedFn) => { onClickedFn = fn; } },
        onClosed: { addListener: () => {} },
      },
      tabs: {
        get: vi.fn(async (id: number) => ({ id, windowId: 55 })),
        update: vi.fn(async (id: number, props: Record<string, unknown>) => {
          updatedTabs.push([id, props]);
        }),
        onRemoved: { addListener: () => {} },
      },
      windows: {
        update: vi.fn(async (id: number, props: Record<string, unknown>) => {
          focusedWindows.push([id, props]);
        }),
      },
    });

    await import('../entrypoints/background');
    expect(onMessageFn).not.toBeNull();

    const sender = { tab: { id: 12, windowId: 55 } };
    const r1 = await onMessageFn!({ type: 'EXT_NOTIFY', title: 'AMAES', message: 'Attempt complete', dedupeKey: 'quest_done::1' }, sender);
    expect(r1).toEqual(expect.objectContaining({ ok: true }));
    expect(createdNotifications).toHaveLength(1);
    const [notifId] = createdNotifications[0];

    // Duplicate notification within 5s window is deduplicated
    const r2 = await onMessageFn!({ type: 'EXT_NOTIFY', title: 'AMAES', text: 'Attempt complete', dedupeKey: 'quest_done::1' }, sender);
    expect(r2).toEqual(expect.objectContaining({ ok: true, deduped: true }));
    expect(createdNotifications).toHaveLength(1);

    // Click activates tab and focuses window
    await onClickedFn!(notifId);
    expect(focusedWindows).toContainEqual([55, { focused: true }]);
    expect(updatedTabs).toContainEqual([12, { active: true }]);
    expect(clearedIds).toContain(notifId);

    vi.unstubAllGlobals();

    // icons.js quest_done 15s deduplication across summary.php -> review.php
    const iconsSrc = fs.readFileSync(path.join(SRC_DIR, 'ui', 'icons.js'), 'utf8');
    const playSlice = iconsSrc.slice(
      iconsSrc.indexOf('    function playToolkitSound('),
      iconsSrc.indexOf('    function showToast('),
    );
    const localStorage = makeMemoryStorage();
    const gmNotify = vi.fn();
    const iSandbox: Record<string, unknown> = {
      soundEnabled: true,
      enableAudioAlerts: true,
      lastQuestDoneNotifyKey: '',
      lastQuestDoneNotifyTs: 0,
      localStorage,
      sessionStorage: makeMemoryStorage(),
      getQuizStorageId: () => '901',
      getAudioContext: () => null,
      window: { location: { href: 'https://semestral.amaes.com/mod/quiz/summary.php?attempt=901', search: '?attempt=901' } },
      URLSearchParams,
      GM_notification: gmNotify,
    };
    vm.createContext(iSandbox);
    vm.runInContext(playSlice, iSandbox);
    const playSound = iSandbox.playToolkitSound as (t: string) => void;
    playSound('quest_done');
    (iSandbox.window as { location: { href: string; search: string } }).location.href = 'https://semestral.amaes.com/mod/quiz/review.php?attempt=901';
    playSound('quest_done');
    expect(gmNotify).toHaveBeenCalledTimes(1);
  });

  it('C2-C4: sends X-AMAES-Owner-Token in header, auto-opts in unless opted out, throttles activity at 60s with force override, and supports multi-provider callers', async () => {
    const themeSrc = fs.readFileSync(path.join(SRC_DIR, 'ui', 'theme.js'), 'utf8');
    const start = themeSrc.indexOf('    const GEMINI_API_KEY_STORAGE_KEY =');
    const end = themeSrc.indexOf('    function getAiRetryCount(');
    const cSlice = themeSrc.slice(start, end);

    const store = new Map<string, string>();
    const fetchCalls: Array<{ url: string; method?: string; headers?: Record<string, string>; body?: string }> = [];
    const sandbox: Record<string, unknown> = {
      communityRelayUrl: 'https://relay.example.workers.dev',
      CLIENT_VERSION: '4.1.6',
      toolkitStorage: {
        get: (k: string) => (store.has(k) ? store.get(k)! : null),
        set: (k: string, v: unknown) => store.set(k, String(v ?? '')),
        remove: (k: string) => store.delete(k),
      },
      GM_getValue: (k: string, d = '') => (store.has(k) ? store.get(k)! : d),
      GM_setValue: (k: string, v: unknown) => store.set(k, String(v ?? '')),
      GM_deleteValue: (k: string) => store.delete(k),
      fetch: vi.fn(async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
        fetchCalls.push({ url, method: init.method, headers: init.headers, body: init.body });
        if (url.endsWith('/keys/register')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ keyId: 'k-123', ok: true }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }),
      updateAiAssistantUI: () => {},
      crypto,
      TextEncoder,
      localStorage: makeMemoryStorage(),
    };
    vm.createContext(sandbox);
    vm.runInContext(cSlice, sandbox);

    expect((sandbox.isContributorOptedOut as () => boolean)()).toBe(false);
    (sandbox.setContributorOptOut as (b: boolean) => void)(true);
    expect((sandbox.isContributorOptedOut as () => boolean)()).toBe(true);
    (sandbox.setContributorOptOut as (b: boolean) => void)(false);

    const regRes = await (sandbox.registerContributorKey as (opts: { key: string; provider: string }) => Promise<{ keyId: string }>)({ key: 'sk-ant-123456', provider: 'anthropic' });
    expect(regRes.keyId).toBe('k-123');
    const regCall = fetchCalls.find(c => c.url.endsWith('/keys/register'));
    expect(regCall?.headers?.['X-AMAES-Owner-Token']).toBeTruthy();
    const parsedBody = JSON.parse(regCall?.body || '{}');
    expect(parsedBody.ownerToken).toBeUndefined();
    expect(parsedBody.provider).toBe('anthropic');

    // noteContributorActivity 60s throttle + force override
    await (sandbox.noteContributorActivity as (opts?: { force?: boolean }) => Promise<void>)({});
    const pingsBeforeThrottle = fetchCalls.filter(c => c.url.endsWith('/keys/activity')).length;
    await (sandbox.noteContributorActivity as (opts?: { force?: boolean }) => Promise<void>)({});
    expect(fetchCalls.filter(c => c.url.endsWith('/keys/activity')).length).toBe(pingsBeforeThrottle);
    await (sandbox.noteContributorActivity as (opts?: { force?: boolean }) => Promise<void>)({ force: true });
    expect(fetchCalls.filter(c => c.url.endsWith('/keys/activity')).length).toBe(pingsBeforeThrottle + 1);
  });

  it('A3.2: defaults amaes_ai_auto_select to false and keeps cached AI answers display-only unless opted in', async () => {
    const themeSrc = fs.readFileSync(path.join(SRC_DIR, 'ui', 'theme.js'), 'utf8');
    const geminiSrc = fs.readFileSync(path.join(SRC_DIR, 'ai', 'gemini.js'), 'utf8');

    const aiAutoStart = themeSrc.indexOf('    const rawAiAutoSelectSetting =');
    const aiAutoEnd = themeSrc.indexOf('    let aiRetryCount =', aiAutoStart);
    const themeAutoSlice = themeSrc.slice(aiAutoStart, aiAutoEnd);

    const canAutoStart = geminiSrc.indexOf('    function canAutoSelectAiForQuestion(');
    const canAutoEnd = geminiSrc.indexOf('    async function solveMatchingRowWithAi(', canAutoStart);
    const canAutoSlice = geminiSrc.slice(canAutoStart, canAutoEnd);

    const store = new Map<string, string>();
    const localStorage = makeMemoryStorage();
    const sandbox: Record<string, unknown> = {
      toolkitStorage: {
        get: (k: string) => (store.has(k) ? store.get(k)! : null),
        set: (k: string, v: unknown) => store.set(k, String(v ?? '')),
      },
      localStorage,
      detectCourseInfo: () => ({ subjectCode: 'CS6301' }),
      isCourseNonReviewable: () => false,
      isAutoQuizPausedState: () => false,
      isQuestionManuallyEdited: () => false,
    };
    vm.createContext(sandbox);
    vm.runInContext(`${themeAutoSlice}\n${canAutoSlice}\nthis.__getAiAutoSelect = () => aiAutoSelect;`, sandbox);

    expect((sandbox.__getAiAutoSelect as () => boolean)()).toBe(false);
    expect((sandbox.canAutoSelectAiForQuestion as () => boolean)()).toBe(false);

    // Persisted string 'true' opts in cleanly
    store.set('amaes_ai_auto_select', 'true');
    expect((sandbox.canAutoSelectAiForQuestion as () => boolean)()).toBe(true);
  });

  it('D1 & D2: includes timer-card non-overlap CSS and opens Gemini Web cleanly without ?q= URL bloat', async () => {
    const themeSrc = fs.readFileSync(path.join(SRC_DIR, 'ui', 'theme.js'), 'utf8');
    expect(themeSrc).toContain('#quiz-timer-wrapper');
    expect(themeSrc).toContain('.amaes-answer-copy-card');

    const promptsSrc = fs.readFileSync(path.join(SRC_DIR, 'ai', 'prompts.js'), 'utf8');
    const openStart = promptsSrc.indexOf('    function openExternalAi(');
    const openEnd = promptsSrc.indexOf('    function showWebAiHelperModal(', openStart);
    const openSlice = promptsSrc.slice(openStart, openEnd);

    const openedUrls: string[] = [];
    const copied: string[] = [];
    const sandbox: Record<string, unknown> = {
      isTermsAcknowledged: () => true,
      aiPromptHint: true,
      setActiveQuestion: () => {},
      extractQuestionData: () => ({ qNum: '1', qText: 'Test question' }),
      shouldInjectAiContext: () => false,
      formatQuestionForAI: () => 'Test prompt body',
      copyToClipboard: async (txt: string) => {
        copied.push(txt);
        return true;
      },
      copyQuestionWithOptionalImage: async (_q: unknown, txt: string) => {
        copied.push(txt);
        return { withImage: false };
      },
      window: { open: (url: string) => openedUrls.push(url) },
      showToast: () => {},
      log: () => {},
    };
    vm.createContext(sandbox);
    vm.runInContext(openSlice, sandbox);

    const mockQue = new MiniElement('div', { class: 'que multichoice' });
    (sandbox.openExternalAi as (p: string, q: MiniElement) => void)('gemini', mockQue);
    await Promise.resolve();
    await Promise.resolve();
    expect(copied).toEqual(['Test prompt body']);
    expect(openedUrls).toEqual(['https://gemini.google.com/app']);
    expect(openedUrls[0]).not.toContain('?q=');
  });

  function createM4SolverHarness(bodyHtml: string, cachedDbSeed: unknown[] = [], opts: { isAttemptPage?: boolean } = {}) {
    const detSrc = fs.readFileSync(path.join(SRC_DIR, 'moodle', 'detector.js'), 'utf8');
    const solverSrc = fs.readFileSync(path.join(SRC_DIR, 'quiz', 'solver.js'), 'utf8');
    const diagSrc = fs.readFileSync(path.join(SRC_DIR, 'dev', 'diagnostics.js'), 'utf8');
    const themeSrc = fs.readFileSync(path.join(SRC_DIR, 'ui', 'theme.js'), 'utf8');
    const promptsSrc = fs.readFileSync(path.join(SRC_DIR, 'ai', 'prompts.js'), 'utf8');

    const detSlice = detSrc.slice(
      detSrc.indexOf('    function normalizeText('),
      detSrc.indexOf('    // Auto-closes Moodle 4'),
    );
    const diagCleanSlice = diagSrc.slice(
      diagSrc.indexOf('    const SUP_MAP ='),
      diagSrc.indexOf('    // Fetch or convert an image URL'),
    );
    const solverBaseSlice = solverSrc.slice(
      solverSrc.indexOf('    function getQuizStorageId('),
      solverSrc.indexOf('    function cleanFillBlankAnswer('),
    );
    const solverBannerSlice = solverSrc.slice(
      solverSrc.indexOf('    function renderBrokenKeyWarningBanner('),
      solverSrc.indexOf('    function renderNewQuestionFocusBanner('),
    );
    const solverConfirmSlice = solverSrc.slice(
      solverSrc.indexOf('    function isConfirmedCandidate('),
      solverSrc.indexOf('    function setQuestionStudyGuideTag('),
    );
    const solverHighlightSlice = solverSrc.slice(
      solverSrc.indexOf('    let knownWrongAnswerWarningListenersBound = false;'),
      solverSrc.indexOf('    // ── Auto-Quiz Master'),
    );
    const safeThemeElimSlice = themeSrc.slice(
      themeSrc.indexOf('    function isChoiceRowEliminated('),
    );
    const promptsFmtSlice = promptsSrc.slice(
      promptsSrc.indexOf('    function getQuizSessionKey('),
      promptsSrc.indexOf('    // Format all questions on current quiz page for AI'),
    );

    const { window: domWin, document: domDoc } = parseHTML(`<!DOCTYPE html><html><head><title>IT6202 Quiz</title></head><body>${bodyHtml}</body></html>`);
    if (domWin.Element && !('innerText' in domWin.Element.prototype)) {
      Object.defineProperty(domWin.Element.prototype, 'innerText', {
        get() { return this.textContent || ''; },
        set(v: string) { this.textContent = v; },
        configurable: true,
      });
    }
    if (domWin.HTMLOptionElement && !('text' in domWin.HTMLOptionElement.prototype)) {
      Object.defineProperty(domWin.HTMLOptionElement.prototype, 'text', {
        get() { return this.textContent || ''; },
        set(v: string) { this.textContent = v; },
        configurable: true,
      });
    }
    if (domWin.HTMLSelectElement) {
      Object.defineProperty(domWin.HTMLSelectElement.prototype, 'value', {
        get() {
          const optsList = Array.from(this.querySelectorAll('option')) as HTMLOptionElement[];
          const sel = optsList.find((o) => o.hasAttribute('selected') || o.selected);
          const target = sel || optsList[0];
          return target ? (target.getAttribute('value') ?? '') : '';
        },
        set(val: string) {
          const strVal = String(val ?? '');
          const optsList = Array.from(this.querySelectorAll('option')) as HTMLOptionElement[];
          optsList.forEach((opt) => {
            opt.selected = (opt.getAttribute('value') ?? '') === strVal;
          });
        },
        configurable: true,
      });
    }
    if (domWin.HTMLInputElement) {
      const checkedMap = new WeakMap<object, boolean>();
      Object.defineProperty(domWin.HTMLInputElement.prototype, 'checked', {
        get() { return checkedMap.has(this) ? checkedMap.get(this)! : this.hasAttribute('checked'); },
        set(v: boolean) {
          const b = Boolean(v);
          checkedMap.set(this, b);
          if (b) this.setAttribute('checked', '');
          else this.removeAttribute('checked');
        },
        configurable: true,
      });
    }

    const localStorage = makeMemoryStorage();
    const sessionStorage = makeMemoryStorage();
    const anomalyEvents: Array<Record<string, unknown>> = [];
    let currentCachedDb = cachedDbSeed;

    const sandbox: Record<string, unknown> = {
      document: domDoc,
      window: {
        location: { href: 'https://semestral.amaes.com/mod/quiz/attempt.php?attempt=1201&cmid=55', search: '?attempt=1201&cmid=55', origin: 'https://semestral.amaes.com' },
        addEventListener: () => {},
      },
      localStorage,
      sessionStorage,
      URLSearchParams,
      DOMParser: class {
        parseFromString(str: string) {
          return parseHTML(`<!DOCTYPE html><html><body>${str || ''}</body></html>`).document;
        }
      },
      Event: domWin.Event,
      navigator: { clipboard: { writeText: async () => {} } },
      ICONS: { xCircle: 'X', checkCircle: 'OK', target: 'T', gemini: 'G', copy: 'C', rotateCcw: 'R', lightbulb: 'L', external: 'E' },
      autoPickQuiz: true,
      autoQuizMode: true,
      autoPickStudyGuideFallback: false,
      aiAutoSelect: false,
      copyIncludeConfidence: true,
      isTermsAcknowledged: () => true,
      checkIsQuizPage: () => true,
      checkIsReviewPage: () => false,
      checkIsQuizAttemptPage: () => (opts.isAttemptPage !== undefined ? opts.isAttemptPage : true),
      detectCourseInfo: () => ({ subjectCode: 'IT6202', subjectName: 'Database Management', currentActivityTitle: 'Quiz 1' }),
      isCourseNonReviewable: () => false,
      isAutoQuizPausedState: () => false,
      isQuestionManuallyEdited: () => false,
      isQuestionAnswered: (q: Element) => Boolean(q.querySelector('.answer input:checked')),
      getRemoteRule: (_k: string, d: unknown) => d,
      safelySelectInput: (el: HTMLInputElement) => { el.checked = true; },
      recordAttemptAnswerEvidence: () => {},
      renderNewQuestionFocusBanner: () => {},
      updateNextButtonIndicator: () => {},
      setLog: () => {},
      escapeHtml: (s: string) => String(s || ''),
      getStoredAmauoedUrl: () => '',
      detectAndReportQuestionAnomaly: (ev: Record<string, unknown>) => {
        anomalyEvents.push(ev);
      },
      identifyQuestionType: (q: Element) => (q.classList.contains('match') ? 'match' : (q.querySelector('select') ? 'gapselect' : 'multichoice')),
      parseMoodleQuestionGrade: () => ({ isZeroMark: false, earned: null, max: null }),
      hasChoiceCheckmark: () => false,
      hasChoiceCross: () => false,
      getQuestionTextInputs: () => [],
      getCachedAnswers: () => currentCachedDb,
      setQuestionAiTag: () => {},
      setQuestionStudyGuideTag: () => {},
      updateQuestionAiDrawerState: () => {},
      extractQuestionData: (q: Element) => ({
        qNum: '1',
        qText: (q.querySelector('.qtext')?.textContent || '').trim(),
        choices: Array.from(q.querySelectorAll('.answer label')).map(l => (l.textContent || '').trim()),
        questionType: q.classList.contains('match') ? 'match' : (q.querySelector('select') ? 'gapselect' : 'multichoice'),
        isGapSelect: Boolean(q.querySelector('select')),
        gapSelectOptions: q.querySelector('select')
          ? [{ index: 1, options: Array.from(q.querySelectorAll('select option')).map(o => (o.textContent || '').trim()) }]
          : [],
      }),
      getCachedAiAnswer: () => null,
      resolveCandidateSourceMeta: (c: Record<string, unknown>) => ({
        sourceLabel: c?.verified ? 'Verified' : (String(c?.source || '').includes('study_guide') ? 'Study Guide (Unconfirmed)' : 'Unverified'),
        sourceColor: c?.verified ? '#10b981' : '#f59e0b',
        sourceBg: 'rgba(16,185,129,0.08)',
        sourceUrl: null,
        isVerified: Boolean(c?.verified),
        isStudyGuide: String(c?.source || '').includes('study_guide'),
        isAi: false,
      }),
      createAnswerCopyButton: () => domDoc.createElement('button'),
      console,
    };
    const matchPromptSlice = solverSrc.slice(
      solverSrc.indexOf('    function extractQuestionMatchPrompt('),
      solverSrc.indexOf('    // Check whether every question on the current attempt page'),
    );
    vm.createContext(sandbox);
    vm.runInContext(
      `${detSlice}\n${diagCleanSlice}\n${solverBaseSlice}\n${solverBannerSlice}\n${solverConfirmSlice}\n${matchPromptSlice}\n` +
      `function getQuizAttemptSummary() { return null; }\n` +
      `${solverHighlightSlice}\n${safeThemeElimSlice}\n${promptsFmtSlice}`,
      sandbox,
    );

    return {
      sandbox,
      domDoc,
      anomalyEvents,
      setCachedDb: (nextDb: unknown[]) => {
        currentCachedDb = nextDb;
      },
    };
  }

  it('M4: solver.js handles 3-of-4 remaining unverified, halts 4-of-4 radio & dropdown broken-key with coupled consumers, and recovers on newer Cloud-Verified', () => {
    const makeHarness = (bodyHtml: string, cachedDbSeed: unknown[] = []) =>
      createM4SolverHarness(bodyHtml, cachedDbSeed);

    // 1. 3-of-4 wrong -> 3 .amaes-eliminated-choice rows + 1 Remaining (Unverified), zero Verified badge, zero auto-select
    const h3of4 = makeHarness(`
      <div class="que multichoice" id="q-3of4">
        <div class="formulation">
          <div class="qtext">Which SQL keyword checks for missing values?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="q3" value="0"><label>a. == NULL</label></div>
            <div class="r1"><input type="radio" name="q3" value="1"><label>b. IS EMPTY</label></div>
            <div class="r0"><input type="radio" name="q3" value="2"><label>c. EQUALS NULL</label></div>
            <div class="r1"><input type="radio" name="q3" value="3"><label>d. IS NULL</label></div>
          </div>
        </div>
      </div>
    `);
    const db3of4 = [
      {
        qRaw: 'Which SQL keyword checks for missing values?',
        qNorm: 'which sql keyword checks for missing values',
        ansRaw: '',
        verified: false,
        wrongAnswerEvidence: true,
        wrongAnswers: [
          { text: '== NULL', norm: '== null' },
          { text: 'IS EMPTY', norm: 'is empty' },
          { text: 'EQUALS NULL', norm: 'equals null' },
        ],
      },
    ];
    (h3of4.sandbox.highlightQuizAnswers as (d: unknown[], a: boolean) => unknown)(db3of4, true);
    const q3 = h3of4.domDoc.querySelector('#q-3of4')!;
    expect(q3.querySelectorAll('.amaes-eliminated-choice')).toHaveLength(3);
    expect(q3.querySelectorAll('.amaes-verified-badge')).toHaveLength(0);
    expect(q3.querySelectorAll('.amaes-remaining-unverified-choice')).toHaveLength(1);
    expect(q3.querySelector('.amaes-probability-hint')?.textContent).toContain('1 Remaining (Unverified)');
    expect(Array.from(q3.querySelectorAll('input')).some(i => (i as HTMLInputElement).checked)).toBe(false);

    // 2. 4-of-4 wrong (radio AND dropdown) -> halts elimination, renders .amaes-broken-key-warning, isolates coupled consumers, deduplicates telemetry
    const hBroken = makeHarness(`
      <div class="que multichoice" id="q-radio-broken">
        <div class="formulation">
          <div class="qtext">All four choices wrong radio question?</div>
          <div class="answer">
            <div class="r0"><input type="radio" name="qb" value="0"><label>a. Opt One</label></div>
            <div class="r1"><input type="radio" name="qb" value="1"><label>b. Opt Two</label></div>
            <div class="r0"><input type="radio" name="qb" value="2"><label>c. Opt Three</label></div>
            <div class="r1"><input type="radio" name="qb" value="3"><label>d. Opt Four</label></div>
          </div>
          <div class="amaes-known-wrong-answer-warning">stale warning</div>
        </div>
      </div>
      <div class="que gapselect" id="q-drop-broken">
        <div class="formulation">
          <div class="qtext">Dropdown broken key question?</div>
          <div class="answer">
            <select name="qd">
              <option value="0">Choose...</option>
              <option value="1">Alpha (Eliminated)</option>
              <option value="2">Beta</option>
            </select>
          </div>
        </div>
      </div>
    `);
    const dbBroken = [
      {
        qRaw: 'All four choices wrong radio question?',
        qNorm: 'all four choices wrong radio question',
        ansRaw: '',
        verified: false,
        source: 'anomaly_demoted',
        brokenKey: true,
        lastEvidenceAt: '2026-12-10T00:00:00Z',
        wrongAnswerEvidence: true,
        wrongAnswers: [
          { text: 'Opt One', norm: 'opt one' },
          { text: 'Opt Two', norm: 'opt two' },
          { text: 'Opt Three', norm: 'opt three' },
          { text: 'Opt Four', norm: 'opt four' },
        ],
      },
      {
        qRaw: 'Dropdown broken key question?',
        qNorm: 'dropdown broken key question',
        ansRaw: '',
        verified: false,
        wrongAnswerEvidence: true,
        wrongAnswers: [
          { text: 'Alpha', norm: 'alpha' },
          { text: 'Beta', norm: 'beta' },
        ],
      },
    ];
    hBroken.setCachedDb(dbBroken);

    const highlightBroken = hBroken.sandbox.highlightQuizAnswers as (d: unknown[], a: boolean) => unknown;
    highlightBroken(dbBroken, true);
    // Re-run to verify ALL_CHOICES_ELIMINATED telemetry deduplicates per session
    highlightBroken(dbBroken, true);

    const qRadioBroken = hBroken.domDoc.querySelector('#q-radio-broken') as HTMLElement;
    const qDropBroken = hBroken.domDoc.querySelector('#q-drop-broken') as HTMLElement;

    expect(qRadioBroken.dataset.amaesBrokenKey).toBe('true');
    expect(qRadioBroken.querySelectorAll('.amaes-eliminated-choice')).toHaveLength(0);
    expect(qRadioBroken.querySelectorAll('.amaes-remaining-unverified-choice')).toHaveLength(0);
    expect(qRadioBroken.querySelectorAll('.amaes-known-wrong-answer-warning')).toHaveLength(0);
    expect(Array.from(qRadioBroken.querySelectorAll('input')).some(i => (i as HTMLInputElement).checked)).toBe(false);
    const brokenBanner = qRadioBroken.querySelector('.amaes-broken-key-warning');
    expect(brokenBanner).not.toBeNull();
    expect(brokenBanner?.textContent).toContain('BROKEN OR UPDATED KEY');
    expect(GENERIC_EMOJI_RE.test(brokenBanner?.textContent || '')).toBe(false);

    // Dropdown broken key halts elimination and strips "(Eliminated)"
    expect(qDropBroken.dataset.amaesBrokenKey).toBe('true');
    expect(qDropBroken.querySelectorAll('.amaes-select-elim-hint')).toHaveLength(0);
    expect(qDropBroken.querySelectorAll('.amaes-broken-key-warning')).toHaveLength(1);
    expect(Array.from(qDropBroken.querySelectorAll('option')).some(o => (o.textContent || '').includes('(Eliminated)'))).toBe(false);

    // Coupled consumers: updateKnownWrongAnswerWarning, theme.js getEliminatedChoicesForQuestion, prompts.js formatQuestionForAI, diagnostics.js cleanDOMToAI, extractQuestionMatchPrompt
    (hBroken.sandbox.updateKnownWrongAnswerWarning as (q: Element) => void)(qRadioBroken);
    expect(qRadioBroken.querySelectorAll('.amaes-known-wrong-answer-warning')).toHaveLength(0);

    const elimSet = (hBroken.sandbox.getEliminatedChoicesForQuestion as (q: Element, qd: unknown, c: string) => Set<string>)(
      qRadioBroken,
      { qText: 'All four choices wrong radio question?' },
      'IT6202',
    );
    expect(elimSet.size).toBe(0);

    const aiPrompt = (hBroken.sandbox.formatQuestionForAI as (q: Element, h?: boolean, f?: boolean | null) => string)(
      qRadioBroken,
      true,
      false,
    );
    expect(aiPrompt).not.toContain('CONFIRMED WRONG');
    expect(aiPrompt).not.toContain('DO NOT SELECT');

    const cleanedFormulation = (hBroken.sandbox.cleanDOMToAI as (el: Element) => string)(qRadioBroken.querySelector('.formulation')!);
    expect(cleanedFormulation).not.toContain('BROKEN OR UPDATED KEY');
    const extractedPrompt = (hBroken.sandbox.extractQuestionMatchPrompt as (q: Element) => string)(qRadioBroken);
    expect(extractedPrompt).toBe('All four choices wrong radio question?');

    // Telemetry deduplicated: 1 event for radio + 1 event for dropdown (not 4 across 2 runs)
    const allElimEvents = hBroken.anomalyEvents.filter(e => e.anomalyType === 'ALL_CHOICES_ELIMINATED');
    expect(allElimEvents).toHaveLength(2);

    // 3. Subsequent Cloud-Verified (verified_db / moodle_100_percent) recovery overrides stale wrongAnswers cleanly (lastVerifiedAt > lastEvidenceAt)
    const recoveredDb = [
      ...dbBroken,
      {
        qRaw: 'All four choices wrong radio question?',
        qNorm: 'all four choices wrong radio question',
        ansRaw: 'Opt Three',
        ansNorm: 'opt three',
        verified: true,
        source: 'verified_db',
        evidenceType: 'moodle_100_percent',
        lastVerifiedAt: '2026-12-18T00:00:00Z',
      },
    ];
    hBroken.setCachedDb(recoveredDb);
    highlightBroken(recoveredDb, true);

    expect(qRadioBroken.dataset.amaesBrokenKey).toBeUndefined();
    expect(qRadioBroken.querySelectorAll('.amaes-broken-key-warning')).toHaveLength(0);
    const verifiedBadges = qRadioBroken.querySelectorAll('.amaes-verified-badge');
    expect(verifiedBadges).toHaveLength(1);
    expect((qRadioBroken.querySelector('input[value="2"]') as HTMLInputElement).checked).toBe(true);
  });

  it('BUG-1 & BUG-2: suppresses stale study_guide copy card on broken-key gapselect and handles unanswered .que.match rows (2-of-3 & 3-of-3 wrong)', () => {
    // BUG-1: broken-key gapselect (<select>) with 100% selectable options wrong + stale unverified study_guide candidate
    const bug1Harness = createM4SolverHarness(
      `
      <div class="que gapselect" id="q-bug1">
        <div class="formulation">
          <div class="qtext">Select the broken-key dropdown term</div>
          <div class="answer">
            <select name="qb1">
              <option value="0">Choose...</option>
              <option value="1">Alpha</option>
              <option value="2">Beta</option>
            </select>
          </div>
        </div>
      </div>
      `,
      [],
      { isAttemptPage: false },
    );
    const dbBug1 = [
      {
        qRaw: 'Select the broken-key dropdown term',
        qNorm: 'select the broken-key dropdown term',
        ansRaw: '',
        verified: false,
        wrongAnswerEvidence: true,
        wrongAnswers: [
          { text: 'Alpha', norm: 'alpha' },
          { text: 'Beta', norm: 'beta' },
        ],
      },
      {
        qRaw: 'Select the broken-key dropdown term',
        qNorm: 'select the broken-key dropdown term',
        ansRaw: 'Gamma',
        ansNorm: 'gamma',
        verified: false,
        source: 'study_guide',
      },
    ];
    bug1Harness.setCachedDb(dbBug1);
    const resBug1 = (bug1Harness.sandbox.highlightQuizAnswers as (d: unknown[], a: boolean) => { matched: number; total: number })(dbBug1, true);
    const qBug1 = bug1Harness.domDoc.querySelector('#q-bug1') as HTMLElement;
    expect(resBug1.matched).toBe(0);
    expect(qBug1.dataset.amaesBrokenKey).toBe('true');
    expect(qBug1.querySelectorAll('.amaes-broken-key-warning')).toHaveLength(1);
    expect(qBug1.querySelector('.amaes-answer-copy-card')).toBeNull();
    expect(qBug1.querySelectorAll('.amaes-select-hint')).toHaveLength(0);
    expect(qBug1.textContent).not.toContain('Gamma');

    // Also verify on attempt page (isAttemptPage: true) no answer items or stale study_guide suggestion appear
    const bug1AttemptHarness = createM4SolverHarness(
      `
      <div class="que gapselect" id="q-bug1-attempt">
        <div class="formulation">
          <div class="qtext">Select the broken-key dropdown term</div>
          <div class="answer">
            <select name="qb1a">
              <option value="0">Choose...</option>
              <option value="1">Alpha</option>
              <option value="2">Beta</option>
            </select>
          </div>
        </div>
      </div>
      `,
      dbBug1,
      { isAttemptPage: true },
    );
    const resBug1Attempt = (bug1AttemptHarness.sandbox.highlightQuizAnswers as (d: unknown[], a: boolean) => { matched: number; total: number })(dbBug1, true);
    const qBug1Attempt = bug1AttemptHarness.domDoc.querySelector('#q-bug1-attempt') as HTMLElement;
    expect(resBug1Attempt.matched).toBe(0);
    expect(qBug1Attempt.querySelectorAll('.amaes-broken-key-warning')).toHaveLength(1);
    expect(qBug1Attempt.querySelectorAll('.amaes-answer-copy-item')).toHaveLength(0);
    expect(qBug1Attempt.textContent).not.toContain('Gamma');

    // BUG-2: unanswered .que.match <select> rows (rowCandidate === null with non-empty rowWrongAnswers)
    const bug2Harness = createM4SolverHarness(`
      <div class="que match" id="q-bug2-2of3">
        <div class="formulation">
          <div class="qtext">Match each term (2 of 3 wrong)</div>
          <div class="answer">
            <table class="answer">
              <tbody>
                <tr class="r0">
                  <td class="text">Subprompt with two wrong options</td>
                  <td class="control">
                    <select name="m1">
                      <option value="0">Choose...</option>
                      <option value="1">Opt A</option>
                      <option value="2">Opt B</option>
                      <option value="3">Opt C</option>
                    </select>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div class="que match" id="q-bug2-3of3">
        <div class="formulation">
          <div class="qtext">Match each term (3 of 3 wrong)</div>
          <div class="answer">
            <table class="answer">
              <tbody>
                <tr class="r0">
                  <td class="text">Subprompt with all three wrong options</td>
                  <td class="control">
                    <select name="m2">
                      <option value="0">Choose...</option>
                      <option value="1">X1</option>
                      <option value="2">X2</option>
                      <option value="3">X3</option>
                    </select>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `);
    const dbBug2 = [
      {
        qRaw: 'Subprompt with two wrong options',
        qNorm: 'subprompt with two wrong options',
        ansRaw: '',
        verified: false,
        wrongAnswerEvidence: true,
        evidenceType: 'moodle_review_elimination',
        wrongAnswers: [
          { text: 'Opt A', norm: 'opt a' },
          { text: 'Opt B', norm: 'opt b' },
        ],
      },
      {
        qRaw: 'Subprompt with all three wrong options',
        qNorm: 'subprompt with all three wrong options',
        ansRaw: '',
        verified: false,
        wrongAnswerEvidence: true,
        evidenceType: 'moodle_review_elimination',
        wrongAnswers: [
          { text: 'X1', norm: 'x1' },
          { text: 'X2', norm: 'x2' },
          { text: 'X3', norm: 'x3' },
        ],
      },
    ];
    bug2Harness.setCachedDb(dbBug2);
    (bug2Harness.sandbox.highlightQuizAnswers as (d: unknown[], a: boolean) => unknown)(dbBug2, true);

    const qMatch2of3 = bug2Harness.domDoc.querySelector('#q-bug2-2of3') as HTMLElement;
    const sel2of3 = qMatch2of3.querySelector('select[name="m1"]') as HTMLSelectElement;
    const opts2of3 = Array.from(sel2of3.querySelectorAll('option')).map(o => o.textContent || '');
    expect(opts2of3).toEqual(['Choose...', 'Opt A (Eliminated)', 'Opt B (Eliminated)', 'Opt C']);
    expect(qMatch2of3.querySelector('.amaes-select-elim-hint')?.textContent).toContain('Opt A, Opt B');
    const selectHint2of3 = qMatch2of3.querySelector('.amaes-select-hint')?.textContent || '';
    expect(selectHint2of3).toContain('1 Remaining (Unverified)');
    expect(selectHint2of3).toContain('Opt C');
    expect(sel2of3.value).toBe('0');

    const qMatch3of3 = bug2Harness.domDoc.querySelector('#q-bug2-3of3') as HTMLElement;
    const sel3of3 = qMatch3of3.querySelector('select[name="m2"]') as HTMLSelectElement;
    const opts3of3 = Array.from(sel3of3.querySelectorAll('option')).map(o => o.textContent || '');
    expect(qMatch3of3.dataset.amaesBrokenKey).toBe('true');
    expect(qMatch3of3.querySelectorAll('.amaes-broken-key-warning')).toHaveLength(1);
    expect(qMatch3of3.querySelectorAll('.amaes-select-elim-hint')).toHaveLength(0);
    expect(opts3of3.some(t => t.includes('(Eliminated)'))).toBe(false);
    expect(sel3of3.value).toBe('0');
  });
});
