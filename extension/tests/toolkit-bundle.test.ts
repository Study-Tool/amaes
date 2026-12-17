import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

function extractFunctionFromBundle(code: string, fnName: string): string {
  const signature = `function ${fnName}(`;
  const start = code.indexOf(signature);
  if (start === -1) {
    throw new Error(`Function ${fnName} not found in toolkit-bundle.js`);
  }
  const openBrace = code.indexOf('{', start);
  if (openBrace === -1) {
    throw new Error(`Opening brace for ${fnName} not found`);
  }
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  for (let i = openBrace; i < code.length; i += 1) {
    const ch = code[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === '`') inTemplate = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === '`') {
      inTemplate = true;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return code.slice(start, i + 1);
      }
    }
  }
  throw new Error(`Unbalanced braces while extracting ${fnName}`);
}

function createTelemetryHarness(options: {
  toolkitStoreInit?: Record<string, string>;
  localStoreInit?: Record<string, string>;
  useGmRequest?: boolean;
} = {}) {
  const bundlePath = path.resolve(import.meta.dirname, '..', 'utils', 'toolkit-bundle.js');
  const code = fs.readFileSync(bundlePath, 'utf8');

  const toolkitMap = new Map<string, string>(Object.entries(options.toolkitStoreInit || {}));
  const localMap = new Map<string, string>(Object.entries(options.localStoreInit || {}));
  const networkCalls: Array<{ transport: 'gm' | 'fetch'; method: string; url: string; body: Record<string, unknown> }> = [];

  const toolkitStorage = {
    get: (k: string) => (toolkitMap.has(k) ? toolkitMap.get(k)! : null),
    set: (k: string, v: string) => {
      toolkitMap.set(k, String(v));
    },
  };

  const localStorageMock = {
    getItem: (k: string) => (localMap.has(k) ? localMap.get(k)! : null),
    setItem: (k: string, v: string) => {
      localMap.set(k, String(v));
    },
    removeItem: (k: string) => {
      localMap.delete(k);
    },
  };

  const gmRequestMock = options.useGmRequest === false
    ? undefined
    : (req: { method: string; url: string; data: string; onload?: () => void }) => {
        networkCalls.push({
          transport: 'gm',
          method: req.method,
          url: req.url,
          body: JSON.parse(req.data),
        });
        req.onload?.();
      };

  const fetchMock = async (url: string, init?: { method?: string; body?: string }) => {
    networkCalls.push({
      transport: 'fetch',
      method: init?.method || 'GET',
      url,
      body: init?.body ? JSON.parse(init.body) : {},
    });
    return { ok: true, status: 200 };
  };

  const context = vm.createContext({
    SCRIPT_VERSION: 'v0.1.12',
    COMMUNITY_RELAY_URL: 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev',
    communityRelayUrl: undefined,
    fastQuizMode: true,
    sessionQuizzesSolved: 0,
    toolkitStorage,
    localStorage: localStorageMock,
    GM_xmlhttpRequest: gmRequestMock,
    fetch: fetchMock,
    Date,
    Math,
    JSON,
    crypto: { randomUUID: () => '11111111-2222-4333-8444-555555555555' },
  });

  const extracted = [
    extractFunctionFromBundle(code, 'getAnonymousInstallId'),
    extractFunctionFromBundle(code, 'isTelemetryOptInEnabled'),
    extractFunctionFromBundle(code, 'dispatchUsageTelemetry'),
    extractFunctionFromBundle(code, 'sendPassiveTelemetryPulse'),
    'globalThis.__telemetryApi = { isTelemetryOptInEnabled, sendPassiveTelemetryPulse };',
  ].join('\n\n');

  vm.runInContext(extracted, context, { filename: 'toolkit-bundle-telemetry-slice.js' });

  const api = context.__telemetryApi as {
    isTelemetryOptInEnabled: () => boolean;
    sendPassiveTelemetryPulse: () => void;
  };

  return {
    ...api,
    networkCalls,
    toolkitMap,
    localMap,
  };
}

describe('toolkit-bundle', () => {
  it('contains zero legacy Acads-Tools/amaestoolkit/GreasyFork references and uses Cloudflare v0.1.12 endpoints', () => {
    const bundlePath = path.resolve(import.meta.dirname, '..', 'utils', 'toolkit-bundle.js');
    const code = fs.readFileSync(bundlePath, 'utf8');

    expect(code).toContain('const SCRIPT_VERSION = "v0.1.12";');
    expect(code).toContain('https://amaes-community-relay.study-tool-amaes-relay.workers.dev');
    expect(code).toContain('https://study-tool-amaes.pages.dev/');
    expect(code).toContain('/v1/config?_t=');
    expect(code).toContain('function getRemoteSelectors()');
    expect(code).toContain('function getRemoteRules()');
    expect(code).toContain('function getRemoteSelector(');
    expect(code).toContain('function applyRemoteStyleOverrides()');
    expect(code).toContain('function persistRemoteConfigPayload(');
    expect(code).not.toMatch(/Acads-Tools|acads-tools|amaestoolkit\.pages\.dev|greasyfork\.org/i);
  });

  it('uses default-on telemetry with strict opt-out checks instead of === true opt-in gating', () => {
    const bundlePath = path.resolve(import.meta.dirname, '..', 'utils', 'toolkit-bundle.js');
    const code = fs.readFileSync(bundlePath, 'utf8');

    expect(code).not.toContain("toolkitStorage.get('amaes_telemetry_opt_in') === 'true'");
    expect(code).not.toContain("localStorage.getItem('amaes_telemetry_opt_in') === 'true'");
    expect(code).toContain("!== 'false'");
    expect(code).toContain("if (stored === 'false') return false;");
    expect(code).toContain("if (localVal === 'false') return false;");
    expect(code).toContain("!(typeof localStorage !== 'undefined' && localStorage.getItem('amaes_telemetry_opt_in') === 'false')");
  });

  it('fires passive telemetry pulse by default when unset and suppresses requests when opted out', async () => {
    const defaultHarness = createTelemetryHarness();
    expect(defaultHarness.isTelemetryOptInEnabled()).toBe(true);
    defaultHarness.sendPassiveTelemetryPulse();
    expect(defaultHarness.networkCalls).toHaveLength(1);
    expect(defaultHarness.networkCalls[0]).toMatchObject({
      transport: 'gm',
      method: 'POST',
      url: 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev/telemetry',
      body: {
        anon_id: '11111111-2222-4333-8444-555555555555',
        version: '0.1.12',
        event: 'heartbeat',
        session_quizzes_solved: 0,
        fast_mode_enabled: true,
      },
    });
    expect(defaultHarness.localMap.has('amaes_last_telemetry_ping')).toBe(true);

    const toolkitOptOutHarness = createTelemetryHarness({
      toolkitStoreInit: { amaes_telemetry_opt_in: 'false' },
    });
    expect(toolkitOptOutHarness.isTelemetryOptInEnabled()).toBe(false);
    toolkitOptOutHarness.sendPassiveTelemetryPulse();
    expect(toolkitOptOutHarness.networkCalls).toHaveLength(0);

    const localOptOutHarness = createTelemetryHarness({
      localStoreInit: { amaes_telemetry_opt_in: 'false' },
      useGmRequest: false,
    });
    expect(localOptOutHarness.isTelemetryOptInEnabled()).toBe(false);
    localOptOutHarness.sendPassiveTelemetryPulse();
    await Promise.resolve();
    expect(localOptOutHarness.networkCalls).toHaveLength(0);
  });

  it('boots cleanly on the portal host without throwing', async () => {
    const attrs: Record<string, string> = {};
    const events: string[] = [];

    vi.stubGlobal('window', {
      location: { hostname: 'study-tool-amaes.pages.dev', pathname: '/' },
    });
    vi.stubGlobal('document', {
      readyState: 'complete',
      documentElement: {
        setAttribute: (k: string, v: string) => {
          attrs[k] = v;
        },
      },
      dispatchEvent: (ev: { type: string }) => {
        events.push(ev.type);
      },
      getElementById: () => null,
      addEventListener: () => {},
    });
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    });
    vi.stubGlobal('CustomEvent', class {
      type: string;
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type;
        this.detail = init?.detail;
      }
    });

    const { bootToolkit } = await import('../utils/toolkit-bundle.js');
    bootToolkit({
      GM_getValue: (_k: string, d?: unknown) => d,
      GM_setValue: async () => {},
      GM_deleteValue: async () => {},
      GM_setClipboard: () => {},
      GM_notification: () => {},
      GM_xmlhttpRequest: () => {},
    });

    expect(attrs['data-amaes-toolkit-version']).toBe('0.1.12');
    expect(events).toContain('amaes-toolkit-detected');
    vi.unstubAllGlobals();
  });

  it('matches deterministic output of build-toolkit-bundle.mjs against current toolkit-src/', () => {
    const extRoot = path.resolve(import.meta.dirname, '..');
    const realBundlePath = path.join(extRoot, 'utils', 'toolkit-bundle.js');
    const realScriptPath = path.join(extRoot, 'scripts', 'build-toolkit-bundle.mjs');
    const realToolkitSrc = path.join(extRoot, 'toolkit-src');

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'amaes-bundle-parity-'));
    try {
      const tmpScripts = path.join(tmpRoot, 'scripts');
      const tmpUtils = path.join(tmpRoot, 'utils');
      fs.mkdirSync(tmpScripts, { recursive: true });
      fs.mkdirSync(tmpUtils, { recursive: true });

      const tmpScriptPath = path.join(tmpScripts, 'build-toolkit-bundle.mjs');
      fs.copyFileSync(realScriptPath, tmpScriptPath);
      fs.symlinkSync(realToolkitSrc, path.join(tmpRoot, 'toolkit-src'), 'dir');

      execFileSync(process.execPath, [tmpScriptPath], { cwd: tmpRoot, stdio: 'pipe' });

      const generatedBundle = fs.readFileSync(path.join(tmpUtils, 'toolkit-bundle.js'), 'utf8');
      const committedBundle = fs.readFileSync(realBundlePath, 'utf8');
      expect(committedBundle).toBe(generatedBundle);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
