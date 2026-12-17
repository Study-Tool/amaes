#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateCoursePages, loadCoursesFromDataDir, slugify } from './generate-course-pages.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PORTAL_DIR = process.env.PORTAL_DIR
  ? path.resolve(process.env.PORTAL_DIR)
  : path.join(ROOT_DIR, 'portal');
const ASSETS_DIR = path.join(PORTAL_DIR, 'assets');
const PORTAL_DATA_DIR = path.join(PORTAL_DIR, 'data');
const PORTAL_COURSES_DATA_DIR = path.join(PORTAL_DATA_DIR, 'courses');
const DATABASE_DATA_DIR = process.env.DATABASE_DATA_DIR
  ? path.resolve(process.env.DATABASE_DATA_DIR)
  : path.join(ROOT_DIR, 'database', 'data');
const EXT_PKG_PATH = path.join(ROOT_DIR, 'extension', 'package.json');
const SITE_BASE = 'https://study-tool-amaes.pages.dev';

const GENERIC_EMOJI_RE = /[\u{2600}-\u{27BF}\u{1F300}-\u{1FAFF}]/u;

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

function buildManifestObject(loadedData, sourceManifestPath) {
  const { courses, totalVerified, totalQuestions, totalRaw } = loadedData;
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

  return {
    schemaVersion: 1,
    generatedAt,
    latestCourseUpdatedAt: updatedTimestamps[updatedTimestamps.length - 1] || generatedAt,
    totals: {
      courses: courses.length,
      verifiedAnswers: totalVerified,
      totalEntries: totalQuestions,
      studyGuideEntries: totalQuestions - totalVerified,
      rawEntries: totalRaw
    },
    courses: courses.map((c) => ({
      code: c.code,
      title: c.title,
      dept: c.dept.slug,
      deptLabel: c.dept.label,
      slug: c.slug,
      canonicalPath: c.canonicalPath,
      rawPath: c.rawPath,
      verifiedCount: c.verifiedCount,
      totalEntries: c.questions.length,
      studyGuideCount: c.studyGuideCount,
      rawCount: c.rawCount,
      updatedAt: c.updatedAt,
      updatedDate: c.updatedDate,
      sha256: c.sha256
    }))
  };
}

function emitPortalData(manifest, loadedData, latestVersion) {
  fs.mkdirSync(PORTAL_DATA_DIR, { recursive: true });
  fs.rmSync(PORTAL_COURSES_DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(PORTAL_COURSES_DATA_DIR, { recursive: true });

  fs.writeFileSync(
    path.join(PORTAL_DATA_DIR, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );

  for (const c of loadedData.courses) {
    const slim = {
      subjectCode: c.code,
      subjectName: c.title,
      dept: c.dept.slug,
      deptLabel: c.dept.label,
      canonicalPath: c.canonicalPath,
      updatedAt: c.updatedAt,
      verifiedCount: c.verifiedCount,
      totalEntries: c.questions.length,
      questions: c.questions
    };
    fs.writeFileSync(
      path.join(PORTAL_COURSES_DATA_DIR, `${c.code}.json`),
      JSON.stringify(slim),
      'utf8'
    );
  }

  const portalBuildId = process.env.PORTAL_BUILD_ID || sha256Hex(
    `${manifest.generatedAt}:${latestVersion}:${manifest.totals.verifiedAnswers}`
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
      studyGuideEntries: manifest.totals.studyGuideEntries
    }
  };

  fs.writeFileSync(
    path.join(PORTAL_DATA_DIR, 'build-meta.json'),
    `${JSON.stringify(buildMeta, null, 2)}\n`,
    'utf8'
  );
  return buildMeta;
}

function stampHtmlPage(filePath, { assets, totals, latestVersion }) {
  let html = fs.readFileSync(filePath, 'utf8');
  const coursesStr = totals.courses.toLocaleString();
  const verifiedStr = totals.verifiedAnswers.toLocaleString();
  const totalStr = totals.totalEntries.toLocaleString();
  const unverifiedStr = totals.studyGuideEntries.toLocaleString();

  // Rewrite CSS / JS bundle links
  html = html.replace(
    /href="(?:assets\/site\.[a-f0-9]+\.css|site\.css)"/g,
    `href="${assets.siteCss}"`
  );
  html = html.replace(
    /src="(?:assets\/site\.[a-f0-9]+\.js|site\.js)"/g,
    `src="${assets.siteJs}"`
  );
  html = html.replace(
    /src="(?:assets\/dashboard\.[a-f0-9]+\.js|dashboard\.js)"/g,
    `src="${assets.dashboardJs}"`
  );

  // Stamp amaes-version meta tag
  if (/<meta name="amaes-version" content="[^"]*">/.test(html)) {
    html = html.replace(
      /<meta name="amaes-version" content="[^"]*">/,
      `<meta name="amaes-version" content="${latestVersion}">`
    );
  }

  // Stamp canonical counts in [data-live-courses], [data-live-verified], [data-live-total], and [data-live-unverified]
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
      if (cardCount !== c.totalEntries) {
        errors.push(`courses/${c.dept}/${c.slug}.html: expected ${c.totalEntries} crawlable HTML cards, found ${cardCount}`);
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
    ? JSON.parse(fs.readFileSync(EXT_PKG_PATH, 'utf8')).version || '0.1.11'
    : '0.1.11';

  const esbuild = await loadEsbuild();
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const siteCss = emitHashedBundle(esbuild, path.join(PORTAL_DIR, 'site.css'), 'site', 'css');
  const siteJs = emitHashedBundle(esbuild, path.join(PORTAL_DIR, 'site.js'), 'site', 'js');
  const coursesJs = emitHashedBundle(esbuild, path.join(PORTAL_DIR, 'courses.js'), 'courses', 'js');
  const dashboardJs = emitHashedBundle(esbuild, path.join(PORTAL_DIR, 'dashboard.js'), 'dashboard', 'js');

  const assets = {
    siteCss: siteCss.relPath,
    siteJs: siteJs.relPath,
    coursesJs: coursesJs.relPath,
    dashboardJs: dashboardJs.relPath
  };

  const loadedData = loadCoursesFromDataDir(DATABASE_DATA_DIR);
  const manifest = buildManifestObject(loadedData, path.join(DATABASE_DATA_DIR, 'manifest.json'));
  const buildMeta = emitPortalData(manifest, loadedData, latestVersion);

  generateCoursePages({
    dataDir: DATABASE_DATA_DIR,
    portalDir: PORTAL_DIR,
    assets,
    latestVersion,
    loadedData
  });

  for (const htmlFile of ['index.html', 'install.html', 'dashboard.html']) {
    stampHtmlPage(path.join(PORTAL_DIR, htmlFile), {
      assets,
      totals: manifest.totals,
      latestVersion
    });
  }

  updateUpdatesJson(latestVersion);

  console.log(
    `Built portal (${buildMeta.portalBuildId}): ${manifest.totals.courses} courses, ${manifest.totals.verifiedAnswers.toLocaleString()} verified answers | ` +
    `${siteCss.fileName} (${(siteCss.bytes / 1024).toFixed(1)} KB), ` +
    `${siteJs.fileName} (${(siteJs.bytes / 1024).toFixed(1)} KB), ` +
    `${coursesJs.fileName} (${(coursesJs.bytes / 1024).toFixed(1)} KB), ` +
    `${dashboardJs.fileName} (${(dashboardJs.bytes / 1024).toFixed(1)} KB)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
