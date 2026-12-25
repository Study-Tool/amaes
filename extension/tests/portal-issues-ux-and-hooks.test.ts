import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PORTAL_DIR = path.join(ROOT_DIR, 'portal');

class MiniNode {
  tagName: string;
  id = '';
  className = '';
  textContent = '';
  href = '';
  hidden = false;
  disabled = false;
  type = '';
  style: Record<string, string> = {};
  attrs: Record<string, string> = {};
  children: MiniNode[] = [];
  listeners: Record<string, Array<(ev?: unknown) => void>> = {};
  parent: MiniNode | null = null;
  classList = {
    toggle: (cls: string, force?: boolean) => {
      const parts = this.className.split(/\s+/).filter(Boolean);
      const has = parts.includes(cls);
      const next = force === undefined ? !has : Boolean(force);
      if (next && !has) parts.push(cls);
      if (!next && has) parts.splice(parts.indexOf(cls), 1);
      this.className = parts.join(' ');
    },
    contains: (cls: string) => this.className.split(/\s+/).filter(Boolean).includes(cls),
    add: (cls: string) => this.classList.toggle(cls, true),
    remove: (cls: string) => this.classList.toggle(cls, false)
  };

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = String(v);
    if (k === 'id') this.id = String(v);
    if (k === 'class') this.className = String(v);
    if (k === 'href') this.href = String(v);
  }
  getAttribute(k: string) {
    return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
  }
  appendChild(child: MiniNode) {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (this.parent) {
      const idx = this.parent.children.indexOf(this);
      if (idx !== -1) this.parent.children.splice(idx, 1);
      this.parent = null;
    }
  }
  addEventListener(ev: string, fn: (e?: unknown) => void) {
    if (!this.listeners[ev]) this.listeners[ev] = [];
    this.listeners[ev].push(fn);
  }
  click() {
    (this.listeners.click || []).forEach((fn) => fn({ preventDefault() {}, target: this }));
  }
  focus() {}
  querySelectorAll(sel: string): MiniNode[] {
    const out: MiniNode[] = [];
    const walk = (n: MiniNode) => {
      for (const c of n.children) {
        if (sel.startsWith('.') && c.classList.contains(sel.slice(1))) out.push(c);
        else if (sel.startsWith('#') && c.id === sel.slice(1)) out.push(c);
        else if (sel.startsWith('[') && sel.endsWith(']')) {
          const attr = sel.slice(1, -1);
          if (c.getAttribute(attr) !== null) out.push(c);
        } else if (c.tagName.toLowerCase() === sel.toLowerCase()) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel: string): MiniNode | null {
    return this.querySelectorAll(sel)[0] || null;
  }
}

function run404Script(pathname: string) {
  const html = fs.readFileSync(path.join(PORTAL_DIR, '404.html'), 'utf8');
  const scriptMatches = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g));
  const inlineScript = scriptMatches[scriptMatches.length - 1]?.[1] || '';
  expect(inlineScript.length).toBeGreaterThan(200);

  const ids = ['nfCode', 'nfPath', 'nfTitle', 'nfDesc', 'nfSuggestion', 'nfPrimaryBtn', 'nfSecondaryBtn', 'nfTertiaryBtn'];
  const map: Record<string, MiniNode> = {};
  for (const id of ids) {
    const el = new MiniNode('div');
    el.id = id;
    if (id === 'nfCode') el.textContent = '404';
    if (id === 'nfTitle') el.textContent = 'Page not found';
    if (id === 'nfSuggestion') el.hidden = true;
    map[id] = el;
  }

  const doc = {
    title: '404 — Page Not Found | AMAES Toolkit',
    getElementById: (id: string) => map[id] || null,
    createElement: (tag: string) => new MiniNode(tag),
    createTextNode: (txt: string) => {
      const n = new MiniNode('#text');
      n.textContent = String(txt);
      return n;
    }
  };

  vm.runInNewContext(inlineScript, {
    window: { location: { pathname }, amaesPortal: null },
    document: doc
  });

  return { doc, map };
}

describe('Phase 3 GitHub issues (#7, #8, #10, #11)', () => {
  it('#7: renders explicit /:403 and /:500 states while keeping unknown paths as 404', () => {
    const res403 = run404Script('/:403');
    expect(res403.map.nfCode.textContent).toBe('403');
    expect(res403.map.nfTitle.textContent).toBe('Access restricted');
    expect(res403.doc.title).toContain('403');
    expect(res403.map.nfTertiaryBtn.href).toBe('/about');

    const res500 = run404Script('/:500');
    expect(res500.map.nfCode.textContent).toBe('500');
    expect(res500.map.nfTitle.textContent).toBe('Something went wrong');
    expect(res500.doc.title).toContain('500');
    expect(res500.map.nfTertiaryBtn.href).toBe('/search');

    const res404 = run404Script('/totally-nonexistent-page');
    expect(res404.map.nfCode.textContent).toBe('404');
    expect(res404.map.nfTitle.textContent).toBe('Page not found');

    // Verify topbar & contact modal layout fixes in site.css
    const css = fs.readFileSync(path.join(PORTAL_DIR, 'site.css'), 'utf8');
    expect(css).toMatch(/\.topbar\s*\{[^}]*margin:\s*0 auto;[^}]*width:\s*100%;/s);
    expect(css).toMatch(/\.not-found-body\s*\{[^}]*min-height:\s*100dvh;/s);
    expect(css).toMatch(/\.contact-modal-backdrop\s*\{[^}]*overflow-y:\s*auto;/s);
  });

  it('#8: allows outside contributor Git identities in hooks while keeping privacy-check active', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'amaes-hook-test-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: tmpDir });
      execFileSync('git', ['config', 'user.name', 'External Contributor'], { cwd: tmpDir });
      execFileSync('git', ['config', 'user.email', 'contributor@example.com'], { cwd: tmpDir });

      fs.mkdirSync(path.join(tmpDir, '.githooks'), { recursive: true });
      for (const hook of ['pre-commit', 'pre-push', 'privacy-check']) {
        fs.copyFileSync(path.join(ROOT_DIR, '.githooks', hook), path.join(tmpDir, '.githooks', hook));
        fs.chmodSync(path.join(tmpDir, '.githooks', hook), 0o755);
      }

      fs.writeFileSync(path.join(tmpDir, 'notes.txt'), 'Clean contributor documentation update.\n', 'utf8');
      execFileSync('git', ['add', 'notes.txt'], { cwd: tmpDir });
      execFileSync('git', ['commit', '-q', '-m', 'docs: test external contributor identity'], { cwd: tmpDir });

      // Both pre-commit and pre-push must allow an external contributor identity
      expect(() => execFileSync('bash', [path.join(tmpDir, '.githooks', 'pre-commit')], { cwd: tmpDir })).not.toThrow();
      expect(() => execFileSync('bash', [path.join(tmpDir, '.githooks', 'pre-push')], { cwd: tmpDir })).not.toThrow();

      // Content privacy check must still reject prohibited private paths / keys
      const syntheticLeak = ['token at ', '/', 'Users', '/someone/secret\n'].join('');
      fs.writeFileSync(path.join(tmpDir, 'leak.txt'), syntheticLeak, 'utf8');
      execFileSync('git', ['add', 'leak.txt'], { cwd: tmpDir });
      expect(() =>
        execFileSync('bash', [path.join(tmpDir, '.githooks', 'pre-commit')], { cwd: tmpDir, stdio: 'pipe' })
      ).toThrow();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('#10: provides browser-specific site-only allowlist instructions in ad-blocker gate', () => {
    const siteJs = fs.readFileSync(path.join(PORTAL_DIR, 'site.js'), 'utf8');
    const body = new MiniNode('body');
    body.setAttribute('data-page', 'home');
    const iframe = new MiniNode('iframe');
    iframe.setAttribute('data-aa', '2466710');
    body.appendChild(iframe);

    const docEl = new MiniNode('html');
    const documentStub = {
      documentElement: docEl,
      body,
      readyState: 'complete',
      visibilityState: 'visible',
      querySelector: (sel: string) => {
        if (sel === 'meta[name="amaes-version"]' || sel === 'meta[name="amaes-root"]') return null;
        return body.querySelector(sel);
      },
      querySelectorAll: (sel: string) => {
        if (sel.includes('iframe[data-aa]')) return [iframe];
        return body.querySelectorAll(sel);
      },
      getElementById: (id: string) => body.querySelector('#' + id),
      createElement: (tag: string) => new MiniNode(tag),
      addEventListener: () => {},
      removeEventListener: () => {}
    };

    const sessionMap = new Map<string, string>();
    const windowStub: Record<string, unknown> = {
      location: { protocol: 'https:', hostname: 'study-tool-amaes.pages.dev', pathname: '/', hash: '', search: '', reload: () => {} },
      innerWidth: 1280,
      scrollY: 0,
      addEventListener: () => {},
      removeEventListener: () => {},
      amaesPortal: {}
    };

    const sandbox: Record<string, unknown> = {
      window: windowStub,
      document: documentStub,
      navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0', webdriver: false },
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      sessionStorage: {
        getItem: (k: string) => sessionMap.get(k) ?? null,
        setItem: (k: string, v: string) => sessionMap.set(k, v)
      },
      fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
      URLSearchParams,
      Object,
      Array,
      Map,
      Set,
      Date,
      Number,
      String,
      Boolean,
      Math,
      JSON,
      Promise,
      RegExp,
      Error
    };

    vm.runInNewContext(siteJs, sandbox, { filename: 'portal/site.js' });
    const api = windowStub.amaesPortal as {
      detectBrowserGuideKey: (ua: string, nav?: Record<string, unknown>) => string;
      openSoftAdblockGate: () => void;
    };

    expect(api.detectBrowserGuideKey('Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36')).toBe('chrome');
    expect(api.detectBrowserGuideKey('Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('edge');
    expect(api.detectBrowserGuideKey('Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36 OPR/114.0.0.0')).toBe('opera');
    expect(api.detectBrowserGuideKey('Mozilla/5.0 Gecko/20100101 Firefox/132.0')).toBe('firefox');
    expect(api.detectBrowserGuideKey('Mozilla/5.0 Version/18.0 Safari/605.1.15')).toBe('safari');
    expect(api.detectBrowserGuideKey('Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36', { brave: {} })).toBe('brave');
    expect(api.detectBrowserGuideKey('Mozilla/5.0 Chrome/131.0.0.0', { userAgentData: { brands: [{ brand: 'Microsoft Edge' }] } })).toBe('edge');
    expect(api.detectBrowserGuideKey('CustomUnknownAgent/1.0')).toBe('other');

    api.openSoftAdblockGate();
    const gate = body.querySelector('#amaesAdblockGate');
    expect(gate).not.toBeNull();
    const helpBtn = gate!.querySelector('.adblock-help-toggle');
    const helpPanel = gate!.querySelector('#amaesAdblockHelpPanel');
    expect(helpBtn).not.toBeNull();
    expect(helpPanel).not.toBeNull();
    expect(helpPanel!.hidden).toBe(true);

    // Open help, verify Firefox auto-detected & labeled, switch to Brave and uBlock Origin, then close
    helpBtn!.click();
    expect(helpPanel!.hidden).toBe(false);
    expect(helpBtn!.getAttribute('aria-expanded')).toBe('true');
    const firefoxBtn = helpPanel!.querySelectorAll('.adblock-browser-btn').find((b) => b.getAttribute('data-browser-guide') === 'firefox');
    expect(firefoxBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(firefoxBtn?.textContent).toContain('(Detected)');

    const ublockBtn = helpPanel!.querySelectorAll('.adblock-browser-btn').find((b) => b.getAttribute('data-browser-guide') === 'ublock');
    expect(ublockBtn).toBeDefined();
    ublockBtn!.click();
    expect(ublockBtn!.getAttribute('aria-pressed')).toBe('true');
    const ublockSteps = helpPanel!.querySelectorAll('li').map((li) => li.textContent).join(' ');
    expect(ublockSteps).toContain('uBlock Origin');
    expect(ublockSteps).toContain('study-tool-amaes.pages.dev');

    const braveBtn = helpPanel!.querySelectorAll('.adblock-browser-btn').find((b) => b.getAttribute('data-browser-guide') === 'brave');
    expect(braveBtn).toBeDefined();
    braveBtn!.click();
    expect(braveBtn!.getAttribute('aria-pressed')).toBe('true');
    const stepsText = helpPanel!.querySelectorAll('li').map((li) => li.textContent).join(' ');
    expect(stepsText).toContain('Brave Shields');
    expect(stepsText).toContain('study-tool-amaes.pages.dev');

    const closeBtn = helpPanel!.querySelector('.adblock-help-close');
    closeBtn!.click();
    expect(helpPanel!.hidden).toBe(true);
    expect(gate!.querySelector('.adblock-gate-skip')).not.toBeNull();
  });

  it('#11: surfaces #share-step from the landing hero without duplicating share controls', () => {
    const indexHtml = fs.readFileSync(path.join(PORTAL_DIR, 'index.html'), 'utf8');
    const heroMatch = indexHtml.match(/<section class="landing-hero"[\s\S]*?<\/section>/);
    expect(heroMatch).not.toBeNull();
    expect(heroMatch![0]).toMatch(/<a[^>]+href="#share-step"[^>]*>Share this site<\/a>/);
    expect((indexHtml.match(/id="share-step"/g) || []).length).toBe(1);
  });
});
