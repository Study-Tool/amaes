import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const USERSCRIPT_PATH = path.resolve(import.meta.dirname, '..', '..', 'legacy', 'amaes-discontinued.user.js');
const USERSCRIPT_CODE = fs.readFileSync(USERSCRIPT_PATH, 'utf8');

function toKebabAttr(prop: string): string {
  return 'data-' + prop.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

function toCamelProp(attr: string): string {
  return attr
    .replace(/^data-/, '')
    .replace(/-([a-z])/g, (_m, ch: string) => ch.toUpperCase());
}

interface MockMutationRecord {
  type: 'attributes' | 'childList';
  target: MockElement;
  attributeName?: string;
  addedNodes?: MockElement[];
  removedNodes?: MockElement[];
}

class MockEvent {
  type: string;
  detail?: unknown;
  constructor(type: string, init?: { detail?: unknown }) {
    this.type = type;
    this.detail = init?.detail;
  }
}

class MockElement {
  tagName: string;
  nodeType = 1;
  attributes: Record<string, string> = {};
  children: MockElement[] = [];
  parentNode: MockElement | null = null;
  style: Record<string, string> = {};
  target = '';
  rel = '';
  href = '';
  type = '';
  private _text = '';
  private _doc: MockDocument;
  private _listeners = new Map<string, Array<(ev: unknown) => void>>();
  dataset: Record<string, string>;

  constructor(tag: string, doc: MockDocument) {
    this.tagName = tag.toUpperCase();
    this._doc = doc;
    this.dataset = new Proxy<Record<string, string>>(
      {},
      {
        get: (_t, prop) => {
          if (typeof prop !== 'string') return undefined;
          return this.attributes[toKebabAttr(prop)];
        },
        set: (_t, prop, value) => {
          if (typeof prop === 'string') {
            this.setAttribute(toKebabAttr(prop), String(value));
          }
          return true;
        },
        deleteProperty: (_t, prop) => {
          if (typeof prop === 'string') {
            delete this.attributes[toKebabAttr(prop)];
          }
          return true;
        },
        ownKeys: () =>
          Object.keys(this.attributes)
            .filter((k) => k.startsWith('data-'))
            .map(toCamelProp),
        getOwnPropertyDescriptor: (_t, prop) => {
          if (typeof prop !== 'string') return undefined;
          const attr = toKebabAttr(prop);
          if (!(attr in this.attributes)) return undefined;
          return {
            enumerable: true,
            configurable: true,
            value: this.attributes[attr],
          };
        },
      },
    );
  }

  get id(): string {
    return this.attributes.id || '';
  }
  set id(val: string) {
    this.setAttribute('id', val);
  }

  get className(): string {
    return this.attributes.class || '';
  }
  set className(val: string) {
    this.setAttribute('class', val);
  }

  get textContent(): string {
    if (this.children.length === 0) return this._text;
    return this._text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(val: string) {
    this._text = String(val ?? '');
    this.children = [];
  }

  get innerHTML(): string {
    return this._text;
  }
  set innerHTML(_val: string) {
    this._doc.unsafeHtmlWrites += 1;
    throw new Error('innerHTML mutation is forbidden for XSS safety');
  }

  insertAdjacentHTML(): void {
    this._doc.unsafeHtmlWrites += 1;
    throw new Error('insertAdjacentHTML mutation is forbidden for XSS safety');
  }

  getAttribute(name: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = String(value);
    this._doc._notifyObservers({
      type: 'attributes',
      target: this,
      attributeName: name,
    });
  }

  appendChild(child: MockElement): MockElement {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    this.children.push(child);
    this._doc._notifyObservers({
      type: 'childList',
      target: this,
      addedNodes: [child],
      removedNodes: [],
    });
    return child;
  }

  removeChild(child: MockElement): MockElement {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
      this._doc._notifyObservers({
        type: 'childList',
        target: this,
        addedNodes: [],
        removedNodes: [child],
      });
    }
    return child;
  }

  remove(): void {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    const list = this._listeners.get(type) || [];
    list.push(fn);
    this._listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    const list = this._listeners.get(type) || [];
    this._listeners.set(
      type,
      list.filter((item) => item !== fn),
    );
  }

  click(): void {
    const list = [...(this._listeners.get('click') || [])];
    for (const fn of list) {
      fn(new MockEvent('click'));
    }
  }

  findById(id: string): MockElement | null {
    if (this.id === id) return this;
    for (const child of this.children) {
      const found = child.findById(id);
      if (found) return found;
    }
    return null;
  }

  querySelectorAllTags(tag: string): MockElement[] {
    const upper = tag.toUpperCase();
    const out: MockElement[] = [];
    const walk = (el: MockElement) => {
      for (const child of el.children) {
        if (child.tagName === upper) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  collectClassNames(): string[] {
    const out: string[] = [];
    const walk = (el: MockElement) => {
      if (el.className) {
        out.push(...el.className.split(/\s+/).filter(Boolean));
      }
      for (const child of el.children) walk(child);
    };
    walk(this);
    return out;
  }
}

class MockDocument {
  readyState: 'loading' | 'interactive' | 'complete' = 'complete';
  documentElement: MockElement;
  head: MockElement;
  body: MockElement;
  unsafeHtmlWrites = 0;
  listeners = new Map<string, Array<(ev: unknown) => void>>();
  observers: Array<{
    callback: (records: MockMutationRecord[]) => void;
    active: boolean;
    disconnectCount: number;
    options?: {
      attributes?: boolean;
      attributeFilter?: string[];
      childList?: boolean;
      subtree?: boolean;
    };
  }> = [];

  constructor() {
    this.documentElement = new MockElement('html', this);
    this.head = new MockElement('head', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
  }

  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
  }

  getElementById(id: string): MockElement | null {
    return this.documentElement.findById(id);
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    const list = this.listeners.get(type) || [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    const list = this.listeners.get(type) || [];
    this.listeners.set(
      type,
      list.filter((item) => item !== fn),
    );
  }

  dispatchEvent(ev: MockEvent): boolean {
    const list = [...(this.listeners.get(ev.type) || [])];
    for (const fn of list) {
      fn(ev);
    }
    return true;
  }

  _notifyObservers(record: MockMutationRecord): void {
    for (const obs of this.observers) {
      if (!obs.active) continue;
      if (record.type === 'attributes') {
        if (!obs.options?.attributes) continue;
        if (
          obs.options.attributeFilter &&
          record.attributeName &&
          !obs.options.attributeFilter.includes(record.attributeName)
        ) {
          continue;
        }
      }
      if (record.type === 'childList' && !obs.options?.childList) continue;
      obs.callback([record]);
    }
  }
}

interface HarnessOptions {
  hostname?: string;
  initialLocalStorage?: Record<string, string>;
  localStorageBehavior?: 'normal' | 'throw_getter' | 'throw_methods' | 'throw_set_with_stale';
  gmConfigResponse?:
    | { status: number; body: unknown }
    | { error: true }
    | { manual: true }
    | ((url: string) => { status: number; body: unknown } | { error: true });
  fetchConfigResponse?:
    | { ok: boolean; status: number; body: unknown }
    | { reject: true };
  useGmRequest?: boolean;
  setupBeforeBoot?: (doc: MockDocument) => void;
}

function createUserscriptHarness(options: HarnessOptions = {}) {
  const doc = new MockDocument();
  options.setupBeforeBoot?.(doc);

  const storageMap = new Map<string, string>(Object.entries(options.initialLocalStorage || {}));
  const localStorageMock = {
    getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
    setItem: (k: string, v: string) => {
      storageMap.set(k, String(v));
    },
    removeItem: (k: string) => {
      storageMap.delete(k);
    },
  };

  let configFetchCount = 0;

  class MockMutationObserver {
    private entry: MockDocument['observers'][number];
    constructor(callback: (records: MockMutationRecord[]) => void) {
      this.entry = { callback, active: false, disconnectCount: 0 };
      doc.observers.push(this.entry);
    }
    observe(_target: MockElement, opts?: MockDocument['observers'][number]['options']): void {
      this.entry.active = true;
      this.entry.options = opts;
    }
    disconnect(): void {
      if (this.entry.active) {
        this.entry.disconnectCount += 1;
      }
      this.entry.active = false;
    }
  }

  let pendingManualGmCallback: ((spec: { status: number; body: unknown }) => void) | null = null;

  const gmXmlhttpRequest =
    options.useGmRequest === false
      ? undefined
      : (req: {
          method: string;
          url: string;
          onload?: (res: { status: number; responseText: string }) => void;
          onerror?: () => void;
        }) => {
          configFetchCount += 1;
          if (
            options.gmConfigResponse &&
            typeof options.gmConfigResponse === 'object' &&
            'manual' in options.gmConfigResponse
          ) {
            pendingManualGmCallback = (spec) => {
              req.onload?.({
                status: spec.status,
                responseText: typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body),
              });
            };
            return;
          }
          const spec =
            typeof options.gmConfigResponse === 'function'
              ? options.gmConfigResponse(req.url)
              : options.gmConfigResponse ?? {
                  status: 200,
                  body: {
                    links: { extension: 'https://study-tool-amaes.pages.dev/install' },
                    userscriptNotice: {},
                  },
                };

          queueMicrotask(() => {
            if ('error' in spec) {
              req.onerror?.();
            } else {
              req.onload?.({
                status: spec.status,
                responseText: typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body),
              });
            }
          });
        };

  const fetchMock = async () => {
    configFetchCount += 1;
    const spec = options.fetchConfigResponse ?? {
      ok: true,
      status: 200,
      body: {
        links: { extension: 'https://study-tool-amaes.pages.dev/install' },
        userscriptNotice: {},
      },
    };
    if ('reject' in spec) {
      throw new Error('Network unreachable');
    }
    return {
      ok: spec.ok,
      status: spec.status,
      json: async () => spec.body,
    };
  };

  const makeStorageError = (name: string, msg: string) => {
    const err = new Error(msg);
    err.name = name;
    return err;
  };

  const activeStorage =
    options.localStorageBehavior === 'throw_methods'
      ? {
          getItem: () => {
            throw makeStorageError('SecurityError', 'Access to localStorage.getItem denied');
          },
          setItem: () => {
            throw makeStorageError('SecurityError', 'Access to localStorage.setItem denied');
          },
          removeItem: () => {
            throw makeStorageError('SecurityError', 'Access to localStorage.removeItem denied');
          },
        }
      : options.localStorageBehavior === 'throw_set_with_stale'
        ? {
            getItem: (k: string) => localStorageMock.getItem(k),
            setItem: () => {
              throw makeStorageError('QuotaExceededError', 'Storage quota exceeded');
            },
            removeItem: (k: string) => localStorageMock.removeItem(k),
          }
        : localStorageMock;

  const windowObj: Record<string, unknown> = {
    location: { hostname: options.hostname ?? 'semestral.amaes.com' },
  };
  if (options.localStorageBehavior === 'throw_getter') {
    Object.defineProperty(windowObj, 'localStorage', {
      configurable: true,
      get() {
        throw makeStorageError('SecurityError', 'Access to window.localStorage denied');
      },
    });
  } else {
    windowObj.localStorage = activeStorage;
  }

  const context = vm.createContext({
    window: windowObj,
    document: doc,
    localStorage: activeStorage,
    MutationObserver: MockMutationObserver,
    CustomEvent: MockEvent,
    GM_xmlhttpRequest: gmXmlhttpRequest,
    fetch: fetchMock,
    URL,
    Set,
    Array,
    Object,
    String,
    Boolean,
    JSON,
    Promise,
    AbortController,
    setTimeout,
    clearTimeout,
  });

  const runScript = () => {
    vm.runInContext(USERSCRIPT_CODE, context, { filename: 'amaes-discontinued.user.js' });
  };

  const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.resolve();
  };

  return {
    doc,
    windowObj,
    storageMap,
    runScript,
    flush,
    resolveManualConfig: (spec: { status: number; body: unknown }) => {
      pendingManualGmCallback?.(spec);
    },
    getConfigFetchCount: () => configFetchCount,
  };
}

describe('legacy/amaes-discontinued.user.js', () => {
  it('enforces allowed Moodle hosts and duplicate-execution idempotency', async () => {
    const portalHarness = createUserscriptHarness({ hostname: 'study-tool-amaes.pages.dev' });
    portalHarness.runScript();
    await portalHarness.flush();

    expect(portalHarness.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();
    expect(portalHarness.doc.documentElement.getAttribute('data-amaes-discontinued-notice')).toBeNull();
    expect(portalHarness.getConfigFetchCount()).toBe(0);

    for (const host of ['semestral.amaes.com', 'semestralexam.amaes.com']) {
      const moodleHarness = createUserscriptHarness({ hostname: host });
      moodleHarness.runScript();
      moodleHarness.runScript();
      await moodleHarness.flush();

      expect(moodleHarness.getConfigFetchCount()).toBe(1);
      expect(moodleHarness.doc.documentElement.getAttribute('data-amaes-discontinued-notice')).toBe('1');
      const notices = moodleHarness.doc.body.children.filter((c) => c.id === 'amaes-legacy-discontinued-notice');
      expect(notices).toHaveLength(1);
      const styles = moodleHarness.doc.head.children.filter((c) => c.id === 'amaes-legacy-discontinued-style');
      expect(styles).toHaveLength(1);
    }
  });

  it('renders standalone banner from /v1/config defaults and falls back cleanly on network errors', async () => {
    const okHarness = createUserscriptHarness({
      gmConfigResponse: {
        status: 200,
        body: {
          links: { extension: 'https://study-tool-amaes.pages.dev/install' },
        },
      },
    });
    okHarness.runScript();
    await okHarness.flush();

    const notice = okHarness.doc.getElementById('amaes-legacy-discontinued-notice');
    expect(notice).not.toBeNull();
    expect(notice?.getAttribute('data-notice-mode')).toBe('standalone');
    expect(okHarness.doc.getElementById('amaes-legacy-discontinued-notice-title')?.textContent).toBe(
      'AMAES Toolkit userscript is discontinued',
    );
    expect(okHarness.doc.getElementById('amaes-legacy-discontinued-notice-body')?.textContent).toContain(
      'official MV3 browser extension',
    );
    const cta = okHarness.doc.getElementById('amaes-legacy-discontinued-notice-cta');
    expect(cta?.textContent).toBe('Get Official Extension');
    expect(cta?.href).toBe('https://study-tool-amaes.pages.dev/install');
    expect(cta?.target).toBe('_blank');
    expect(cta?.rel).toBe('noopener noreferrer');
    expect(okHarness.doc.getElementById('amaes-legacy-discontinued-notice-dismiss')).not.toBeNull();

    const offlineHarness = createUserscriptHarness({
      useGmRequest: false,
      fetchConfigResponse: { reject: true },
    });
    offlineHarness.runScript();
    await offlineHarness.flush();

    const fallbackNotice = offlineHarness.doc.getElementById('amaes-legacy-discontinued-notice');
    expect(fallbackNotice?.getAttribute('data-notice-mode')).toBe('standalone');
    expect(offlineHarness.doc.getElementById('amaes-legacy-discontinued-notice-cta')?.href).toBe(
      'https://study-tool-amaes.pages.dev/install',
    );
  });

  it('enforces type-safe config fallback, https-only CTA sanitization, and XSS-safe textContent rendering', async () => {
    const xssPayload = '<img src=x onerror=alert(1)><script>window.pwned=1</script>';
    const badTypesHarness = createUserscriptHarness({
      gmConfigResponse: {
        status: 200,
        body: {
          links: { extension: 'http://insecure.example/ext' },
          userscriptNotice: {
            enabled: 'false',
            dismissible: 0,
            standaloneTitle: null,
            standaloneBody: 42,
            standaloneCtaLabel: '   ',
            standaloneCtaUrl: 'javascript:alert(1)',
          },
        },
      },
    });
    badTypesHarness.runScript();
    await badTypesHarness.flush();

    expect(badTypesHarness.doc.getElementById('amaes-legacy-discontinued-notice')).not.toBeNull();
    expect(badTypesHarness.doc.getElementById('amaes-legacy-discontinued-notice-title')?.textContent).toBe(
      'AMAES Toolkit userscript is discontinued',
    );
    expect(badTypesHarness.doc.getElementById('amaes-legacy-discontinued-notice-body')?.textContent).toContain(
      'Install the official MV3 browser extension',
    );
    expect(badTypesHarness.doc.getElementById('amaes-legacy-discontinued-notice-cta')?.textContent).toBe(
      'Get Official Extension',
    );
    expect(badTypesHarness.doc.getElementById('amaes-legacy-discontinued-notice-cta')?.href).toBe(
      'https://study-tool-amaes.pages.dev/install',
    );
    expect(badTypesHarness.doc.getElementById('amaes-legacy-discontinued-notice-dismiss')).not.toBeNull();

    const xssHarness = createUserscriptHarness({
      gmConfigResponse: {
        status: 200,
        body: {
          userscriptNotice: {
            standaloneTitle: xssPayload,
            standaloneBody: `Body ${xssPayload}`,
            standaloneCtaLabel: `CTA ${xssPayload}`,
            standaloneCtaUrl: 'https://study-tool-amaes.pages.dev/custom-install',
          },
        },
      },
    });
    xssHarness.runScript();
    await xssHarness.flush();

    expect(xssHarness.doc.unsafeHtmlWrites).toBe(0);
    const notice = xssHarness.doc.getElementById('amaes-legacy-discontinued-notice')!;
    expect(notice.querySelectorAllTags('script')).toHaveLength(0);
    expect(notice.querySelectorAllTags('img')).toHaveLength(0);
    expect(xssHarness.doc.getElementById('amaes-legacy-discontinued-notice-title')?.textContent).toBe(xssPayload);
    expect(xssHarness.doc.getElementById('amaes-legacy-discontinued-notice-cta')?.href).toBe(
      'https://study-tool-amaes.pages.dev/custom-install',
    );
  });

  it('detects synchronous MV3 extension markers and switches between compact and suppress modes', async () => {
    const markerSetups: Array<(doc: MockDocument) => void> = [
      (doc) => {
        doc.documentElement.dataset.amaesExtensionActive = '1';
      },
      (doc) => {
        doc.documentElement.setAttribute('data-amaes-toolkit-version', '0.1.10');
      },
      (doc) => {
        const panel = doc.createElement('div');
        panel.id = 'amaes-toolkit-panel';
        doc.body.appendChild(panel);
      },
      (doc) => {
        const panel = doc.createElement('div');
        panel.id = 'amaes-panel';
        doc.body.appendChild(panel);
      },
      (doc) => {
        const notice = doc.createElement('div');
        notice.id = 'amaes-migration-notice';
        doc.body.appendChild(notice);
      },
    ];

    for (const setupBeforeBoot of markerSetups) {
      const compactHarness = createUserscriptHarness({
        setupBeforeBoot,
        gmConfigResponse: {
          status: 200,
          body: {
            userscriptNotice: {
              extensionActiveMode: 'compact',
              extensionActiveTitle: 'MV3 Detected',
              extensionActiveBody: 'Remove old userscript.',
            },
          },
        },
      });
      compactHarness.runScript();
      await compactHarness.flush();

      const notice = compactHarness.doc.getElementById('amaes-legacy-discontinued-notice');
      expect(notice?.getAttribute('data-notice-mode')).toBe('compact');
      expect(compactHarness.doc.getElementById('amaes-legacy-discontinued-notice-title')?.textContent).toBe(
        'MV3 Detected',
      );
      expect(compactHarness.doc.getElementById('amaes-legacy-discontinued-notice-cta')).toBeNull();
    }

    for (const mode of ['suppress', 'none', 'hidden']) {
      const suppressHarness = createUserscriptHarness({
        setupBeforeBoot: markerSetups[0],
        gmConfigResponse: {
          status: 200,
          body: {
            userscriptNotice: {
              extensionActiveMode: mode,
            },
          },
        },
      });
      suppressHarness.runScript();
      await suppressHarness.flush();

      expect(suppressHarness.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();
    }
  });

  it('handles late async MV3 extension injection via MutationObserver and amaes-toolkit-detected and tears down watchers', async () => {
    // 1. MutationObserver transitions standalone -> compact and disconnects observer + listener
    const observerHarness = createUserscriptHarness({
      gmConfigResponse: {
        status: 200,
        body: {
          userscriptNotice: { extensionActiveMode: 'compact' },
        },
      },
    });
    observerHarness.runScript();
    await observerHarness.flush();

    expect(
      observerHarness.doc.getElementById('amaes-legacy-discontinued-notice')?.getAttribute('data-notice-mode'),
    ).toBe('standalone');
    expect(observerHarness.doc.observers.some((o) => o.active)).toBe(true);
    expect(observerHarness.doc.listeners.get('amaes-toolkit-detected')?.length).toBe(1);

    // Simulate content.ts completing migrateLegacyUserscriptStorage and setting dataset.amaesExtensionActive = '1'
    observerHarness.doc.documentElement.dataset.amaesExtensionActive = '1';

    expect(
      observerHarness.doc.getElementById('amaes-legacy-discontinued-notice')?.getAttribute('data-notice-mode'),
    ).toBe('compact');
    expect(observerHarness.doc.observers.every((o) => !o.active)).toBe(true);
    expect(observerHarness.doc.observers[0]?.disconnectCount).toBe(1);
    expect(observerHarness.doc.listeners.get('amaes-toolkit-detected')?.length || 0).toBe(0);

    // 2. amaes-toolkit-detected event transitions standalone -> removed in suppress mode
    const eventHarness = createUserscriptHarness({
      gmConfigResponse: {
        status: 200,
        body: {
          userscriptNotice: { extensionActiveMode: 'suppress' },
        },
      },
    });
    eventHarness.runScript();
    await eventHarness.flush();

    expect(
      eventHarness.doc.getElementById('amaes-legacy-discontinued-notice')?.getAttribute('data-notice-mode'),
    ).toBe('standalone');

    eventHarness.doc.dispatchEvent(new MockEvent('amaes-toolkit-detected', { detail: { version: '0.1.10' } }));
    expect(eventHarness.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();
    expect(eventHarness.doc.observers.every((o) => !o.active)).toBe(true);
    expect(eventHarness.doc.listeners.get('amaes-toolkit-detected')?.length || 0).toBe(0);

    // 3. Late /v1/config with enabled: false removes already-rendered notice and tears down watchers
    const lateDisableHarness = createUserscriptHarness({
      gmConfigResponse: {
        status: 200,
        body: {
          userscriptNotice: { enabled: false },
        },
      },
    });
    lateDisableHarness.runScript();
    expect(
      lateDisableHarness.doc.getElementById('amaes-legacy-discontinued-notice')?.getAttribute('data-notice-mode'),
    ).toBe('standalone');

    await lateDisableHarness.flush();
    expect(lateDisableHarness.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();
    expect(lateDisableHarness.doc.observers.every((o) => !o.active)).toBe(true);
    expect(lateDisableHarness.doc.listeners.get('amaes-toolkit-detected')?.length || 0).toBe(0);
  });

  it('has zero DOM marker collisions with extension/entrypoints/content.ts', async () => {
    const harness = createUserscriptHarness();
    harness.runScript();
    await harness.flush();

    const doc = harness.doc;
    expect(doc.documentElement.dataset.amaesUserscriptActive).toBeUndefined();
    expect(doc.documentElement.getAttribute('data-amaes-toolkit-version')).toBeNull();
    expect(doc.documentElement.dataset.amaesExtensionActive).toBeUndefined();
    expect(doc.documentElement.getAttribute('data-amaes-discontinued-notice')).toBe('1');

    for (const forbiddenId of [
      'amaes-panel',
      'amaes-toolkit-panel',
      'amaes-migration-notice',
      'amaes-toast-notification',
      'amaes-panel-backdrop',
      'amaes-compat-banner',
      'amaes-toolkit-root',
    ]) {
      expect(doc.getElementById(forbiddenId)).toBeNull();
    }

    const classes = doc.documentElement.collectClassNames();
    expect(classes.some((c) => c.startsWith('amaes-'))).toBe(false);

    // Exact collision check performed by extension/entrypoints/content.ts:
    const legacyActiveInContentTs =
      doc.documentElement.dataset.amaesUserscriptActive === '1' ||
      Boolean(doc.getElementById('amaes-panel')) ||
      Boolean(doc.getElementById('amaes-toolkit-panel'));
    expect(legacyActiveInContentTs).toBe(false);
  });

  it('persists dismissal signature including CTA fields and re-surfaces when remote config changes', async () => {
    const initialConfig = {
      links: { extension: 'https://study-tool-amaes.pages.dev/install' },
      userscriptNotice: {
        standaloneTitle: 'Notice v1',
        standaloneBody: 'Body v1',
        standaloneCtaLabel: 'Install v1',
        standaloneCtaUrl: 'https://study-tool-amaes.pages.dev/v1',
        extensionActiveMode: 'compact',
      },
    };

    const firstRun = createUserscriptHarness({
      gmConfigResponse: { status: 200, body: initialConfig },
    });
    firstRun.runScript();
    await firstRun.flush();

    const dismissBtn = firstRun.doc.getElementById('amaes-legacy-discontinued-notice-dismiss');
    expect(dismissBtn).not.toBeNull();
    dismissBtn!.click();

    expect(firstRun.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();
    const savedSig = firstRun.storageMap.get('amaes_legacy_notice_dismissed_sig');
    expect(savedSig).toBe('standalone|Notice v1|Body v1|Install v1|https://study-tool-amaes.pages.dev/v1');

    // Reload with identical config -> stays dismissed
    const secondRun = createUserscriptHarness({
      initialLocalStorage: { amaes_legacy_notice_dismissed_sig: savedSig! },
      gmConfigResponse: { status: 200, body: initialConfig },
    });
    secondRun.runScript();
    await secondRun.flush();
    expect(secondRun.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();

    // Reload with changed CTA URL -> re-surfaces
    const changedCtaRun = createUserscriptHarness({
      initialLocalStorage: { amaes_legacy_notice_dismissed_sig: savedSig! },
      gmConfigResponse: {
        status: 200,
        body: {
          ...initialConfig,
          userscriptNotice: {
            ...initialConfig.userscriptNotice,
            standaloneCtaUrl: 'https://study-tool-amaes.pages.dev/v2',
          },
        },
      },
    });
    changedCtaRun.runScript();
    await changedCtaRun.flush();
    expect(changedCtaRun.doc.getElementById('amaes-legacy-discontinued-notice')).not.toBeNull();

    // Reload with extension active (mode switches standalone -> compact) -> re-surfaces
    const modeChangeRun = createUserscriptHarness({
      initialLocalStorage: { amaes_legacy_notice_dismissed_sig: savedSig! },
      setupBeforeBoot: (doc) => {
        doc.documentElement.dataset.amaesExtensionActive = '1';
      },
      gmConfigResponse: { status: 200, body: initialConfig },
    });
    modeChangeRun.runScript();
    await modeChangeRun.flush();
    expect(
      modeChangeRun.doc.getElementById('amaes-legacy-discontinued-notice')?.getAttribute('data-notice-mode'),
    ).toBe('compact');
  });

  it('keeps notice dismissed in memory across config re-evaluations when localStorage throws SecurityError', async () => {
    for (const behavior of ['throw_getter', 'throw_methods'] as const) {
      const harness = createUserscriptHarness({
        localStorageBehavior: behavior,
        gmConfigResponse: { manual: true },
      });
      harness.runScript();

      const dismissBtn = harness.doc.getElementById('amaes-legacy-discontinued-notice-dismiss');
      expect(dismissBtn).not.toBeNull();
      dismissBtn!.click();

      expect(harness.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();

      // Simulate /v1/config resolving afterward with default/identical notice fields (re-invokes renderOrUpdate)
      harness.resolveManualConfig({
        status: 200,
        body: {
          links: { extension: 'https://study-tool-amaes.pages.dev/install' },
          userscriptNotice: {},
        },
      });
      await harness.flush();

      expect(harness.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();
    }

    // Also verify compact transition after SecurityError dismissal re-surfaces only when view signature changes
    const modeFlipHarness = createUserscriptHarness({
      localStorageBehavior: 'throw_getter',
      gmConfigResponse: { manual: true },
    });
    modeFlipHarness.runScript();
    modeFlipHarness.doc.getElementById('amaes-legacy-discontinued-notice-dismiss')!.click();
    expect(modeFlipHarness.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();

    modeFlipHarness.resolveManualConfig({
      status: 200,
      body: {
        userscriptNotice: {
          standaloneTitle: 'Updated Remote Title',
        },
      },
    });
    await modeFlipHarness.flush();
    expect(modeFlipHarness.doc.getElementById('amaes-legacy-discontinued-notice-title')?.textContent).toBe(
      'Updated Remote Title',
    );
  });

  it('prioritizes inMemoryDismissedSig over stale localStorage.getItem when setItem throws QuotaExceededError', async () => {
    const staleSig = 'standalone|Stale Title|Stale Body|Stale CTA|https://study-tool-amaes.pages.dev/stale';
    const harness = createUserscriptHarness({
      initialLocalStorage: { amaes_legacy_notice_dismissed_sig: staleSig },
      localStorageBehavior: 'throw_set_with_stale',
      gmConfigResponse: { manual: true },
    });
    harness.runScript();

    const dismissBtn = harness.doc.getElementById('amaes-legacy-discontinued-notice-dismiss');
    expect(dismissBtn).not.toBeNull();
    dismissBtn!.click();

    expect(harness.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();
    expect(harness.storageMap.get('amaes_legacy_notice_dismissed_sig')).toBe(staleSig);

    // Re-evaluate renderOrUpdate via /v1/config resolution; inMemoryDismissedSig must prevent stale storage from resurrecting notice
    harness.resolveManualConfig({
      status: 200,
      body: {
        links: { extension: 'https://study-tool-amaes.pages.dev/install' },
        userscriptNotice: {},
      },
    });
    await harness.flush();

    expect(harness.doc.getElementById('amaes-legacy-discontinued-notice')).toBeNull();
  });
});
