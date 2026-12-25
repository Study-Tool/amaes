import { describe, expect, it } from 'vitest';
import {
  CONFIG_CACHE_KEY,
  DEFAULT_REMOTE_CONFIG,
  getBrowserUpdateGuide,
  getDynamicConfig,
  isUpdateAvailable,
  type StorageLike,
} from '../utils/config';

function createMemoryStorage(initial: Record<string, unknown> = {}): StorageLike {
  const store = { ...initial };
  return {
    async get(key: string) {
      return key in store ? { [key]: store[key] } : {};
    },
    async set(items: Record<string, unknown>) {
      Object.assign(store, items);
    },
  };
}

describe('getDynamicConfig', () => {
  it('fetches remote config including flags and selectors and caches it', async () => {
    const storage = createMemoryStorage();
    let fetchCalls = 0;
    const mockFetch = (async () => {
      fetchCalls += 1;
      return new Response(
        JSON.stringify({
          minVersion: '0.1.0',
          latestVersion: '0.2.0',
          links: {
            homepage: 'https://study-tool-amaes.pages.dev/',
            support: 'https://github.com/Study-Tool/amaes/issues',
            repo: 'https://codeberg.org/new-org/amaes-toolkit',
            database: 'https://codeberg.org/new-org/database',
            mirror: 'https://gitlab.com/new-org/amaes-toolkit',
            extension: 'https://study-tool-amaes.pages.dev/install',
            logo: 'https://study-tool-amaes.pages.dev/assets/amaes-toolkit-logo.png',
          },
          flags: { autoQuiz: true, aiSolver: false },
          selectors: { quizForm: '#responseform' },
          rules: { copyCardCollapseMinItems: 3, restrictedCourses: ['GE6301'] },
          themeVars: { '--amaes-embed-radius': '8px' },
          cssRules: { '.amaes-answer-copy-card': { 'font-size': '13px' } },
          announcement: 'Migrated to new org',
          updatedAt: '2026-11-16T00:00:00Z',
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const first = await getDynamicConfig(storage, mockFetch, 1_000);
    expect(fetchCalls).toBe(1);
    expect(first.links.repo).toBe('https://codeberg.org/new-org/amaes-toolkit');
    expect(first.flags?.aiSolver).toBe(false);
    expect(first.selectors?.quizForm).toBe('#responseform');
    expect(first.rules?.copyCardCollapseMinItems).toBe(3);
    expect(first.themeVars?.['--amaes-embed-radius']).toBe('8px');
    expect(first.announcement).toBe('Migrated to new org');

    // Second call within 5m TTL uses cache without fetching; call after TTL refreshes.
    const second = await getDynamicConfig(storage, mockFetch, 2_000);
    expect(fetchCalls).toBe(1);
    expect(second.links.database).toBe('https://codeberg.org/new-org/database');

    await getDynamicConfig(storage, mockFetch, 400_000);
    expect(fetchCalls).toBe(2);
  });

  it('falls back to stale cache or defaults if network fails', async () => {
    const storage = createMemoryStorage({
      [CONFIG_CACHE_KEY]: {
        fetchedAt: 1,
        config: {
          ...DEFAULT_REMOTE_CONFIG,
          links: {
            ...DEFAULT_REMOTE_CONFIG.links,
            repo: 'https://stale-mirror.example/repo',
          },
        },
      },
    });
    const failingFetch = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;

    const result = await getDynamicConfig(storage, failingFetch, 999_999_999);
    expect(result.links.repo).toBe('https://stale-mirror.example/repo');
  });
});

describe('update helpers', () => {
  it('compares semver versions accurately', () => {
    expect(isUpdateAvailable('0.1.2', '0.1.3')).toBe(true);
    expect(isUpdateAvailable('0.1.2', 'v0.2.0')).toBe(true);
    expect(isUpdateAvailable('0.1.2', '0.1.2')).toBe(false);
    expect(isUpdateAvailable('0.1.2', '0.1.1')).toBe(false);
  });

  it('returns browser-specific update instructions and extensions URLs', () => {
    const chrome = getBrowserUpdateGuide('Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36');
    expect(chrome.extensionsUrl).toBe('chrome://extensions');
    expect(chrome.steps.length).toBe(3);

    const edge = getBrowserUpdateGuide('Mozilla/5.0 Chrome/130.0.0.0 Edg/130.0.0.0');
    expect(edge.extensionsUrl).toBe('edge://extensions');

    const firefox = getBrowserUpdateGuide('Mozilla/5.0 Gecko/20100101 Firefox/132.0');
    expect(firefox.extensionsUrl).toBe('about:debugging#/runtime/this-firefox');
  });

  it('keeps MV3 host_permissions least-privilege and moves AI/external hosts to optional_host_permissions', async () => {
    const { default: wxtConfig } = await import('../wxt.config');
    const manifest = (typeof wxtConfig.manifest === 'function' ? {} : wxtConfig.manifest) as {
      host_permissions?: string[];
      optional_host_permissions?: string[];
    };
    const required = manifest.host_permissions || [];
    const optional = manifest.optional_host_permissions || [];

    expect(required).toContain('https://semestral.amaes.com/*');
    expect(required).toContain('https://study-tool-amaes.pages.dev/*');
    expect(required).not.toContain('https://api.openai.com/*');
    expect(required).not.toContain('https://api.anthropic.com/*');
    expect(required).not.toContain('https://generativelanguage.googleapis.com/*');
    expect(optional).toContain('https://api.openai.com/*');
    expect(optional).toContain('https://api.anthropic.com/*');
    expect(optional).toContain('https://generativelanguage.googleapis.com/*');
  });
});
