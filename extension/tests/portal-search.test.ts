import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const EXTENSION_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(EXTENSION_DIR, '..');
const PORTAL_DIR = path.join(REPO_ROOT, 'portal');
const SEARCH_JS_PATH = path.join(PORTAL_DIR, 'search.js');
const SEARCH_HTML_PATH = path.join(PORTAL_DIR, 'search.html');
const SITE_CSS_PATH = path.join(PORTAL_DIR, 'site.css');
const COURSES_JS_PATH = path.join(PORTAL_DIR, 'courses.js');
const GENERIC_EMOJI_RE = /[\u{2600}-\u{27BF}\u{1F300}-\u{1FAFF}]/u;

class MiniTextNode {
  constructor(public textContent: string) {}
}

class MiniClassList {
  constructor(private readonly el: MiniElement) {}

  private tokens(): string[] {
    return this.el.className.split(/\s+/).filter(Boolean);
  }

  contains(cls: string): boolean {
    return this.tokens().includes(cls);
  }

  add(...classes: string[]): void {
    const next = new Set(this.tokens());
    for (const cls of classes) next.add(cls);
    this.el.className = Array.from(next).join(' ');
  }

  remove(...classes: string[]): void {
    const drop = new Set(classes);
    this.el.className = this.tokens().filter((t) => !drop.has(t)).join(' ');
  }

  toggle(cls: string, force?: boolean): boolean {
    const has = this.contains(cls);
    const shouldAdd = force === undefined ? !has : Boolean(force);
    if (shouldAdd) this.add(cls);
    else this.remove(cls);
    return shouldAdd;
  }
}

class MiniElement {
  tagName: string;
  id = '';
  className = '';
  attrs: Record<string, string> = {};
  children: Array<MiniElement | MiniTextNode> = [];
  parentElement: MiniElement | null = null;
  style: Record<string, string> = {};
  listeners: Record<string, Array<(e?: unknown) => void>> = {};
  hidden = false;
  disabled = false;
  checked = false;
  focused = false;
  type = '';
  value = '';
  innerHTMLWriteCount = 0;
  readonly classList: MiniClassList;

  constructor(tagName: string, id = '') {
    this.tagName = tagName.toUpperCase();
    this.id = id;
    if (id) this.attrs.id = id;
    this.classList = new MiniClassList(this);
  }

  get textContent(): string {
    return this.children.map((c) => c.textContent).join('');
  }

  set textContent(val: string) {
    this.children = val ? [new MiniTextNode(String(val))] : [];
  }

  get innerHTML(): string {
    return '';
  }

  set innerHTML(_val: string) {
    this.innerHTMLWriteCount += 1;
    throw new Error(`Unsafe innerHTML assignment detected on <${this.tagName}>`);
  }

  setAttribute(name: string, val: string) {
    this.attrs[name] = String(val);
    if (name === 'class') this.className = String(val);
    if (name === 'id') this.id = String(val);
  }

  getAttribute(name: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }

  appendChild<T extends MiniElement | MiniTextNode>(node: T): T {
    if (node instanceof MiniElement && node.tagName === '#DOCUMENT-FRAGMENT') {
      for (const child of node.children) {
        if (child instanceof MiniElement) child.parentElement = this;
        this.children.push(child);
      }
      node.children = [];
      return node;
    }
    if (node instanceof MiniElement) node.parentElement = this;
    this.children.push(node);
    return node;
  }

  addEventListener(evt: string, fn: (e?: unknown) => void) {
    if (!this.listeners[evt]) this.listeners[evt] = [];
    this.listeners[evt].push(fn);
  }

  dispatch(evt: string, eventObj: Record<string, unknown> = {}) {
    const handlers = this.listeners[evt] || [];
    for (const fn of handlers) {
      fn({ target: this, preventDefault: () => {}, ...eventObj });
    }
  }

  focus() {
    this.focused = true;
  }

  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
  }

  querySelectorAll(selector: string): MiniElement[] {
    const attrMatch = /^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/.exec(selector.trim());
    if (!attrMatch) return [];
    const [, attrName, attrVal] = attrMatch;
    return this.findAll((el) => {
      if (el === this) return false;
      const val = el.getAttribute(attrName);
      if (val === null) return false;
      return attrVal === undefined ? true : val === attrVal;
    });
  }

  closest(selector: string): MiniElement | null {
    const attrMatch = /^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/.exec(selector.trim());
    let cur: MiniElement | null = this;
    while (cur) {
      if (attrMatch) {
        const [, attrName, attrVal] = attrMatch;
        const val = cur.getAttribute(attrName);
        if (val !== null && (attrVal === undefined || val === attrVal)) return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  findAll(predicate: (el: MiniElement) => boolean): MiniElement[] {
    const out: MiniElement[] = [];
    const walk = (node: MiniElement | MiniTextNode) => {
      if (node instanceof MiniElement) {
        if (predicate(node)) out.push(node);
        for (const child of node.children) walk(child);
      }
    };
    walk(this);
    return out;
  }
}

function createFakeDomContext(options: {
  pageAttr?: string | null;
  elementsById?: Record<string, MiniElement>;
  windowSearch?: string;
  protocol?: string;
  extraGlobals?: Record<string, unknown>;
} = {}) {
  const byId = options.elementsById || {};
  const fakeDocument = {
    body: {
      getAttribute: (name: string) => (name === 'data-page' ? (options.pageAttr ?? null) : null),
      appendChild: () => {},
    },
    getElementById: (id: string) => byId[id] || null,
    createElement: (tag: string) => new MiniElement(tag),
    createTextNode: (text: string) => new MiniTextNode(String(text)),
    createDocumentFragment: () => new MiniElement('#document-fragment'),
    execCommand: () => true,
  };

  const protocol = options.protocol ?? 'https:';
  const search = options.windowSearch ?? '';
  const href = `${protocol}//study-tool-amaes.pages.dev/search${search}`;
  const historyUrls: string[] = [];
  const windowObj: Record<string, unknown> = {
    location: { protocol, search, href },
    history: {
      replaceState: (_state: unknown, _title: string, nextUrl: string) => {
        historyUrls.push(nextUrl);
      },
    },
    addEventListener: () => {},
    scrollY: 0,
    scrollTo: () => {},
  };

  const sandbox: Record<string, unknown> = {
    document: fakeDocument,
    window: windowObj,
    navigator: {},
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    performance,
    console,
    ...(options.extraGlobals || {}),
  };
  sandbox.globalThis = sandbox;
  return { sandbox, fakeDocument, historyUrls };
}

interface SearchResultDoc {
  id: number;
  tier: string;
  codes: string[];
  alsoInTiers?: string[];
  q: string;
  a: string;
  wa?: string[];
  ch?: string[];
  xr: string;
  xa: string | string[] | null;
  f: number;
}

interface PortalSearchApi {
  FLAG_CONFLICTED: number;
  FLAG_TRUNCATED: number;
  FLAG_EXCEL_DATE: number;
  FLAG_UNANSWERED: number;
  FLAG_BROKEN_KEY: number;
  normalizeText: (text: string) => string;
  splitQueryTerms: (normalizedQuery: string) => string[];
  tokenize: (text: string) => string[];
  buildHighlightSegments: (
    text: string,
    terms?: string[],
    fullPhrase?: string
  ) => Array<{ text: string; match: boolean }>;
  intersectSorted: (a: number[], b: number[]) => number[];
  mergeSortedUnique: (a: number[], b: number[]) => number[];
  createSearchEngine: () => {
    addShard: (shard: unknown) => number;
    reset: () => void;
    search: (
      q: string,
      opts?: Record<string, unknown>
    ) => {
      tooShort: boolean;
      query: string;
      totalMatches: number;
      totalRawMatches: number;
      relaxed: boolean;
      matchedCourses?: Array<{ code: string; title: string; path: string; aliases?: string[] }>;
      results: SearchResultDoc[];
    };
    getCourses: () => Record<string, { t: string; p: string; d: string; a?: string[] }>;
    getStats: () => {
      totalIndexed: number;
      tierCounts: Record<string, number>;
      loadedTiers: Record<string, boolean>;
    };
  };
  renderResultCard: (
    doc: unknown,
    courseMap: unknown,
    rankIdx: number,
    isFile: boolean,
    highlightTerms?: unknown
  ) => MiniElement;
}

function loadPortalSearchApi(): PortalSearchApi {
  const { sandbox } = createFakeDomContext();
  const code = fs.readFileSync(SEARCH_JS_PATH, 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'portal/search.js' });
  return sandbox.AMAESPortalSearch as PortalSearchApi;
}

function loadPortalCoursesApi() {
  const { sandbox } = createFakeDomContext();
  const code = fs.readFileSync(COURSES_JS_PATH, 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'portal/courses.js' });
  return sandbox.AMAESPortalCourses as {
    renderPaginatedCard: (q: unknown, index: number) => MiniElement;
    createPaginatedController: (opts: Record<string, unknown>) => {
      setItems: (items: unknown[]) => void;
      applyFilter: (q: string) => { rendered: number; totalMatched: number; currentPage: number; totalPages: number };
      nextPage: () => { rendered: number; totalMatched: number; currentPage: number; totalPages: number } | null;
      prevPage: () => { rendered: number; totalMatched: number; currentPage: number; totalPages: number } | null;
      showMore: () => { rendered: number; totalMatched: number; currentPage: number; totalPages: number } | null;
    };
  };
}

interface MockIdbStoreRecord {
  path: string;
  schemaVersion: number;
  tier: string;
  courses?: Record<string, unknown>;
  items?: unknown[];
  savedAt?: number;
}

function createMockIndexedDb(initialRecords: Record<string, unknown> = {}) {
  const records = new Map<string, unknown>(Object.entries(initialRecords));
  const deletedKeys: string[] = [];
  const writtenKeys: string[] = [];

  function schedule(fn: () => void) {
    queueMicrotask(fn);
  }

  const fakeDb = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({}),
    close: () => {},
    onversionchange: null as (() => void) | null,
    transaction: (_storeName: string, _mode: string) => {
      const tx: {
        oncomplete: (() => void) | null;
        onerror: (() => void) | null;
        onabort: (() => void) | null;
        objectStore: (_name: string) => unknown;
      } = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: () => ({
          get: (key: string) => {
            const req: { result: unknown; onsuccess: (() => void) | null; onerror: (() => void) | null } = {
              result: undefined,
              onsuccess: null,
              onerror: null,
            };
            schedule(() => {
              req.result = records.get(key);
              if (req.onsuccess) req.onsuccess();
              if (tx.oncomplete) tx.oncomplete();
            });
            return req;
          },
          put: (rec: MockIdbStoreRecord) => {
            records.set(rec.path, rec);
            writtenKeys.push(rec.path);
            schedule(() => {
              if (tx.oncomplete) tx.oncomplete();
            });
            return {};
          },
          delete: (key: string) => {
            records.delete(key);
            deletedKeys.push(key);
            schedule(() => {
              if (tx.oncomplete) tx.oncomplete();
            });
            return {};
          },
          getAllKeys: () => {
            const req: { result: string[]; onsuccess: (() => void) | null; onerror: (() => void) | null } = {
              result: [],
              onsuccess: null,
              onerror: null,
            };
            schedule(() => {
              req.result = Array.from(records.keys());
              if (req.onsuccess) req.onsuccess();
              if (tx.oncomplete) tx.oncomplete();
            });
            return req;
          },
        }),
      };
      return tx;
    },
  };

  const factory = {
    open: (_name: string, _version: number) => {
      const req: {
        result: typeof fakeDb;
        onupgradeneeded: (() => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
        onblocked: (() => void) | null;
      } = {
        result: fakeDb,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      schedule(() => {
        if (req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
  };

  return { factory, records, deletedKeys, writtenKeys };
}

function createGlobalSearchHarness(options: {
  windowSearch?: string;
  fetchImpl: (url: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
  indexedDB?: unknown;
  extraGlobals?: Record<string, unknown>;
  scriptCode?: string;
}) {
  const input = new MiniElement('input', 'globalSearchInput');
  const clearBtn = new MiniElement('button', 'globalClearBtn');
  clearBtn.hidden = true;
  const resultMeta = new MiniElement('span', 'globalResultMeta');
  resultMeta.textContent = 'Ready';
  const scopeTabs = new MiniElement('div', 'searchScopeTabs');
  for (const [scope, label, active] of [
    ['all', 'All', true],
    ['verified', 'Verified', false],
    ['study_guide', 'Study Guide', false],
    ['uncategorized', 'Uncategorized', false],
    ['unanswered', 'Unanswered (Known Wrong)', false],
  ] as const) {
    const btn = new MiniElement('button');
    btn.className = active ? 'dept-tab active' : 'dept-tab';
    btn.setAttribute('data-scope', scope);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    btn.textContent = label;
    scopeTabs.appendChild(btn);
  }
  const agreeOnlyToggle = new MiniElement('input', 'agreeOnlyToggle');
  const statusDot = new MiniElement('span', 'searchStatusDot');
  statusDot.className = 'status-dot-sm is-loading';
  const statusText = new MiniElement('span', 'searchStatusText');
  const retryBtn = new MiniElement('button', 'searchRetryBtn');
  retryBtn.hidden = true;
  const resultsEl = new MiniElement('section', 'globalSearchResults');
  const promptEl = new MiniElement('div', 'globalSearchPrompt');
  const emptyEl = new MiniElement('div', 'globalSearchEmpty');
  emptyEl.hidden = true;
  const countAllEl = new MiniElement('span', 'scopeCountAll');
  const countVerifiedEl = new MiniElement('span', 'scopeCountVerified');
  const countStudyEl = new MiniElement('span', 'scopeCountStudyGuide');
  const countUncatEl = new MiniElement('span', 'scopeCountUncategorized');
  const countUnansweredEl = new MiniElement('span', 'scopeCountUnanswered');
  const backToTopBtn = new MiniElement('button', 'backToTopBtn');
  backToTopBtn.hidden = true;

  const elementsById: Record<string, MiniElement> = {
    globalSearchInput: input,
    globalClearBtn: clearBtn,
    globalResultMeta: resultMeta,
    searchScopeTabs: scopeTabs,
    agreeOnlyToggle: agreeOnlyToggle,
    searchStatusDot: statusDot,
    searchStatusText: statusText,
    searchRetryBtn: retryBtn,
    globalSearchResults: resultsEl,
    globalSearchPrompt: promptEl,
    globalSearchEmpty: emptyEl,
    scopeCountAll: countAllEl,
    scopeCountVerified: countVerifiedEl,
    scopeCountStudyGuide: countStudyEl,
    scopeCountUncategorized: countUncatEl,
    scopeCountUnanswered: countUnansweredEl,
    backToTopBtn: backToTopBtn,
  };

  const { sandbox, historyUrls } = createFakeDomContext({
    pageAttr: 'global-search',
    elementsById,
    windowSearch: options.windowSearch,
    extraGlobals: {
      fetch: options.fetchImpl,
      ...(options.indexedDB !== undefined ? { indexedDB: options.indexedDB } : {}),
      ...(options.extraGlobals || {}),
    },
  });

  const code = options.scriptCode ?? fs.readFileSync(SEARCH_JS_PATH, 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'portal/search.js' });

  return {
    elements: {
      input,
      clearBtn,
      resultMeta,
      scopeTabs,
      agreeOnlyToggle,
      statusDot,
      statusText,
      retryBtn,
      resultsEl,
      promptEl,
      emptyEl,
      countAllEl,
      countVerifiedEl,
      countStudyEl,
      countUncatEl,
      countUnansweredEl,
    },
    historyUrls,
    sandbox,
  };
}

async function flushAsync(ms = 15) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe('portal global search engine (normalization, AND-scan, boundary scoring, dedupe, highlighting, XSS safety)', () => {
  it('intersects and merges sorted integer arrays accurately via 2-pointer scan', () => {
    const api = loadPortalSearchApi();
    expect(api.intersectSorted([1, 4, 9, 15, 22], [2, 4, 10, 15, 30])).toEqual([4, 15]);
    expect(api.intersectSorted([1, 2, 3], [4, 5, 6])).toEqual([]);
    expect(api.mergeSortedUnique([1, 4, 9], [2, 4, 10])).toEqual([1, 2, 4, 9, 10]);
  });

  it('normalizes smart quotes/dashes, diacritics, and whitespace and parses technical terms cleanly', () => {
    const api = loadPortalSearchApi();

    expect(api.normalizeText('  \u201CNetworking\u201D \u2014 Caf\u00E9\t\n  re\u0301sume\u0301 \u2018IP\u2019  ')).toBe(
      '"networking" - cafe resume \'ip\''
    );
    expect(api.normalizeText('A\u2013B \u2014 C')).toBe('a-b - c');

    expect(api.splitQueryTerms(api.normalizeText('ip'))).toEqual(['ip']);
    expect(api.splitQueryTerms(api.normalizeText('os'))).toEqual(['os']);
    expect(api.splitQueryTerms(api.normalizeText('ai'))).toEqual(['ai']);
    expect(api.splitQueryTerms(api.normalizeText('c'))).toEqual(['c']);
    expect(api.splitQueryTerms(api.normalizeText('c++'))).toEqual(['c++']);
    expect(api.splitQueryTerms(api.normalizeText('c#'))).toEqual(['c#']);
    expect(api.splitQueryTerms(api.normalizeText('0.1225'))).toEqual(['0.1225']);
    expect(api.splitQueryTerms(api.normalizeText('.net'))).toEqual(['.net']);
    expect(api.splitQueryTerms(api.normalizeText('What is polymorphism?'))).toEqual([
      'what',
      'is',
      'polymorphism',
    ]);
    expect(api.splitQueryTerms(api.normalizeText('(IP) address'))).toEqual(['ip', 'address']);
    expect(api.splitQueryTerms(api.normalizeText('???'))).toEqual([]);
    expect(api.tokenize('IP ip "C++" (OS)!')).toEqual(['ip', 'c++', 'os']);
  });

  it('allows 1-2 character, symbol, and decimal queries while rejecting empty or punctuation-only input', () => {
    const api = loadPortalSearchApi();
    const engine = api.createSearchEngine();
    engine.addShard({
      schemaVersion: 1,
      tier: 'verified',
      courses: {
        IT6205A: { t: 'Networking', p: '/courses/it/net-it6205a', d: 'it' },
        CS6102: { t: 'Programming', p: '/courses/cs/prog-cs6102', d: 'cs' },
      },
      items: [
        { c: 'IT6205A', q: 'What is an IP address?', a: 'Internet Protocol identifier' },
        { c: 'IT6205A', q: 'What does OS stand for?', a: 'Operating System' },
        { c: 'CS6102', q: 'What is AI?', a: 'Artificial Intelligence' },
        { c: 'CS6102', q: 'What is C++ stack operation?', a: 'LIFO push and pop' },
        { c: 'CS6102', q: 'What is C# used for?', a: 'Managed .NET applications' },
        { c: 'CS6102', q: 'Decimal probability 0.1225 example', a: '0.1225' },
        { c: 'CS6102', q: '1225Correct distractor', a: 'Wrong match for decimal' },
        { c: 'CS6102', q: 'Letter C in ASCII', a: '67' },
      ],
    });

    for (const bad of ['', '   ', '???', '...']) {
      const res = engine.search(bad);
      expect(res.tooShort).toBe(true);
      expect(res.totalMatches).toBe(0);
      expect(res.totalRawMatches).toBe(0);
      expect(res.relaxed).toBe(false);
      expect(res.results).toHaveLength(0);
    }

    for (const [query, expectedSub] of [
      ['ip', 'IP address'],
      ['os', 'OS stand for'],
      ['ai', 'What is AI'],
      ['c', 'Letter C'],
      ['c++', 'C++ stack'],
      ['c#', 'C# used for'],
      ['0.1225', '0.1225'],
    ] as const) {
      const res = engine.search(query);
      expect(res.tooShort).toBe(false);
      expect(res.results.length).toBeGreaterThan(0);
      expect(res.results[0].q).toContain(expectedSub);
    }

    const decimalRes = engine.search('0.1225');
    expect(decimalRes.totalMatches).toBe(1);
    expect(decimalRes.results.some((r) => r.q.includes('1225Correct'))).toBe(false);
  });

  it('ranks relevance (course code > q phrase > a phrase > all-terms boundary > partial) above tier boost and keeps relaxed fallback clean', () => {
    const api = loadPortalSearchApi();
    const engine = api.createSearchEngine();

    engine.addShard({
      schemaVersion: 1,
      tier: 'verified',
      courses: { CS6203: { t: 'OOP', p: '/courses/cs/oop-cs6203', d: 'cs' } },
      items: [
        { c: 'CS6203', q: 'TypeScript script loader', a: 'Runs client code' },
        { c: 'CS6203', q: 'Address of a host using IP', a: 'Host identifier' },
        { c: 'CS6203', q: 'What is encapsulation in OOP?', a: 'Hiding internal state' },
        { c: 'CS6203', q: 'What is inheritance in OOP?', a: 'Reusing parent class behavior' },
      ],
    });
    engine.addShard({
      schemaVersion: 1,
      tier: 'study_guide',
      courses: { IT6205A: { t: 'Security', p: '/courses/it/ia-it6205a', d: 'it' } },
      items: [
        { c: 'IT6205A', q: 'Network identifier', a: 'IP address' },
      ],
    });
    engine.addShard({
      schemaVersion: 1,
      tier: 'uncategorized',
      courses: { UNCATEGORIZED: { t: 'Uncategorized', p: '/courses/other/uncategorized', d: 'other' } },
      items: [
        { c: 'UNCATEGORIZED', q: 'What is an IP address?', a: 'Exact question phrase match in uncategorized' },
        { c: 'UNCATEGORIZED', q: 'IT6205A exam review', a: 'Course code exact match test' },
        { c: 'UNCATEGORIZED', q: 'What polymorphism means in Java?', a: 'Many forms in OOP' },
      ],
    });

    // Multi-word relevance hierarchy: uncategorized q phrase > study_guide a phrase > verified all-terms non-phrase
    const phraseRes = engine.search('ip address');
    expect(phraseRes.results.map((r) => r.tier)).toEqual([
      'uncategorized',
      'study_guide',
      'verified',
    ]);

    // Whole-word "ip" in uncategorized/verified outranks inside-word substring ("TypeScript script") in verified
    const ipRes = engine.search('ip');
    const wholeIdx = ipRes.results.findIndex((r) => r.q === 'Address of a host using IP');
    const subIdx = ipRes.results.findIndex((r) => r.q === 'TypeScript script loader');
    expect(wholeIdx).toBeGreaterThanOrEqual(0);
    expect(subIdx).toBeGreaterThan(wholeIdx);

    // Exact course code beats phrase/word matches
    const codeRes = engine.search('IT6205A');
    expect(codeRes.results[0].codes).toContain('IT6205A');

    // Strict AND for "what is polymorphism" returns only polymorphism without "what is" noise
    const strictPoly = engine.search('what is polymorphism');
    expect(strictPoly.relaxed).toBe(false);
    expect(strictPoly.totalMatches).toBe(1);
    expect(strictPoly.results[0].q).toContain('polymorphism');

    // Relaxed fallback triggers only when strict AND yields 0 and >= 2 terms (e.g. "what polymorphism runtime" -> 2/3 match)
    const polyRes = engine.search('what polymorphism runtime');
    expect(polyRes.relaxed).toBe(true);
    expect(polyRes.totalMatches).toBe(1);
    expect(polyRes.results[0].q.toLowerCase()).toContain('polymorphism');
    // Single-term queries never trigger relaxed fallback
    const singleMiss = engine.search('nonexistentterm');
    expect(singleMiss.relaxed).toBe(false);
    expect(singleMiss.totalMatches).toBe(0);
  });

  it('ranks Verified > Study Guide > Uncategorized for equal relevance and supports scope + agreeOnly filters', () => {
    const api = loadPortalSearchApi();
    const engine = api.createSearchEngine();

    engine.addShard({
      schemaVersion: 1,
      tier: 'uncategorized',
      courses: { UNCATEGORIZED: { t: 'Uncategorized Archive', p: '/courses/other/uncategorized', d: 'other' } },
      items: [
        { c: 'UNCATEGORIZED', q: 'What is polymorphism in object-oriented programming?', a: 'Many forms (uncat)' },
      ],
    });
    engine.addShard({
      schemaVersion: 1,
      tier: 'study_guide',
      courses: { CS6203: { t: 'Object-Oriented Programming', p: '/courses/cs/oop-cs6203', d: 'cs' } },
      items: [
        { c: 'CS6203', q: 'What is polymorphism in object-oriented programming?', a: 'Many forms (study)', xr: 'agree' },
      ],
    });
    engine.addShard({
      schemaVersion: 1,
      tier: 'verified',
      courses: { IT6201B: { t: 'Data Structures', p: '/courses/it/ds-it6201b', d: 'it' } },
      items: [
        {
          c: ['IT6201B', 'CS6203'],
          q: 'What is polymorphism in object-oriented programming?',
          a: 'Many forms (verified)',
          xr: 'agree',
        },
        {
          c: 'IT6201B',
          q: 'Polymorphism method overriding example',
          a: 'Runtime dispatch',
          xr: 'conflict',
          xa: 'Compile-time dispatch',
        },
      ],
    });

    const allRes = engine.search('polymorphism');
    expect(allRes.tooShort).toBe(false);
    expect(allRes.results.map((r) => r.tier)).toEqual([
      'verified',
      'verified',
      'study_guide',
      'uncategorized',
    ]);

    const exactPhraseRes = engine.search('what is polymorphism');
    expect(exactPhraseRes.results.map((r) => r.tier)).toEqual([
      'verified',
      'study_guide',
      'uncategorized',
    ]);
    expect(exactPhraseRes.results[0].a).toBe('Many forms (verified)');

    const studyOnly = engine.search('polymorphism', { scope: 'study_guide' });
    expect(studyOnly.results).toHaveLength(1);
    expect(studyOnly.results[0].tier).toBe('study_guide');

    const agreeOnly = engine.search('polymorphism', { agreeOnly: true });
    expect(agreeOnly.results).toHaveLength(2);
    expect(agreeOnly.results.every((r) => r.xr === 'agree')).toBe(true);
  });

  it('deduplicates identical (qNorm, aNorm) across tiers in scope="all" without mutating stored docs[]', () => {
    const api = loadPortalSearchApi();
    const engine = api.createSearchEngine();

    engine.addShard({
      schemaVersion: 1,
      tier: 'verified',
      courses: { CS6203: { t: 'OOP', p: '/courses/cs/oop-cs6203', d: 'cs' } },
      items: [{ c: 'CS6203', q: 'What is encapsulation?', a: 'Bundling data and methods', xr: 'agree' }],
    });
    engine.addShard({
      schemaVersion: 1,
      tier: 'study_guide',
      courses: { IT6201B: { t: 'Data Structures', p: '/courses/it/ds-it6201b', d: 'it' } },
      items: [{ c: 'IT6201B', q: '  what is   encapsulation? ', a: 'Bundling data and methods' }],
    });
    engine.addShard({
      schemaVersion: 1,
      tier: 'uncategorized',
      courses: { UNCATEGORIZED: { t: 'Uncategorized', p: '/courses/other/uncategorized', d: 'other' } },
      items: [{ c: 'UNCATEGORIZED', q: 'What is encapsulation?', a: 'Bundling data and methods' }],
    });

    const allRes = engine.search('encapsulation', { scope: 'all' });
    expect(allRes.totalRawMatches).toBe(3);
    expect(allRes.totalMatches).toBe(1);
    expect(allRes.results).toHaveLength(1);
    expect(allRes.results[0].tier).toBe('verified');
    expect(allRes.results[0].codes).toEqual(['CS6203', 'IT6201B', 'UNCATEGORIZED']);
    expect(allRes.results[0].alsoInTiers).toEqual(['study_guide', 'uncategorized']);

    // Mutating returned arrays externally or running scope="all" must never pollute subsequent single-tier or agreeOnly searches
    const verifiedRes = engine.search('encapsulation', { scope: 'verified', agreeOnly: true });
    expect(verifiedRes.totalRawMatches).toBe(1);
    expect(verifiedRes.totalMatches).toBe(1);
    expect(verifiedRes.results[0].codes).toEqual(['CS6203']);
    expect(verifiedRes.results[0].alsoInTiers).toEqual([]);

    const sgRes = engine.search('encapsulation', { scope: 'study_guide' });
    expect(sgRes.totalMatches).toBe(1);
    expect(sgRes.results[0].codes).toEqual(['IT6201B']);
    expect(sgRes.results[0].alsoInTiers).toEqual([]);
  });

  it('highlights matches safely across UTF-16 surrogates, combining marks, whitespace, overlaps, 16-span cap, and XSS payloads', () => {
    const api = loadPortalSearchApi();

    // Combining mark ("e\u0301") stays attached to its base char in highlight slice
    const accentSegs = api.buildHighlightSegments('Re\u0301sume\u0301 of Caf\u00E9', ['resume', 'cafe'], '');
    expect(accentSegs.filter((s) => s.match).map((s) => s.text)).toEqual(['Re\u0301sume\u0301', 'Caf\u00E9']);
    expect(accentSegs.map((s) => s.text).join('')).toBe('Re\u0301sume\u0301 of Caf\u00E9');

    // Astral UTF-16 surrogate pair (Mathematical Bold A: U+1D400) before matched term is never split
    const astralRaw = '\u{1D400} Protocol layer';
    const astralSegs = api.buildHighlightSegments(astralRaw, ['protocol'], '');
    expect(astralSegs).toEqual([
      { text: '\u{1D400} ', match: false },
      { text: 'Protocol', match: true },
      { text: ' layer', match: false },
    ]);

    // Collapsed whitespace + smart punctuation in phrase matching
    const spaceSegs = api.buildHighlightSegments('  Alpha   Beta  ', ['alpha', 'beta'], 'alpha beta');
    expect(spaceSegs.some((s) => s.match && s.text.includes('Alpha   Beta'))).toBe(true);
    const quoteSegs = api.buildHighlightSegments('\u201CNetworking\u201D \u2014 IP', ['networking', 'ip'], '"networking" - ip');
    expect(quoteSegs).toEqual([{ text: '\u201CNetworking\u201D \u2014 IP', match: true }]);

    // Overlapping terms merge cleanly
    const overlapSegs = api.buildHighlightSegments('Network protocol overview', ['pro', 'protocol'], 'protocol');
    expect(overlapSegs).toEqual([
      { text: 'Network ', match: false },
      { text: 'protocol', match: true },
      { text: ' overview', match: false },
    ]);

    // 16-span cap per field
    const manyAs = Array.from({ length: 24 }, () => 'a').join(' ');
    const cappedSegs = api.buildHighlightSegments(manyAs, ['a'], '');
    expect(cappedSegs.filter((s) => s.match).length).toBeLessThanOrEqual(16);

    // renderResultCard with highlightTerms + alsoInTiers + 4-arg backward compatibility + XSS protection
    const courseMap = {
      IT6205A: { t: 'Information Assurance <script>alert(1)</script>', p: '/courses/it/ia-it6205a', d: 'it' },
    };

    const hlCard = api.renderResultCard(
      {
        id: 10,
        tier: 'verified',
        alsoInTiers: ['study_guide'],
        codes: ['IT6205A'],
        q: 'What is IP <script>alert(1)</script> addressing?',
        a: 'IP <img src=x onerror=alert(1)> packet routing',
        xr: 'agree',
        xa: null,
        f: 0,
      },
      courseMap,
      0,
      false,
      { terms: ['ip', 'script'], phrase: 'ip' }
    );
    expect(hlCard.findAll((el) => el.tagName === 'SCRIPT' || el.tagName === 'IMG')).toHaveLength(0);
    const marks = hlCard.findAll((el) => el.tagName === 'MARK' && el.className === 'search-hl');
    expect(marks.length).toBeGreaterThanOrEqual(2);
    expect(marks.some((m) => m.textContent === 'IP')).toBe(true);
    const alsoBadges = hlCard.findAll((el) => el.className.includes('is-also-tier'));
    expect(alsoBadges).toHaveLength(1);
    expect(alsoBadges[0].textContent).toBe('Also in Study Guide');

    // 4-arg backward compatibility (no <mark> nodes)
    const plainCard = api.renderResultCard(
      {
        id: 11,
        tier: 'verified',
        codes: ['IT6205A'],
        q: 'Plain question?',
        a: 'Plain answer',
        xr: '',
        xa: null,
        f: 0,
      },
      courseMap,
      0,
      false
    );
    expect(plainCard.findAll((el) => el.tagName === 'MARK')).toHaveLength(0);
  });

  it('renders agree/conflict/caution badges cleanly and escapes XSS payloads via textContent only', () => {
    const api = loadPortalSearchApi();
    const courseMap = {
      IT6205A: { t: 'Information Assurance <script>alert(1)</script>', p: '/courses/it/ia-it6205a', d: 'it' },
    };

    const agreeCard = api.renderResultCard(
      {
        id: 0,
        tier: 'verified',
        codes: ['IT6205A'],
        q: 'Safe question?',
        a: 'Safe answer',
        xr: 'agree',
        xa: null,
        f: 0,
      },
      courseMap,
      0,
      false
    );
    const agreeBadges = agreeCard
      .findAll((el) => el.className.includes('qa-badge'))
      .map((el) => el.textContent);
    expect(agreeBadges).toContain('Verified');
    expect(agreeBadges).toContain('Verified + Archive Agree');

    const sgAgreeCard = api.renderResultCard(
      {
        id: 2,
        tier: 'study_guide',
        codes: ['IT6205A'],
        q: 'Study guide question?',
        a: 'Study guide answer',
        xr: 'agree',
        xa: null,
        f: 0,
      },
      courseMap,
      0,
      false
    );
    const sgAgreeBadges = sgAgreeCard
      .findAll((el) => el.className.includes('qa-badge'))
      .map((el) => el.textContent);
    expect(sgAgreeBadges).toContain('Study Guide');
    expect(sgAgreeBadges).toContain('Multi-Source Agreement');

    const xssPayload = '<img src=x onerror=alert(1)><script>window.pwned=1</script>';
    const conflictCard = api.renderResultCard(
      {
        id: 1,
        tier: 'study_guide',
        codes: ['IT6205A'],
        q: `Question with ${xssPayload}`,
        a: `Answer with ${xssPayload}`,
        xr: 'conflict',
        xa: `Archive conflict ${xssPayload}`,
        f: api.FLAG_CONFLICTED | api.FLAG_TRUNCATED | api.FLAG_EXCEL_DATE,
      },
      courseMap,
      1,
      false
    );

    expect(conflictCard.findAll((el) => el.tagName === 'SCRIPT' || el.tagName === 'IMG')).toHaveLength(0);
    expect(conflictCard.textContent).toContain(xssPayload);

    const conflictBadges = conflictCard
      .findAll((el) => el.className.includes('qa-badge'))
      .map((el) => el.textContent);
    expect(conflictBadges).toContain('Study Guide');
    expect(conflictBadges).toContain('Cross-Source Conflict');
    expect(conflictBadges).toContain('Truncated (255-char)');
    expect(conflictBadges).toContain('Excel Date Suspect');

    const details = conflictCard.findAll((el) => el.tagName === 'DETAILS');
    expect(details).toHaveLength(1);
    expect(details[0].textContent).toContain('Cross-Source Conflict: View alternate archive answer');
    expect(details[0].textContent).toContain(`Alternate archive reported a different answer: Archive conflict ${xssPayload}`);
  });

  it('indexes unanswered shard items, deduplicates verified courses in scope="all", filters scope="unanswered", and renders Known Wrong vs Broken Key cards safely', () => {
    const api = loadPortalSearchApi();
    const engine = api.createSearchEngine();

    engine.addShard({
      schemaVersion: 1,
      tier: 'verified',
      courses: {
        CS6205: { t: 'Automata Theory', p: '/courses/cs/automata-cs6205', d: 'cs' },
      },
      items: [
        { c: 'CS6205', q: 'Which port secures HTTP traffic?', a: '443' },
      ],
    });

    const addedUnans = engine.addShard({
      schemaVersion: 1,
      tier: 'unanswered',
      courses: {
        CS6205: { t: 'Automata Theory', p: '/courses/cs/automata-cs6205', d: 'cs' },
        IT6205A: { t: 'Information Assurance', p: '/courses/it/ia-it6205a', d: 'it' },
        UNANS999: { t: 'Unanswered Course', p: '/search?q=UNANS999', d: 'other' },
      },
      items: [
        {
          c: ['CS6205', 'IT6205A'],
          q: 'Which port secures HTTP traffic?',
          a: '',
          wa: ['80', '21'],
          ch: ['80', '21', '443'],
          f: api.FLAG_UNANSWERED,
        },
        {
          c: 'CS6205',
          q: 'Which port secures HTTP traffic?',
          a: '',
          wa: ['80'],
          ch: ['80', '443'],
          f: api.FLAG_UNANSWERED,
        },
        {
          c: 'UNANS999',
          q: 'The team must score within ___ seconds?',
          a: '',
          wa: ['40', '20', '15', '24'],
          ch: ['40', '20', '15', '24'],
          f: api.FLAG_UNANSWERED | api.FLAG_BROKEN_KEY,
        },
      ],
    });
    expect(addedUnans).toBe(3);

    // scope='all' keeps unanswered item only for uncovered course IT6205A (CS6205 covered by verified)
    const allHttp = engine.search('port secures http', { scope: 'all' });
    const verifiedHttp = allHttp.results.find((r) => r.tier === 'verified');
    const unansHttp = allHttp.results.find((r) => r.tier === 'unanswered');
    expect(verifiedHttp).toBeDefined();
    expect(unansHttp).toBeDefined();
    expect(unansHttp?.codes).toEqual(['IT6205A']);

    // When verified covers all courses of a non-broken-key unanswered entry, scope='all' omits the redundant unanswered card
    const onlyCoveredEngine = api.createSearchEngine();
    onlyCoveredEngine.addShard({
      schemaVersion: 1,
      tier: 'verified',
      courses: { CS6205: { t: 'Automata', p: '/courses/cs/automata-cs6205', d: 'cs' } },
      items: [{ c: 'CS6205', q: 'Covered question?', a: '443' }],
    });
    onlyCoveredEngine.addShard({
      schemaVersion: 1,
      tier: 'unanswered',
      courses: { CS6205: { t: 'Automata', p: '/courses/cs/automata-cs6205', d: 'cs' } },
      items: [{ c: 'CS6205', q: 'Covered question?', a: '', wa: ['80'], ch: ['80', '443'], f: api.FLAG_UNANSWERED }],
    });
    const coveredAll = onlyCoveredEngine.search('covered question', { scope: 'all' });
    expect(coveredAll.results.map((r) => r.tier)).toEqual(['verified']);

    // Broken-key unanswered item remains visible in scope='all' and scope='unanswered'
    const brokenAll = engine.search('team must score', { scope: 'all' });
    expect(brokenAll.results).toHaveLength(1);
    expect(brokenAll.results[0].tier).toBe('unanswered');
    expect(brokenAll.results[0].f & api.FLAG_BROKEN_KEY).toBe(api.FLAG_BROKEN_KEY);

    // scope='unanswered' filters exclusively to unanswered entries; agreeOnly excludes unanswered
    const unansScope = engine.search('port secures http', { scope: 'unanswered' });
    expect(unansScope.results.every((r) => r.tier === 'unanswered')).toBe(true);
    expect(unansScope.results[0].codes).toEqual(['CS6205', 'IT6205A']);
    const agreeUnans = engine.search('port secures http', { scope: 'unanswered', agreeOnly: true });
    expect(agreeUnans.results).toHaveLength(0);

    // Render Known Wrong vs Broken / Updated Key Warning cards with highlighting, zero Copy Answer, zero emojis, XSS safety
    const xssPayload = '<img src=x onerror=alert(1)><script>window.pwned=2</script>';
    const courseMap = {
      IT6205A: { t: 'Information Assurance', p: '/courses/it/ia-it6205a', d: 'it' },
      UNANS999: { t: `Unanswered ${xssPayload}`, p: '/search?q=UNANS999', d: 'other' },
    };

    const knownWrongCard = api.renderResultCard(
      {
        id: 1,
        tier: 'unanswered',
        codes: ['IT6205A'],
        q: `Which port ${xssPayload} secures HTTP?`,
        a: '',
        wa: ['80', `21 ${xssPayload}`],
        ch: ['80', `21 ${xssPayload}`, '443 HTTPS'],
        xr: '',
        xa: null,
        f: api.FLAG_UNANSWERED,
      },
      courseMap,
      0,
      false,
      { terms: ['80', '443'], phrase: '' }
    );
    expect(knownWrongCard.className).toContain('qa-unanswered-card');
    expect(knownWrongCard.className).not.toContain('is-broken-key');
    expect(knownWrongCard.findAll((el) => el.className.includes('qa-copy-btn'))).toHaveLength(0);
    expect(knownWrongCard.findAll((el) => el.tagName === 'SCRIPT' || el.tagName === 'IMG')).toHaveLength(0);
    expect(GENERIC_EMOJI_RE.test(knownWrongCard.textContent)).toBe(false);
    const kwBadges = knownWrongCard.findAll((el) => el.classList.contains('qa-badge')).map((el) => el.textContent);
    expect(kwBadges).toEqual(['Unanswered', 'Known Wrong']);
    const wrongPills = knownWrongCard.findAll((el) => el.className === 'qa-wrong-pill');
    const remPills = knownWrongCard.findAll((el) => el.className === 'qa-remaining-pill');
    expect(wrongPills).toHaveLength(2);
    expect(remPills).toHaveLength(1);
    expect(wrongPills[0].findAll((el) => el.tagName === 'MARK' && el.className === 'search-hl')).toHaveLength(1);
    expect(remPills[0].findAll((el) => el.tagName === 'MARK' && el.className === 'search-hl')).toHaveLength(1);

    const brokenCard = api.renderResultCard(
      {
        id: 2,
        tier: 'unanswered',
        codes: ['UNANS999'],
        q: 'The team must score within ___ seconds?',
        a: '',
        wa: ['40', '20', '15', '24'],
        ch: ['40', '20', '15', '24'],
        xr: '',
        xa: null,
        f: api.FLAG_UNANSWERED | api.FLAG_BROKEN_KEY,
      },
      courseMap,
      1,
      true,
      { terms: ['24'], phrase: '' }
    );
    expect(brokenCard.className).toContain('qa-unanswered-card');
    expect(brokenCard.className).toContain('is-broken-key');
    expect(brokenCard.findAll((el) => el.className.includes('qa-copy-btn'))).toHaveLength(0);
    expect(brokenCard.findAll((el) => el.className === 'qa-remaining-pill')).toHaveLength(0);
    expect(GENERIC_EMOJI_RE.test(brokenCard.textContent)).toBe(false);
    const bkBadges = brokenCard.findAll((el) => el.classList.contains('qa-badge')).map((el) => el.textContent);
    expect(bkBadges).toEqual(['Unanswered', 'Broken / Updated Key Warning']);
    expect(brokenCard.findAll((el) => el.className === 'qa-broken-key-callout')).toHaveLength(1);
    const bkWrongPills = brokenCard.findAll((el) => el.className === 'qa-wrong-pill');
    expect(bkWrongPills[3].findAll((el) => el.tagName === 'MARK' && el.className === 'search-hl')).toHaveLength(1);
    const courseLink = brokenCard.findAll((el) => el.className.includes('search-course-link'))[0];
    expect(courseLink.getAttribute('href')).toBe('search.html?q=UNANS999');
  });
});

describe('portal /search controller integration (progressive shards, retry, Escape, IndexedDB cache, Worker fallback & minified bundle)', () => {
  const sampleManifest = {
    schemaVersion: 1,
    shards: {
      verified: { path: 'assets/search-verified.test.json', count: 2 },
      study_guide: { path: 'assets/search-studyguide.test.json', count: 2 },
      uncategorized: { path: 'assets/search-uncategorized.test.json', count: 1 },
    },
  };

  const verifiedShard = {
    schemaVersion: 1,
    tier: 'verified',
    courses: { IT6205A: { t: 'Information Assurance', p: '/courses/it/ia-it6205a', d: 'it' } },
    items: [
      { c: 'IT6205A', q: 'What is IP security?', a: 'IPsec suite' },
      { c: 'IT6205A', q: 'Alpha question one', a: 'Alpha answer one' },
    ],
  };

  const studyShard = {
    schemaVersion: 1,
    tier: 'study_guide',
    courses: { CS6203: { t: 'OOP', p: '/courses/cs/oop-cs6203', d: 'cs' } },
    items: [
      { c: 'CS6203', q: 'Static IP allocation note', a: 'Manual IP assignment' },
      { c: 'CS6203', q: 'Beta question two', a: 'Beta answer two' },
    ],
  };

  const uncatShard = {
    schemaVersion: 1,
    tier: 'uncategorized',
    courses: { UNCATEGORIZED: { t: 'Uncategorized', p: '/courses/other/uncategorized', d: 'other' } },
    items: [{ c: 'UNCATEGORIZED', q: 'Legacy archive entry', a: 'Archive value' }],
  };

  it('updates idle resultMeta progressively, re-runs <3 char queries on delayed shards, and clears on Escape', async () => {
    let releaseStudy!: () => void;
    const studyGate = new Promise<void>((resolve) => {
      releaseStudy = resolve;
    });

    const harness = createGlobalSearchHarness({
      windowSearch: '?q=ip',
      fetchImpl: async (url) => {
        if (url.endsWith('search-manifest.json')) {
          return { ok: true, status: 200, json: async () => sampleManifest };
        }
        if (url.includes('search-verified')) {
          return { ok: true, status: 200, json: async () => verifiedShard };
        }
        if (url.includes('search-studyguide')) {
          await studyGate;
          return { ok: true, status: 200, json: async () => studyShard };
        }
        if (url.includes('search-uncategorized')) {
          return { ok: true, status: 200, json: async () => uncatShard };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
    });

    await flushAsync(20);
    // Verified + Uncategorized loaded while Study Guide is delayed; "?q=ip" (< 3 chars) already displays Verified match
    expect(harness.elements.resultsEl.children).toHaveLength(1);
    expect(harness.elements.resultMeta.textContent).toContain('1 match');

    // Release delayed study_guide shard: < 3 char query "ip" must automatically re-search and pick up the 2nd match
    releaseStudy();
    await flushAsync(20);
    expect(harness.elements.resultsEl.children).toHaveLength(2);
    expect(harness.elements.resultMeta.textContent).toContain('2 matches');
    expect(harness.elements.statusDot.className).toContain('is-ok');

    // Escape key clears query and updates idle resultMeta to full total ("5 indexed")
    harness.elements.input.dispatch('keydown', { key: 'Escape', preventDefault: () => {} });
    expect(harness.elements.input.value).toBe('');
    expect(harness.elements.clearBtn.hidden).toBe(true);
    expect(harness.elements.promptEl.hidden).toBe(false);
    expect(harness.elements.resultMeta.textContent).toBe('5 indexed');

    // Legacy 3-shard manifest compatibility: searching for a non-matching term must finish as "0 matches" (not hang on stillLoading)
    harness.elements.input.value = 'nonexistent_legacy_term';
    harness.elements.input.dispatch('input');
    await flushAsync(80);
    expect(harness.elements.resultMeta.textContent).toBe('0 matches');
  });

  it('handles partial shard failure with is-warn + idempotent retry of failed shards only, and handles total failure with is-err', async () => {
    let studyAttempts = 0;
    const fetchedUrls: string[] = [];
    let releaseRetry!: () => void;
    const retryGate = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });

    const partialHarness = createGlobalSearchHarness({
      fetchImpl: async (url) => {
        fetchedUrls.push(url);
        if (url.endsWith('search-manifest.json')) {
          return { ok: true, status: 200, json: async () => sampleManifest };
        }
        if (url.includes('search-verified')) {
          return { ok: true, status: 200, json: async () => verifiedShard };
        }
        if (url.includes('search-studyguide')) {
          studyAttempts += 1;
          if (studyAttempts === 1) {
            return { ok: false, status: 503, json: async () => ({}) };
          }
          await retryGate;
          return { ok: true, status: 200, json: async () => studyShard };
        }
        if (url.includes('search-uncategorized')) {
          return { ok: true, status: 200, json: async () => uncatShard };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
    });

    await flushAsync(20);
    // Partial failure: verified + uncategorized loaded (3 items), study_guide failed
    expect(partialHarness.elements.statusDot.className).toContain('is-warn');
    expect(partialHarness.elements.retryBtn.hidden).toBe(false);
    expect(partialHarness.elements.retryBtn.disabled).toBe(false);
    expect(partialHarness.elements.resultMeta.textContent).toBe('3 indexed');
    expect(partialHarness.elements.resultMeta.textContent).not.toBe('Index unavailable');

    const beforeRetryCount = fetchedUrls.length;
    // Double-click retry while in-flight: must only retry study_guide once
    partialHarness.elements.retryBtn.dispatch('click');
    partialHarness.elements.retryBtn.dispatch('click');
    expect(partialHarness.elements.retryBtn.disabled).toBe(true);
    await flushAsync(10);
    expect(studyAttempts).toBe(2);
    expect(fetchedUrls.slice(beforeRetryCount)).toEqual([
      'https://study-tool-amaes.pages.dev/assets/search-studyguide.test.json',
    ]);

    releaseRetry();
    await flushAsync(20);
    expect(partialHarness.elements.statusDot.className).toContain('is-ok');
    expect(partialHarness.elements.retryBtn.hidden).toBe(true);
    expect(partialHarness.elements.resultMeta.textContent).toBe('5 indexed');

    // Total failure (manifest HTTP 500)
    const totalErrHarness = createGlobalSearchHarness({
      fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }),
    });
    await flushAsync(20);
    expect(totalErrHarness.elements.statusDot.className).toContain('is-err');
    expect(totalErrHarness.elements.resultMeta.textContent).toBe('Index unavailable');
    expect(totalErrHarness.elements.retryBtn.hidden).toBe(false);
  });

  it('deletes corrupt IndexedDB shard entries with fetch fallback and gates stale eviction on manifest success', async () => {
    const idb = createMockIndexedDb({
      'assets/search-verified.test.json': { path: 'assets/search-verified.test.json', schemaVersion: 99, tier: 'verified', items: 'corrupt' },
      'assets/search-studyguide.test.json': {
        path: 'assets/search-studyguide.test.json',
        ...studyShard,
      },
      'assets/search-verified.oldhash.json': {
        path: 'assets/search-verified.oldhash.json',
        ...verifiedShard,
      },
    });
    const fetchedUrls: string[] = [];

    const harness = createGlobalSearchHarness({
      indexedDB: idb.factory,
      fetchImpl: async (url) => {
        fetchedUrls.push(url);
        if (url.endsWith('search-manifest.json')) {
          return { ok: true, status: 200, json: async () => sampleManifest };
        }
        if (url.includes('search-verified')) {
          return { ok: true, status: 200, json: async () => verifiedShard };
        }
        if (url.includes('search-uncategorized')) {
          return { ok: true, status: 200, json: async () => uncatShard };
        }
        throw new Error(`Unexpected fetch for cached shard: ${url}`);
      },
    });

    await flushAsync(30);
    expect(idb.deletedKeys).toContain('assets/search-verified.test.json');
    expect(idb.deletedKeys).toContain('assets/search-verified.oldhash.json');
    expect(fetchedUrls.some((u) => u.includes('search-verified.test.json'))).toBe(true);
    // Valid cached study_guide did NOT hit network fetch
    expect(fetchedUrls.some((u) => u.includes('search-studyguide.test.json'))).toBe(false);
    expect(harness.elements.resultMeta.textContent).toBe('5 indexed');

    // When manifest fails, stale cache keys MUST NOT be evicted
    const idbFail = createMockIndexedDb({
      'assets/search-verified.oldhash.json': {
        path: 'assets/search-verified.oldhash.json',
        ...verifiedShard,
      },
    });
    createGlobalSearchHarness({
      indexedDB: idbFail.factory,
      fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    });
    await flushAsync(20);
    expect(idbFail.records.has('assets/search-verified.oldhash.json')).toBe(true);
    expect(idbFail.deletedKeys).toHaveLength(0);
  });

  it('guards out-of-order Worker searchResult replies by requestId and falls back cleanly on Worker onerror', async () => {
    // 1. Out-of-order requestId guard
    const postedMessages: Array<Record<string, unknown>> = [];
    let activeWorker: {
      onmessage: ((ev: { data: unknown }) => void) | null;
      onerror: ((err: { preventDefault?: () => void }) => void) | null;
      postMessage: (msg: Record<string, unknown>) => void;
      terminate: () => void;
    } | null = null;

    class MockURL extends URL {
      static override createObjectURL(_blob: unknown) {
        return 'blob:https://study-tool-amaes.pages.dev/worker-1';
      }
      static override revokeObjectURL(_url: string) {}
    }
    class MockBlob {
      constructor(public parts: unknown[], public opts?: unknown) {}
    }
    class MockWorker {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: ((err: { preventDefault?: () => void }) => void) | null = null;
      terminated = false;
      constructor(_url: string) {
        activeWorker = this;
      }
      postMessage(msg: Record<string, unknown>) {
        postedMessages.push(msg);
      }
      terminate() {
        this.terminated = true;
      }
    }

    const workerHarness = createGlobalSearchHarness({
      fetchImpl: async (url) => {
        if (url.endsWith('search-manifest.json')) {
          return { ok: true, status: 200, json: async () => sampleManifest };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
      extraGlobals: {
        URL: MockURL,
        Blob: MockBlob,
        Worker: MockWorker,
      },
    });

    await flushAsync(10);
    expect(activeWorker).not.toBeNull();
    activeWorker!.onmessage?.({ data: { type: 'ready' } });
    activeWorker!.onmessage?.({
      data: {
        type: 'shardLoaded',
        tier: 'verified',
        path: 'assets/search-verified.test.json',
        cached: false,
        stats: { totalIndexed: 2, tierCounts: { verified: 2, study_guide: 0, uncategorized: 0 }, loadedTiers: { verified: true, study_guide: false, uncategorized: false } },
        courses: verifiedShard.courses,
      },
    });

    // Trigger two rapid searches via scope change
    workerHarness.elements.input.value = 'alpha';
    const verifiedTab = workerHarness.elements.scopeTabs.querySelectorAll('[data-scope]')[1];
    workerHarness.elements.scopeTabs.dispatch('click', { target: verifiedTab }); // requestId 1
    workerHarness.elements.input.value = 'beta';
    const allTab = workerHarness.elements.scopeTabs.querySelectorAll('[data-scope]')[0];
    workerHarness.elements.scopeTabs.dispatch('click', { target: allTab }); // requestId 2

    const searchMsgs = postedMessages.filter((m) => m.type === 'search');
    expect(searchMsgs).toHaveLength(2);
    const [req1, req2] = searchMsgs;

    // Deliver newer req2 first, then stale req1
    activeWorker!.onmessage?.({
      data: {
        type: 'searchResult',
        requestId: req2.requestId,
        elapsedMs: 1.5,
        result: {
          tooShort: false,
          query: 'beta',
          totalMatches: 1,
          totalRawMatches: 1,
          relaxed: false,
          results: [{ id: 1, tier: 'study_guide', codes: ['CS6203'], q: 'Beta question two', a: 'Beta answer two', xr: '', xa: null, f: 0 }],
        },
      },
    });
    expect(workerHarness.elements.resultsEl.textContent).toContain('Beta question two');

    // Stale req1 must be discarded
    activeWorker!.onmessage?.({
      data: {
        type: 'searchResult',
        requestId: req1.requestId,
        elapsedMs: 2.0,
        result: {
          tooShort: false,
          query: 'alpha',
          totalMatches: 1,
          totalRawMatches: 1,
          relaxed: false,
          results: [{ id: 0, tier: 'verified', codes: ['IT6205A'], q: 'Alpha question one', a: 'Alpha answer one', xr: '', xa: null, f: 0 }],
        },
      },
    });
    expect(workerHarness.elements.resultsEl.textContent).toContain('Beta question two');
    expect(workerHarness.elements.resultsEl.textContent).not.toContain('Alpha question one');

    // 2. Worker onerror fallback replays shards and pending search on main thread
    let fallbackWorker: MockWorker | null = null;
    class FailingWorker extends MockWorker {
      constructor(url: string) {
        super(url);
        fallbackWorker = this;
      }
    }
    const fallbackHarness = createGlobalSearchHarness({
      windowSearch: '?q=ip',
      fetchImpl: async (url) => {
        if (url.endsWith('search-manifest.json')) {
          return { ok: true, status: 200, json: async () => sampleManifest };
        }
        if (url.includes('search-verified')) {
          return { ok: true, status: 200, json: async () => verifiedShard };
        }
        if (url.includes('search-studyguide')) {
          return { ok: true, status: 200, json: async () => studyShard };
        }
        if (url.includes('search-uncategorized')) {
          return { ok: true, status: 200, json: async () => uncatShard };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
      extraGlobals: {
        URL: MockURL,
        Blob: MockBlob,
        Worker: FailingWorker,
      },
    });

    await flushAsync(10);
    expect(fallbackWorker).not.toBeNull();
    fallbackWorker!.onerror?.({ preventDefault: () => {} });
    await flushAsync(25);
    expect(fallbackWorker!.terminated).toBe(true);
    expect(fallbackHarness.elements.resultsEl.children).toHaveLength(2);
    expect(fallbackHarness.elements.resultMeta.textContent).toContain('2 matches');
  });

  it('executes the minified production portal/assets/search.<hash>.js Blob Worker payload in isolation without ReferenceError', async () => {
    const searchHtml = fs.readFileSync(SEARCH_HTML_PATH, 'utf8');
    const scriptMatch = /src="(assets\/search\.[a-f0-9]{8}\.js)"/.exec(searchHtml);
    expect(scriptMatch).not.toBeNull();
    const minifiedPath = path.join(PORTAL_DIR, scriptMatch![1]);
    expect(fs.existsSync(minifiedPath)).toBe(true);
    const minifiedCode = fs.readFileSync(minifiedPath, 'utf8');

    // Verify updated HTML & CSS contracts
    expect(searchHtml).not.toContain('Type at least 3 characters');
    expect(searchHtml).toContain('id="searchRetryBtn"');
    const siteCss = fs.readFileSync(SITE_CSS_PATH, 'utf8');
    expect(siteCss).toContain('.search-hl');
    expect(siteCss).toContain(':root[data-theme="light"] .search-hl');
    expect(siteCss).toContain('.status-dot-sm.is-warn');
    expect(siteCss).toContain('.qa-badge.is-also-tier');
    expect(siteCss).toMatch(/@media\s*\(max-width:\s*720px\)[\s\S]*?\.search-retry-btn/);

    // Capture exact Blob Worker source emitted by the minified production bundle
    let capturedWorkerCode = '';
    class CaptureURL extends URL {
      static override createObjectURL(_blob: unknown) {
        return 'blob:https://study-tool-amaes.pages.dev/prod-worker';
      }
      static override revokeObjectURL(_url: string) {}
    }
    class CaptureBlob {
      constructor(parts: unknown[]) {
        capturedWorkerCode = parts.map((p) => String(p)).join('');
      }
    }
    class CaptureWorker {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: ((err: unknown) => void) | null = null;
      postMessage() {}
      terminate() {}
    }

    createGlobalSearchHarness({
      scriptCode: minifiedCode,
      fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }),
      extraGlobals: {
        URL: CaptureURL,
        Blob: CaptureBlob,
        Worker: CaptureWorker,
      },
    });

    expect(capturedWorkerCode.length).toBeGreaterThan(500);

    // Run captured Blob Worker payload inside a clean Worker-only VM context (zero DOM globals, zero outer closures)
    const workerMessages: Array<Record<string, unknown>> = [];
    const workerSelf: Record<string, unknown> = {
      postMessage: (msg: Record<string, unknown>) => {
        workerMessages.push(msg);
      },
      onmessage: null,
    };
    const workerSandbox: Record<string, unknown> = {
      self: workerSelf,
      fetch: async (url: string) => {
        if (url.includes('search-verified')) {
          return { ok: true, status: 200, json: async () => verifiedShard };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      },
      performance,
      console,
      Promise,
      Map,
      Set,
      Object,
      Array,
      String,
      Number,
      Boolean,
      Math,
      RegExp,
      Error,
      Date,
    };
    workerSandbox.globalThis = workerSandbox;

    vm.runInNewContext(capturedWorkerCode, workerSandbox, { filename: 'blob:prod-worker.js' });
    expect(workerMessages.some((m) => m.type === 'ready')).toBe(true);
    expect(typeof workerSelf.onmessage).toBe('function');

    const onmessage = workerSelf.onmessage as (ev: { data: unknown }) => void;
    onmessage({
      data: {
        type: 'loadShard',
        tier: 'verified',
        path: 'assets/search-verified.test.json',
        url: 'https://study-tool-amaes.pages.dev/assets/search-verified.test.json',
      },
    });
    await flushAsync(15);
    expect(workerMessages.some((m) => m.type === 'shardLoaded' && m.tier === 'verified')).toBe(true);

    onmessage({
      data: {
        type: 'search',
        requestId: 42,
        query: 'ip',
        options: { scope: 'all', agreeOnly: false, limit: 50 },
      },
    });
    const resultMsg = workerMessages.find((m) => m.type === 'searchResult' && m.requestId === 42) as
      | { result: { tooShort: boolean; totalMatches: number; results: SearchResultDoc[] } }
      | undefined;
    expect(resultMsg).toBeDefined();
    expect(resultMsg!.result.tooShort).toBe(false);
    expect(resultMsg!.result.totalMatches).toBe(1);
    expect(resultMsg!.result.results[0].q).toContain('IP security');
  });
});

describe('paginated UNCATEGORIZED course controller', () => {
  it('mounts at most 60 cards per page, supports pagination & live search, and escapes XSS safely', () => {
    const api = loadPortalCoursesApi();
    const qaList = new MiniElement('section');
    const countEl = new MiniElement('span');
    const noMatch = new MiniElement('div');
    const paginationBar = new MiniElement('nav');
    const pageStatusEl = new MiniElement('span');
    const prevBtn = new MiniElement('button');
    const nextBtn = new MiniElement('button');
    const showMoreBtn = new MiniElement('button');

    const controller = api.createPaginatedController({
      pageSize: 60,
      qaList,
      countEl,
      noMatch,
      paginationBar,
      pageStatusEl,
      prevBtn,
      nextBtn,
      showMoreBtn,
    });

    const items = Array.from({ length: 185 }, (_, i) => ({
      question: i === 5 ? 'XSS test <script>alert(9)</script> unique_needle' : `Uncategorized question item ${i + 1}`,
      answer: `Answer ${i + 1}`,
      verified: false,
      conflicted: i === 0,
      alternateAnswers: i === 0 ? ['Alt <b>Answer</b>'] : undefined,
      truncated: i === 1,
    }));

    controller.setItems(items);
    expect(qaList.children).toHaveLength(60);
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);
    expect(pageStatusEl.textContent).toContain('Page 1 of 4');

    const page2 = controller.nextPage();
    expect(page2?.currentPage).toBe(2);
    expect(qaList.children).toHaveLength(60);
    expect(prevBtn.disabled).toBe(false);

    const filtered = controller.applyFilter('unique_needle');
    expect(filtered.totalMatched).toBe(1);
    expect(qaList.children).toHaveLength(1);
    expect(qaList.findAll((el) => el.tagName === 'SCRIPT')).toHaveLength(0);
    expect(qaList.textContent).toContain('<script>alert(9)</script>');
  });
});

describe('built portal search shards, manifest, real-corpus queries, paginated uncategorized page, and SEO wiring', () => {
  it('validates search-manifest.json, all 4 hashed shards, real-corpus edge queries, and sitemap/redirects/headers', () => {
    const manifestPath = path.join(PORTAL_DIR, 'data', 'search-manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const searchManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    expect(searchManifest.schemaVersion).toBe(1);
    expect(searchManifest.totals.courses).toBe(134);
    expect(searchManifest.totals.uncategorizedEntries).toBe(7233);
    expect(searchManifest.totals.unansweredEntries).toBeGreaterThan(300);
    expect(searchManifest.totals.brokenKeyEntries).toBeGreaterThan(0);

    const api = loadPortalSearchApi();
    const engine = api.createSearchEngine();

    for (const [key, expectedTier] of [
      ['verified', 'verified'],
      ['study_guide', 'study_guide'],
      ['uncategorized', 'uncategorized'],
      ['unanswered', 'unanswered'],
    ] as const) {
      const meta = searchManifest.shards[key];
      expect(meta).toBeDefined();
      expect(meta.path).toMatch(/^assets\/search-(?:verified|studyguide|uncategorized|unanswered)\.[a-f0-9]{8}\.json$/);
      const diskPath = path.join(PORTAL_DIR, meta.path);
      expect(fs.existsSync(diskPath)).toBe(true);

      const shard = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
      expect(shard.schemaVersion).toBe(1);
      expect(shard.tier).toBe(expectedTier);
      expect(shard.items).toHaveLength(meta.count);
      if (shard.items.length > 0) {
        expect('choices' in shard.items[0]).toBe(false);
        expect('wrongAnswers' in shard.items[0]).toBe(false);
        if (expectedTier === 'unanswered') {
          expect(shard.items[0].a).toBe('');
          expect(Array.isArray(shard.items[0].wa)).toBe(true);
          expect(shard.items[0].wa.length).toBeGreaterThan(0);
          expect(Number(shard.items[0].f) & api.FLAG_UNANSWERED).toBe(api.FLAG_UNANSWERED);
        }
      }
      engine.addShard(shard);
    }

    // Real 34,900+ corpus query smoke & performance check (warm JIT once before timing)
    engine.search('database');
    const t0 = performance.now();
    const realRes = engine.search('operating system');
    const elapsedMs = performance.now() - t0;
    expect(realRes.tooShort).toBe(false);
    expect(realRes.results.length).toBeGreaterThan(0);
    expect(realRes.results.length).toBeLessThanOrEqual(50);
    expect(elapsedMs).toBeLessThan(100);

    // Real corpus edge queries fixed by the overhaul
    const proRes = engine.search('pro');
    expect(proRes.tooShort).toBe(false);
    expect(proRes.totalMatches).toBeGreaterThan(500);
    expect(proRes.results.some((r) => `${r.q} ${r.a}`.toLowerCase().includes('protocol'))).toBe(true);

    const cppRes = engine.search('c++');
    expect(cppRes.tooShort).toBe(false);
    expect(cppRes.totalMatches).toBeGreaterThanOrEqual(50);

    const csRes = engine.search('c#');
    expect(csRes.tooShort).toBe(false);
    expect(csRes.totalMatches).toBeGreaterThan(0);

    const decRes = engine.search('0.1225');
    expect(decRes.tooShort).toBe(false);
    expect(decRes.totalMatches).toBe(0);

    const ipRes = engine.search('ip');
    expect(ipRes.tooShort).toBe(false);
    expect(ipRes.totalMatches).toBeGreaterThan(1000);

    const polyRes = engine.search('what is polymorphism');
    expect(polyRes.tooShort).toBe(false);
    expect(polyRes.totalMatches).toBeGreaterThan(0);
    expect(polyRes.totalMatches).toBeLessThan(20);
    expect(polyRes.results.every((r) => `${r.q} ${r.a}`.toLowerCase().includes('polymorphism'))).toBe(true);

    // Paginated UNCATEGORIZED course artifacts
    const uncatJsonPath = path.join(PORTAL_DIR, 'data', 'courses', 'UNCATEGORIZED.json');
    expect(fs.existsSync(uncatJsonPath)).toBe(true);
    const uncatJson = JSON.parse(fs.readFileSync(uncatJsonPath, 'utf8'));
    expect(uncatJson.subjectCode).toBe('UNCATEGORIZED');
    expect(uncatJson.questions).toHaveLength(7233);

    const uncatHtmlPath = path.join(PORTAL_DIR, 'courses', 'other', 'uncategorized.html');
    expect(fs.existsSync(uncatHtmlPath)).toBe(true);
    const uncatHtml = fs.readFileSync(uncatHtmlPath, 'utf8');
    const staticCards = (uncatHtml.match(/class="qa-card"/g) || []).length;
    expect(staticCards).toBe(100);
    expect(uncatHtml).toContain('rel="next" href="https://study-tool-amaes.pages.dev/courses/other/uncategorized/page/2"');

    // Verify all 73 static crawlable pagination pages sum to 100% of 7,233 entries
    const totalUncatPages = Math.ceil(uncatJson.questions.length / 100);
    expect(totalUncatPages).toBe(73);
    let totalStaticUncatCards = staticCards;
    for (let p = 2; p <= totalUncatPages; p += 1) {
      const pPath = path.join(PORTAL_DIR, 'courses', 'other', 'uncategorized', 'page', `${p}.html`);
      expect(fs.existsSync(pPath)).toBe(true);
      const pHtml = fs.readFileSync(pPath, 'utf8');
      const count = (pHtml.match(/class="qa-card"/g) || []).length;
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(100);
      totalStaticUncatCards += count;
    }
    expect(totalStaticUncatCards).toBe(uncatJson.questions.length);

    const page2Html = fs.readFileSync(path.join(PORTAL_DIR, 'courses', 'other', 'uncategorized', 'page', '2.html'), 'utf8');
    expect(page2Html).toContain('rel="prev" href="https://study-tool-amaes.pages.dev/courses/other/uncategorized"');
    expect(page2Html).toContain('rel="next" href="https://study-tool-amaes.pages.dev/courses/other/uncategorized/page/3"');
    expect(page2Html).toContain('data-initial-page="2"');
    expect(uncatHtml).toContain('data-paginated-course="UNCATEGORIZED"');
    expect(uncatHtml).toContain('data-course-json="/data/courses/UNCATEGORIZED.json"');

    // Sitemap, redirects, headers, and zero generic emojis
    const sitemap = fs.readFileSync(path.join(PORTAL_DIR, 'sitemap.xml'), 'utf8');
    expect(sitemap).not.toContain('<loc>https://study-tool-amaes.pages.dev/search</loc>');
    expect(sitemap).toContain('<loc>https://study-tool-amaes.pages.dev/courses/other/uncategorized</loc>');
    const searchHtml = fs.readFileSync(path.join(PORTAL_DIR, 'search.html'), 'utf8');
    expect(searchHtml).toMatch(/<meta\s+name="robots"\s+content="noindex,\s*follow"\s*\/?>/i);

    const redirects = fs.readFileSync(path.join(PORTAL_DIR, '_redirects'), 'utf8');
    expect(redirects).toContain('/courses/uncategorized /courses/other/uncategorized 301');

    const headers = fs.readFileSync(path.join(PORTAL_DIR, '_headers'), 'utf8');
    const idxAssets = headers.indexOf('/assets/*');
    const idxSearchJson = headers.indexOf('/assets/search-*.json');
    const idxSearchJs = headers.indexOf('/assets/search.*.js');
    expect(idxAssets).toBeGreaterThanOrEqual(0);
    expect(idxSearchJson).toBeGreaterThan(idxAssets);
    expect(idxSearchJs).toBeGreaterThan(idxAssets);

    const brandUrlRe = /(amauoed|jennysonline|jenny['\u2019]?\s*s\s*online|blogspot|docs\.google\.com\/spreadsheets|sourceUrl)/i;
    const scrapRe = /(scrap(?:e|ed|es|ing|er|ers)|web[-_ ]?scrap|auto[-_ ]?scrap)/i;
    for (const relPath of [
      'index.html',
      'search.html',
      'search.js',
      'dashboard.js',
      'courses.js',
      'courses/index.html',
      'courses/other/uncategorized.html',
    ]) {
      const text = fs.readFileSync(path.join(PORTAL_DIR, relPath), 'utf8');
      expect(GENERIC_EMOJI_RE.test(text)).toBe(false);
      expect(brandUrlRe.test(text)).toBe(false);
      const chromeOnly = relPath.endsWith('uncategorized.html')
        ? text.replace(/<article\b[^>]*\bclass="qa-card"[^>]*>[\s\S]*?<\/article>/gi, '')
        : text;
      expect(scrapRe.test(chromeOnly)).toBe(false);
    }
  });
});

describe('multi-alias subject search and matchedCourses quick-jump strip', () => {
  it('matches courses by alias/abbreviation ("InfoSec 1", "OOP", "STS", "Rizal"), surfaces course docs, and preserves 0.1225 / polymorphism invariants', () => {
    const api = loadPortalSearchApi();
    const engine = api.createSearchEngine();

    engine.addShard({
      schemaVersion: 1,
      tier: 'verified',
      courses: {
        IT6205A: {
          t: 'Information Assurance and Security 1',
          p: '/courses/it/information-assurance-and-security-1-it6205a',
          d: 'it',
          a: ['IAS 1', 'InfoSec 1'],
        },
        CS6203: {
          t: 'Object-Oriented Programming',
          p: '/courses/cs/object-oriented-programming-cs6203',
          d: 'cs',
          a: ['OOP'],
        },
        GE6116: {
          t: 'Science, Technology and Society',
          p: '/courses/ge/science-technology-and-society-ge6116',
          d: 'ge',
          a: ['STS'],
        },
      },
      items: [
        { c: 'IT6205A', q: 'What does CIA triad stand for?', a: 'Confidentiality, Integrity, Availability' },
        { c: 'CS6203', q: 'What is polymorphism in Java?', a: 'Ability of an object to take many forms' },
        { c: 'GE6116', q: 'Who proposed the heliocentric model?', a: 'Nicolaus Copernicus' },
      ],
    });

    engine.addShard({
      schemaVersion: 1,
      tier: 'study_guide',
      courses: {
        GE6300: {
          t: 'Life and Works of Jose Rizal',
          p: '/courses/ge/life-and-works-of-jose-rizal-ge6300',
          d: 'ge',
          a: ['Rizal'],
        },
      },
      items: [
        { c: 'GE6300', q: 'Where was Noli Me Tangere first published?', a: 'Berlin' },
      ],
    });

    for (const [aliasQuery, expectedCode, expectedDocNeedle] of [
      ['InfoSec 1', 'IT6205A', 'CIA triad'],
      ['OOP', 'CS6203', 'polymorphism'],
      ['STS', 'GE6116', 'heliocentric'],
      ['Rizal', 'GE6300', 'Berlin'],
    ] as const) {
      const res = engine.search(aliasQuery);
      expect(res.tooShort).toBe(false);
      expect(res.matchedCourses?.some((c) => c.code === expectedCode)).toBe(true);
      expect(res.results.some((r) => r.codes.includes(expectedCode) && `${r.q} ${r.a}`.includes(expectedDocNeedle))).toBe(true);
    }

    const decRes = engine.search('0.1225');
    expect(decRes.totalMatches).toBe(0);
    expect(decRes.matchedCourses || []).toHaveLength(0);

    const polyRes = engine.search('what is polymorphism');
    expect(polyRes.totalMatches).toBe(1);
    expect(polyRes.matchedCourses || []).toHaveLength(0);
  });

  it('renders .matched-courses-strip without innerHTML and keeps emptyEl.hidden = true even when filtered scope returns 0 QA items', async () => {
    const manifest = {
      schemaVersion: 1,
      shards: {
        verified: { path: 'assets/search-verified.alias.json', count: 1 },
        study_guide: { path: 'assets/search-studyguide.alias.json', count: 1 },
        uncategorized: { path: 'assets/search-uncat.alias.json', count: 0 },
      },
    };
    const verifiedShard = {
      schemaVersion: 1,
      tier: 'verified',
      courses: {
        IT6205A: {
          t: 'Information Assurance and Security 1',
          p: '/courses/it/information-assurance-and-security-1-it6205a',
          d: 'it',
          a: ['IAS 1', 'InfoSec 1'],
        },
      },
      items: [{ c: 'IT6205A', q: 'What is symmetric encryption?', a: 'Single shared secret key' }],
    };
    const studyShard = {
      schemaVersion: 1,
      tier: 'study_guide',
      courses: {
        GE6300: {
          t: 'Life and Works of Jose Rizal',
          p: '/courses/ge/life-and-works-of-jose-rizal-ge6300',
          d: 'ge',
          a: ['Rizal'],
        },
      },
      items: [{ c: 'GE6300', q: 'Pen name used in La Solidaridad?', a: 'Laong Laan' }],
    };
    const emptyShard = { schemaVersion: 1, tier: 'uncategorized', courses: {}, items: [] };

    const harness = createGlobalSearchHarness({
      windowSearch: '?q=InfoSec+1',
      fetchImpl: async (url) => {
        if (url.endsWith('search-manifest.json')) return { ok: true, status: 200, json: async () => manifest };
        if (url.includes('search-verified')) return { ok: true, status: 200, json: async () => verifiedShard };
        if (url.includes('search-studyguide')) return { ok: true, status: 200, json: async () => studyShard };
        if (url.includes('search-uncat')) return { ok: true, status: 200, json: async () => emptyShard };
        return { ok: false, status: 404, json: async () => ({}) };
      },
    });

    await flushAsync(30);
    expect(harness.elements.emptyEl.hidden).toBe(true);
    const matchedCards = harness.elements.resultsEl.findAll((el) => el.classList.contains('matched-course-card'));
    expect(matchedCards.length).toBeGreaterThan(0);
    expect(matchedCards[0].textContent).toContain('IT6205A');
    expect(harness.elements.resultsEl.textContent).toContain('symmetric encryption');

    // Switch scope to 'verified' and search 'Rizal' (which only has study_guide docs -> 0 QA results, but matchedCourses has GE6300)
    const verifiedTab = harness.elements.scopeTabs.querySelectorAll('[data-scope]')[1];
    harness.elements.scopeTabs.dispatch('click', { target: verifiedTab });
    harness.elements.input.value = 'Rizal';
    harness.elements.input.dispatch('input');
    await flushAsync(80);

    expect(harness.elements.emptyEl.hidden).toBe(true);
    const rizalCards = harness.elements.resultsEl.findAll((el) => el.classList.contains('matched-course-card'));
    expect(rizalCards.length).toBeGreaterThan(0);
    expect(rizalCards[0].textContent).toContain('GE6300');
  });

  it('validates multi-alias course matching on the real built portal search shards without regressing 0.1225 or polymorphism', () => {
    const manifestPath = path.join(PORTAL_DIR, 'data', 'search-manifest.json');
    const aliasesPath = path.join(PORTAL_DIR, 'data', 'course-aliases.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    if (!fs.existsSync(aliasesPath)) return;

    const searchManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const api = loadPortalSearchApi();
    const engine = api.createSearchEngine();

    for (const key of ['verified', 'study_guide', 'uncategorized', 'unanswered'] as const) {
      const meta = searchManifest.shards[key];
      const shard = JSON.parse(fs.readFileSync(path.join(PORTAL_DIR, meta.path), 'utf8'));
      engine.addShard(shard);
    }

    for (const aliasQuery of ['InfoSec 1', 'OOP', 'STS', 'Rizal']) {
      const res = engine.search(aliasQuery);
      expect(res.tooShort, `Alias "${aliasQuery}" must not be tooShort`).toBe(false);
      expect(res.matchedCourses?.length ?? 0, `Alias "${aliasQuery}" must match at least 1 course`).toBeGreaterThan(0);
      expect(res.totalMatches, `Alias "${aliasQuery}" must surface course docs`).toBeGreaterThan(0);
    }

    expect(engine.search('0.1225').totalMatches).toBe(0);
    const poly = engine.search('what is polymorphism');
    expect(poly.totalMatches).toBeGreaterThan(0);
    expect(poly.totalMatches).toBeLessThan(20);
  });
});
