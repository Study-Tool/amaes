import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const EXTENSION_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(EXTENSION_DIR, '..');
const PORTAL_DIR = path.join(REPO_ROOT, 'portal');
const SITE_BASE = 'https://study-tool-amaes.pages.dev';

const GENERIC_EMOJI_RE = /[\u{2600}-\u{27BF}\u{1F300}-\u{1FAFF}]/u;
const PLACEHOLDER_RE = /(?:(?<!you@)example\.com|\bTODO\b|lorem\s+ipsum)/i;

const THEME_INIT_BODY =
  `(function(){try{var t=localStorage.getItem('amaes_portal_theme');if(t!=='light'&&t!=='dark'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';}if(t==='light'){document.documentElement.setAttribute('data-theme','light');document.documentElement.style.colorScheme='light';}else{document.documentElement.removeAttribute('data-theme');document.documentElement.style.colorScheme='dark';}}catch(_){document.documentElement.style.colorScheme='dark';}}());`;

const THEME_SCRIPT_HASH =
  'sha256-' + crypto.createHash('sha256').update(THEME_INIT_BODY, 'utf8').digest('base64');
const EXPECTED_THEME_HASH = 'sha256-tO3/g4Ugar2B2McFCpeoPIhromSJj4Nw0vZDXeFJFn4=';
const EXPECTED_404_HASH = 'sha256-MGNNrH8K6UYxKQLXyWGlHVxAacuXxrVu5KdM3c52WDM=';

interface ParsedTag {
  name: string;
  attrs: Record<string, string>;
  selfClosing: boolean;
  index: number;
}

interface HeaderBlock {
  path: string;
  rules: Array<{ key: string; value: string; isUnset: boolean }>;
}

function parseHeadersFile(raw: string): HeaderBlock[] {
  const blocks: HeaderBlock[] = [];
  let current: HeaderBlock | null = null;

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!/^\s/.test(rawLine)) {
      current = { path: trimmed, rules: [] };
      blocks.push(current);
      continue;
    }
    if (!current) continue;
    if (trimmed.startsWith('!')) {
      current.rules.push({
        key: trimmed.slice(1).trim().toLowerCase(),
        value: '',
        isUnset: true,
      });
      continue;
    }
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;
    current.rules.push({
      key: trimmed.slice(0, colonIdx).trim().toLowerCase(),
      value: trimmed.slice(colonIdx + 1).trim(),
      isUnset: false,
    });
  }

  return blocks;
}

function getHeaderRuleValues(block: HeaderBlock, key: string): string[] {
  const target = key.toLowerCase();
  return block.rules.filter((r) => !r.isUnset && r.key === target).map((r) => r.value);
}

function getCspDirective(csp: string, directive: string): string {
  const parts = csp.split(';').map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const spaceIdx = part.search(/\s/);
    const name = (spaceIdx === -1 ? part : part.slice(0, spaceIdx)).toLowerCase();
    if (name === directive.toLowerCase()) {
      return spaceIdx === -1 ? '' : part.slice(spaceIdx + 1).trim();
    }
  }
  return '';
}

function parseAttributes(attrSource: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([:@a-zA-Z0-9_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(attrSource)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = val;
  }
  return attrs;
}

function stripNonMarkup(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
}

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

interface HtmlAudit {
  htmlLang: string | null;
  hasViewport: boolean;
  title: string;
  description: string | null;
  robots: string | null;
  canonical: string | null;
  metaProps: Record<string, string>;
  metaNames: Record<string, string>;
  inlineScripts: Array<{ type: string; body: string; sha256: string }>;
  externalScripts: string[];
  jsonLdBlocks: unknown[];
  firstBodyElement: ParsedTag | null;
  mainElements: ParsedTag[];
  hasHeader: boolean;
  hasFooter: boolean;
  headings: number[];
  unlabeledControls: ParsedTag[];
  badExternalAnchors: ParsedTag[];
  combinedAlertPoliteElements: ParsedTag[];
  inlineStyleTags: ParsedTag[];
  allTags: ParsedTag[];
}

function auditHtmlDocument(html: string): HtmlAudit {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, '');

  const inlineScripts: Array<{ type: string; body: string; sha256: string }> = [];
  const externalScripts: string[] = [];
  const jsonLdBlocks: unknown[] = [];

  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = scriptRe.exec(withoutComments)) !== null) {
    const attrs = parseAttributes(scriptMatch[1] || '');
    const body = scriptMatch[2] || '';
    if (Object.prototype.hasOwnProperty.call(attrs, 'src')) {
      externalScripts.push(attrs.src);
      continue;
    }
    const type = (attrs.type || '').toLowerCase();
    if (type === 'application/ld+json') {
      jsonLdBlocks.push(JSON.parse(body));
      continue;
    }
    const sha256 = 'sha256-' + crypto.createHash('sha256').update(body, 'utf8').digest('base64');
    inlineScripts.push({ type, body, sha256 });
  }

  const titleMatch = withoutComments.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';

  const markupOnly = stripNonMarkup(html);
  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^<>]*?)?)\s*(\/?)>/g;

  let htmlLang: string | null = null;
  let hasViewport = false;
  let description: string | null = null;
  let robots: string | null = null;
  let canonical: string | null = null;
  const metaProps: Record<string, string> = {};
  const metaNames: Record<string, string> = {};

  let inBody = false;
  let firstBodyElement: ParsedTag | null = null;
  const mainElements: ParsedTag[] = [];
  let hasHeader = false;
  let hasFooter = false;
  const headings: number[] = [];

  const labelForIds = new Set<string>();
  const formControls: Array<{ tag: ParsedTag; insideLabel: boolean; insideHiddenOrInert: boolean }> = [];
  const openStack: Array<{ name: string; isLabel: boolean; isHiddenOrInert: boolean }> = [];

  const badExternalAnchors: ParsedTag[] = [];
  const combinedAlertPoliteElements: ParsedTag[] = [];
  const inlineStyleTags: ParsedTag[] = [];
  const allTags: ParsedTag[] = [];

  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = tagRe.exec(markupOnly)) !== null) {
    const raw = tagMatch[0];
    const name = tagMatch[1].toLowerCase();
    const isClose = raw.startsWith('</');

    if (isClose) {
      if (name === 'body') inBody = false;
      for (let i = openStack.length - 1; i >= 0; i -= 1) {
        if (openStack[i].name === name) {
          openStack.splice(i);
          break;
        }
      }
      continue;
    }

    const attrs = parseAttributes(tagMatch[2] || '');
    const selfClosing = tagMatch[3] === '/' || VOID_TAGS.has(name);
    const parsed: ParsedTag = { name, attrs, selfClosing, index: tagMatch.index };
    allTags.push(parsed);

    if (name === 'html') {
      htmlLang = attrs.lang ?? null;
    } else if (name === 'meta') {
      const metaName = (attrs.name || '').toLowerCase();
      const metaProp = (attrs.property || '').toLowerCase();
      const content = attrs.content ?? '';
      if (metaName) metaNames[metaName] = content;
      if (metaProp) metaProps[metaProp] = content;
      if (metaName === 'viewport' && content.includes('width=device-width')) hasViewport = true;
      if (metaName === 'description') description = content;
      if (metaName === 'robots') robots = content;
    } else if (name === 'link') {
      const relTokens = (attrs.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
      if (relTokens.includes('canonical') && attrs.href) {
        canonical = attrs.href;
      }
    }

    if (inBody && !firstBodyElement) {
      firstBodyElement = parsed;
    }
    if (name === 'body') inBody = true;
    if (name === 'main') mainElements.push(parsed);
    if (name === 'header') hasHeader = true;
    if (name === 'footer') hasFooter = true;
    if (/^h[1-6]$/.test(name)) headings.push(Number(name[1]));

    if (name === 'label' && attrs.for) {
      labelForIds.add(attrs.for);
    }

    if (Object.prototype.hasOwnProperty.call(attrs, 'style')) {
      inlineStyleTags.push(parsed);
    }

    const roleTokens = (attrs.role || '').toLowerCase().split(/\s+/).filter(Boolean);
    const ariaLive = (attrs['aria-live'] || '').toLowerCase();
    if (roleTokens.includes('alert') && ariaLive === 'polite') {
      combinedAlertPoliteElements.push(parsed);
    }

    if (name === 'a' && (attrs.target || '').toLowerCase() === '_blank') {
      const relTokens = (attrs.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
      if (!relTokens.includes('noopener') || !relTokens.includes('noreferrer')) {
        badExternalAnchors.push(parsed);
      }
    }

    const insideLabel = openStack.some((entry) => entry.isLabel);
    const selfHiddenOrInert =
      Object.prototype.hasOwnProperty.call(attrs, 'inert') ||
      (attrs['aria-hidden'] || '').toLowerCase() === 'true';
    const insideHiddenOrInert =
      selfHiddenOrInert || openStack.some((entry) => entry.isHiddenOrInert);

    if (name === 'input' || name === 'select' || name === 'textarea') {
      const inputType = (attrs.type || '').toLowerCase();
      if (name !== 'input' || inputType !== 'hidden') {
        formControls.push({ tag: parsed, insideLabel, insideHiddenOrInert });
      }
    }

    if (!selfClosing) {
      openStack.push({
        name,
        isLabel: name === 'label',
        isHiddenOrInert: insideHiddenOrInert,
      });
    }
  }

  const unlabeledControls: ParsedTag[] = [];
  for (const ctrl of formControls) {
    if (ctrl.insideHiddenOrInert) continue;
    const id = ctrl.tag.attrs.id || '';
    const hasForLabel = Boolean(id && labelForIds.has(id));
    if (!ctrl.insideLabel && !hasForLabel) {
      unlabeledControls.push(ctrl.tag);
    }
  }

  return {
    htmlLang,
    hasViewport,
    title,
    description,
    robots,
    canonical,
    metaProps,
    metaNames,
    inlineScripts,
    externalScripts,
    jsonLdBlocks,
    firstBodyElement,
    mainElements,
    hasHeader,
    hasFooter,
    headings,
    unlabeledControls,
    badExternalAnchors,
    combinedAlertPoliteElements,
    inlineStyleTags,
    allTags,
  };
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractCssRuleBodies(css: string, selectorMatcher: (selector: string) => boolean): string[] {
  const clean = stripCssComments(css);
  const bodies: string[] = [];
  let i = 0;
  while (i < clean.length) {
    const braceOpen = clean.indexOf('{', i);
    if (braceOpen === -1) break;
    const selector = clean.slice(i, braceOpen).trim();
    let depth = 1;
    let j = braceOpen + 1;
    while (j < clean.length && depth > 0) {
      if (clean[j] === '{') depth += 1;
      else if (clean[j] === '}') depth -= 1;
      j += 1;
    }
    const body = clean.slice(braceOpen + 1, j - 1);
    if (selector.startsWith('@')) {
      bodies.push(...extractCssRuleBodies(body, selectorMatcher));
    } else if (selectorMatcher(selector)) {
      bodies.push(body);
    }
    i = j;
  }
  return bodies;
}

function parseCustomProps(bodies: string[]): Record<string, string> {
  const props: Record<string, string> = {};
  for (const body of bodies) {
    const declRe = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;]+);/g;
    let m: RegExpExecArray | null;
    while ((m = declRe.exec(body)) !== null) {
      props[m[1]] = m[2].trim();
    }
  }
  return props;
}

function resolveCssToken(tokens: Record<string, string>, name: string, seen = new Set<string>()): string {
  if (seen.has(name)) return '';
  seen.add(name);
  const val = tokens[name];
  if (!val) return '';
  const varMatch = val.match(/^var\(\s*(--[a-zA-Z0-9_-]+)\s*\)$/);
  if (varMatch) return resolveCssToken(tokens, varMatch[1], seen);
  return val;
}

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(raw: string): RgbaColor {
  const val = raw.trim().toLowerCase();
  if (val.startsWith('#')) {
    const hex = val.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: 1,
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
  }
  const rgbMatch = val.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (rgbMatch) {
    return {
      r: Number(rgbMatch[1]),
      g: Number(rgbMatch[2]),
      b: Number(rgbMatch[3]),
      a: rgbMatch[4] === undefined ? 1 : Number(rgbMatch[4]),
    };
  }
  throw new Error(`Unsupported color syntax in contrast audit: ${raw}`);
}

function blendOver(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  if (fg.a >= 1) return fg;
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relativeLuminance(c: RgbaColor): number {
  const chan = [c.r, c.g, c.b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
}

function contrastRatio(fgRaw: string, bgRaw: string): number {
  const bg = parseColor(bgRaw);
  const fg = blendOver(parseColor(fgRaw), bg);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('portal web production standards', () => {
  describe('1. Foundation: _headers, robots.txt, sitemap.xml, site.webmanifest, sw.js', () => {
    it('enforces CSP hashes, HSTS, form-action, strict /mod & /404 caching, and ordered /assets/* rules in _headers', () => {
      expect(THEME_SCRIPT_HASH).toBe(EXPECTED_THEME_HASH);

      const rawHeaders = fs.readFileSync(path.join(PORTAL_DIR, '_headers'), 'utf8');
      const blocks = parseHeadersFile(rawHeaders);
      const byPath = new Map(blocks.map((b) => [b.path, b]));

      expect(byPath.has('/:403')).toBe(false);
      expect(byPath.has('/:500')).toBe(false);

      const globalBlock = byPath.get('/*');
      expect(globalBlock).toBeDefined();
      expect(globalBlock!.rules.some((r) => r.key === 'cache-control')).toBe(false);
      expect(globalBlock!.rules.some((r) => r.key === 'referrer-policy')).toBe(false);

      const hsts = getHeaderRuleValues(globalBlock!, 'strict-transport-security')[0] || '';
      expect(hsts).toContain('max-age=31536000');
      expect(hsts).toContain('includeSubDomains');
      expect(getHeaderRuleValues(globalBlock!, 'x-frame-options')[0]).toBe('DENY');
      expect(getHeaderRuleValues(globalBlock!, 'x-content-type-options')[0]).toBe('nosniff');
      expect(getHeaderRuleValues(globalBlock!, 'permissions-policy')[0]).toBeTruthy();

      const globalCsp = getHeaderRuleValues(globalBlock!, 'content-security-policy')[0] || '';
      expect(getCspDirective(globalCsp, 'form-action')).toBe("'self'");
      expect(getCspDirective(globalCsp, 'frame-ancestors')).toBe("'none'");
      expect(getCspDirective(globalCsp, 'frame-src')).toContain('https:');
      expect(getCspDirective(globalCsp, 'connect-src')).toContain('https://api.klipy.com');

      const globalScriptSrc = getCspDirective(globalCsp, 'script-src');
      expect(globalScriptSrc).not.toContain("'unsafe-inline'");
      expect(globalScriptSrc).toContain(`'${EXPECTED_THEME_HASH}'`);
      expect(globalScriptSrc).toContain(`'${EXPECTED_404_HASH}'`);

      for (const modPath of ['/mod', '/mod.html']) {
        const modBlock = byPath.get(modPath);
        expect(modBlock, `Missing ${modPath} block in _headers`).toBeDefined();
        expect(getHeaderRuleValues(modBlock!, 'cache-control')[0]).toBe('private, no-store');
        expect(getHeaderRuleValues(modBlock!, 'referrer-policy')[0]).toBe('no-referrer');
        expect(getHeaderRuleValues(modBlock!, 'x-robots-tag')[0]).toBe('noindex, nofollow, noarchive');

        const modCsp = getHeaderRuleValues(modBlock!, 'content-security-policy')[0] || '';
        expect(getCspDirective(modCsp, 'form-action')).toBe("'self'");
        expect(getCspDirective(modCsp, 'frame-ancestors')).toBe("'none'");
        expect(getCspDirective(modCsp, 'frame-src')).toBe("'self'");
        const modScriptSrc = getCspDirective(modCsp, 'script-src');
        expect(modScriptSrc).not.toContain("'unsafe-inline'");
        expect(modScriptSrc).toContain(`'${EXPECTED_THEME_HASH}'`);
        expect(modScriptSrc).not.toContain(`'${EXPECTED_404_HASH}'`);
      }

      for (const errPath of ['/404', '/404.html']) {
        const errBlock = byPath.get(errPath);
        expect(errBlock, `Missing ${errPath} block in _headers`).toBeDefined();
        expect(getHeaderRuleValues(errBlock!, 'cache-control')[0]).toBe('private, no-store');
        expect(getHeaderRuleValues(errBlock!, 'referrer-policy')[0]).toBe('strict-origin-when-cross-origin');
        expect(getHeaderRuleValues(errBlock!, 'x-robots-tag')[0]).toBe('noindex, nofollow');
      }

      const publicHtmlBlocks = [
        '/',
        '/index.html',
        '/install',
        '/install.html',
        '/dashboard',
        '/dashboard.html',
        '/search',
        '/search.html',
        '/community',
        '/community.html',
        '/about',
        '/about.html',
        '/changelog',
        '/changelog.html',
        '/privacy',
        '/privacy.html',
        '/terms',
        '/terms.html',
        '/courses/',
        '/courses/*',
        '/programs/',
        '/programs/*',
      ];
      for (const routePath of publicHtmlBlocks) {
        const block = byPath.get(routePath);
        expect(block, `Missing public cache/referrer block for ${routePath}`).toBeDefined();
        expect(getHeaderRuleValues(block!, 'cache-control')[0]).toBe('no-cache, must-revalidate');
        expect(getHeaderRuleValues(block!, 'referrer-policy')[0]).toBe('strict-origin-when-cross-origin');
      }

      for (const metaPath of ['/robots.txt', '/sitemap.xml', '/updates.json', '/googlea1e2dd8f7c5786b4.html']) {
        const block = byPath.get(metaPath);
        expect(block, `Missing metadata cache block for ${metaPath}`).toBeDefined();
        expect(getHeaderRuleValues(block!, 'cache-control')[0]).toBe('no-cache, must-revalidate');
      }

      const assetsIdx = blocks.findIndex((b) => b.path === '/assets/*');
      expect(assetsIdx).toBeGreaterThan(-1);
      for (const hashedAssetPath of [
        '/assets/site.*.css',
        '/assets/site.*.js',
        '/assets/changelog.*.js',
        '/assets/search-*.json',
        '/assets/search.*.js',
      ]) {
        const idx = blocks.findIndex((b) => b.path === hashedAssetPath);
        expect(idx, `Missing immutable block for ${hashedAssetPath}`).toBeGreaterThan(assetsIdx);
        expect(getHeaderRuleValues(blocks[idx], 'cache-control')[0]).toBe(
          'public, max-age=31536000, immutable'
        );
      }
    });

    it('declares 192x192 and 512x512 PNG icons on disk in site.webmanifest', () => {
      const manifest = JSON.parse(fs.readFileSync(path.join(PORTAL_DIR, 'site.webmanifest'), 'utf8'));
      const icons: Array<{ src: string; sizes: string; type?: string }> = manifest.icons || [];

      for (const size of ['192x192', '512x512']) {
        const entry = icons.find((icon) => icon.sizes === size && icon.type === 'image/png');
        expect(entry, `Missing ${size} PNG icon in site.webmanifest`).toBeDefined();
        const rel = entry!.src.replace(/^\//, '');
        const fullPath = path.join(PORTAL_DIR, rel);
        expect(fs.existsSync(fullPath), `Icon file missing on disk: ${rel}`).toBe(true);
        expect(fs.statSync(fullPath).size).toBeGreaterThan(100);
      }
    });

    it('keeps robots.txt, sitemap.xml, sw.js, and Google site verification compliant', () => {
      const robots = fs.readFileSync(path.join(PORTAL_DIR, 'robots.txt'), 'utf8');
      expect(robots).toContain(`Sitemap: ${SITE_BASE}/sitemap.xml`);
      expect(robots).toContain('Disallow: /mod');
      expect(robots).toContain('Disallow: /404');

      const sitemap = fs.readFileSync(path.join(PORTAL_DIR, 'sitemap.xml'), 'utf8');
      const locs = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
      for (const expectedRoute of [
        `${SITE_BASE}/`,
        `${SITE_BASE}/install`,
        `${SITE_BASE}/dashboard`,
        `${SITE_BASE}/community`,
        `${SITE_BASE}/about`,
        `${SITE_BASE}/changelog`,
        `${SITE_BASE}/privacy`,
        `${SITE_BASE}/terms`,
        `${SITE_BASE}/courses/`,
        `${SITE_BASE}/programs/`,
        `${SITE_BASE}/programs/senior-high-school`,
      ]) {
        expect(locs, `Missing ${expectedRoute} in sitemap.xml`).toContain(expectedRoute);
      }
      for (const excluded of [`${SITE_BASE}/search`, `${SITE_BASE}/404`, `${SITE_BASE}/mod`]) {
        expect(locs, `Excluded route present in sitemap.xml: ${excluded}`).not.toContain(excluded);
      }

      const sw = fs.readFileSync(path.join(PORTAL_DIR, 'sw.js'), 'utf8');
      expect(sw).toContain('changelog');
      expect(sw).toContain('/404');
      expect(sw).toMatch(/res\.status\s*===\s*200/);

      const gsc = fs.readFileSync(path.join(PORTAL_DIR, 'googlea1e2dd8f7c5786b4.html'), 'utf8').trim();
      expect(gsc).toBe('google-site-verification: googlea1e2dd8f7c5786b4.html');
    });
  });

  describe('2. Per-Route HTML & WCAG 2.2 Structure Audit', () => {
    interface RouteCase {
      relPath: string;
      kind: 'public-root' | 'search' | 'mod' | '404' | 'generated-dir' | 'generated-course';
      canonicalPath: string | null;
      expectedRobots: string;
      requireJsonLd: boolean;
      isQuizPayloadBearing?: boolean;
    }

    const programFiles = fs
      .readdirSync(path.join(PORTAL_DIR, 'programs'))
      .filter((f) => f.endsWith('.html'))
      .sort();

    const sampledCourseFiles: string[] = [];
    for (const dept of ['it', 'cs', 'ge', 'math', 'other']) {
      const deptDir = path.join(PORTAL_DIR, 'courses', dept);
      if (!fs.existsSync(deptDir)) continue;
      const files = fs
        .readdirSync(deptDir)
        .filter((f) => f.endsWith('.html') && f !== 'uncategorized.html')
        .sort()
        .slice(0, 2);
      for (const file of files) {
        sampledCourseFiles.push(`courses/${dept}/${file}`);
      }
    }

    const routeCases: RouteCase[] = [
      { relPath: 'index.html', kind: 'public-root', canonicalPath: '/', expectedRobots: 'index, follow', requireJsonLd: true },
      { relPath: 'install.html', kind: 'public-root', canonicalPath: '/install', expectedRobots: 'index, follow', requireJsonLd: true },
      { relPath: 'dashboard.html', kind: 'public-root', canonicalPath: '/dashboard', expectedRobots: 'index, follow', requireJsonLd: true },
      { relPath: 'search.html', kind: 'search', canonicalPath: '/search', expectedRobots: 'noindex, follow', requireJsonLd: true },
      { relPath: 'community.html', kind: 'public-root', canonicalPath: '/community', expectedRobots: 'index, follow', requireJsonLd: true },
      { relPath: 'about.html', kind: 'public-root', canonicalPath: '/about', expectedRobots: 'index, follow', requireJsonLd: true },
      { relPath: 'changelog.html', kind: 'public-root', canonicalPath: '/changelog', expectedRobots: 'index, follow', requireJsonLd: true },
      { relPath: 'privacy.html', kind: 'public-root', canonicalPath: '/privacy', expectedRobots: 'index, follow', requireJsonLd: true },
      { relPath: 'terms.html', kind: 'public-root', canonicalPath: '/terms', expectedRobots: 'index, follow', requireJsonLd: true },
      { relPath: 'mod.html', kind: 'mod', canonicalPath: null, expectedRobots: 'noindex, nofollow, noarchive', requireJsonLd: false },
      { relPath: '404.html', kind: '404', canonicalPath: null, expectedRobots: 'noindex, nofollow', requireJsonLd: false },
      { relPath: 'courses/index.html', kind: 'generated-dir', canonicalPath: '/courses/', expectedRobots: 'index, follow', requireJsonLd: true },
      ...programFiles.map((file): RouteCase => {
        const slug = file === 'index.html' ? '/programs/' : `/programs/${file.replace(/\.html$/, '')}`;
        return {
          relPath: `programs/${file}`,
          kind: 'generated-dir',
          canonicalPath: slug,
          expectedRobots: 'index, follow',
          requireJsonLd: true,
        };
      }),
      {
        relPath: 'courses/other/uncategorized.html',
        kind: 'generated-course',
        canonicalPath: '/courses/other/uncategorized',
        expectedRobots: 'index, follow',
        requireJsonLd: true,
        isQuizPayloadBearing: true,
      },
      {
        relPath: 'courses/other/uncategorized/page/2.html',
        kind: 'generated-course',
        canonicalPath: '/courses/other/uncategorized/page/2',
        expectedRobots: 'index, follow',
        requireJsonLd: true,
        isQuizPayloadBearing: true,
      },
      ...sampledCourseFiles.map((relPath): RouteCase => ({
        relPath,
        kind: 'generated-course',
        canonicalPath: `/${relPath.replace(/\.html$/, '')}`,
        expectedRobots: 'index, follow',
        requireJsonLd: true,
        isQuizPayloadBearing: true,
      })),
    ];

    it.each(routeCases)('audits $relPath for SEO, CSP hashes, landmarks, labels, and WCAG structure', (routeCase) => {
      const fullPath = path.join(PORTAL_DIR, routeCase.relPath);
      expect(fs.existsSync(fullPath), `Route file missing: ${routeCase.relPath}`).toBe(true);
      const html = fs.readFileSync(fullPath, 'utf8');
      const audit = auditHtmlDocument(html);

      // Zero generic emojis and zero placeholder leaks
      expect(GENERIC_EMOJI_RE.test(html), `Generic emoji in ${routeCase.relPath}`).toBe(false);
      const chromeText = routeCase.isQuizPayloadBearing
        ? html.replace(/<article\b[^>]*\bclass="qa-card"[^>]*>[\s\S]*?<\/article>/gi, '')
        : html;
      expect(PLACEHOLDER_RE.test(chromeText), `Placeholder text in ${routeCase.relPath}`).toBe(false);

      // Core <head> metadata
      expect(audit.htmlLang).toBe('en');
      expect(audit.hasViewport).toBe(true);
      expect(audit.title.length).toBeGreaterThan(10);
      expect(audit.description).toBeTruthy();

      if (routeCase.kind === '404' || routeCase.kind === 'mod') {
        expect(audit.description!.length).toBeGreaterThanOrEqual(40);
        expect(audit.description!.length).toBeLessThanOrEqual(165);
      } else {
        expect(
          audit.description!.length,
          `${routeCase.relPath} meta description length (${audit.description!.length}): ${audit.description}`
        ).toBeGreaterThanOrEqual(120);
        expect(
          audit.description!.length,
          `${routeCase.relPath} meta description length (${audit.description!.length}): ${audit.description}`
        ).toBeLessThanOrEqual(155);
      }

      // Exact pre-paint theme script & CSP-authorized inline scripts only
      expect(audit.inlineScripts.some((s) => s.sha256 === EXPECTED_THEME_HASH)).toBe(true);
      const allowedInlineHashes = new Set([EXPECTED_THEME_HASH]);
      if (routeCase.kind === '404') allowedInlineHashes.add(EXPECTED_404_HASH);
      for (const inlineScript of audit.inlineScripts) {
        expect(
          allowedInlineHashes.has(inlineScript.sha256),
          `Unauthorized inline script in ${routeCase.relPath}: ${inlineScript.sha256}`
        ).toBe(true);
      }

      // Robots & canonical hygiene
      expect(audit.robots).toBe(routeCase.expectedRobots);
      if (routeCase.canonicalPath === null) {
        expect(audit.canonical).toBeNull();
      } else {
        expect(audit.canonical).toBe(`${SITE_BASE}${routeCase.canonicalPath}`);
      }

      // Social tags & JSON-LD on public routes (and search)
      if (routeCase.kind !== '404' && routeCase.kind !== 'mod') {
        for (const ogKey of ['og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt', 'og:locale']) {
          expect(audit.metaProps[ogKey], `Missing ${ogKey} on ${routeCase.relPath}`).toBeTruthy();
        }
        expect(audit.metaProps['og:locale']).toBe('en_US');
        for (const twKey of ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt']) {
          expect(audit.metaNames[twKey], `Missing ${twKey} on ${routeCase.relPath}`).toBeTruthy();
        }
      }
      if (routeCase.requireJsonLd) {
        expect(audit.jsonLdBlocks.length, `Missing JSON-LD on ${routeCase.relPath}`).toBeGreaterThan(0);
      }

      // Skip link & semantic landmarks
      expect(audit.firstBodyElement).not.toBeNull();
      expect(audit.firstBodyElement!.name).toBe('a');
      expect((audit.firstBodyElement!.attrs.class || '').split(/\s+/)).toContain('skip-to-content');
      expect(audit.firstBodyElement!.attrs.href).toBe('#main-content');

      expect(audit.mainElements).toHaveLength(1);
      expect(audit.mainElements[0].attrs.id).toBe('main-content');
      expect(audit.mainElements[0].attrs.tabindex).toBe('-1');
      expect(audit.hasHeader).toBe(true);
      if (routeCase.kind !== '404' && routeCase.kind !== 'mod') {
        expect(audit.hasFooter).toBe(true);
      }

      // Heading hierarchy: single h1 and zero skipped levels
      const h1Count = audit.headings.filter((lvl) => lvl === 1).length;
      expect(h1Count, `Expected 1 <h1> on ${routeCase.relPath}, got ${h1Count}`).toBe(1);
      expect(audit.headings[0]).toBe(1);
      for (let i = 1; i < audit.headings.length; i += 1) {
        expect(
          audit.headings[i],
          `Skipped heading level on ${routeCase.relPath}: h${audit.headings[i - 1]} -> h${audit.headings[i]}`
        ).toBeLessThanOrEqual(audit.headings[i - 1] + 1);
      }

      // Form labels, external links, ARIA live regions, zero inline style attributes
      expect(
        audit.unlabeledControls.map((c) => c.attrs.id || c.name),
        `Unlabeled form controls on ${routeCase.relPath}`
      ).toEqual([]);
      expect(
        audit.badExternalAnchors.map((a) => a.attrs.href),
        `target="_blank" missing rel="noopener noreferrer" on ${routeCase.relPath}`
      ).toEqual([]);
      expect(
        audit.combinedAlertPoliteElements,
        `Combined role="alert" + aria-live="polite" on ${routeCase.relPath}`
      ).toEqual([]);
      if (!routeCase.isQuizPayloadBearing) {
        expect(
          audit.inlineStyleTags.map((t) => t.name),
          `Inline style= attribute remaining on ${routeCase.relPath}`
        ).toEqual([]);
      }
    });

    it('verifies route-specific WCAG structures (comparison table, chart region, legal TOC, changelog times, honeypots)', () => {
      const indexHtml = fs.readFileSync(path.join(PORTAL_DIR, 'index.html'), 'utf8');
      expect(indexHtml).toMatch(/class="comparison-table-wrap"[^>]*tabindex="0"[^>]*role="region"/i);
      expect(indexHtml).toContain('<th scope="col">');
      expect(indexHtml).toContain('<th scope="row">');

      const dashboardHtml = fs.readFileSync(path.join(PORTAL_DIR, 'dashboard.html'), 'utf8');
      expect(dashboardHtml).toMatch(/id="monthlyVisitsChart"[^>]*tabindex="0"[^>]*role="region"/i);

      for (const legalFile of ['privacy.html', 'terms.html']) {
        const legalHtml = fs.readFileSync(path.join(PORTAL_DIR, legalFile), 'utf8');
        expect(legalHtml).toMatch(/<nav[^>]*aria-label="Table of contents"/i);
        expect(legalHtml).toMatch(
          /Last updated:\s*(?:<time\b[^>]*>)?\d{4}-\d{2}-\d{2}(?:<\/time>)?/i
        );
        const tocNavMatch = legalHtml.match(/<nav[^>]*aria-label="Table of contents"[\s\S]*?<\/nav>/i);
        expect(tocNavMatch).not.toBeNull();
        const tocHrefs = Array.from(
          tocNavMatch![0].matchAll(/href="#([^"]+)"/g),
          (m) => m[1]
        );
        expect(tocHrefs.length).toBeGreaterThanOrEqual(3);
        for (const id of tocHrefs) {
          expect(legalHtml).toContain(`id="${id}"`);
        }
      }

      const changelogHtml = fs.readFileSync(path.join(PORTAL_DIR, 'changelog.html'), 'utf8');
      const changelogAudit = auditHtmlDocument(changelogHtml);
      expect(changelogAudit.externalScripts.some((s) => /changelog(\.[a-f0-9]+)?\.js$/i.test(s))).toBe(true);
      expect(changelogHtml).toMatch(/<time\s+datetime="\d{4}-\d{2}-\d{2}">/i);

      const communityHtml = fs.readFileSync(path.join(PORTAL_DIR, 'community.html'), 'utf8');
      expect(communityHtml).toMatch(/id="reqHoneypot"[^>]*\binert\b/i);
      expect(communityHtml).toMatch(/id="contribHoneypot"[^>]*\binert\b/i);

      const footerPartial = fs.readFileSync(path.join(PORTAL_DIR, 'partials', 'footer.html'), 'utf8');
      expect(footerPartial).toContain('<h2 class="sr-only">Footer navigation</h2>');
      expect(footerPartial).not.toMatch(/\sstyle=/i);
    });
  });

  describe('3. Design System & CSS Accessibility Audit (portal/site.css)', () => {
    const css = fs.readFileSync(path.join(PORTAL_DIR, 'site.css'), 'utf8');
    const cleanCss = stripCssComments(css);

    it('defines semantic design tokens, 16px body size, scroll margins, reduced-motion, forced-colors, and mobile tap targets', () => {
      const darkTokens = parseCustomProps(
        extractCssRuleBodies(css, (sel) => sel.split(',').some((s) => s.trim() === ':root'))
      );
      const lightOverrides = parseCustomProps(
        extractCssRuleBodies(css, (sel) =>
          sel.split(',').some((s) => s.trim() === ':root[data-theme="light"]')
        )
      );
      const lightTokens = { ...darkTokens, ...lightOverrides };

      for (const reqToken of [
        '--surface',
        '--border',
        '--accent',
        '--accent-fg',
        '--danger',
        '--success',
        '--focus-ring',
        '--control-border',
      ]) {
        expect(darkTokens[reqToken], `Missing dark token ${reqToken}`).toBeTruthy();
        expect(lightTokens[reqToken], `Missing light token ${reqToken}`).toBeTruthy();
      }

      const rootBodies = extractCssRuleBodies(css, (sel) => sel.trim() === ':root');
      expect(rootBodies.join('\n')).toMatch(/color-scheme:\s*dark/i);
      const lightRootBodies = extractCssRuleBodies(css, (sel) => sel.trim() === ':root[data-theme="light"]');
      expect(lightRootBodies.join('\n')).toMatch(/color-scheme:\s*light/i);

      const bodyBodies = extractCssRuleBodies(css, (sel) => sel.split(',').some((s) => s.trim() === 'body'));
      expect(bodyBodies.join('\n')).toMatch(/font-size:\s*(?:16px|1rem)\b/i);

      const htmlBodies = extractCssRuleBodies(css, (sel) => sel.split(',').some((s) => s.trim() === 'html'));
      expect(htmlBodies.join('\n')).toMatch(/scroll-padding-top:\s*\d+px/i);
      expect(htmlBodies.join('\n')).toMatch(/scroll-padding-bottom:\s*\d+px/i);
      expect(cleanCss).toMatch(/scroll-margin-top:\s*\d+px/i);

      expect(cleanCss).toMatch(/@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/i);
      expect(cleanCss).toMatch(/@media\s*\(\s*forced-colors:\s*active\s*\)/i);
      expect(cleanCss).toMatch(/@media\s*\(\s*max-width:\s*768px\s*\)[\s\S]*min-height:\s*44px/i);
      expect(cleanCss).toContain('.sr-only');
    });

    it('never disables focus outlines on :focus / :focus-visible rules', () => {
      const focusBodies = extractCssRuleBodies(css, (sel) => /:focus(?:-visible)?\b/.test(sel));
      expect(focusBodies.length).toBeGreaterThan(0);
      for (const body of focusBodies) {
        expect(body).not.toMatch(/\boutline\s*:\s*(?:none|0)\b/i);
      }
      expect(cleanCss).toMatch(/\*?:focus-visible[\s\S]*outline:\s*2px\s+solid\s+var\(--focus-ring\)/i);
    });

    it('meets WCAG AA contrast (>= 4.5:1 text/muted, >= 3:1 control borders & focus ring) in dark and light themes', () => {
      const darkTokens = parseCustomProps(
        extractCssRuleBodies(css, (sel) => sel.split(',').some((s) => s.trim() === ':root'))
      );
      const lightOverrides = parseCustomProps(
        extractCssRuleBodies(css, (sel) =>
          sel.split(',').some((s) => s.trim() === ':root[data-theme="light"]')
        )
      );
      const lightTokens = { ...darkTokens, ...lightOverrides };

      for (const [themeName, tokens] of [
        ['dark', darkTokens],
        ['light', lightTokens],
      ] as const) {
        const surfaces = ['--bg', '--panel', '--panel-elev', '--surface'].map((k) =>
          resolveCssToken(tokens, k)
        );
        const text = resolveCssToken(tokens, '--text');
        const muted = resolveCssToken(tokens, '--muted');
        const pillBg = resolveCssToken(tokens, '--pill-bg');
        const accent = resolveCssToken(tokens, '--accent');
        const accentFg = resolveCssToken(tokens, '--accent-fg');
        const controlBorder = resolveCssToken(tokens, '--control-border');
        const focusRing = resolveCssToken(tokens, '--focus-ring');

        for (const bg of surfaces) {
          expect(contrastRatio(text, bg), `${themeName} --text on ${bg}`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(muted, bg), `${themeName} --muted on ${bg}`).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(controlBorder, bg),
            `${themeName} --control-border on ${bg}`
          ).toBeGreaterThanOrEqual(3.0);
          expect(
            contrastRatio(focusRing, bg),
            `${themeName} --focus-ring on ${bg}`
          ).toBeGreaterThanOrEqual(3.0);
        }
        expect(contrastRatio(muted, pillBg), `${themeName} --muted on --pill-bg`).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(accentFg, accent),
          `${themeName} --accent-fg on --accent`
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  });

  describe('4. JS Accessibility Contracts & Zero Generic Emojis Across Portal Assets', () => {
    it('contains zero generic emojis or unsafe target="_blank" links across portal JS and config files', () => {
      for (const rel of [
        'site.css',
        'site.js',
        'courses.js',
        'dashboard.js',
        'search.js',
        'community.js',
        'requests.js',
        'mod.js',
        'changelog.js',
        'site.webmanifest',
        'robots.txt',
        '_headers',
        '_redirects',
      ]) {
        const text = fs.readFileSync(path.join(PORTAL_DIR, rel), 'utf8');
        expect(GENERIC_EMOJI_RE.test(text), `Generic emoji in portal/${rel}`).toBe(false);
        expect(PLACEHOLDER_RE.test(text), `Placeholder in portal/${rel}`).toBe(false);
      }
    });

    it('exposes defensive trapModalFocus and bindTablistKeyboard helpers on window.amaesPortal', () => {
      const siteJsCode = fs.readFileSync(path.join(PORTAL_DIR, 'site.js'), 'utf8');
      const createEl = (tag: string) => {
        const attrs = new Map<string, string>();
        const listeners = new Map<string, Array<(e?: unknown) => void>>();
        const el: Record<string, any> = {
          tagName: tag.toUpperCase(),
          hidden: false,
          disabled: false,
          inert: false,
          isConnected: true,
          tabIndex: 0,
          focused: false,
          children: [] as Array<Record<string, any>>,
          parentNode: null as Record<string, any> | null,
          parentElement: null as Record<string, any> | null,
          style: {} as Record<string, string>,
          classList: { add: () => {}, remove: () => {}, toggle: () => false, contains: () => false },
          setAttribute(k: string, v: string) {
            attrs.set(k, String(v));
          },
          getAttribute(k: string) {
            return attrs.has(k) ? attrs.get(k)! : null;
          },
          hasAttribute(k: string) {
            return attrs.has(k);
          },
          removeAttribute(k: string) {
            attrs.delete(k);
          },
          appendChild(child: Record<string, any>) {
            child.parentNode = el;
            child.parentElement = el;
            if (!el.children.includes(child)) el.children.push(child);
            return child;
          },
          addEventListener(type: string, fn: (e?: unknown) => void) {
            const list = listeners.get(type) || [];
            list.push(fn);
            listeners.set(type, list);
          },
          removeEventListener(type: string, fn: (e?: unknown) => void) {
            listeners.set(
              type,
              (listeners.get(type) || []).filter((f) => f !== fn)
            );
          },
          dispatchEvent(ev: { type: string; key?: string; shiftKey?: boolean; preventDefault?: () => void }) {
            for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev);
          },
          querySelectorAll: () => [],
          querySelector: () => null,
          contains(target: unknown) {
            return target === el || el.children.includes(target);
          },
          focus() {
            el.focused = true;
            doc.activeElement = el;
          },
          click() {
            el.clicked = true;
          },
        };
        return el;
      };

      const docListeners = new Map<string, Array<(e?: unknown) => void>>();
      const fireDocKeydown = (evInit: { key: string; shiftKey?: boolean }) => {
        const ev = {
          key: evInit.key,
          shiftKey: Boolean(evInit.shiftKey),
          defaultPrevented: false,
          preventDefault() {
            ev.defaultPrevented = true;
          },
        };
        for (const fn of [...(docListeners.get('keydown') || [])]) fn(ev);
        return ev;
      };

      const body = createEl('body');
      body.getAttribute = () => 'home';
      const mainSibling = createEl('main');
      const trigger = createEl('button');
      mainSibling.appendChild(trigger);

      const modal = createEl('div');
      const firstBtn = createEl('button');
      const lastBtn = createEl('button');
      modal.appendChild(firstBtn);
      modal.appendChild(lastBtn);
      modal.querySelectorAll = () => [firstBtn, lastBtn];

      const modal2 = createEl('div');
      const modal2Btn = createEl('button');
      modal2.appendChild(modal2Btn);
      modal2.querySelectorAll = () => [modal2Btn];

      body.appendChild(mainSibling);
      body.appendChild(modal);
      body.appendChild(modal2);

      const doc: Record<string, any> = {
        activeElement: trigger,
        documentElement: { setAttribute: () => {}, removeAttribute: () => {}, getAttribute: () => null, style: {} },
        body,
        querySelector: () => null,
        querySelectorAll: () => [],
        getElementById: () => null,
        createElement: createEl,
        addEventListener(type: string, fn: (e?: unknown) => void) {
          const list = docListeners.get(type) || [];
          list.push(fn);
          docListeners.set(type, list);
        },
        removeEventListener(type: string, fn: (e?: unknown) => void) {
          docListeners.set(
            type,
            (docListeners.get(type) || []).filter((f) => f !== fn)
          );
        },
      };

      const sandbox: Record<string, any> = {
        URL,
        URLSearchParams,
        console,
        fetch: async () => ({ ok: false, json: async () => ({}) }),
        setTimeout: () => 1,
        clearTimeout: () => {},
        requestAnimationFrame: () => 1,
        localStorage: { getItem: () => null, setItem: () => {} },
        sessionStorage: { getItem: () => null, setItem: () => {} },
        navigator: { userAgent: 'Mozilla/5.0' },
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
      vm.runInNewContext(siteJsCode, sandbox, { filename: 'portal/site.js' });

      const portalApi = sandbox.window.amaesPortal;
      expect(typeof portalApi.trapModalFocus).toBe('function');
      expect(typeof portalApi.bindTablistKeyboard).toBe('function');

      // 1. Single modal: background inert, Tab / Shift+Tab wrap, Escape close, release restores focus & inert
      let closed1 = 0;
      const trap1 = portalApi.trapModalFocus(modal, {
        onClose: () => {
          closed1 += 1;
        },
      });
      expect(modal.getAttribute('aria-modal')).toBe('true');
      expect(mainSibling.inert).toBe(true);
      expect(mainSibling.getAttribute('aria-hidden')).toBe('true');
      expect(doc.activeElement).toBe(firstBtn);

      // Tab from lastBtn wraps to firstBtn
      lastBtn.focus();
      const tabWrapFwd = fireDocKeydown({ key: 'Tab', shiftKey: false });
      expect(tabWrapFwd.defaultPrevented).toBe(true);
      expect(doc.activeElement).toBe(firstBtn);

      // Shift+Tab from firstBtn wraps to lastBtn
      const tabWrapBack = fireDocKeydown({ key: 'Tab', shiftKey: true });
      expect(tabWrapBack.defaultPrevented).toBe(true);
      expect(doc.activeElement).toBe(lastBtn);

      const escSingle = fireDocKeydown({ key: 'Escape' });
      expect(escSingle.defaultPrevented).toBe(true);
      expect(closed1).toBe(1);
      trap1.release();
      expect(mainSibling.inert).toBe(false);
      expect(mainSibling.getAttribute('aria-hidden')).toBeNull();
      expect(doc.activeElement).toBe(trigger);

      // 2. Nested/re-entrant modal stack: Escape closes top modal only; releasing outer restores main
      let outerClosed = 0;
      let innerClosed = 0;
      const outerTrap = portalApi.trapModalFocus(modal, {
        onClose: () => {
          outerClosed += 1;
        },
      });
      expect(mainSibling.inert).toBe(true);

      const innerTrap = portalApi.trapModalFocus(modal2, {
        onClose: () => {
          innerClosed += 1;
        },
      });
      expect(doc.activeElement).toBe(modal2Btn);
      expect(mainSibling.inert).toBe(true);

      const escNested = fireDocKeydown({ key: 'Escape' });
      expect(escNested.defaultPrevented).toBe(true);
      expect(innerClosed).toBe(1);
      expect(outerClosed).toBe(0);
      expect(mainSibling.inert).toBe(true);

      innerTrap.release();
      expect(mainSibling.inert).toBe(true);
      outerTrap.release();
      expect(mainSibling.inert).toBe(false);
      expect(mainSibling.getAttribute('aria-hidden')).toBeNull();
      expect(doc.activeElement).toBe(trigger);

      // 3. Tablist ArrowRight / ArrowLeft / Home / End keyboard navigation
      const tab1 = createEl('button');
      const tab2 = createEl('button');
      const tab3 = createEl('button');
      for (const t of [tab1, tab2, tab3]) t.setAttribute('role', 'tab');
      const tablist = createEl('div');
      tablist.appendChild(tab1);
      tablist.appendChild(tab2);
      tablist.appendChild(tab3);
      tablist.querySelectorAll = () => [tab1, tab2, tab3];

      portalApi.bindTablistKeyboard(tablist, '[role="tab"]');
      doc.activeElement = tab1;

      const dispatchTabKey = (key: string) => {
        const ev = { type: 'keydown', key, defaultPrevented: false, preventDefault() { ev.defaultPrevented = true; } };
        tablist.dispatchEvent(ev);
      };

      dispatchTabKey('ArrowRight');
      expect(doc.activeElement).toBe(tab2);
      expect(tab2.clicked).toBe(true);

      dispatchTabKey('End');
      expect(doc.activeElement).toBe(tab3);
      expect(tab3.clicked).toBe(true);

      dispatchTabKey('ArrowLeft');
      expect(doc.activeElement).toBe(tab2);

      dispatchTabKey('Home');
      expect(doc.activeElement).toBe(tab1);
    });
  });
});
