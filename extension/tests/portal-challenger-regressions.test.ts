import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const EXTENSION_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(EXTENSION_DIR, '..');
const PORTAL_DIR = path.join(REPO_ROOT, 'portal');

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function parseColor(raw: string): [number, number, number] {
  const s = raw.trim();
  if (s.startsWith('#')) return hexToRgb(s);
  const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) throw new Error(`Unsupported color format: ${raw}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function relLuminance([r, g, b]: [number, number, number]): number {
  const lin = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relLuminance(parseColor(fg));
  const l2 = relLuminance(parseColor(bg));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

interface CssRuleMatch {
  selectors: string[];
  body: string;
  media: string | null;
  order: number;
}

function parseCssRules(css: string): CssRuleMatch[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRuleMatch[] = [];
  let order = 0;

  function scanBlock(src: string, media: string | null) {
    let i = 0;
    while (i < src.length) {
      while (i < src.length && /\s/.test(src[i])) i += 1;
      if (i >= src.length) break;
      const openIdx = src.indexOf('{', i);
      if (openIdx === -1) break;
      const header = src.slice(i, openIdx).trim();
      let depth = 1;
      let j = openIdx + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === '{') depth += 1;
        else if (src[j] === '}') depth -= 1;
        j += 1;
      }
      const body = src.slice(openIdx + 1, j - 1);
      if (header.startsWith('@media')) {
        scanBlock(body, header);
      } else if (!header.startsWith('@')) {
        rules.push({
          selectors: header
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          body,
          media,
          order: order++,
        });
      }
      i = j;
    }
  }

  scanBlock(clean, null);
  return rules;
}

function selectorSpecificity(sel: string): [number, number, number] {
  const noPseudoEl = sel.replace(/::[a-zA-Z0-9_-]+/g, '');
  const ids = (noPseudoEl.match(/#[a-zA-Z0-9_-]+/g) || []).length;
  const classesAttrs =
    (noPseudoEl.match(/\.[a-zA-Z0-9_-]+/g) || []).length +
    (noPseudoEl.match(/\[[^\]]+\]/g) || []).length +
    (noPseudoEl.match(/:[a-zA-Z0-9_-]+/g) || []).length;
  const tags = (noPseudoEl.replace(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\]|:[a-zA-Z0-9_-]+/g, '').match(/\b[a-zA-Z][a-zA-Z0-9-]*\b/g) || []).length;
  return [ids, classesAttrs, tags];
}

function compareSpec(a: [number, number, number], b: [number, number, number]): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

function mediaMatchesWidth(media: string | null, width: number): boolean {
  if (!media) return true;
  if (/prefers-reduced-motion|forced-colors|print/i.test(media)) return false;
  const maxMatch = media.match(/max-width\s*:\s*(\d+)px/i);
  if (maxMatch && width > Number(maxMatch[1])) return false;
  const minMatch = media.match(/min-width\s*:\s*(\d+)px/i);
  if (minMatch && width < Number(minMatch[1])) return false;
  return true;
}

function extractProp(body: string, prop: string): string | null {
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;!}]+)`, 'i');
  const m = body.match(re);
  return m ? m[1].trim() : null;
}

describe('Portal Gate 2 Challenger regressions', () => {
  it('moves keyboard focus to #main-content when clicking .skip-to-content on pages loading site.js', () => {
    const siteJs = fs.readFileSync(path.join(PORTAL_DIR, 'site.js'), 'utf8');

    const listeners = new Map<string, Array<(ev: any) => void>>();
    const makeEl = (tag: string, id = '', cls = '') => {
      const attrs = new Map<string, string>();
      if (id) attrs.set('id', id);
      const el: Record<string, any> = {
        tagName: tag.toUpperCase(),
        id,
        className: cls,
        hidden: false,
        style: {},
        scrollIntoViewCalls: 0,
        classList: {
          add: () => {},
          remove: () => {},
          toggle: () => false,
          contains: (c: string) => cls.split(/\s+/).includes(c),
        },
        setAttribute: (k: string, v: string) => attrs.set(k, String(v)),
        getAttribute: (k: string) => (attrs.has(k) ? attrs.get(k)! : null),
        hasAttribute: (k: string) => attrs.has(k),
        removeAttribute: (k: string) => attrs.delete(k),
        addEventListener: (type: string, fn: (ev: any) => void) => {
          const list = listeners.get(`${id || cls}:${type}`) || [];
          list.push(fn);
          listeners.set(`${id || cls}:${type}`, list);
        },
        removeEventListener: () => {},
        querySelector: () => null,
        querySelectorAll: () => [],
        contains: () => false,
        scrollIntoView: () => {
          el.scrollIntoViewCalls += 1;
        },
        focus: () => {
          doc.activeElement = el;
        },
      };
      return el;
    };

    const skipLink = makeEl('a', '', 'skip-to-content');
    skipLink.setAttribute('href', '#main-content');
    const mainEl = makeEl('main', 'main-content', '');
    mainEl.setAttribute('tabindex', '-1');

    const doc: Record<string, any> = {
      activeElement: skipLink,
      documentElement: {
        setAttribute: () => {},
        removeAttribute: () => {},
        getAttribute: () => null,
        style: {},
      },
      body: {
        children: [skipLink, mainEl],
        getAttribute: () => 'home',
        classList: { add: () => {}, remove: () => {} },
        insertBefore: () => {},
        appendChild: () => {},
      },
      querySelector: (sel: string) => {
        if (sel === '#main-content') return mainEl;
        if (sel === 'main') return mainEl;
        if (sel === '.skip-to-content') return skipLink;
        return null;
      },
      querySelectorAll: (sel: string) => {
        if (sel === 'a[href^="#"]') return [skipLink];
        return [];
      },
      getElementById: (id: string) => (id === 'main-content' ? mainEl : null),
      createElement: (tag: string) => makeEl(tag),
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    const sandbox: Record<string, any> = {
      URL,
      URLSearchParams,
      console,
      setTimeout: () => 1,
      clearTimeout: () => {},
      requestAnimationFrame: () => 1,
      localStorage: { getItem: () => null, setItem: () => {} },
      sessionStorage: { getItem: () => null, setItem: () => {} },
      navigator: { userAgent: 'Mozilla/5.0' },
      fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
      AbortController: typeof AbortController !== 'undefined' ? AbortController : undefined,
      window: {
        innerWidth: 1280,
        location: { protocol: 'https:', hostname: 'localhost', href: 'https://localhost/', search: '', pathname: '/' },
        matchMedia: () => ({ matches: false, addEventListener: () => {} }),
        addEventListener: () => {},
      },
      document: doc,
    };
    sandbox.window.document = doc;
    sandbox.globalThis = sandbox;

    vm.runInNewContext(siteJs, sandbox, { filename: 'portal/site.js' });

    let defaultPrevented = false;
    const clickHandlers = listeners.get('skip-to-content:click') || [];
    for (const fn of clickHandlers) {
      fn.call(skipLink, {
        preventDefault: () => {
          defaultPrevented = true;
        },
      });
    }

    // Either native hash navigation is preserved (not prevented) or site.js explicitly focuses #main-content
    if (defaultPrevented) {
      expect(doc.activeElement, '.skip-to-content click prevented default without focusing #main-content').toBe(mainEl);
    }
  });

  it('meets WCAG AA >= 4.5:1 contrast for changelog .cl-tag badges in light theme', () => {
    const css = fs.readFileSync(path.join(PORTAL_DIR, 'site.css'), 'utf8');
    const rules = parseCssRules(css);

    const lightPanelRule = rules.find(
      (r) => !r.media && r.selectors.includes(':root[data-theme="light"]') && extractProp(r.body, '--panel')
    );
    const lightPanelBg = extractProp(lightPanelRule?.body || '', '--panel') || '#ffffff';

    for (const variant of ['is-added', 'is-changed', 'is-fixed', 'is-removed']) {
      let resolvedColor: string | null = null;
      let winningSpec: [number, number, number] = [0, 0, 0];
      let winningOrder = -1;

      for (const rule of rules) {
        if (rule.media) continue;
        for (const sel of rule.selectors) {
          const matchesLight =
            sel === `.cl-tag.${variant}` ||
            sel === `:root[data-theme="light"] .cl-tag.${variant}` ||
            sel === `[data-theme="light"] .cl-tag.${variant}` ||
            sel === `html[data-theme="light"] .cl-tag.${variant}`;
          if (!matchesLight) continue;
          const color = extractProp(rule.body, 'color');
          if (!color) continue;
          const spec = selectorSpecificity(sel);
          if (compareSpec(spec, winningSpec) > 0 || (compareSpec(spec, winningSpec) === 0 && rule.order > winningOrder)) {
            winningSpec = spec;
            winningOrder = rule.order;
            resolvedColor = color;
          }
        }
      }

      expect(resolvedColor, `Missing color for light-mode .cl-tag.${variant}`).toBeTruthy();
      const ratio = contrastRatio(resolvedColor!, lightPanelBg);
      expect(
        ratio,
        `Light-mode .cl-tag.${variant} (${resolvedColor} on ${lightPanelBg}) contrast ${ratio.toFixed(2)}:1 < 4.5:1`
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('preserves >= 44px mobile (375px) touch target height on .hero-pulse-tab, .qa-filter-group .qa-filter-pill, and .shs-quick-chip', () => {
    const css = fs.readFileSync(path.join(PORTAL_DIR, 'site.css'), 'utf8');
    const rules = parseCssRules(css);

    function winningMinHeightAt375(matchingSelectors: string[]): number {
      let val = 0;
      let winningSpec: [number, number, number] = [0, 0, 0];
      let winningOrder = -1;

      for (const rule of rules) {
        if (!mediaMatchesWidth(rule.media, 375)) continue;
        for (const sel of rule.selectors) {
          if (!matchingSelectors.includes(sel)) continue;
          const mh = extractProp(rule.body, 'min-height');
          if (!mh || !mh.endsWith('px')) continue;
          const px = Number.parseFloat(mh);
          const spec = selectorSpecificity(sel);
          if (compareSpec(spec, winningSpec) > 0 || (compareSpec(spec, winningSpec) === 0 && rule.order > winningOrder)) {
            winningSpec = spec;
            winningOrder = rule.order;
            val = px;
          }
        }
      }
      return val;
    }

    expect(
      winningMinHeightAt375(['.hero-pulse-tab']),
      '.hero-pulse-tab mobile min-height overridden below 44px'
    ).toBeGreaterThanOrEqual(44);

    expect(
      winningMinHeightAt375(['.qa-filter-pill', '.qa-filter-bar .qa-filter-pill', '.qa-filter-group .qa-filter-pill']),
      '.qa-filter-group .qa-filter-pill mobile min-height overridden below 44px'
    ).toBeGreaterThanOrEqual(44);

    expect(
      winningMinHeightAt375(['.shs-quick-chip']),
      '.shs-quick-chip missing >= 44px mobile min-height'
    ).toBeGreaterThanOrEqual(44);
  });
});
