#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  COURSE_PAGE_SIZE,
  escapeHtml,
  generateCoursePages,
  loadCoursesFromDataDir,
  loadProgramsConfig,
  loadShsCatalog,
  loadUncategorizedFromDataDir,
  matchesProgram,
  normalizeOptionComparisonKey,
  renderUnifiedFooter,
  slugify
} from './generate-course-pages.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DEFAULT_PORTAL_DIR = path.join(ROOT_DIR, 'portal');
const PORTAL_DIR = process.env.PORTAL_DIR
  ? path.resolve(process.env.PORTAL_DIR)
  : DEFAULT_PORTAL_DIR;
const ASSETS_DIR = path.join(PORTAL_DIR, 'assets');
const PORTAL_DATA_DIR = path.join(PORTAL_DIR, 'data');
const PORTAL_COURSES_DATA_DIR = path.join(PORTAL_DATA_DIR, 'courses');
const DATABASE_DATA_DIR = process.env.DATABASE_DATA_DIR
  ? path.resolve(process.env.DATABASE_DATA_DIR)
  : path.join(ROOT_DIR, 'database', 'data');
const EXT_PKG_PATH = path.join(ROOT_DIR, 'extension', 'package.json');
const SITE_BASE = 'https://study-tool-amaes.pages.dev';

const GENERIC_EMOJI_RE = /[\u{2600}-\u{27BF}\u{1F300}-\u{1FAFF}]/u;
const BRAND_URL_RE = new RegExp(
  [
    ['ama', 'uoed'].join(''),
    ['jenny', 'sonline'].join(''),
    "jenny['\\u2019]?\\s*s\\s*online",
    ['blog', 'spot'].join(''),
    ['docs\\.google\\.com', 'spreadsheets'].join('/'),
    ['source', 'Url'].join('')
  ].join('|'),
  'i'
);
const SCRAP_RE = new RegExp(
  [
    ['sc', 'rap(?:e|ed|es|ing|er|ers)'].join(''),
    ['web[-_ ]?sc', 'rap'].join(''),
    ['auto[-_ ]?sc', 'rap'].join('')
  ].join('|'),
  'i'
);
const FLAG_CONFLICTED = 1;
const FLAG_TRUNCATED = 2;
const FLAG_EXCEL_DATE = 4;
const FLAG_UNANSWERED = 8;
const FLAG_BROKEN_KEY = 16;

async function loadEsbuild() {
  const localPath = path.join(ROOT_DIR, 'extension', 'node_modules', 'esbuild', 'lib', 'main.js');
  if (!fs.existsSync(localPath)) return null;
  try {
    const mod = await import(pathToFileURL(localPath).href);
    return mod.default || mod;
  } catch {
    return null;
  }
}

function minifyFallback(source, loader) {
  if (loader === 'css') {
    return source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, ' ')
      .replace(/\s*([{}:;,>~])\s*/g, '$1')
      .replace(/;}/g, '}')
      .trim();
  }
  return source.trim();
}

function minifyContent(esbuild, source, loader) {
  if (esbuild && typeof esbuild.transformSync === 'function') {
    const result = esbuild.transformSync(source, {
      loader,
      minify: true,
      target: loader === 'css' ? ['chrome90', 'safari14', 'firefox90'] : ['es2020']
    });
    return result.code;
  }
  return minifyFallback(source, loader);
}

function sha256Hex(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function emitHashedBundle(esbuild, sourcePath, baseName, ext) {
  const raw = fs.readFileSync(sourcePath, 'utf8');
  const minified = minifyContent(esbuild, raw, ext);
  const hash = sha256Hex(minified).slice(0, 8);
  const fileName = `${baseName}.${hash}.${ext}`;
  const outPath = path.join(ASSETS_DIR, fileName);

  // Remove older hashed variants of this bundle
  const prefix = `${baseName}.`;
  const suffix = `.${ext}`;
  for (const existing of fs.readdirSync(ASSETS_DIR)) {
    if (existing.startsWith(prefix) && existing.endsWith(suffix) && existing !== fileName) {
      fs.rmSync(path.join(ASSETS_DIR, existing), { force: true });
    }
  }

  fs.writeFileSync(outPath, minified, 'utf8');
  return { relPath: `assets/${fileName}`, fileName, bytes: Buffer.byteLength(minified, 'utf8') };
}

function normLookupKey(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function loadCrossrefFromDataDir(dataDir) {
  const crossrefPath = path.join(dataDir, 'archive', '_crossref.json');
  if (!fs.existsSync(crossrefPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(crossrefPath, 'utf8'));
    if (!raw || typeof raw !== 'object' || !raw.entries || typeof raw.entries !== 'object') {
      return null;
    }
    return {
      generatedAt: raw.generatedAt || '',
      stats: raw.stats && typeof raw.stats === 'object' ? raw.stats : {},
      entries: raw.entries
    };
  } catch {
    return null;
  }
}

function emitHashedJsonShard(baseName, payload) {
  const serialized = JSON.stringify(payload);
  const hash = sha256Hex(serialized).slice(0, 8);
  const fileName = `${baseName}.${hash}.json`;
  const outPath = path.join(ASSETS_DIR, fileName);

  const prefix = `${baseName}.`;
  const suffix = '.json';
  for (const existing of fs.readdirSync(ASSETS_DIR)) {
    if (existing.startsWith(prefix) && existing.endsWith(suffix) && existing !== fileName) {
      fs.rmSync(path.join(ASSETS_DIR, existing), { force: true });
    }
  }

  fs.writeFileSync(outPath, serialized, 'utf8');
  const rawBytes = Buffer.byteLength(serialized, 'utf8');
  const gzipBytes = zlib.gzipSync(serialized, { level: 9 }).length;
  return {
    relPath: `assets/${fileName}`,
    fileName,
    bytes: rawBytes,
    gzipBytes,
    count: Array.isArray(payload.items) ? payload.items.length : 0
  };
}

function buildSearchShards({ loadedData, uncategorized, crossref, generatedAt }) {
  const courseMetaByCode = new Map();
  for (const c of loadedData.courses) {
    const meta = { t: c.title, p: c.canonicalPath, d: c.dept.slug };
    if (Array.isArray(c.aliases) && c.aliases.length > 0) {
      meta.a = c.aliases;
    }
    courseMetaByCode.set(c.code, meta);
  }
  const unansweredOnlyMap = loadedData.unansweredCourseMeta && typeof loadedData.unansweredCourseMeta === 'object'
    ? loadedData.unansweredCourseMeta
    : {};
  for (const [code, meta] of Object.entries(unansweredOnlyMap)) {
    if (!courseMetaByCode.has(code) && meta) {
      courseMetaByCode.set(code, {
        t: meta.t || meta.title || code,
        p: meta.p || ('/search?q=' + encodeURIComponent(code)),
        d: meta.d || (meta.dept && meta.dept.slug) || 'other'
      });
    }
  }

  const verifiedMap = new Map();
  const studyGuideMap = new Map();
  const unansweredMap = new Map();
  let rawVerifiedCount = 0;
  let rawStudyGuideCount = 0;
  let rawUnansweredCount = 0;
  let rawBrokenKeyCount = 0;

  function collectUnansweredForCourse(code, unansweredList) {
    if (!Array.isArray(unansweredList) || unansweredList.length === 0) return;
    for (const q of unansweredList) {
      if (!q || !q.question) continue;
      const waList = Array.isArray(q.wrongAnswers)
        ? q.wrongAnswers.map((v) => String(v || '').trim()).filter(Boolean)
        : [];
      if (waList.length === 0) continue;

      const chList = Array.isArray(q.choices)
        ? q.choices.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 8)
        : [];
      const wrongKeySet = new Set(waList.map((w) => normalizeOptionComparisonKey(w)).filter(Boolean));
      const allChoicesWrong =
        chList.length >= 2 &&
        chList.every((ch) => wrongKeySet.has(normalizeOptionComparisonKey(ch)));
      const isAnomalyBroken =
        String(q.source || '').trim().toLowerCase() === 'anomaly_demoted' &&
        waList.length >= Math.max(2, chList.length);
      const isBrokenKey = Boolean(q.brokenKey || allChoicesWrong || isAnomalyBroken);

      rawUnansweredCount += 1;
      if (isBrokenKey) rawBrokenKeyCount += 1;

      const qKey = normLookupKey(q.question);
      const dedupeKey = `${qKey}\0${isBrokenKey ? '1' : '0'}`;
      const existing = unansweredMap.get(dedupeKey);
      if (existing) {
        if (!existing.codes.includes(code)) existing.codes.push(code);
        const seenWa = new Set(existing.wa.map((w) => normalizeOptionComparisonKey(w)).filter(Boolean));
        for (const w of waList) {
          const wk = normalizeOptionComparisonKey(w);
          if (wk && !seenWa.has(wk)) {
            seenWa.add(wk);
            existing.wa.push(w);
          }
        }
        const seenCh = new Set(existing.ch.map((ch) => normalizeOptionComparisonKey(ch)).filter(Boolean));
        for (const ch of chList) {
          if (existing.ch.length >= 8) break;
          const ck = normalizeOptionComparisonKey(ch);
          if (ck && !seenCh.has(ck)) {
            seenCh.add(ck);
            existing.ch.push(ch);
          }
        }
        if (q.conflicted) existing.conflicted = true;
      } else {
        unansweredMap.set(dedupeKey, {
          codes: [code],
          q: q.question,
          wa: waList.slice(),
          ch: chList.slice(0, 8),
          brokenKey: isBrokenKey,
          conflicted: Boolean(q.conflicted)
        });
      }
    }
  }

  for (const c of loadedData.courses) {
    for (const q of c.questions) {
      const qKey = normLookupKey(q.question);
      const aKey = normLookupKey(q.answer);
      const dedupeKey = `${qKey}\0${aKey}`;
      const targetMap = q.verified ? verifiedMap : studyGuideMap;
      if (q.verified) rawVerifiedCount += 1;
      else rawStudyGuideCount += 1;

      const existing = targetMap.get(dedupeKey);
      if (existing) {
        if (!existing.codes.includes(c.code)) existing.codes.push(c.code);
      } else {
        targetMap.set(dedupeKey, {
          codes: [c.code],
          q: q.question,
          a: q.answer,
          qKey,
          aKey
        });
      }
    }
    collectUnansweredForCourse(c.code, c.unansweredQuestions);
  }

  for (const [code, meta] of Object.entries(unansweredOnlyMap)) {
    if (meta) collectUnansweredForCourse(code, meta.unansweredQuestions);
  }

  function finalizeTierShard(tier, bucketMap) {
    const usedCourses = {};
    const items = [];
    const xrEntries = crossref ? crossref.entries : null;

    for (const rec of bucketMap.values()) {
      for (const code of rec.codes) {
        if (!usedCourses[code] && courseMetaByCode.has(code)) {
          usedCourses[code] = courseMetaByCode.get(code);
        }
      }

      const item = {
        c: rec.codes.length === 1 ? rec.codes[0] : rec.codes,
        q: rec.q,
        a: rec.a
      };

      const xr = xrEntries ? xrEntries[rec.qKey] : null;
      if (xr) {
        const archiveAns = String(xr.archiveAnswer ?? xr.jennyAnswer ?? '').trim();
        const archiveNorm = normLookupKey(archiveAns);
        const alts = Array.isArray(xr.alternateAnswers)
          ? xr.alternateAnswers.map((v) => String(v || '').trim()).filter(Boolean)
          : [];

        let flags = 0;
        if (xr.truncated) flags |= FLAG_TRUNCATED;

        if (archiveNorm && rec.aKey === archiveNorm) {
          const otherAlts = alts.filter((alt) => normLookupKey(alt) !== rec.aKey);
          if (otherAlts.length > 0) {
            item.xr = 'conflict';
            item.xa = otherAlts.length === 1 ? otherAlts[0] : otherAlts;
            flags |= FLAG_CONFLICTED;
          } else {
            item.xr = 'agree';
          }
        } else if (archiveAns) {
          item.xr = 'conflict';
          const seenAlt = new Set([rec.aKey]);
          const distinctConflicts = [];
          for (const candidate of [archiveAns, ...alts]) {
            const normCand = normLookupKey(candidate);
            if (normCand && !seenAlt.has(normCand)) {
              seenAlt.add(normCand);
              distinctConflicts.push(candidate);
            }
          }
          if (distinctConflicts.length > 0) {
            item.xa = distinctConflicts.length === 1 ? distinctConflicts[0] : distinctConflicts;
          }
          if (xr.conflicted) flags |= FLAG_CONFLICTED;
        }

        if (flags > 0) item.f = flags;
      }

      items.push(item);
    }

    return {
      schemaVersion: 1,
      tier,
      generatedAt,
      courses: usedCourses,
      items
    };
  }

  const verifiedPayload = finalizeTierShard('verified', verifiedMap);
  const studyGuidePayload = finalizeTierShard('study_guide', studyGuideMap);

  const uncatCourses = uncategorized
    ? {
        UNCATEGORIZED: {
          t: uncategorized.title,
          p: uncategorized.canonicalPath,
          d: uncategorized.dept.slug
        }
      }
    : {};
  const uncatItems = (uncategorized ? uncategorized.questions : []).map((q) => {
    const item = {
      c: 'UNCATEGORIZED',
      q: q.question,
      a: q.answer
    };
    let flags = 0;
    if (q.conflicted) flags |= FLAG_CONFLICTED;
    if (q.truncated) flags |= FLAG_TRUNCATED;
    if (q.excelDateSuspect) flags |= FLAG_EXCEL_DATE;
    if (flags > 0) item.f = flags;
    if (Array.isArray(q.alternateAnswers) && q.alternateAnswers.length > 0) {
      item.xa = q.alternateAnswers.length === 1 ? q.alternateAnswers[0] : q.alternateAnswers;
    }
    return item;
  });

  const uncatPayload = {
    schemaVersion: 1,
    tier: 'uncategorized',
    generatedAt,
    courses: uncatCourses,
    items: uncatItems
  };

  const unansweredCourses = {};
  const unansweredItems = [];
  for (const rec of unansweredMap.values()) {
    for (const code of rec.codes) {
      if (!unansweredCourses[code] && courseMetaByCode.has(code)) {
        unansweredCourses[code] = courseMetaByCode.get(code);
      }
    }
    const item = {
      c: rec.codes.length === 1 ? rec.codes[0] : rec.codes,
      q: rec.q,
      a: '',
      wa: rec.wa
    };
    if (rec.ch.length >= 2) {
      item.ch = rec.ch.slice(0, 8);
    }
    let flags = FLAG_UNANSWERED;
    if (rec.brokenKey) flags |= FLAG_BROKEN_KEY;
    if (rec.conflicted) flags |= FLAG_CONFLICTED;
    item.f = flags;
    unansweredItems.push(item);
  }

  const unansweredPayload = {
    schemaVersion: 1,
    tier: 'unanswered',
    generatedAt,
    courses: unansweredCourses,
    items: unansweredItems
  };

  const verifiedShard = emitHashedJsonShard('search-verified', verifiedPayload);
  const studyGuideShard = emitHashedJsonShard('search-studyguide', studyGuidePayload);
  const uncatShard = emitHashedJsonShard('search-uncategorized', uncatPayload);
  const unansweredShard = emitHashedJsonShard('search-unanswered', unansweredPayload);

  const searchManifest = {
    schemaVersion: 1,
    generatedAt,
    totals: {
      courses: loadedData.courses.length,
      verifiedEntries: rawVerifiedCount,
      studyGuideEntries: rawStudyGuideCount,
      uncategorizedEntries: uncatItems.length,
      unansweredEntries: rawUnansweredCount,
      brokenKeyEntries: rawBrokenKeyCount,
      totalEntries: rawVerifiedCount + rawStudyGuideCount + uncatItems.length,
      indexedItems: verifiedShard.count + studyGuideShard.count + uncatShard.count + unansweredShard.count
    },
    crossref: crossref
      ? {
          matchedQuestions: Number(crossref.stats.matchedQuestions) || Object.keys(crossref.entries).length,
          agreeCount: Number(crossref.stats.agreeCount) || 0,
          conflictCount: Number(crossref.stats.conflictCount) || 0,
          internalConflictGroups: Number(crossref.stats.internalConflictGroups) || 0,
          truncatedUncategorized: Number(crossref.stats.truncatedUncategorized) || 0,
          excelDateSuspectUncategorized: Number(crossref.stats.excelDateSuspectUncategorized) || 0
        }
      : {
          matchedQuestions: 0,
          agreeCount: 0,
          conflictCount: 0,
          internalConflictGroups: 0,
          truncatedUncategorized: 0,
          excelDateSuspectUncategorized: 0
        },
    shards: {
      verified: {
        path: verifiedShard.relPath,
        count: verifiedShard.count,
        rawEntries: rawVerifiedCount,
        bytes: verifiedShard.bytes,
        gzipBytes: verifiedShard.gzipBytes
      },
      study_guide: {
        path: studyGuideShard.relPath,
        count: studyGuideShard.count,
        rawEntries: rawStudyGuideCount,
        bytes: studyGuideShard.bytes,
        gzipBytes: studyGuideShard.gzipBytes
      },
      uncategorized: {
        path: uncatShard.relPath,
        count: uncatShard.count,
        rawEntries: uncatItems.length,
        bytes: uncatShard.bytes,
        gzipBytes: uncatShard.gzipBytes
      },
      unanswered: {
        path: unansweredShard.relPath,
        count: unansweredShard.count,
        rawEntries: rawUnansweredCount,
        bytes: unansweredShard.bytes,
        gzipBytes: unansweredShard.gzipBytes
      }
    }
  };

  fs.mkdirSync(PORTAL_DATA_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(PORTAL_DATA_DIR, 'search-manifest.json'),
    `${JSON.stringify(searchManifest, null, 2)}\n`,
    'utf8'
  );

  return {
    searchManifest,
    shards: {
      verified: verifiedShard,
      studyGuide: studyGuideShard,
      uncategorized: uncatShard,
      unanswered: unansweredShard
    }
  };
}

function buildManifestObject(loadedData, sourceManifestPath, uncategorized = null) {
  const { courses, totalVerified, totalQuestions, totalRaw } = loadedData;
  const totalUnansweredKnownWrong = Number.isFinite(loadedData.totalUnansweredKnownWrong)
    ? loadedData.totalUnansweredKnownWrong
    : courses.reduce((sum, c) => sum + (c.unansweredKnownWrongCount || (c.unansweredQuestions ? c.unansweredQuestions.length : 0)), 0);
  const uncatEntries = uncategorized ? uncategorized.questions.length : 0;
  let existingGeneratedAt = null;
  if (fs.existsSync(sourceManifestPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(sourceManifestPath, 'utf8'));
      if (
        existing &&
        existing.totals &&
        existing.totals.courses === courses.length &&
        existing.totals.verifiedAnswers === totalVerified &&
        existing.totals.totalEntries === totalQuestions &&
        existing.totals.studyGuideEntries === totalQuestions - totalVerified &&
        existing.totals.rawEntries === totalRaw &&
        (existing.totals.unansweredKnownWrongEntries === undefined ||
          existing.totals.unansweredKnownWrongEntries === totalUnansweredKnownWrong) &&
        existing.generatedAt
      ) {
        existingGeneratedAt = existing.generatedAt;
      }
    } catch {
      existingGeneratedAt = null;
    }
  }

  const updatedTimestamps = courses
    .map((c) => c.updatedAt)
    .filter(Boolean)
    .sort();
  const generatedAt = existingGeneratedAt || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const totals = {
    courses: courses.length,
    verifiedAnswers: totalVerified,
    totalEntries: totalQuestions,
    studyGuideEntries: totalQuestions - totalVerified,
    rawEntries: totalRaw,
    unansweredKnownWrongEntries: totalUnansweredKnownWrong
  };
  if (uncategorized) {
    totals.uncategorizedEntries = uncatEntries;
    totals.globalTotalEntries = totalQuestions + uncatEntries;
  }

  const manifestObj = {
    schemaVersion: 1,
    generatedAt,
    latestCourseUpdatedAt: updatedTimestamps[updatedTimestamps.length - 1] || generatedAt,
    totals,
    courses: courses.map((c) => ({
      code: c.code,
      title: c.title,
      ...(Array.isArray(c.aliases) && c.aliases.length > 0 ? { aliases: c.aliases } : {}),
      dept: c.dept.slug,
      deptLabel: c.dept.label,
      slug: c.slug,
      canonicalPath: c.canonicalPath,
      ...(c.rawPath ? { rawPath: c.rawPath } : {}),
      verifiedCount: c.verifiedCount,
      totalEntries: c.questions.length,
      studyGuideCount: c.studyGuideCount,
      unansweredKnownWrongCount: c.unansweredKnownWrongCount || (c.unansweredQuestions ? c.unansweredQuestions.length : 0),
      rawCount: c.rawCount,
      updatedAt: c.updatedAt,
      updatedDate: c.updatedDate,
      sha256: c.sha256
    }))
  };

  if (uncategorized) {
    manifestObj.uncategorized = {
      code: uncategorized.code,
      title: uncategorized.title,
      dept: uncategorized.dept.slug,
      deptLabel: uncategorized.dept.label,
      slug: uncategorized.slug,
      canonicalPath: uncategorized.canonicalPath,
      isUncategorized: true,
      verifiedCount: 0,
      totalEntries: uncatEntries,
      studyGuideCount: uncatEntries,
      rawCount: uncategorized.rawCount,
      updatedAt: uncategorized.updatedAt,
      updatedDate: uncategorized.updatedDate,
      sha256: uncategorized.sha256,
      ...(uncategorized.rawPath ? { rawPath: uncategorized.rawPath } : {})
    };
  }

  return manifestObj;
}

function emitPortalData(manifest, loadedData, latestVersion, uncategorized = null) {
  fs.mkdirSync(PORTAL_DATA_DIR, { recursive: true });
  fs.rmSync(PORTAL_COURSES_DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(PORTAL_COURSES_DATA_DIR, { recursive: true });

  fs.writeFileSync(
    path.join(PORTAL_DATA_DIR, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );

  for (const c of loadedData.courses) {
    const unansweredList = Array.isArray(c.unansweredQuestions) ? c.unansweredQuestions : [];
    const slim = {
      subjectCode: c.code,
      subjectName: c.title,
      dept: c.dept.slug,
      deptLabel: c.dept.label,
      canonicalPath: c.canonicalPath,
      updatedAt: c.updatedAt,
      verifiedCount: c.verifiedCount,
      totalEntries: c.questions.length,
      unansweredKnownWrongCount: unansweredList.length,
      questions: c.questions,
      unansweredQuestions: unansweredList
    };
    fs.writeFileSync(
      path.join(PORTAL_COURSES_DATA_DIR, `${c.code}.json`),
      JSON.stringify(slim),
      'utf8'
    );
  }

  if (uncategorized) {
    const uncatSlim = {
      subjectCode: 'UNCATEGORIZED',
      subjectName: uncategorized.title,
      dept: uncategorized.dept.slug,
      deptLabel: uncategorized.dept.label,
      canonicalPath: uncategorized.canonicalPath,
      isUncategorized: true,
      updatedAt: uncategorized.updatedAt,
      verifiedCount: 0,
      totalEntries: uncategorized.questions.length,
      questions: uncategorized.questions
    };
    fs.writeFileSync(
      path.join(PORTAL_COURSES_DATA_DIR, 'UNCATEGORIZED.json'),
      JSON.stringify(uncatSlim),
      'utf8'
    );
  }

  const portalBuildId = process.env.PORTAL_BUILD_ID || sha256Hex(
    `${manifest.generatedAt}:${latestVersion}:${manifest.totals.verifiedAnswers}:${manifest.totals.uncategorizedEntries || 0}`
  ).slice(0, 12);

  const buildMeta = {
    portalBuildId,
    builtAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    manifestGeneratedAt: manifest.generatedAt,
    latestVersion,
    totals: {
      courses: manifest.totals.courses,
      verifiedAnswers: manifest.totals.verifiedAnswers,
      totalEntries: manifest.totals.totalEntries,
      studyGuideEntries: manifest.totals.studyGuideEntries,
      unansweredKnownWrongEntries: manifest.totals.unansweredKnownWrongEntries || 0,
      ...(uncategorized
        ? {
            uncategorizedEntries: manifest.totals.uncategorizedEntries,
            globalTotalEntries: manifest.totals.globalTotalEntries
          }
        : {})
    }
  };

  fs.writeFileSync(
    path.join(PORTAL_DATA_DIR, 'build-meta.json'),
    `${JSON.stringify(buildMeta, null, 2)}\n`,
    'utf8'
  );
  return buildMeta;
}

function formatPageviewsCount(value) {
  const n = Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  return n.toLocaleString('en-US');
}

function loadPortalStats(statsPath) {
  const fallback = {
    schemaVersion: 1,
    totals: { pageviews: 0, courseViews: 0 },
    months: {},
    topSubjects: []
  };
  if (!statsPath || !fs.existsSync(statsPath)) return fallback;
  try {
    const parsed = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      schemaVersion: parsed.schemaVersion || 1,
      totals: parsed.totals && typeof parsed.totals === 'object' ? parsed.totals : { pageviews: 0, courseViews: 0 },
      months: parsed.months && typeof parsed.months === 'object' && !Array.isArray(parsed.months) ? parsed.months : {},
      topSubjects: Array.isArray(parsed.topSubjects) ? parsed.topSubjects : []
    };
  } catch {
    return fallback;
  }
}

function buildSubjectViewsMap(portalStats, validCourses) {
  const validCodes = new Set(validCourses.map((c) => c.code));
  const viewsMap = Object.create(null);
  const months = portalStats && portalStats.months ? portalStats.months : {};
  for (const monthEntry of Object.values(months)) {
    if (!monthEntry || typeof monthEntry !== 'object' || !monthEntry.subjects || typeof monthEntry.subjects !== 'object') {
      continue;
    }
    for (const [rawCode, rawCount] of Object.entries(monthEntry.subjects)) {
      const code = String(rawCode || '').trim().toUpperCase();
      if (!validCodes.has(code)) continue;
      const count = Number(rawCount);
      if (!Number.isFinite(count) || count <= 0) continue;
      viewsMap[code] = (viewsMap[code] || 0) + Math.floor(count);
    }
  }
  return viewsMap;
}

function buildPopularShowcaseHtml({ courses, subjectViewsMap, programsList, shsCatalog = null }) {
  const totalSubjectViews = Object.values(subjectViewsMap).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const hasHotViews = totalSubjectViews >= 10 && courses.some((c) => (subjectViewsMap[c.code] || 0) > 0);

  const rankedCourses = courses.slice().sort((a, b) => {
    if (hasHotViews) {
      const diffViews = (subjectViewsMap[b.code] || 0) - (subjectViewsMap[a.code] || 0);
      if (diffViews !== 0) return diffViews;
    }
    if (b.verifiedCount !== a.verifiedCount) return b.verifiedCount - a.verifiedCount;
    if (b.questions.length !== a.questions.length) return b.questions.length - a.questions.length;
    return a.code.localeCompare(b.code);
  }).slice(0, 6);

  const heading = hasHotViews ? 'Most Viewed Courses' : 'Most Verified Courses';
  const subtitle = hasHotViews
    ? 'Top subjects based on aggregate portal views'
    : 'Top courses by Moodle-verified answer coverage';

  const courseCardsHtml = rankedCourses.map((c) => {
    const views = Number(subjectViewsMap[c.code] || 0);
    const badge = hasHotViews && views > 0
      ? `${views.toLocaleString()} views`
      : c.verifiedCount > 0
      ? `${c.verifiedCount.toLocaleString()} verified`
      : `${c.questions.length.toLocaleString()} entries`;
    const label = c.title !== c.code ? c.title : 'Verified Moodle Course Bank';
    return `<a class="course-card" href="${escapeHtml(c.canonicalPath)}" data-local-href="courses/${escapeHtml(c.relativeFromCoursesIndex)}">
      <div class="course-card-top">
        <span class="course-code-tag">${escapeHtml(c.code)}</span>
        <span class="course-count-pill">${escapeHtml(badge)}</span>
      </div>
      <p class="course-card-title">${escapeHtml(label)}</p>
      <div class="course-card-foot">${escapeHtml(c.dept.label)} · Open answers</div>
    </a>`;
  }).join('\n');

  let programsBlockHtml = '';
  if (Array.isArray(programsList) && programsList.length > 0) {
    const progPills = programsList.map((prog) => {
      const matched = courses.filter((c) => matchesProgram(c.code, prog));
      const verifiedSum = matched.reduce((sum, c) => sum + c.verifiedCount, 0);
      return `<a class="program-pill-card" href="/programs/${escapeHtml(prog.slug)}" data-local-href="programs/${escapeHtml(prog.slug)}.html">
        <strong>${escapeHtml(prog.name)}</strong>
        <span>${matched.length.toLocaleString()} courses · ${verifiedSum.toLocaleString()} verified</span>
      </a>`;
    });
    if (shsCatalog && shsCatalog.slug && Array.isArray(shsCatalog.subjects) && shsCatalog.subjects.length > 0) {
      const g11Count = shsCatalog.subjects.filter((s) => Array.isArray(s.grades) && s.grades.includes(11)).length;
      const g12Count = shsCatalog.subjects.filter((s) => Array.isArray(s.grades) && s.grades.includes(12)).length;
      progPills.push(`<a class="program-pill-card" href="/programs/${escapeHtml(shsCatalog.slug)}?grade=11" data-local-href="programs/${escapeHtml(shsCatalog.slug)}.html?grade=11">
        <strong>Senior High School — Grade 11</strong>
        <span>${g11Count.toLocaleString()} subjects · Coming Soon</span>
      </a>`);
      progPills.push(`<a class="program-pill-card" href="/programs/${escapeHtml(shsCatalog.slug)}?grade=12" data-local-href="programs/${escapeHtml(shsCatalog.slug)}.html?grade=12">
        <strong>Senior High School — Grade 12</strong>
        <span>${g12Count.toLocaleString()} subjects · Coming Soon</span>
      </a>`);
    }
    const progPillsHtml = progPills.join('\n');

    programsBlockHtml = `
    <div class="popular-programs-block">
      <div class="popular-showcase-head">
        <h3>Academic Programs</h3>
        <a class="inline-text-link" href="/programs/" data-local-href="programs/index.html">View all tracks</a>
      </div>
      <div class="program-pills-grid">
        ${progPillsHtml}
      </div>
    </div>`;
  }

  return `<!-- PORTAL:POPULAR:START -->
  <section class="popular-showcase" aria-label="${escapeHtml(heading)} and Academic Programs">
    <div class="popular-showcase-head">
      <div>
        <div class="card-kicker">POPULAR SUBJECTS &amp; TRACKS</div>
        <h2>${escapeHtml(heading)}</h2>
      </div>
      <a class="button outline compact-btn" href="/courses/" data-local-href="courses/index.html">Browse All Courses</a>
    </div>
    <div class="popular-grid">
      ${courseCardsHtml}
    </div>${programsBlockHtml}
  </section>
  <!-- PORTAL:POPULAR:END -->`;
}

function stampHtmlPage(filePath, { assets, totals, latestVersion, footerTemplate = null, totalPageviews = 0, popularHtml = '' }) {
  let html = fs.readFileSync(filePath, 'utf8');
  const fileBase = path.basename(filePath);
  const coursesStr = totals.courses.toLocaleString();
  const verifiedStr = totals.verifiedAnswers.toLocaleString();
  const totalStr = totals.totalEntries.toLocaleString();
  const unverifiedStr = totals.studyGuideEntries.toLocaleString();
  const uncatCount = Number.isFinite(totals.uncategorizedEntries) ? totals.uncategorizedEntries : 0;
  const globalTotal = Number.isFinite(totals.globalTotalEntries)
    ? totals.globalTotalEntries
    : totals.totalEntries + uncatCount;
  const uncatStr = uncatCount.toLocaleString();
  const globalTotalStr = globalTotal.toLocaleString();
  const unansweredCount = Number.isFinite(totals.unansweredKnownWrongEntries)
    ? totals.unansweredKnownWrongEntries
    : 0;
  const unansweredStr = unansweredCount.toLocaleString();
  const allQuestionsCount = globalTotal + unansweredCount;
  const allQuestionsStr = allQuestionsCount.toLocaleString('en-US');
  const safePageviews = Number.isFinite(totalPageviews) && totalPageviews >= 0 ? Math.floor(totalPageviews) : 0;
  const pageviewsStr = formatPageviewsCount(safePageviews);
  const pageviewsExactTitle = `${pageviewsStr} total portal pageviews`;

  // Rewrite CSS / JS bundle links (supports both relative and root-relative /assets/ paths for 404.html)
  html = html.replace(
    /href="(\/?)(?:assets\/site\.[a-f0-9]+\.css|site\.css)"/g,
    `href="$1${assets.siteCss}"`
  );
  html = html.replace(
    /src="(\/?)(?:assets\/site\.[a-f0-9]+\.js|site\.js)"/g,
    `src="$1${assets.siteJs}"`
  );
  html = html.replace(
    /src="(?:assets\/dashboard\.[a-f0-9]+\.js|dashboard\.js)"/g,
    `src="${assets.dashboardJs}"`
  );
  if (assets.searchJs) {
    html = html.replace(
      /src="(?:assets\/search\.[a-f0-9]+\.js|search\.js)"/g,
      `src="${assets.searchJs}"`
    );
  }
  if (assets.communityJs) {
    html = html.replace(
      /src="(?:assets\/community\.[a-f0-9]+\.js|community\.js)"/g,
      `src="${assets.communityJs}"`
    );
  }
  if (assets.requestsJs) {
    html = html.replace(
      /src="(?:assets\/requests\.[a-f0-9]+\.js|requests\.js)"/g,
      `src="${assets.requestsJs}"`
    );
  }
  if (assets.modJs) {
    html = html.replace(
      /src="(?:assets\/mod\.[a-f0-9]+\.js|mod\.js)"/g,
      `src="${assets.modJs}"`
    );
  }
  if (assets.changelogJs) {
    html = html.replace(
      /src="(?:assets\/changelog\.[a-f0-9]+\.js|changelog\.js)"/g,
      `src="${assets.changelogJs}"`
    );
  }

  // Stamp amaes-version meta tag
  if (/<meta name="amaes-version" content="[^"]*"\s*\/?>/.test(html)) {
    html = html.replace(
      /<meta name="amaes-version" content="[^"]*"\s*\/?>/,
      `<meta name="amaes-version" content="${latestVersion}">`
    );
  }

  // Ensure PWA manifest, apple-touch-icon, OpenSearch, and theme-color exist on every root page
  const isModPage = fileBase === 'mod.html';
  if (!isModPage && !/<link rel="manifest"/.test(html) && /<link rel="icon"/.test(html)) {
    html = html.replace(
      /(<link rel="icon"[^>]*>)/,
      `$1\n  <link rel="apple-touch-icon" href="/assets/amaes-toolkit-logo.png">\n  <link rel="manifest" href="/site.webmanifest">\n  <meta name="theme-color" content="#0c0d10">`
    );
  } else if (isModPage && !/<meta name="theme-color"/.test(html) && /<link rel="icon"/.test(html)) {
    html = html.replace(
      /(<link rel="icon"[^>]*>)/,
      `$1\n  <meta name="theme-color" content="#0c0d10">`
    );
  }
  if (!isModPage && !/opensearch\.xml/.test(html) && /<link rel="manifest"[^>]*>/.test(html)) {
    html = html.replace(
      /(<link rel="manifest"[^>]*>)/,
      `$1\n  <link rel="search" type="application/opensearchdescription+xml" title="AMAES Toolkit" href="/opensearch.xml">`
    );
  }

  // Stamp canonical counts in [data-live-*]
  html = html.replace(
    /(<[^>]+data-live-courses[^>]*>)[^<]*(<\/[^>]+>)/g,
    `$1${coursesStr}$2`
  );
  html = html.replace(
    /(<[^>]+data-live-verified[^>]*>)[^<]*(<\/[^>]+>)/g,
    `$1${verifiedStr}$2`
  );
  html = html.replace(
    /(<[^>]+data-live-total[^>]*>)[^<]*(<\/[^>]+>)/g,
    `$1${totalStr}$2`
  );
  html = html.replace(
    /(<[^>]+data-live-unverified[^>]*>)[^<]*(<\/[^>]+>)/g,
    `$1${unverifiedStr}$2`
  );
  html = html.replace(
    /(<[^>]+data-live-uncategorized[^>]*>)[^<]*(<\/[^>]+>)/g,
    `$1${uncatStr}$2`
  );
  html = html.replace(
    /(<[^>]+data-live-global-total[^>]*>)[^<]*(<\/[^>]+>)/g,
    `$1${globalTotalStr}$2`
  );
  html = html.replace(
    /(<[^>]+data-live-unanswered[^>]*>)[^<]*(<\/[^>]+>)/g,
    `$1${unansweredStr}$2`
  );
  html = html.replace(
    /(<[^>]+data-live-all-questions[^>]*>)[^<]*(<\/[^>]+>)/g,
    `$1${allQuestionsStr}$2`
  );
  html = html.replace(
    /(<[^>]+data-live-pageviews[^>]*>)[^<]*(<\/[^>]+>)/g,
    (_m, openTag, closeTag) => {
      let updatedOpen = openTag;
      if (/\bdata-raw-pageviews="/.test(updatedOpen)) {
        updatedOpen = updatedOpen.replace(/\bdata-raw-pageviews="[^"]*"/, `data-raw-pageviews="${safePageviews}"`);
      }
      if (/\btitle="[^"]*total portal pageviews"/.test(updatedOpen)) {
        updatedOpen = updatedOpen.replace(/\btitle="[^"]*total portal pageviews"/, `title="${pageviewsExactTitle}"`);
      }
      return `${updatedOpen}${pageviewsStr}${closeTag}`;
    }
  );

  // Keep [data-pageviews-card] visible immediately at any visit count
  html = html.replace(
    /(<(?:div|a)\b[^>]*\bdata-pageviews-card\b)([^>]*)(>)/g,
    (_m, start, rest, end) => {
      const cleanedRest = rest.replace(/\s*\bhidden(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, '');
      return `${start}${cleanedRest}${end}`;
    }
  );

  // Stamp Popular Courses & Academic Programs showcase
  if (popularHtml && html.includes('<!-- PORTAL:POPULAR:START -->') && html.includes('<!-- PORTAL:POPULAR:END -->')) {
    html = html.replace(
      /<!--\s*PORTAL:POPULAR:START\s*-->[\s\S]*?<!--\s*PORTAL:POPULAR:END\s*-->/,
      popularHtml
    );
  }

  // Stamp unified footer between PORTAL:FOOTER markers
  if (html.includes('<!-- PORTAL:FOOTER:START -->') && html.includes('<!-- PORTAL:FOOTER:END -->')) {
    const renderedFooter = renderUnifiedFooter({
      rootRel: '',
      coursesRel: 'courses/index.html',
      coursesRelDir: 'courses/',
      programsRel: 'programs/index.html',
      rawDbHref: 'https://github.com/Study-Tool/database',
      partialTemplate: footerTemplate
    });
    html = html.replace(
      /<!--\s*PORTAL:FOOTER:START\s*-->[\s\S]*?<!--\s*PORTAL:FOOTER:END\s*-->/,
      renderedFooter
    );
  }

  // Idempotently stamp both JSON-LD count blocks (featureList and FAQPage on index.html)
  html = html.replace(
    /("Anonymous community answer sync across )[0-9,]+( courses and )[0-9,]+( verified answers")/g,
    `$1${coursesStr}$2${verifiedStr}$3`
  );
  html = html.replace(
    /(search all )[0-9,]+( courses directly at https:\/\/study-tool-amaes\.pages\.dev\/courses\/)/g,
    `$1${coursesStr}$2`
  );

  // Stamp version badges
  html = html.replace(
    /(id="(?:hero-version-badge|dashVersionBadge)"[^>]*>)v[0-9]+\.[0-9]+\.[0-9]+(<\/[^>]+>)/g,
    `$1v${latestVersion}$2`
  );
  html = html.replace(
    /("softwareVersion":\s*")[0-9]+\.[0-9]+\.[0-9]+(")/g,
    `$1${latestVersion}$2`
  );

  fs.writeFileSync(filePath, html, 'utf8');
}

function updateUpdatesJson(latestVersion) {
  const xpiPath = path.join(PORTAL_DIR, 'downloads', 'amaes-toolkit.xpi');
  const updates = fs.existsSync(xpiPath)
    ? [
        {
          version: latestVersion,
          update_link: 'https://study-tool-amaes.pages.dev/downloads/amaes-toolkit.xpi',
          update_info_url: 'https://study-tool-amaes.pages.dev/install'
        }
      ]
    : [];

  const payload = {
    addons: {
      'amaes-toolkit@study-tool.org': {
        updates
      }
    }
  };
  fs.writeFileSync(
    path.join(PORTAL_DIR, 'updates.json'),
    `${JSON.stringify(payload, null, 2)}\n`,
    'utf8'
  );
}

function decodeQrSvgPayload(svg) {
  const vbMatch = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
  if (!vbMatch) throw new Error('QR SVG missing viewBox');
  const width = Number(vbMatch[1]);
  const height = Number(vbMatch[2]);
  if (!width || width !== height) throw new Error(`QR SVG unexpected dimensions: ${width}x${height}`);

  const grid = Array.from({ length: width }, () => Array(width).fill(0));
  const transMatch = svg.match(/transform="translate\((\d+),\s*(\d+)\)"/);
  const ox = transMatch ? Number(transMatch[1]) : 0;
  const oy = transMatch ? Number(transMatch[2]) : 0;

  for (const m of svg.matchAll(/<rect[^>]*x="(\d+)"[^>]*y="(\d+)"[^>]*width="(\d+)"[^>]*height="(\d+)"[^>]*fill="#000000"/g)) {
    const x = Number(m[1]) + ox;
    const y = Number(m[2]) + oy;
    const rw = Number(m[3]);
    const rh = Number(m[4]);
    for (let dy = 0; dy < rh; dy += 1) {
      for (let dx = 0; dx < rw; dx += 1) {
        if (grid[y + dy] && x + dx < width) grid[y + dy][x + dx] = 1;
      }
    }
  }

  const pathMatch = svg.match(/<path[^>]*stroke="#000000"[^>]*d="([^"]+)"/);
  if (pathMatch) {
    let cx = 0;
    let cy = 0;
    for (const cmd of pathMatch[1].matchAll(/([MmHh])([^MmHh]*)/g)) {
      const op = cmd[1];
      const nums = (cmd[2].trim().match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      if (op === 'M') {
        cx = nums[0];
        cy = nums[1];
      } else if (op === 'm') {
        cx += nums[0];
        cy += nums[1];
      } else if (op === 'H') {
        const nx = nums[0];
        const y = Math.floor(cy);
        for (let x = Math.min(cx, nx); x < Math.max(cx, nx); x += 1) grid[y][x] = 1;
        cx = nx;
      } else if (op === 'h') {
        const len = nums[0];
        const y = Math.floor(cy);
        for (let x = cx; x < cx + len; x += 1) grid[y][x] = 1;
        cx += len;
      }
    }
  }

  let minX = width;
  let minY = width;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < width; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (grid[y][x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const size = maxX - minX + 1;
  if (size < 21 || (size - 17) % 4 !== 0) {
    throw new Error(`Invalid QR matrix size: ${size}`);
  }
  const version = (size - 17) / 4;
  const mat = Array.from({ length: size }, (_, r) =>
    Array.from({ length: size }, (_, c) => grid[minY + r][minX + c])
  );

  let fmt = 0;
  const fmtCoords = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
  ];
  for (const [r, c] of fmtCoords) fmt = (fmt << 1) | mat[r][c];
  fmt ^= 0x5412;
  const maskIdx = (fmt >> 10) & 7;

  const isFunc = Array.from({ length: size }, () => Array(size).fill(false));
  const markRect = (r0, c0, h, w) => {
    for (let r = Math.max(0, r0); r < Math.min(size, r0 + h); r += 1) {
      for (let c = Math.max(0, c0); c < Math.min(size, c0 + w); c += 1) {
        isFunc[r][c] = true;
      }
    }
  };
  markRect(0, 0, 9, 9);
  markRect(0, size - 8, 9, 8);
  markRect(size - 8, 0, 8, 9);
  for (let i = 8; i < size - 8; i += 1) {
    isFunc[6][i] = true;
    isFunc[i][6] = true;
  }
  if (version >= 2) {
    const alignCoords = version <= 6
      ? [6, size - 7]
      : [6, Math.floor((6 + size - 7) / 2), size - 7];
    for (const r of alignCoords) {
      for (const c of alignCoords) {
        if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
        markRect(r - 2, c - 2, 5, 5);
      }
    }
  }
  if (version >= 7) {
    markRect(0, size - 11, 6, 3);
    markRect(size - 11, 0, 3, 6);
  }

  const maskFns = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
  ];
  const maskFn = maskFns[maskIdx];

  const bits = [];
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let i = 0; i < size; i += 1) {
      const r = up ? size - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (!isFunc[r][c]) {
          bits.push(mat[r][c] ^ (maskFn(r, c) ? 1 : 0));
        }
      }
    }
    up = !up;
  }

  let pos = 0;
  const readBits = (n) => {
    let v = 0;
    for (let i = 0; i < n; i += 1) v = (v << 1) | (bits[pos++] || 0);
    return v;
  };
  let decoded = '';
  while (pos + 4 <= bits.length) {
    const mode = readBits(4);
    if (mode === 0) break;
    if (mode === 4) {
      const len = readBits(version <= 9 ? 8 : 16);
      const bytes = [];
      for (let i = 0; i < len; i += 1) bytes.push(readBits(8));
      decoded += Buffer.from(bytes).toString('utf8');
    } else if (mode === 2) {
      let len = readBits(version <= 9 ? 9 : 11);
      const tbl = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
      while (len >= 2) {
        const v = readBits(11);
        decoded += tbl[Math.floor(v / 45)] + tbl[v % 45];
        len -= 2;
      }
      if (len === 1) decoded += tbl[readBits(6)];
    } else {
      throw new Error(`Unsupported QR data mode: ${mode}`);
    }
  }
  return decoded;
}

function extractTagNumbers(html, attrName) {
  const re = new RegExp(`<[^>]+${attrName}[^>]*>([^<]+)<\\/[^>]+>`, 'g');
  const values = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const parsed = parseInt(m[1].replace(/,/g, '').trim(), 10);
    if (!Number.isNaN(parsed)) values.push(parsed);
  }
  return values;
}

function verifyPortal() {
  const errors = [];
  const portalManifestPath = path.join(PORTAL_DATA_DIR, 'manifest.json');
  const dbManifestPath = path.join(DATABASE_DATA_DIR, 'manifest.json');

  if (!fs.existsSync(portalManifestPath)) {
    throw new Error(`Missing ${portalManifestPath}. Run build-portal.mjs first.`);
  }
  const portalManifest = JSON.parse(fs.readFileSync(portalManifestPath, 'utf8'));
  const expectedCourses = portalManifest.totals.courses;
  const expectedVerified = portalManifest.totals.verifiedAnswers;
  const expectedTotal = portalManifest.totals.totalEntries;
  const expectedUnverified = Number.isFinite(portalManifest.totals.studyGuideEntries)
    ? portalManifest.totals.studyGuideEntries
    : Math.max(0, expectedTotal - expectedVerified);

  if (fs.existsSync(dbManifestPath)) {
    const dbManifest = JSON.parse(fs.readFileSync(dbManifestPath, 'utf8'));
    const dbTotal = dbManifest.totals.totalEntries;
    const dbUnverified = Number.isFinite(dbManifest.totals.studyGuideEntries)
      ? dbManifest.totals.studyGuideEntries
      : Math.max(0, dbTotal - dbManifest.totals.verifiedAnswers);
    if (
      dbManifest.totals.courses !== expectedCourses ||
      dbManifest.totals.verifiedAnswers !== expectedVerified ||
      dbTotal !== expectedTotal ||
      dbUnverified !== expectedUnverified
    ) {
      errors.push(
        `database/data/manifest.json (${dbManifest.totals.courses} courses / ${dbManifest.totals.verifiedAnswers} verified / ${dbTotal} total / ${dbUnverified} unverified) != portal/data/manifest.json (${expectedCourses} / ${expectedVerified} / ${expectedTotal} / ${expectedUnverified})`
      );
    }
  }

  // Sum per-course JSON counts
  let sumCourseVerified = 0;
  let sumCourseTotal = 0;
  for (const c of portalManifest.courses) {
    const p = path.join(PORTAL_COURSES_DATA_DIR, `${c.code}.json`);
    if (!fs.existsSync(p)) {
      errors.push(`Missing slim course JSON: ${p}`);
      continue;
    }
    const courseJson = JSON.parse(fs.readFileSync(p, 'utf8'));
    sumCourseVerified += courseJson.verifiedCount;
    sumCourseTotal += courseJson.totalEntries;
  }
  if (sumCourseVerified !== expectedVerified) {
    errors.push(`Sum of portal/data/courses/*.json verifiedCount (${sumCourseVerified}) != manifest (${expectedVerified})`);
  }
  if (sumCourseTotal !== expectedTotal) {
    errors.push(`Sum of portal/data/courses/*.json totalEntries (${sumCourseTotal}) != manifest (${expectedTotal})`);
  }

  // Verify counts & referenced bundles across HTML pages
  const pagesToCheck = [
    path.join(PORTAL_DIR, 'index.html'),
    path.join(PORTAL_DIR, 'install.html'),
    path.join(PORTAL_DIR, 'dashboard.html'),
    path.join(PORTAL_DIR, 'courses', 'index.html')
  ];

  for (const pagePath of pagesToCheck) {
    const html = fs.readFileSync(pagePath, 'utf8');
    const rel = path.relative(PORTAL_DIR, pagePath);

    const courseNums = extractTagNumbers(html, 'data-live-courses');
    const verifiedNums = extractTagNumbers(html, 'data-live-verified');
    const totalNums = extractTagNumbers(html, 'data-live-total');
    const unverifiedNums = extractTagNumbers(html, 'data-live-unverified');
    if (courseNums.length === 0) errors.push(`${rel}: missing [data-live-courses]`);
    if (verifiedNums.length === 0) errors.push(`${rel}: missing [data-live-verified]`);
    if (rel === path.join('courses', 'index.html')) {
      if (totalNums.length === 0) errors.push(`${rel}: missing [data-live-total]`);
      if (unverifiedNums.length === 0) errors.push(`${rel}: missing [data-live-unverified]`);
    }
    for (const n of courseNums) {
      if (n !== expectedCourses) errors.push(`${rel}: data-live-courses=${n} != ${expectedCourses}`);
    }
    for (const n of verifiedNums) {
      if (n !== expectedVerified) errors.push(`${rel}: data-live-verified=${n} != ${expectedVerified}`);
    }
    for (const n of totalNums) {
      if (n !== expectedTotal) errors.push(`${rel}: data-live-total=${n} != ${expectedTotal}`);
    }
    for (const n of unverifiedNums) {
      if (n !== expectedUnverified) errors.push(`${rel}: data-live-unverified=${n} != ${expectedUnverified}`);
    }

    // Verify hashed asset links exist
    const assetMatches = html.matchAll(/(?:href|src)="(?:\.\.\/)*(assets\/(?:site|courses|dashboard)\.[a-f0-9]+\.(?:css|js))"/g);
    let foundBundle = false;
    for (const match of assetMatches) {
      foundBundle = true;
      const diskPath = path.join(PORTAL_DIR, match[1]);
      if (!fs.existsSync(diskPath)) {
        errors.push(`${rel}: referenced bundle missing on disk: ${match[1]}`);
      }
    }
    if (!foundBundle) {
      errors.push(`${rel}: no fingerprinted assets/* bundle reference found`);
    }

    if (GENERIC_EMOJI_RE.test(html)) {
      errors.push(`${rel}: contains generic emoji character`);
    }
  }

  // Verify courses/index.html meta description and JSON-LD match verified count
  const coursesIdxHtml = fs.readFileSync(path.join(PORTAL_DIR, 'courses', 'index.html'), 'utf8');
  if (!coursesIdxHtml.includes(`${expectedVerified.toLocaleString()} verified answers`)) {
    errors.push(`courses/index.html: meta/JSON-LD does not contain "${expectedVerified.toLocaleString()} verified answers"`);
  }

  // Verify sitemap.xml lists every /courses/<dept>/<slug> page
  const sitemapPath = path.join(PORTAL_DIR, 'sitemap.xml');
  let sitemapLocs = new Set();
  if (!fs.existsSync(sitemapPath)) {
    errors.push('Missing portal/sitemap.xml');
  } else {
    const sitemapText = fs.readFileSync(sitemapPath, 'utf8');
    sitemapLocs = new Set(Array.from(sitemapText.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1].trim()));
    for (const staticLoc of [`${SITE_BASE}/`, `${SITE_BASE}/install`, `${SITE_BASE}/courses/`, `${SITE_BASE}/dashboard`]) {
      if (!sitemapLocs.has(staticLoc)) {
        errors.push(`sitemap.xml: missing static URL ${staticLoc}`);
      }
    }
  }

  // Verify _redirects covers every code-only redirect
  const redirectsPath = path.join(PORTAL_DIR, '_redirects');
  let redirectLines = new Set();
  if (!fs.existsSync(redirectsPath)) {
    errors.push('Missing portal/_redirects');
  } else {
    redirectLines = new Set(
      fs.readFileSync(redirectsPath, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
    );
  }

  // Verify all courses (including study-guide-only courses) render 100% of their entries in crawlable HTML + SEO tags
  for (const c of portalManifest.courses) {
    const expectedLoc = `${SITE_BASE}${c.canonicalPath}`;
    if (sitemapLocs.size > 0 && !sitemapLocs.has(expectedLoc)) {
      errors.push(`sitemap.xml: missing course URL ${expectedLoc}`);
    }
    const oldPath = `/courses/${c.dept}/${slugify(c.code)}`;
    if (oldPath !== c.canonicalPath && redirectLines.size > 0) {
      const expectedRule = `${oldPath} ${c.canonicalPath} 301`;
      if (!redirectLines.has(expectedRule)) {
        errors.push(`_redirects: missing code-only redirect "${expectedRule}"`);
      }
    }

    const full = path.join(PORTAL_DIR, 'courses', c.dept, `${c.slug}.html`);
    if (!fs.existsSync(full)) {
      errors.push(`Missing course page: courses/${c.dept}/${c.slug}.html`);
    } else {
      const content = fs.readFileSync(full, 'utf8');
      const cardCount = (content.match(/class="qa-card"/g) || []).length;
      const expectedStaticCards = c.totalEntries > COURSE_PAGE_SIZE ? COURSE_PAGE_SIZE : c.totalEntries;
      if (cardCount !== expectedStaticCards) {
        errors.push(`courses/${c.dept}/${c.slug}.html: expected ${expectedStaticCards} crawlable HTML cards, found ${cardCount}`);
      }
      if (c.totalEntries > COURSE_PAGE_SIZE) {
        if (!content.includes(`data-paginated-course="${c.code}"`)) {
          errors.push(`courses/${c.dept}/${c.slug}.html: missing data-paginated-course="${c.code}"`);
        }
        if (!content.includes(`data-course-json="/data/courses/${c.code}.json"`)) {
          errors.push(`courses/${c.dept}/${c.slug}.html: missing data-course-json="/data/courses/${c.code}.json"`);
        }
        const courseJsonPath = path.join(PORTAL_COURSES_DATA_DIR, `${c.code}.json`);
        if (!fs.existsSync(courseJsonPath)) {
          errors.push(`Missing paginated course JSON: data/courses/${c.code}.json`);
        } else {
          const courseJson = JSON.parse(fs.readFileSync(courseJsonPath, 'utf8'));
          const jsonCount = Array.isArray(courseJson.questions) ? courseJson.questions.length : 0;
          if (jsonCount !== c.totalEntries) {
            errors.push(`data/courses/${c.code}.json: expected ${c.totalEntries} questions, found ${jsonCount}`);
          }
        }
      }
      if (!/<title>[^<]+<\/title>/i.test(content)) {
        errors.push(`courses/${c.dept}/${c.slug}.html: missing <title>`);
      }
      if (!/<meta\s+name="description"\s+content="[^"]+"/i.test(content)) {
        errors.push(`courses/${c.dept}/${c.slug}.html: missing <meta name="description">`);
      }
      if (!content.includes(`<link rel="canonical" href="${expectedLoc}">`)) {
        errors.push(`courses/${c.dept}/${c.slug}.html: missing canonical link ${expectedLoc}`);
      }
      if (!/<script\s+type="application\/ld\+json">/i.test(content)) {
        errors.push(`courses/${c.dept}/${c.slug}.html: missing JSON-LD structured data`);
      }
    }
  }

  // Verify updates.json only emits .xpi update_link entries and points to an existing file
  const updates = JSON.parse(fs.readFileSync(path.join(PORTAL_DIR, 'updates.json'), 'utf8'));
  const updateList = updates?.addons?.['amaes-toolkit@study-tool.org']?.updates || [];
  for (const item of updateList) {
    if (!item.update_link || !item.update_link.endsWith('.xpi')) {
      errors.push(`updates.json: update_link must point to a signed .xpi package (got ${item.update_link || 'empty'})`);
      continue;
    }
    if (item.update_link.startsWith('https://study-tool-amaes.pages.dev/')) {
      const relLocal = item.update_link.replace('https://study-tool-amaes.pages.dev/', '');
      if (!fs.existsSync(path.join(PORTAL_DIR, relLocal))) {
        errors.push(`updates.json: dead update_link target ${relLocal}`);
      }
    }
  }

  // Verify QR SVG decodes to canonical portal URL
  const qrSvgPath = path.join(ASSETS_DIR, 'amaes-toolkit-qr.svg');
  if (!fs.existsSync(qrSvgPath)) {
    errors.push('Missing portal/assets/amaes-toolkit-qr.svg');
  } else {
    try {
      const qrDecoded = decodeQrSvgPayload(fs.readFileSync(qrSvgPath, 'utf8'));
      if (qrDecoded !== 'https://study-tool-amaes.pages.dev/') {
        errors.push(`amaes-toolkit-qr.svg: decoded payload "${qrDecoded}" !== "https://study-tool-amaes.pages.dev/"`);
      }
    } catch (err) {
      errors.push(`amaes-toolkit-qr.svg: failed to decode QR payload (${err.message})`);
    }
  }

  // Verify LICENSE and TERMS.md links on index.html and install.html
  const indexHtml = fs.readFileSync(path.join(PORTAL_DIR, 'index.html'), 'utf8');
  const installHtml = fs.readFileSync(path.join(PORTAL_DIR, 'install.html'), 'utf8');
  for (const [pageName, html] of [['index.html', indexHtml], ['install.html', installHtml]]) {
    if (html.includes('blob/main/LICENSE')) {
      errors.push(`${pageName}: contains broken link blob/main/LICENSE (expected extension/LICENSE)`);
    }
    if (html.includes('blob/main/docs/TERMS.md')) {
      errors.push(`${pageName}: contains broken link blob/main/docs/TERMS.md (expected extension/docs/TERMS.md)`);
    }
  }
  if (!indexHtml.includes('https://github.com/Study-Tool/amaes/blob/main/extension/LICENSE')) {
    errors.push('index.html: missing canonical extension/LICENSE link');
  }
  if (!indexHtml.includes('https://github.com/Study-Tool/amaes/blob/main/extension/docs/TERMS.md')) {
    errors.push('index.html: missing canonical extension/docs/TERMS.md link');
  }
  if (!installHtml.includes('https://github.com/Study-Tool/amaes/blob/main/extension/docs/TERMS.md')) {
    errors.push('install.html: missing canonical extension/docs/TERMS.md link');
  }

  // Verify portal/data/search-manifest.json and all 3 hashed search shards
  const searchManifestPath = path.join(PORTAL_DATA_DIR, 'search-manifest.json');
  if (!fs.existsSync(searchManifestPath)) {
    errors.push('Missing portal/data/search-manifest.json');
  } else {
    try {
      const sm = JSON.parse(fs.readFileSync(searchManifestPath, 'utf8'));
      const expectedTiers = [
        ['verified', 'verified'],
        ['study_guide', 'study_guide'],
        ['uncategorized', 'uncategorized'],
        ['unanswered', 'unanswered']
      ];
      for (const [key, expectedTier] of expectedTiers) {
        const meta = sm?.shards?.[key];
        if (!meta || !meta.path) {
          errors.push(`search-manifest.json: missing shard metadata for ${key}`);
          continue;
        }
        const shardPath = path.join(PORTAL_DIR, meta.path);
        if (!fs.existsSync(shardPath)) {
          errors.push(`search-manifest.json: missing shard file on disk: ${meta.path}`);
          continue;
        }
        try {
          const parsed = JSON.parse(fs.readFileSync(shardPath, 'utf8'));
          if (parsed.schemaVersion !== 1 || parsed.tier !== expectedTier || !Array.isArray(parsed.items)) {
            errors.push(`${meta.path}: invalid shard schema (tier=${parsed.tier}, expected=${expectedTier})`);
          } else if (parsed.items.length !== meta.count) {
            errors.push(`${meta.path}: items.length (${parsed.items.length}) != manifest count (${meta.count})`);
          }
          if (parsed.items && parsed.items.length > 0) {
            const sample = parsed.items[0];
            if ('choices' in sample || 'wrongAnswers' in sample) {
              errors.push(`${meta.path}: shard item must omit choices/wrongAnswers`);
            }
            if (expectedTier === 'unanswered') {
              if (
                sample.a !== '' ||
                !Array.isArray(sample.wa) ||
                sample.wa.length === 0 ||
                (Number(sample.f) & FLAG_UNANSWERED) === 0
              ) {
                errors.push(`${meta.path}: unanswered shard item missing empty a, wa[], or FLAG_UNANSWERED`);
              }
            }
          }
        } catch (err) {
          errors.push(`${meta.path}: invalid JSON (${err.message})`);
        }
      }
    } catch (err) {
      errors.push(`search-manifest.json: invalid JSON (${err.message})`);
    }
  }

  // Verify UNCATEGORIZED paginated course & JSON when uncategorized data exists
  const hasUncatSource = Boolean(portalManifest.uncategorized) ||
    fs.existsSync(path.join(DATABASE_DATA_DIR, 'archive', '_uncategorized.json'));
  if (hasUncatSource) {
    const uncatJsonPath = path.join(PORTAL_COURSES_DATA_DIR, 'UNCATEGORIZED.json');
    if (!fs.existsSync(uncatJsonPath)) {
      errors.push('Missing portal/data/courses/UNCATEGORIZED.json');
    } else {
      try {
        const uncatJson = JSON.parse(fs.readFileSync(uncatJsonPath, 'utf8'));
        const expectedUncatCount = portalManifest.uncategorized
          ? portalManifest.uncategorized.totalEntries
          : uncatJson.totalEntries;
        if (!Array.isArray(uncatJson.questions) || uncatJson.questions.length !== expectedUncatCount) {
          errors.push(`UNCATEGORIZED.json: questions length (${uncatJson.questions?.length}) != expected (${expectedUncatCount})`);
        }
      } catch (err) {
        errors.push(`UNCATEGORIZED.json: invalid JSON (${err.message})`);
      }
    }

    const uncatPageSize = 100;
    const expectedUncatCount = portalManifest.uncategorized.totalEntries || 0;
    const expectedUncatPages = Math.max(1, Math.ceil(expectedUncatCount / uncatPageSize));
    let totalStaticUncatCards = 0;

    for (let p = 1; p <= expectedUncatPages; p += 1) {
      const uncatHtmlPath = p === 1
        ? path.join(PORTAL_DIR, 'courses', 'other', 'uncategorized.html')
        : path.join(PORTAL_DIR, 'courses', 'other', 'uncategorized', 'page', `${p}.html`);
      const relLabel = p === 1
        ? 'courses/other/uncategorized.html'
        : `courses/other/uncategorized/page/${p}.html`;
      if (!fs.existsSync(uncatHtmlPath)) {
        errors.push(`Missing paginated course page: ${relLabel}`);
        continue;
      }
      const uncatHtml = fs.readFileSync(uncatHtmlPath, 'utf8');
      const staticCards = (uncatHtml.match(/class="qa-card"/g) || []).length;
      if (staticCards === 0 || staticCards > uncatPageSize) {
        errors.push(`${relLabel}: expected 1..${uncatPageSize} static .qa-card nodes, found ${staticCards}`);
      }
      totalStaticUncatCards += staticCards;
      if (p === 1) {
        if (!uncatHtml.includes('data-paginated-course="UNCATEGORIZED"')) {
          errors.push(`${relLabel}: missing data-paginated-course="UNCATEGORIZED"`);
        }
        if (!uncatHtml.includes('data-course-json="/data/courses/UNCATEGORIZED.json"')) {
          errors.push(`${relLabel}: missing data-course-json="/data/courses/UNCATEGORIZED.json"`);
        }
      }
      if (GENERIC_EMOJI_RE.test(uncatHtml)) {
        errors.push(`${relLabel}: contains generic emoji character`);
      }
      const expectedLoc = p === 1
        ? `${SITE_BASE}/courses/other/uncategorized`
        : `${SITE_BASE}/courses/other/uncategorized/page/${p}`;
      if (sitemapLocs.size > 0 && !sitemapLocs.has(expectedLoc)) {
        errors.push(`sitemap.xml: missing uncategorized URL ${expectedLoc}`);
      }
    }

    if (expectedUncatCount > 0 && totalStaticUncatCards !== expectedUncatCount) {
      errors.push(
        `Uncategorized static pages total cards (${totalStaticUncatCards}) != manifest uncategorized count (${expectedUncatCount})`
      );
    }

    if (redirectLines.size > 0 && !redirectLines.has('/courses/uncategorized /courses/other/uncategorized 301')) {
      errors.push('_redirects: missing "/courses/uncategorized /courses/other/uncategorized 301"');
    }
    if (redirectLines.size > 0 && !redirectLines.has('/courses/other/uncategorized/page/1 /courses/other/uncategorized 301')) {
      errors.push('_redirects: missing "/courses/other/uncategorized/page/1 /courses/other/uncategorized 301"');
    }
  }

  // Verify dedicated /search page when present or verifying canonical portal
  const searchHtmlPath = path.join(PORTAL_DIR, 'search.html');
  const searchJsPath = path.join(PORTAL_DIR, 'search.js');
  const requireSearchPage = PORTAL_DIR === DEFAULT_PORTAL_DIR ||
    fs.existsSync(searchHtmlPath) ||
    fs.existsSync(searchJsPath);
  if (requireSearchPage) {
    if (!fs.existsSync(searchHtmlPath)) {
      errors.push('Missing portal/search.html');
    } else {
      const searchHtml = fs.readFileSync(searchHtmlPath, 'utf8');
      if (GENERIC_EMOJI_RE.test(searchHtml)) {
        errors.push('search.html: contains generic emoji character');
      }
      const searchAssetMatches = Array.from(
        searchHtml.matchAll(/(?:href|src)="(assets\/(?:site|search)\.[a-f0-9]+\.(?:css|js))"/g)
      );
      let hasSearchJs = false;
      for (const m of searchAssetMatches) {
        if (m[1].startsWith('assets/search.')) hasSearchJs = true;
        if (!fs.existsSync(path.join(PORTAL_DIR, m[1]))) {
          errors.push(`search.html: referenced bundle missing on disk: ${m[1]}`);
        }
      }
      if (!hasSearchJs) {
        errors.push('search.html: missing fingerprinted assets/search.<hash>.js bundle reference');
      }
      if (PORTAL_DIR === DEFAULT_PORTAL_DIR && !/<meta\s+name="robots"\s+content="noindex,\s*follow"/i.test(searchHtml)) {
        errors.push('search.html: expected <meta name="robots" content="noindex, follow">');
      }
    }
    if (sitemapLocs.size > 0 && sitemapLocs.has(`${SITE_BASE}/search`)) {
      errors.push(`sitemap.xml: must exclude noindex URL ${SITE_BASE}/search`);
    }
  }

  // Verify dedicated /community page when present or verifying canonical portal
  const communityHtmlPath = path.join(PORTAL_DIR, 'community.html');
  const requestsJsPath = path.join(PORTAL_DIR, 'requests.js');
  const requireCommunityPage = PORTAL_DIR === DEFAULT_PORTAL_DIR ||
    fs.existsSync(communityHtmlPath) ||
    fs.existsSync(requestsJsPath);
  if (requireCommunityPage) {
    if (!fs.existsSync(communityHtmlPath)) {
      errors.push('Missing portal/community.html');
    } else {
      const communityHtml = fs.readFileSync(communityHtmlPath, 'utf8');
      if (GENERIC_EMOJI_RE.test(communityHtml)) {
        errors.push('community.html: contains generic emoji character');
      }
      const reqAssetMatches = Array.from(
        communityHtml.matchAll(/(?:href|src)="(assets\/(?:site|community|requests)\.[a-f0-9]+\.(?:css|js))"/g)
      );
      let hasCommunityJs = false;
      let hasRequestsJs = false;
      for (const m of reqAssetMatches) {
        if (m[1].startsWith('assets/community.')) hasCommunityJs = true;
        if (m[1].startsWith('assets/requests.')) hasRequestsJs = true;
        if (!fs.existsSync(path.join(PORTAL_DIR, m[1]))) {
          errors.push(`community.html: referenced bundle missing on disk: ${m[1]}`);
        }
      }
      if (!hasCommunityJs) {
        errors.push('community.html: missing fingerprinted assets/community.<hash>.js bundle reference');
      }
      if (!hasRequestsJs) {
        errors.push('community.html: missing fingerprinted assets/requests.<hash>.js bundle reference');
      }
    }
    if (sitemapLocs.size > 0 && !sitemapLocs.has(`${SITE_BASE}/community`)) {
      errors.push(`sitemap.xml: missing static URL ${SITE_BASE}/community`);
    }
  }

  // Verify portal/_headers exists and has proper order
  const headersPath = path.join(PORTAL_DIR, '_headers');
  if (!fs.existsSync(headersPath)) {
    errors.push('Missing portal/_headers');
  } else {
    const headersText = fs.readFileSync(headersPath, 'utf8');
    const idxWildcard = headersText.indexOf('/assets/*');
    const idxSiteCss = headersText.indexOf('/assets/site.*.css');
    if (idxWildcard === -1 || idxSiteCss === -1 || idxWildcard > idxSiteCss) {
      errors.push('portal/_headers: /assets/* must appear before /assets/site.*.css');
    }
    if (requireSearchPage) {
      const idxSearchJson = headersText.indexOf('/assets/search-*.json');
      const idxSearchJs = headersText.indexOf('/assets/search.*.js');
      if (idxSearchJson === -1 || idxWildcard > idxSearchJson) {
        errors.push('portal/_headers: /assets/search-*.json must appear after /assets/*');
      }
      if (idxSearchJs === -1 || idxWildcard > idxSearchJs) {
        errors.push('portal/_headers: /assets/search.*.js must appear after /assets/*');
      }
    }
    if (PORTAL_DIR === DEFAULT_PORTAL_DIR) {
      const idxChangelogJs = headersText.indexOf('/assets/changelog.*.js');
      if (idxChangelogJs === -1 || idxWildcard > idxChangelogJs) {
        errors.push('portal/_headers: /assets/changelog.*.js must appear after /assets/*');
      }
      const rootBlockMatch = headersText.match(/(?:^|\r?\n)\/\*\r?\n([\s\S]*?)(?=\r?\n\/|\s*$)/);
      const rootBlock = rootBlockMatch ? rootBlockMatch[1] : '';
      if (/^\s*Cache-Control:/mi.test(rootBlock)) {
        errors.push('portal/_headers: /* must not set Cache-Control');
      }
      if (/^\s*Referrer-Policy:/mi.test(rootBlock)) {
        errors.push('portal/_headers: /* must not set Referrer-Policy');
      }
      if (!/^\s*Strict-Transport-Security:\s*max-age=31536000;\s*includeSubDomains/mi.test(rootBlock)) {
        errors.push('portal/_headers: /* missing Strict-Transport-Security');
      }
      const cspLines = Array.from(headersText.matchAll(/^\s*Content-Security-Policy:\s*(.+)$/gmi), (m) => m[1]);
      if (cspLines.length === 0) {
        errors.push('portal/_headers: missing Content-Security-Policy');
      }
      for (const csp of cspLines) {
        const scriptSrcMatch = csp.match(/script-src\s+([^;]+)/i);
        if (!scriptSrcMatch || /'unsafe-inline'/i.test(scriptSrcMatch[1])) {
          errors.push('portal/_headers: script-src must not contain unsafe-inline');
        }
        if (!/form-action\s+'self'/i.test(csp)) {
          errors.push("portal/_headers: CSP missing form-action 'self'");
        }
      }
      const themeHash = "'sha256-tO3/g4Ugar2B2McFCpeoPIhromSJj4Nw0vZDXeFJFn4='";
      const notFoundHash = "'sha256-MGNNrH8K6UYxKQLXyWGlHVxAacuXxrVu5KdM3c52WDM='";
      if (!rootBlock.includes(themeHash) || !rootBlock.includes(notFoundHash)) {
        errors.push('portal/_headers: /* CSP missing required inline script SHA-256 hashes');
      }
      if (/^\/:(?:403|500)\b/m.test(headersText)) {
        errors.push('portal/_headers: must not contain /:403 or /:500 wildcard rules');
      }
      const modSection = headersText.split('# 3. Private moderation deck')[1] || '';
      if (!modSection.includes('Cache-Control: private, no-store')) {
        errors.push('portal/_headers: /mod must set Cache-Control: private, no-store');
      }
      if (!modSection.includes('Referrer-Policy: no-referrer')) {
        errors.push('portal/_headers: /mod must set Referrer-Policy: no-referrer');
      }
      if (!modSection.includes(themeHash) || modSection.includes(notFoundHash)) {
        errors.push('portal/_headers: /mod CSP must include only the theme script hash');
      }
      if (!headersText.includes('/404\n  Cache-Control: private, no-store')) {
        errors.push('portal/_headers: /404 must set Cache-Control: private, no-store');
      }
    }
  }

  if (PORTAL_DIR === DEFAULT_PORTAL_DIR) {
    for (const excluded of [`${SITE_BASE}/search`, `${SITE_BASE}/404`, `${SITE_BASE}/mod`]) {
      if (sitemapLocs.has(excluded)) {
        errors.push(`sitemap.xml: must exclude ${excluded}`);
      }
    }

    const notFoundPath = path.join(PORTAL_DIR, '404.html');
    if (!fs.existsSync(notFoundPath)) {
      errors.push('Missing portal/404.html');
    } else {
      const html404 = fs.readFileSync(notFoundPath, 'utf8');
      if (!/<meta\s+name="robots"\s+content="noindex,\s*nofollow"/i.test(html404)) {
        errors.push('404.html: expected <meta name="robots" content="noindex, nofollow">');
      }
      if (/<link\s+rel="canonical"/i.test(html404)) {
        errors.push('404.html: must not include rel="canonical"');
      }
    }

    const modHtmlPath = path.join(PORTAL_DIR, 'mod.html');
    if (!fs.existsSync(modHtmlPath)) {
      errors.push('Missing portal/mod.html');
    } else {
      const modHtml = fs.readFileSync(modHtmlPath, 'utf8');
      if (!/<meta\s+name="robots"\s+content="noindex,\s*nofollow,\s*noarchive"/i.test(modHtml)) {
        errors.push('mod.html: expected <meta name="robots" content="noindex, nofollow, noarchive">');
      }
      if (/<link\s+rel="canonical"/i.test(modHtml)) {
        errors.push('mod.html: must not include rel="canonical"');
      }
      const modAsset = modHtml.match(/src="(assets\/mod\.[a-f0-9]+\.js)"/);
      if (!modAsset || !fs.existsSync(path.join(PORTAL_DIR, modAsset[1]))) {
        errors.push('mod.html: missing fingerprinted assets/mod.<hash>.js bundle');
      }
    }

    const changelogHtmlPath = path.join(PORTAL_DIR, 'changelog.html');
    if (!fs.existsSync(changelogHtmlPath)) {
      errors.push('Missing portal/changelog.html');
    } else {
      const changelogHtml = fs.readFileSync(changelogHtmlPath, 'utf8');
      const clAsset = changelogHtml.match(/src="(assets\/changelog\.[a-f0-9]+\.js)"/);
      if (!clAsset || !fs.existsSync(path.join(PORTAL_DIR, clAsset[1]))) {
        errors.push('changelog.html: missing fingerprinted assets/changelog.<hash>.js bundle');
      }
    }

    const fullPortalHtmlFiles = [
      'index.html',
      'install.html',
      'dashboard.html',
      'search.html',
      'community.html',
      'about.html',
      'changelog.html',
      'privacy.html',
      'terms.html',
      'mod.html',
      '404.html',
      path.join('courses', 'index.html'),
      path.join('programs', 'index.html')
    ];
    for (const rel of fullPortalHtmlFiles) {
      const p = path.join(PORTAL_DIR, rel);
      if (!fs.existsSync(p)) {
        errors.push(`Missing ${rel}`);
        continue;
      }
      const html = fs.readFileSync(p, 'utf8');
      if (!html.includes('class="skip-to-content"')) {
        errors.push(`${rel}: missing .skip-to-content link`);
      }
      if (!html.includes('id="main-content"')) {
        errors.push(`${rel}: missing id="main-content" landmark`);
      }
      if (GENERIC_EMOJI_RE.test(html)) {
        errors.push(`${rel}: contains generic emoji character`);
      }
    }

    const manifestWebPath = path.join(PORTAL_DIR, 'site.webmanifest');
    if (!fs.existsSync(manifestWebPath)) {
      errors.push('Missing portal/site.webmanifest');
    } else {
      try {
        const wm = JSON.parse(fs.readFileSync(manifestWebPath, 'utf8'));
        const icons = Array.isArray(wm.icons) ? wm.icons : [];
        for (const reqSize of ['192x192', '512x512']) {
          const entry = icons.find((ic) => ic && ic.sizes === reqSize && typeof ic.src === 'string');
          if (!entry) {
            errors.push(`site.webmanifest: missing ${reqSize} icon entry`);
          } else {
            const diskIcon = path.join(PORTAL_DIR, entry.src.replace(/^\/+/, ''));
            if (!fs.existsSync(diskIcon)) {
              errors.push(`site.webmanifest: missing icon file on disk: ${entry.src}`);
            }
          }
        }
      } catch (err) {
        errors.push(`site.webmanifest: invalid JSON (${err.message})`);
      }
    }
  }

  // Verify unified footer parity when canonical portal or partials/footer.html is present
  const footerPartialPath = path.join(PORTAL_DIR, 'partials', 'footer.html');
  const requireFooterParity = PORTAL_DIR === DEFAULT_PORTAL_DIR || fs.existsSync(footerPartialPath);
  const checkUnifiedFooterMarkers = (relLabel, html, requireMarkers = true) => {
    if (requireMarkers && (!html.includes('<!-- PORTAL:FOOTER:START -->') || !html.includes('<!-- PORTAL:FOOTER:END -->'))) {
      errors.push(`${relLabel}: missing <!-- PORTAL:FOOTER:START/END --> markers`);
    }
    if (!html.includes('<footer class="site-footer"')) {
      errors.push(`${relLabel}: missing <footer class="site-footer"`);
    }
    if (!html.includes('id="footer-db-link"')) {
      errors.push(`${relLabel}: missing #footer-db-link`);
    }
    if (!html.includes('id="footer-repo-link"')) {
      errors.push(`${relLabel}: missing #footer-repo-link`);
    }
    if (!html.includes('id="footer-support-link"')) {
      errors.push(`${relLabel}: missing #footer-support-link`);
    }
    if (!html.includes('AMA Education System (AMAES)')) {
      errors.push(`${relLabel}: missing unified footer independence notice`);
    }
  };
  if (requireFooterParity) {
    if (!fs.existsSync(footerPartialPath)) {
      errors.push('Missing portal/partials/footer.html');
    } else {
      const partialContent = fs.readFileSync(footerPartialPath, 'utf8');
      checkUnifiedFooterMarkers('partials/footer.html', partialContent, false);
      const expectedIndexFooter = renderUnifiedFooter({
        rootRel: '',
        coursesRel: 'courses/index.html',
        coursesRelDir: 'courses/',
        programsRel: 'programs/index.html',
        rawDbHref: 'https://github.com/Study-Tool/database',
        partialTemplate: partialContent
      });
      if (!indexHtml.includes(expectedIndexFooter)) {
        errors.push('index.html: compiled footer does not match portal/partials/footer.html');
      }
    }
    for (const staticRel of ['index.html', 'install.html', 'dashboard.html', 'search.html', path.join('courses', 'index.html')]) {
      const p = path.join(PORTAL_DIR, staticRel);
      if (fs.existsSync(p)) {
        checkUnifiedFooterMarkers(staticRel, fs.readFileSync(p, 'utf8'));
      }
    }
    for (const c of portalManifest.courses) {
      const rel = path.join('courses', c.dept, `${c.slug}.html`);
      const p = path.join(PORTAL_DIR, rel);
      if (fs.existsSync(p)) {
        checkUnifiedFooterMarkers(rel, fs.readFileSync(p, 'utf8'));
      }
    }
    if (portalManifest.uncategorized) {
      const uncatPages = Math.max(1, Math.ceil((portalManifest.uncategorized.totalEntries || 0) / 100));
      for (let p = 1; p <= uncatPages; p += 1) {
        const relLabel = p === 1
          ? 'courses/other/uncategorized.html'
          : `courses/other/uncategorized/page/${p}.html`;
        const uncatPath = p === 1
          ? path.join(PORTAL_DIR, 'courses', 'other', 'uncategorized.html')
          : path.join(PORTAL_DIR, 'courses', 'other', 'uncategorized', 'page', `${p}.html`);
        if (fs.existsSync(uncatPath)) {
          checkUnifiedFooterMarkers(relLabel, fs.readFileSync(uncatPath, 'utf8'));
        }
      }
    }
  }

  // Verify portal-stats.json schema & pageview stamping when present or canonical portal
  const statsPath = path.join(PORTAL_DATA_DIR, 'portal-stats.json');
  const requireStats = PORTAL_DIR === DEFAULT_PORTAL_DIR || fs.existsSync(statsPath);
  let verifiedStatsTotal = 0;
  if (requireStats) {
    if (!fs.existsSync(statsPath)) {
      errors.push('Missing portal/data/portal-stats.json');
    } else {
      try {
        const stats = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
        if (!stats || stats.schemaVersion !== 1) {
          errors.push('portal-stats.json: schemaVersion must be 1');
        }
        if (
          !stats?.totals ||
          !Number.isFinite(stats.totals.pageviews) ||
          stats.totals.pageviews < 0 ||
          !Number.isFinite(stats.totals.courseViews) ||
          stats.totals.courseViews < 0
        ) {
          errors.push('portal-stats.json: invalid totals.pageviews or totals.courseViews');
        } else {
          verifiedStatsTotal = Math.floor(stats.totals.pageviews);
        }
        if (!stats?.months || typeof stats.months !== 'object' || Array.isArray(stats.months)) {
          errors.push('portal-stats.json: months must be a plain object');
        }
        if (!Array.isArray(stats?.topSubjects)) {
          errors.push('portal-stats.json: topSubjects must be an array');
        }
        const expectedPvLabel = formatPageviewsCount(verifiedStatsTotal);
        const dashHtml = fs.readFileSync(path.join(PORTAL_DIR, 'dashboard.html'), 'utf8');
        const dashPvMatch = dashHtml.match(/<[^>]+data-live-pageviews[^>]*>([^<]*)<\/[^>]+>/);
        if (dashPvMatch && dashPvMatch[1].trim() !== expectedPvLabel) {
          errors.push(`dashboard.html: [data-live-pageviews]="${dashPvMatch[1].trim()}" != "${expectedPvLabel}"`);
        }
        const indexPvMatch = indexHtml.match(/<[^>]+data-live-pageviews[^>]*>([^<]*)<\/[^>]+>/);
        if (indexPvMatch && indexPvMatch[1].trim() !== expectedPvLabel) {
          errors.push(`index.html: [data-live-pageviews]="${indexPvMatch[1].trim()}" != "${expectedPvLabel}"`);
        }
        if (indexHtml.includes('data-pageviews-card')) {
          const cardTagMatch = indexHtml.match(/<(?:div|a)\b[^>]*\bdata-pageviews-card\b[^>]*>/);
          const hasHidden = Boolean(cardTagMatch && /\bhidden\b/.test(cardTagMatch[0]));
          if (hasHidden) {
            errors.push('index.html: data-pageviews-card must be visible');
          }
        }
      } catch (err) {
        errors.push(`portal-stats.json: invalid JSON (${err.message})`);
      }
    }
  }

  // Verify programs.json coverage, /programs/ HTML pages, and sitemap inclusion when present or canonical portal
  const programsPath = path.join(PORTAL_DATA_DIR, 'programs.json');
  const requirePrograms = PORTAL_DIR === DEFAULT_PORTAL_DIR || fs.existsSync(programsPath);
  if (requirePrograms) {
    if (!fs.existsSync(programsPath)) {
      errors.push('Missing portal/data/programs.json');
    } else {
      try {
        const progJson = JSON.parse(fs.readFileSync(programsPath, 'utf8'));
        const programs = Array.isArray(progJson?.programs) ? progJson.programs : [];
        if (progJson?.schemaVersion !== 1 || programs.length === 0) {
          errors.push('programs.json: invalid schemaVersion or empty programs[]');
        } else {
          for (const c of portalManifest.courses) {
            if (!programs.some((p) => matchesProgram(c.code, p))) {
              errors.push(`programs.json: unmapped course ${c.code}`);
            }
          }
          const progIdxPath = path.join(PORTAL_DIR, 'programs', 'index.html');
          if (!fs.existsSync(progIdxPath)) {
            errors.push('Missing portal/programs/index.html');
          } else {
            const progIdxHtml = fs.readFileSync(progIdxPath, 'utf8');
            if (GENERIC_EMOJI_RE.test(progIdxHtml)) {
              errors.push('programs/index.html: contains generic emoji character');
            }
            if (requireFooterParity) {
              checkUnifiedFooterMarkers('programs/index.html', progIdxHtml);
            }
          }
          if (sitemapLocs.size > 0 && !sitemapLocs.has(`${SITE_BASE}/programs/`)) {
            errors.push(`sitemap.xml: missing ${SITE_BASE}/programs/`);
          }
          for (const prog of programs) {
            const progFile = path.join(PORTAL_DIR, 'programs', `${prog.slug}.html`);
            const relProg = path.join('programs', `${prog.slug}.html`);
            if (!fs.existsSync(progFile)) {
              errors.push(`Missing program page: ${relProg}`);
            } else {
              const progHtml = fs.readFileSync(progFile, 'utf8');
              if (GENERIC_EMOJI_RE.test(progHtml)) {
                errors.push(`${relProg}: contains generic emoji character`);
              }
              if (requireFooterParity) {
                checkUnifiedFooterMarkers(relProg, progHtml);
              }
            }
            if (sitemapLocs.size > 0 && !sitemapLocs.has(`${SITE_BASE}/programs/${prog.slug}`)) {
              errors.push(`sitemap.xml: missing ${SITE_BASE}/programs/${prog.slug}`);
            }
          }
        }
      } catch (err) {
        errors.push(`programs.json: invalid JSON (${err.message})`);
      }
    }
  }

  // Verify shs-catalog.json and /programs/senior-high-school when present or canonical portal
  const shsPath = path.join(PORTAL_DATA_DIR, 'shs-catalog.json');
  if (PORTAL_DIR === DEFAULT_PORTAL_DIR || fs.existsSync(shsPath)) {
    if (!fs.existsSync(shsPath)) {
      errors.push('Missing portal/data/shs-catalog.json');
    } else {
      try {
        const shsJson = JSON.parse(fs.readFileSync(shsPath, 'utf8'));
        const shsSlug = shsJson?.slug || 'senior-high-school';
        if (
          shsJson?.schemaVersion !== 1 ||
          !Array.isArray(shsJson?.tracks) ||
          shsJson.tracks.length === 0 ||
          !Array.isArray(shsJson?.subjects) ||
          shsJson.subjects.length === 0
        ) {
          errors.push('shs-catalog.json: invalid schemaVersion, tracks[], or subjects[]');
        } else {
          const shsFile = path.join(PORTAL_DIR, 'programs', `${shsSlug}.html`);
          const relShs = path.join('programs', `${shsSlug}.html`);
          if (!fs.existsSync(shsFile)) {
            errors.push(`Missing SHS hub page: ${relShs}`);
          } else {
            const shsHtml = fs.readFileSync(shsFile, 'utf8');
            if (GENERIC_EMOJI_RE.test(shsHtml)) {
              errors.push(`${relShs}: contains generic emoji character`);
            }
            if (requireFooterParity) {
              checkUnifiedFooterMarkers(relShs, shsHtml);
            }
          }
          if (sitemapLocs.size > 0 && !sitemapLocs.has(`${SITE_BASE}/programs/${shsSlug}`)) {
            errors.push(`sitemap.xml: missing ${SITE_BASE}/programs/${shsSlug}`);
          }
        }
      } catch (err) {
        errors.push(`shs-catalog.json: invalid JSON (${err.message})`);
      }
    }
  }

  // Verify course-aliases.json when present or canonical portal
  const aliasesPath = path.join(PORTAL_DATA_DIR, 'course-aliases.json');
  if (PORTAL_DIR === DEFAULT_PORTAL_DIR || fs.existsSync(aliasesPath)) {
    if (!fs.existsSync(aliasesPath)) {
      errors.push('Missing portal/data/course-aliases.json');
    } else {
      try {
        const aliasJson = JSON.parse(fs.readFileSync(aliasesPath, 'utf8'));
        if (aliasJson?.schemaVersion !== 1 || !aliasJson.aliases || typeof aliasJson.aliases !== 'object') {
          errors.push('course-aliases.json: invalid schemaVersion or aliases object');
        }
      } catch (err) {
        errors.push(`course-aliases.json: invalid JSON (${err.message})`);
      }
    }
  }

  // Verify Popular showcase markers on index.html when present or canonical portal
  const requirePopular = PORTAL_DIR === DEFAULT_PORTAL_DIR || indexHtml.includes('<!-- PORTAL:POPULAR:START -->');
  if (requirePopular) {
    const startIdx = indexHtml.indexOf('<!-- PORTAL:POPULAR:START -->');
    const endIdx = indexHtml.indexOf('<!-- PORTAL:POPULAR:END -->');
    if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
      errors.push('index.html: missing valid <!-- PORTAL:POPULAR:START/END --> markers');
    } else {
      const popularSlice = indexHtml.slice(startIdx, endIdx);
      if (!popularSlice.includes('class="course-card"')) {
        errors.push('index.html: popular showcase missing rendered .course-card items');
      }
      if (GENERIC_EMOJI_RE.test(popularSlice)) {
        errors.push('index.html: popular showcase contains generic emoji character');
      }
    }
  }

  // Verify source neutrality across all portal surfaces (Contract D)
  const checkStrictNeutrality = (relLabel, content) => {
    const brandMatch = content.match(BRAND_URL_RE);
    if (brandMatch) {
      errors.push(`${relLabel}: contains banned source/URL term "${brandMatch[0]}"`);
    }
    const termMatch = content.match(SCRAP_RE);
    if (termMatch) {
      errors.push(`${relLabel}: contains banned term "${termMatch[0]}"`);
    }
  };

  const strictPortalFiles = [
    path.join(PORTAL_DATA_DIR, 'manifest.json'),
    path.join(PORTAL_DATA_DIR, 'search-manifest.json'),
    path.join(PORTAL_DATA_DIR, 'build-meta.json'),
    path.join(PORTAL_DATA_DIR, 'course-aliases.json'),
    path.join(PORTAL_DATA_DIR, 'programs.json'),
    path.join(PORTAL_DATA_DIR, 'shs-catalog.json'),
    path.join(PORTAL_DATA_DIR, 'portal-stats.json'),
    path.join(PORTAL_DIR, 'partials', 'footer.html'),
    path.join(PORTAL_DIR, 'index.html'),
    path.join(PORTAL_DIR, 'search.html'),
    path.join(PORTAL_DIR, 'community.html'),
    path.join(PORTAL_DIR, 'install.html'),
    path.join(PORTAL_DIR, 'dashboard.html'),
    path.join(PORTAL_DIR, 'courses', 'index.html'),
    path.join(PORTAL_DIR, 'site.css'),
    path.join(PORTAL_DIR, 'site.js'),
    path.join(PORTAL_DIR, 'courses.js'),
    path.join(PORTAL_DIR, 'dashboard.js'),
    path.join(PORTAL_DIR, 'search.js'),
    path.join(PORTAL_DIR, 'community.js'),
    path.join(PORTAL_DIR, 'requests.js'),
    path.join(PORTAL_DIR, 'changelog.html'),
    path.join(PORTAL_DIR, 'changelog.js'),
    path.join(PORTAL_DIR, 'about.html'),
    path.join(PORTAL_DIR, 'privacy.html'),
    path.join(PORTAL_DIR, 'terms.html'),
    path.join(PORTAL_DIR, '404.html'),
    path.join(PORTAL_DIR, 'mod.html'),
    path.join(PORTAL_DIR, 'mod.js'),
    path.join(PORTAL_DIR, 'sitemap.xml'),
    path.join(PORTAL_DIR, '_redirects'),
    path.join(PORTAL_DIR, 'updates.json')
  ];
  const programsRootDir = path.join(PORTAL_DIR, 'programs');
  if (fs.existsSync(programsRootDir)) {
    for (const fileName of fs.readdirSync(programsRootDir)) {
      if (fileName.endsWith('.html')) {
        strictPortalFiles.push(path.join(programsRootDir, fileName));
      }
    }
  }
  for (const filePath of strictPortalFiles) {
    if (!fs.existsSync(filePath)) continue;
    checkStrictNeutrality(path.relative(PORTAL_DIR, filePath), fs.readFileSync(filePath, 'utf8'));
  }

  if (fs.existsSync(ASSETS_DIR)) {
    for (const fileName of fs.readdirSync(ASSETS_DIR)) {
      const fullPath = path.join(ASSETS_DIR, fileName);
      if (!fs.statSync(fullPath).isFile()) continue;
      if (fileName.endsWith('.js') || fileName.endsWith('.css')) {
        checkStrictNeutrality(`assets/${fileName}`, fs.readFileSync(fullPath, 'utf8'));
      } else if (fileName.startsWith('search-') && fileName.endsWith('.json')) {
        const raw = fs.readFileSync(fullPath, 'utf8');
        const brandMatch = raw.match(BRAND_URL_RE);
        if (brandMatch) {
          errors.push(`assets/${fileName}: contains banned source/URL term "${brandMatch[0]}"`);
        }
        try {
          const parsed = JSON.parse(raw);
          const { items: _omit, ...metaOnly } = parsed;
          const metaStr = JSON.stringify(metaOnly);
          const metaMatch = metaStr.match(SCRAP_RE);
          if (metaMatch) {
            errors.push(`assets/${fileName}: metadata contains banned term "${metaMatch[0]}"`);
          }
        } catch (err) {
          errors.push(`assets/${fileName}: invalid JSON (${err.message})`);
        }
      }
    }
  }

  if (fs.existsSync(PORTAL_COURSES_DATA_DIR)) {
    for (const fileName of fs.readdirSync(PORTAL_COURSES_DATA_DIR)) {
      if (!fileName.endsWith('.json')) continue;
      const fullPath = path.join(PORTAL_COURSES_DATA_DIR, fileName);
      const raw = fs.readFileSync(fullPath, 'utf8');
      const brandMatch = raw.match(BRAND_URL_RE);
      if (brandMatch) {
        errors.push(`data/courses/${fileName}: contains banned source/URL term "${brandMatch[0]}"`);
      }
      try {
        const parsed = JSON.parse(raw);
        const { questions: _omit, unansweredQuestions: _omitUnanswered, ...metaOnly } = parsed;
        const metaStr = JSON.stringify(metaOnly);
        const metaMatch = metaStr.match(SCRAP_RE);
        if (metaMatch) {
          errors.push(`data/courses/${fileName}: metadata contains banned term "${metaMatch[0]}"`);
        }
        if (Array.isArray(parsed.unansweredQuestions)) {
          for (let idx = 0; idx < parsed.unansweredQuestions.length; idx += 1) {
            const uq = parsed.unansweredQuestions[idx];
            if (uq && typeof uq.source === 'string' && SCRAP_RE.test(uq.source)) {
              errors.push(`data/courses/${fileName}: unansweredQuestions[${idx}].source contains banned term`);
            }
          }
        }
      } catch (err) {
        errors.push(`data/courses/${fileName}: invalid JSON (${err.message})`);
      }
    }
  }

  const coursesRootDir = path.join(PORTAL_DIR, 'courses');
  if (fs.existsSync(coursesRootDir)) {
    const walkCourseHtml = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walkCourseHtml(fullPath);
        } else if (entry.isFile() && entry.name.endsWith('.html')) {
          const rel = path.relative(PORTAL_DIR, fullPath);
          if (rel === path.join('courses', 'index.html')) continue;
          const html = fs.readFileSync(fullPath, 'utf8');
          const brandMatch = html.match(BRAND_URL_RE);
          if (brandMatch) {
            errors.push(`${rel}: contains banned source/URL term "${brandMatch[0]}"`);
          }
          const chromeOnly = html
            .replace(/<article\b[^>]*\bclass="qa-card"[^>]*>[\s\S]*?<\/article>/gi, '')
            .replace(/<article\b[^>]*\bclass="qa-unanswered-card(?:\s[^"]*)?"[^>]*>[\s\S]*?<\/article>/gi, '');
          const chromeMatch = chromeOnly.match(SCRAP_RE);
          if (chromeMatch) {
            errors.push(`${rel}: non-card chrome contains banned term "${chromeMatch[0]}"`);
          }
        }
      }
    };
    walkCourseHtml(coursesRootDir);
  }

  if (errors.length > 0) {
    console.error('Portal verification FAILED:');
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log(
    `Portal verification PASSED: ${expectedCourses} courses, ${expectedVerified.toLocaleString()} verified answers across all pages, manifests, bundles, and headers.`
  );
}

async function main() {
  const verifyOnly = process.argv.includes('--verify-only');
  if (verifyOnly) {
    verifyPortal();
    return;
  }

  const latestVersion = fs.existsSync(EXT_PKG_PATH)
    ? JSON.parse(fs.readFileSync(EXT_PKG_PATH, 'utf8')).version || '0.1.12'
    : '0.1.12';

  const esbuild = await loadEsbuild();
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const siteCss = emitHashedBundle(esbuild, path.join(PORTAL_DIR, 'site.css'), 'site', 'css');
  const siteJs = emitHashedBundle(esbuild, path.join(PORTAL_DIR, 'site.js'), 'site', 'js');
  const coursesJs = emitHashedBundle(esbuild, path.join(PORTAL_DIR, 'courses.js'), 'courses', 'js');
  const dashboardJs = emitHashedBundle(esbuild, path.join(PORTAL_DIR, 'dashboard.js'), 'dashboard', 'js');
  const searchSrcPath = path.join(PORTAL_DIR, 'search.js');
  const searchJs = fs.existsSync(searchSrcPath)
    ? emitHashedBundle(esbuild, searchSrcPath, 'search', 'js')
    : null;
  const communitySrcPath = path.join(PORTAL_DIR, 'community.js');
  const communityJs = fs.existsSync(communitySrcPath)
    ? emitHashedBundle(esbuild, communitySrcPath, 'community', 'js')
    : null;
  const requestsSrcPath = path.join(PORTAL_DIR, 'requests.js');
  const requestsJs = fs.existsSync(requestsSrcPath)
    ? emitHashedBundle(esbuild, requestsSrcPath, 'requests', 'js')
    : null;
  const modSrcPath = path.join(PORTAL_DIR, 'mod.js');
  const modJs = fs.existsSync(modSrcPath)
    ? emitHashedBundle(esbuild, modSrcPath, 'mod', 'js')
    : null;
  const changelogSrcPath = path.join(PORTAL_DIR, 'changelog.js');
  const changelogJs = fs.existsSync(changelogSrcPath)
    ? emitHashedBundle(esbuild, changelogSrcPath, 'changelog', 'js')
    : null;

  const assets = {
    siteCss: siteCss.relPath,
    siteJs: siteJs.relPath,
    coursesJs: coursesJs.relPath,
    dashboardJs: dashboardJs.relPath,
    ...(searchJs ? { searchJs: searchJs.relPath } : {}),
    ...(communityJs ? { communityJs: communityJs.relPath } : {}),
    ...(requestsJs ? { requestsJs: requestsJs.relPath } : {}),
    ...(modJs ? { modJs: modJs.relPath } : {}),
    ...(changelogJs ? { changelogJs: changelogJs.relPath } : {})
  };

  const aliasesPath = path.join(PORTAL_DATA_DIR, 'course-aliases.json');
  const programsPath = path.join(PORTAL_DATA_DIR, 'programs.json');
  const shsCatalogPath = path.join(PORTAL_DATA_DIR, 'shs-catalog.json');
  const statsPath = path.join(PORTAL_DATA_DIR, 'portal-stats.json');
  const footerPartialPath = path.join(PORTAL_DIR, 'partials', 'footer.html');
  const footerTemplate = fs.existsSync(footerPartialPath)
    ? fs.readFileSync(footerPartialPath, 'utf8')
    : null;

  const loadedData = loadCoursesFromDataDir(DATABASE_DATA_DIR, { aliasesPath });
  const uncategorized = loadUncategorizedFromDataDir(DATABASE_DATA_DIR);
  const crossref = loadCrossrefFromDataDir(DATABASE_DATA_DIR);
  const manifest = buildManifestObject(loadedData, path.join(DATABASE_DATA_DIR, 'manifest.json'), uncategorized);
  const portalStats = loadPortalStats(statsPath);
  const subjectViewsMap = buildSubjectViewsMap(portalStats, loadedData.courses);
  const programsList = loadProgramsConfig(programsPath);
  const shsCatalog = loadShsCatalog(shsCatalogPath);
  const totalPageviews = Number(portalStats?.totals?.pageviews || 0);
  const popularHtml = buildPopularShowcaseHtml({
    courses: loadedData.courses,
    subjectViewsMap,
    programsList,
    shsCatalog
  });

  const buildMeta = emitPortalData(manifest, loadedData, latestVersion, uncategorized);
  const searchBuild = buildSearchShards({
    loadedData,
    uncategorized,
    crossref,
    generatedAt: manifest.generatedAt
  });

  generateCoursePages({
    dataDir: DATABASE_DATA_DIR,
    portalDir: PORTAL_DIR,
    assets,
    latestVersion,
    loadedData,
    uncategorizedData: uncategorized,
    aliasesPath,
    programsPath,
    shsCatalogPath,
    subjectViewsMap,
    footerTemplate
  });

  const htmlToStamp = ['index.html', 'install.html', 'dashboard.html'];
  for (const extraHtml of ['search.html', 'community.html', 'mod.html', 'about.html', 'privacy.html', 'terms.html', 'changelog.html', '404.html']) {
    if (fs.existsSync(path.join(PORTAL_DIR, extraHtml))) {
      htmlToStamp.push(extraHtml);
    }
  }
  for (const htmlFile of htmlToStamp) {
    stampHtmlPage(path.join(PORTAL_DIR, htmlFile), {
      assets,
      totals: manifest.totals,
      latestVersion,
      footerTemplate,
      totalPageviews,
      popularHtml: htmlFile === 'index.html' ? popularHtml : ''
    });
  }

  updateUpdatesJson(latestVersion);

  const searchSummary =
    ` | shards: verified ${searchBuild.shards.verified.fileName} (${(searchBuild.shards.verified.gzipBytes / 1024).toFixed(1)} KiB gz), ` +
    `studyguide ${searchBuild.shards.studyGuide.fileName} (${(searchBuild.shards.studyGuide.gzipBytes / 1024).toFixed(1)} KiB gz), ` +
    `uncategorized ${searchBuild.shards.uncategorized.fileName} (${(searchBuild.shards.uncategorized.gzipBytes / 1024).toFixed(1)} KiB gz), ` +
    `unanswered ${searchBuild.shards.unanswered.fileName} (${(searchBuild.shards.unanswered.gzipBytes / 1024).toFixed(1)} KiB gz)`;

  console.log(
    `Built portal (${buildMeta.portalBuildId}): ${manifest.totals.courses} courses, ${manifest.totals.verifiedAnswers.toLocaleString()} verified answers` +
    `${uncategorized ? `, ${uncategorized.questions.length.toLocaleString()} uncategorized` : ''} | ` +
    `${siteCss.fileName} (${(siteCss.bytes / 1024).toFixed(1)} KB), ` +
    `${siteJs.fileName} (${(siteJs.bytes / 1024).toFixed(1)} KB), ` +
    `${coursesJs.fileName} (${(coursesJs.bytes / 1024).toFixed(1)} KB), ` +
    `${dashboardJs.fileName} (${(dashboardJs.bytes / 1024).toFixed(1)} KB)` +
    `${searchJs ? `, ${searchJs.fileName} (${(searchJs.bytes / 1024).toFixed(1)} KB)` : ''}` +
    searchSummary
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
