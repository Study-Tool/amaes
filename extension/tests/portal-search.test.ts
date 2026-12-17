import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const EXTENSION_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(EXTENSION_DIR, '..');
const PORTAL_DIR = path.join(REPO_ROOT, 'portal');
const SEARCH_JS_PATH = path.join(PORTAL_DIR, 'search.js');
const COURSES_JS_PATH = path.join(PORTAL_DIR, 'courses.js');
const GENERIC_EMOJI_RE = /[\u{2600}-\u{27BF}\u{1F300}-\u{1FAFF}]/u;

class MiniTextNode {
  constructor(public textContent: string) {}
}

class MiniElement {
  tagName: string;
  className = '';
  attrs: Record<string, string> = {};
  children: Array<MiniElement | MiniTextNode> = [];
  style: Record<string, string> = {};
  listeners: Record<string, Array<(e?: unknown) => void>> = {};
  hidden = false;
  disabled = false;
  type = '';
  value = '';
  innerHTMLWriteCount = 0;

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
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
  }

  getAttribute(name: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }

  appendChild<T extends MiniElement | MiniTextNode>(node: T): T {
    if (node instanceof MiniElement && node.tagName === '#DOCUMENT-FRAGMENT') {
      for (const child of node.children) {
        this.children.push(child);
      }
      node.children = [];
      return node;
    }
    this.children.push(node);
    return node;
  }

  addEventListener(evt: string, fn: (e?: unknown) => void) {
    if (!this.listeners[evt]) this.listeners[evt] = [];
    this.listeners[evt].push(fn);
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

function createFakeDomContext() {
  const fakeDocument = {
    body: {
      getAttribute: () => null,
      appendChild: () => {},
    },
    createElement: (tag: string) => new MiniElement(tag),
    createTextNode: (text: string) => new MiniTextNode(String(text)),
    createDocumentFragment: () => new MiniElement('#document-fragment'),
    execCommand: () => true,
  };

  const sandbox: Record<string, unknown> = {
    document: fakeDocument,
    window: { location: { protocol: 'https:', search: '', href: 'https://study-tool-amaes.pages.dev/search' } },
    navigator: {},
    URLSearchParams,
    setTimeout,
    clearTimeout,
    console,
  };
  sandbox.globalThis = sandbox;
  return { sandbox, fakeDocument };
}

function loadPortalSearchApi() {
  const { sandbox } = createFakeDomContext();
  const code = fs.readFileSync(SEARCH_JS_PATH, 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'portal/search.js' });
  return sandbox.AMAESPortalSearch as {
    FLAG_CONFLICTED: number;
    FLAG_TRUNCATED: number;
    FLAG_EXCEL_DATE: number;
    tokenize: (text: string) => string[];
    intersectSorted: (a: number[], b: number[]) => number[];
    mergeSortedUnique: (a: number[], b: number[]) => number[];
    createSearchEngine: () => {
      addShard: (shard: unknown) => number;
      search: (q: string, opts?: Record<string, unknown>) => {
        tooShort: boolean;
        totalMatches: number;
        results: Array<{
          id: number;
          tier: string;
          codes: string[];
          q: string;
          a: string;
          xr: string;
          xa: string | string[] | null;
          f: number;
        }>;
      };
      getCourses: () => Record<string, { t: string; p: string; d: string }>;
      getStats: () => {
        totalIndexed: number;
        tierCounts: Record<string, number>;
        loadedTiers: Record<string, boolean>;
      };
    };
    renderResultCard: (doc: unknown, courseMap: unknown, rankIdx: number, isFile: boolean) => MiniElement;
  };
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

describe('portal global search engine (2-pointer inverted index, ranking, XSS safety)', () => {
  it('intersects and merges sorted integer arrays accurately via 2-pointer scan', () => {
    const api = loadPortalSearchApi();
    expect(api.intersectSorted([1, 4, 9, 15, 22], [2, 4, 10, 15, 30])).toEqual([4, 15]);
    expect(api.intersectSorted([1, 2, 3], [4, 5, 6])).toEqual([]);
    expect(api.mergeSortedUnique([1, 4, 9], [2, 4, 10])).toEqual([1, 2, 4, 9, 10]);
  });

  it('enforces minimum query length guard (< 3 chars and < 2 tokens)', () => {
    const api = loadPortalSearchApi();
    const engine = api.createSearchEngine();
    engine.addShard({
      schemaVersion: 1,
      tier: 'verified',
      courses: { CS6205: { t: 'Automata Theory', p: '/courses/cs/automata-cs6205', d: 'cs' } },
      items: [{ c: 'CS6205', q: 'What is a finite automaton?', a: 'State machine' }],
    });

    expect(engine.search('').tooShort).toBe(true);
    expect(engine.search('a').tooShort).toBe(true);
    expect(engine.search('ab').tooShort).toBe(true);
    expect(engine.search('ab').results).toHaveLength(0);

    const valid = engine.search('finite');
    expect(valid.tooShort).toBe(false);
    expect(valid.results).toHaveLength(1);
    expect(valid.results[0].a).toBe('State machine');
  });

  it('ranks Verified > Study Guide > Uncategorized and supports scope + agreeOnly filters', () => {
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

    // Zero <script> or <img> DOM elements created; payload remains inert textContent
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

describe('built portal search shards, manifest, paginated uncategorized page, and SEO wiring', () => {
  it('validates search-manifest.json, all 3 hashed shards, real-corpus query speed, and sitemap/redirects/headers', () => {
    const manifestPath = path.join(PORTAL_DIR, 'data', 'search-manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const searchManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    expect(searchManifest.schemaVersion).toBe(1);
    expect(searchManifest.totals.courses).toBe(134);
    expect(searchManifest.totals.uncategorizedEntries).toBe(7233);

    const api = loadPortalSearchApi();
    const engine = api.createSearchEngine();

    for (const [key, expectedTier] of [
      ['verified', 'verified'],
      ['study_guide', 'study_guide'],
      ['uncategorized', 'uncategorized'],
    ] as const) {
      const meta = searchManifest.shards[key];
      expect(meta).toBeDefined();
      expect(meta.path).toMatch(/^assets\/search-(?:verified|studyguide|uncategorized)\.[a-f0-9]{8}\.json$/);
      const diskPath = path.join(PORTAL_DIR, meta.path);
      expect(fs.existsSync(diskPath)).toBe(true);

      const shard = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
      expect(shard.schemaVersion).toBe(1);
      expect(shard.tier).toBe(expectedTier);
      expect(shard.items).toHaveLength(meta.count);
      if (shard.items.length > 0) {
        expect('choices' in shard.items[0]).toBe(false);
        expect('wrongAnswers' in shard.items[0]).toBe(false);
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
    expect(sitemap).toContain('<loc>https://study-tool-amaes.pages.dev/search</loc>');
    expect(sitemap).toContain('<loc>https://study-tool-amaes.pages.dev/courses/other/uncategorized</loc>');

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
