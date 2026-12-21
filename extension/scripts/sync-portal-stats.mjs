#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

export const DEFAULT_RELAY_BASE_URL = 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev';
export const DEFAULT_STATS_PATH = path.join(ROOT_DIR, 'portal', 'data', 'portal-stats.json');
export const DEFAULT_MANIFEST_PATH = path.join(ROOT_DIR, 'portal', 'data', 'manifest.json');
export const DEFAULT_TIMEOUT_MS = 8000;

export const VALID_PAGE_TYPES = [
  'home',
  'courses',
  'programs',
  'search',
  'install',
  'dashboard',
  'course',
  'program',
];
export const MONTH_KEY_RE = /^\d{4}-\d{2}$/;
export const PORTAL_SUBJECT_CODE_RE = /^(?:[A-Z]{2,8}\d{3,5}[A-Z]?|UNCATEGORIZED)$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function toNonNegativeInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

function sortObjectKeys(obj) {
  const out = {};
  for (const key of Object.keys(obj).sort()) {
    out[key] = obj[key];
  }
  return out;
}

function isValidMonthKey(monthKey) {
  if (!MONTH_KEY_RE.test(monthKey)) return false;
  const monthNum = Number(monthKey.slice(5, 7));
  return monthNum >= 1 && monthNum <= 12;
}

export function createEmptyPortalStats(nowIso = new Date().toISOString()) {
  return {
    schemaVersion: 1,
    updatedAt: nowIso,
    lastSyncedMonth: null,
    totals: {
      pageviews: 0,
      courseViews: 0,
    },
    months: {},
    topSubjects: [],
  };
}

export function normalizeManifestCourseMap(manifest) {
  const map = new Map();
  const courses = Array.isArray(manifest?.courses) ? manifest.courses : [];
  for (const course of courses) {
    if (!isPlainObject(course)) continue;
    const code = String(course.code || '').trim().toUpperCase();
    if (!code || !PORTAL_SUBJECT_CODE_RE.test(code)) continue;
    const title = String(course.title || code).trim();
    const canonicalPath = String(course.canonicalPath || '').trim();
    if (!canonicalPath) continue;
    map.set(code, { code, title, canonicalPath });
  }
  return map;
}

function normalizeSubjectBucket(rawSubjects, courseMap) {
  const normalized = new Map();
  if (!isPlainObject(rawSubjects)) return normalized;
  for (const [rawKey, rawVal] of Object.entries(rawSubjects)) {
    const code = String(rawKey || '').trim().toUpperCase();
    if (!PORTAL_SUBJECT_CODE_RE.test(code)) continue;
    if (!courseMap.has(code) && code !== 'UNCATEGORIZED') continue;
    const count = toNonNegativeInt(rawVal);
    if (count > 0) {
      normalized.set(code, Math.max(normalized.get(code) || 0, count));
    }
  }
  return normalized;
}

export function mergePortalStats({
  localStats,
  remoteStats,
  manifest,
  nowIso = new Date().toISOString(),
}) {
  const courseMap = normalizeManifestCourseMap(manifest);
  const safeLocal = isPlainObject(localStats) ? localStats : createEmptyPortalStats(nowIso);
  const localMonths = isPlainObject(safeLocal.months) ? safeLocal.months : {};
  const remoteMonths = isPlainObject(remoteStats?.months) ? remoteStats.months : {};

  const monthKeys = Array.from(
    new Set([...Object.keys(localMonths), ...Object.keys(remoteMonths)])
  )
    .filter(isValidMonthKey)
    .sort();

  const mergedMonths = {};
  const subjectTotals = new Map();
  let totalPageviews = 0;
  let totalCourseViews = 0;

  for (const monthKey of monthKeys) {
    const localMonth = isPlainObject(localMonths[monthKey]) ? localMonths[monthKey] : {};
    const remoteMonth = isPlainObject(remoteMonths[monthKey]) ? remoteMonths[monthKey] : {};
    const localPages = isPlainObject(localMonth.pages) ? localMonth.pages : {};
    const remotePages = isPlainObject(remoteMonth.pages) ? remoteMonth.pages : {};

    const mergedPages = {};
    let pagesSum = 0;
    for (const pageType of [...VALID_PAGE_TYPES].sort()) {
      const mergedCount = Math.max(
        toNonNegativeInt(localPages[pageType]),
        toNonNegativeInt(remotePages[pageType])
      );
      mergedPages[pageType] = mergedCount;
      pagesSum += mergedCount;
    }

    const monthPageviews = Math.max(toNonNegativeInt(localMonth.pageviews), pagesSum);

    const localSubjects = normalizeSubjectBucket(localMonth.subjects, courseMap);
    const remoteSubjects = normalizeSubjectBucket(remoteMonth.subjects, courseMap);
    const subjectKeys = Array.from(
      new Set([...localSubjects.keys(), ...remoteSubjects.keys()])
    ).sort();

    const mergedSubjects = {};
    for (const code of subjectKeys) {
      const mergedCount = Math.max(
        localSubjects.get(code) || 0,
        remoteSubjects.get(code) || 0
      );
      if (mergedCount > 0) {
        mergedSubjects[code] = mergedCount;
        totalCourseViews += mergedCount;
        subjectTotals.set(code, (subjectTotals.get(code) || 0) + mergedCount);
      }
    }

    mergedMonths[monthKey] = {
      pageviews: monthPageviews,
      pages: mergedPages,
      subjects: mergedSubjects,
    };
    totalPageviews += monthPageviews;
  }

  const topSubjects = [];
  for (const [code, views] of subjectTotals.entries()) {
    const course = courseMap.get(code);
    if (!course || views <= 0) continue;
    topSubjects.push({
      code: course.code,
      title: course.title,
      canonicalPath: course.canonicalPath,
      views,
    });
  }
  topSubjects.sort((a, b) => (b.views - a.views) || a.code.localeCompare(b.code));
  const slicedTopSubjects = topSubjects.slice(0, 12);

  const lastSyncedMonth = monthKeys.length > 0
    ? monthKeys[monthKeys.length - 1]
    : (typeof safeLocal.lastSyncedMonth === 'string' && isValidMonthKey(safeLocal.lastSyncedMonth)
      ? safeLocal.lastSyncedMonth
      : null);

  const nextTotals = {
    pageviews: totalPageviews,
    courseViews: totalCourseViews,
  };

  const prevComparable = JSON.stringify({
    schemaVersion: safeLocal.schemaVersion,
    lastSyncedMonth: safeLocal.lastSyncedMonth ?? null,
    totals: safeLocal.totals || null,
    months: safeLocal.months || {},
    topSubjects: safeLocal.topSubjects || [],
  });
  const nextComparable = JSON.stringify({
    schemaVersion: 1,
    lastSyncedMonth,
    totals: nextTotals,
    months: mergedMonths,
    topSubjects: slicedTopSubjects,
  });

  const updatedAt = prevComparable === nextComparable && typeof safeLocal.updatedAt === 'string' && safeLocal.updatedAt
    ? safeLocal.updatedAt
    : nowIso;

  return {
    schemaVersion: 1,
    updatedAt,
    lastSyncedMonth,
    totals: nextTotals,
    months: mergedMonths,
    topSubjects: slicedTopSubjects,
  };
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return { exists: false, data: null, parseError: null };
  try {
    return { exists: true, data: JSON.parse(fs.readFileSync(filePath, 'utf8')), parseError: null };
  } catch (err) {
    return { exists: true, data: null, parseError: err };
  }
}

export async function syncPortalStats(options = {}) {
  const portalDir = path.resolve(
    options.portalDir || process.env.PORTAL_DIR || path.join(ROOT_DIR, 'portal')
  );
  const statsPath = options.statsPath || path.join(portalDir, 'data', 'portal-stats.json');
  const manifestPath = options.manifestPath || path.join(portalDir, 'data', 'manifest.json');
  const relayBaseUrl = String(
    options.relayBaseUrl || process.env.RELAY_BASE_URL || DEFAULT_RELAY_BASE_URL
  ).replace(/\/+$/, '');
  const url = String(
    options.url || process.env.PORTAL_STATS_URL || `${relayBaseUrl}/v1/portal-stats`
  );
  const timeoutMs = Number.isFinite(Number(options.timeoutMs))
    ? Number(options.timeoutMs)
    : DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const logger = options.logger || console;
  const nowIso = options.nowIso || new Date().toISOString();

  const existingStatsRes = readJsonIfExists(statsPath);
  const localStats = existingStatsRes.exists && isPlainObject(existingStatsRes.data)
    ? existingStatsRes.data
    : createEmptyPortalStats(nowIso);

  const manifestRes = readJsonIfExists(manifestPath);
  const manifest = manifestRes.exists && isPlainObject(manifestRes.data)
    ? manifestRes.data
    : { courses: [] };

  const ensureInitializedIfMissing = () => {
    if (!existingStatsRes.exists) {
      fs.mkdirSync(path.dirname(statsPath), { recursive: true });
      fs.writeFileSync(statsPath, `${JSON.stringify(localStats, null, 2)}\n`, 'utf8');
    }
  };

  if (existingStatsRes.parseError) {
    logger.warn(`Portal stats sync skipped: existing ${path.basename(statsPath)} is invalid JSON (${existingStatsRes.parseError.message}).`);
    return { synced: false, failOpen: true, stats: null, error: existingStatsRes.parseError };
  }

  if (typeof fetchImpl !== 'function') {
    logger.warn('Portal stats sync skipped: fetch API unavailable.');
    ensureInitializedIfMissing();
    return { synced: false, failOpen: true, stats: localStats, error: new Error('fetch unavailable') };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let remotePayload = null;
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    remotePayload = await res.json();
    if (!isPlainObject(remotePayload) || Number(remotePayload.schemaVersion) !== 1 || !isPlainObject(remotePayload.months)) {
      throw new Error('Invalid portal-stats payload structure');
    }
  } catch (err) {
    const reason = err?.name === 'AbortError' ? `timeout after ${timeoutMs}ms` : (err?.message || String(err));
    logger.warn(`Portal stats sync skipped (fail-open): ${reason}`);
    ensureInitializedIfMissing();
    return { synced: false, failOpen: true, stats: localStats, error: err };
  } finally {
    clearTimeout(timer);
  }

  const merged = mergePortalStats({
    localStats,
    remoteStats: remotePayload,
    manifest,
    nowIso,
  });

  fs.mkdirSync(path.dirname(statsPath), { recursive: true });
  fs.writeFileSync(statsPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  logger.log(
    `Portal stats synced: ${merged.totals.pageviews} pageviews, ${merged.totals.courseViews} course views, ${merged.topSubjects.length} top subjects.`
  );
  return { synced: true, failOpen: false, stats: merged };
}

async function main() {
  await syncPortalStats();
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.warn(`Portal stats sync skipped (fail-open): ${err?.message || String(err)}`);
    process.exit(0);
  });
}
