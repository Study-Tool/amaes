import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = path.resolve(__dirname, '../..');
const COMMUNITY_JS_PATH = path.join(ROOT_DIR, 'portal/community.js');
const HEADERS_PATH = path.join(ROOT_DIR, 'portal/_headers');
const SITE_CSS_PATH = path.join(ROOT_DIR, 'portal/site.css');

function createStorageMock() {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(k: string) {
      return store.has(k) ? store.get(k)! : null;
    },
    setItem(k: string, v: string) {
      store.set(k, String(v));
    },
    removeItem(k: string) {
      store.delete(k);
    },
    clear() {
      store.clear();
    }
  };
}

function createMinimalElement(tag: string) {
  const attrs = new Map<string, string>();
  const children: any[] = [];
  return {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    title: '',
    src: '',
    srcdoc: '',
    width: '',
    height: '',
    referrerPolicy: '',
    style: {} as Record<string, string>,
    children,
    setAttribute(name: string, value: string) {
      attrs.set(name, String(value));
    },
    getAttribute(name: string) {
      return attrs.has(name) ? attrs.get(name)! : null;
    },
    appendChild(child: any) {
      children.push(child);
      return child;
    }
  };
}

function loadCommunityClient(opts?: { innerWidth?: number; consentMode?: 'local' | 'session' }) {
  const localStorage = createStorageMock();
  const sessionStorage = createStorageMock();
  if (opts?.consentMode) {
    localStorage.setItem('amaes_storage_consent_v1', opts.consentMode);
  }
  const listeners = new Map<string, Function[]>();
  const context: any = {
    URL,
    URLSearchParams,
    Map,
    Set,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    RegExp,
    Uint8Array,
    Uint32Array,
    encodeURIComponent,
    decodeURIComponent,
    crypto: globalThis.crypto,
    localStorage,
    sessionStorage,
    window: {
      innerWidth: opts?.innerWidth ?? 1280,
      location: { protocol: 'https:', hash: '' },
      addEventListener(type: string, fn: Function) {
        const list = listeners.get(type) || [];
        list.push(fn);
        listeners.set(type, list);
      },
      dispatchEvent() {
        return true;
      }
    },
    document: {
      getElementById() {
        return null;
      },
      createElement(tag: string) {
        return createMinimalElement(tag);
      }
    },
    globalThis: {}
  };
  context.globalThis = context;
  const code = fs.readFileSync(COMMUNITY_JS_PATH, 'utf8');
  vm.runInNewContext(code, context, { filename: 'portal/community.js' });
  return {
    api: context.AMAESCommunity,
    localStorage,
    sessionStorage
  };
}

describe('portal KLIPY direct monetization integration', () => {
  it('builds direct api.klipy.com trending and search URLs with required monetization parameters', () => {
    const { api } = loadCommunityClient({ innerWidth: 1024 });
    const trendingRaw = api.buildKlipyDirectUrl('amaes-web-prod-key', '', { maxWidth: 420 });
    const trendingUrl = new URL(trendingRaw);
    expect(trendingUrl.origin).toBe('https://api.klipy.com');
    expect(trendingUrl.pathname).toBe('/api/v1/amaes-web-prod-key/gifs/trending');
    expect(trendingUrl.searchParams.get('q')).toBeNull();
    expect(trendingUrl.searchParams.get('per_page')).toBe('18');
    expect(trendingUrl.searchParams.get('page')).toBeNull();
    expect(trendingUrl.searchParams.get('content_filter')).toBe('high');
    expect(trendingUrl.searchParams.get('ad-min-width')).toBe('50');
    expect(trendingUrl.searchParams.get('ad-max-width')).toBe('420');
    expect(trendingUrl.searchParams.get('ad-min-height')).toBe('50');
    expect(trendingUrl.searchParams.get('ad-max-height')).toBe('250');
    expect(trendingUrl.searchParams.get('ad-iframe')).toBe('1');
    const cid = trendingUrl.searchParams.get('customer_id') || '';
    expect(cid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

    const searchRaw = api.buildKlipyDirectUrl('amaes-web-prod-key', '  study mood  ', { maxWidth: 9999, page: 2 });
    const searchUrl = new URL(searchRaw);
    expect(searchUrl.pathname).toBe('/api/v1/amaes-web-prod-key/gifs/search');
    expect(searchUrl.searchParams.get('q')).toBe('study mood');
    expect(searchUrl.searchParams.get('page')).toBe('2');
    expect(searchUrl.searchParams.get('customer_id')).toBe(cid);
    expect(Number(searchUrl.searchParams.get('ad-max-width'))).toBe(970);
  });

  it('isolates customer_id from guest token and respects Storage Preferences and guest reset', () => {
    const { api, localStorage, sessionStorage } = loadCommunityClient({ consentMode: 'local' });
    localStorage.setItem('amaes_portal_guest_token', 'internal-guest-secret-token');

    const cid1 = api.getOrCreateKlipyCustomerId();
    const cid2 = api.getOrCreateKlipyCustomerId();
    expect(cid1).toBe(cid2);
    expect(cid1).not.toBe('internal-guest-secret-token');
    expect(localStorage.getItem('amaes_klipy_customer_id')).toBe(cid1);
    expect(sessionStorage.getItem('amaes_klipy_customer_id')).toBe(cid1);

    // Switching to session-only removes localStorage copy
    api.applyStorageConsentMode('session');
    expect(localStorage.getItem('amaes_klipy_customer_id')).toBeNull();
    expect(sessionStorage.getItem('amaes_klipy_customer_id')).toBe(cid1);

    // Full guest reset clears customer_id from both storages and rotates on next request
    api.clearGuestSession({ preserveIdentity: false });
    expect(localStorage.getItem('amaes_klipy_customer_id')).toBeNull();
    expect(sessionStorage.getItem('amaes_klipy_customer_id')).toBeNull();
    const cid3 = api.getOrCreateKlipyCustomerId();
    expect(cid3).not.toBe(cid1);
  });

  it('parses mixed GIF and type:"ad" responses and renders ads strictly inside sandboxed iframes', () => {
    const { api } = loadCommunityClient();
    const parsed = api.parseKlipyDirectResponse({
      data: {
        data: [
          {
            id: 'g1',
            title: 'Approved KLIPY GIF',
            file: {
              sm: { gif: { url: 'https://static.klipy.com/ii/good.gif', dims: [320, 240] } },
              xs: { gif: { url: 'https://static.klipy.com/ii/good_xs.gif' } }
            }
          },
          {
            type: 'ad',
            content: 'https://ads.klipy.com/serve/frame?id=123',
            width: 300,
            height: 250
          },
          {
            type: 'ad',
            content: '<iframe src="//ads.klipy.com/serve/frame?id=456&amp;slot=top"></iframe>',
            width: 320,
            height: 100
          },
          {
            type: 'ad',
            content: 'https://klipy.com/advertisement/api-asia-south1/leaderboard',
            width: 728,
            height: 90
          },
          {
            type: 'ad',
            content: '<div class="ad-creative">Raw HTML ad</div>',
            width: 250,
            height: 300
          },
          {
            id: 'g_evil',
            title: 'Unapproved host',
            file: {
              sm: { gif: { url: 'https://evil.example.com/tracker.gif' } }
            }
          }
        ]
      }
    });

    expect(parsed).toHaveLength(5);
    expect(parsed[0]).toMatchObject({
      type: 'gif',
      id: 'g1',
      url: 'https://static.klipy.com/ii/good.gif',
      previewUrl: 'https://static.klipy.com/ii/good_xs.gif'
    });
    expect(parsed[1]).toMatchObject({
      type: 'ad',
      iframeUrl: 'https://ads.klipy.com/serve/frame?id=123',
      html: '',
      width: 300,
      height: 250
    });
    expect(parsed[2]).toMatchObject({
      type: 'ad',
      iframeUrl: 'https://ads.klipy.com/serve/frame?id=456&slot=top',
      html: '',
      width: 320,
      height: 100
    });
    expect(parsed[3]).toMatchObject({
      type: 'ad',
      iframeUrl: 'https://klipy.com/advertisement/api-asia-south1/leaderboard',
      html: '',
      width: 728,
      height: 90
    });
    expect(parsed[4]).toMatchObject({
      type: 'ad',
      iframeUrl: '',
      html: '<div class="ad-creative">Raw HTML ad</div>',
      width: 250,
      height: 300
    });

    const iframeAdNode = api.createKlipyAdNode(parsed[1]);
    expect(iframeAdNode.className).toBe('gif-picker-ad');
    expect(iframeAdNode.children[0].textContent).toBe('Sponsored');
    const iframeEl = iframeAdNode.children[1];
    expect(iframeEl.tagName).toBe('IFRAME');
    expect(iframeEl.src).toBe('https://ads.klipy.com/serve/frame?id=123');
    expect(iframeEl.srcdoc).toBe('');
    expect(iframeEl.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    expect(iframeEl.style.minHeight).toBe('250px');

    const rawHtmlAdNode = api.createKlipyAdNode(parsed[4]);
    const rawIframeEl = rawHtmlAdNode.children[1];
    expect(rawIframeEl.src).toBe('');
    expect(rawIframeEl.srcdoc).toBe('<div class="ad-creative">Raw HTML ad</div>');
    expect(rawIframeEl.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  });

  it('allows api.klipy.com, acceptable.a-ads.com, and https: frames in public CSP while keeping /mod strict', () => {
    const headers = fs.readFileSync(HEADERS_PATH, 'utf8');
    const publicSection = headers.split('/favicon.ico')[0];
    expect(publicSection).toContain('https://api.klipy.com');
    expect(publicSection).toContain('https://acceptable.a-ads.com');
    expect(publicSection).toContain("frame-src 'self' https:;");

    const modSection = headers.split('# 3. Private moderation deck')[1] || '';
    expect(modSection).toContain("frame-src 'self';");
    expect(modSection).not.toContain('api.klipy.com');
    expect(modSection).not.toContain('acceptable.a-ads.com');
  });

  it('isolates GIF picker scrolling from the CSS grid so iOS WebKit does not compress rows or ad iframes', () => {
    const css = fs.readFileSync(SITE_CSS_PATH, 'utf8');
    const scrollBlock = css.match(/\.gif-picker-scroll\s*\{[^}]*\}/)?.[0] || '';
    const gridBlock = css.match(/\.gif-picker-grid\s*\{[^}]*\}/)?.[0] || '';
    const itemBlock = css.match(/\.gif-picker-item\s*\{[^}]*\}/)?.[0] || '';
    const adFrameBlock = css.match(/\.gif-picker-ad-frame\s*\{[^}]*\}/)?.[0] || '';

    expect(scrollBlock).toContain('max-height: 340px');
    expect(scrollBlock).toContain('overflow-y: auto');
    expect(gridBlock).not.toContain('max-height');
    expect(gridBlock).not.toContain('overflow-y');
    expect(gridBlock).toContain('grid-auto-rows: max-content');
    expect(itemBlock).toContain('height: 92px');
    expect(itemBlock).toContain('min-height: 92px');
    expect(adFrameBlock).toContain('flex: 0 0 auto');
  });

  it('spaces KLIPY ads onto full row boundaries so consecutive ads never stack back-to-back on desktop or mobile', () => {
    const { api } = loadCommunityClient();
    const makeGif = (n: number) => ({ type: 'gif', id: 'g' + n, url: 'https://static.klipy.com/ii/' + n + '.gif' });
    const makeAd = (n: number) => ({ type: 'ad', iframeUrl: 'https://ads.klipy.com/serve/' + n, width: 320, height: 50 });

    // Desktop 9-column grid: 16 GIFs with 2 closely-spaced ads at positions 5 and 9
    const desktopInput = [
      makeGif(1), makeGif(2), makeGif(3), makeGif(4), makeGif(5),
      makeAd(1),
      makeGif(6), makeGif(7), makeGif(8),
      makeAd(2),
      makeGif(9), makeGif(10), makeGif(11), makeGif(12), makeGif(13), makeGif(14), makeGif(15), makeGif(16)
    ];
    const desktopOut = api.arrangeKlipyGridItems(desktopInput, 9);
    const desktopTypes = desktopOut.map((item: any) => item.type);
    expect(desktopOut).toHaveLength(18);
    expect(desktopTypes.indexOf('ad')).toBe(9);
    expect(desktopTypes.lastIndexOf('ad')).toBe(17);
    for (let i = 1; i < desktopTypes.length; i += 1) {
      expect(desktopTypes[i] === 'ad' && desktopTypes[i - 1] === 'ad').toBe(false);
    }

    // Mobile 2-column grid: preserves natural ad spacing on even row boundaries and avoids leading ad
    const mobileInput = [
      makeAd(1),
      makeGif(1), makeGif(2), makeGif(3), makeGif(4), makeGif(5), makeGif(6),
      makeAd(2),
      makeGif(7), makeGif(8)
    ];
    const mobileOut = api.arrangeKlipyGridItems(mobileInput, 2);
    const mobileTypes = mobileOut.map((item: any) => item.type);
    expect(mobileTypes[0]).toBe('gif');
    expect(mobileTypes[2]).toBe('ad');
    expect(mobileTypes[7]).toBe('ad');
  });
});
