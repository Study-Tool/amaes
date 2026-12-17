export const UNCATEGORIZED_DB_NAME = 'amaes_uncategorized_db';
export const UNCATEGORIZED_STORE_NAME = 'archive';
export const UNCATEGORIZED_CACHE_KEY = 'v1';
export const UNCATEGORIZED_DB_VERSION = 1;
export const TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const MAX_UNCATEGORIZED_BATCH_SIZE = 100;

export const UNCATEGORIZED_SOURCE_URLS = [
  'https://study-tool-amaes.pages.dev/data/courses/UNCATEGORIZED.json',
  'https://raw.githubusercontent.com/Study-Tool/database/main/data/archive/_uncategorized.json',
] as const;

export interface UncategorizedEntry {
  question: string;
  answer: string;
  verified?: boolean;
  source?: string;
  evidenceType?: string;
  conflicted?: boolean;
  truncated?: boolean;
  excelDateSuspect?: boolean;
}

export interface UncategorizedMatch {
  question: string;
  answer: string;
  verified: false;
  source: 'uncategorized_archive';
  evidenceType: 'uncategorized_fallback';
}

export interface UncategorizedCacheRecord {
  savedAt: number;
  entries: UncategorizedEntry[];
}

export interface UncategorizedDbOptions {
  indexedDB?: IDBFactory | null;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  urls?: readonly string[];
  ttlMs?: number;
}

const BARE_BOOLEAN_ANSWERS = new Set(['true', 'false', 't', 'f']);

export function normalizeQuestionKey(text: string | null | undefined): string {
  if (!text) return '';
  return String(text)
    .replace(/[\u00a0\u200b\u200c\u200d\ufeff]+/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.:?!;,]+$/, '')
    .trim();
}

function normalizeAnswerForComparison(text: string | null | undefined): string {
  if (!text) return '';
  return String(text)
    .replace(/[\u00a0\u200b\u200c\u200d\ufeff]+/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.:?!;,]+$/, '')
    .trim();
}

export function isEligibleForUncategorizedFallback(
  entry: UncategorizedEntry | null | undefined,
): boolean {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.conflicted === true) return false;
  if (entry.truncated === true) return false;
  if (entry.excelDateSuspect === true) return false;

  const question = typeof entry.question === 'string' ? entry.question.trim() : '';
  const answer = typeof entry.answer === 'string' ? entry.answer.trim() : '';
  if (!question || !answer) return false;

  const normQ = normalizeQuestionKey(question);
  if (normQ.length < 30) return false;

  const tokens = normQ.split(/\s+/).filter(Boolean);
  if (tokens.length < 5) return false;

  const normAns = normalizeAnswerForComparison(answer);
  if (!normAns) return false;
  if (BARE_BOOLEAN_ANSWERS.has(normAns)) {
    if (normQ.length < 45 || tokens.length < 7) {
      return false;
    }
  }

  return true;
}

export function extractUncategorizedEntries(payload: unknown): UncategorizedEntry[] {
  let rawList: unknown[] | null = null;
  if (Array.isArray(payload)) {
    rawList = payload;
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.questions)) {
      rawList = obj.questions;
    } else if (Array.isArray(obj.entries)) {
      rawList = obj.entries;
    }
  }
  if (!rawList) return [];

  const entries: UncategorizedEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawQ =
      typeof rec.question === 'string'
        ? rec.question
        : typeof rec.q === 'string'
          ? rec.q
          : typeof rec.qRaw === 'string'
            ? rec.qRaw
            : '';
    const rawA =
      typeof rec.answer === 'string'
        ? rec.answer
        : typeof rec.a === 'string'
          ? rec.a
          : typeof rec.ansRaw === 'string'
            ? rec.ansRaw
            : '';
    const question = rawQ.trim();
    const answer = rawA.trim();
    if (!question || !answer) continue;

    const entry: UncategorizedEntry = {
      question,
      answer,
      verified: false,
      source: 'uncategorized_archive',
      evidenceType: 'uncategorized_fallback',
    };
    if (rec.conflicted === true) entry.conflicted = true;
    if (rec.truncated === true) entry.truncated = true;
    if (rec.excelDateSuspect === true) entry.excelDateSuspect = true;
    entries.push(entry);
  }
  return entries;
}

export function buildUncategorizedIndex(
  entries: readonly UncategorizedEntry[],
): Map<string, UncategorizedEntry> {
  const index = new Map<string, UncategorizedEntry>();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const key = normalizeQuestionKey(entry.question);
    if (!key) continue;

    const existing = index.get(key);
    if (!existing) {
      index.set(key, entry);
      continue;
    }

    const existingAns = normalizeAnswerForComparison(existing.answer);
    const nextAns = normalizeAnswerForComparison(entry.answer);
    if (existingAns !== nextAns) {
      index.set(key, { ...existing, conflicted: true });
    } else if (entry.conflicted || entry.truncated || entry.excelDateSuspect) {
      index.set(key, {
        ...existing,
        conflicted: existing.conflicted || entry.conflicted,
        truncated: existing.truncated || entry.truncated,
        excelDateSuspect: existing.excelDateSuspect || entry.excelDateSuspect,
      });
    }
  }
  return index;
}

export function lookupUncategorizedQuestion(
  questionText: string,
  indexMap: Map<string, UncategorizedEntry>,
): UncategorizedMatch | null {
  if (!questionText || !(indexMap instanceof Map) || indexMap.size === 0) return null;
  const key = normalizeQuestionKey(questionText);
  if (!key) return null;
  const entry = indexMap.get(key);
  if (!isEligibleForUncategorizedFallback(entry)) return null;
  return {
    question: entry!.question.trim(),
    answer: entry!.answer.trim(),
    verified: false,
    source: 'uncategorized_archive',
    evidenceType: 'uncategorized_fallback',
  };
}

function resolveIndexedDB(options?: UncategorizedDbOptions): IDBFactory | null {
  if (options && 'indexedDB' in options) {
    return options.indexedDB ?? null;
  }
  if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
    return globalThis.indexedDB;
  }
  return null;
}

function openArchiveDb(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      const req = idb.open(UNCATEGORIZED_DB_NAME, UNCATEGORIZED_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(UNCATEGORIZED_STORE_NAME)) {
          db.createObjectStore(UNCATEGORIZED_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
    } catch (err) {
      reject(err);
    }
  });
}

async function readArchiveCache(idb: IDBFactory | null): Promise<UncategorizedCacheRecord | null> {
  if (!idb || typeof idb.open !== 'function') return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openArchiveDb(idb);
    return await new Promise<UncategorizedCacheRecord | null>((resolve) => {
      try {
        const tx = db!.transaction(UNCATEGORIZED_STORE_NAME, 'readonly');
        const store = tx.objectStore(UNCATEGORIZED_STORE_NAME);
        const req = store.get(UNCATEGORIZED_CACHE_KEY);
        req.onsuccess = () => {
          const val = req.result as UncategorizedCacheRecord | undefined;
          if (
            val &&
            typeof val === 'object' &&
            typeof val.savedAt === 'number' &&
            Number.isFinite(val.savedAt) &&
            Array.isArray(val.entries)
          ) {
            resolve(val);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close errors.
    }
  }
}

async function writeArchiveCache(
  idb: IDBFactory | null,
  record: UncategorizedCacheRecord,
): Promise<boolean> {
  if (!idb || typeof idb.open !== 'function') return false;
  let db: IDBDatabase | null = null;
  try {
    db = await openArchiveDb(idb);
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      try {
        const tx = db!.transaction(UNCATEGORIZED_STORE_NAME, 'readwrite');
        const store = tx.objectStore(UNCATEGORIZED_STORE_NAME);
        const req = store.put(record, UNCATEGORIZED_CACHE_KEY);
        tx.oncomplete = () => done(true);
        tx.onerror = () => done(false);
        tx.onabort = () => done(false);
        req.onerror = () => done(false);
      } catch {
        done(false);
      }
    });
  } catch {
    return false;
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close errors.
    }
  }
}

async function fetchRemoteEntries(
  fetchFn: typeof fetch,
  urls: readonly string[],
): Promise<UncategorizedEntry[] | null> {
  for (const url of urls) {
    try {
      const res = await fetchFn(url, { method: 'GET' });
      if (!res || !res.ok) continue;
      const payload = await res.json();
      const entries = extractUncategorizedEntries(payload);
      if (entries.length > 0) {
        return entries;
      }
    } catch {
      // Try next fallback URL.
    }
  }
  return null;
}

let cachedIndexMap: Map<string, UncategorizedEntry> | null = null;
let cachedLoadedAt = 0;
let inFlightPromise: Promise<Map<string, UncategorizedEntry>> | null = null;

export function resetUncategorizedDbCacheForTests(): void {
  cachedIndexMap = null;
  cachedLoadedAt = 0;
  inFlightPromise = null;
}

export async function ensureLoaded(
  options?: UncategorizedDbOptions,
): Promise<Map<string, UncategorizedEntry>> {
  const nowFn = options?.nowFn ?? Date.now;
  const ttlMs = options?.ttlMs ?? TTL_MS;
  const now = nowFn();

  if (cachedIndexMap && now - cachedLoadedAt >= 0 && now - cachedLoadedAt < ttlMs) {
    return cachedIndexMap;
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  const idb = resolveIndexedDB(options);
  const fetchFn = options?.fetchFn ?? (typeof fetch === 'function' ? fetch : undefined);
  const urls = options?.urls ?? UNCATEGORIZED_SOURCE_URLS;

  inFlightPromise = (async () => {
    const stored = await readArchiveCache(idb);
    const isStoredFresh = Boolean(
      stored &&
        stored.entries.length > 0 &&
        now - stored.savedAt >= 0 &&
        now - stored.savedAt < ttlMs,
    );

    if (isStoredFresh && stored) {
      cachedIndexMap = buildUncategorizedIndex(stored.entries);
      cachedLoadedAt = stored.savedAt;
      return cachedIndexMap;
    }

    if (fetchFn) {
      const fetchedEntries = await fetchRemoteEntries(fetchFn, urls);
      if (fetchedEntries && fetchedEntries.length > 0) {
        const fetchedAt = nowFn();
        cachedIndexMap = buildUncategorizedIndex(fetchedEntries);
        cachedLoadedAt = fetchedAt;
        await writeArchiveCache(idb, {
          savedAt: fetchedAt,
          entries: fetchedEntries,
        });
        return cachedIndexMap;
      }
    }

    // Offline / fetch failure: gracefully fall back to stale IndexedDB cache if available.
    if (stored && stored.entries.length > 0) {
      cachedIndexMap = buildUncategorizedIndex(stored.entries);
      cachedLoadedAt = stored.savedAt;
      return cachedIndexMap;
    }

    return cachedIndexMap ?? new Map<string, UncategorizedEntry>();
  })().finally(() => {
    inFlightPromise = null;
  });

  return inFlightPromise;
}

export async function lookupUncategorizedBatch(
  questions: readonly string[],
  options?: UncategorizedDbOptions,
): Promise<Record<string, UncategorizedMatch>> {
  if (!Array.isArray(questions) || questions.length === 0) {
    return {};
  }

  const capped = questions
    .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
    .slice(0, MAX_UNCATEGORIZED_BATCH_SIZE);

  if (capped.length === 0) {
    return {};
  }

  const indexMap = await ensureLoaded(options);
  if (indexMap.size === 0) {
    return {};
  }

  const matches: Record<string, UncategorizedMatch> = {};
  for (const questionText of capped) {
    if (questionText in matches) continue;
    const match = lookupUncategorizedQuestion(questionText, indexMap);
    if (match) {
      matches[questionText] = match;
    }
  }
  return matches;
}
