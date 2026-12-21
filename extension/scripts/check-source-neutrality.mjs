#!/usr/bin/env node
/**
 * Automated Source Neutrality Guardrail for Study-Tool/amaes (and combined database/ checkouts).
 *
 * Implements Contract D from docs/SOURCE_NEUTRALITY_RULES.md:
 * - Two-tier regex: BRAND_URL_RE (always banned on public surfaces, preserving AMAOEd institution)
 *   and SCRAP_RE (banned on public chrome/docs/metadata while allowing legitimate IT quiz payloads).
 * - UI-string surface checks on extension/toolkit-src/ and extension/utils/toolkit-bundle.js.
 * - Guards database/ checks with fs.existsSync(DATABASE_DIR) for standalone amaes checkouts.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DATABASE_DIR = path.join(ROOT_DIR, 'database');
const HAS_DATABASE_DIR = fs.existsSync(DATABASE_DIR);

export const BRAND_URL_RE =
  /(amauoed|jennysonline|jenny['\u2019]?\s*s\s*online|blogspot|docs\.google\.com\/spreadsheets|sourceUrl)/i;

export const SCRAP_RE =
  /(scrap(?:e|ed|es|ing|er|ers)|web[-_ ]?scrap|auto[-_]?scrap)/i;

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2',
  '.mp4', '.webm', '.zip', '.xpi', '.crx', '.pyc', '.sqlite', '.db',
]);

const DATA_METADATA_FIELDS = [
  'tier',
  'source',
  'sourceName',
  'sourceFormat',
  'sourceUrl',
  'evidenceType',
];

function walkFiles(dirPath, filterFn = null) {
  const results = [];
  if (!fs.existsSync(dirPath)) return results;
  const stack = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop();
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '__pycache__' || entry.name === '.output' || entry.name === '.wxt') {
        continue;
      }
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        if (!filterFn || filterFn(full)) {
          results.push(full);
        }
      }
    }
  }
  results.sort();
  return results;
}

function toRel(filePath) {
  return path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
}

function scanFullText(filePath, { checkBrand = true, checkScrap = true } = {}) {
  const ext = path.extname(filePath).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const hasBrand = checkBrand && BRAND_URL_RE.test(raw);
  const hasScrap = checkScrap && SCRAP_RE.test(raw);
  if (!hasBrand && !hasScrap) return [];

  const rel = toRel(filePath);
  const violations = [];
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (hasBrand) {
      const m = line.match(BRAND_URL_RE);
      if (m) {
        violations.push(`${rel}:${i + 1}: banned brand/URL token ${JSON.stringify(m[0])}`);
      }
    }
    if (hasScrap) {
      const m = line.match(SCRAP_RE);
      if (m) {
        violations.push(`${rel}:${i + 1}: banned scraping token ${JSON.stringify(m[0])}`);
      }
    }
    if (violations.length >= 25) break;
  }
  return violations;
}

function stripTemplateExpressions(text) {
  // Remove ${...} interpolations so variable names like ${scraped.length} or ${autoScrapeAmauoed}
  // do not cause false positives when inspecting UI copy.
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '$' && text[i + 1] === '{') {
      let depth = 1;
      i += 2;
      while (i < text.length && depth > 0) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}') depth--;
        i++;
      }
      out += ' ';
    } else {
      out += text[i];
      i++;
    }
  }
  return out;
}

function stripNonVisibleHtmlAttrs(htmlText) {
  // Keep user-facing attributes (title, placeholder, aria-label, alt, href) while stripping
  // internal DOM identifiers (id, class, for, name, data-*, style, value) from HTML snippets.
  return htmlText.replace(
    /\b(?:id|for|name|data-[a-z0-9_-]+)\s*=\s*(?:"[^"]*"|'[^']*')/gi,
    ''
  );
}

function scanCourseHtmlChrome(filePath) {
  const rel = toRel(filePath);
  const raw = fs.readFileSync(filePath, 'utf8');
  const violations = [];

  // Full file scan for BRAND_URL_RE
  violations.push(...scanFullText(filePath, { checkBrand: true, checkScrap: false }));

  // Strip <section class="qa-list"|"qa-unanswered-list"...>...</section> and
  // <article class="qa-card"|"qa-unanswered-card"...>...</article>
  // preserving newlines so line numbers remain accurate for chrome findings.
  const preserveNewlines = (match) => match.replace(/[^\n]/g, ' ');
  let chrome = raw.replace(/<section\b[^>]*\bclass=["'][^"']*\b(?:qa-list|qa-unanswered-list)\b[^"']*["'][^>]*>[\s\S]*?<\/section>/gi, preserveNewlines);
  chrome = chrome.replace(/<article\b[^>]*\bclass=["'][^"']*\b(?:qa-card|qa-unanswered-card)\b[^"']*["'][^>]*>[\s\S]*?<\/article>/gi, preserveNewlines);

  const lines = chrome.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(SCRAP_RE);
    if (m) {
      violations.push(`${rel}:${i + 1}: banned scraping token in non-card chrome ${JSON.stringify(m[0])}`);
      if (violations.length >= 25) break;
    }
  }
  return violations;
}

function scanDataJsonFile(filePath, { isSearchShard = false } = {}) {
  const rel = toRel(filePath);
  const raw = fs.readFileSync(filePath, 'utf8');
  const violations = [];

  // Full text scan for BRAND_URL_RE
  if (BRAND_URL_RE.test(raw)) {
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(BRAND_URL_RE);
      if (m) {
        violations.push(`${rel}:${i + 1}: banned brand/URL token ${JSON.stringify(m[0])}`);
        if (violations.length >= 25) return violations;
      }
    }
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (err) {
    violations.push(`${rel}: invalid JSON (${err.message})`);
    return violations;
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return violations;
  }

  for (const key of Object.keys(payload)) {
    if (SCRAP_RE.test(key)) {
      violations.push(`${rel}: banned scraping key ${JSON.stringify(key)}`);
    }
  }

  const topMetaKeys = isSearchShard
    ? ['schemaVersion', 'tier', 'generatedAt']
    : [...DATA_METADATA_FIELDS, 'subjectCode', 'subjectName', 'title', 'dept', 'deptLabel', 'canonicalPath', 'rawPath'];

  for (const field of topMetaKeys) {
    if (field in payload && payload[field] !== null && payload[field] !== undefined) {
      const val = String(payload[field]);
      if (SCRAP_RE.test(val)) {
        violations.push(`${rel}: banned scraping metadata ${field}=${JSON.stringify(val.slice(0, 80))}`);
      }
    }
  }

  if (isSearchShard && Array.isArray(payload.courses)) {
    for (let idx = 0; idx < payload.courses.length; idx++) {
      const c = payload.courses[idx];
      if (!c || typeof c !== 'object') continue;
      for (const [ck, cv] of Object.entries(c)) {
        if (SCRAP_RE.test(ck) || (typeof cv === 'string' && SCRAP_RE.test(cv))) {
          violations.push(`${rel}: courses[${idx}].${ck} contains banned scraping token`);
        }
      }
    }
  }

  for (const [listName, listItems] of [
    ['questions', Array.isArray(payload.questions) ? payload.questions : []],
    ['unansweredQuestions', Array.isArray(payload.unansweredQuestions) ? payload.unansweredQuestions : []],
  ]) {
    for (let qIdx = 0; qIdx < listItems.length; qIdx++) {
      const q = listItems[qIdx];
      if (!q || typeof q !== 'object') continue;
      for (const field of DATA_METADATA_FIELDS) {
        if (field in q && q[field] !== null && q[field] !== undefined && SCRAP_RE.test(String(q[field]))) {
          violations.push(`${rel}: ${listName}[${qIdx}].${field}=${JSON.stringify(String(q[field]).slice(0, 80))}`);
        }
      }
      if (q.sources !== undefined && q.sources !== null) {
        const sourceItems = Array.isArray(q.sources) ? q.sources : [q.sources];
        for (const srcItem of sourceItems) {
          if (typeof srcItem === 'string') {
            if (SCRAP_RE.test(srcItem)) {
              violations.push(`${rel}: ${listName}[${qIdx}].sources=${JSON.stringify(srcItem.slice(0, 80))}`);
            }
          } else if (srcItem && typeof srcItem === 'object') {
            for (const [sk, sv] of Object.entries(srcItem)) {
              if (typeof sv === 'string' && SCRAP_RE.test(sv)) {
                violations.push(`${rel}: ${listName}[${qIdx}].sources.${sk}=${JSON.stringify(sv.slice(0, 80))}`);
              }
            }
          }
        }
      }
      if (Array.isArray(q.conflictHistory)) {
        for (const ch of q.conflictHistory) {
          if (!ch || typeof ch !== 'object') continue;
          if (typeof ch.rejectedAnswer === 'string' && SCRAP_RE.test(ch.rejectedAnswer)) {
            violations.push(`${rel}: ${listName}[${qIdx}].conflictHistory.rejectedAnswer=${JSON.stringify(ch.rejectedAnswer.slice(0, 80))}`);
          }
          if (typeof ch.source === 'string' && SCRAP_RE.test(ch.source)) {
            violations.push(`${rel}: ${listName}[${qIdx}].conflictHistory.source=${JSON.stringify(ch.source.slice(0, 80))}`);
          }
        }
      }
      if (Array.isArray(q.alternateAnswers)) {
        for (const alt of q.alternateAnswers) {
          if (!alt || typeof alt !== 'object') continue;
          if (typeof alt.answer === 'string' && SCRAP_RE.test(alt.answer)) {
            violations.push(`${rel}: ${listName}[${qIdx}].alternateAnswers.answer=${JSON.stringify(alt.answer.slice(0, 80))}`);
          }
          if (typeof alt.source === 'string' && SCRAP_RE.test(alt.source)) {
            violations.push(`${rel}: ${listName}[${qIdx}].alternateAnswers.source=${JSON.stringify(alt.source.slice(0, 80))}`);
          }
        }
      }
    }
  }

  return violations;
}

function lineNumberAt(text, index) {
  let line = 1;
  let pos = 0;
  while ((pos = text.indexOf('\n', pos)) !== -1 && pos < index) {
    line++;
    pos++;
  }
  return line;
}

function extractStringLiteralsFromSpan(content, span, baseOffset) {
  const results = [];
  const strRe = /`([^\\`]*(?:\\.[^\\`]*)*)`|"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'/g;
  let sm;
  while ((sm = strRe.exec(span)) !== null) {
    const rawLit = sm[1] !== undefined ? sm[1] : (sm[2] !== undefined ? sm[2] : sm[3]);
    const cleaned = stripNonVisibleHtmlAttrs(stripTemplateExpressions(rawLit || ''));
    results.push({ text: cleaned, line: lineNumberAt(content, baseOffset + sm.index) });
  }
  return results;
}

function extractCallArgStrings(content, fnName) {
  const results = [];
  const callRe = new RegExp(`\\b${fnName}\\s*\\(`, 'g');
  let m;
  while ((m = callRe.exec(content)) !== null) {
    let i = m.index + m[0].length;
    let depth = 1;
    let quote = null;
    let escaped = false;
    const start = i;
    while (i < content.length && depth > 0) {
      const ch = content[i];
      if (quote) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === quote) {
          quote = null;
        }
      } else {
        if (ch === '"' || ch === "'" || ch === '`') {
          quote = ch;
        } else if (ch === '(') {
          depth++;
        } else if (ch === ')') {
          depth--;
        }
      }
      i++;
    }
    const argSpan = content.slice(start, Math.max(start, i - 1));
    results.push(...extractStringLiteralsFromSpan(content, argSpan, start));
  }
  return results;
}

function extractDomTextAssignments(content) {
  const results = [];
  const assignRe = /\.(?:innerHTML|textContent|innerText)\s*\+?=/g;
  let m;
  while ((m = assignRe.exec(content)) !== null) {
    let i = m.index + m[0].length;
    const start = i;
    let pd = 0;
    let bd = 0;
    let cd = 0;
    let quote = null;
    let escaped = false;
    while (i < content.length) {
      const ch = content[i];
      if (quote) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === quote) {
          quote = null;
        }
      } else {
        if (ch === '"' || ch === "'" || ch === '`') {
          quote = ch;
        } else if (ch === '(') {
          pd++;
        } else if (ch === ')') {
          if (pd === 0) break;
          pd--;
        } else if (ch === '[') {
          bd++;
        } else if (ch === ']') {
          if (bd === 0) break;
          bd--;
        } else if (ch === '{') {
          cd++;
        } else if (ch === '}') {
          if (cd === 0) break;
          cd--;
        } else if ((ch === ';' || ch === ',') && pd === 0 && bd === 0 && cd === 0) {
          break;
        } else if (ch === '\n' && pd === 0 && bd === 0 && cd === 0) {
          if (content.slice(start, i).trim().length > 0) {
            const rest = content.slice(i + 1).trimStart();
            if (
              !rest.startsWith('?') &&
              !rest.startsWith(':') &&
              !rest.startsWith('+') &&
              !rest.startsWith('.') &&
              !rest.startsWith('&&') &&
              !rest.startsWith('||')
            ) {
              break;
            }
          }
        }
      }
      i++;
    }
    const rhsSpan = content.slice(start, i);
    results.push(...extractStringLiteralsFromSpan(content, rhsSpan, start));
  }
  return results;
}

function extractFunctionBlock(content, fnName) {
  const fnStartRe = new RegExp(`\\bfunction\\s+${fnName}\\s*\\([^)]*\\)\\s*\\{`, 'g');
  const m = fnStartRe.exec(content);
  if (!m) return null;
  let i = m.index + m[0].length;
  let depth = 1;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  while (i < content.length && depth > 0) {
    const ch = content[i];
    const next = content[i + 1];
    if (lineComment) {
      if (ch === '\n') lineComment = false;
    } else if (blockComment) {
      if (ch === '*' && next === '/') {
        blockComment = false;
        i++;
      }
    } else if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
    } else {
      if (ch === '/' && next === '/') {
        lineComment = true;
        i++;
      } else if (ch === '/' && next === '*') {
        blockComment = true;
        i++;
      } else if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
      }
    }
    i++;
  }
  return {
    body: content.slice(m.index, i),
    index: m.index,
  };
}

function scanUiStringSurfaces(filePath) {
  const rel = toRel(filePath);
  const content = fs.readFileSync(filePath, 'utf8');
  const violations = [];

  const checkText = (text, line, context) => {
    const mBrand = text.match(BRAND_URL_RE);
    if (mBrand) {
      violations.push(`${rel}:${line}: banned brand/URL token ${JSON.stringify(mBrand[0])} in ${context}`);
    }
    const mScrap = text.match(SCRAP_RE);
    if (mScrap) {
      violations.push(`${rel}:${line}: banned scraping token ${JSON.stringify(mScrap[0])} in ${context}`);
    }
  };

  // 1. showToast(...), setLog(...), alert(...), and confirm(...)
  for (const fnName of ['showToast', 'setLog', 'alert', 'confirm']) {
    for (const { text, line } of extractCallArgStrings(content, fnName)) {
      checkText(text, line, `${fnName}(...)`);
    }
  }

  // 2. title= / placeholder= / aria-label= / alt= attributes in HTML strings
  const attrRe = /\b(?:title|placeholder|aria-label|alt)\s*=\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/gi;
  for (const m of content.matchAll(attrRe)) {
    const val = stripTemplateExpressions(m[1] ?? m[2] ?? m[3] ?? '');
    checkText(val, lineNumberAt(content, m.index || 0), 'UI attribute');
  }

  // 3. sourceLabel / label: '...' assignments
  const labelRe = /\b(?:sourceLabel|label)\s*[:=]\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|`([^`]*)`)/g;
  for (const m of content.matchAll(labelRe)) {
    const val = stripTemplateExpressions(m[1] ?? m[2] ?? m[3] ?? '');
    checkText(val, lineNumberAt(content, m.index || 0), 'source label');
  }

  // 4. External HTML <a href="https://..."> and DOM .href = 'https://...' literals
  const hrefAttrRe = /<a\b[^>]*\bhref\s*=\s*(?:"(https?:\/\/[^"]*)"|'(https?:\/\/[^']*)'|`(https?:\/\/[^`]*)`)/gi;
  for (const m of content.matchAll(hrefAttrRe)) {
    const val = stripTemplateExpressions(m[1] ?? m[2] ?? m[3] ?? '');
    checkText(val, lineNumberAt(content, m.index || 0), 'external href');
  }
  const hrefAssignRe = /\.href\s*=\s*(?:"(https?:\/\/[^"]*)"|'(https?:\/\/[^']*)'|`(https?:\/\/[^`]*)`)/gi;
  for (const m of content.matchAll(hrefAssignRe)) {
    const val = stripTemplateExpressions(m[1] ?? m[2] ?? m[3] ?? '');
    checkText(val, lineNumberAt(content, m.index || 0), 'external .href');
  }

  // 5. DOM .innerHTML = / .textContent = / .innerText = assignments
  for (const { text, line } of extractDomTextAssignments(content)) {
    checkText(text, line, 'DOM text/HTML assignment');
  }

  // 6. HTML template literals across all toolkit-src/**/*.js and toolkit-bundle.js
  const tplRe = /`([^\\`]*(?:\\.[^\\`]*)*)`/g;
  for (const m of content.matchAll(tplRe)) {
    const cleaned = stripNonVisibleHtmlAttrs(stripTemplateExpressions(m[1] || ''));
    if (/<[a-z]/i.test(cleaned)) {
      checkText(cleaned, lineNumberAt(content, m.index || 0), 'HTML template copy');
    }
  }

  // 7. Formatting-resilient checkUrlCourseMatch HTML properties (sync/study-guides.js & toolkit-bundle.js)
  const norm = rel.replace(/\\/g, '/');
  if (
    norm === 'extension/toolkit-src/sync/study-guides.js' ||
    norm === 'extension/utils/toolkit-bundle.js'
  ) {
    const fnBlock = extractFunctionBlock(content, 'checkUrlCourseMatch');
    if (fnBlock) {
      const baseLine = lineNumberAt(content, fnBlock.index) - 1;
      const htmlPropRe = /\bhtml\s*:\s*(?:'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"|`([^\\`]*(?:\\.[^\\`]*)*)`)/g;
      for (const hm of fnBlock.body.matchAll(htmlPropRe)) {
        const cleaned = stripNonVisibleHtmlAttrs(stripTemplateExpressions(hm[1] ?? hm[2] ?? hm[3] ?? ''));
        checkText(cleaned, baseLine + lineNumberAt(fnBlock.body, hm.index || 0), 'checkUrlCourseMatch HTML');
      }
    }
  }

  return violations;
}

export function runCheck() {
  const violations = [];
  let scannedFiles = 0;

  // 1. Strict full-file surfaces in Study-Tool/amaes
  const strictExactFiles = [
    'README.md',
    'CHANGELOG.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    'HANDOFF.md',
    'GEMINI.md',
    'extension/README.md',
    'extension/utils/uncategorized-db.ts',
    'extension/scripts/build-portal.mjs',
    'extension/scripts/generate-course-pages.mjs',
    'extension/scripts/build-toolkit-bundle.mjs',
    'extension/scripts/sync-portal-stats.mjs',
    'portal/partials/footer.html',
    'portal/index.html',
    'portal/search.html',
    'portal/install.html',
    'portal/dashboard.html',
    'portal/courses/index.html',
    'portal/data/manifest.json',
    'portal/data/search-manifest.json',
    'portal/data/build-meta.json',
    'portal/data/course-aliases.json',
    'portal/data/programs.json',
    'portal/data/portal-stats.json',
    'portal/sitemap.xml',
    'portal/_redirects',
    'portal/_headers',
    'portal/updates.json',
  ];

  for (const rel of strictExactFiles) {
    const full = path.join(ROOT_DIR, rel);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      scannedFiles++;
      violations.push(...scanFullText(full));
    }
  }

  // docs/** (except docs/SOURCE_NEUTRALITY_RULES.md)
  for (const f of walkFiles(path.join(ROOT_DIR, 'docs'))) {
    if (toRel(f) === 'docs/SOURCE_NEUTRALITY_RULES.md') continue;
    scannedFiles++;
    violations.push(...scanFullText(f));
  }

  // extension/docs/**
  for (const f of walkFiles(path.join(ROOT_DIR, 'extension', 'docs'))) {
    scannedFiles++;
    violations.push(...scanFullText(f));
  }

  // .github/**
  for (const f of walkFiles(path.join(ROOT_DIR, '.github'))) {
    scannedFiles++;
    violations.push(...scanFullText(f));
  }

  // extension/entrypoints/**
  for (const f of walkFiles(path.join(ROOT_DIR, 'extension', 'entrypoints'))) {
    scannedFiles++;
    violations.push(...scanFullText(f));
  }

  // Top-level portal/*.js, portal/*.css, and portal/assets/*.js, portal/assets/*.css
  const portalDir = path.join(ROOT_DIR, 'portal');
  if (fs.existsSync(portalDir)) {
    for (const entry of fs.readdirSync(portalDir, { withFileTypes: true })) {
      if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.css'))) {
        scannedFiles++;
        violations.push(...scanFullText(path.join(portalDir, entry.name)));
      }
    }
  }

  const portalAssetsDir = path.join(portalDir, 'assets');
  if (fs.existsSync(portalAssetsDir)) {
    for (const entry of fs.readdirSync(portalAssetsDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const full = path.join(portalAssetsDir, entry.name);
      if (entry.name.endsWith('.js') || entry.name.endsWith('.css')) {
        scannedFiles++;
        violations.push(...scanFullText(full));
      } else if (/^search-.*\.json$/i.test(entry.name)) {
        scannedFiles++;
        violations.push(...scanDataJsonFile(full, { isSearchShard: true }));
      }
    }
  }

  // portal/programs/**/*.html (strict full-text scan; contains no quiz payloads)
  const portalProgramsDir = path.join(portalDir, 'programs');
  for (const f of walkFiles(portalProgramsDir, (p) => p.endsWith('.html'))) {
    scannedFiles++;
    violations.push(...scanFullText(f));
  }

  // 2. Scoped portal course HTML & course JSON
  const portalCoursesDir = path.join(portalDir, 'courses');
  for (const f of walkFiles(portalCoursesDir, (p) => p.endsWith('.html'))) {
    if (toRel(f) === 'portal/courses/index.html') continue;
    scannedFiles++;
    violations.push(...scanCourseHtmlChrome(f));
  }

  const portalCourseJsonDir = path.join(portalDir, 'data', 'courses');
  for (const f of walkFiles(portalCourseJsonDir, (p) => p.endsWith('.json'))) {
    scannedFiles++;
    violations.push(...scanDataJsonFile(f, { isSearchShard: false }));
  }

  // 3. UI-string surface checks on extension/toolkit-src/** & extension/utils/toolkit-bundle.js
  for (const f of walkFiles(path.join(ROOT_DIR, 'extension', 'toolkit-src'), (p) => p.endsWith('.js'))) {
    scannedFiles++;
    violations.push(...scanUiStringSurfaces(f));
  }
  const bundlePath = path.join(ROOT_DIR, 'extension', 'utils', 'toolkit-bundle.js');
  if (fs.existsSync(bundlePath)) {
    scannedFiles++;
    violations.push(...scanUiStringSurfaces(bundlePath));
  }

  // 4. Nested database/ checks (guarded for standalone Study-Tool/amaes checkouts)
  if (HAS_DATABASE_DIR) {
    const dbStrictExact = [
      'README.md',
      'TERMS.md',
      'SECURITY.md',
      'AGENTS.md',
      'GEMINI.md',
      'relay/README.md',
    ];
    for (const rel of dbStrictExact) {
      const full = path.join(DATABASE_DIR, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        scannedFiles++;
        violations.push(...scanFullText(full));
      }
    }

    for (const f of walkFiles(path.join(DATABASE_DIR, 'docs'))) {
      if (toRel(f) === 'database/docs/SOURCE_NEUTRALITY_RULES.md') continue;
      scannedFiles++;
      violations.push(...scanFullText(f));
    }

    for (const f of walkFiles(path.join(DATABASE_DIR, '.github'))) {
      if (toRel(f) === 'database/.github/workflows/privacy-check.yml') continue;
      scannedFiles++;
      violations.push(...scanFullText(f));
    }

    for (const f of walkFiles(path.join(DATABASE_DIR, 'data'), (p) => p.endsWith('.json'))) {
      scannedFiles++;
      violations.push(...scanDataJsonFile(f, { isSearchShard: false }));
    }
  }

  return { violations, scannedFiles };
}

function main() {
  const { violations, scannedFiles } = runCheck();
  if (violations.length > 0) {
    console.error(`Source neutrality check FAILED (${violations.length} violation(s) across ${scannedFiles} scanned files):`);
    for (const v of violations.slice(0, 60)) {
      console.error(`  - ${v}`);
    }
    if (violations.length > 60) {
      console.error(`  ... and ${violations.length - 60} more.`);
    }
    process.exit(1);
  }
  console.log(`Source neutrality check PASSED (${scannedFiles} files verified${HAS_DATABASE_DIR ? ', including database/' : ', standalone amaes checkout'}).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
