import { afterEach, describe, expect, it } from 'vitest';
import { execFile, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import vm from 'node:vm';
import { generateCoursePages, loadCoursesFromDataDir } from '../scripts/generate-course-pages.mjs';

const execFileAsync = promisify(execFile);

const EXTENSION_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(EXTENSION_DIR, '..');
const PORTAL_DIR = path.join(REPO_ROOT, 'portal');
const BUILD_PORTAL_SCRIPT = path.join(EXTENSION_DIR, 'scripts', 'build-portal.mjs');
const SYNC_STATS_SCRIPT = path.join(EXTENSION_DIR, 'scripts', 'sync-portal-stats.mjs');
const QR_SVG_FIXTURE_PATH = path.join(REPO_ROOT, 'portal', 'assets', 'amaes-toolkit-qr.svg');
const GENERIC_EMOJI_RE = /[\u{2600}-\u{27BF}\u{1F300}-\u{1FAFF}]/u;

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

interface FixtureDataResult {
  dataDir: string;
  expectedSha: Record<string, string>;
}

function createDualSourceDataFixture(baseDir: string): FixtureDataResult {
  const dataDir = path.join(baseDir, 'data');
  const sgDir = path.join(dataDir, 'study-guides');
  const verifiedDir = path.join(dataDir, 'verified');
  const communityDir = path.join(dataDir, 'community');
  const archiveDir = path.join(dataDir, 'archive');

  for (const dir of [sgDir, verifiedDir, communityDir, archiveDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // Non-discoverable tier folders must never appear in courses or sitemap.
  fs.writeFileSync(
    path.join(verifiedDir, 'IGNORE1.json'),
    JSON.stringify({ subjectCode: 'IGNORE1', questions: [{ question: 'Q1?', answer: 'A1' }] })
  );
  fs.writeFileSync(
    path.join(communityDir, 'IGNORE2.json'),
    JSON.stringify({ subjectCode: 'IGNORE2', questions: [{ question: 'Q2?', answer: 'A2' }] })
  );
  fs.writeFileSync(
    path.join(archiveDir, 'IGNORE3.json'),
    JSON.stringify({ subjectCode: 'IGNORE3', questions: [{ question: 'Q3?', answer: 'A3' }] })
  );

  // 1. Dual-source course (CS6205): verified + unverified + anomaly_demoted + wrongAnswers exclusions + title preference.
  const rootCs6205 = Buffer.from(
    JSON.stringify(
      {
        subjectCode: 'CS6205',
        subjectName: 'CS6205',
        updatedAt: '2026-12-10T01:00:00Z',
        questions: [
          { question: 'Verified   question?', answer: 'Alpha', verified: true },
          { question: 'Root unverified question?', answer: 'Beta', verified: false },
          {
            question: 'Demoted question?',
            answer: '',
            verified: false,
            source: 'anomaly_demoted',
            wrongAnswers: ['BadDemoted'],
          },
          {
            question: 'Eliminated wrong answer question?',
            answer: '',
            verified: false,
            source: 'moodle_review_elimination',
            wrongAnswers: ['Proven   Wrong'],
          },
          {
            question: 'Eliminated allows unseen answer?',
            answer: '',
            verified: false,
            source: 'moodle_review_elimination',
            wrongAnswers: ['WrongOne'],
          },
          {
            question: 'Broken key with prefixed and Unicode hyphen choices?',
            answer: '',
            verified: false,
            source: 'moodle_review_elimination',
            choices: [
              'a. Non\u2011blocking',
              'b. Read\u2013only',
              'c. Sub\u2212set',
              'non-blocking',
            ],
            wrongAnswers: ['non-blocking', 'b. read-only', 'sub-set'],
          },
          {
            question: 'Ten-choice unanswered capping test?',
            answer: '',
            verified: false,
            source: 'moodle_review_elimination',
            choices: [
              'a. Choice 1',
              'b. Choice 2',
              'Choice 2',
              'c. Choice 3',
              'd. Choice 4',
              'e. Choice 5',
              'f. Choice 6',
              'g. Choice 7',
              'h. Choice 8',
              'i. Choice 9',
              'j. Choice 10',
            ],
            wrongAnswers: ['Choice 1'],
          },
        ],
      },
      null,
      2
    ),
    'utf8'
  );
  const amaCs6205 = Buffer.from(
    JSON.stringify(
      {
        subjectCode: 'CS6205',
        subjectName: 'Automata Theory and Formal Languages',
        updatedAt: '2026-12-17T13:10:01Z',
        tier: 'study_guide',
        verified: false,
        questions: [
          { question: 'verified question?', answer: 'Alpha', verified: true },
          { question: 'Demoted question?', answer: 'DifferentCandidate', verified: false },
          { question: 'Eliminated wrong answer question?', answer: 'proven wrong', verified: false },
          { question: 'Eliminated allows unseen answer?', answer: 'RightOne', verified: true },
          { question: 'Brand new study guide question?', answer: 'Gamma', verified: true },
        ],
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(path.join(dataDir, 'CS6205.json'), rootCs6205);
  fs.writeFileSync(path.join(sgDir, 'CS6205.json'), amaCs6205);

  // 2. Study-guide-only course (ACTG6144): must stay strictly unverified and omit rawPath.
  const amaActg = Buffer.from(
    JSON.stringify(
      {
        subjectCode: 'ACTG6144',
        subjectName: 'Cost Accounting and Control',
        updatedAt: '2026-12-17T13:07:25Z',
        tier: 'study_guide',
        verified: false,
        questions: [
          { question: 'What is cost accounting?', answer: 'Tracking costs', verified: true },
          { question: 'what  is  cost  accounting?', answer: 'Duplicate', verified: false },
          { question: 'What is variance?', answer: 'Difference', verified: false },
          { question: 'Empty answer?', answer: '' },
        ],
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(path.join(sgDir, 'ACTG6144.json'), amaActg);

  // 3. Root-only course (BAMM6301).
  const rootBamm = Buffer.from(
    JSON.stringify(
      {
        subjectCode: 'BAMM6301',
        subjectName: 'International Business and Trade',
        updatedAt: '2026-10-12T12:15:50Z',
        questions: [{ question: 'Trade question?', answer: 'Trade answer', verified: true }],
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(path.join(dataDir, 'BAMM6301.json'), rootBamm);

  // 3b. Unanswered-only course (UNANS101) with 0 answered entries.
  const rootUnans = Buffer.from(
    JSON.stringify(
      {
        subjectCode: 'UNANS101',
        subjectName: 'Unanswered Only Course',
        updatedAt: '2026-12-16T10:00:00Z',
        questions: [
          {
            question: 'Unanswered-only course question?',
            answer: '',
            verified: false,
            source: 'moodle_review_elimination',
            choices: ['Bad Choice', 'Good Choice'],
            wrongAnswers: ['Bad Choice'],
          },
        ],
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(path.join(dataDir, 'UNANS101.json'), rootUnans);

  // 4. Restricted course (answerSharingDisabled: true) present in both root and study-guides -> must be completely excluded.
  fs.writeFileSync(
    path.join(dataDir, 'RES101.json'),
    JSON.stringify({
      subjectCode: 'RES101',
      subjectName: 'Restricted Course',
      answerSharingDisabled: true,
      questions: [{ question: 'Hidden?', answer: 'Hidden', verified: true }],
    })
  );
  fs.writeFileSync(
    path.join(sgDir, 'RES101.json'),
    JSON.stringify({
      subjectCode: 'RES101',
      subjectName: 'Restricted Course',
      questions: [{ question: 'Should not appear?', answer: 'No', verified: false }],
    })
  );

  fs.writeFileSync(
    path.join(dataDir, 'manifest.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        generatedAt: '2026-12-17T13:30:00Z',
        totals: {
          courses: 3,
          verifiedAnswers: 2,
          totalEntries: 7,
          studyGuideEntries: 5,
          rawEntries: 15,
        },
      },
      null,
      2
    )
  );

  const sha256 = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex');

  return {
    dataDir,
    expectedSha: {
      CS6205: sha256(Buffer.concat([rootCs6205, Buffer.from('\n', 'utf8'), amaCs6205])),
      ACTG6144: sha256(amaActg),
      BAMM6301: sha256(rootBamm),
    },
  };
}

function createPortalFixture(portalDir: string): void {
  const assetsDir = path.join(portalDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.copyFileSync(QR_SVG_FIXTURE_PATH, path.join(assetsDir, 'amaes-toolkit-qr.svg'));

  fs.writeFileSync(path.join(portalDir, 'site.css'), 'body { margin: 0; color: #111; }\n', 'utf8');
  fs.writeFileSync(path.join(portalDir, 'site.js'), 'window.__amaesSite = true;\n', 'utf8');
  fs.writeFileSync(path.join(portalDir, 'courses.js'), 'window.__amaesCourses = true;\n', 'utf8');
  fs.writeFileSync(path.join(portalDir, 'dashboard.js'), 'window.__amaesDashboard = true;\n', 'utf8');
  fs.writeFileSync(
    path.join(portalDir, '_headers'),
    '/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/assets/site.*.css\n  Content-Type: text/css; charset=utf-8\n',
    'utf8'
  );

  const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>AMAES Toolkit</title>
  <meta name="amaes-version" content="0.1.0">
  <link rel="stylesheet" href="site.css">
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "softwareVersion": "0.1.0",
    "featureList": [
      "Anonymous community answer sync across 54 courses and 11,430 verified answers"
    ]
  }
  </script>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": [{
      "@type": "Question",
      "name": "Can I search courses?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "You can search all 54 courses directly at https://study-tool-amaes.pages.dev/courses/ anytime."
      }
    }]
  }
  </script>
</head>
<body>
  <span id="hero-version-badge">v0.1.0</span>
  <span data-live-courses>54</span>
  <span data-live-verified>11,430</span>
  <a href="https://github.com/Study-Tool/amaes/blob/main/extension/LICENSE">License</a>
  <a href="https://github.com/Study-Tool/amaes/blob/main/extension/docs/TERMS.md">Terms</a>
  <script src="site.js" defer></script>
</body>
</html>
`;

  const installHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Install AMAES Toolkit</title>
  <meta name="amaes-version" content="0.1.0">
  <link rel="stylesheet" href="site.css">
</head>
<body>
  <span data-live-courses>54</span>
  <span data-live-verified>11,430</span>
  <a href="https://github.com/Study-Tool/amaes/blob/main/extension/docs/TERMS.md">Terms</a>
  <script src="site.js" defer></script>
</body>
</html>
`;

  const dashboardHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>AMAES Status</title>
  <meta name="amaes-version" content="0.1.0">
  <link rel="stylesheet" href="site.css">
</head>
<body>
  <span id="dashVersionBadge">v0.1.0</span>
  <span data-live-courses>54</span>
  <span data-live-verified>11,430</span>
  <span data-live-total>0</span>
  <span data-live-unverified>0</span>
  <script src="site.js" defer></script>
  <script src="dashboard.js" defer></script>
</body>
</html>
`;

  fs.writeFileSync(path.join(portalDir, 'index.html'), indexHtml, 'utf8');
  fs.writeFileSync(path.join(portalDir, 'install.html'), installHtml, 'utf8');
  fs.writeFileSync(path.join(portalDir, 'dashboard.html'), dashboardHtml, 'utf8');
}

describe('portal dual-source counting, kicker hydration, and SEO generation', () => {
  it('merges root and study-guides tiers with strict Moodle-verified counts, exclusions, and complete SEO outputs', () => {
    const tmp = createTempDir('amaes-gen-');
    const { dataDir, expectedSha } = createDualSourceDataFixture(tmp);
    const portalDir = path.join(tmp, 'portal');
    fs.mkdirSync(portalDir, { recursive: true });

    const loaded = loadCoursesFromDataDir(dataDir);
    expect(loaded.courses.map((c) => c.code)).toEqual(['ACTG6144', 'BAMM6301', 'CS6205']);
    expect(loaded.totalVerified).toBe(2);
    expect(loaded.totalQuestions).toBe(7);
    expect(loaded.totalRaw).toBe(17);
    const unansweredMeta = loaded.unansweredCourseMeta as Record<string, unknown>;
    expect(unansweredMeta.UNANS101).toMatchObject({
      code: 'UNANS101',
      p: '/search?q=UNANS101',
      unansweredKnownWrongCount: 1,
    });

    const byCode = Object.fromEntries(loaded.courses.map((c) => [c.code, c]));
    expect(byCode.CS6205).toMatchObject({
      title: 'Automata Theory and Formal Languages',
      verifiedCount: 1,
      studyGuideCount: 3,
      rawCount: 12,
      updatedAt: '2026-12-17T13:10:01Z',
      updatedDate: '2026-12-17',
      rawPath: 'data/CS6205.json',
      sha256: expectedSha.CS6205,
    });
    expect(byCode.CS6205.questions.map((q: { question: string }) => q.question)).not.toContain('Demoted question?');
    expect(byCode.CS6205.questions.map((q: { question: string }) => q.question)).not.toContain(
      'Eliminated wrong answer question?'
    );
    const csUnansByQ = Object.fromEntries(
      byCode.CS6205.unansweredQuestions.map((q: { question: string }) => [q.question, q])
    );
    expect(csUnansByQ['Broken key with prefixed and Unicode hyphen choices?']).toMatchObject({
      brokenKey: true,
      choices: ['Non\u2011blocking', 'Read\u2013only', 'Sub\u2212set'],
    });
    expect(csUnansByQ['Ten-choice unanswered capping test?'].choices).toHaveLength(8);
    expect(csUnansByQ['Ten-choice unanswered capping test?'].brokenKey).toBe(false);
    expect(byCode.ACTG6144).toMatchObject({
      title: 'Cost Accounting and Control',
      verifiedCount: 0,
      studyGuideCount: 2,
      rawCount: 4,
      rawPath: null,
      sha256: expectedSha.ACTG6144,
    });
    expect(fs.existsSync(path.join(dataDir, 'ACTG6144.json'))).toBe(false);

    generateCoursePages({
      dataDir,
      portalDir,
      assets: { siteCss: 'assets/site.abc12345.css', siteJs: 'assets/site.abc12345.js', coursesJs: 'assets/courses.abc12345.js' },
      latestVersion: '0.1.11',
    });

    // R2: /courses/ index renders all 4 live stat spans without generic emojis.
    const coursesIndexHtml = fs.readFileSync(path.join(portalDir, 'courses', 'index.html'), 'utf8');
    expect(coursesIndexHtml).toContain('<span data-live-courses>3</span> Courses');
    expect(coursesIndexHtml).toContain('<span data-live-total>7</span> Total Questions');
    expect(coursesIndexHtml).toContain('<span data-live-verified>2</span> Verified');
    expect(coursesIndexHtml).toContain('<span data-live-unverified>5</span> Unverified');
    expect(GENERIC_EMOJI_RE.test(coursesIndexHtml)).toBe(false);
    expect(coursesIndexHtml).not.toContain('RES101');

    // R3: sitemap.xml and _redirects list every generated course and exclude restricted courses.
    const sitemapXml = fs.readFileSync(path.join(portalDir, 'sitemap.xml'), 'utf8');
    const redirects = fs.readFileSync(path.join(portalDir, '_redirects'), 'utf8');
    expect(sitemapXml).toContain('<loc>https://study-tool-amaes.pages.dev/courses/</loc>');
    expect(sitemapXml).not.toContain('res101');

    for (const course of loaded.courses) {
      const expectedUrl = `https://study-tool-amaes.pages.dev${course.canonicalPath}`;
      expect(sitemapXml).toContain(`<loc>${expectedUrl}</loc>`);
      expect(redirects).toContain(`/courses/${course.dept.slug}/${course.code.toLowerCase()} ${course.canonicalPath} 301`);

      const courseHtml = fs.readFileSync(
        path.join(portalDir, 'courses', course.dept.slug, `${course.slug}.html`),
        'utf8'
      );
      expect(courseHtml).toMatch(/<title>[^<]+<\/title>/);
      expect(courseHtml).toMatch(/<meta name="description" content="[^"]+">/);
      expect(courseHtml).toContain(`<link rel="canonical" href="${expectedUrl}">`);
      expect(courseHtml).toContain('<script type="application/ld+json">');
      const expectedStaticCards = Math.min(course.questions.length, 50);
      expect((courseHtml.match(/class="qa-card"/g) || []).length).toBe(expectedStaticCards);
      if (course.unansweredQuestions.length > 0) {
        expect((courseHtml.match(/<article class="qa-unanswered-card/g) || []).length).toBe(
          course.unansweredQuestions.length
        );
        expect(GENERIC_EMOJI_RE.test(courseHtml)).toBe(false);
      }

      const ldMatch = courseHtml.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/);
      expect(ldMatch).not.toBeNull();
      const parsedLd = JSON.parse(ldMatch![1]);
      expect(parsedLd['@graph']).toHaveLength(2);
    }

    const actgHtml = fs.readFileSync(
      path.join(portalDir, 'courses', 'other', 'cost-accounting-and-control-actg6144.html'),
      'utf8'
    );
    expect(actgHtml).toContain('href="https://github.com/Study-Tool/database"');
    expect(actgHtml).not.toContain('data/study-guides/');
    expect(actgHtml).not.toContain('data/amauoed/');
  });

  it('runs build-portal.mjs and --verify-only end-to-end and fails verification on SEO or stat regressions', () => {
    const tmp = createTempDir('amaes-build-portal-');
    const { dataDir } = createDualSourceDataFixture(tmp);
    const portalDir = path.join(tmp, 'portal');
    createPortalFixture(portalDir);

    const env = {
      ...process.env,
      PORTAL_DIR: portalDir,
      DATABASE_DATA_DIR: dataDir,
    };

    execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT], { env, encoding: 'utf8' });

    const portalManifest = JSON.parse(fs.readFileSync(path.join(portalDir, 'data', 'manifest.json'), 'utf8'));
    expect(portalManifest.totals).toMatchObject({
      courses: 3,
      verifiedAnswers: 2,
      totalEntries: 7,
      studyGuideEntries: 5,
      rawEntries: 17,
    });

    const cs6205Json = JSON.parse(
      fs.readFileSync(path.join(portalDir, 'data', 'courses', 'CS6205.json'), 'utf8')
    );
    expect(Array.isArray(cs6205Json.unansweredQuestions)).toBe(true);
    expect(cs6205Json.unansweredQuestions.length).toBe(4);
    const cappedCourseUnans = cs6205Json.unansweredQuestions.find(
      (q: { question: string }) => q.question === 'Ten-choice unanswered capping test?'
    );
    expect(cappedCourseUnans.choices).toHaveLength(8);
    const brokenCourseUnans = cs6205Json.unansweredQuestions.find(
      (q: { question: string }) => q.question === 'Broken key with prefixed and Unicode hyphen choices?'
    );
    expect(brokenCourseUnans.brokenKey).toBe(true);

    const searchManifest = JSON.parse(
      fs.readFileSync(path.join(portalDir, 'data', 'search-manifest.json'), 'utf8')
    );
    expect(searchManifest.totals.unansweredEntries).toBe(5);
    expect(searchManifest.totals.brokenKeyEntries).toBe(1);
    expect(searchManifest.shards.unanswered.path).toMatch(/^assets\/search-unanswered\.[a-f0-9]{8}\.json$/);

    const unansweredShard = JSON.parse(
      fs.readFileSync(path.join(portalDir, searchManifest.shards.unanswered.path), 'utf8')
    );
    expect(unansweredShard.tier).toBe('unanswered');
    expect(unansweredShard.courses.UNANS101).toMatchObject({ p: '/search?q=UNANS101' });
    const brokenShardItem = unansweredShard.items.find(
      (it: { q: string }) => it.q === 'Broken key with prefixed and Unicode hyphen choices?'
    );
    expect(brokenShardItem).toBeDefined();
    expect(brokenShardItem.a).toBe('');
    expect(brokenShardItem.f & 8).toBe(8);
    expect(brokenShardItem.f & 16).toBe(16);
    expect('choices' in brokenShardItem).toBe(false);
    expect('wrongAnswers' in brokenShardItem).toBe(false);
    const cappedShardItem = unansweredShard.items.find(
      (it: { q: string }) => it.q === 'Ten-choice unanswered capping test?'
    );
    expect(cappedShardItem.ch).toHaveLength(8);
    expect(cappedShardItem.f & 16).toBe(0);
    const manifestByCode = Object.fromEntries(
      portalManifest.courses.map((c: { code: string; rawPath?: string }) => [c.code, c])
    );
    expect(manifestByCode.CS6205.rawPath).toBe('data/CS6205.json');
    expect(manifestByCode.ACTG6144.rawPath).toBeUndefined();

    const stampedIndex = fs.readFileSync(path.join(portalDir, 'index.html'), 'utf8');
    expect(stampedIndex).toContain('Anonymous community answer sync across 3 courses and 2 verified answers');
    expect(stampedIndex).toContain('search all 3 courses directly at https://study-tool-amaes.pages.dev/courses/');

    const verifyOut = execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], {
      env,
      encoding: 'utf8',
    });
    expect(verifyOut).toContain('Portal verification PASSED: 3 courses, 2 verified answers');

    // Negative check 1: removing a course URL from sitemap.xml must fail --verify-only.
    const sitemapPath = path.join(portalDir, 'sitemap.xml');
    const originalSitemap = fs.readFileSync(sitemapPath, 'utf8');
    fs.writeFileSync(
      sitemapPath,
      originalSitemap.replace('<loc>https://study-tool-amaes.pages.dev/courses/other/cost-accounting-and-control-actg6144</loc>', ''),
      'utf8'
    );
    expect(() =>
      execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], { env, stdio: 'pipe' })
    ).toThrow();
    fs.writeFileSync(sitemapPath, originalSitemap, 'utf8');

    // Negative check 2: stale [data-live-unverified] on courses/index.html must fail --verify-only.
    const coursesIndexPath = path.join(portalDir, 'courses', 'index.html');
    const originalCoursesIndex = fs.readFileSync(coursesIndexPath, 'utf8');
    fs.writeFileSync(
      coursesIndexPath,
      originalCoursesIndex.replace('<span data-live-unverified>5</span>', '<span data-live-unverified>999</span>'),
      'utf8'
    );
    expect(() =>
      execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], { env, stdio: 'pipe' })
    ).toThrow();
    fs.writeFileSync(coursesIndexPath, originalCoursesIndex, 'utf8');

    // Negative check 3: introducing a banned source/scraping term in static portal HTML must fail --verify-only.
    const indexPath = path.join(portalDir, 'index.html');
    const originalIndex = fs.readFileSync(indexPath, 'utf8');
    fs.writeFileSync(indexPath, originalIndex.replace('</body>', '<!-- web scraping leak --></body>'), 'utf8');
    expect(() =>
      execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], { env, stdio: 'pipe' })
    ).toThrow();
    fs.writeFileSync(indexPath, originalIndex, 'utf8');
  });
});

function createUpgradedPortalFixture(
  portalDir: string,
  options: {
    stats?: Record<string, unknown>;
    aliases?: Record<string, string[]>;
    programs?: Array<Record<string, unknown>>;
  } = {}
): void {
  const assetsDir = path.join(portalDir, 'assets');
  const partialsDir = path.join(portalDir, 'partials');
  const dataDir = path.join(portalDir, 'data');
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(partialsDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });

  fs.copyFileSync(QR_SVG_FIXTURE_PATH, path.join(assetsDir, 'amaes-toolkit-qr.svg'));
  fs.writeFileSync(path.join(portalDir, 'site.css'), 'body { margin: 0; color: #111; }\n', 'utf8');
  fs.writeFileSync(path.join(portalDir, 'site.js'), 'window.__amaesSite = true;\n', 'utf8');
  fs.writeFileSync(path.join(portalDir, 'courses.js'), 'window.__amaesCourses = true;\n', 'utf8');
  fs.writeFileSync(path.join(portalDir, 'dashboard.js'), 'window.__amaesDashboard = true;\n', 'utf8');
  fs.writeFileSync(path.join(portalDir, 'search.js'), 'window.__amaesSearch = true;\n', 'utf8');
  fs.writeFileSync(
    path.join(portalDir, '_headers'),
    [
      '/assets/*',
      '  Cache-Control: public, max-age=31536000, immutable',
      '',
      '/assets/site.*.css',
      '  Content-Type: text/css; charset=utf-8',
      '',
      '/assets/search-*.json',
      '  Content-Type: application/json; charset=utf-8',
      '',
      '/assets/search.*.js',
      '  Content-Type: application/javascript; charset=utf-8',
      '',
    ].join('\n'),
    'utf8'
  );

  const footerPartial = `<footer class="site-footer">
  <div class="site-footer-grid">
    <div class="site-footer-col">
      <h3>Browse</h3>
      <a href="/courses/" data-local-href="{{COURSES_REL}}">Courses</a>
      <a href="/programs/" data-local-href="{{PROGRAMS_REL}}">Academic Programs</a>
      <a href="/courses/other/uncategorized" data-local-href="{{COURSES_REL_DIR}}other/uncategorized.html">Uncategorized Archive</a>
    </div>
    <div class="site-footer-col">
      <h3>Tools &amp; Project</h3>
      <a href="/search" data-local-href="{{ROOT_REL}}search.html">Search All Questions</a>
      <a href="/install" data-local-href="{{ROOT_REL}}install.html">Get the Extension</a>
      <a href="/dashboard" data-local-href="{{ROOT_REL}}dashboard.html">Dashboard</a>
      <a id="footer-db-link" href="{{RAW_DB_HREF}}" target="_blank" rel="noreferrer">Raw Database</a>
      <a id="footer-repo-link" href="https://github.com/Study-Tool/amaes" target="_blank" rel="noreferrer">Source Code</a>
      <a id="footer-support-link" href="https://github.com/Study-Tool/amaes/issues" target="_blank" rel="noreferrer">Report an Issue</a>
    </div>
    <div class="site-footer-col">
      <h3>Legal &amp; Policies</h3>
      <a href="/#terms" data-local-href="{{ROOT_REL}}index.html#terms">Terms of Use</a>
      <a href="https://github.com/Study-Tool/amaes/blob/main/extension/docs/TERMS.md" target="_blank" rel="noreferrer">Full Legal Terms (TERMS.md)</a>
      <a href="https://github.com/Study-Tool/amaes/blob/main/extension/LICENSE" target="_blank" rel="noreferrer">License</a>
      <a href="/#terms" data-local-href="{{ROOT_REL}}index.html#terms">Privacy &amp; Anonymous Data</a>
    </div>
  </div>
  <p class="site-footer-legal">
    <strong>AMAES Toolkit</strong> — Independent, student-run study archive built from anonymous, community-contributed answers. Not affiliated with, endorsed by, sponsored by, or operated by AMA Education System (AMAES), AMA University, ACLC, or Moodle. Educational reference only; see <a href="/#terms" data-local-href="{{ROOT_REL}}index.html#terms">Terms of Use</a>.
  </p>
</footer>`;
  fs.writeFileSync(path.join(partialsDir, 'footer.html'), footerPartial, 'utf8');

  fs.writeFileSync(
    path.join(dataDir, 'course-aliases.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        aliases: options.aliases || {
          CS6205: ['Automata 101', 'cs6205', 'AUTOMATA 101', 'Automata Theory and Formal Languages'],
          ACTG6144: ['Cost Accounting', 'CostAcc'],
          BAMM6301: ['Intl Business', 'IBT'],
        },
      },
      null,
      2
    ),
    'utf8'
  );

  fs.writeFileSync(
    path.join(dataDir, 'programs.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        programs: options.programs || [
          {
            slug: 'computer-science',
            name: 'Computer Science (BSCS)',
            shortName: 'BSCS',
            degreeCodes: ['BSCS'],
            description: 'CS subjects',
            prefixes: ['CS'],
            includeCodes: [],
            excludeCodes: [],
          },
          {
            slug: 'business-and-accountancy',
            name: 'Business & Accountancy (BSBA / BSA)',
            shortName: 'BSBA / BSA',
            degreeCodes: ['BSBA', 'BSA'],
            description: 'Business subjects',
            prefixes: ['ACTG', 'BAMM'],
            includeCodes: [],
            excludeCodes: [],
          },
        ],
      },
      null,
      2
    ),
    'utf8'
  );

  fs.writeFileSync(
    path.join(dataDir, 'portal-stats.json'),
    JSON.stringify(
      options.stats || {
        schemaVersion: 1,
        updatedAt: '2026-12-21T00:00:00Z',
        lastSyncedMonth: '2026-12',
        totals: { pageviews: 0, courseViews: 0 },
        months: {
          '2026-12': {
            pageviews: 0,
            pages: { home: 0, courses: 0, programs: 0, search: 0, install: 0, dashboard: 0, course: 0, program: 0 },
            subjects: {},
          },
        },
        topSubjects: [],
      },
      null,
      2
    ),
    'utf8'
  );

  const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>AMAES Toolkit</title>
  <meta name="amaes-version" content="0.1.0">
  <link rel="stylesheet" href="site.css">
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "softwareVersion": "0.1.0",
    "featureList": [
      "Anonymous community answer sync across 54 courses and 11,430 verified answers"
    ]
  }
  </script>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": [{
      "@type": "Question",
      "name": "Can I search courses?",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": "You can search all 54 courses directly at https://study-tool-amaes.pages.dev/courses/ anytime."
      }
    }]
  }
  </script>
</head>
<body data-page="home">
  <span id="hero-version-badge">v0.1.0</span>
  <span data-live-courses>54</span>
  <span data-live-verified>11,430</span>
  <div class="demo-stat" data-pageviews-card hidden>
    <span data-live-pageviews>0</span>
  </div>
  <!-- PORTAL:POPULAR:START -->
  <section class="popular-showcase"></section>
  <!-- PORTAL:POPULAR:END -->
  <!-- PORTAL:FOOTER:START -->
  <!-- PORTAL:FOOTER:END -->
  <script src="site.js" defer></script>
</body>
</html>`;

  const installHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Install AMAES Toolkit</title>
  <meta name="amaes-version" content="0.1.0">
  <link rel="stylesheet" href="site.css">
</head>
<body data-page="install">
  <span data-live-courses>54</span>
  <span data-live-verified>11,430</span>
  <aside class="always-disclaimer" id="terms-summary">Install notice</aside>
  <!-- PORTAL:FOOTER:START -->
  <!-- PORTAL:FOOTER:END -->
  <script src="site.js" defer></script>
</body>
</html>`;

  const searchHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Search AMAES Toolkit</title>
  <meta name="amaes-version" content="0.1.0">
  <link rel="stylesheet" href="site.css">
</head>
<body data-page="global-search">
  <span data-live-courses>54</span>
  <span data-live-verified>11,430</span>
  <!-- PORTAL:FOOTER:START -->
  <!-- PORTAL:FOOTER:END -->
  <script src="site.js" defer></script>
  <script src="search.js" defer></script>
</body>
</html>`;

  const dashboardHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>AMAES Status</title>
  <meta name="amaes-version" content="0.1.0">
  <link rel="stylesheet" href="site.css">
</head>
<body data-page="dashboard">
  <span id="dashVersionBadge">v0.1.0</span>
  <span data-live-courses>54</span>
  <span data-live-verified>11,430</span>
  <span data-live-total>0</span>
  <span data-live-unverified>0</span>
  <span data-live-pageviews>Active</span>
  <!-- PORTAL:FOOTER:START -->
  <!-- PORTAL:FOOTER:END -->
  <script src="site.js" defer></script>
  <script src="dashboard.js" defer></script>
</body>
</html>`;

  fs.writeFileSync(path.join(portalDir, 'index.html'), indexHtml, 'utf8');
  fs.writeFileSync(path.join(portalDir, 'install.html'), installHtml, 'utf8');
  fs.writeFileSync(path.join(portalDir, 'search.html'), searchHtml, 'utf8');
  fs.writeFileSync(path.join(portalDir, 'dashboard.html'), dashboardHtml, 'utf8');
}

describe('portal architecture upgrade: unified footer, aliases, academic programs, pageviews & beacon guards', () => {
  it('compiles unified footer across all pages, fails --verify-only on footer tampering, and preserves non-repetitive legal notice parity', () => {
    const tmp = createTempDir('amaes-upgrade-footer-');
    const { dataDir } = createDualSourceDataFixture(tmp);
    const portalDir = path.join(tmp, 'portal');
    createUpgradedPortalFixture(portalDir);

    const env = { ...process.env, PORTAL_DIR: portalDir, DATABASE_DATA_DIR: dataDir };
    execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT], { env, encoding: 'utf8' });
    const verifyOut = execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], {
      env,
      encoding: 'utf8',
    });
    expect(verifyOut).toContain('Portal verification PASSED');

    const pagesWithExpectedDepth = [
      { rel: 'index.html', rootRel: '', coursesRel: 'courses/index.html', programsRel: 'programs/index.html', hasDisclaimer: false },
      { rel: 'install.html', rootRel: '', coursesRel: 'courses/index.html', programsRel: 'programs/index.html', hasDisclaimer: true },
      { rel: 'search.html', rootRel: '', coursesRel: 'courses/index.html', programsRel: 'programs/index.html', hasDisclaimer: false },
      { rel: 'dashboard.html', rootRel: '', coursesRel: 'courses/index.html', programsRel: 'programs/index.html', hasDisclaimer: false },
      { rel: 'courses/index.html', rootRel: '../', coursesRel: 'index.html', programsRel: '../programs/index.html', hasDisclaimer: false },
      { rel: 'courses/cs/automata-theory-and-formal-languages-cs6205.html', rootRel: '../../', coursesRel: '../index.html', programsRel: '../../programs/index.html', hasDisclaimer: false },
      { rel: 'programs/index.html', rootRel: '../', coursesRel: '../courses/index.html', programsRel: 'index.html', hasDisclaimer: false },
      { rel: 'programs/computer-science.html', rootRel: '../', coursesRel: '../courses/index.html', programsRel: 'index.html', hasDisclaimer: false },
    ];

    for (const p of pagesWithExpectedDepth) {
      const html = fs.readFileSync(path.join(portalDir, p.rel), 'utf8');
      expect(html).toContain('<!-- PORTAL:FOOTER:START -->');
      expect(html).toContain('<!-- PORTAL:FOOTER:END -->');
      expect(html).toContain('<footer class="site-footer"');
      expect(html).toContain('id="footer-db-link"');
      expect(html).toContain('id="footer-repo-link"');
      expect(html).toContain('id="footer-support-link"');
      expect(html).toContain('Not affiliated with, endorsed by, sponsored by, or operated by AMA Education System');
      expect(html).toContain(`data-local-href="${p.coursesRel}"`);
      expect(html).toContain(`data-local-href="${p.programsRel}"`);
      expect(html).toContain(`data-local-href="${p.rootRel}search.html"`);
      if (p.hasDisclaimer) {
        expect(html).toContain('class="always-disclaimer"');
      } else {
        expect(html).not.toContain('class="always-disclaimer"');
      }
    }

    const csHtml = fs.readFileSync(
      path.join(portalDir, 'courses', 'cs', 'automata-theory-and-formal-languages-cs6205.html'),
      'utf8'
    );
    expect(csHtml).toContain('id="footer-db-link" href="https://github.com/Study-Tool/database/blob/main/data/CS6205.json"');
    const actgHtml = fs.readFileSync(
      path.join(portalDir, 'courses', 'other', 'cost-accounting-and-control-actg6144.html'),
      'utf8'
    );
    expect(actgHtml).toContain('id="footer-db-link" href="https://github.com/Study-Tool/database"');

    // Negative check: stripping footer markers or #footer-support-link must fail --verify-only
    const dashPath = path.join(portalDir, 'dashboard.html');
    const origDash = fs.readFileSync(dashPath, 'utf8');
    fs.writeFileSync(dashPath, origDash.replace('<!-- PORTAL:FOOTER:START -->', ''), 'utf8');
    expect(() =>
      execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], { env, stdio: 'pipe' })
    ).toThrow();
    fs.writeFileSync(dashPath, origDash, 'utf8');

    fs.writeFileSync(dashPath, origDash.replace('id="footer-support-link"', 'id="broken-link"'), 'utf8');
    expect(() =>
      execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], { env, stdio: 'pipe' })
    ).toThrow();
    fs.writeFileSync(dashPath, origDash, 'utf8');

    // Negative check: tampering partials/footer.html (removing #footer-repo-link) must fail --verify-only
    const partialPath = path.join(portalDir, 'partials', 'footer.html');
    const origPartial = fs.readFileSync(partialPath, 'utf8');
    fs.writeFileSync(partialPath, origPartial.replace('id="footer-repo-link"', 'id="tampered-repo"'), 'utf8');
    expect(() =>
      execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], { env, stdio: 'pipe' })
    ).toThrow();
    fs.writeFileSync(partialPath, origPartial, 'utf8');

    // Real built portal legal notice parity (when built)
    if (fs.existsSync(path.join(PORTAL_DIR, 'partials', 'footer.html'))) {
      for (const rel of ['index.html', 'search.html', 'dashboard.html', 'courses/index.html', 'programs/index.html']) {
        const p = path.join(PORTAL_DIR, rel);
        if (fs.existsSync(p)) {
          expect(fs.readFileSync(p, 'utf8')).not.toContain('class="always-disclaimer"');
        }
      }
      for (const rel of ['install.html', 'courses/other/uncategorized.html']) {
        const p = path.join(PORTAL_DIR, rel);
        if (fs.existsSync(p)) {
          expect(fs.readFileSync(p, 'utf8')).toContain('class="always-disclaimer"');
        }
      }
    }
  });

  it('merges course-aliases.json + alternateTitles into manifest, directory, course SEO, and search shards', () => {
    const tmp = createTempDir('amaes-aliases-');
    const { dataDir } = createDualSourceDataFixture(tmp);
    const portalDir = path.join(tmp, 'portal');
    createUpgradedPortalFixture(portalDir);

    // Inject alternateTitles into CS6205.json (including case-insensitive dup of title and code)
    const csPath = path.join(dataDir, 'CS6205.json');
    const csRaw = JSON.parse(fs.readFileSync(csPath, 'utf8'));
    csRaw.alternateTitles = ['Formal Languages & Automata', 'automata 101', 'CS6205'];
    fs.writeFileSync(csPath, JSON.stringify(csRaw, null, 2), 'utf8');

    const loaded = loadCoursesFromDataDir(dataDir, {
      aliasesPath: path.join(portalDir, 'data', 'course-aliases.json'),
    });
    const csCourse = loaded.courses.find((c: { code: string }) => c.code === 'CS6205');
    expect(csCourse).toBeDefined();
    expect(csCourse!.aliases).toEqual(['Automata 101', 'Formal Languages & Automata']);

    const env = { ...process.env, PORTAL_DIR: portalDir, DATABASE_DATA_DIR: dataDir };
    execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT], { env, encoding: 'utf8' });

    const manifest = JSON.parse(fs.readFileSync(path.join(portalDir, 'data', 'manifest.json'), 'utf8'));
    const csManifest = manifest.courses.find((c: { code: string }) => c.code === 'CS6205');
    expect(csManifest.aliases).toEqual(['Automata 101', 'Formal Languages & Automata']);

    const coursesIdxHtml = fs.readFileSync(path.join(portalDir, 'courses', 'index.html'), 'utf8');
    expect(coursesIdxHtml).toContain('automata 101');
    expect(coursesIdxHtml).toContain('formal languages');

    const csHtml = fs.readFileSync(
      path.join(portalDir, 'courses', 'cs', 'automata-theory-and-formal-languages-cs6205.html'),
      'utf8'
    );
    expect(csHtml).toContain('Automata 101');
    expect(csHtml).toContain('Formal Languages &amp; Automata');
    expect(csHtml).toContain('class="course-aliases-line"');
    const ldMatch = csHtml.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/);
    expect(ldMatch).not.toBeNull();
    const parsedLd = JSON.parse(ldMatch![1]);
    const webPageLd = parsedLd['@graph'].find((n: { '@type': string }) => n['@type'] === 'WebPage');
    expect(webPageLd.alternateName).toEqual(['Automata 101', 'Formal Languages & Automata']);

    const sm = JSON.parse(fs.readFileSync(path.join(portalDir, 'data', 'search-manifest.json'), 'utf8'));
    const verifiedShard = JSON.parse(fs.readFileSync(path.join(portalDir, sm.shards.verified.path), 'utf8'));
    expect(verifiedShard.courses.CS6205.a).toEqual(['Automata 101', 'Formal Languages & Automata']);
  });

  it('generates /programs/ & /programs/<slug>.html with boundary-safe prefixes, sitemap routes, and courses.js sort/filter support', () => {
    const tmp = createTempDir('amaes-programs-');
    const { dataDir } = createDualSourceDataFixture(tmp);
    const portalDir = path.join(tmp, 'portal');

    // Add ENGL210 to verify prefix "ENG" never falsely matches "ENGL210"
    fs.writeFileSync(
      path.join(dataDir, 'ENGL210.json'),
      JSON.stringify({
        subjectCode: 'ENGL210',
        subjectName: 'Technical Writing',
        updatedAt: '2026-12-18T00:00:00Z',
        questions: [{ question: 'Technical writing Q?', answer: 'Clarity', verified: true }],
      }),
      'utf8'
    );
    fs.rmSync(path.join(dataDir, 'manifest.json'), { force: true });

    createUpgradedPortalFixture(portalDir, {
      programs: [
        {
          slug: 'computer-science',
          name: 'Computer Science (BSCS)',
          shortName: 'BSCS',
          degreeCodes: ['BSCS'],
          description: 'CS track',
          prefixes: ['CS'],
          includeCodes: [],
          excludeCodes: [],
        },
        {
          slug: 'engineering',
          name: 'Engineering (BSCpE)',
          shortName: 'Engineering',
          degreeCodes: ['BSCpE'],
          description: 'Engineering track',
          prefixes: ['ENG'],
          includeCodes: ['BAMM6301'],
          excludeCodes: [],
        },
        {
          slug: 'arts-and-sciences',
          name: 'Arts & Sciences',
          shortName: 'GE & Arts',
          degreeCodes: ['GE'],
          description: 'Arts track',
          prefixes: ['ENGL', 'ACTG'],
          includeCodes: [],
          excludeCodes: [],
        },
      ],
    });

    const env = { ...process.env, PORTAL_DIR: portalDir, DATABASE_DATA_DIR: dataDir };
    execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT], { env, encoding: 'utf8' });
    execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], { env, encoding: 'utf8' });

    const programsIndexHtml = fs.readFileSync(path.join(portalDir, 'programs', 'index.html'), 'utf8');
    expect(programsIndexHtml).toContain('href="/programs/computer-science"');
    expect(programsIndexHtml).toContain('href="/programs/engineering"');
    expect(programsIndexHtml).toContain('href="/programs/arts-and-sciences"');

    const engHtml = fs.readFileSync(path.join(portalDir, 'programs', 'engineering.html'), 'utf8');
    expect(engHtml).toContain('data-page="program-detail"');
    expect(engHtml).toContain('data-program-slug="engineering"');
    expect(engHtml).toContain('data-code="BAMM6301"');
    expect(engHtml).not.toContain('data-code="ENGL210"');

    const artsHtml = fs.readFileSync(path.join(portalDir, 'programs', 'arts-and-sciences.html'), 'utf8');
    expect(artsHtml).toContain('data-code="ENGL210"');
    expect(artsHtml).toContain('data-code="ACTG6144"');

    const sitemapXml = fs.readFileSync(path.join(portalDir, 'sitemap.xml'), 'utf8');
    expect(sitemapXml).toContain('<loc>https://study-tool-amaes.pages.dev/programs/</loc>');
    expect(sitemapXml).toContain('<loc>https://study-tool-amaes.pages.dev/programs/computer-science</loc>');
    expect(sitemapXml).toContain('<loc>https://study-tool-amaes.pages.dev/programs/engineering</loc>');
    expect(sitemapXml).toContain('<loc>https://study-tool-amaes.pages.dev/programs/arts-and-sciences</loc>');

    // Negative check: uncovered course must fail --verify-only when programs.json exists
    const programsJsonPath = path.join(portalDir, 'data', 'programs.json');
    const origPrograms = fs.readFileSync(programsJsonPath, 'utf8');
    const brokenPrograms = JSON.parse(origPrograms);
    brokenPrograms.programs[0].prefixes = [];
    fs.writeFileSync(programsJsonPath, JSON.stringify(brokenPrograms, null, 2), 'utf8');
    expect(() =>
      execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], { env, stdio: 'pipe' })
    ).toThrow();
    fs.writeFileSync(programsJsonPath, origPrograms, 'utf8');

    // Verify real portal/data/programs.json covers 100% of real portal/data/manifest.json courses (when present)
    const realProgramsPath = path.join(PORTAL_DIR, 'data', 'programs.json');
    const realManifestPath = path.join(PORTAL_DIR, 'data', 'manifest.json');
    if (fs.existsSync(realProgramsPath) && fs.existsSync(realManifestPath)) {
      const realPrograms = JSON.parse(fs.readFileSync(realProgramsPath, 'utf8')).programs;
      const realCourses = JSON.parse(fs.readFileSync(realManifestPath, 'utf8')).courses;
      for (const c of realCourses) {
        const matched = realPrograms.some((prog: {
          prefixes?: string[];
          includeCodes?: string[];
          excludeCodes?: string[];
        }) => {
          if ((prog.excludeCodes || []).includes(c.code)) return false;
          if ((prog.includeCodes || []).includes(c.code)) return true;
          return (prog.prefixes || []).some((p: string) => new RegExp(`^${p}(?=\\d)`).test(c.code));
        });
        expect(matched, `Real course ${c.code} must belong to at least one program track`).toBe(true);
      }
    }
  });

  it('supports program-detail and sort tabs (az, popular, verified) in portal/courses.js with uncategorized pinned last', () => {
    const coursesCode = fs.readFileSync(path.join(PORTAL_DIR, 'courses.js'), 'utf8');

    const makeCard = (code: string, views: number, verified: number, total: number, isUncat = false) => {
      const attrs: Record<string, string> = {
        'data-code': code,
        'data-dept': isUncat ? 'other' : 'cs',
        'data-views': String(views),
        'data-verified': String(verified),
        'data-total': String(total),
        'data-search': code.toLowerCase(),
      };
      return {
        className: isUncat ? 'course-card course-card-uncategorized' : 'course-card',
        hidden: false,
        getAttribute: (n: string) => attrs[n] ?? null,
        classList: {
          contains: (cls: string) => cls === 'course-card' || (isUncat && cls === 'course-card-uncategorized'),
        },
      };
    };

    const cardA = makeCard('CS6100', 5, 10, 20);
    const cardB = makeCard('CS6200', 120, 4, 10);
    const cardC = makeCard('CS6300', 20, 50, 60);
    const cardU = makeCard('UNCATEGORIZED', 999, 0, 7233, true);
    const gridChildren = [cardA, cardB, cardC, cardU];

    const gridEl = {
      children: gridChildren,
      appendChild(node: typeof cardA) {
        const idx = gridChildren.indexOf(node);
        if (idx >= 0) gridChildren.splice(idx, 1);
        gridChildren.push(node);
      },
    };
    const searchListeners: Record<string, Array<() => void>> = {};
    const searchInput = {
      value: '',
      addEventListener(evt: string, fn: () => void) {
        (searchListeners[evt] = searchListeners[evt] || []).push(fn);
      },
    };
    interface SortBtn {
      className: string;
      getAttribute: (n: string) => string | null;
      closest: (sel: string) => SortBtn | null;
      classList: {
        toggle: (_cls: string, force: boolean) => void;
        _active: boolean;
      };
    }
    const sortButtons: SortBtn[] = ['az', 'popular', 'verified'].map((sort) => {
      const btn: SortBtn = {
        className: sort === 'az' ? 'dir-sort-pill active' : 'dir-sort-pill',
        getAttribute: (n: string) => (n === 'data-sort' ? sort : null),
        closest: (sel: string): SortBtn | null => (sel === '.dir-sort-pill' ? btn : null),
        classList: {
          toggle(_cls: string, force: boolean) {
            this._active = force;
          },
          _active: sort === 'az',
        },
      };
      return btn;
    });
    const sortListeners: Record<string, Array<(e: unknown) => void>> = {};
    const sortTabs = {
      addEventListener(evt: string, fn: (e: unknown) => void) {
        (sortListeners[evt] = sortListeners[evt] || []).push(fn);
      },
      querySelectorAll: () => sortButtons,
    };

    const byId: Record<string, unknown> = {
      dirSearchInput: searchInput,
      courseCardGrid: gridEl,
      dirSortTabs: sortTabs,
      dirEmptyState: { hidden: true },
    };

    const sandbox: Record<string, unknown> = {
      window: { location: { search: '' } },
      URLSearchParams,
      console,
      document: {
        body: { getAttribute: (n: string) => (n === 'data-page' ? 'program-detail' : null) },
        getElementById: (id: string) => byId[id] || null,
        querySelectorAll: (sel: string) => (sel === '#courseCardGrid .course-card' ? gridChildren.slice() : []),
      },
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(coursesCode, sandbox, { filename: 'portal/courses.js' });

    // Trigger "popular" sort (without #dirDeptTabs!)
    sortListeners.click[0]({ target: sortButtons[1] });
    expect(gridChildren.map((c) => c.getAttribute('data-code'))).toEqual([
      'CS6200',
      'CS6300',
      'CS6100',
      'UNCATEGORIZED',
    ]);

    // Trigger "verified" sort
    sortListeners.click[0]({ target: sortButtons[2] });
    expect(gridChildren.map((c) => c.getAttribute('data-code'))).toEqual([
      'CS6300',
      'CS6100',
      'CS6200',
      'UNCATEGORIZED',
    ]);
  });

  it('stamps cold-start vs hot-start pageviews & popular showcase in build-portal.mjs and validates sync-portal-stats.mjs', async () => {
    const tmp = createTempDir('amaes-stats-');
    const { dataDir } = createDualSourceDataFixture(tmp);

    // 1. Cold-start (< 100 total pageviews, < 10 subject views)
    const coldPortal = path.join(tmp, 'portal-cold');
    createUpgradedPortalFixture(coldPortal, {
      stats: {
        schemaVersion: 1,
        updatedAt: '2026-12-21T00:00:00Z',
        lastSyncedMonth: '2026-12',
        totals: { pageviews: 42, courseViews: 5 },
        months: {
          '2026-12': {
            pageviews: 42,
            pages: { home: 30, courses: 7, programs: 0, search: 0, install: 0, dashboard: 0, course: 5, program: 0 },
            subjects: { CS6205: 5 },
          },
        },
        topSubjects: [],
      },
    });
    execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT], {
      env: { ...process.env, PORTAL_DIR: coldPortal, DATABASE_DATA_DIR: dataDir },
      encoding: 'utf8',
    });
    const coldIndex = fs.readFileSync(path.join(coldPortal, 'index.html'), 'utf8');
    expect(coldIndex).not.toMatch(/data-pageviews-card[^>]*hidden/);
    expect(coldIndex).toContain('<span data-live-pageviews>42</span>');
    expect(coldIndex).toContain('Most Verified Courses');
    const coldDash = fs.readFileSync(path.join(coldPortal, 'dashboard.html'), 'utf8');
    expect(coldDash).toContain('<span data-live-pageviews>42</span>');

    // 2. Hot-start (exact comma-formatted count >= 10,000 + >= 10 subject views)
    const hotPortal = path.join(tmp, 'portal-hot');
    createUpgradedPortalFixture(hotPortal, {
      stats: {
        schemaVersion: 1,
        updatedAt: '2026-12-21T00:00:00Z',
        lastSyncedMonth: '2026-12',
        totals: { pageviews: 12400, courseViews: 40 },
        months: {
          '2026-12': {
            pageviews: 12400,
            pages: { home: 12300, courses: 40, programs: 10, search: 10, install: 0, dashboard: 0, course: 40, program: 0 },
            subjects: { CS6205: 30, BAMM6301: 10 },
          },
        },
        topSubjects: [],
      },
    });
    execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT], {
      env: { ...process.env, PORTAL_DIR: hotPortal, DATABASE_DATA_DIR: dataDir },
      encoding: 'utf8',
    });
    execFileSync(process.execPath, [BUILD_PORTAL_SCRIPT, '--verify-only'], {
      env: { ...process.env, PORTAL_DIR: hotPortal, DATABASE_DATA_DIR: dataDir },
      encoding: 'utf8',
    });
    const hotIndex = fs.readFileSync(path.join(hotPortal, 'index.html'), 'utf8');
    expect(hotIndex).not.toMatch(/data-pageviews-card[^>]*hidden/);
    expect(hotIndex).toContain('<span data-live-pageviews>12,400</span>');
    expect(hotIndex).toContain('Most Viewed Courses');
    const hotDash = fs.readFileSync(path.join(hotPortal, 'dashboard.html'), 'utf8');
    expect(hotDash).toContain('<span data-live-pageviews>12,400</span>');
    const hotCoursesIdx = fs.readFileSync(path.join(hotPortal, 'courses', 'index.html'), 'utf8');
    expect(hotCoursesIdx).toMatch(/data-code="CS6205"[^>]*data-views="30"/);

    // 3. sync-portal-stats.mjs: Math.max merge, unknown code filtering, and fail-open behavior
    const statsPath = path.join(hotPortal, 'data', 'portal-stats.json');
    let serverMode: 'ok' | 'fail' = 'ok';
    const server = http.createServer((_req, res) => {
      if (serverMode === 'fail') {
        res.writeHead(500);
        res.end('Internal Error');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 1,
          generatedAt: '2026-12-21T12:00:00Z',
          months: {
            '2026-12': {
              pageviews: 210, // lower than local 250 -> local 250 preserved via Math.max
              pages: { home: 120, courses: 65, course: 80 }, // courses/course higher -> updated
              subjects: { CS6205: 25, BAMM6301: 55, BOGUS999: 999 }, // BOGUS999 filtered
            },
          },
        })
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    try {
      await execFileAsync(process.execPath, [SYNC_STATS_SCRIPT], {
        env: {
          ...process.env,
          PORTAL_DIR: hotPortal,
          PORTAL_STATS_URL: `http://127.0.0.1:${port}/v1/portal-stats`,
        },
        encoding: 'utf8',
      });
      const merged = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
      expect(merged.schemaVersion).toBe(1);
      expect(merged.months['2026-12'].pages.home).toBe(12300);
      expect(merged.months['2026-12'].pages.courses).toBe(65);
      expect(merged.months['2026-12'].subjects.CS6205).toBe(30);
      expect(merged.months['2026-12'].subjects.BAMM6301).toBe(55);
      expect(merged.months['2026-12'].subjects.BOGUS999).toBeUndefined();
      expect(merged.topSubjects[0]).toMatchObject({ code: 'BAMM6301', views: 55 });

      // Fail-open check on HTTP 500
      const snapshotBeforeFail = fs.readFileSync(statsPath, 'utf8');
      serverMode = 'fail';
      await execFileAsync(process.execPath, [SYNC_STATS_SCRIPT], {
        env: {
          ...process.env,
          PORTAL_DIR: hotPortal,
          PORTAL_STATS_URL: `http://127.0.0.1:${port}/v1/portal-stats`,
        },
        encoding: 'utf8',
      });
      expect(fs.readFileSync(statsPath, 'utf8')).toBe(snapshotBeforeFail);
    } finally {
      server.closeAllConnections?.();
      server.close();
    }

    // 4. Validate real portal/data/portal-stats.json schema (when present)
    const realStatsPath = path.join(PORTAL_DIR, 'data', 'portal-stats.json');
    if (fs.existsSync(realStatsPath)) {
      const realStats = JSON.parse(fs.readFileSync(realStatsPath, 'utf8'));
      expect(realStats.schemaVersion).toBe(1);
      expect(typeof realStats.totals?.pageviews).toBe('number');
      expect(typeof realStats.totals?.courseViews).toBe('number');
      expect(realStats.totals.pageviews).toBeGreaterThanOrEqual(0);
      expect(realStats.totals.courseViews).toBeGreaterThanOrEqual(0);
      expect(typeof realStats.months).toBe('object');
      expect(Array.isArray(realStats.topSubjects)).toBe(true);
    }
  });

  it('enforces hostname, webdriver, sessionStorage cooldown, and prerender guards on portal/site.js beacon', async () => {
    const siteJsCode = fs.readFileSync(path.join(PORTAL_DIR, 'site.js'), 'utf8');

    function runSiteJs(opts: {
      hostname?: string;
      protocol?: string;
      page?: string;
      courseCode?: string;
      programSlug?: string;
      doNotTrack?: string | null;
      globalPrivacyControl?: boolean;
      webdriver?: boolean;
      visibilityState?: string;
      sessionInit?: Record<string, string>;
    } = {}) {
      const beacons: Array<{ url: string; type: string; body: Record<string, unknown> }> = [];
      const docListeners: Record<string, Array<(e?: unknown) => void>> = {};
      const winListeners: Record<string, Array<(e?: unknown) => void>> = {};
      const sessionMap = new Map<string, string>(Object.entries(opts.sessionInit || {}));
      let visState = opts.visibilityState || 'visible';

      class MockBlob {
        parts: unknown[];
        type: string;
        constructor(parts: unknown[], blobOpts?: { type?: string }) {
          this.parts = parts;
          this.type = blobOpts?.type || '';
        }
      }

      const sandbox: Record<string, unknown> = {
        Blob: MockBlob,
        URL,
        URLSearchParams,
        console,
        setTimeout: (fn: () => void) => {
          fn();
          return 1;
        },
        clearTimeout: () => {},
        requestIdleCallback: (fn: () => void) => {
          fn();
          return 1;
        },
        requestAnimationFrame: () => 1,
        fetch: async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; credentials?: string; keepalive?: boolean }) => {
          if (init?.method === 'POST' && String(url).includes('/v1/portal-views')) {
            beacons.push({
              url: String(url),
              type: String(init.headers?.['Content-Type'] || ''),
              body: JSON.parse(String(init.body || '{}')),
            });
            return { ok: true, status: 202, json: async () => ({ success: true, counted: true }) };
          }
          return { ok: false, status: 404, json: async () => ({}) };
        },
        sessionStorage: {
          getItem: (k: string) => sessionMap.get(k) ?? null,
          setItem: (k: string, v: string) => {
            sessionMap.set(k, String(v));
          },
        },
        localStorage: {
          getItem: () => null,
          setItem: () => {},
        },
        navigator: {
          userAgent: 'Mozilla/5.0 Chrome/126.0.0.0',
          webdriver: Boolean(opts.webdriver),
          doNotTrack: opts.doNotTrack ?? null,
          globalPrivacyControl: Boolean(opts.globalPrivacyControl),
          sendBeacon: (url: string, blob: MockBlob) => {
            beacons.push({
              url,
              type: blob.type,
              body: JSON.parse(blob.parts.map(String).join('')),
            });
            return true;
          },
        },
        window: {
          location: {
            protocol: opts.protocol ?? 'https:',
            hostname: opts.hostname ?? 'study-tool-amaes.pages.dev',
            href: `https://${opts.hostname ?? 'study-tool-amaes.pages.dev'}/`,
            search: '',
          },
          innerWidth: 1280,
          addEventListener: (evt: string, fn: (e?: unknown) => void) => {
            (winListeners[evt] = winListeners[evt] || []).push(fn);
          },
        },
        document: {
          documentElement: {
            setAttribute: () => {},
            getAttribute: () => null,
          },
          body: {
            classList: { add: () => {} },
            getAttribute: (name: string) => {
              if (name === 'data-page') return opts.page ?? 'home';
              if (name === 'data-course-code') return opts.courseCode ?? null;
              if (name === 'data-program-slug') return opts.programSlug ?? null;
              return null;
            },
          },
          get visibilityState() {
            return visState;
          },
          querySelector: () => null,
          querySelectorAll: () => [],
          getElementById: () => null,
          addEventListener: (evt: string, fn: (e?: unknown) => void) => {
            (docListeners[evt] = docListeners[evt] || []).push(fn);
          },
          removeEventListener: (evt: string, fn: (e?: unknown) => void) => {
            if (docListeners[evt]) {
              docListeners[evt] = docListeners[evt].filter((f) => f !== fn);
            }
          },
        },
      };
      sandbox.globalThis = sandbox;
      vm.runInNewContext(siteJsCode, sandbox, { filename: 'portal/site.js' });

      return {
        beacons,
        sessionMap,
        setVisibility(next: string) {
          visState = next;
          for (const fn of [...(docListeners.visibilitychange || [])]) fn();
        },
        triggerPageshow(persisted: boolean) {
          for (const fn of [...(winListeners.pageshow || [])]) fn({ persisted });
        },
      };
    }

    // Allowed canonical host fires text/plain sendBeacon once
    const homeRun = runSiteJs({ page: 'home' });
    expect(homeRun.beacons).toHaveLength(1);
    expect(homeRun.beacons[0].url).toBe('https://amaes-community-relay.study-tool-amaes-relay.workers.dev/v1/portal-views');
    expect(homeRun.beacons[0].type).toBe('text/plain');
    expect(homeRun.beacons[0].body).toEqual({ pageType: 'home' });

    // Course & program mappings
    const courseRun = runSiteJs({ page: 'course-detail', courseCode: 'IT6205A' });
    expect(courseRun.beacons).toHaveLength(1);
    expect(courseRun.beacons[0].body).toEqual({ pageType: 'course', subjectCode: 'IT6205A' });

    const progRun = runSiteJs({ page: 'program-detail', programSlug: 'computer-science' });
    expect(progRun.beacons).toHaveLength(1);
    expect(progRun.beacons[0].body).toEqual({ pageType: 'program', programSlug: 'computer-science' });

    // Session cooldown blocks duplicate hit for same route within 30m
    await Promise.resolve();
    const cooled = runSiteJs({
      page: 'course-detail',
      courseCode: 'IT6205A',
      sessionInit: Object.fromEntries(courseRun.sessionMap.entries()),
    });
    expect(cooled.beacons).toHaveLength(0);

    // Hostname & webdriver blocks (cookieless aggregate counter still counts privacy browsers with DNT/GPC)
    expect(runSiteJs({ hostname: 'localhost' }).beacons).toHaveLength(0);
    expect(runSiteJs({ hostname: 'preview.study-tool-amaes.pages.dev' }).beacons).toHaveLength(0);
    expect(runSiteJs({ protocol: 'file:', hostname: '' }).beacons).toHaveLength(0);
    expect(runSiteJs({ webdriver: true }).beacons).toHaveLength(0);
    expect(runSiteJs({ doNotTrack: '1' }).beacons).toHaveLength(1);
    expect(runSiteJs({ globalPrivacyControl: true }).beacons).toHaveLength(1);

    // Prerender waits until visible, fires once, and ignores bfcache pageshow / repeat visibilitychanges
    const preRun = runSiteJs({ page: 'home', visibilityState: 'prerender' });
    expect(preRun.beacons).toHaveLength(0);
    preRun.setVisibility('visible');
    expect(preRun.beacons).toHaveLength(1);
    preRun.setVisibility('hidden');
    preRun.setVisibility('visible');
    preRun.triggerPageshow(true);
    expect(preRun.beacons).toHaveLength(1);
  });
});
