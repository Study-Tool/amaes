#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateCoursePages, loadCoursesFromDataDir } from './generate-course-pages.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PORTAL_DIR = path.join(ROOT_DIR, 'portal');
const ASSETS_DIR = path.join(PORTAL_DIR, 'assets');
const PORTAL_DATA_DIR = path.join(PORTAL_DIR, 'data');
const PORTAL_COURSES_DATA_DIR = path.join(PORTAL_DATA_DIR, 'courses');
const DATABASE_DATA_DIR = process.env.DATABASE_DATA_DIR
  ? path.resolve(process.env.DATABASE_DATA_DIR)
  : path.join(ROOT_DIR, 'database', 'data');
const EXT_PKG_PATH = path.join(ROOT_DIR, 'extension', 'package.json');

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
    courses: courses.map((c) => {
      const rawFile = path.join(DATABASE_DATA_DIR, `${c.code}.json`);
      const sha256 = fs.existsSync(rawFile) ? sha256Hex(fs.readFileSync(rawFile)) : '';
      return {
        code: c.code,
        title: c.title,
        dept: c.dept.slug,
        deptLabel: c.dept.label,
        slug: c.slug,
        canonicalPath: c.canonicalPath,
        verifiedCount: c.verifiedCount,
        totalEntries: c.questions.length,
        studyGuideCount: c.studyGuideCount,
        rawCount: c.rawCount,
        updatedAt: c.updatedAt,
        updatedDate: c.updatedDate,
        sha256
      };
    })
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
      totalEntries: manifest.totals.totalEntries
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

  // Stamp canonical counts in [data-live-courses] and [data-live-verified]
  html = html.replace(
    /(<[^>]+data-live-courses[^>]*>)[^<]*(<\/[^>]+>)/g,
    `$1${coursesStr}$2`
  );
  html = html.replace(
    /(<[^>]+data-live-verified[^>]*>)[^<]*(<\/[^>]+>)/g,
    `$1${verifiedStr}$2`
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
  const firefoxZipName = `amaes-toolkit-firefox-v${latestVersion}.zip`;
  const updateLink = fs.existsSync(xpiPath)
    ? 'https://study-tool-amaes.pages.dev/downloads/amaes-toolkit.xpi'
    : `https://study-tool-amaes.pages.dev/downloads/${firefoxZipName}`;

  const payload = {
    addons: {
      'amaes-toolkit@study-tool.org': {
        updates: [
          {
            version: latestVersion,
            update_link: updateLink,
            update_info_url: 'https://study-tool-amaes.pages.dev/install'
          }
        ]
      }
    }
  };
  fs.writeFileSync(
    path.join(PORTAL_DIR, 'updates.json'),
    `${JSON.stringify(payload, null, 2)}\n`,
    'utf8'
  );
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

  if (fs.existsSync(dbManifestPath)) {
    const dbManifest = JSON.parse(fs.readFileSync(dbManifestPath, 'utf8'));
    if (dbManifest.totals.courses !== expectedCourses || dbManifest.totals.verifiedAnswers !== expectedVerified) {
      errors.push(
        `database/data/manifest.json (${dbManifest.totals.courses} courses / ${dbManifest.totals.verifiedAnswers} verified) != portal/data/manifest.json (${expectedCourses} / ${expectedVerified})`
      );
    }
  }

  // Sum per-course JSON counts
  let sumCourseVerified = 0;
  for (const c of portalManifest.courses) {
    const p = path.join(PORTAL_COURSES_DATA_DIR, `${c.code}.json`);
    if (!fs.existsSync(p)) {
      errors.push(`Missing slim course JSON: ${p}`);
      continue;
    }
    const courseJson = JSON.parse(fs.readFileSync(p, 'utf8'));
    sumCourseVerified += courseJson.verifiedCount;
  }
  if (sumCourseVerified !== expectedVerified) {
    errors.push(`Sum of portal/data/courses/*.json verifiedCount (${sumCourseVerified}) != manifest (${expectedVerified})`);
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
    if (courseNums.length === 0) errors.push(`${rel}: missing [data-live-courses]`);
    if (verifiedNums.length === 0) errors.push(`${rel}: missing [data-live-verified]`);
    for (const n of courseNums) {
      if (n !== expectedCourses) errors.push(`${rel}: data-live-courses=${n} != ${expectedCourses}`);
    }
    for (const n of verifiedNums) {
      if (n !== expectedVerified) errors.push(`${rel}: data-live-verified=${n} != ${expectedVerified}`);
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

  // Verify all courses (including study-guide-only courses) render 100% of their entries in crawlable HTML
  for (const c of portalManifest.courses) {
    const full = path.join(PORTAL_DIR, 'courses', c.dept, `${c.slug}.html`);
    if (!fs.existsSync(full)) {
      errors.push(`Missing course page: courses/${c.dept}/${c.slug}.html`);
    } else {
      const content = fs.readFileSync(full, 'utf8');
      const cardCount = (content.match(/class="qa-card"/g) || []).length;
      if (cardCount !== c.totalEntries) {
        errors.push(`courses/${c.dept}/${c.slug}.html: expected ${c.totalEntries} crawlable HTML cards, found ${cardCount}`);
      }
    }
  }

  // Verify updates.json points to an existing file
  const updates = JSON.parse(fs.readFileSync(path.join(PORTAL_DIR, 'updates.json'), 'utf8'));
  const updateList = updates?.addons?.['amaes-toolkit@study-tool.org']?.updates || [];
  for (const item of updateList) {
    if (item.update_link && item.update_link.startsWith('https://study-tool-amaes.pages.dev/')) {
      const relLocal = item.update_link.replace('https://study-tool-amaes.pages.dev/', '');
      if (!fs.existsSync(path.join(PORTAL_DIR, relLocal))) {
        errors.push(`updates.json: dead update_link target ${relLocal}`);
      }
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
    ? JSON.parse(fs.readFileSync(EXT_PKG_PATH, 'utf8')).version || '0.1.10'
    : '0.1.10';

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
