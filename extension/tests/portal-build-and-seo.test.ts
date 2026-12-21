import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateCoursePages, loadCoursesFromDataDir } from '../scripts/generate-course-pages.mjs';

const EXTENSION_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(EXTENSION_DIR, '..');
const BUILD_PORTAL_SCRIPT = path.join(EXTENSION_DIR, 'scripts', 'build-portal.mjs');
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
      expect((courseHtml.match(/class="qa-card"/g) || []).length).toBe(course.questions.length);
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
