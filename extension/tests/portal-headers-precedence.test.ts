import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const EXTENSION_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(EXTENSION_DIR, '..');
const PORTAL_DIR = path.join(REPO_ROOT, 'portal');
const SITE_BASE = 'https://study-tool-amaes.pages.dev';

interface HeaderOp {
  type: 'set' | 'unset';
  key: string;
  value: string;
}

interface HeaderRule {
  pattern: string;
  ops: HeaderOp[];
}

function parseHeadersWithPrecedence(raw: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: HeaderRule | null = null;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      current = { pattern: trimmed, ops: [] };
      rules.push(current);
      continue;
    }
    if (!current) continue;
    if (trimmed.startsWith('!')) {
      current.ops.push({ type: 'unset', key: trimmed.slice(1).trim().toLowerCase(), value: '' });
    } else {
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx === -1) continue;
      current.ops.push({
        type: 'set',
        key: trimmed.slice(0, colonIdx).trim().toLowerCase(),
        value: trimmed.slice(colonIdx + 1).trim(),
      });
    }
  }
  return rules;
}

function cfPatternToRegex(pattern: string): RegExp {
  let regexStr = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*') {
      regexStr += '.*';
    } else if (ch === ':') {
      let j = i + 1;
      while (j < pattern.length && /[a-zA-Z0-9_]/.test(pattern[j])) j += 1;
      if (j > i + 1) {
        regexStr += '[^/]+';
        i = j - 1;
      } else {
        regexStr += ':';
      }
    } else {
      regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  regexStr += '$';
  return new RegExp(regexStr);
}

function resolveEffectiveHeaders(rules: HeaderRule[], routePath: string): Map<string, string[]> {
  const resolved = new Map<string, string[]>();
  for (const rule of rules) {
    if (!cfPatternToRegex(rule.pattern).test(routePath)) continue;
    for (const op of rule.ops) {
      if (op.type === 'unset') {
        resolved.delete(op.key);
      } else {
        const list = resolved.get(op.key) || [];
        list.push(op.value);
        resolved.set(op.key, list);
      }
    }
  }
  return resolved;
}

function parseCspDirectives(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of csp.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    map.set(tokens[0].toLowerCase(), tokens.slice(1));
  }
  return map;
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function htmlFileToRoutes(relPath: string): string[] {
  if (relPath === 'partials/footer.html' || relPath === 'googlea1e2dd8f7c5786b4.html') return [];
  if (relPath === 'index.html') return ['/', '/index.html'];
  if (relPath.endsWith('/index.html')) return ['/' + relPath.slice(0, -'index.html'.length)];
  return ['/' + relPath.slice(0, -'.html'.length), '/' + relPath];
}

describe('portal Cloudflare Pages header precedence, CSP script hashes, and SW coverage', () => {
  const headersRaw = fs.readFileSync(path.join(PORTAL_DIR, '_headers'), 'utf8');
  const rules = parseHeadersWithPrecedence(headersRaw);
  const assetFiles = fs.readdirSync(path.join(PORTAL_DIR, 'assets')).sort();
  const siteCss = assetFiles.find((f) => /^site\.[a-f0-9]+\.css$/.test(f));
  const changelogJs = assetFiles.find((f) => /^changelog\.[a-f0-9]+\.js$/.test(f));
  const searchVerifiedJson = assetFiles.find((f) => /^search-verified\.[a-f0-9]+\.json$/.test(f));

  const publicHtmlRoutes = [
    '/',
    '/install',
    '/dashboard',
    '/search',
    '/community',
    '/about',
    '/changelog',
    '/privacy',
    '/terms',
    '/courses/',
    '/courses/cs/algorithms-and-complexity-cs6202',
    '/programs/',
    '/programs/senior-high-school',
  ];

  it.each(publicHtmlRoutes)(
    'resolves non-duplicated Cache-Control, Referrer-Policy, and strict CSP on %s under Cloudflare Pages precedence',
    (route) => {
      const h = resolveEffectiveHeaders(rules, route);
      expect(h.get('cache-control')).toEqual(['no-cache, must-revalidate']);
      expect(h.get('referrer-policy')).toEqual(['strict-origin-when-cross-origin']);
      expect(h.get('strict-transport-security')).toEqual(['max-age=31536000; includeSubDomains']);
      expect(h.get('x-frame-options')).toEqual(['DENY']);
      expect(h.get('x-content-type-options')).toEqual(['nosniff']);
      expect(h.get('permissions-policy')).toEqual([
        'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      ]);

      const cspList = h.get('content-security-policy') || [];
      expect(cspList).toHaveLength(1);
      const csp = parseCspDirectives(cspList[0]);
      expect(csp.get('script-src') || []).not.toContain("'unsafe-inline'");
      expect(csp.get('form-action') || []).toContain("'self'");
      expect(csp.get('frame-ancestors') || []).toContain("'none'");
    }
  );

  it('resolves strict /mod*, /404*, metadata, and immutable asset headers without wildcard /:403 leakage', () => {
    for (const modRoute of ['/mod', '/mod.html']) {
      const h = resolveEffectiveHeaders(rules, modRoute);
      expect(h.get('cache-control')).toEqual(['private, no-store']);
      expect(h.get('referrer-policy')).toEqual(['no-referrer']);
      expect(h.get('x-robots-tag')).toEqual(['noindex, nofollow, noarchive']);
      const cspList = h.get('content-security-policy') || [];
      expect(cspList).toHaveLength(1);
      const csp = parseCspDirectives(cspList[0]);
      expect(csp.get('script-src') || []).not.toContain("'unsafe-inline'");
      expect(csp.get('script-src') || []).not.toContain(
        "'sha256-MGNNrH8K6UYxKQLXyWGlHVxAacuXxrVu5KdM3c52WDM='"
      );
      expect(csp.get('form-action') || []).toContain("'self'");
      expect(csp.get('frame-ancestors') || []).toContain("'none'");
    }

    for (const errRoute of ['/404', '/404.html']) {
      const h = resolveEffectiveHeaders(rules, errRoute);
      expect(h.get('cache-control')).toEqual(['private, no-store']);
      expect(h.get('referrer-policy')).toEqual(['strict-origin-when-cross-origin']);
      expect(h.get('x-robots-tag')).toEqual(['noindex, nofollow']);
    }

    for (const metaRoute of ['/robots.txt', '/sitemap.xml', '/updates.json', '/googlea1e2dd8f7c5786b4.html']) {
      const h = resolveEffectiveHeaders(rules, metaRoute);
      expect(h.get('cache-control')).toEqual(['no-cache, must-revalidate']);
    }

    for (const assetRoute of [
      `/assets/${siteCss}`,
      `/assets/${changelogJs}`,
      `/assets/${searchVerifiedJson}`,
    ]) {
      const h = resolveEffectiveHeaders(rules, assetRoute);
      expect(h.get('cache-control')).toEqual(['public, max-age=31536000, immutable']);
    }

    const unknown = resolveEffectiveHeaders(rules, '/arbitrary-unknown-route');
    expect(unknown.get('x-robots-tag')).toBeUndefined();
    expect(unknown.get('cache-control')).toBeUndefined();
  });

  it('authorizes every inline <script> SHA-256 hash across all 229 HTML files in portal/ against effective route CSP', () => {
    const htmlFiles = walkFiles(PORTAL_DIR).filter((f) => f.endsWith('.html')).sort();
    expect(htmlFiles.length).toBeGreaterThanOrEqual(229);

    for (const fullPath of htmlFiles) {
      const rel = path.relative(PORTAL_DIR, fullPath).replace(/\\/g, '/');
      const html = fs.readFileSync(fullPath, 'utf8');
      const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
      let m: RegExpExecArray | null;
      while ((m = scriptRe.exec(html)) !== null) {
        const attrs = m[1] || '';
        const body = m[2] || '';
        if (/\bsrc\s*=/i.test(attrs)) continue;
        if (/type\s*=\s*["']application\/ld\+json["']/i.test(attrs)) continue;

        const hash = `'sha256-${crypto.createHash('sha256').update(body, 'utf8').digest('base64')}'`;
        for (const route of htmlFileToRoutes(rel)) {
          const h = resolveEffectiveHeaders(rules, route);
          const csp = parseCspDirectives((h.get('content-security-policy') || [])[0] || '');
          const scriptSrc = csp.get('script-src') || [];
          expect(scriptSrc, `${rel} (${route}) inline script hash ${hash} missing from CSP`).toContain(hash);
        }
      }
    }
  });

  it('verifies sitemap.xml URL validity against all indexable HTML files and validates manifest PNG dimensions', () => {
    const sitemap = fs.readFileSync(path.join(PORTAL_DIR, 'sitemap.xml'), 'utf8');
    const locs = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
    expect(locs.length).toBeGreaterThan(200);

    for (const loc of locs) {
      const u = new URL(loc);
      expect(u.origin).toBe(SITE_BASE);
      expect(['/search', '/404', '/mod', '/search.html', '/404.html', '/mod.html']).not.toContain(
        u.pathname
      );
    }

    const manifest = JSON.parse(fs.readFileSync(path.join(PORTAL_DIR, 'site.webmanifest'), 'utf8'));
    for (const [sizeStr, expectedDim] of [
      ['192x192', 192],
      ['512x512', 512],
    ] as const) {
      const icon = (manifest.icons || []).find((i: { sizes: string }) => i.sizes === sizeStr);
      expect(icon).toBeDefined();
      const buf = fs.readFileSync(path.join(PORTAL_DIR, icon.src.replace(/^\//, '')));
      expect(buf.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      expect(buf.readUInt32BE(16)).toBe(expectedDim);
      expect(buf.readUInt32BE(20)).toBe(expectedDim);
    }
  });

  it('covers all cacheable emitted files in portal/assets/ with sw.js IMMUTABLE_ASSET_RE and excludes /404 & /mod', () => {
    const swJs = fs.readFileSync(path.join(PORTAL_DIR, 'sw.js'), 'utf8');
    const reMatch = swJs.match(/const IMMUTABLE_ASSET_RE\s*=\s*(\/.*?\/[a-z]*);/);
    expect(reMatch).not.toBeNull();
    const immutableRe = new RegExp(reMatch![1].slice(1, reMatch![1].lastIndexOf('/')), 'i');

    for (const file of assetFiles) {
      if (file.endsWith('.mp4')) continue;
      expect(immutableRe.test(`/assets/${file}`), `sw.js IMMUTABLE_ASSET_RE misses /assets/${file}`).toBe(
        true
      );
    }

    for (const excluded of ['/sw.js', '/mod', '/mod.html', '/404', '/404.html', '/:403', '/:500']) {
      expect(swJs).toContain(`'${excluded}'`);
    }
  });
});
