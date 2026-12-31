#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PORTAL_DIR = path.join(ROOT_DIR, 'portal');
const DEFAULT_DATA_DIR = process.env.DATABASE_DATA_DIR
  ? path.resolve(process.env.DATABASE_DATA_DIR)
  : path.join(ROOT_DIR, 'database', 'data');
const SITE_BASE = 'https://study-tool-amaes.pages.dev';
const FALLBACK_DATE = '2026-12-15';

// Official AMAOEd / AMAES subject titles used when a course JSON only stores the code.
export const COURSE_TITLE_MAP = {
  BAMM6301: 'International Business and Trade',
  COMP6103: 'Current Trends and Issues in Computing',
  CS6200: 'Human-Computer Interaction',
  CS6201: 'Discrete Structures 2',
  CS6203: 'Object-Oriented Programming',
  CS6207: 'Programming Languages',
  CS6303: 'Load Testing',
  CS6304: 'Modeling and Simulation',
  CS6305: 'CS Practicum',
  CS6398: 'CS Design Project 1',
  FILI6201: 'Kritikal na Pagbasa, Pagsulat at Pagsasalita',
  FILI6301: 'Pagsasaling Pampanitikan',
  GE6116: 'Science, Technology and Society',
  HMS6301: 'Hotel and Restaurant Business',
  IT5262: 'Information Assurance and Security',
  IT6200: 'Introduction to Human-Computer Interaction',
  IT6314: 'Web Application Development 1',
  ITE6202: 'Social and Professional Issues',
  ITE6208: 'Systems Integration and Architecture',
  MATH6200: 'Data Analysis',
  MKTG6256: 'Pricing Strategy',
  NSCI6100: 'Calculus-Based Physics 1',
  OFAD6303A: 'Events Management',
  PHYED6102: 'Rhythmic Activities',
  PHYED6104: 'Team Sports',
  PHYED6105: 'Physical Fitness and Wellness',
  PHYED6200: 'Team Sports'
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

export function classifyDept(code) {
  const upper = String(code || '').toUpperCase();
  if (/^ITE?/.test(upper)) return { slug: 'it', label: 'IT / ITE' };
  if (/^(CS|COMP)/.test(upper)) return { slug: 'cs', label: 'CS / COMP' };
  if (/^(GE|FILI|ETHNS)/.test(upper)) return { slug: 'ge', label: 'General Ed' };
  if (/^(MATH|NSCI)/.test(upper)) return { slug: 'math', label: 'Math & Science' };
  return { slug: 'other', label: 'Business, Humanities & Other' };
}

export function getAnswerText(q) {
  if (!q || typeof q !== 'object') return '';
  if (typeof q.answer === 'string' && q.answer.trim()) return q.answer.trim();
  if (Array.isArray(q.answers) && q.answers.length > 0) {
    return q.answers.map((a) => String(a || '').trim()).filter(Boolean).join(' | ');
  }
  return '';
}

export function normalizeOptionComparisonKey(value) {
  return String(value ?? '')
    .trim()
    .replace(/^[a-z]\s*[.)]\s+/i, '')
    .replace(/[\u2010-\u2014\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/[.:?!;,]+$/, '')
    .trim();
}

export function dedupeChoices(rawChoices, maxItems = 6) {
  if (!Array.isArray(rawChoices) || rawChoices.length === 0) return [];
  const seen = new Set();
  const out = [];
  for (const raw of rawChoices) {
    const clean = String(raw || '').replace(/^[a-z]\s*[.)]\s+/i, '').trim();
    const key = normalizeOptionComparisonKey(clean);
    if (clean && key && !seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out.slice(0, maxItems);
}

function dedupeWrongAnswers(rawWrong) {
  if (!Array.isArray(rawWrong) || rawWrong.length === 0) return [];
  const seen = new Set();
  const out = [];
  for (const raw of rawWrong) {
    const clean = String(raw ?? '').trim();
    const key = normalizeOptionComparisonKey(clean);
    if (clean && key && !seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

export function buildCourseSlug(code, title) {
  const codeSlug = slugify(code);
  const titleSlug = slugify(title);
  if (!titleSlug || titleSlug === codeSlug) return codeSlug;
  if (titleSlug.endsWith(`-${codeSlug}`) || titleSlug === codeSlug) return titleSlug;
  return `${titleSlug}-${codeSlug}`;
}

function safeJsonForScriptTag(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const THEME_INIT_BODY = `(function(){try{var t=localStorage.getItem('amaes_portal_theme');if(t!=='light'&&t!=='dark'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';}if(t==='light'){document.documentElement.setAttribute('data-theme','light');document.documentElement.style.colorScheme='light';}else{document.documentElement.removeAttribute('data-theme');document.documentElement.style.colorScheme='dark';}}catch(_){document.documentElement.style.colorScheme='dark';}}());`;

function themeInitScript() {
  return `<script>${THEME_INIT_BODY}</script>`;
}

function clampMetaDesc(primary, fallback = '', minLen = 120, maxLen = 155) {
  let text = String(primary || '').replace(/\s+/g, ' ').trim();
  if (text.length > maxLen && fallback) {
    const fb = String(fallback).replace(/\s+/g, ' ').trim();
    if (fb.length <= maxLen) text = fb;
  }
  if (text.length < minLen) {
    const pad = ' Browse verified and study-guide entries.';
    if ((text + pad).length <= maxLen) {
      text += pad;
    } else {
      const shortPad = ' Free study reference.';
      if ((text + shortPad).length <= maxLen) text += shortPad;
    }
  }
  if (text.length > maxLen) {
    const slice = text.slice(0, maxLen - 1);
    const lastSpace = slice.lastIndexOf(' ');
    text = `${(lastSpace >= minLen ? slice.slice(0, lastSpace) : slice).replace(/[.,;:—-]+$/, '').trim()}.`;
  }
  return text;
}

const TOP_SPONSOR_BANNER_HTML = `<!-- BEGIN AADS AD UNIT 2466710 -->
    <aside class="sponsor-banner-bar is-inline" aria-label="Sponsored">
      <span class="sponsor-banner-label">SPONSORED · NO TRACKERS</span>
      <div id="frame-top" class="sponsor-banner-frame has-fallback">
        <div class="sponsor-adblock-note">
          <strong>AMAES Toolkit stays free through static, tracker-free ads.</strong>
          <span>If you use an ad blocker, please consider pausing it for this site.</span>
        </div>
        <iframe data-aa="2466710" loading="lazy" src="https://acceptable.a-ads.com/2466710/?size=Adaptive&amp;background_color=16181d&amp;title_color=34d399&amp;title_hover_color=6ee7b7&amp;text_color=c4c7ce&amp;link_color=8b909a&amp;link_hover_color=f4f4f5" title="Sponsored banner" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>
      </div>
    </aside>
    <!-- END AADS AD UNIT 2466710 -->`;

const DEFAULT_FOOTER_TEMPLATE = `<!-- BEGIN AADS AD UNIT 2466709 -->
<aside class="sponsor-banner-bar" aria-label="Sponsored">
  <div id="frame" class="sponsor-banner-frame">
    <iframe data-aa="2466709" loading="lazy" src="https://acceptable.a-ads.com/2466709/?size=Adaptive&amp;background_color=16181d&amp;title_color=34d399&amp;title_hover_color=6ee7b7&amp;text_color=c4c7ce&amp;link_color=8b909a&amp;link_hover_color=f4f4f5" title="Sponsored banner" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>
  </div>
</aside>
<!-- END AADS AD UNIT 2466709 -->
<footer class="site-footer">
  <h2 class="sr-only">Footer navigation</h2>
  <div class="site-footer-grid">
    <div class="site-footer-col">
      <h3>Browse</h3>
      <ul>
        <li><a href="/courses/" data-local-href="{{COURSES_REL}}">Courses</a></li>
        <li><a href="/programs/" data-local-href="{{PROGRAMS_REL}}">Academic Programs</a></li>
        <li><a href="/community" data-local-href="{{ROOT_REL}}community.html">Forum &amp; Requests</a></li>
        <li><a href="/community#contribute" data-local-href="{{ROOT_REL}}community.html#contribute">Contribute Answers</a></li>
        <li><a href="/courses/other/uncategorized" data-local-href="{{COURSES_REL_DIR}}other/uncategorized.html">Uncategorized Archive</a></li>
      </ul>
    </div>
    <div class="site-footer-col">
      <h3>Tools &amp; Project</h3>
      <ul>
        <li><a href="/search" data-local-href="{{ROOT_REL}}search.html">Search All Questions</a></li>
        <li><a href="/install" data-local-href="{{ROOT_REL}}install.html">Get the Extension</a></li>
        <li><a href="/dashboard" data-local-href="{{ROOT_REL}}dashboard.html">Dashboard</a></li>
        <li><a href="/changelog" data-local-href="{{ROOT_REL}}changelog.html">Changelog</a></li>
        <li><a id="footer-db-link" href="{{RAW_DB_HREF}}" target="_blank" rel="noopener noreferrer">Raw Database</a></li>
        <li><a id="footer-repo-link" href="https://github.com/Study-Tool/amaes" target="_blank" rel="noopener noreferrer">Source Code</a></li>
        <li><a id="footer-support-link" href="https://github.com/Study-Tool/amaes/issues" target="_blank" rel="noopener noreferrer">Report an Issue</a></li>
      </ul>
    </div>
    <div class="site-footer-col">
      <h3>Legal &amp; Policies</h3>
      <ul>
        <li><a href="#contact-maintainer" data-open-contact>Contact Maintainer</a></li>
        <li><a href="/about" data-local-href="{{ROOT_REL}}about.html">About &amp; Contact</a></li>
        <li><a href="/privacy" data-local-href="{{ROOT_REL}}privacy.html">Privacy Policy</a></li>
        <li><a href="#storage-preferences" data-open-storage-prefs>Storage Preferences</a></li>
        <li><a href="/terms" data-local-href="{{ROOT_REL}}terms.html">Terms of Use</a></li>
        <li><a href="https://github.com/Study-Tool/amaes/blob/main/extension/docs/TERMS.md" target="_blank" rel="noopener noreferrer">Full Legal Terms (TERMS.md)</a></li>
        <li><a href="https://github.com/Study-Tool/amaes/blob/main/extension/LICENSE" target="_blank" rel="noopener noreferrer">License</a></li>
      </ul>
    </div>
  </div>
  <div class="site-footer-legal">
    <p><strong>AMAES Toolkit</strong> — Independent, student-run study archive built from anonymous, community-contributed answers. Not affiliated with, endorsed by, sponsored by, or operated by AMA Education System (AMAES), AMA University, ACLC, or Moodle. Educational reference only; see <a href="/terms" data-local-href="{{ROOT_REL}}terms.html">Terms of Use</a> and <a href="/privacy" data-local-href="{{ROOT_REL}}privacy.html">Privacy Policy</a>.</p>
  </div>
</footer>`;

export function renderUnifiedFooter({
  rootRel = '',
  coursesRel = 'courses/index.html',
  coursesRelDir = 'courses/',
  programsRel = 'programs/index.html',
  rawDbHref = 'https://github.com/Study-Tool/database',
  partialTemplate = null
} = {}) {
  let template = partialTemplate;
  if (!template) {
    const partialPath = path.join(PORTAL_DIR, 'partials', 'footer.html');
    template = fs.existsSync(partialPath)
      ? fs.readFileSync(partialPath, 'utf8')
      : DEFAULT_FOOTER_TEMPLATE;
  }
  const inner = String(template)
    .replace(/<!--\s*PORTAL:FOOTER:START\s*-->/g, '')
    .replace(/<!--\s*PORTAL:FOOTER:END\s*-->/g, '')
    .trim()
    .replace(/\{\{ROOT_REL\}\}/g, rootRel)
    .replace(/\{\{COURSES_REL\}\}/g, coursesRel)
    .replace(/\{\{COURSES_REL_DIR\}\}/g, coursesRelDir)
    .replace(/\{\{PROGRAMS_REL\}\}/g, programsRel)
    .replace(/\{\{RAW_DB_HREF\}\}/g, rawDbHref);

  return `<!-- PORTAL:FOOTER:START -->\n${inner}\n<!-- PORTAL:FOOTER:END -->`;
}

export function renderUnifiedHeader({ rootRel, coursesRel, programsRel, activeSection }) {
  const isHome = activeSection === 'home';
  const isCourses = activeSection === 'courses';
  const isPrograms = activeSection === 'programs';
  const isSearch = activeSection === 'search';
  const isCommunity = activeSection === 'community' || activeSection === 'requests';
  const isInstall = activeSection === 'install';
  const isDashboard = activeSection === 'dashboard';
  const resolvedProgramsRel = programsRel || `${rootRel}programs/index.html`;
  const logoSrc = `${rootRel}assets/amaes-toolkit-logo-64.webp`;
  return `<header class="topbar">
    <a class="brand" href="/" data-local-href="${rootRel}index.html" aria-label="AMAES Toolkit home"><img src="${logoSrc}" alt="" width="26" height="26" aria-hidden="true"><span><strong>AMAES</strong> Toolkit</span></a>
    <nav class="top-links" id="site-nav" aria-label="Primary navigation">
      <a class="github-link${isHome ? ' active' : ''}" href="/" data-local-href="${rootRel}index.html"${isHome ? ' aria-current="page"' : ''}>Home</a>
      <a class="github-link${isCourses ? ' active' : ''}" href="/courses/" data-local-href="${coursesRel}"${isCourses ? ' aria-current="page"' : ''}>Courses</a>
      <a class="github-link${isPrograms ? ' active' : ''}" href="/programs/" data-local-href="${resolvedProgramsRel}"${isPrograms ? ' aria-current="page"' : ''}>Programs</a>
      <a class="github-link${isSearch ? ' active' : ''}" href="/search" data-local-href="${rootRel}search.html"${isSearch ? ' aria-current="page"' : ''}>Search</a>
      <a class="github-link${isCommunity ? ' active' : ''}" href="/community" data-local-href="${rootRel}community.html"${isCommunity ? ' aria-current="page"' : ''}>Forum</a>
      <a class="github-link" href="/community#contribute" data-local-href="${rootRel}community.html#contribute">Contribute</a>
      <a class="github-link${isInstall ? ' active' : ''}" href="/install" data-local-href="${rootRel}install.html"${isInstall ? ' aria-current="page"' : ''}>Get Extension</a>
      <a class="github-link${isDashboard ? ' active' : ''}" href="/dashboard" data-local-href="${rootRel}dashboard.html"${isDashboard ? ' aria-current="page"' : ''}>Dashboard</a>
    </nav>
    <div class="topbar-actions">
      <button class="theme-toggle-btn" type="button" data-theme-toggle aria-label="Toggle light or dark theme">Light</button>
      <button class="nav-toggle-btn" type="button" data-nav-toggle aria-expanded="false" aria-controls="site-nav" aria-label="Toggle navigation menu">
        <svg class="nav-icon-open" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>
        <svg class="nav-icon-close" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="6" y1="18" x2="18" y2="6"/></svg>
        <span class="nav-toggle-label">Menu</span>
      </button>
    </div>
  </header>`;
}

export function loadCourseAliases(aliasesPath = path.join(PORTAL_DIR, 'data', 'course-aliases.json')) {
  const out = Object.create(null);
  if (!aliasesPath || !fs.existsSync(aliasesPath)) return out;
  try {
    const parsed = JSON.parse(fs.readFileSync(aliasesPath, 'utf8'));
    const rawAliases = parsed && typeof parsed === 'object' && parsed.aliases && typeof parsed.aliases === 'object'
      ? parsed.aliases
      : null;
    if (!rawAliases) return out;
    for (const [rawCode, list] of Object.entries(rawAliases)) {
      const code = String(rawCode || '').trim().toUpperCase();
      if (!code || !Array.isArray(list)) continue;
      out[code] = list.map((v) => String(v ?? '').trim()).filter(Boolean);
    }
  } catch {
    return out;
  }
  return out;
}

function mergeCourseAliases(code, title, aliasFileList, rootAltList, sgAltList) {
  const seen = new Set();
  const normCode = String(code || '').trim().toLowerCase();
  const normTitle = String(title || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (normCode) seen.add(normCode);
  if (normTitle) seen.add(normTitle);

  const merged = [];
  for (const sourceList of [aliasFileList, rootAltList, sgAltList]) {
    if (!Array.isArray(sourceList)) continue;
    for (const raw of sourceList) {
      const clean = String(raw ?? '').trim().replace(/\s+/g, ' ');
      const norm = clean.toLowerCase();
      if (clean && norm && !seen.has(norm)) {
        seen.add(norm);
        merged.push(clean);
      }
    }
  }
  return merged;
}

export function loadProgramsConfig(programsPath = path.join(PORTAL_DIR, 'data', 'programs.json')) {
  if (!programsPath || !fs.existsSync(programsPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(programsPath, 'utf8'));
    return parsed && Array.isArray(parsed.programs) ? parsed.programs : [];
  } catch {
    return [];
  }
}

export function loadShsCatalog(shsPath = path.join(PORTAL_DIR, 'data', 'shs-catalog.json')) {
  if (!shsPath || !fs.existsSync(shsPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(shsPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.subjects) || !Array.isArray(parsed.tracks)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function matchesProgram(code, program) {
  const upper = String(code || '').trim().toUpperCase();
  if (!upper || !program || typeof program !== 'object') return false;
  const excludes = Array.isArray(program.excludeCodes)
    ? program.excludeCodes.map((c) => String(c || '').trim().toUpperCase())
    : [];
  if (excludes.includes(upper)) return false;
  const includes = Array.isArray(program.includeCodes)
    ? program.includeCodes.map((c) => String(c || '').trim().toUpperCase())
    : [];
  if (includes.includes(upper)) return true;
  const prefixes = Array.isArray(program.prefixes) ? program.prefixes : [];
  for (const prefix of prefixes) {
    const clean = String(prefix || '').trim();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`^${escaped}(?=\\d)`, 'i').test(upper)) {
      return true;
    }
  }
  return false;
}

export function loadUncategorizedFromDataDir(dataDir = DEFAULT_DATA_DIR) {
  const uncatPath = path.join(dataDir, 'archive', '_uncategorized.json');
  if (!fs.existsSync(uncatPath)) return null;

  const rawBytes = fs.readFileSync(uncatPath);
  const raw = JSON.parse(rawBytes.toString('utf8'));
  const rawQuestions = Array.isArray(raw.questions) ? raw.questions : [];
  const questions = [];

  for (const q of rawQuestions) {
    if (!q || typeof q !== 'object') continue;
    const qText = String(q.question || '').trim();
    const ansText = getAnswerText(q);
    if (!qText || !ansText) continue;
    const entry = {
      question: qText,
      answer: ansText,
      verified: false
    };
    if (q.conflicted) entry.conflicted = true;
    if (Array.isArray(q.alternateAnswers) && q.alternateAnswers.length > 0) {
      entry.alternateAnswers = q.alternateAnswers.map((a) => String(a || '').trim()).filter(Boolean);
    }
    if (q.truncated) entry.truncated = true;
    if (q.excelDateSuspect) entry.excelDateSuspect = true;
    questions.push(entry);
  }

  if (questions.length === 0) return null;

  const updatedAt = raw.updatedAt ? String(raw.updatedAt) : '';
  const updatedDate = updatedAt ? updatedAt.slice(0, 10) : '';
  const sha256 = crypto.createHash('sha256').update(rawBytes).digest('hex');

  return {
    code: 'UNCATEGORIZED',
    title: String(raw.subjectName || 'Uncategorized Study Archive').trim(),
    dept: { slug: 'other', label: 'Uncategorized Archive' },
    slug: 'uncategorized',
    updatedAt,
    updatedDate,
    sha256,
    rawPath: null,
    isUncategorized: true,
    verifiedCount: 0,
    studyGuideCount: questions.length,
    rawCount: rawQuestions.length,
    questions,
    canonicalPath: '/courses/other/uncategorized',
    relativeFromCoursesIndex: 'other/uncategorized.html'
  };
}

export function loadCoursesFromDataDir(dataDir = DEFAULT_DATA_DIR, options = {}) {
  if (!fs.existsSync(dataDir)) {
    throw new Error(`Database data directory not found: ${dataDir}`);
  }
  const aliasesPath = options.aliasesPath !== undefined
    ? options.aliasesPath
    : path.join(PORTAL_DIR, 'data', 'course-aliases.json');
  const aliasesMap = options.aliasesMap && typeof options.aliasesMap === 'object'
    ? options.aliasesMap
    : loadCourseAliases(aliasesPath);

  const rootFiles = fs.readdirSync(dataDir)
    .filter((f) => f.endsWith('.json') && f !== 'manifest.json')
    .sort();

  const rootMap = new Map();
  for (const file of rootFiles) {
    const fullPath = path.join(dataDir, file);
    const rawBytes = fs.readFileSync(fullPath);
    const raw = JSON.parse(rawBytes.toString('utf8'));
    const code = String(raw.subjectCode || path.basename(file, '.json')).trim().toUpperCase();
    rootMap.set(code, { raw, rawBytes, fileName: file });
  }

  const sgDir = path.join(dataDir, 'study-guides');
  const sgMap = new Map();
  if (fs.existsSync(sgDir)) {
    const sgFiles = fs.readdirSync(sgDir)
      .filter((f) => f.endsWith('.json'))
      .sort();
    for (const file of sgFiles) {
      const fullPath = path.join(sgDir, file);
      const rawBytes = fs.readFileSync(fullPath);
      const raw = JSON.parse(rawBytes.toString('utf8'));
      const code = String(raw.subjectCode || path.basename(file, '.json')).trim().toUpperCase();
      sgMap.set(code, { raw, rawBytes, fileName: file });
    }
  }

  const allCodes = Array.from(new Set([...rootMap.keys(), ...sgMap.keys()])).sort();
  const courses = [];
  const unansweredCourseMeta = {};
  let totalVerified = 0;
  let totalQuestions = 0;
  let totalRaw = 0;
  let totalUnansweredKnownWrong = 0;

  for (const code of allCodes) {
    const rootEntry = rootMap.get(code) || null;
    const sgEntry = sgMap.get(code) || null;

    if (rootEntry && rootEntry.raw.answerSharingDisabled) continue;
    if (!rootEntry && sgEntry && sgEntry.raw.answerSharingDisabled) continue;

    const rootName = rootEntry ? String(rootEntry.raw.subjectName || '').trim() : '';
    const sgName = sgEntry ? String(sgEntry.raw.subjectName || '').trim() : '';
    const title = (rootName && rootName.toUpperCase() !== code)
      ? rootName
      : (sgName && sgName.toUpperCase() !== code)
      ? sgName
      : (COURSE_TITLE_MAP[code] || code);

    const dept = classifyDept(code);
    const slug = buildCourseSlug(code, title);
    const aliases = mergeCourseAliases(
      code,
      title,
      aliasesMap[code],
      rootEntry && Array.isArray(rootEntry.raw.alternateTitles) ? rootEntry.raw.alternateTitles : null,
      sgEntry && Array.isArray(sgEntry.raw.alternateTitles) ? sgEntry.raw.alternateTitles : null
    );

    const rootUpdated = rootEntry && rootEntry.raw.updatedAt ? String(rootEntry.raw.updatedAt) : '';
    const sgUpdated = sgEntry && sgEntry.raw.updatedAt ? String(sgEntry.raw.updatedAt) : '';
    const updatedAt = [rootUpdated, sgUpdated].filter(Boolean).sort().pop() || '';
    const updatedDate = updatedAt ? updatedAt.slice(0, 10) : '';

    const sha256 = (rootEntry && sgEntry)
      ? crypto
          .createHash('sha256')
          .update(Buffer.concat([rootEntry.rawBytes, Buffer.from('\n', 'utf8'), sgEntry.rawBytes]))
          .digest('hex')
      : crypto
          .createHash('sha256')
          .update((rootEntry || sgEntry).rawBytes)
          .digest('hex');

    const rawPath = rootEntry ? `data/${rootEntry.fileName}` : null;

    const rootQuestions = rootEntry && Array.isArray(rootEntry.raw.questions) ? rootEntry.raw.questions : [];
    const sgQuestions = sgEntry && Array.isArray(sgEntry.raw.questions) ? sgEntry.raw.questions : [];

    const seenQ = new Set();
    const demotedKeys = new Set();
    const wrongAnswersByKey = new Map();
    const unansweredByKey = new Map();
    const questions = [];
    let verifiedCount = 0;

    for (const q of rootQuestions) {
      if (!q || typeof q !== 'object') continue;
      const qText = String(q.question || '').trim();
      if (!qText) continue;
      const dedupeKey = qText.toLowerCase().replace(/\s+/g, ' ');

      if (String(q.source || '').trim().toLowerCase() === 'anomaly_demoted') {
        demotedKeys.add(dedupeKey);
      }
      const wrongList = dedupeWrongAnswers(q.wrongAnswers);
      if (wrongList.length > 0) {
        let wrongSet = wrongAnswersByKey.get(dedupeKey);
        if (!wrongSet) {
          wrongSet = new Set();
          wrongAnswersByKey.set(dedupeKey, wrongSet);
        }
        for (const w of wrongList) {
          const normW = String(w ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
          if (normW) wrongSet.add(normW);
          const compW = normalizeOptionComparisonKey(w);
          if (compW) wrongSet.add(compW);
        }
      }

      const ansText = getAnswerText(q);
      if (!ansText) {
        if (wrongList.length > 0) {
          const existingUnanswered = unansweredByKey.get(dedupeKey);
          const qChoices = dedupeChoices(q.choices, 8);
          if (existingUnanswered) {
            existingUnanswered.wrongAnswers = dedupeWrongAnswers([...existingUnanswered.wrongAnswers, ...wrongList]);
            existingUnanswered.choices = dedupeChoices([...existingUnanswered.choices, ...qChoices], 8);
            existingUnanswered.brokenKey = Boolean(existingUnanswered.brokenKey || q.brokenKey);
            if (!existingUnanswered.source && q.source) existingUnanswered.source = String(q.source);
            if (q.lastEvidenceAt && (!existingUnanswered.lastEvidenceAt || String(q.lastEvidenceAt) > existingUnanswered.lastEvidenceAt)) {
              existingUnanswered.lastEvidenceAt = String(q.lastEvidenceAt);
            }
          } else {
            unansweredByKey.set(dedupeKey, {
              question: qText,
              wrongAnswers: wrongList,
              choices: qChoices,
              brokenKey: Boolean(q.brokenKey),
              source: q.source ? String(q.source) : '',
              lastEvidenceAt: q.lastEvidenceAt ? String(q.lastEvidenceAt) : ''
            });
          }
        }
        continue;
      }
      if (seenQ.has(dedupeKey)) continue;
      seenQ.add(dedupeKey);

      const isVerified = q.verified !== false;
      if (isVerified) verifiedCount += 1;
      const entry = {
        question: qText,
        answer: ansText,
        verified: isVerified,
        choices: dedupeChoices(q.choices)
      };
      if (q.confirmations && Number(q.confirmations) > 1) {
        entry.confirmations = Number(q.confirmations);
      }
      questions.push(entry);
    }

    for (const q of sgQuestions) {
      if (!q || typeof q !== 'object') continue;
      const qText = String(q.question || '').trim();
      const ansText = getAnswerText(q);
      if (!qText || !ansText) continue;
      const dedupeKey = qText.toLowerCase().replace(/\s+/g, ' ');
      if (seenQ.has(dedupeKey)) continue;
      if (demotedKeys.has(dedupeKey)) continue;

      const wrongSet = wrongAnswersByKey.get(dedupeKey);
      if (wrongSet) {
        const normAns = ansText.toLowerCase().replace(/\s+/g, ' ');
        const compAns = normalizeOptionComparisonKey(ansText);
        if (wrongSet.has(normAns) || (compAns && wrongSet.has(compAns))) continue;
        if (
          Array.isArray(q.answers) &&
          q.answers.some((a) => {
            const na = String(a ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
            const ca = normalizeOptionComparisonKey(a);
            return wrongSet.has(na) || (ca && wrongSet.has(ca));
          })
        ) {
          continue;
        }
      }

      seenQ.add(dedupeKey);
      const entry = {
        question: qText,
        answer: ansText,
        verified: false,
        choices: dedupeChoices(q.choices)
      };
      if (q.confirmations && Number(q.confirmations) > 1) {
        entry.confirmations = Number(q.confirmations);
      }
      questions.push(entry);
    }

    const unansweredQuestions = [];
    for (const [dedupeKey, item] of unansweredByKey.entries()) {
      if (seenQ.has(dedupeKey)) continue;
      const wrongKeySet = new Set(item.wrongAnswers.map((w) => normalizeOptionComparisonKey(w)).filter(Boolean));
      const allChoicesWrong =
        item.choices.length >= 2 &&
        item.choices.every((ch) => wrongKeySet.has(normalizeOptionComparisonKey(ch)));
      const isAnomalyDemotedBroken =
        String(item.source || '').trim().toLowerCase() === 'anomaly_demoted' &&
        item.wrongAnswers.length >= Math.max(2, item.choices.length);
      const isBrokenKey = Boolean(item.brokenKey || allChoicesWrong || isAnomalyDemotedBroken);
      const entry = {
        question: item.question,
        wrongAnswers: item.wrongAnswers,
        choices: item.choices,
        brokenKey: isBrokenKey,
        source: item.source || 'moodle_review_elimination'
      };
      if (item.lastEvidenceAt) entry.lastEvidenceAt = item.lastEvidenceAt;
      unansweredQuestions.push(entry);
    }
    unansweredQuestions.sort((a, b) => a.question.localeCompare(b.question));

    if (questions.length === 0) {
      if (unansweredQuestions.length > 0) {
        unansweredCourseMeta[code] = {
          code,
          t: title,
          p: '/search?q=' + encodeURIComponent(code),
          d: dept.slug,
          title,
          dept,
          unansweredKnownWrongCount: unansweredQuestions.length,
          unansweredQuestions
        };
        totalUnansweredKnownWrong += unansweredQuestions.length;
      }
      continue;
    }

    // Sort verified questions first, then alphabetical for deterministic output
    questions.sort((a, b) => {
      if (a.verified !== b.verified) return a.verified ? -1 : 1;
      return a.question.localeCompare(b.question);
    });

    const rawCount = rootQuestions.length + sgQuestions.length;
    courses.push({
      code,
      title,
      aliases,
      dept,
      slug,
      updatedAt,
      updatedDate,
      sha256,
      rawPath,
      verifiedCount,
      studyGuideCount: questions.length - verifiedCount,
      unansweredKnownWrongCount: unansweredQuestions.length,
      rawCount,
      questions,
      unansweredQuestions,
      canonicalPath: `/courses/${dept.slug}/${slug}`,
      relativeFromCoursesIndex: `${dept.slug}/${slug}.html`
    });
    totalVerified += verifiedCount;
    totalQuestions += questions.length;
    totalRaw += rawCount;
    totalUnansweredKnownWrong += unansweredQuestions.length;
  }

  return { courses, totalVerified, totalQuestions, totalRaw, totalUnansweredKnownWrong, unansweredCourseMeta };
}

function classifyQuestionType(q) {
  const choices = Array.isArray(q && q.choices) ? q.choices : [];
  const normChoices = new Set(choices.map((c) => normalizeOptionComparisonKey(c)).filter(Boolean));
  const normAns = normalizeOptionComparisonKey(q && q.answer);
  const normWrong = Array.isArray(q && q.wrongAnswers)
    ? q.wrongAnswers.map((w) => normalizeOptionComparisonKey(w)).filter(Boolean)
    : [];
  const isTf =
    normAns === 'true' ||
    normAns === 'false' ||
    (normChoices.size === 2 && normChoices.has('true') && normChoices.has('false')) ||
    (normChoices.size === 0 && normWrong.length > 0 && normWrong.every((w) => w === 'true' || w === 'false'));
  if (isTf) return 'tf';
  if (choices.length >= 2) return 'mc';
  return 'short';
}

export const COURSE_PAGE_SIZE = 50;

function renderCoursePage(course, assets, latestVersion, footerTemplate = null) {
  const displayTitle = course.title !== course.code
    ? `${course.code} — ${course.title}`
    : `${course.code} Moodle Course Answers`;
  const pageTitle = `${displayTitle} | AMAES Toolkit`;
  const canonicalUrl = `${SITE_BASE}${course.canonicalPath}`;
  const aliases = Array.isArray(course.aliases) ? course.aliases : [];
  const unverifiedCount = course.questions.length - course.verifiedCount;
  const verifiedLabel = course.verifiedCount > 0 && unverifiedCount > 0
    ? `${course.verifiedCount.toLocaleString()} verified · ${unverifiedCount.toLocaleString()} unverified`
    : course.verifiedCount > 0
    ? `${course.verifiedCount.toLocaleString()} verified answers`
    : `${course.questions.length.toLocaleString()} unverified answers`;
  const metaDesc = clampMetaDesc(
    `Search ${verifiedLabel} for ${displayTitle} on AMAES Toolkit. Free, anonymous AMAOEd and AMAES Moodle study archive.`,
    `Browse and search ${verifiedLabel} for ${course.code} (AMAOEd and AMAES Moodle). Free, anonymous study archive powered by AMAES Toolkit.`
  );

  const webPageLd = {
    '@type': 'WebPage',
    url: canonicalUrl,
    name: pageTitle,
    description: metaDesc,
    isPartOf: { '@id': `${SITE_BASE}/#website` }
  };
  if (aliases.length > 0) {
    webPageLd.alternateName = aliases;
  }

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AMAES Toolkit', item: `${SITE_BASE}/` },
          { '@type': 'ListItem', position: 2, name: 'Courses', item: `${SITE_BASE}/courses/` },
          { '@type': 'ListItem', position: 3, name: course.code, item: canonicalUrl }
        ]
      },
      webPageLd
    ]
  }, null, 2);

  // Render up to COURSE_PAGE_SIZE verified-first Q&As statically for fast FCP/SEO,
  // and hydrate remaining Q&As incrementally from /data/courses/<CODE>.json.
  const isPaginatedCourse = course.questions.length > COURSE_PAGE_SIZE;
  const typeCounts = { tf: 0, mc: 0, short: 0 };
  for (const q of course.questions) {
    typeCounts[classifyQuestionType(q)] += 1;
  }
  const initialQuestions = isPaginatedCourse
    ? course.questions.slice(0, COURSE_PAGE_SIZE)
    : course.questions;
  const qaCardsHtml = initialQuestions.map((q, index) => {
    const qText = escapeHtml(q.question);
    const ansText = escapeHtml(q.answer);
    const badgeClass = q.verified ? 'qa-badge is-verified' : 'qa-badge is-unverified';
    const badgeLabel = q.verified ? 'Verified' : 'Unverified';
    const statusAttr = q.verified ? 'verified' : 'unverified';
    const qType = classifyQuestionType(q);

    let choicesHtml = '';
    if (q.choices.length > 1) {
      const choicePills = q.choices.map((ch) => {
        const isCorrect = ch.toLowerCase() === q.answer.toLowerCase();
        return `<span class="qa-choice${isCorrect ? ' is-correct' : ''}">${escapeHtml(ch)}</span>`;
      }).join('');
      choicesHtml = `<details class="qa-choices-details"><summary>Show choices (${q.choices.length})</summary><div class="qa-choices">${choicePills}</div></details>`;
    }

    return `<article class="qa-card" id="q-${index + 1}" data-status="${statusAttr}" data-qtype="${qType}">
      <div class="qa-card-top">
        <span class="qa-num">#${index + 1}</span>
        <div class="qa-badges"><span class="${badgeClass}">${badgeLabel}</span></div>
      </div>
      <div class="qa-question">${qText}</div>
      <div class="qa-answer-row">
        <div class="qa-answer-text"><span class="qa-answer-label">Answer</span><strong>${ansText}</strong></div>
        <div class="qa-row-actions">
          <button type="button" class="qa-copy-btn" data-copy="${ansText}">Copy</button>
          <button type="button" class="qa-discuss-btn" data-discuss-ref="${escapeHtml(course.code)}#${index + 1}" title="Discuss or report this question">Discuss</button>
        </div>
      </div>
      ${choicesHtml}
    </article>`;
  }).join('\n');

  const unansweredList = Array.isArray(course.unansweredQuestions) ? course.unansweredQuestions : [];
  let brokenKeyCount = 0;
  const unansweredCardsHtml = unansweredList.map((q, index) => {
    const qText = escapeHtml(q.question);
    const isBrokenKey = Boolean(q.brokenKey);
    if (isBrokenKey) brokenKeyCount += 1;
    const qType = classifyQuestionType(q);
    typeCounts[qType] += 1;
    const secondaryBadge = isBrokenKey
      ? '<span class="qa-badge is-broken-key">Broken / Updated Key Warning</span>'
      : '<span class="qa-badge is-known-wrong">Known Wrong</span>';

    const wrongList = Array.isArray(q.wrongAnswers) ? q.wrongAnswers : [];
    const choiceList = Array.isArray(q.choices) ? q.choices : [];
    const totalCount = choiceList.length >= 2 ? choiceList.length : wrongList.length;

    const brokenCalloutHtml = isBrokenKey
      ? `<div class="qa-broken-key-callout">All recorded choices (${totalCount} of ${totalCount}) were marked incorrect in past Moodle reviews. The instructor key may be broken or updated; do not rely on elimination alone.</div>`
      : '';

    const wrongPills = wrongList.map((w) => `<span class="qa-wrong-pill">${escapeHtml(w)}</span>`).join('');
    const wrongRowHtml = wrongList.length > 0
      ? `<div class="qa-wrong-row"><span class="qa-wrong-label">${isBrokenKey ? 'Recorded Wrong Choices' : 'Known Wrong Choices'}</span><div class="qa-wrong-pills">${wrongPills}</div></div>`
      : '';

    let remainingHtml = '';
    if (!isBrokenKey && choiceList.length > 0) {
      const wrongKeySet = new Set(wrongList.map((w) => normalizeOptionComparisonKey(w)).filter(Boolean));
      const remaining = choiceList.filter((ch) => !wrongKeySet.has(normalizeOptionComparisonKey(ch)));
      if (remaining.length > 0) {
        const remPills = remaining.map((ch) => `<span class="qa-remaining-pill">${escapeHtml(ch)}</span>`).join('');
        remainingHtml = `<div class="qa-remaining-row"><span class="qa-remaining-label">Remaining Choices (Unverified)</span><div class="qa-wrong-pills">${remPills}</div></div>`;
      }
    }

    const noteHtml = !isBrokenKey
      ? '<p class="qa-unanswered-note">No verified answer yet. Excluded options were marked incorrect in past Moodle reviews; check remaining choices carefully.</p>'
      : '';

    return `<article class="qa-unanswered-card${isBrokenKey ? ' is-broken-key' : ''}" id="q-u${index + 1}" data-status="unanswered" data-broken="${isBrokenKey ? 'true' : 'false'}" data-qtype="${qType}">
      <div class="qa-card-top">
        <span class="qa-num">#U${index + 1}</span>
        <div class="qa-badges"><span class="qa-badge is-unanswered">Unanswered</span>${secondaryBadge}</div>
      </div>
      <div class="qa-question">${qText}</div>
      ${brokenCalloutHtml}
      ${wrongRowHtml}
      ${remainingHtml}
      <div class="qa-unanswered-foot">
        ${noteHtml}
        <button type="button" class="qa-discuss-btn" data-discuss-ref="${escapeHtml(course.code)}#U${index + 1}" title="Discuss or report this question">Discuss</button>
      </div>
    </article>`;
  }).join('\n');

  const statusPills = [
    `<button type="button" class="qa-filter-pill active" data-qa-status="all" aria-pressed="true">All (${(course.questions.length + unansweredList.length).toLocaleString()})</button>`
  ];
  if (course.verifiedCount > 0) {
    statusPills.push(`<button type="button" class="qa-filter-pill" data-qa-status="verified" aria-pressed="false">Verified (${course.verifiedCount.toLocaleString()})</button>`);
  }
  if (unverifiedCount > 0) {
    statusPills.push(`<button type="button" class="qa-filter-pill" data-qa-status="unverified" aria-pressed="false">Unverified (${unverifiedCount.toLocaleString()})</button>`);
  }
  if (unansweredList.length > 0) {
    statusPills.push(`<button type="button" class="qa-filter-pill" data-qa-status="unanswered" aria-pressed="false">Known Wrong (${unansweredList.length.toLocaleString()})</button>`);
  }
  if (brokenKeyCount > 0) {
    statusPills.push(`<button type="button" class="qa-filter-pill" data-qa-status="broken" aria-pressed="false">Broken Key (${brokenKeyCount.toLocaleString()})</button>`);
  }

  const presentTypes = [
    typeCounts.tf > 0 ? { id: 'tf', label: 'True / False', count: typeCounts.tf } : null,
    typeCounts.mc > 0 ? { id: 'mc', label: 'Multiple Choice', count: typeCounts.mc } : null,
    typeCounts.short > 0 ? { id: 'short', label: 'Short Answer', count: typeCounts.short } : null
  ].filter(Boolean);

  const typeFilterHtml = presentTypes.length > 1
    ? `<div class="qa-filter-group" id="qaTypeFilters" role="group" aria-label="Filter by question type">` +
        `<button type="button" class="qa-filter-pill active" data-qa-type="all" aria-pressed="true">All Types</button>` +
        presentTypes.map((t) => `<button type="button" class="qa-filter-pill" data-qa-type="${t.id}" aria-pressed="false">${t.label} (${t.count.toLocaleString()})</button>`).join('') +
      `</div>`
    : '';

  const showFilterBar = statusPills.length > 2 || presentTypes.length > 1;
  const qaFilterBarHtml = showFilterBar
    ? `\n      <div class="qa-filter-bar" aria-label="Filter course questions">` +
        (statusPills.length > 2
          ? `<div class="qa-filter-group" id="qaStatusFilters" role="group" aria-label="Filter by verification status">${statusPills.join('')}</div>`
          : '') +
        typeFilterHtml +
      `</div>`
    : '';

  const unansweredSectionHtml = unansweredCardsHtml
    ? `\n    <section class="qa-unanswered-list" id="qaUnansweredList" aria-label="${escapeHtml(course.code)} unanswered questions with known wrong choices">\n      <div class="qa-unanswered-header">\n        <h2>Unanswered Questions (Known Wrong Choices)</h2>\n        <p>${unansweredList.length.toLocaleString()} ${unansweredList.length === 1 ? 'entry has' : 'entries have'} no verified answer yet, but past Moodle reviews recorded choices that are confirmed wrong.</p>\n      </div>\n      ${unansweredCardsHtml}\n    </section>`
    : '';

  const updatedText = course.updatedDate ? ` · Updated ${escapeHtml(course.updatedDate)}` : '';
  const unansweredMetaText = unansweredList.length > 0 ? ` · ${unansweredList.length.toLocaleString()} unanswered (known wrong)` : '';
  const totalCourseItems = course.questions.length + unansweredList.length;
  const matchCountLabel = unansweredList.length > 0
    ? `${totalCourseItems.toLocaleString()} entries`
    : `${course.questions.length.toLocaleString()} questions`;
  const rawDbHref = course.rawPath
    ? `https://github.com/Study-Tool/database/blob/main/${course.rawPath
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/')}`
    : 'https://github.com/Study-Tool/database';

  const keywordsList = [course.code, course.title, ...aliases, `${course.code} answers`, `AMAOEd ${course.code}`, 'AMAES Toolkit', 'semestral.amaes.com']
    .filter(Boolean)
    .join(', ');
  const aliasesLineHtml = aliases.length > 0
    ? `\n          <p class="course-aliases-line">Also searched as: ${escapeHtml(aliases.join(' · '))}</p>`
    : '';
  const paginatedBodyAttrs = isPaginatedCourse
    ? ` data-paginated-course="${escapeHtml(course.code)}" data-course-json="/data/courses/${escapeHtml(course.code)}.json" data-local-course-json="../../data/courses/${escapeHtml(course.code)}.json" data-page-size="${COURSE_PAGE_SIZE}" data-initial-page="1"`
    : '';
  const totalCoursePages = isPaginatedCourse
    ? Math.max(1, Math.ceil(course.questions.length / COURSE_PAGE_SIZE))
    : 1;
  const remainingInitialCount = isPaginatedCourse
    ? Math.max(0, course.questions.length - COURSE_PAGE_SIZE)
    : 0;
  const collapsedNoticeHtml = isPaginatedCourse
    ? `\n    <div class="qa-collapsed-notice" id="qaCollapsedNotice" role="note">
      <span>This course has <strong>${course.questions.length.toLocaleString()} questions</strong>, so only the first ${COURSE_PAGE_SIZE} are shown right away. Use the search bar above to find any answer instantly, or scroll to the bottom for more.</span>
      <a class="qa-collapsed-jump" href="#qaPaginationBar">Jump to bottom</a>
    </div>`
    : '';
  const paginationBarHtml = isPaginatedCourse
    ? `\n    <nav class="qa-pagination-bar" id="qaPaginationBar" aria-label="Archive pagination">
      <button type="button" class="button outline compact-btn" id="qaPrevPageBtn" disabled>Prev Page</button>
      <span class="qa-page-status" id="qaPageStatus">Page 1 of ${totalCoursePages.toLocaleString()} (1-${COURSE_PAGE_SIZE.toLocaleString()} of ${course.questions.length.toLocaleString()})</span>
      <div class="qa-pagination-actions">
        <button type="button" class="button outline compact-btn" id="qaShowMoreBtn">Show More (+${Math.min(COURSE_PAGE_SIZE, remainingInitialCount).toLocaleString()})</button>
        <button type="button" class="button primary compact-btn" id="qaNextPageBtn">Next Page</button>
      </div>
    </nav>`
    : '';
  const usefulnessWidgetHtml = course.questions.length > 0
    ? `\n    <aside class="course-usefulness-card is-floating" id="courseUsefulnessWidget" data-course-code="${escapeHtml(course.code)}" aria-label="Rate ${escapeHtml(course.code)} answers">
      <div class="course-usefulness-top">
        <div class="course-usefulness-copy">
          <strong id="courseUsefulnessPrompt">Were these answers useful?</strong>
          <span class="course-usefulness-note" id="courseUsefulnessSummary" hidden></span>
        </div>
        <div class="course-usefulness-actions" role="group" aria-labelledby="courseUsefulnessPrompt">
          <button type="button" class="button outline compact-btn" data-useful-choice="yes" aria-pressed="false">Yes</button>
          <button type="button" class="button outline compact-btn" data-useful-choice="no" aria-pressed="false">Not yet</button>
          <a class="button outline compact-btn course-usefulness-forum-link" href="/community?channel=REVIEWS#siteForumSection" data-local-href="../../community.html?channel=REVIEWS#siteForumSection">Review</a>
          <button type="button" class="course-usefulness-dismiss" data-useful-dismiss aria-label="Hide rating bar">x</button>
        </div>
      </div>
      <p class="course-usefulness-status" id="courseUsefulnessStatus" role="status" aria-live="polite" hidden></p>
    </aside>`
    : '';
  const unifiedFooterHtml = renderUnifiedFooter({
    rootRel: '../../',
    coursesRel: '../index.html',
    coursesRelDir: '../',
    programsRel: '../../programs/index.html',
    rawDbHref,
    partialTemplate: footerTemplate
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(metaDesc)}">
  <meta name="keywords" content="${escapeHtml(keywordsList)}">
  <meta name="robots" content="index, follow">
  <meta name="amaes-version" content="${escapeHtml(latestVersion)}">
  <meta name="amaes-root" content="../..">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="article">
  <meta property="og:locale" content="en_US">
  <meta property="og:site_name" content="AMAES Toolkit">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(metaDesc)}">
  <meta property="og:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?course=${encodeURIComponent(course.code)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${escapeHtml(course.code)} — ${escapeHtml(course.title)} | AMAES Toolkit">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}">
  <meta name="twitter:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?course=${encodeURIComponent(course.code)}">
  <meta name="twitter:image:alt" content="${escapeHtml(course.code)} — ${escapeHtml(course.title)} | AMAES Toolkit">
  <link rel="icon" type="image/png" href="../../assets/amaes-toolkit-logo.png">
  <link rel="apple-touch-icon" href="/assets/amaes-toolkit-logo.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="search" type="application/opensearchdescription+xml" title="AMAES Toolkit" href="/opensearch.xml">
  <meta name="theme-color" content="#0c0d10">
  ${themeInitScript()}
  <link rel="stylesheet" href="../../${assets.siteCss}">
  <script type="application/ld+json">
${jsonLd}
  </script>
</head>
<body data-page="course-detail" data-course-code="${escapeHtml(course.code)}"${paginatedBodyAttrs} data-canonical-url="${escapeHtml(canonicalUrl)}" data-total-questions="${course.questions.length}">
  <a class="skip-to-content" href="#main-content">Skip to content</a>
  ${renderUnifiedHeader({ rootRel: '../../', coursesRel: '../index.html', programsRel: '../../programs/index.html', activeSection: 'courses' })}

  <main id="main-content" tabindex="-1">
    <section class="course-page-header">
      <div class="course-page-bar">
        <div>
          <nav class="course-breadcrumbs" aria-label="Breadcrumb">
            <a href="/" data-local-href="../../index.html">Home</a>
            <span aria-hidden="true">/</span>
            <a href="/courses/" data-local-href="../index.html">Courses</a>
            <span aria-hidden="true">/</span>
            <span>${escapeHtml(course.dept.label)}</span>
            <span aria-hidden="true">/</span>
            <strong>${escapeHtml(course.code)}</strong>
          </nav>
          <h1>${escapeHtml(displayTitle)}</h1>
          <p class="course-meta-line">${escapeHtml(verifiedLabel)}${escapeHtml(unansweredMetaText)}${updatedText} · AMAOEd / semestral.amaes.com</p>${aliasesLineHtml}
        </div>
        <div class="course-banner-actions">
          <a class="button outline compact-btn" href="/courses/" data-local-href="../index.html">All Courses</a>
          <button type="button" class="button outline compact-btn save-course-btn" id="saveCourseBtn" data-course-code="${escapeHtml(course.code)}" data-course-title="${escapeHtml(course.title || course.code)}" data-course-href="${escapeHtml(course.canonicalPath)}" aria-pressed="false">Save Course</button>
          <button type="button" class="button outline compact-btn" id="printCourseBtn">Print / PDF</button>
          <button type="button" class="button outline compact-btn" id="copyPageLinkBtn">Copy Link</button>
        </div>
      </div>

      <div class="extension-upsell">
        <p><strong>Using a laptop?</strong> Get the free browser extension to highlight answers automatically inside Moodle quizzes.</p>
        <a class="button primary compact-btn" href="/install" data-local-href="../../install.html">Get Extension</a>
      </div>
    </section>

    ${TOP_SPONSOR_BANNER_HTML}

    <div class="course-view-tabs" id="courseViewTabs" role="tablist" aria-label="${escapeHtml(course.code)} view">
      <button type="button" class="course-view-tab active" data-course-view="questions" role="tab" aria-selected="true" aria-controls="qaList">Questions (${totalCourseItems.toLocaleString()})</button>
      <button type="button" class="course-view-tab" data-course-view="discussion" role="tab" aria-selected="false" aria-controls="subjectCommentsSection">Discussion<span id="courseDiscussionTabCount"></span></button>
    </div>

    <div class="sticky-qa-search">
      <div class="sticky-qa-inner">
        <div class="big-search-wrap">
          <label class="sr-only" for="courseQaSearch">Search questions in ${escapeHtml(course.code)}</label>
          <input id="courseQaSearch" type="search" placeholder="Search questions in ${escapeHtml(course.code)}..." autocomplete="off">
          <button id="clearSearchBtn" type="button" class="search-clear-btn" hidden>Clear</button>
        </div>
        <span id="qaMatchCount" class="qa-match-count">${matchCountLabel}</span>
      </div>${qaFilterBarHtml}
    </div>${collapsedNoticeHtml}

    <section class="qa-list" id="qaList" aria-label="${escapeHtml(course.code)} questions and answers">
      ${qaCardsHtml}
    </section>${paginationBarHtml}${unansweredSectionHtml}

    <div id="noMatchState" class="empty-state" hidden>No questions matched your search. Try fewer keywords.</div>${usefulnessWidgetHtml}

    <section class="course-discussion" id="subjectCommentsSection" data-subject-code="${escapeHtml(course.code)}" aria-label="${escapeHtml(course.code)} course discussion">
      <div class="discussion-head">
        <h2>Course Discussion</h2>
      </div>
    </section>
  </main>

  <button type="button" id="backToTopBtn" class="back-to-top-btn" hidden>Back to top</button>

  ${unifiedFooterHtml}
  <script src="../../${assets.siteJs}" defer></script>
  <script src="../../${assets.coursesJs}" defer></script>${assets.communityJs ? `\n  <script src="../../${assets.communityJs}" defer></script>` : ''}
</body>
</html>
`;
}

export const UNCATEGORIZED_PAGE_SIZE = 100;

function uncategorizedPageHref(pageNum, fromPageNum = 1) {
  if (pageNum <= 1) return '/courses/other/uncategorized';
  return `/courses/other/uncategorized/page/${pageNum}`;
}

function uncategorizedLocalHref(pageNum, fromPageNum = 1) {
  if (fromPageNum === 1) {
    return pageNum <= 1 ? 'uncategorized.html' : `uncategorized/page/${pageNum}.html`;
  }
  return pageNum <= 1 ? '../../uncategorized.html' : `${pageNum}.html`;
}

function renderStaticPaginationNav(pageNum, totalPages) {
  if (totalPages <= 1) return '';
  const pages = new Set([1, totalPages]);
  for (let p = Math.max(1, pageNum - 2); p <= Math.min(totalPages, pageNum + 2); p += 1) {
    pages.add(p);
  }
  const sortedPages = Array.from(pages).sort((a, b) => a - b);
  const parts = [];

  if (pageNum > 1) {
    parts.push(
      `<a class="qa-page-link" rel="prev" href="${uncategorizedPageHref(pageNum - 1, pageNum)}" data-local-href="${uncategorizedLocalHref(pageNum - 1, pageNum)}">Prev Page</a>`
    );
  }

  let prevRendered = 0;
  for (const p of sortedPages) {
    if (prevRendered && p - prevRendered > 1) {
      parts.push('<span class="qa-page-ellipsis" aria-hidden="true">...</span>');
    }
    if (p === pageNum) {
      parts.push(`<span class="qa-page-link is-current" aria-current="page">${p}</span>`);
    } else {
      parts.push(
        `<a class="qa-page-link" href="${uncategorizedPageHref(p, pageNum)}" data-local-href="${uncategorizedLocalHref(p, pageNum)}">${p}</a>`
      );
    }
    prevRendered = p;
  }

  if (pageNum < totalPages) {
    parts.push(
      `<a class="qa-page-link" rel="next" href="${uncategorizedPageHref(pageNum + 1, pageNum)}" data-local-href="${uncategorizedLocalHref(pageNum + 1, pageNum)}">Next Page</a>`
    );
  }

  return `<nav class="qa-static-pagination" aria-label="Crawlable archive pages">${parts.join('')}</nav>`;
}

function renderPaginatedUncategorizedPage(course, assets, latestVersion, pageSize = UNCATEGORIZED_PAGE_SIZE, pageNum = 1, footerTemplate = null) {
  const totalCount = course.questions.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(Math.max(1, pageNum), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = Math.min(totalCount, startIdx + pageSize);
  const initialSlice = course.questions.slice(startIdx, endIdx);

  const isFirstPage = safePage === 1;
  const rootRel = isFirstPage ? '../../' : '../../../../';
  const rootMeta = isFirstPage ? '../..' : '../../../..';
  const coursesRel = isFirstPage ? '../index.html' : '../../../index.html';

  const displayTitle = `${course.code} — ${course.title}`;
  const rangeLabel = `${(startIdx + 1).toLocaleString()}-${endIdx.toLocaleString()}`;
  const pageTitle = isFirstPage
    ? `${displayTitle} | AMAES Toolkit`
    : `${displayTitle} — Page ${safePage} of ${totalPages} (Questions ${rangeLabel}) | AMAES Toolkit`;
  const canonicalUrl = `${SITE_BASE}${uncategorizedPageHref(safePage, safePage)}`;
  const prevUrl = safePage > 1 ? `${SITE_BASE}${uncategorizedPageHref(safePage - 1, safePage)}` : '';
  const nextUrl = safePage < totalPages ? `${SITE_BASE}${uncategorizedPageHref(safePage + 1, safePage)}` : '';
  const metaDesc = clampMetaDesc(
    isFirstPage
      ? `Browse ${totalCount.toLocaleString()} uncategorized AMAOEd study-guide entries in a free, searchable paginated reference archive on AMAES Toolkit.`
      : `Page ${safePage} of ${totalPages} (entries ${rangeLabel} of ${totalCount.toLocaleString()}) in the uncategorized AMAOEd study-guide archive on AMAES Toolkit.`
  );

  const breadcrumbItems = [
    { '@type': 'ListItem', position: 1, name: 'AMAES Toolkit', item: `${SITE_BASE}/` },
    { '@type': 'ListItem', position: 2, name: 'Find Answers', item: `${SITE_BASE}/courses/` },
    { '@type': 'ListItem', position: 3, name: course.code, item: `${SITE_BASE}${course.canonicalPath}` }
  ];
  if (!isFirstPage) {
    breadcrumbItems.push({ '@type': 'ListItem', position: 4, name: `Page ${safePage}`, item: canonicalUrl });
  }

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems
      },
      {
        '@type': 'WebPage',
        url: canonicalUrl,
        name: pageTitle,
        description: metaDesc,
        isPartOf: { '@id': `${SITE_BASE}/#website` }
      }
    ]
  }, null, 2);

  const qaCardsHtml = initialSlice.map((q, index) => {
    const qText = escapeHtml(q.question);
    const ansText = escapeHtml(q.answer);
    let badges = '<span class="qa-badge is-unverified">Uncategorized</span>';
    if (q.conflicted) badges += '<span class="qa-badge is-conflict">Conflicted</span>';
    if (q.truncated) badges += '<span class="qa-badge is-caution">Truncated (255-char)</span>';
    if (q.excelDateSuspect) badges += '<span class="qa-badge is-caution">Excel Date Suspect</span>';
    const altHtml = Array.isArray(q.alternateAnswers) && q.alternateAnswers.length > 0
      ? `<details class="qa-conflict-details"><summary>View alternate answer(s)</summary><p class="qa-conflict-note">Alternate: <strong>${escapeHtml(q.alternateAnswers.join(' | '))}</strong></p></details>`
      : '';
    return `<article class="qa-card" id="q-${startIdx + index + 1}"><div class="qa-card-top"><span class="qa-num">#${startIdx + index + 1}</span><div class="qa-badges">${badges}</div></div><div class="qa-question">${qText}</div><div class="qa-answer-row"><div class="qa-answer-text"><span class="qa-answer-label">Answer</span><strong>${ansText}</strong></div><div class="qa-row-actions"><button type="button" class="qa-copy-btn">Copy</button><button type="button" class="qa-discuss-btn" data-discuss-ref="UNCATEGORIZED#${startIdx + index + 1}" title="Discuss or report this question">Discuss</button></div></div>${altHtml}</article>`;
  }).join('\n');

  const unansweredList = Array.isArray(course.unansweredQuestions) ? course.unansweredQuestions : [];
  const unansweredCardsHtml = unansweredList.map((q, index) => {
    const qText = escapeHtml(q.question);
    const isBrokenKey = Boolean(q.brokenKey);
    const secondaryBadge = isBrokenKey
      ? '<span class="qa-badge is-broken-key">Broken / Updated Key Warning</span>'
      : '<span class="qa-badge is-known-wrong">Known Wrong</span>';

    const wrongList = Array.isArray(q.wrongAnswers) ? q.wrongAnswers : [];
    const choiceList = Array.isArray(q.choices) ? q.choices : [];
    const totalCount = choiceList.length >= 2 ? choiceList.length : wrongList.length;

    const brokenCalloutHtml = isBrokenKey
      ? `<div class="qa-broken-key-callout">All recorded choices (${totalCount} of ${totalCount}) were marked incorrect in past Moodle reviews. The instructor key may be broken or updated; do not rely on elimination alone.</div>`
      : '';

    const wrongPills = wrongList.map((w) => `<span class="qa-wrong-pill">${escapeHtml(w)}</span>`).join('');
    const wrongRowHtml = wrongList.length > 0
      ? `<div class="qa-wrong-row"><span class="qa-wrong-label">${isBrokenKey ? 'Recorded Wrong Choices' : 'Known Wrong Choices'}</span><div class="qa-wrong-pills">${wrongPills}</div></div>`
      : '';

    let remainingHtml = '';
    if (!isBrokenKey && choiceList.length > 0) {
      const wrongKeySet = new Set(wrongList.map((w) => normalizeOptionComparisonKey(w)).filter(Boolean));
      const remaining = choiceList.filter((ch) => !wrongKeySet.has(normalizeOptionComparisonKey(ch)));
      if (remaining.length > 0) {
        const remPills = remaining.map((ch) => `<span class="qa-remaining-pill">${escapeHtml(ch)}</span>`).join('');
        remainingHtml = `<div class="qa-remaining-row"><span class="qa-remaining-label">Remaining Choices (Unverified)</span><div class="qa-wrong-pills">${remPills}</div></div>`;
      }
    }

    const noteHtml = !isBrokenKey
      ? '<p class="qa-unanswered-note">No verified answer yet. Excluded options were marked incorrect in past Moodle reviews; check remaining choices carefully.</p>'
      : '';

    return `<article class="qa-unanswered-card${isBrokenKey ? ' is-broken-key' : ''}" id="q-u${index + 1}">
      <div class="qa-card-top">
        <span class="qa-num">#U${index + 1}</span>
        <div class="qa-badges"><span class="qa-badge is-unanswered">Unanswered</span>${secondaryBadge}</div>
      </div>
      <div class="qa-question">${qText}</div>
      ${brokenCalloutHtml}
      ${wrongRowHtml}
      ${remainingHtml}
      <div class="qa-unanswered-foot">
        ${noteHtml}
        <button type="button" class="qa-discuss-btn" data-discuss-ref="UNCATEGORIZED#U${index + 1}" title="Discuss or report this question">Discuss</button>
      </div>
    </article>`;
  }).join('\n');

  const unansweredSectionHtml = unansweredCardsHtml
    ? `\n    <section class="qa-unanswered-list" id="qaUnansweredList" aria-label="${escapeHtml(course.code)} unanswered questions with known wrong choices">\n      <div class="qa-unanswered-header">\n        <h2>Unanswered Questions (Known Wrong Choices)</h2>\n        <p>${unansweredList.length.toLocaleString()} ${unansweredList.length === 1 ? 'entry has' : 'entries have'} no verified answer yet, but past Moodle reviews recorded choices that are confirmed wrong.</p>\n      </div>\n      ${unansweredCardsHtml}\n    </section>`
    : '';

  const updatedText = course.updatedDate ? ` · Updated ${escapeHtml(course.updatedDate)}` : '';
  const unansweredMetaText = unansweredList.length > 0 ? ` · ${unansweredList.length.toLocaleString()} unanswered (known wrong)` : '';
  const totalCourseItems = course.questions.length + unansweredList.length;
  const matchCountLabel = unansweredList.length > 0
    ? `${totalCourseItems.toLocaleString()} entries`
    : `${course.questions.length.toLocaleString()} questions`;
  const rawDbHref = 'https://github.com/Study-Tool/database';
  const prevLinkTag = prevUrl ? `\n  <link rel="prev" href="${escapeHtml(prevUrl)}">` : '';
  const nextLinkTag = nextUrl ? `\n  <link rel="next" href="${escapeHtml(nextUrl)}">` : '';
  const staticPaginationHtml = renderStaticPaginationNav(safePage, totalPages);
  const remainingCount = Math.max(0, totalCount - endIdx);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(metaDesc)}">
  <meta name="keywords" content="AMAES uncategorized answers, uncategorized study archive, AMAOEd study archive, AMAES Toolkit">
  <meta name="robots" content="index, follow">
  <meta name="amaes-version" content="${escapeHtml(latestVersion)}">
  <meta name="amaes-root" content="${rootMeta}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">${prevLinkTag}${nextLinkTag}
  <meta property="og:type" content="article">
  <meta property="og:locale" content="en_US">
  <meta property="og:site_name" content="AMAES Toolkit">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(metaDesc)}">
  <meta property="og:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?course=UNCATEGORIZED">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Uncategorized Study Archive | AMAES Toolkit">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}">
  <meta name="twitter:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?course=UNCATEGORIZED">
  <meta name="twitter:image:alt" content="Uncategorized Study Archive | AMAES Toolkit">
  <link rel="icon" type="image/png" href="${rootRel}assets/amaes-toolkit-logo.png">
  <link rel="apple-touch-icon" href="/assets/amaes-toolkit-logo.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="search" type="application/opensearchdescription+xml" title="AMAES Toolkit" href="/opensearch.xml">
  <meta name="theme-color" content="#0c0d10">
  ${themeInitScript()}
  <link rel="stylesheet" href="${rootRel}${assets.siteCss}">
  <script type="application/ld+json">
${jsonLd}
  </script>
</head>
<body data-page="course-detail" data-course-code="UNCATEGORIZED" data-paginated-course="UNCATEGORIZED" data-course-json="/data/courses/UNCATEGORIZED.json" data-local-course-json="${rootRel}data/courses/UNCATEGORIZED.json" data-page-size="${pageSize}" data-initial-page="${safePage}" data-canonical-url="${escapeHtml(canonicalUrl)}" data-total-questions="${totalCount}">
  <a class="skip-to-content" href="#main-content">Skip to content</a>
  ${renderUnifiedHeader({ rootRel, coursesRel, programsRel: `${rootRel}programs/index.html`, activeSection: 'courses' })}

  <main id="main-content" tabindex="-1">
    <section class="course-page-header">
      <div class="course-page-bar">
        <div>
          <nav class="course-breadcrumbs" aria-label="Breadcrumb">
            <a href="/" data-local-href="${rootRel}index.html">Home</a>
            <span aria-hidden="true">/</span>
            <a href="/courses/" data-local-href="${coursesRel}">Courses</a>
            <span aria-hidden="true">/</span>
            ${isFirstPage
              ? '<span>Uncategorized Archive</span><span aria-hidden="true">/</span><strong>UNCATEGORIZED</strong>'
              : `<a href="/courses/other/uncategorized" data-local-href="${uncategorizedLocalHref(1, safePage)}">UNCATEGORIZED</a><span aria-hidden="true">/</span><strong>Page ${safePage}</strong>`}
          </nav>
          <h1>${escapeHtml(displayTitle)}${isFirstPage ? '' : ` — Page ${safePage}`}</h1>
          <p class="course-meta-line">${totalCount.toLocaleString()} unverified archive entries${updatedText} · Page ${safePage} of ${totalPages.toLocaleString()} (${pageSize} per page) · Reference Only</p>
        </div>
        <div class="course-banner-actions">
          <a class="button primary compact-btn" href="/search" data-local-href="${rootRel}search.html">Search All</a>
          <a class="button outline compact-btn" href="/courses/" data-local-href="${coursesRel}">All Courses</a>
          <button type="button" class="button outline compact-btn" id="copyPageLinkBtn">Copy Link</button>
        </div>
      </div>

      <aside class="always-disclaimer" aria-label="Unverified Archive Notice">
        <div class="always-disclaimer-head">
          <span class="disclaimer-pill">UNVERIFIED STUDY ARCHIVE</span>
          <a href="/search" data-local-href="${rootRel}search.html">Search Verified First</a>
        </div>
        <p>
          <strong>Display-only uncategorized archive.</strong> These ${totalCount.toLocaleString()} net-new entries come from community uncategorized study-guide archives and do not carry verified Moodle course metadata. They are never auto-selected in quizzes, and flagged items may contain conflicting answers or 255-character truncations.
        </p>
      </aside>
    </section>

    ${TOP_SPONSOR_BANNER_HTML}

    <div class="course-view-tabs" id="courseViewTabs" role="tablist" aria-label="${escapeHtml(course.code)} view">
      <button type="button" class="course-view-tab active" data-course-view="questions" role="tab" aria-selected="true" aria-controls="qaList">Questions (${totalCourseItems.toLocaleString()})</button>
      <button type="button" class="course-view-tab" data-course-view="discussion" role="tab" aria-selected="false" aria-controls="subjectCommentsSection">Discussion<span id="courseDiscussionTabCount"></span></button>
    </div>

    <div class="sticky-qa-search">
      <div class="sticky-qa-inner">
        <div class="big-search-wrap">
          <label class="sr-only" for="courseQaSearch">Search uncategorized archive entries</label>
          <input id="courseQaSearch" type="search" placeholder="Search all ${totalCount.toLocaleString()} uncategorized entries..." autocomplete="off">
          <button id="clearSearchBtn" type="button" class="search-clear-btn" hidden>Clear</button>
        </div>
        <span id="qaMatchCount" class="qa-match-count">Showing ${rangeLabel} of ${totalCount.toLocaleString()} entries</span>
      </div>
    </div>

    <div class="qa-collapsed-notice" id="qaCollapsedNotice" role="note">
      <span>This archive has <strong>${totalCount.toLocaleString()} entries</strong>, so only ${pageSize} are shown per page. Use the search bar above to find any entry instantly, or scroll to the bottom for more.</span>
      <a class="qa-collapsed-jump" href="#qaPaginationBar">Jump to bottom</a>
    </div>

    <section class="qa-list" id="qaList" aria-label="Uncategorized archive questions and answers">
      ${qaCardsHtml}
    </section>

    <div id="noMatchState" class="empty-state" hidden>No entries matched your search. Try fewer keywords or use Search All.</div>

    <nav class="qa-pagination-bar" id="qaPaginationBar" aria-label="Archive pagination">
      <span id="qaPageStatus" class="qa-load-more-info">Page ${safePage} of ${totalPages.toLocaleString()} (${rangeLabel} of ${totalCount.toLocaleString()})</span>
      <div class="qa-load-more-actions">
        <button type="button" id="qaPrevPageBtn" class="button outline compact-btn"${safePage <= 1 ? ' disabled' : ''}>Previous</button>
        <button type="button" id="qaNextPageBtn" class="button outline compact-btn"${safePage >= totalPages ? ' disabled' : ''}>Next</button>
        <button type="button" id="qaShowMoreBtn" class="button primary compact-btn"${remainingCount <= 0 ? ' hidden' : ''}>Show More (+${Math.min(pageSize, remainingCount)})</button>
      </div>
    </nav>
    ${staticPaginationHtml}${totalCount > 0 ? `
    <aside class="course-usefulness-card is-floating" id="courseUsefulnessWidget" data-course-code="UNCATEGORIZED" aria-label="Rate uncategorized answers">
      <div class="course-usefulness-top">
        <div class="course-usefulness-copy">
          <strong id="courseUsefulnessPrompt">Were these answers useful?</strong>
          <span class="course-usefulness-note" id="courseUsefulnessSummary" hidden></span>
        </div>
        <div class="course-usefulness-actions" role="group" aria-labelledby="courseUsefulnessPrompt">
          <button type="button" class="button outline compact-btn" data-useful-choice="yes" aria-pressed="false">Yes</button>
          <button type="button" class="button outline compact-btn" data-useful-choice="no" aria-pressed="false">Not yet</button>
          <a class="button outline compact-btn course-usefulness-forum-link" href="/community?channel=REVIEWS#siteForumSection" data-local-href="${rootRel}community.html?channel=REVIEWS#siteForumSection">Review</a>
          <button type="button" class="course-usefulness-dismiss" data-useful-dismiss aria-label="Hide rating bar">x</button>
        </div>
      </div>
      <p class="course-usefulness-status" id="courseUsefulnessStatus" role="status" aria-live="polite" hidden></p>
    </aside>` : ''}

    <section class="course-discussion" id="subjectCommentsSection" data-subject-code="UNCATEGORIZED" aria-label="UNCATEGORIZED course discussion">
      <div class="discussion-head">
        <h2>Course Discussion</h2>
      </div>
    </section>
  </main>

  <button type="button" id="backToTopBtn" class="back-to-top-btn" hidden>Back to top</button>

  ${renderUnifiedFooter({
    rootRel,
    coursesRel,
    coursesRelDir: isFirstPage ? '../' : '../../../',
    programsRel: `${rootRel}programs/index.html`,
    rawDbHref,
    partialTemplate: footerTemplate
  })}
  <script src="${rootRel}${assets.siteJs}" defer></script>
  <script src="${rootRel}${assets.coursesJs}" defer></script>${assets.communityJs ? `\n  <script src="${rootRel}${assets.communityJs}" defer></script>` : ''}
</body>
</html>
`;
}

function renderCourseCardsHtml(courses, { localHrefPrefix = '', subjectViewsMap = {} } = {}) {
  return courses.map((course) => {
    const label = course.title !== course.code ? course.title : 'Verified Moodle Course Bank';
    const unverifiedCount = course.questions.length - course.verifiedCount;
    const badge = course.verifiedCount > 0 && unverifiedCount > 0
      ? `${course.verifiedCount.toLocaleString()} verified · ${unverifiedCount.toLocaleString()} unverified`
      : course.verifiedCount > 0
      ? `${course.verifiedCount.toLocaleString()} verified`
      : `${course.questions.length.toLocaleString()} unverified`;
    const aliases = Array.isArray(course.aliases) ? course.aliases : [];
    const searchBlob = escapeHtml(
      [course.code, course.title, course.dept.label, ...aliases].filter(Boolean).join(' ').toLowerCase()
    );
    const views = Number(subjectViewsMap[course.code] || 0);
    const localHref = `${localHrefPrefix}${course.relativeFromCoursesIndex}`;
    return `<a class="course-card" href="${escapeHtml(course.canonicalPath)}" data-local-href="${escapeHtml(localHref)}" data-code="${escapeHtml(course.code)}" data-dept="${escapeHtml(course.dept.slug)}" data-verified="${course.verifiedCount}" data-total="${course.questions.length}" data-views="${views}" data-search="${searchBlob}">
      <div class="course-card-top">
        <span class="course-code-tag">${escapeHtml(course.code)}</span>
        <span class="course-count-pill">${escapeHtml(badge)}</span>
      </div>
      <p class="course-card-title">${escapeHtml(label)}</p>
      <div class="course-card-foot">${escapeHtml(course.dept.label)} · Open answers</div>
    </a>`;
  });
}

function renderSortTabsHtml() {
  return `<div class="dir-sort-tabs" id="dirSortTabs" role="group" aria-label="Sort courses">
        <span class="dir-sort-label">Sort:</span>
        <button type="button" class="dir-sort-pill active" data-sort="az" aria-pressed="true">A-Z</button>
        <button type="button" class="dir-sort-pill" data-sort="popular" aria-pressed="false">Most Viewed</button>
        <button type="button" class="dir-sort-pill" data-sort="verified" aria-pressed="false">Most Verified</button>
      </div>`;
}

function renderCoursesIndex(
  courses,
  totalVerified,
  totalQuestions,
  assets,
  latestVersion,
  uncategorized = null,
  subjectViewsMap = {},
  footerTemplate = null
) {
  const canonicalUrl = `${SITE_BASE}/courses/`;
  const totalUnverified = Math.max(0, totalQuestions - totalVerified);
  const uncatCount = uncategorized ? uncategorized.questions.length : 0;
  const globalTotal = totalQuestions + uncatCount;
  const globalCtaCountLabel = globalTotal >= 35500
    ? `${Math.floor(globalTotal / 500) * 500 >= 35500 ? (Math.floor(globalTotal / 500) * 500).toLocaleString() : globalTotal.toLocaleString()}+`
    : globalTotal.toLocaleString();
  const pageTitle = 'Find AMAOEd & AMAES Course Answers — Study Directory | AMAES Toolkit';
  const metaDesc = clampMetaDesc(
    `Browse ${courses.length} AMAOEd and AMAES Moodle courses with ${totalVerified.toLocaleString()} verified answers (${totalQuestions.toLocaleString()} total entries). Free, searchable study directory powered by AMAES Toolkit.`,
    `Browse ${courses.length} AMAOEd and AMAES courses with ${totalVerified.toLocaleString()} verified answers (${totalQuestions.toLocaleString()} total). Free AMAES Toolkit study archive.`
  );

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AMAES Toolkit', item: `${SITE_BASE}/` },
          { '@type': 'ListItem', position: 2, name: 'Courses', item: canonicalUrl }
        ]
      },
      {
        '@type': 'CollectionPage',
        url: canonicalUrl,
        name: pageTitle,
        description: metaDesc,
        isPartOf: { '@id': `${SITE_BASE}/#website` }
      }
    ]
  }, null, 2);

  const courseCards = renderCourseCardsHtml(courses, { localHrefPrefix: '', subjectViewsMap });

  if (uncategorized) {
    const uncatSearchBlob = escapeHtml(`uncategorized ${uncategorized.title} unverified study archive all answers`.toLowerCase());
    const uncatViews = Number(subjectViewsMap.UNCATEGORIZED || 0);
    courseCards.push(`<a class="course-card course-card-uncategorized" href="${escapeHtml(uncategorized.canonicalPath)}" data-local-href="${escapeHtml(uncategorized.relativeFromCoursesIndex)}" data-code="UNCATEGORIZED" data-dept="other" data-uncategorized="true" data-verified="0" data-total="${uncatCount}" data-views="${uncatViews}" data-search="${uncatSearchBlob}">
      <div class="course-card-top">
        <span class="course-code-tag">UNCATEGORIZED</span>
        <span class="course-count-pill is-unverified-pill">${uncatCount.toLocaleString()} unverified</span>
      </div>
      <p class="course-card-title">${escapeHtml(uncategorized.title)}</p>
      <div class="course-card-foot">Unverified Study Archive · Paginated reference</div>
    </a>`);
  }

  const cardsHtml = courseCards.join('\n');
  const uncatKickerSuffix = uncatCount > 0
    ? ` · <span data-live-uncategorized>${uncatCount.toLocaleString()}</span> Uncategorized`
    : '';
  const unifiedFooterHtml = renderUnifiedFooter({
    rootRel: '../',
    coursesRel: 'index.html',
    coursesRelDir: '',
    programsRel: '../programs/index.html',
    rawDbHref: 'https://github.com/Study-Tool/database',
    partialTemplate: footerTemplate
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(metaDesc)}">
  <meta name="keywords" content="AMAOEd courses, AMAES Moodle answers, IT6205A, CS6204, ITE6200, GE6101, AMAES answer bank, AMAES Toolkit">
  <meta name="robots" content="index, follow">
  <meta name="amaes-version" content="${escapeHtml(latestVersion)}">
  <meta name="amaes-root" content="..">
  <link rel="canonical" href="${canonicalUrl}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="en_US">
  <meta property="og:site_name" content="AMAES Toolkit">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(metaDesc)}">
  <meta property="og:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?page=courses">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="AMAES Toolkit — Course Answers and Discussions">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}">
  <meta name="twitter:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?page=courses">
  <meta name="twitter:image:alt" content="AMAES Toolkit — Course Answers and Discussions">
  <link rel="icon" type="image/png" href="../assets/amaes-toolkit-logo.png">
  <link rel="apple-touch-icon" href="/assets/amaes-toolkit-logo.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="search" type="application/opensearchdescription+xml" title="AMAES Toolkit" href="/opensearch.xml">
  <meta name="theme-color" content="#0c0d10">
  ${themeInitScript()}
  <link rel="stylesheet" href="../${assets.siteCss}">
  <script type="application/ld+json">
${jsonLd}
  </script>
</head>
<body data-page="courses-index">
  <a class="skip-to-content" href="#main-content">Skip to content</a>
  ${renderUnifiedHeader({ rootRel: '../', coursesRel: 'index.html', programsRel: '../programs/index.html', activeSection: 'courses' })}

  <main id="main-content" tabindex="-1">
    <section class="courses-hero">
      <div class="eyebrow courses-kicker">Free Study Directory · <span data-live-courses>${courses.length.toLocaleString()}</span> Courses · <span data-live-total>${totalQuestions.toLocaleString()}</span> Total Questions · <span data-live-verified>${totalVerified.toLocaleString()}</span> Verified · <span data-live-unverified>${totalUnverified.toLocaleString()}</span> Unverified${uncatKickerSuffix}</div>
      <h1>Find AMAOEd &amp; AMAES Course Answers</h1>

      <div class="dir-search-row">
        <div class="big-search-wrap">
          <label class="sr-only" for="dirSearchInput">Search courses by code, title, or alias</label>
          <input id="dirSearchInput" type="search" placeholder="Search code, title, or alias (e.g. IT6205A, OOP, STS)..." autocomplete="off">
          <button id="dirClearBtn" type="button" class="search-clear-btn" hidden>Clear</button>
        </div>
        <a class="button primary dir-search-all-cta" href="/search" data-local-href="../search.html">Search All Questions (${escapeHtml(globalCtaCountLabel)})</a>
      </div>

      <div class="dept-tabs" id="dirDeptTabs" role="tablist" aria-label="Filter courses by department">
        <button type="button" class="dept-tab active" data-dept="all" role="tab" aria-selected="true">All (<span data-live-courses>${courses.length}</span>)</button>
        <button type="button" class="dept-tab" data-dept="it" role="tab" aria-selected="false">IT / ITE</button>
        <button type="button" class="dept-tab" data-dept="cs" role="tab" aria-selected="false">CS / COMP</button>
        <button type="button" class="dept-tab" data-dept="ge" role="tab" aria-selected="false">General Ed</button>
        <button type="button" class="dept-tab" data-dept="math" role="tab" aria-selected="false">Math &amp; Science</button>
        <button type="button" class="dept-tab" data-dept="other" role="tab" aria-selected="false">Business, Humanities &amp; Other</button>
      </div>

      ${renderSortTabsHtml()}
    </section>

    ${TOP_SPONSOR_BANNER_HTML}

    <section id="savedCoursesSection" class="saved-courses-strip" hidden aria-label="Saved courses"></section>

    <section class="course-card-grid" id="courseCardGrid" aria-label="Course directory">
      ${cardsHtml}
    </section>

    <div id="dirEmptyState" class="empty-state" hidden>No courses matched your search. Try another subject code or switch the department filter to All.</div>
  </main>

  ${unifiedFooterHtml}
  <script src="../${assets.siteJs}" defer></script>
  <script src="../${assets.coursesJs}" defer></script>
</body>
</html>
`;
}

function renderProgramsIndex(programsWithStats, totalCourses, totalVerified, assets, latestVersion, footerTemplate = null, shsCatalog = null) {
  const canonicalUrl = `${SITE_BASE}/programs/`;
  const pageTitle = 'Academic Programs & SHS Tracks | AMAES Toolkit';
  const metaDesc = clampMetaDesc(
    `Browse ${programsWithStats.length} college tracks covering ${totalCourses} courses (${totalVerified.toLocaleString()} verified answers) plus Senior High School subjects.`
  );

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AMAES Toolkit', item: `${SITE_BASE}/` },
          { '@type': 'ListItem', position: 2, name: 'Programs', item: canonicalUrl }
        ]
      },
      {
        '@type': 'CollectionPage',
        url: canonicalUrl,
        name: pageTitle,
        description: metaDesc,
        isPartOf: { '@id': `${SITE_BASE}/#website` }
      }
    ]
  }, null, 2);

  const cardsHtml = programsWithStats.map(({ program, courses, verifiedCount, totalEntries }) => {
    const degreeLabel = Array.isArray(program.degreeCodes) && program.degreeCodes.length > 0
      ? program.degreeCodes.join(' / ')
      : program.shortName || program.slug.toUpperCase();
    return `<a class="program-card" href="/programs/${escapeHtml(program.slug)}" data-local-href="${escapeHtml(program.slug)}.html">
      <div class="course-card-top">
        <span class="program-degree-tag">${escapeHtml(degreeLabel)}</span>
        <span class="course-count-pill">${courses.length.toLocaleString()} courses</span>
      </div>
      <h2>${escapeHtml(program.name)}</h2>
      <p>${escapeHtml(program.description || '')}</p>
      <div class="program-meta-row">
        <span>${verifiedCount.toLocaleString()} verified answers</span>
        <span>${totalEntries.toLocaleString()} total entries</span>
      </div>
    </a>`;
  }).join('\n');

  let shsSectionHtml = '';
  if (shsCatalog && Array.isArray(shsCatalog.subjects) && shsCatalog.subjects.length > 0) {
    const shsSlug = shsCatalog.slug || 'senior-high-school';
    const allStrands = [];
    for (const track of shsCatalog.tracks || []) {
      for (const strand of track.strands || []) {
        allStrands.push({ ...strand, trackName: track.name });
      }
    }
    const g11Count = shsCatalog.subjects.filter((s) => Array.isArray(s.grades) && s.grades.includes(11)).length;
    const g12Count = shsCatalog.subjects.filter((s) => Array.isArray(s.grades) && s.grades.includes(12)).length;
    const sharedAcrossBoth = shsCatalog.subjects.filter(
      (s) => Array.isArray(s.grades) && s.grades.includes(11) && s.grades.includes(12)
    ).length;

    const quickLinksHtml = [
      `<a class="shs-quick-chip" href="/programs/${escapeHtml(shsSlug)}" data-local-href="${escapeHtml(shsSlug)}.html">All SHS (${shsCatalog.subjects.length})</a>`,
      `<a class="shs-quick-chip" href="/programs/${escapeHtml(shsSlug)}?strand=SHARED" data-local-href="${escapeHtml(shsSlug)}.html?strand=SHARED">Shared Core &amp; Applied</a>`,
      ...allStrands.map((st) => {
        const campusSuffix = st.oedAvailable === false ? ' (Campus)' : '';
        return `<a class="shs-quick-chip${st.oedAvailable === false ? ' is-campus' : ''}" href="/programs/${escapeHtml(shsSlug)}?strand=${encodeURIComponent(st.id)}" data-local-href="${escapeHtml(shsSlug)}.html?strand=${encodeURIComponent(st.id)}">${escapeHtml(st.name)}${campusSuffix}</a>`;
      })
    ].join('\n');

    shsSectionHtml = `
    <section class="programs-group" aria-label="Senior High School Grade 11 and Grade 12">
      <div class="programs-group-head">
        <h2>Senior High School (Grade 11 &amp; Grade 12)</h2>
        <span class="qa-badge is-coming-soon">Catalog Preview · Accepting Requests</span>
      </div>
      <div class="shs-overview-card">
        <div class="programs-grid is-shs-grades">
          <a class="program-card is-shs-featured" href="/programs/${escapeHtml(shsSlug)}?grade=11" data-local-href="${escapeHtml(shsSlug)}.html?grade=11">
            <div class="course-card-top">
              <span class="program-degree-tag">SHS · GRADE 11</span>
              <span class="course-count-pill is-unverified-pill">Coming Soon · ${g11Count.toLocaleString()} subjects</span>
            </div>
            <h3>Senior High School — Grade 11</h3>
            <p>Core, Applied, and Grade 11 strand subjects across STEM, ABM, HUMSS, GAS, TVL-ICT, TVL-HE, Arts &amp; Design, and Sports.</p>
            <div class="program-meta-row">
              <span>${(shsCatalog.tracks || []).length} tracks · ${allStrands.length} strands</span>
              <span>Open Grade 11 subjects</span>
            </div>
          </a>
          <a class="program-card is-shs-featured" href="/programs/${escapeHtml(shsSlug)}?grade=12" data-local-href="${escapeHtml(shsSlug)}.html?grade=12">
            <div class="course-card-top">
              <span class="program-degree-tag">SHS · GRADE 12</span>
              <span class="course-count-pill is-unverified-pill">Coming Soon · ${g12Count.toLocaleString()} subjects</span>
            </div>
            <h3>Senior High School — Grade 12</h3>
            <p>Core, Applied, and Grade 12 specialized subjects across STEM, ABM, HUMSS, GAS, TVL-ICT, TVL-HE, Arts &amp; Design, and Sports (${sharedAcrossBoth} shared across Grades 11–12).</p>
            <div class="program-meta-row">
              <span>${(shsCatalog.tracks || []).length} tracks · ${allStrands.length} strands</span>
              <span>Open Grade 12 subjects</span>
            </div>
          </a>
        </div>
        <div class="shs-quick-links" aria-label="Filter Senior High School by strand">
          ${quickLinksHtml}
        </div>
      </div>
    </section>`;
  }

  const unifiedFooterHtml = renderUnifiedFooter({
    rootRel: '../',
    coursesRel: '../courses/index.html',
    coursesRelDir: '../courses/',
    programsRel: 'index.html',
    rawDbHref: 'https://github.com/Study-Tool/database',
    partialTemplate: footerTemplate
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(metaDesc)}">
  <meta name="keywords" content="AMAOEd programs, BSIT courses, BSCS courses, BSBA BSA courses, BSCpE ECE EE, AMA Senior High School, SHS STEM ABM HUMSS GAS TVL-ICT, AMAES Toolkit">
  <meta name="robots" content="index, follow">
  <meta name="amaes-version" content="${escapeHtml(latestVersion)}">
  <meta name="amaes-root" content="..">
  <link rel="canonical" href="${canonicalUrl}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="en_US">
  <meta property="og:site_name" content="AMAES Toolkit">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(metaDesc)}">
  <meta property="og:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?page=programs">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="AMAES Toolkit — Academic Programs and Senior High School">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}">
  <meta name="twitter:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?page=programs">
  <meta name="twitter:image:alt" content="AMAES Toolkit — Academic Programs and Senior High School">
  <link rel="icon" type="image/png" href="../assets/amaes-toolkit-logo.png">
  <link rel="apple-touch-icon" href="/assets/amaes-toolkit-logo.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="search" type="application/opensearchdescription+xml" title="AMAES Toolkit" href="/opensearch.xml">
  <meta name="theme-color" content="#0c0d10">
  ${themeInitScript()}
  <link rel="stylesheet" href="../${assets.siteCss}">
  <script type="application/ld+json">
${jsonLd}
  </script>
</head>
<body data-page="programs-index">
  <a class="skip-to-content" href="#main-content">Skip to content</a>
  ${renderUnifiedHeader({ rootRel: '../', coursesRel: '../courses/index.html', programsRel: 'index.html', activeSection: 'programs' })}

  <main id="main-content" tabindex="-1">
    <section class="courses-hero">
      <div class="eyebrow courses-kicker">Academic Tracks · ${programsWithStats.length} College Programs · Senior High School (G11–G12) · <span data-live-courses>${totalCourses.toLocaleString()}</span> Live Courses · <span data-live-verified>${totalVerified.toLocaleString()}</span> Verified Answers</div>
      <h1>Browse by Academic Program</h1>
    </section>

    ${TOP_SPONSOR_BANNER_HTML}

    <section class="programs-group" aria-label="College academic programs">
      <div class="programs-group-head">
        <h2>College Programs</h2>
        <span class="comment-time">${totalCourses.toLocaleString()} archived courses</span>
      </div>
      <div class="programs-grid">
        ${cardsHtml}
      </div>
    </section>${shsSectionHtml}
  </main>

  ${unifiedFooterHtml}
  <script src="../${assets.siteJs}" defer></script>
</body>
</html>
`;
}

function renderShsHubPage(shsCatalog, assets, latestVersion, footerTemplate = null) {
  const shsSlug = shsCatalog.slug || 'senior-high-school';
  const canonicalUrl = `${SITE_BASE}/programs/${shsSlug}`;
  const subjects = Array.isArray(shsCatalog.subjects) ? shsCatalog.subjects : [];
  const tracks = Array.isArray(shsCatalog.tracks) ? shsCatalog.tracks : [];
  const allStrands = [];
  const strandLabelById = Object.create(null);
  for (const track of tracks) {
    for (const st of track.strands || []) {
      allStrands.push(st);
      strandLabelById[st.id] = st.name;
    }
  }

  const pageTitle = 'Senior High School (Grade 11 & Grade 12) Subject Catalog | AMAES Toolkit';
  const metaDesc = clampMetaDesc(
    `Browse ${subjects.length} Senior High School Grade 11 and Grade 12 subjects across STEM, ABM, HUMSS, GAS, TVL, Arts, and Sports on AMAES Toolkit.`
  );

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AMAES Toolkit', item: `${SITE_BASE}/` },
          { '@type': 'ListItem', position: 2, name: 'Programs', item: `${SITE_BASE}/programs/` },
          { '@type': 'ListItem', position: 3, name: 'Senior High School', item: canonicalUrl }
        ]
      },
      {
        '@type': 'CollectionPage',
        url: canonicalUrl,
        name: pageTitle,
        description: metaDesc,
        isPartOf: { '@id': `${SITE_BASE}/#website` }
      }
    ]
  }, null, 2);

  const strandPillsHtml = [
    `<button type="button" class="qa-filter-pill active" data-shs-strand="all" aria-pressed="true">All Strands</button>`,
    `<button type="button" class="qa-filter-pill" data-shs-strand="SHARED" aria-pressed="false">Shared (Core &amp; Applied)</button>`,
    ...allStrands.map((st) => {
      const label = st.oedAvailable === false ? `${st.name} (Campus)` : st.name;
      return `<button type="button" class="qa-filter-pill" data-shs-strand="${escapeHtml(st.id)}" aria-pressed="false" title="${escapeHtml(st.fullName)}">${escapeHtml(label)}</button>`;
    })
  ].join('\n');

  const cardsHtml = subjects.map((subj) => {
    const grades = Array.isArray(subj.grades) ? subj.grades : [11, 12];
    const strands = Array.isArray(subj.strands) ? subj.strands : ['ALL'];
    const isSharedAll = strands.includes('ALL');
    const gradeLabel = grades.map((g) => `Grade ${g}`).join(' · ');
    const strandDisplay = isSharedAll
      ? 'All Strands'
      : strands.map((id) => strandLabelById[id] || id).join(' · ');
    const aliases = Array.isArray(subj.aliases) ? subj.aliases : [];
    const searchBlob = [
      subj.code,
      subj.title,
      subj.category,
      gradeLabel,
      strandDisplay,
      ...strands,
      ...aliases
    ].join(' ').toLowerCase();

    const reqQuery = `?reqCode=${encodeURIComponent(subj.code)}&reqTitle=${encodeURIComponent(subj.title)}#requests`;
    const subLevel = grades.includes(11) ? 'shs11' : 'shs12';
    const contribQuery = `?subCode=${encodeURIComponent(subj.code)}&subTitle=${encodeURIComponent(subj.title)}&subLevel=${subLevel}#contribute`;
    const campusMetaPill = subj.oedAvailable === false
      ? '<span class="shs-meta-pill is-campus">Campus-Dependent</span>'
      : '';

    return `<article class="course-card is-shs-placeholder" data-code="${escapeHtml(subj.code)}" data-grades="${escapeHtml(grades.join(','))}" data-strands="${escapeHtml(strands.join(','))}" data-category="${escapeHtml(subj.category || 'Core')}" data-search="${escapeHtml(searchBlob)}">
      <div class="course-card-top">
        <span class="course-code-tag">${escapeHtml(subj.code)}</span>
        <span class="course-count-pill is-unverified-pill">Coming Soon</span>
      </div>
      <p class="course-card-title">${escapeHtml(subj.title)}</p>
      <div class="shs-card-meta">
        <span class="shs-meta-pill">${escapeHtml(gradeLabel)}</span>
        <span class="shs-meta-pill">${escapeHtml(subj.category || 'Core')} · ${escapeHtml(strandDisplay)}</span>
        ${campusMetaPill}
      </div>
      <div class="shs-card-foot">
        <span class="comment-time">0 answers yet</span>
        <div class="shs-card-actions">
          <a class="button outline compact-btn" href="/community${contribQuery}" data-local-href="../community.html${contribQuery}">Contribute</a>
          <a class="button outline compact-btn" href="/community${reqQuery}" data-local-href="../community.html${reqQuery}">Request</a>
        </div>
      </div>
    </article>`;
  }).join('\n');

  const unifiedFooterHtml = renderUnifiedFooter({
    rootRel: '../',
    coursesRel: '../courses/index.html',
    coursesRelDir: '../courses/',
    programsRel: 'index.html',
    rawDbHref: 'https://github.com/Study-Tool/database',
    partialTemplate: footerTemplate
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(metaDesc)}">
  <meta name="keywords" content="AMA Senior High School, AMA OEd SHS, Grade 11 subjects, Grade 12 subjects, STEM ABM HUMSS GAS TVL-ICT, AMAES Toolkit">
  <meta name="robots" content="index, follow">
  <meta name="amaes-version" content="${escapeHtml(latestVersion)}">
  <meta name="amaes-root" content="..">
  <link rel="canonical" href="${canonicalUrl}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="en_US">
  <meta property="og:site_name" content="AMAES Toolkit">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(metaDesc)}">
  <meta property="og:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?page=shs">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="AMAES Toolkit — Senior High School Grade 11 and Grade 12">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}">
  <meta name="twitter:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?page=shs">
  <meta name="twitter:image:alt" content="AMAES Toolkit — Senior High School Grade 11 and Grade 12">
  <link rel="icon" type="image/png" href="../assets/amaes-toolkit-logo.png">
  <link rel="apple-touch-icon" href="/assets/amaes-toolkit-logo.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="search" type="application/opensearchdescription+xml" title="AMAES Toolkit" href="/opensearch.xml">
  <meta name="theme-color" content="#0c0d10">
  ${themeInitScript()}
  <link rel="stylesheet" href="../${assets.siteCss}">
  <script type="application/ld+json">
${jsonLd}
  </script>
</head>
<body data-page="program-detail" data-program-slug="${escapeHtml(shsSlug)}" data-shs-hub="true">
  <a class="skip-to-content" href="#main-content">Skip to content</a>
  ${renderUnifiedHeader({ rootRel: '../', coursesRel: '../courses/index.html', programsRel: 'index.html', activeSection: 'programs' })}

  <main id="main-content" tabindex="-1">
    <section class="courses-hero">
      <nav class="course-breadcrumbs" aria-label="Breadcrumb">
        <a href="/" data-local-href="../index.html">Home</a>
        <span aria-hidden="true">/</span>
        <a href="/programs/" data-local-href="index.html">Programs</a>
        <span aria-hidden="true">/</span>
        <strong>Senior High School</strong>
      </nav>
      <div class="eyebrow courses-kicker">SHS Grade 11 &amp; Grade 12 · ${tracks.length} Tracks · ${allStrands.length} Strands · ${subjects.length} Subjects · Catalog Preview</div>
      <h1>${escapeHtml(shsCatalog.name || 'Senior High School (Grade 11 & Grade 12)')}</h1>
      ${shsCatalog.oedNote ? `<p class="shs-oed-note">${escapeHtml(shsCatalog.oedNote)}</p>` : ''}

      <div class="dir-search-row">
        <div class="big-search-wrap">
          <label class="sr-only" for="dirSearchInput">Search Senior High School subjects</label>
          <input id="dirSearchInput" type="search" placeholder="Search SHS subject, code, or alias (e.g. GenMath, Pre-Calculus, E-Tech, FABM)..." autocomplete="off">
          <button id="dirClearBtn" type="button" class="search-clear-btn" hidden>Clear</button>
        </div>
        <a class="button outline dir-search-all-cta" href="/programs/" data-local-href="index.html">All Programs</a>
      </div>

      <div class="shs-filter-stack">
        <div class="shs-filter-row">
          <div class="qa-filter-group" id="shsGradeTabs" role="group" aria-label="Filter by grade level">
            <button type="button" class="qa-filter-pill active" data-shs-grade="all" aria-pressed="true">All Grades</button>
            <button type="button" class="qa-filter-pill" data-shs-grade="11" aria-pressed="false">Grade 11</button>
            <button type="button" class="qa-filter-pill" data-shs-grade="12" aria-pressed="false">Grade 12</button>
          </div>
          <span class="qa-match-count" id="shsMatchCount">${subjects.length.toLocaleString()} subjects</span>
        </div>
        <div class="qa-filter-group" id="shsStrandTabs" role="group" aria-label="Filter by SHS strand">
          ${strandPillsHtml}
        </div>
      </div>
    </section>

    ${TOP_SPONSOR_BANNER_HTML}

    <section class="course-card-grid" id="courseCardGrid" aria-label="Senior High School subjects">
      ${cardsHtml}
    </section>

    <div id="dirEmptyState" class="empty-state" hidden>No SHS subjects matched your filters. Try another grade, strand, or keyword.</div>
  </main>

  ${unifiedFooterHtml}
  <script src="../${assets.siteJs}" defer></script>
  <script src="../${assets.coursesJs}" defer></script>
</body>
</html>
`;
}

function renderProgramDetail(
  program,
  matchedCourses,
  assets,
  latestVersion,
  subjectViewsMap = {},
  footerTemplate = null
) {
  const canonicalUrl = `${SITE_BASE}/programs/${program.slug}`;
  const verifiedCount = matchedCourses.reduce((sum, c) => sum + c.verifiedCount, 0);
  const totalEntries = matchedCourses.reduce((sum, c) => sum + c.questions.length, 0);
  const pageTitle = `${program.name} — Course Answers | AMAES Toolkit`;
  const metaDesc = clampMetaDesc(
    `Browse ${matchedCourses.length} courses (${verifiedCount.toLocaleString()} verified answers, ${totalEntries.toLocaleString()} total entries) in ${program.name} on AMAES Toolkit.`,
    `Browse ${matchedCourses.length} courses (${verifiedCount.toLocaleString()} verified answers, ${totalEntries.toLocaleString()} total) in ${program.shortName || program.name} on AMAES Toolkit.`
  );

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AMAES Toolkit', item: `${SITE_BASE}/` },
          { '@type': 'ListItem', position: 2, name: 'Programs', item: `${SITE_BASE}/programs/` },
          { '@type': 'ListItem', position: 3, name: program.shortName || program.name, item: canonicalUrl }
        ]
      },
      {
        '@type': 'CollectionPage',
        url: canonicalUrl,
        name: pageTitle,
        description: metaDesc,
        isPartOf: { '@id': `${SITE_BASE}/#website` }
      }
    ]
  }, null, 2);

  const cardsHtml = renderCourseCardsHtml(matchedCourses, {
    localHrefPrefix: '../courses/',
    subjectViewsMap
  }).join('\n');

  const unifiedFooterHtml = renderUnifiedFooter({
    rootRel: '../',
    coursesRel: '../courses/index.html',
    coursesRelDir: '../courses/',
    programsRel: 'index.html',
    rawDbHref: 'https://github.com/Study-Tool/database',
    partialTemplate: footerTemplate
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(metaDesc)}">
  <meta name="keywords" content="${escapeHtml(`${program.name}, ${program.shortName || ''}, AMAOEd ${program.shortName || ''}, AMAES Toolkit`)}">
  <meta name="robots" content="index, follow">
  <meta name="amaes-version" content="${escapeHtml(latestVersion)}">
  <meta name="amaes-root" content="..">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="en_US">
  <meta property="og:site_name" content="AMAES Toolkit">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(metaDesc)}">
  <meta property="og:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?program=${encodeURIComponent(program.slug)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${escapeHtml(program.name)} | AMAES Toolkit">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}">
  <meta name="twitter:image" content="https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/og?program=${encodeURIComponent(program.slug)}">
  <meta name="twitter:image:alt" content="${escapeHtml(program.name)} | AMAES Toolkit">
  <link rel="icon" type="image/png" href="../assets/amaes-toolkit-logo.png">
  <link rel="apple-touch-icon" href="/assets/amaes-toolkit-logo.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="search" type="application/opensearchdescription+xml" title="AMAES Toolkit" href="/opensearch.xml">
  <meta name="theme-color" content="#0c0d10">
  ${themeInitScript()}
  <link rel="stylesheet" href="../${assets.siteCss}">
  <script type="application/ld+json">
${jsonLd}
  </script>
</head>
<body data-page="program-detail" data-program-slug="${escapeHtml(program.slug)}">
  <a class="skip-to-content" href="#main-content">Skip to content</a>
  ${renderUnifiedHeader({ rootRel: '../', coursesRel: '../courses/index.html', programsRel: 'index.html', activeSection: 'programs' })}

  <main id="main-content" tabindex="-1">
    <section class="courses-hero">
      <nav class="course-breadcrumbs" aria-label="Breadcrumb">
        <a href="/" data-local-href="../index.html">Home</a>
        <span aria-hidden="true">/</span>
        <a href="/programs/" data-local-href="index.html">Programs</a>
        <span aria-hidden="true">/</span>
        <strong>${escapeHtml(program.shortName || program.name)}</strong>
      </nav>
      <div class="eyebrow courses-kicker">${escapeHtml(program.shortName || program.name)} · ${matchedCourses.length.toLocaleString()} Courses · ${verifiedCount.toLocaleString()} Verified · ${totalEntries.toLocaleString()} Total Entries</div>
      <h1>${escapeHtml(program.name)}</h1>
      ${program.description ? `<p>${escapeHtml(program.description)}</p>` : ''}

      <div class="dir-search-row">
        <div class="big-search-wrap">
          <label class="sr-only" for="dirSearchInput">Filter courses in ${escapeHtml(program.name)}</label>
          <input id="dirSearchInput" type="search" placeholder="Filter ${escapeHtml(program.shortName || program.name)} courses (e.g. code, title, alias)..." autocomplete="off">
          <button id="dirClearBtn" type="button" class="search-clear-btn" hidden>Clear</button>
        </div>
        <a class="button outline dir-search-all-cta" href="/courses/" data-local-href="../courses/index.html">All Courses</a>
      </div>

      ${renderSortTabsHtml()}
    </section>

    ${TOP_SPONSOR_BANNER_HTML}

    <section class="course-card-grid" id="courseCardGrid" aria-label="${escapeHtml(program.name)} courses">
      ${cardsHtml}
    </section>

    <div id="dirEmptyState" class="empty-state" hidden>No courses matched your search in this program.</div>
  </main>

  ${unifiedFooterHtml}
  <script src="../${assets.siteJs}" defer></script>
  <script src="../${assets.coursesJs}" defer></script>
</body>
</html>
`;
}

function buildSitemap(courses, uncategorized = null, programs = [], shsCatalog = null) {
  const dated = courses.map((c) => c.updatedDate).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (uncategorized && /^\d{4}-\d{2}-\d{2}$/.test(uncategorized.updatedDate || '')) {
    dated.push(uncategorized.updatedDate);
    dated.sort();
  }
  const latestDate = dated.length > 0 ? dated[dated.length - 1] : FALLBACK_DATE;
  const staticUrls = [
    { loc: `${SITE_BASE}/`, lastmod: latestDate, priority: '1.0', changefreq: 'weekly' },
    { loc: `${SITE_BASE}/install`, lastmod: latestDate, priority: '0.9', changefreq: 'weekly' },
    { loc: `${SITE_BASE}/courses/`, lastmod: latestDate, priority: '0.9', changefreq: 'daily' },
    { loc: `${SITE_BASE}/community`, lastmod: latestDate, priority: '0.8', changefreq: 'daily' },
    { loc: `${SITE_BASE}/dashboard`, lastmod: latestDate, priority: '0.7', changefreq: 'weekly' },
    { loc: `${SITE_BASE}/changelog`, lastmod: latestDate, priority: '0.5', changefreq: 'weekly' },
    { loc: `${SITE_BASE}/about`, lastmod: latestDate, priority: '0.5', changefreq: 'monthly' },
    { loc: `${SITE_BASE}/privacy`, lastmod: latestDate, priority: '0.4', changefreq: 'monthly' },
    { loc: `${SITE_BASE}/terms`, lastmod: latestDate, priority: '0.4', changefreq: 'monthly' }
  ];
  const programUrls = [];
  if (Array.isArray(programs) && programs.length > 0) {
    programUrls.push({ loc: `${SITE_BASE}/programs/`, lastmod: latestDate, priority: '0.9', changefreq: 'weekly' });
    for (const prog of programs) {
      if (prog && prog.slug) {
        programUrls.push({
          loc: `${SITE_BASE}/programs/${prog.slug}`,
          lastmod: latestDate,
          priority: '0.8',
          changefreq: 'weekly'
        });
      }
    }
    if (shsCatalog && shsCatalog.slug) {
      programUrls.push({
        loc: `${SITE_BASE}/programs/${shsCatalog.slug}`,
        lastmod: latestDate,
        priority: '0.8',
        changefreq: 'weekly'
      });
    }
  }
  const courseUrls = courses.map((c) => ({
    loc: `${SITE_BASE}${c.canonicalPath}`,
    lastmod: c.updatedDate || latestDate,
    priority: '0.8',
    changefreq: 'daily'
  }));
  if (uncategorized) {
    const uncatLastmod = uncategorized.updatedDate || latestDate;
    const totalUncatPages = Math.max(1, Math.ceil(uncategorized.questions.length / UNCATEGORIZED_PAGE_SIZE));
    courseUrls.push({
      loc: `${SITE_BASE}${uncategorized.canonicalPath}`,
      lastmod: uncatLastmod,
      priority: '0.7',
      changefreq: 'daily'
    });
    for (let p = 2; p <= totalUncatPages; p += 1) {
      courseUrls.push({
        loc: `${SITE_BASE}${uncategorized.canonicalPath}/page/${p}`,
        lastmod: uncatLastmod,
        priority: '0.6',
        changefreq: 'weekly'
      });
    }
  }
  const all = [...staticUrls, ...programUrls, ...courseUrls];
  const items = all.map((entry) => `  <url>
    <loc>${escapeHtml(entry.loc)}</loc>
    <lastmod>${escapeHtml(entry.lastmod || latestDate)}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${items}
</urlset>
`;
}

function buildRedirects(courses, prunedVersions = ['0.1.4', '0.1.5', '0.1.6', '0.1.7', '0.1.8', '0.1.9', '0.1.10', '0.1.11'], uncategorized = null) {
  const lines = [
    '# Permanent 301 redirects from code-only course URLs to descriptive SEO slugs'
  ];
  for (const c of courses) {
    const codeSlug = slugify(c.code);
    const oldPath = `/courses/${c.dept.slug}/${codeSlug}`;
    if (oldPath !== c.canonicalPath) {
      lines.push(`${oldPath} ${c.canonicalPath} 301`);
    }
  }
  if (uncategorized) {
    lines.push('/courses/uncategorized /courses/other/uncategorized 301');
    lines.push('/courses/other/uncategorized/page/1 /courses/other/uncategorized 301');
  }
  lines.push('/requests /community#requests 301');
  lines.push('');
  lines.push('# Historical pruned release ZIP fallbacks (redirect to GitHub Releases)');
  for (const ver of prunedVersions) {
    lines.push(`/downloads/amaes-toolkit-chrome-v${ver}.zip https://github.com/Study-Tool/amaes/releases/tag/v${ver} 302`);
    lines.push(`/downloads/amaes-toolkit-firefox-v${ver}.zip https://github.com/Study-Tool/amaes/releases/tag/v${ver} 302`);
  }
  return `${lines.join('\n')}\n`;
}

export function generateCoursePages({
  dataDir = DEFAULT_DATA_DIR,
  portalDir = PORTAL_DIR,
  assets = { siteCss: 'site.css', siteJs: 'site.js', coursesJs: 'courses.js' },
  latestVersion = '0.1.12',
  loadedData = null,
  uncategorizedData = undefined,
  aliasesPath = undefined,
  programsPath = undefined,
  shsCatalogPath = undefined,
  subjectViewsMap = {},
  footerTemplate = null
} = {}) {
  const coursesDir = path.join(portalDir, 'courses');
  const programsDir = path.join(portalDir, 'programs');
  const sitemapPath = path.join(portalDir, 'sitemap.xml');
  const redirectsPath = path.join(portalDir, '_redirects');

  const resolvedFooterTemplate = footerTemplate
    || (fs.existsSync(path.join(portalDir, 'partials', 'footer.html'))
      ? fs.readFileSync(path.join(portalDir, 'partials', 'footer.html'), 'utf8')
      : null);

  const data = loadedData || loadCoursesFromDataDir(dataDir, { aliasesPath });
  const { courses, totalVerified, totalQuestions } = data;
  const uncategorized = uncategorizedData !== undefined
    ? uncategorizedData
    : loadUncategorizedFromDataDir(dataDir);

  fs.rmSync(coursesDir, { recursive: true, force: true });
  fs.mkdirSync(coursesDir, { recursive: true });

  for (const course of courses) {
    const deptDir = path.join(coursesDir, course.dept.slug);
    fs.mkdirSync(deptDir, { recursive: true });
    fs.writeFileSync(
      path.join(deptDir, `${course.slug}.html`),
      renderCoursePage(course, assets, latestVersion, resolvedFooterTemplate),
      'utf8'
    );
  }

  if (uncategorized) {
    const otherDir = path.join(coursesDir, uncategorized.dept.slug);
    fs.mkdirSync(otherDir, { recursive: true });
    const totalUncatPages = Math.max(1, Math.ceil(uncategorized.questions.length / UNCATEGORIZED_PAGE_SIZE));
    fs.writeFileSync(
      path.join(otherDir, `${uncategorized.slug}.html`),
      renderPaginatedUncategorizedPage(uncategorized, assets, latestVersion, UNCATEGORIZED_PAGE_SIZE, 1, resolvedFooterTemplate),
      'utf8'
    );
    if (totalUncatPages > 1) {
      const pageDir = path.join(otherDir, uncategorized.slug, 'page');
      fs.mkdirSync(pageDir, { recursive: true });
      for (let p = 2; p <= totalUncatPages; p += 1) {
        fs.writeFileSync(
          path.join(pageDir, `${p}.html`),
          renderPaginatedUncategorizedPage(uncategorized, assets, latestVersion, UNCATEGORIZED_PAGE_SIZE, p, resolvedFooterTemplate),
          'utf8'
        );
      }
    }
  }

  fs.writeFileSync(
    path.join(coursesDir, 'index.html'),
    renderCoursesIndex(
      courses,
      totalVerified,
      totalQuestions,
      assets,
      latestVersion,
      uncategorized,
      subjectViewsMap,
      resolvedFooterTemplate
    ),
    'utf8'
  );

  const resolvedProgramsPath = programsPath !== undefined
    ? programsPath
    : path.join(portalDir, 'data', 'programs.json');
  const resolvedShsPath = shsCatalogPath !== undefined
    ? shsCatalogPath
    : path.join(portalDir, 'data', 'shs-catalog.json');
  const programs = loadProgramsConfig(resolvedProgramsPath);
  const shsCatalog = loadShsCatalog(resolvedShsPath);
  if (programs.length > 0) {
    fs.rmSync(programsDir, { recursive: true, force: true });
    fs.mkdirSync(programsDir, { recursive: true });
    const programsWithStats = programs.map((program) => {
      const matched = courses.filter((c) => matchesProgram(c.code, program));
      const progVerified = matched.reduce((sum, c) => sum + c.verifiedCount, 0);
      const progTotal = matched.reduce((sum, c) => sum + c.questions.length, 0);
      fs.writeFileSync(
        path.join(programsDir, `${program.slug}.html`),
        renderProgramDetail(
          program,
          matched,
          assets,
          latestVersion,
          subjectViewsMap,
          resolvedFooterTemplate
        ),
        'utf8'
      );
      return {
        program,
        courses: matched,
        verifiedCount: progVerified,
        totalEntries: progTotal
      };
    });
    if (shsCatalog && shsCatalog.slug) {
      fs.writeFileSync(
        path.join(programsDir, `${shsCatalog.slug}.html`),
        renderShsHubPage(shsCatalog, assets, latestVersion, resolvedFooterTemplate),
        'utf8'
      );
    }
    fs.writeFileSync(
      path.join(programsDir, 'index.html'),
      renderProgramsIndex(
        programsWithStats,
        courses.length,
        totalVerified,
        assets,
        latestVersion,
        resolvedFooterTemplate,
        shsCatalog
      ),
      'utf8'
    );
  }

  fs.writeFileSync(sitemapPath, buildSitemap(courses, uncategorized, programs, shsCatalog), 'utf8');
  fs.writeFileSync(redirectsPath, buildRedirects(courses, undefined, uncategorized), 'utf8');

  return { ...data, uncategorized, programs, shsCatalog };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const pkgPath = path.join(ROOT_DIR, 'extension', 'package.json');
  const latestVersion = fs.existsSync(pkgPath)
    ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || '0.1.12'
    : '0.1.12';
  const { courses, totalVerified, totalQuestions } = generateCoursePages({ latestVersion });
  console.log(`Generated ${courses.length} course pages (${totalVerified.toLocaleString()} verified / ${totalQuestions.toLocaleString()} total entries), sitemap.xml, and _redirects.`);
}
