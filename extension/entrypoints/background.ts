import { API_BASE_URL, getDynamicConfig } from '../utils/config';
import type { RelayFetchRequest, RelayFetchResponse } from '../utils/api';
import {
  lookupUncategorizedBatch,
  MAX_UNCATEGORIZED_BATCH_SIZE,
  type UncategorizedMatch,
} from '../utils/uncategorized-db';

const CONFIG_ALARM_NAME = 'amaes-refresh-config';

interface GmXhrMessage {
  type: 'GM_XHR';
  requestId?: string;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  data?: string | null;
  timeout?: number;
  responseType?: 'text' | 'json' | 'blob';
}

const OPTIONAL_AI_ORIGINS = [
  'https://generativelanguage.googleapis.com/*',
  'https://api.anthropic.com/*',
  'https://api.openai.com/*',
];

function getOriginPattern(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return `${parsed.origin}/*`;
  } catch {
    return null;
  }
}

interface HostPermissionMessage {
  type: 'CHECK_HOST_PERMISSION' | 'REQUEST_HOST_PERMISSION';
  origins?: string[];
  url?: string;
}

interface GmXhrAbortMessage {
  type: 'GM_XHR_ABORT';
  requestId?: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

interface ExtNotifyMessage {
  type: 'EXT_NOTIFY';
  title?: string;
  text?: string;
  message?: string;
  id?: string;
  dedupeKey?: string;
}

interface UncategorizedLookupMessage {
  type: 'UNCATEGORIZED_LOOKUP';
  questions?: unknown;
}

const NOTIFY_DEDUPE_WINDOW_MS = 5000;
const notificationTabMap = new Map<string, { tabId?: number; windowId?: number }>();
const recentNotificationKeys = new Map<string, { id: string; timestamp: number }>();
const clearingNotificationIds = new Set<string>();
const activeGmXhrControllers = new Map<string, AbortController>();

function pruneRecentNotificationKeys(now: number) {
  for (const [key, entry] of recentNotificationKeys.entries()) {
    if (now - entry.timestamp >= NOTIFY_DEDUPE_WINDOW_MS) {
      recentNotificationKeys.delete(key);
    }
  }
}

export default defineBackground(() => {
  browser.notifications?.onClicked?.addListener(async (notificationId: string) => {
    const target = notificationTabMap.get(notificationId);
    notificationTabMap.delete(notificationId);
    try {
      if (typeof target?.windowId === 'number') {
        await browser.windows?.update?.(target.windowId, { focused: true });
      }
      if (typeof target?.tabId === 'number') {
        await browser.tabs?.update?.(target.tabId, { active: true });
      }
    } catch {
      // Ignore focus/activation failures if the window or tab was already closed.
    }
    try {
      await browser.notifications?.clear?.(notificationId);
    } catch {
      // Ignore notification clear errors.
    }
  });

  browser.notifications?.onClosed?.addListener((notificationId: string) => {
    if (clearingNotificationIds.has(notificationId)) return;
    notificationTabMap.delete(notificationId);
  });

  browser.tabs?.onRemoved?.addListener((tabId: number) => {
    for (const [notificationId, info] of notificationTabMap.entries()) {
      if (info.tabId === tabId) {
        notificationTabMap.delete(notificationId);
      }
    }
  });

  browser.runtime.onInstalled.addListener(() => {
    void getDynamicConfig(browser.storage.local, fetch, Date.now(), true);
    browser.alarms.create(CONFIG_ALARM_NAME, { periodInMinutes: 15 });
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === CONFIG_ALARM_NAME) {
      void getDynamicConfig(browser.storage.local, fetch, Date.now(), true);
    }
  });

  browser.runtime.onMessage.addListener((
    message: unknown,
    sender?: { tab?: { id?: number; windowId?: number } },
  ) => {
    if (!message || typeof message !== 'object') return;
    const msg = message as { type?: string; forceRefresh?: boolean };

    if (msg.type === 'GET_DYNAMIC_CONFIG') {
      return getDynamicConfig(
        browser.storage.local,
        fetch,
        Date.now(),
        Boolean(msg.forceRefresh),
      )
        .then((config) => ({ ok: true, config }))
        .catch((err) => ({ ok: false, error: String(err?.message || err) }));
    }

    if (msg.type === 'RELAY_FETCH') {
      const req = message as RelayFetchRequest;
      const normalizedPath = req.path.startsWith('/') ? req.path : `/${req.path}`;
      const url = `${API_BASE_URL}${normalizedPath}`;
      return fetch(url, {
        method: req.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-AMAES-Client-Version': browser.runtime.getManifest().version,
          ...(req.headers || {}),
        },
        body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
      })
        .then(async (res): Promise<RelayFetchResponse> => {
          const text = await res.text();
          let data: unknown = text;
          try {
            data = JSON.parse(text);
          } catch {
            // Keep raw text if response is non-JSON.
          }
          return { ok: res.ok, status: res.status, data };
        })
        .catch((err): RelayFetchResponse => ({
          ok: false,
          status: 0,
          data: null,
          error: String(err?.message || err),
        }));
    }

    if (msg.type === 'GM_XHR_ABORT') {
      const req = message as GmXhrAbortMessage;
      const requestId = typeof req.requestId === 'string' ? req.requestId : '';
      if (requestId) {
        const controller = activeGmXhrControllers.get(requestId);
        if (controller) {
          activeGmXhrControllers.delete(requestId);
          controller.abort();
        }
      }
      return Promise.resolve({ ok: true });
    }

    if (msg.type === 'CHECK_HOST_PERMISSION' || msg.type === 'REQUEST_HOST_PERMISSION') {
      const req = message as HostPermissionMessage;
      const origins = Array.isArray(req.origins) && req.origins.length > 0
        ? req.origins.filter((o): o is string => typeof o === 'string' && o.startsWith('https://'))
        : req.url
          ? [getOriginPattern(req.url)].filter((o): o is string => Boolean(o))
          : OPTIONAL_AI_ORIGINS;
      if (origins.length === 0 || !browser.permissions) {
        return Promise.resolve({ ok: true, granted: true, origins });
      }
      const permCall = msg.type === 'REQUEST_HOST_PERMISSION'
        ? (typeof browser.permissions.request === 'function' ? browser.permissions.request({ origins }) : Promise.resolve(true))
        : (typeof browser.permissions.contains === 'function' ? browser.permissions.contains({ origins }) : Promise.resolve(true));
      return Promise.resolve(permCall)
        .then((granted) => ({ ok: true, granted: Boolean(granted), origins }))
        .catch((err) => ({ ok: false, granted: false, origins, error: String(err?.message || err) }));
    }

    if (msg.type === 'GM_XHR') {
      const req = message as GmXhrMessage;
      const requestId = typeof req.requestId === 'string' && req.requestId ? req.requestId : '';
      const method = (req.method || 'GET').toUpperCase();
      const timeoutMs = Number(req.timeout) > 0 ? Number(req.timeout) : 15000;
      const controller = new AbortController();
      if (requestId) {
        activeGmXhrControllers.set(requestId, controller);
      }
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      const cleanHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers || {})) {
        if (k.toLowerCase() === 'cache-control' || k.toLowerCase() === 'pragma') {
          cleanHeaders[k] = v;
        } else {
          cleanHeaders[k] = v;
        }
      }

      return fetch(req.url, {
        method,
        headers: cleanHeaders,
        body: method !== 'GET' && method !== 'HEAD' && req.data != null ? req.data : undefined,
        signal: controller.signal,
      })
        .then(async (res) => {
          const headerLines: string[] = [];
          res.headers.forEach((value, key) => {
            headerLines.push(`${key}: ${value}`);
          });
          if (req.responseType === 'blob') {
            const buf = await res.arrayBuffer();
            return {
              ok: res.ok,
              timedOut: false,
              status: res.status,
              statusText: res.statusText,
              responseText: '',
              responseBase64: arrayBufferToBase64(buf),
              contentType: res.headers.get('content-type') || 'application/octet-stream',
              responseHeaders: headerLines.join('\r\n'),
              finalUrl: res.url || req.url,
            };
          }
          const responseText = await res.text();
          return {
            ok: res.ok,
            timedOut: false,
            status: res.status,
            statusText: res.statusText,
            responseText,
            responseHeaders: headerLines.join('\r\n'),
            finalUrl: res.url || req.url,
          };
        })
        .catch((err) => ({
          ok: false,
          timedOut,
          aborted: !timedOut && controller.signal.aborted,
          status: 0,
          statusText: String(err?.message || err),
          responseText: '',
          responseHeaders: '',
          finalUrl: req.url,
          error: String(err?.message || err),
        }))
        .finally(() => {
          clearTimeout(timer);
          if (requestId) {
            activeGmXhrControllers.delete(requestId);
          }
        });
    }

    if (msg.type === 'EXT_NOTIFY') {
      const note = message as ExtNotifyMessage;
      const title = note.title || 'AMAES Toolkit';
      const bodyText = note.text ?? note.message ?? '';
      const dedupeKey = note.dedupeKey || `${title}::${bodyText}`;
      const now = Date.now();
      pruneRecentNotificationKeys(now);

      const tabInfo = {
        tabId: sender?.tab?.id,
        windowId: sender?.tab?.windowId,
      };

      const existing = recentNotificationKeys.get(dedupeKey);
      if (existing && now - existing.timestamp < NOTIFY_DEDUPE_WINDOW_MS) {
        if (typeof tabInfo.tabId === 'number' || typeof tabInfo.windowId === 'number') {
          notificationTabMap.set(existing.id, tabInfo);
        }
        return Promise.resolve({ ok: true, deduped: true, id: existing.id });
      }

      const explicitId = typeof note.id === 'string' && note.id.trim() ? note.id.trim() : '';
      const notificationId =
        explicitId || `amaes-notify-${now}-${Math.random().toString(36).slice(2, 8)}`;

      recentNotificationKeys.set(dedupeKey, { id: notificationId, timestamp: now });
      notificationTabMap.set(notificationId, tabInfo);

      if (browser.notifications?.create) {
        const options = {
          type: 'basic' as const,
          iconUrl: browser.runtime.getURL('/icon/128.png'),
          title,
          message: bodyText,
        };
        void (async () => {
          if (explicitId && browser.notifications?.clear) {
            clearingNotificationIds.add(notificationId);
            try {
              await browser.notifications.clear(notificationId).catch(() => {});
            } finally {
              clearingNotificationIds.delete(notificationId);
            }
            notificationTabMap.set(notificationId, tabInfo);
          }
          await browser.notifications.create(notificationId, options);
        })().catch(() => {});
      }
      return Promise.resolve({ ok: true, id: notificationId });
    }

    if (msg.type === 'UNCATEGORIZED_LOOKUP') {
      const req = message as UncategorizedLookupMessage;
      const questions = Array.isArray(req.questions)
        ? req.questions
            .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
            .slice(0, MAX_UNCATEGORIZED_BATCH_SIZE)
        : [];
      if (questions.length === 0) {
        return Promise.resolve({
          ok: true,
          matches: {} as Record<string, UncategorizedMatch>,
        });
      }
      return lookupUncategorizedBatch(questions)
        .then((matches) => ({ ok: true, matches }))
        .catch(() => ({
          ok: false,
          matches: {} as Record<string, UncategorizedMatch>,
        }));
    }

    return;
  });
});
