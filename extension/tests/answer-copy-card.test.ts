import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

class FakeClassList {
  private set = new Set<string>();
  constructor(initial = '') {
    initial
      .split(/\s+/)
      .filter(Boolean)
      .forEach((cls) => this.set.add(cls));
  }
  add(...tokens: string[]) {
    tokens.filter(Boolean).forEach((t) => this.set.add(t));
  }
  remove(...tokens: string[]) {
    tokens.forEach((t) => this.set.delete(t));
  }
  contains(token: string) {
    return this.set.has(token);
  }
  toString() {
    return Array.from(this.set).join(' ');
  }
  [Symbol.iterator]() {
    return this.set.values();
  }
}

class FakeNode {
  parentNode: FakeElement | null = null;
  constructor(public textContent: string) {}
  get parentElement() {
    return this.parentNode;
  }
  cloneNode() {
    return new FakeNode(this.textContent);
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.childNodes = this.parentNode.childNodes.filter((n) => n !== this);
    this.parentNode = null;
  }
}

class FakeElement {
  tagName: string;
  classList: FakeClassList;
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  childNodes: Array<FakeElement | FakeNode> = [];
  parentNode: FakeElement | null = null;
  value = '';
  checked = false;
  type = '';
  name = '';
  title = '';
  href = '';
  target = '';
  rel = '';
  selected = false;
  onclick: ((e?: unknown) => void) | null = null;
  private _innerHTML = '';

  constructor(tagName: string, attrs: Record<string, string> = {}, text = '') {
    this.tagName = tagName.toUpperCase();
    this.classList = new FakeClassList(attrs.class || '');
    Object.assign(this.attrs, attrs);
    if (attrs.type) this.type = attrs.type;
    if (attrs.name) this.name = attrs.name;
    if (attrs.value) this.value = attrs.value;
    if (text) this.appendChild(new FakeNode(text));
  }

  get parentElement() {
    return this.parentNode;
  }

  get className() {
    return this.classList.toString();
  }

  set className(val: string) {
    this.classList = new FakeClassList(val || '');
  }

  get children(): FakeElement[] {
    return this.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
  }

  get options(): FakeElement[] {
    return this.querySelectorAll('option');
  }

  get selectedIndex(): number {
    const opts = this.options;
    const idx = opts.findIndex((o) => o.value === this.value || o.selected);
    return idx >= 0 ? idx : 0;
  }

  get text(): string {
    return this.textContent;
  }

  set text(val: string) {
    this.textContent = val;
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(val: string) {
    this._innerHTML = val;
  }

  get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join('');
  }

  set textContent(val: string) {
    this.childNodes = val ? [new FakeNode(val)] : [];
  }

  get innerText(): string {
    return this.textContent;
  }

  set innerText(val: string) {
    this.textContent = val;
  }

  setAttribute(name: string, val: string) {
    this.attrs[name] = String(val);
    if (name === 'class') this.classList = new FakeClassList(val);
    if (name === 'type') this.type = val;
    if (name === 'name') this.name = val;
    if (name === 'value') this.value = val;
  }

  getAttribute(name: string) {
    if (name === 'class') return this.className;
    if (name === 'type' && !('type' in this.attrs) && this.type) return this.type;
    if (name === 'name' && !('name' in this.attrs) && this.name) return this.name;
    return name in this.attrs ? this.attrs[name] : null;
  }

  appendChild<T extends FakeElement | FakeNode>(node: T): T {
    if (node.parentNode) node.remove();
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  insertBefore<T extends FakeElement | FakeNode>(node: T, ref: FakeElement | FakeNode | null): T {
    if (!ref) return this.appendChild(node);
    if (node.parentNode) node.remove();
    const idx = this.childNodes.indexOf(ref);
    if (idx === -1) return this.appendChild(node);
    node.parentNode = this;
    this.childNodes.splice(idx, 0, node);
    return node;
  }

  insertAdjacentElement(pos: string, el: FakeElement) {
    if (!this.parentNode) return el;
    if (pos === 'afterend') {
      const idx = this.parentNode.childNodes.indexOf(this);
      if (el.parentNode) el.remove();
      el.parentNode = this.parentNode;
      this.parentNode.childNodes.splice(idx + 1, 0, el);
    }
    return el;
  }

  replaceWith(replacement: FakeElement | FakeNode | string) {
    if (!this.parentNode) return;
    const node = typeof replacement === 'string' ? new FakeNode(replacement) : replacement;
    if (node.parentNode) node.remove();
    const idx = this.parentNode.childNodes.indexOf(this);
    if (idx !== -1) {
      node.parentNode = this.parentNode;
      this.parentNode.childNodes.splice(idx, 1, node);
    }
    this.parentNode = null;
  }

  remove() {
    if (!this.parentNode) return;
    this.parentNode.childNodes = this.parentNode.childNodes.filter((n) => n !== this);
    this.parentNode = null;
  }

  cloneNode(deep = false): FakeElement {
    const copy = new FakeElement(this.tagName, { ...this.attrs, class: this.className });
    copy.value = this.value;
    copy.type = this.type;
    copy.name = this.name;
    copy.dataset = { ...this.dataset };
    if (deep) {
      this.childNodes.forEach((child) => {
        copy.appendChild(child instanceof FakeElement ? child.cloneNode(true) : child.cloneNode());
      });
    }
    return copy;
  }

  dispatchEvent() {
    return true;
  }

  private matchesSimple(part: string): boolean {
    let rem = part.trim();
    if (!rem) return false;

    const notMatches: string[] = [];
    rem = rem.replace(/:not\(([^)]+)\)/g, (_m, inner: string) => {
      notMatches.push(inner.trim());
      return '';
    });

    const attrMatches: Array<{ key: string; op: string; val: string }> = [];
    rem = rem.replace(/\[([^\]=~*^$|]+)(?:([*^$~|]?=)["']?([^"'\]]*)["']?)?\]/g, (_m, key, op = '', val = '') => {
      attrMatches.push({ key: key.trim(), op, val });
      return '';
    });

    const classes: string[] = [];
    rem = rem.replace(/\.([a-zA-Z0-9_-]+)/g, (_m, cls) => {
      classes.push(cls);
      return '';
    });

    let id = '';
    rem = rem.replace(/#([a-zA-Z0-9_-]+)/g, (_m, i) => {
      id = i;
      return '';
    });

    const tag = rem.trim().toUpperCase();
    if (tag && tag !== '*' && this.tagName !== tag) return false;
    if (id && this.attrs.id !== id) return false;
    if (classes.some((c) => !this.classList.contains(c))) return false;
    for (const a of attrMatches) {
      const actual = this.getAttribute(a.key);
      if (!a.op) {
        if (actual === null) return false;
      } else if (a.op === '=') {
        if (actual !== a.val) return false;
      } else if (a.op === '*=') {
        if (!actual || !actual.includes(a.val)) return false;
      }
    }
    for (const neg of notMatches) {
      if (this.matchesSimple(neg)) return false;
    }
    return true;
  }

  matches(selector: string): boolean {
    return selector.split(',').some((sel) => {
      const chain = sel.trim().split(/\s+/).filter(Boolean);
      if (chain.length === 0) return false;
      const last = chain[chain.length - 1];
      if (last === '>') return false;
      if (!this.matchesSimple(last)) return false;
      if (chain.length === 1) return true;
      let cursor: FakeElement | null = this;
      for (let i = chain.length - 2; i >= 0; i -= 1) {
        const token = chain[i];
        if (token === '>') {
          const parentToken = chain[i - 1];
          i -= 1;
          cursor = cursor?.parentNode || null;
          if (!cursor || !cursor.matchesSimple(parentToken)) return false;
        } else {
          cursor = cursor?.parentNode || null;
          while (cursor && !cursor.matchesSimple(token)) {
            cursor = cursor.parentNode;
          }
          if (!cursor) return false;
        }
      }
      return true;
    });
  }

  closest(selector: string): FakeElement | null {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] || null;
  }

  addEventListener() {}
}

function loadCopyCardHarness() {
  const rootDir = path.resolve(import.meta.dirname, '..', 'toolkit-src');
  const detectorSrc = fs.readFileSync(path.join(rootDir, 'moodle', 'detector.js'), 'utf8');
  const diagnosticsSrc = fs.readFileSync(path.join(rootDir, 'dev', 'diagnostics.js'), 'utf8');
  const solverSrc = fs.readFileSync(path.join(rootDir, 'quiz', 'solver.js'), 'utf8');

  const detStart = detectorSrc.indexOf('    function normalizeText(');
  const detEnd = detectorSrc.indexOf('    // Auto-closes Moodle 4', detStart);
  const detSlice = detectorSrc.slice(detStart, detEnd);

  const cleanStart = diagnosticsSrc.indexOf('    const SUP_MAP =');
  const cleanEnd = diagnosticsSrc.indexOf('    // Fetch or convert an image URL', cleanStart);
  const cleanSlice = diagnosticsSrc.slice(cleanStart, cleanEnd);

  const idTypeStart = diagnosticsSrc.indexOf('    function mapQuestionTypeCategory(');
  const idTypeEnd = diagnosticsSrc.indexOf('    function recordUnknownQuestionType(', idTypeStart);
  const idTypeSlice = diagnosticsSrc.slice(idTypeStart, idTypeEnd);

  const doc = new FakeElement('body');
  const copiedTexts: string[] = [];
  const lsStore = new Map<string, string>();

  const sandbox: Record<string, unknown> = {
    DOMParser: class {
      parseFromString(str: string) {
        return { body: { textContent: String(str || '').replace(/<[^>]+>/g, '') } };
      }
    },
    Event: class {
      type: string;
      bubbles: boolean;
      constructor(type: string, opts?: { bubbles?: boolean }) {
        this.type = type;
        this.bubbles = Boolean(opts?.bubbles);
      }
    },
    MouseEvent: class {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    },
    HTMLInputElement: class {},
    window: {
      location: {
        pathname: '/2612/mod/quiz/attempt.php',
        search: '?attempt=12345&cmid=5902&page=1',
        href: 'https://semestral.amaes.com/2612/mod/quiz/attempt.php?attempt=12345&cmid=5902&page=1',
      },
      addEventListener: () => {},
    },
    document: {
      title: 'Quiz 1',
      createElement: (tag: string) => new FakeElement(tag),
      createTextNode: (text: string) => new FakeNode(text),
      querySelectorAll: (sel: string) => doc.querySelectorAll(sel),
      querySelector: (sel: string) => doc.querySelector(sel),
      addEventListener: () => {},
    },
    localStorage: {
      getItem: (k: string) => (lsStore.has(k) ? lsStore.get(k)! : null),
      setItem: (k: string, v: string) => { lsStore.set(k, String(v)); },
      removeItem: (k: string) => { lsStore.delete(k); },
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    copyToClipboard: (txt: string) => {
      copiedTexts.push(txt);
      return Promise.resolve();
    },
    ICONS: { zap: '', xCircle: '', checkCircle: '', target: '', external: '', lightbulb: '', rotateCcw: '', copy: '', check: '', gemini: '' },
    autoQuizMode: false,
    autoPickQuiz: false,
    autoPickStudyGuideFallback: false,
    autoNextQuiz: false,
    autoNextVerified: false,
    adaptiveProbeQuiz: false,
    adaptiveProbeBudget: 2,
    fastQuizMode: false,
    autoSubmitQuiz: false,
    knownWrongAnswerWarningListenersBound: false,
    isTermsAcknowledged: () => true,
    checkIsReviewPage: () => false,
    checkIsQuizAttemptPage: () => true,
    checkIsQuizPage: () => true,
    detectCourseInfo: () => ({ subjectCode: 'CS6204', subjectName: 'Computer Architecture' }),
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
    renderNewQuestionFocusBanner: (que: FakeElement, qNum: string) => {
      const banner = new FakeElement('div', { class: 'amaes-new-question-focus-banner' }, `NO SAVED ${qNum}`);
      (que.querySelector('.formulation') || que).appendChild(banner);
    },
    updateNextButtonIndicator: () => {},
    extractQuestionData: () => ({}),
    showToast: () => {},
    setLog: () => {},
    logDebug: () => {},
    escapeHtml: (s: string) => String(s),
    setTimeout,
    clearTimeout,
    Date,
    Math,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    Promise,
    console,
  };

  vm.runInNewContext(`${detSlice}\n${cleanSlice}\n${idTypeSlice}\n${solverSrc}`, sandbox);
  return { doc, copiedTexts, sandbox };
}

describe('in-question answer display & copy card', () => {
  it('displays answer copy card on a single short-answer card and copies on click', async () => {
    const { doc, copiedTexts, sandbox } = loadCopyCardHarness();

    const que = new FakeElement('div', { class: 'que shortanswer' });
    const formulation = new FakeElement('div', { class: 'formulation' });
    const qtext = new FakeElement('div', { class: 'qtext' }, 'What component stores the address of the next instruction to execute?');
    const textInput = new FakeElement('input', { type: 'text', class: 'form-control' });
    formulation.appendChild(qtext);
    formulation.appendChild(textInput);
    que.appendChild(formulation);
    doc.appendChild(que);

    const db = [
      {
        qRaw: 'What component stores the address of the next instruction to execute?',
        qNorm: 'what component stores the address of the next instruction to execute',
        ansRaw: 'Program Counter',
        ansNorm: 'program counter',
        verified: true,
        source: 'review_screen',
        questionType: 'shortanswer',
      },
    ];

    const highlight = sandbox.highlightQuizAnswers as (d: unknown[], autoSelect: boolean) => { matched: number; total: number };
    const res = highlight(db, false);

    expect(res).toEqual({ matched: 1, total: 1 });
    const card = que.querySelector('.amaes-answer-copy-card');
    expect(card).not.toBeNull();
    expect(card?.querySelector('.amaes-answer-copy-text')?.textContent).toBe('Program Counter');

    const copyBtn = card?.querySelector('.amaes-copy-ans-btn');
    expect(copyBtn).not.toBeNull();
    copyBtn?.onclick?.();
    await Promise.resolve();
    expect(copiedTexts).toEqual(['Program Counter']);
  });

  it('displays per-question answers with Copy and Copy All for a Cloze bundle of text inputs in 1 card', async () => {
    const { doc, copiedTexts, sandbox } = loadCopyCardHarness();

    const que = new FakeElement('div', { class: 'que multianswer' });
    const formulation = new FakeElement('div', { class: 'formulation' });
    const list = new FakeElement('ol');

    const li1 = new FakeElement('li');
    li1.appendChild(new FakeNode('Stores the address of the next instruction: '));
    li1.appendChild(new FakeElement('input', { type: 'text', name: 'q1:1_answer' }));

    const li2 = new FakeElement('li');
    li2.appendChild(new FakeNode('Performs arithmetic and logical operations: '));
    li2.appendChild(new FakeElement('input', { type: 'text', name: 'q1:2_answer' }));

    list.appendChild(li1);
    list.appendChild(li2);
    formulation.appendChild(list);
    que.appendChild(formulation);
    doc.appendChild(que);

    // Individual DB entries per sub-question (parent concatenated card text has no single match!)
    const db = [
      {
        qRaw: 'Stores the address of the next instruction:',
        qNorm: 'stores the address of the next instruction',
        ansRaw: 'Program Counter',
        ansNorm: 'program counter',
        verified: true,
        source: 'review_screen',
        questionType: 'shortanswer',
      },
      {
        qRaw: 'Performs arithmetic and logical operations:',
        qNorm: 'performs arithmetic and logical operations',
        ansRaw: 'ALU',
        ansNorm: 'alu',
        verified: true,
        source: 'review_screen',
        questionType: 'shortanswer',
      },
    ];

    const highlight = sandbox.highlightQuizAnswers as (d: unknown[], autoSelect: boolean) => { matched: number; total: number };
    const res = highlight(db, false);

    expect(res).toEqual({ matched: 1, total: 1 });
    expect(que.querySelector('.amaes-new-question-focus-banner')).toBeNull();

    const card = que.querySelector('.amaes-answer-copy-card');
    expect(card).not.toBeNull();
    const items = card?.querySelectorAll('.amaes-answer-copy-item') || [];
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('.amaes-answer-copy-text')?.textContent).toBe('Program Counter');
    expect(items[1].querySelector('.amaes-answer-copy-text')?.textContent).toBe('ALU');

    // Individual copy button copies only that sub-question's answer
    items[1].querySelector('.amaes-copy-ans-btn')?.onclick?.();
    await Promise.resolve();
    expect(copiedTexts[0]).toBe('ALU');

    // Copy All copies the full bundle
    const copyAllBtn = card?.querySelector('.amaes-copy-all-ans-btn');
    expect(copyAllBtn).not.toBeNull();
    copyAllBtn?.onclick?.();
    await Promise.resolve();
    expect(copiedTexts[1]).toContain('Program Counter');
    expect(copiedTexts[1]).toContain('ALU');
  });

  it('displays dropdown answers for copying even when select options do not match', async () => {
    const { doc, copiedTexts, sandbox } = loadCopyCardHarness();

    const que = new FakeElement('div', { class: 'que match qtype_match' });
    const formulation = new FakeElement('div', { class: 'formulation' });
    const qtext = new FakeElement('div', { class: 'qtext' }, 'Match each acronym to its meaning.');
    const answerDiv = new FakeElement('div', { class: 'answer' });
    const table = new FakeElement('table');

    const makeRow = (prompt: string, options: string[]) => {
      const tr = new FakeElement('tr');
      tr.appendChild(new FakeElement('td', { class: 'text' }, prompt));
      const tdCtrl = new FakeElement('td', { class: 'control' });
      const sel = new FakeElement('select');
      const optChoose = new FakeElement('option', { value: '0' }, 'Choose...');
      sel.appendChild(optChoose);
      options.forEach((o, i) => sel.appendChild(new FakeElement('option', { value: String(i + 1) }, o)));
      tdCtrl.appendChild(sel);
      tr.appendChild(tdCtrl);
      return tr;
    };

    table.appendChild(makeRow('Volatile main memory', ['Read-Only Memory', 'Random Access Memory']));
    // Option text intentionally differs from DB answer so dropdown matching fails
    table.appendChild(makeRow('High-speed processor storage', ['Magnetic Disk', 'Optical Drive']));

    answerDiv.appendChild(table);
    formulation.appendChild(qtext);
    formulation.appendChild(answerDiv);
    que.appendChild(formulation);
    doc.appendChild(que);

    const db = [
      {
        qRaw: 'Volatile main memory',
        qNorm: 'volatile main memory',
        ansRaw: 'Random Access Memory',
        ansNorm: 'random access memory',
        verified: true,
        source: 'review_screen',
      },
      {
        qRaw: 'High-speed processor storage',
        qNorm: 'high-speed processor storage',
        ansRaw: 'CPU Cache',
        ansNorm: 'cpu cache',
        verified: true,
        source: 'review_screen',
      },
    ];

    const highlight = sandbox.highlightQuizAnswers as (d: unknown[], autoSelect: boolean) => { matched: number; total: number };
    const res = highlight(db, false);

    expect(res).toEqual({ matched: 1, total: 1 });
    expect(que.querySelectorAll('.amaes-select-hint')).toHaveLength(2);

    const card = que.querySelector('.amaes-answer-copy-card');
    expect(card).not.toBeNull();
    // Contract A1: <= 4 items start expanded; >= 5 items start collapsed
    expect(card?.dataset.collapsed).toBe('false');
    const copyList = card?.querySelector('.amaes-answer-copy-list');
    expect(copyList?.style.display).toBe('flex');
    const toggleBtn = card?.querySelector('.amaes-answer-copy-toggle');
    expect(toggleBtn?.textContent).toBe('Hide');
    toggleBtn?.onclick?.({ target: toggleBtn, stopPropagation: () => {} });
    expect(card?.dataset.collapsed).toBe('true');
    expect(copyList?.style.display).toBe('none');
    expect(toggleBtn?.textContent).toBe('Show');
    toggleBtn?.onclick?.({ target: toggleBtn, stopPropagation: () => {} });
    expect(card?.dataset.collapsed).toBe('false');
    expect(copyList?.style.display).toBe('flex');
    expect(toggleBtn?.textContent).toBe('Hide');

    const items = card?.querySelectorAll('.amaes-answer-copy-item') || [];
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('.amaes-answer-copy-text')?.textContent).toBe('Random Access Memory');
    expect(items[1].querySelector('.amaes-answer-copy-text')?.textContent).toBe('CPU Cache');

    items[1].querySelector('.amaes-copy-ans-btn')?.onclick?.();
    await Promise.resolve();
    expect(copiedTexts).toEqual(['CPU Cache']);
  });

  it('displays answer copy card on multiple-choice questions and ignores it in prompt extraction', async () => {
    const { doc, copiedTexts, sandbox } = loadCopyCardHarness();

    const que = new FakeElement('div', { class: 'que multichoice' });
    const formulation = new FakeElement('div', { class: 'formulation' });
    const qtext = new FakeElement('div', { class: 'qtext' }, 'Which protocol ensures reliable ordered delivery?');
    const answerDiv = new FakeElement('div', { class: 'answer' });

    const r0 = new FakeElement('div', { class: 'r0' });
    r0.appendChild(new FakeElement('input', { type: 'radio', name: 'q2_answer', value: '0' }));
    r0.appendChild(new FakeElement('label', {}, 'a. UDP'));

    const r1 = new FakeElement('div', { class: 'r1' });
    r1.appendChild(new FakeElement('input', { type: 'radio', name: 'q2_answer', value: '1' }));
    r1.appendChild(new FakeElement('label', {}, 'b. TCP'));

    answerDiv.appendChild(r0);
    answerDiv.appendChild(r1);
    formulation.appendChild(qtext);
    formulation.appendChild(answerDiv);
    que.appendChild(formulation);
    doc.appendChild(que);

    const db = [
      {
        qRaw: 'Which protocol ensures reliable ordered delivery?',
        qNorm: 'which protocol ensures reliable ordered delivery',
        ansRaw: 'TCP',
        ansNorm: 'tcp',
        verified: true,
        source: 'review_screen',
        questionType: 'multichoice',
      },
    ];

    const highlight = sandbox.highlightQuizAnswers as (d: unknown[], autoSelect: boolean) => { matched: number; total: number };
    const extractPrompt = sandbox.extractQuestionMatchPrompt as (q: FakeElement) => string;

    const res = highlight(db, false);
    expect(res).toEqual({ matched: 1, total: 1 });

    const card = que.querySelector('.amaes-answer-copy-card');
    expect(card).not.toBeNull();
    expect(card?.querySelector('.amaes-answer-copy-text')?.textContent).toBe('TCP');

    card?.querySelector('.amaes-copy-ans-btn')?.onclick?.();
    await Promise.resolve();
    expect(copiedTexts).toEqual(['TCP']);

    // Re-extracting prompt must NOT include the injected copy card text
    expect(extractPrompt(que)).toBe('Which protocol ensures reliable ordered delivery?');

    // Single-answer cards stay expanded with no Show/Hide toggle button
    expect(card?.dataset.collapsed).toBe('false');
    const copyList = card?.querySelector('.amaes-answer-copy-list');
    expect(copyList?.style.display).toBe('flex');
    expect(card?.querySelector('.amaes-answer-copy-toggle')).toBeNull();
  });

  it('keeps inline hints copy-only, protects verified matching options from (Eliminated), and stops auto-answering on non-reviewable courses', async () => {
    const { doc, sandbox } = loadCopyCardHarness();
    const que = new FakeElement('div', { class: 'que match' });
    const formulation = new FakeElement('div', { class: 'formulation' });
    const qtext = new FakeElement('div', { class: 'qtext' }, 'Match the correct jQuery method:');
    const answerDiv = new FakeElement('div', { class: 'answer' });
    const table = new FakeElement('table');
    const tbody = new FakeElement('tbody');
    const tr = new FakeElement('tr', { class: 'r0' });
    const tdText = new FakeElement('td', { class: 'text' }, 'It is used to hide selected element(s)');
    const tdControl = new FakeElement('td', { class: 'control' });
    const sel = new FakeElement('select', { name: 'q_sub' });
    const opt0 = new FakeElement('option', { value: '0' }, 'Choose...');
    const opt1 = new FakeElement('option', { value: '1' }, '.hide() (Eliminated)');
    const opt2 = new FakeElement('option', { value: '2' }, '.show()');
    sel.appendChild(opt0);
    sel.appendChild(opt1);
    sel.appendChild(opt2);
    tdControl.appendChild(sel);
    tr.appendChild(tdText);
    tr.appendChild(tdControl);
    tbody.appendChild(tr);
    table.appendChild(tbody);
    answerDiv.appendChild(table);
    formulation.appendChild(qtext);
    formulation.appendChild(answerDiv);
    que.appendChild(formulation);
    doc.appendChild(que);

    const db = [
      {
        qRaw: 'It is used to hide selected element(s)',
        qNorm: 'it is used to hide selected elements',
        ansRaw: 'hide()',
        ansNorm: 'hide',
        verified: true,
        source: 'review_screen',
        wrongAnswerEvidence: true,
        evidenceType: 'moodle_review_elimination',
        wrongAnswers: [{ text: '.hide()', norm: 'hide' }],
      },
    ];

    const highlight = sandbox.highlightQuizAnswers as (d: unknown[], autoSelect: boolean) => { matched: number; total: number };
    highlight(db, true);

    // Copy-only: no Pick / Place / Fill buttons
    expect(que.querySelector('.amaes-select-btn')).toBeNull();
    expect(que.querySelector('.amaes-drag-btn')).toBeNull();
    expect(que.querySelector('.amaes-fill-btn')).toBeNull();
    expect(que.querySelector('.amaes-select-hint .amaes-copy-ans-btn')).not.toBeNull();

    // Confirmed answer must never be labeled (Eliminated), and per-row + AI buttons must not appear on match/gapselect (Contract A2)
    expect(opt1.textContent).toBe('.hide()');
    expect(que.querySelectorAll('.amaes-select-elim-hint')).toHaveLength(0);
    expect(tr.querySelectorAll('.amaes-ai-row-btn')).toHaveLength(0);
    expect(que.querySelectorAll('.amaes-ai-row-btn')).toHaveLength(0);

    // Non-reviewable display-only check: highlight & copy card stay active, auto-select stays off
    (sandbox.localStorage as Storage).setItem('amaes_course_reviewability_CS6204', JSON.stringify({ status: 'restricted-observed' }));
    sel.value = '0';
    highlight(db, true);
    expect(sel.value).toBe('0');
    expect(que.querySelector('.amaes-answer-copy-card')).not.toBeNull();
    expect(que.querySelector('.amaes-select-hint')).not.toBeNull();
  });

  it('respects Pause state and never overwrites manually edited radio or drag-and-drop answers on resume', () => {
    const { doc, sandbox } = loadCopyCardHarness();

    // 1. Multiple-choice question with a user-selected radio must NOT be overwritten
    const mcq = new FakeElement('div', { class: 'que multichoice', id: 'question-1-1' });
    const mcqForm = new FakeElement('div', { class: 'formulation' });
    mcqForm.appendChild(new FakeElement('div', { class: 'qtext' }, 'Choose the identity gate'));
    const mcqAns = new FakeElement('div', { class: 'answer' });
    const r0 = new FakeElement('div', { class: 'r0' });
    const radUser = new FakeElement('input', { type: 'radio', name: 'q1_ans', value: '0' });
    radUser.checked = true;
    r0.appendChild(radUser);
    r0.appendChild(new FakeElement('label', {}, 'NOT'));
    const r1 = new FakeElement('div', { class: 'r1' });
    const radDb = new FakeElement('input', { type: 'radio', name: 'q1_ans', value: '1' });
    r1.appendChild(radDb);
    r1.appendChild(new FakeElement('label', {}, 'BUFFER'));
    mcqAns.appendChild(r0);
    mcqAns.appendChild(r1);
    mcqForm.appendChild(mcqAns);
    mcq.appendChild(mcqForm);
    doc.appendChild(mcq);

    // 2. Drag-and-drop question already holding placed answers must NOT be overwritten
    const dd = new FakeElement('div', { class: 'que ddwtos', id: 'question-1-2' });
    const ddForm = new FakeElement('div', { class: 'formulation' });
    ddForm.appendChild(new FakeElement('div', { class: 'qtext' }, 'Turing machine parts'));
    const hidden1 = new FakeElement('input', { type: 'hidden', class: 'placeinput place1', name: 'q2_p1', value: '2' });
    hidden1.value = '2';
    const drop1 = new FakeElement('span', { class: 'dropzone place1' }, 'finite control');
    const drag1 = new FakeElement('span', { class: 'draghome choice1' }, 'infinite control');
    ddForm.appendChild(hidden1);
    ddForm.appendChild(drop1);
    ddForm.appendChild(drag1);
    dd.appendChild(ddForm);
    doc.appendChild(dd);

    const db = [
      {
        qRaw: 'Choose the identity gate',
        qNorm: 'choose the identity gate',
        ansRaw: 'BUFFER',
        ansNorm: 'buffer',
        verified: true,
        source: 'review_screen',
      },
      {
        qRaw: 'Turing machine parts',
        qNorm: 'turing machine parts',
        ansRaw: 'infinite control',
        ansNorm: 'infinite control',
        verified: true,
        source: 'review_screen',
      },
    ];

    const highlight = sandbox.highlightQuizAnswers as (d: unknown[], autoSelect: boolean) => { matched: number; total: number };
    const markManual = sandbox.markQuestionManuallyEdited as (q: FakeElement) => void;

    // Even when autoSelect=true (or resumed), existing choices & placed dropzones stay intact
    markManual(mcq);
    highlight(db, true);
    expect(radUser.checked).toBe(true);
    expect(radDb.checked).toBe(false);
    expect(hidden1.value).toBe('2');
    expect(drop1.textContent).toBe('finite control');

    // When user clicks Pause (amaes_auto_quiz_paused = 'true'), untouched empty questions stay paused too
    const mcq2 = new FakeElement('div', { class: 'que multichoice', id: 'question-1-3' });
    const mcq2Form = new FakeElement('div', { class: 'formulation' });
    mcq2Form.appendChild(new FakeElement('div', { class: 'qtext' }, 'Unanswered paused check'));
    const mcq2Ans = new FakeElement('div', { class: 'answer' });
    const r2 = new FakeElement('div', { class: 'r0' });
    const radEmpty = new FakeElement('input', { type: 'radio', name: 'q3_ans', value: '0' });
    r2.appendChild(radEmpty);
    r2.appendChild(new FakeElement('label', {}, 'XOR'));
    mcq2Ans.appendChild(r2);
    mcq2Form.appendChild(mcq2Ans);
    mcq2.appendChild(mcq2Form);
    doc.appendChild(mcq2);

    (sandbox.localStorage as Storage).setItem('amaes_auto_quiz_paused', 'true');
    highlight([
      ...db,
      {
        qRaw: 'Unanswered paused check',
        qNorm: 'unanswered paused check',
        ansRaw: 'XOR',
        ansNorm: 'xor',
        verified: true,
        source: 'review_screen',
      },
    ], true);
    expect(radEmpty.checked).toBe(false);
  });

  it('keeps dropdowns and drag-and-drop display-only even with autoSelect=true and handles same-prompt choice variants', () => {
    const { doc, sandbox } = loadCopyCardHarness();

    // 1. Dropdown + Drag-and-drop with autoSelect=true must highlight & show hints WITHOUT auto-selecting/placing
    const matchQue = new FakeElement('div', { class: 'que match' });
    const matchForm = new FakeElement('div', { class: 'formulation' });
    matchForm.appendChild(new FakeElement('div', { class: 'qtext' }, 'Match terms:'));
    const tbl = new FakeElement('table');
    const tbody = new FakeElement('tbody');
    const tr = new FakeElement('tr', { class: 'r0' });
    tr.appendChild(new FakeElement('td', { class: 'text' }, 'RAM'));
    const tdCtrl = new FakeElement('td', { class: 'control' });
    const sel = new FakeElement('select', { name: 'q_match' });
    sel.value = '0';
    sel.appendChild(new FakeElement('option', { value: '0' }, 'Choose...'));
    sel.appendChild(new FakeElement('option', { value: '1' }, 'Volatile memory'));
    tdCtrl.appendChild(sel);
    tr.appendChild(tdCtrl);
    tbody.appendChild(tr);
    tbl.appendChild(tbody);
    matchForm.appendChild(tbl);
    matchQue.appendChild(matchForm);
    doc.appendChild(matchQue);

    const ddQue = new FakeElement('div', { class: 'que ddwtos' });
    const ddForm = new FakeElement('div', { class: 'formulation' });
    ddForm.appendChild(new FakeElement('div', { class: 'qtext' }, 'Blank test question'));
    const hi = new FakeElement('input', { type: 'hidden', class: 'placeinput place1', name: 'qdd_p1', value: '' });
    const drop = new FakeElement('span', { class: 'dropzone place1' }, '');
    const drag = new FakeElement('span', { class: 'draghome choice1' }, 'TokenA');
    ddForm.appendChild(hi);
    ddForm.appendChild(drop);
    ddForm.appendChild(drag);
    ddQue.appendChild(ddForm);
    doc.appendChild(ddQue);

    // 2. Same-prompt radio variant should still match when verified checkbox variant does not match live choices
    const variantQue = new FakeElement('div', { class: 'que multichoice' });
    const vForm = new FakeElement('div', { class: 'formulation' });
    vForm.appendChild(new FakeElement('div', { class: 'qtext' }, 'Risk Management Procedure consists of six steps.'));
    const vAns = new FakeElement('div', { class: 'answer' });
    const r0 = new FakeElement('div', { class: 'r0' });
    const radWrong = new FakeElement('input', { type: 'radio', name: 'qv_ans', value: '0' });
    r0.appendChild(radWrong);
    r0.appendChild(new FakeElement('label', {}, 'a. System, Assess threats'));
    const r1 = new FakeElement('div', { class: 'r1' });
    const radRight = new FakeElement('input', { type: 'radio', name: 'qv_ans', value: '1' });
    r1.appendChild(radRight);
    r1.appendChild(new FakeElement('label', {}, 'b. Assess assets, Assess threats, Assess vulnerabilities, Assess risks, Prioritize countermeasure options and Make risk management decisions'));
    vAns.appendChild(r0);
    vAns.appendChild(r1);
    vForm.appendChild(vAns);
    variantQue.appendChild(vForm);
    doc.appendChild(variantQue);

    const db = [
      { qRaw: 'RAM', qNorm: 'ram', ansRaw: 'Volatile memory', ansNorm: 'volatile memory', verified: true, source: 'review_screen' },
      { qRaw: 'Blank test question', qNorm: 'blank test question', ansRaw: 'TokenA', ansNorm: 'tokena', verified: true, source: 'review_screen' },
      {
        qRaw: 'Risk Management Procedure consists of six steps.',
        qNorm: 'risk management procedure consists of six steps',
        ansRaw: 'Assess vulnerabilities, Prioritize countermeasure options, Assess risks, Assess threats, Make risk management decisions, Assess assets',
        ansNorm: 'assess vulnerabilities prioritize countermeasure options assess risks assess threats make risk management decisions assess assets',
        verified: true,
        source: 'community_contribution',
      },
      {
        qRaw: 'Risk Management Procedure consists of six steps.',
        qNorm: 'risk management procedure consists of six steps',
        ansRaw: 'Assess assets, Assess threats, Assess vulnerabilities, Assess risks, Prioritize countermeasure options and Make risk management decisions',
        verified: false,
        source: 'jennysonline',
      },
    ];

    sandbox.autoPickQuiz = true;
    sandbox.autoPickStudyGuideFallback = true;
    const highlight = sandbox.highlightQuizAnswers as (d: unknown[], autoSelect: boolean) => { matched: number; total: number };
    highlight(db, true);

    expect(sel.value).toBe('0');
    expect(matchQue.querySelector('.amaes-select-hint')).not.toBeNull();
    expect(hi.value).toBe('');
    expect(drop.textContent).toBe('');
    expect(ddQue.querySelector('.amaes-drag-hint')).not.toBeNull();
    expect(radRight.checked).toBe(true);
    expect(radWrong.checked).toBe(false);
  });

  it('collapses copy cards only at >= 5 items and renders Ask AI above list on unanswered attempt cards (Contracts A1, A3)', () => {
    const { doc, sandbox } = loadCopyCardHarness();
    sandbox.checkIsQuizAttemptPage = () => true;

    const que5 = new FakeElement('div', { class: 'que match qtype_match' });
    que5.appendChild(new FakeElement('div', { class: 'formulation' }));
    doc.appendChild(que5);

    const renderCard = sandbox.renderQuestionAnswerCopyCard as (
      q: FakeElement,
      items: Array<{ label?: string; answer: string }>
    ) => FakeElement | null;

    const fourItems = [
      { label: 'Row 1', answer: 'Alpha' },
      { label: 'Row 2', answer: 'Beta' },
      { label: 'Row 3', answer: 'Gamma' },
      { label: 'Row 4', answer: 'Delta' },
    ];
    const card4 = renderCard(que5, fourItems);
    expect(card4?.dataset.collapsed).toBe('false');
    expect(card4?.querySelector('.amaes-answer-copy-list')?.style.display).toBe('flex');
    expect(card4?.querySelector('.amaes-answer-copy-toggle')?.textContent).toBe('Hide');

    const fiveItems = [...fourItems, { label: 'Row 5', answer: 'Epsilon' }];
    const card5 = renderCard(que5, fiveItems);
    expect(card5?.dataset.collapsed).toBe('true');
    expect(card5?.querySelector('.amaes-answer-copy-list')?.style.display).toBe('none');
    expect(card5?.querySelector('.amaes-answer-copy-toggle')?.textContent).toBe('Show');

    // Unanswered card (even with .info present) renders Ask AI row strictly above .amaes-answer-copy-list
    const queUnanswered = new FakeElement('div', { class: 'que multichoice' });
    queUnanswered.appendChild(new FakeElement('div', { class: 'info' }, 'Information'));
    queUnanswered.appendChild(new FakeElement('div', { class: 'formulation' }, 'Unseen question prompt'));
    doc.appendChild(queUnanswered);

    const unansweredCard = renderCard(queUnanswered, []);
    expect(unansweredCard).not.toBeNull();
    const askRowIdx = unansweredCard!.children.findIndex(c => c.className.includes('amaes-card-ask-ai-row'));
    const listIdx = unansweredCard!.children.findIndex(c => c.className.includes('amaes-answer-copy-list'));
    expect(askRowIdx).toBeGreaterThanOrEqual(0);
    expect(listIdx).toBeGreaterThan(askRowIdx);
    expect(unansweredCard?.querySelector('.amaes-ask-ai-btn')?.textContent).toContain('Ask AI');
  });
});
