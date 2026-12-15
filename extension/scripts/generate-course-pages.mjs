#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PORTAL_DIR = path.join(ROOT_DIR, 'portal');
const DATA_DIR = process.env.DATABASE_DATA_DIR
  ? path.resolve(process.env.DATABASE_DATA_DIR)
  : path.join(ROOT_DIR, 'database', 'data');
const COURSES_DIR = path.join(PORTAL_DIR, 'courses');
const SITEMAP_PATH = path.join(PORTAL_DIR, 'sitemap.xml');
const REDIRECTS_PATH = path.join(PORTAL_DIR, '_redirects');
const SITE_BASE = 'https://study-tool-amaes.pages.dev';
const FALLBACK_DATE = '2026-12-15';

// Official AMAOEd / AMAES subject titles used when a course JSON only stores the code.
const COURSE_TITLE_MAP = {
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

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

function classifyDept(code) {
  const upper = String(code || '').toUpperCase();
  if (/^ITE?/.test(upper)) return { slug: 'it', label: 'IT / ITE' };
  if (/^(CS|COMP)/.test(upper)) return { slug: 'cs', label: 'CS / COMP' };
  if (/^(GE|FILI|ETHNS)/.test(upper)) return { slug: 'ge', label: 'General Ed' };
  if (/^(MATH|NSCI)/.test(upper)) return { slug: 'math', label: 'Math & Science' };
  return { slug: 'other', label: 'PE / NSTP / Other' };
}

function getAnswerText(q) {
  if (!q || typeof q !== 'object') return '';
  if (typeof q.answer === 'string' && q.answer.trim()) return q.answer.trim();
  if (Array.isArray(q.answers) && q.answers.length > 0) {
    return q.answers.map((a) => String(a || '').trim()).filter(Boolean).join(' | ');
  }
  return '';
}

function dedupeChoices(rawChoices) {
  if (!Array.isArray(rawChoices) || rawChoices.length === 0) return [];
  const seen = new Set();
  const out = [];
  for (const raw of rawChoices) {
    const clean = String(raw || '').replace(/^[a-e]\.\s+/i, '').trim();
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out.slice(0, 6);
}

function buildCourseSlug(code, title) {
  const codeSlug = slugify(code);
  const titleSlug = slugify(title);
  if (!titleSlug || titleSlug === codeSlug) return codeSlug;
  if (titleSlug.endsWith(`-${codeSlug}`) || titleSlug === codeSlug) return titleSlug;
  return `${titleSlug}-${codeSlug}`;
}

function themeInitScript() {
  return `<script>(function(){try{if(localStorage.getItem('amaes_portal_theme')==='light')document.documentElement.setAttribute('data-theme','light');}catch(_){}}());</script>`;
}

function renderCoursePage(course) {
  const displayTitle = course.title !== course.code
    ? `${course.code} — ${course.title}`
    : `${course.code} Moodle Course Answers`;
  const pageTitle = `${displayTitle} | AMAES Toolkit`;
  const canonicalUrl = `${SITE_BASE}${course.canonicalPath}`;
  const verifiedLabel = course.verifiedCount > 0
    ? `${course.verifiedCount.toLocaleString()} verified answers`
    : `${course.questions.length.toLocaleString()} study guide entries`;
  const metaDesc = `Browse and search ${verifiedLabel} for ${displayTitle} (AMAOEd / semestral.amaes.com Moodle). Free, anonymous study archive powered by AMAES Toolkit.`;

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
      {
        '@type': 'WebPage',
        url: canonicalUrl,
        name: pageTitle,
        description: metaDesc,
        isPartOf: { '@id': `${SITE_BASE}/#website` }
      }
    ]
  }, null, 2);

  const qaCardsHtml = course.questions.map((q, index) => {
    const qText = escapeHtml(q.question);
    const ansText = escapeHtml(q.answer);
    const badgeClass = q.verified ? 'qa-badge is-verified' : 'qa-badge';
    const badgeLabel = q.verified ? 'Verified' : 'Study Guide';

    let choicesHtml = '';
    if (q.choices.length > 1) {
      const choicePills = q.choices.map((ch) => {
        const isCorrect = ch.toLowerCase() === q.answer.toLowerCase();
        return `<span class="qa-choice${isCorrect ? ' is-correct' : ''}">${escapeHtml(ch)}</span>`;
      }).join('');
      choicesHtml = `<details class="qa-choices-details"><summary>Show choices (${q.choices.length})</summary><div class="qa-choices">${choicePills}</div></details>`;
    }

    return `<article class="qa-card">
      <div class="qa-card-top">
        <span class="qa-num">#${index + 1}</span>
        <div class="qa-badges"><span class="${badgeClass}">${badgeLabel}</span></div>
      </div>
      <div class="qa-question">${qText}</div>
      <div class="qa-answer-row">
        <div class="qa-answer-text"><span class="qa-answer-label">Answer</span><strong>${ansText}</strong></div>
        <button type="button" class="qa-copy-btn" data-copy="${ansText}">Copy</button>
      </div>
      ${choicesHtml}
    </article>`;
  }).join('\n');

  const updatedText = course.updatedDate ? ` · Updated ${escapeHtml(course.updatedDate)}` : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(metaDesc)}">
  <meta name="keywords" content="${escapeHtml(`${course.code}, ${course.title}, ${course.code} answers, AMAOEd ${course.code}, AMAES Toolkit, semestral.amaes.com`)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="AMAES Toolkit">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(metaDesc)}">
  <meta property="og:image" content="${SITE_BASE}/assets/amaes-toolkit-logo.png">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}">
  <link rel="icon" type="image/png" href="../../assets/amaes-toolkit-logo.png">
  ${themeInitScript()}
  <link rel="stylesheet" href="../../site.css">
  <script type="application/ld+json">
${jsonLd}
  </script>
</head>
<body>
  <header class="topbar">
    <a class="brand" href="/" data-local-href="../../index.html"><img src="../../assets/amaes-toolkit-logo.png" alt="" aria-hidden="true"><span><strong>AMAES</strong> Toolkit</span></a>
    <nav class="top-links" aria-label="Site links">
      <a class="github-link" href="/" data-local-href="../../index.html">Home</a>
      <a class="github-link nav-cta" href="/install" data-local-href="../../install.html">Install</a>
      <a class="github-link active" href="/courses/" data-local-href="../index.html">Courses</a>
      <a class="github-link" href="/#terms" data-local-href="../../index.html#terms">Disclaimer</a>
      <a class="github-link" href="https://github.com/Study-Tool/database" target="_blank" rel="noreferrer">Database</a>
      <button class="theme-toggle-btn" type="button" data-theme-toggle>Light Mode</button>
    </nav>
  </header>

  <main>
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
          <p class="course-meta-line">${escapeHtml(verifiedLabel)}${updatedText} · AMAOEd / semestral.amaes.com</p>
        </div>
        <div class="course-banner-actions">
          <a class="button outline compact-btn" href="/courses/" data-local-href="../index.html">All Courses</a>
          <button type="button" class="button outline compact-btn" id="copyPageLinkBtn">Copy Link</button>
        </div>
      </div>

      <aside class="always-disclaimer" aria-label="Important Disclaimer">
        <div class="always-disclaimer-head">
          <span class="disclaimer-pill">IMPORTANT DISCLAIMER</span>
          <a href="/#terms" data-local-href="../../index.html#terms">Full Terms</a>
        </div>
        <p>
          <strong>Unofficial, independent study archive.</strong> Not affiliated with, endorsed by, or operated by AMA Education System (AMAES), ACLC, or Moodle. Use strictly for self-paced study where permitted by your institution.
        </p>
      </aside>

      <div class="extension-upsell">
        <p><strong>Want these answers highlighted automatically inside Moodle?</strong> Install the free AMAES Toolkit extension in 60 seconds.</p>
        <a class="button primary compact-btn" href="/install" data-local-href="../../install.html">Install Extension</a>
      </div>
    </section>

    <div class="sticky-qa-search">
      <div class="sticky-qa-inner">
        <div class="big-search-wrap">
          <input id="courseQaSearch" type="search" placeholder="Search any question or answer in ${escapeHtml(course.code)}..." autocomplete="off" aria-label="Search questions in ${escapeHtml(course.code)}">
          <button id="clearSearchBtn" type="button" class="search-clear-btn" hidden>Clear</button>
        </div>
        <span id="qaMatchCount" class="qa-match-count">${course.questions.length.toLocaleString()} questions</span>
      </div>
    </div>

    <section class="qa-list" id="qaList" aria-label="${escapeHtml(course.code)} questions and answers">
      ${qaCardsHtml}
    </section>

    <div id="qaLoadMoreWrap" class="qa-load-more-wrap" hidden>
      <span id="qaLoadMoreInfo" class="qa-load-more-info"></span>
      <div class="qa-load-more-actions">
        <button type="button" id="qaLoadMoreBtn" class="button outline compact-btn">Show 100 more</button>
        <button type="button" id="qaShowAllBtn" class="button outline compact-btn">Show all</button>
      </div>
    </div>

    <div id="noMatchState" class="empty-state" hidden>No questions matched your search. Try fewer keywords.</div>
  </main>

  <button type="button" id="backToTopBtn" class="back-to-top-btn" hidden>Back to top</button>

  <footer>
    <span>AMAES Toolkit · PolyForm Noncommercial 1.0.0 · No personal tracking</span>
    <span class="footer-links">· <a href="/" data-local-href="../../index.html">Home</a> · <a href="/courses/" data-local-href="../index.html">All Courses</a> · <a href="/install" data-local-href="../../install.html">Install</a> · <a href="/#terms" data-local-href="../../index.html#terms">Terms &amp; Disclaimer</a> · <a href="https://github.com/Study-Tool/database/blob/main/data/${encodeURIComponent(course.code)}.json" target="_blank" rel="noreferrer">Source JSON</a></span>
  </footer>

  <script>
    (function () {
      'use strict';
      const THEME_KEY = 'amaes_portal_theme';
      function applyTheme(theme) {
        const resolved = theme === 'light' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', resolved);
        document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
          btn.textContent = resolved === 'light' ? 'Dark Mode' : 'Light Mode';
          btn.setAttribute('aria-pressed', resolved === 'light' ? 'true' : 'false');
        });
      }
      let saved = 'dark';
      try { saved = localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'; } catch (_) {}
      applyTheme(saved);
      document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
          try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
          applyTheme(next);
        });
      });

      if (window.location.protocol === 'file:') {
        document.querySelectorAll('a[data-local-href]').forEach(function (a) {
          a.setAttribute('href', a.getAttribute('data-local-href'));
        });
      }

      const searchInput = document.getElementById('courseQaSearch');
      const clearBtn = document.getElementById('clearSearchBtn');
      const countEl = document.getElementById('qaMatchCount');
      const noMatch = document.getElementById('noMatchState');
      const loadMoreWrap = document.getElementById('qaLoadMoreWrap');
      const loadMoreInfo = document.getElementById('qaLoadMoreInfo');
      const loadMoreBtn = document.getElementById('qaLoadMoreBtn');
      const showAllBtn = document.getElementById('qaShowAllBtn');
      const cards = Array.from(document.querySelectorAll('#qaList .qa-card'));
      const total = cards.length;
      const PAGE_SIZE = 100;
      let searchIndex = null;
      let visibleLimit = PAGE_SIZE;
      let debounceTimer = null;

      function ensureSearchIndex() {
        if (searchIndex) return searchIndex;
        searchIndex = new Array(total);
        for (let i = 0; i < total; i += 1) {
          const qEl = cards[i].querySelector('.qa-question');
          const aEl = cards[i].querySelector('.qa-answer-text');
          const text = ((qEl ? qEl.textContent : '') + ' ' + (aEl ? aEl.textContent : '')).toLowerCase();
          searchIndex[i] = text;
        }
        return searchIndex;
      }

      function applyFilter(resetLimit) {
        if (resetLimit) visibleLimit = PAGE_SIZE;
        const q = searchInput.value.trim().toLowerCase();
        clearBtn.hidden = !q;
        const idx = q ? ensureSearchIndex() : null;
        let matched = 0;
        let rendered = 0;
        for (let i = 0; i < total; i += 1) {
          const hit = !q || idx[i].indexOf(q) !== -1;
          if (hit) {
            matched += 1;
            const show = rendered < visibleLimit;
            cards[i].hidden = !show;
            if (show) rendered += 1;
          } else {
            cards[i].hidden = true;
          }
        }
        countEl.textContent = q
          ? matched.toLocaleString() + ' of ' + total.toLocaleString() + ' matches'
          : total.toLocaleString() + ' questions';
        noMatch.hidden = matched > 0;
        const remaining = matched - rendered;
        if (remaining > 0) {
          loadMoreWrap.hidden = false;
          loadMoreInfo.textContent = 'Showing ' + rendered.toLocaleString() + ' of ' + matched.toLocaleString() + (q ? ' matching questions' : ' questions');
          loadMoreBtn.textContent = 'Show ' + Math.min(PAGE_SIZE, remaining).toLocaleString() + ' more';
          showAllBtn.textContent = 'Show all (' + matched.toLocaleString() + ')';
        } else {
          loadMoreWrap.hidden = true;
        }
      }

      searchInput.addEventListener('input', function () {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(function () { applyFilter(true); }, 120);
      });
      clearBtn.addEventListener('click', function () {
        clearTimeout(debounceTimer);
        searchInput.value = '';
        applyFilter(true);
        searchInput.focus();
      });
      loadMoreBtn.addEventListener('click', function () {
        visibleLimit += PAGE_SIZE;
        applyFilter(false);
      });
      showAllBtn.addEventListener('click', function () {
        visibleLimit = total;
        applyFilter(false);
      });

      const initialQuery = new URLSearchParams(window.location.search).get('q');
      if (initialQuery) {
        searchInput.value = initialQuery;
      }
      applyFilter(true);

      document.getElementById('qaList').addEventListener('click', function (e) {
        const btn = e.target.closest('.qa-copy-btn');
        if (!btn) return;
        const text = btn.getAttribute('data-copy') || '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            btn.textContent = 'Copied';
            setTimeout(function () { btn.textContent = 'Copy'; }, 1400);
          }).catch(function () {});
        }
      });

      const copyPageBtn = document.getElementById('copyPageLinkBtn');
      if (copyPageBtn) {
        copyPageBtn.addEventListener('click', function () {
          const shareUrl = '${canonicalUrl}';
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(shareUrl).then(function () {
              copyPageBtn.textContent = 'Link Copied';
              setTimeout(function () { copyPageBtn.textContent = 'Copy Link'; }, 1500);
            }).catch(function () {});
          }
        });
      }

      const topBtn = document.getElementById('backToTopBtn');
      window.addEventListener('scroll', function () {
        topBtn.hidden = window.scrollY < 420;
      }, { passive: true });
      topBtn.addEventListener('click', function () {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }());
  </script>
</body>
</html>
`;
}

function renderCoursesIndex(courses, totalVerified, totalQuestions) {
  const canonicalUrl = `${SITE_BASE}/courses/`;
  const pageTitle = 'AMAOEd & AMAES Moodle Courses — Verified Answer Directory | AMAES Toolkit';
  const metaDesc = `Browse ${courses.length} AMAOEd and AMAES Moodle courses with ${totalVerified.toLocaleString()} verified answers (${totalQuestions.toLocaleString()} total entries). Free, searchable study directory powered by AMAES Toolkit.`;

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

  const cardsHtml = courses.map((course) => {
    const label = course.title !== course.code ? course.title : 'Verified Moodle Course Bank';
    const badge = course.verifiedCount > 0
      ? `${course.verifiedCount.toLocaleString()} verified`
      : `${course.questions.length.toLocaleString()} study guide`;
    const searchBlob = escapeHtml(`${course.code} ${course.title} ${course.dept.label}`.toLowerCase());
    return `<a class="course-card" href="${escapeHtml(course.canonicalPath)}" data-local-href="${escapeHtml(course.relativeFromCoursesIndex)}" data-dept="${escapeHtml(course.dept.slug)}" data-search="${searchBlob}">
      <div class="course-card-top">
        <span class="course-code-tag">${escapeHtml(course.code)}</span>
        <span class="course-count-pill">${escapeHtml(badge)}</span>
      </div>
      <p class="course-card-title">${escapeHtml(label)}</p>
      <div class="course-card-foot">${escapeHtml(course.dept.label)} · Open answers</div>
    </a>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(metaDesc)}">
  <meta name="keywords" content="AMAOEd courses, AMAES Moodle answers, IT6205A, CS6204, ITE6200, GE6101, AMAES answer bank, AMAES Toolkit">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${canonicalUrl}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="AMAES Toolkit">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(metaDesc)}">
  <meta property="og:image" content="${SITE_BASE}/assets/amaes-toolkit-logo.png">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}">
  <link rel="icon" type="image/png" href="../assets/amaes-toolkit-logo.png">
  ${themeInitScript()}
  <link rel="stylesheet" href="../site.css">
  <script type="application/ld+json">
${jsonLd}
  </script>
</head>
<body>
  <header class="topbar">
    <a class="brand" href="/" data-local-href="../index.html"><img src="../assets/amaes-toolkit-logo.png" alt="" aria-hidden="true"><span><strong>AMAES</strong> Toolkit</span></a>
    <nav class="top-links" aria-label="Site links">
      <a class="github-link" href="/" data-local-href="../index.html">Home</a>
      <a class="github-link nav-cta" href="/install" data-local-href="../install.html">Install</a>
      <a class="github-link active" href="/courses/" data-local-href="index.html" aria-current="page">Courses</a>
      <a class="github-link" href="/#terms" data-local-href="../index.html#terms">Disclaimer</a>
      <a class="github-link" href="https://github.com/Study-Tool/database" target="_blank" rel="noreferrer">Database</a>
      <button class="theme-toggle-btn" type="button" data-theme-toggle>Light Mode</button>
    </nav>
  </header>

  <main>
    <section class="courses-hero">
      <div class="eyebrow">Free Study Directory · ${courses.length} Courses · ${totalVerified.toLocaleString()} Verified Answers</div>
      <h1>Browse AMAOEd &amp; AMAES Courses</h1>
      <p>Search by subject code or course name and click any card to view and search answers—no login or install required. Want automatic highlighting inside Moodle? <a class="inline-text-link" href="/install" data-local-href="../install.html">Install the browser extension</a>.</p>

      <aside class="always-disclaimer" aria-label="Important Disclaimer">
        <div class="always-disclaimer-head">
          <span class="disclaimer-pill">IMPORTANT DISCLAIMER</span>
          <a href="/#terms" data-local-href="../index.html#terms">Full Terms</a>
        </div>
        <p>
          <strong>Unofficial, independent study archive.</strong> Not affiliated with, endorsed by, or operated by AMA Education System (AMAES), ACLC, or Moodle. Use strictly where permitted by your institution.
        </p>
      </aside>

      <div class="big-search-wrap">
        <input id="dirSearchInput" type="search" placeholder="Search courses by code or title (e.g. IT6205A, Information Assurance, CS6204, Calculus)..." autocomplete="off" aria-label="Search courses">
        <button id="dirClearBtn" type="button" class="search-clear-btn" hidden>Clear</button>
      </div>

      <div class="dept-tabs" id="dirDeptTabs" role="tablist" aria-label="Filter courses by department">
        <button type="button" class="dept-tab active" data-dept="all">All (${courses.length})</button>
        <button type="button" class="dept-tab" data-dept="it">IT / ITE</button>
        <button type="button" class="dept-tab" data-dept="cs">CS / COMP</button>
        <button type="button" class="dept-tab" data-dept="ge">General Ed</button>
        <button type="button" class="dept-tab" data-dept="math">Math &amp; Science</button>
        <button type="button" class="dept-tab" data-dept="other">PE / NSTP / Other</button>
      </div>
    </section>

    <section class="course-card-grid" id="courseCardGrid" aria-label="Course directory">
      ${cardsHtml}
    </section>

    <div id="dirEmptyState" class="empty-state" hidden>No courses matched your search. Try another subject code or switch department filter to All.</div>
  </main>

  <footer>
    <span>AMAES Toolkit · PolyForm Noncommercial 1.0.0 · No personal tracking</span>
    <span class="footer-links">· <a href="/" data-local-href="../index.html">Home</a> · <a href="/install" data-local-href="../install.html">Install</a> · <a href="/dashboard" data-local-href="../dashboard.html">Live Lookup &amp; Status</a> · <a href="/#terms" data-local-href="../index.html#terms">Terms &amp; Disclaimer</a> · <a href="https://github.com/Study-Tool/database" target="_blank" rel="noreferrer">Database Repo</a></span>
  </footer>

  <script>
    (function () {
      'use strict';
      const THEME_KEY = 'amaes_portal_theme';
      function applyTheme(theme) {
        const resolved = theme === 'light' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', resolved);
        document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
          btn.textContent = resolved === 'light' ? 'Dark Mode' : 'Light Mode';
          btn.setAttribute('aria-pressed', resolved === 'light' ? 'true' : 'false');
        });
      }
      let saved = 'dark';
      try { saved = localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'; } catch (_) {}
      applyTheme(saved);
      document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
          try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
          applyTheme(next);
        });
      });

      if (window.location.protocol === 'file:') {
        document.querySelectorAll('a[data-local-href]').forEach(function (a) {
          a.setAttribute('href', a.getAttribute('data-local-href'));
        });
      }

      const searchInput = document.getElementById('dirSearchInput');
      const clearBtn = document.getElementById('dirClearBtn');
      const emptyEl = document.getElementById('dirEmptyState');
      const cards = Array.from(document.querySelectorAll('#courseCardGrid .course-card'));
      let activeDept = 'all';

      function filterCourses() {
        const q = searchInput.value.trim().toLowerCase();
        clearBtn.hidden = !q;
        let shown = 0;
        for (let i = 0; i < cards.length; i += 1) {
          const card = cards[i];
          const deptMatch = activeDept === 'all' || card.getAttribute('data-dept') === activeDept;
          const textMatch = !q || (card.getAttribute('data-search') || '').indexOf(q) !== -1;
          const visible = deptMatch && textMatch;
          card.hidden = !visible;
          if (visible) shown += 1;
        }
        emptyEl.hidden = shown > 0;
      }

      searchInput.addEventListener('input', filterCourses);
      clearBtn.addEventListener('click', function () {
        searchInput.value = '';
        filterCourses();
        searchInput.focus();
      });

      document.getElementById('dirDeptTabs').addEventListener('click', function (e) {
        const tab = e.target.closest('.dept-tab');
        if (!tab) return;
        activeDept = tab.getAttribute('data-dept') || 'all';
        document.querySelectorAll('#dirDeptTabs .dept-tab').forEach(function (t) {
          t.classList.toggle('active', t === tab);
        });
        filterCourses();
      });
    }());
  </script>
</body>
</html>
`;
}

function buildSitemap(courses) {
  const dated = courses.map((c) => c.updatedDate).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const latestDate = dated.length > 0 ? dated[dated.length - 1] : FALLBACK_DATE;
  const staticUrls = [
    { loc: `${SITE_BASE}/`, lastmod: latestDate, priority: '1.0', changefreq: 'weekly' },
    { loc: `${SITE_BASE}/install`, lastmod: latestDate, priority: '0.9', changefreq: 'weekly' },
    { loc: `${SITE_BASE}/courses/`, lastmod: latestDate, priority: '0.9', changefreq: 'daily' },
    { loc: `${SITE_BASE}/dashboard`, lastmod: latestDate, priority: '0.7', changefreq: 'weekly' }
  ];
  const courseUrls = courses.map((c) => ({
    loc: `${SITE_BASE}${c.canonicalPath}`,
    lastmod: c.updatedDate || latestDate,
    priority: '0.8',
    changefreq: 'daily'
  }));
  const all = [...staticUrls, ...courseUrls];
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

function buildRedirects(courses) {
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
  return `${lines.join('\n')}\n`;
}

function main() {
  if (!fs.existsSync(DATA_DIR)) {
    throw new Error(`Database data directory not found: ${DATA_DIR}`);
  }

  fs.rmSync(COURSES_DIR, { recursive: true, force: true });
  fs.mkdirSync(COURSES_DIR, { recursive: true });

  const files = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json')).sort();
  const courses = [];
  let totalVerified = 0;
  let totalQuestions = 0;

  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
    if (raw.answerSharingDisabled) continue;

    const code = String(raw.subjectCode || path.basename(file, '.json')).trim().toUpperCase();
    const rawName = String(raw.subjectName || '').trim();
    const title = (rawName && rawName.toUpperCase() !== code)
      ? rawName
      : (COURSE_TITLE_MAP[code] || code);
    const dept = classifyDept(code);
    const slug = buildCourseSlug(code, title);
    const updatedDate = raw.updatedAt ? String(raw.updatedAt).slice(0, 10) : '';

    const rawQuestions = Array.isArray(raw.questions) ? raw.questions : [];
    const seenQ = new Set();
    const questions = [];
    let verifiedCount = 0;

    for (const q of rawQuestions) {
      const qText = String(q && q.question ? q.question : '').trim();
      const ansText = getAnswerText(q);
      if (!qText || !ansText) continue;
      const dedupeKey = qText.toLowerCase().replace(/\s+/g, ' ');
      if (seenQ.has(dedupeKey)) continue;
      seenQ.add(dedupeKey);
      const isVerified = q.verified !== false;
      if (isVerified) verifiedCount += 1;
      questions.push({
        question: qText,
        answer: ansText,
        verified: isVerified,
        choices: dedupeChoices(q.choices)
      });
    }

    if (questions.length === 0) continue;

    // Sort verified questions first, then alphabetical for deterministic output
    questions.sort((a, b) => {
      if (a.verified !== b.verified) return a.verified ? -1 : 1;
      return a.question.localeCompare(b.question);
    });

    const deptDir = path.join(COURSES_DIR, dept.slug);
    fs.mkdirSync(deptDir, { recursive: true });

    const course = {
      code,
      title,
      dept,
      slug,
      updatedDate,
      verifiedCount,
      questions,
      canonicalPath: `/courses/${dept.slug}/${slug}`,
      relativeFromCoursesIndex: `${dept.slug}/${slug}.html`
    };

    fs.writeFileSync(path.join(deptDir, `${slug}.html`), renderCoursePage(course), 'utf8');
    courses.push(course);
    totalVerified += verifiedCount;
    totalQuestions += questions.length;
  }

  fs.writeFileSync(
    path.join(COURSES_DIR, 'index.html'),
    renderCoursesIndex(courses, totalVerified, totalQuestions),
    'utf8'
  );
  fs.writeFileSync(SITEMAP_PATH, buildSitemap(courses), 'utf8');
  fs.writeFileSync(REDIRECTS_PATH, buildRedirects(courses), 'utf8');

  console.log(`Generated ${courses.length} course pages (${totalVerified.toLocaleString()} verified / ${totalQuestions.toLocaleString()} total questions), sitemap.xml, and _redirects.`);
}

main();
