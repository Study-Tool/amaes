import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const bundlePath = path.resolve(import.meta.dirname, '..', 'utils', 'toolkit-bundle.js');

function extractBlock(code: string, startMarker: string, endMarker: string): string {
  const start = code.indexOf(startMarker);
  if (start === -1) throw new Error(`Start marker not found: ${startMarker}`);
  const end = code.indexOf(endMarker, start);
  if (end === -1) throw new Error(`End marker not found: ${endMarker}`);
  return code.slice(start, end);
}

describe('quiz guard, status bubbles, course intelligence, and clean sequential quiz navigation', () => {
  it('includes course-header quick-mark button, Track 2 To-do:View quiz guard, quiz status bubbles, and no retake UI in toolkit-bundle.js', () => {
    const code = fs.readFileSync(bundlePath, 'utf8');

    expect(code).toContain('function injectCourseHeaderQuickMarkButton()');
    expect(code).toContain('Mark Passed Work Done');
    expect(code).toContain('function renderQuizStatusBubblesOnCoursePage(');
    expect(code).toContain('function hydrateMissingQuizAttempts(');
    expect(code).not.toContain('function findLowestRetakableQuiz(');
    expect(code).not.toContain('function injectReviewRetakeButton(');
    expect(code).not.toContain('function triggerQuizRetake(');
    expect(code).not.toContain('Open your lowest retakable quiz');
    expect(code).toContain('All quizzes have been done! All scores are 80%+ passing.');
    expect(code).not.toContain('if (attemptsUsed === 0 && entry.hasGrade) {\n                    attemptsUsed = 1;');
  });

  it('cycles quizzes strictly in normal sequential order without skipping passed quizzes and deduplicates compact nav bars', () => {
    const code = fs.readFileSync(bundlePath, 'utf8');

    expect(code).toContain('const skipPassed = false;');
    expect(code).toContain('if (!remoteShowTopNav || (remoteCompactNav && (isViewLandingPage || isCompactPage)))');
    expect(code).toContain('amaes_one_press_submit');
    expect(code).toContain('function isQuestionManuallyEdited(');
    expect(code).toContain('function isAutoQuizPausedState(');
    expect(code).toContain('function isDropZoneOccupied(');
  });

  it('evaluateQuizPassableGrade does not false-match prelimquiz1 to prelimquiz10 or course description fractions', () => {
    const code = fs.readFileSync(bundlePath, 'utf8');
    const fnEval = extractBlock(
      code,
      'function evaluateQuizPassableGrade(',
      'function isActivityAlreadyComplete('
    );

    const ctx = vm.createContext({
      window: {},
      localStorage: {
        getItem: (k: string) => (k === 'amaes_quiz_100_title_prelimquiz1' ? 'true' : null),
      },
      checkIsCoursePage: () => true,
    });
    vm.runInContext(fnEval, ctx);

    const container = {
      id: 'module-999',
      dataset: { id: '999' },
      innerText: 'Prelim Quiz 10\nGrade to pass: 50.00 out of 100.00\n80%',
      querySelector: () => null,
    };
    const gradesMap = {
      prelimquiz1: { isPassable: true, hasGrade: true, percentage: 100, cmid: '111' },
      cmid_111: { isPassable: true, hasGrade: true, percentage: 100, cmid: '111' },
    };

    const res = ctx.evaluateQuizPassableGrade(container, 'Prelim Quiz 10', gradesMap);
    expect(res.isPassable).toBe(false);
    expect(res.hasGrade).toBe(false);
    expect(res.source).toBe('no-grade');
  });

  it('hastenQuizSummaryAutoSubmit ignores duplicate/spam calls while submission is in progress', () => {
    const code = fs.readFileSync(bundlePath, 'utf8');
    const fnHasten = extractBlock(
      code,
      'let isSummaryHastenInProgress = false;',
      '// Evaluates attempt completeness on Quiz Summary Page'
    );

    let submitCalls = 0;
    const ctx = vm.createContext({
      window: { location: { href: 'https://semestral.amaes.com/2612/mod/quiz/summary.php?attempt=1' } },
      document: { getElementById: () => null },
      sessionStorage: { removeItem: () => {} },
      summaryAutoSubmitTimer: null,
      summaryAutoSubmitPaused: false,
      clearInterval: () => {},
      clearTimeout: () => {},
      setTimeout: () => 1,
      checkIsQuizSummaryPage: () => true,
      findQuizSubmitConfirmationButton: () => null,
      executeQuizSummaryFinalSubmit: () => { submitCalls++; },
      setLog: () => {},
      showToast: () => {},
      logDebug: () => {},
    });
    vm.runInContext(fnHasten, ctx);

    expect(ctx.hastenQuizSummaryAutoSubmit()).toBe(true);
    expect(ctx.hastenQuizSummaryAutoSubmit()).toBe(false);
    expect(ctx.hastenQuizSummaryAutoSubmit()).toBe(false);
    expect(submitCalls).toBe(1);
  });

  it('splitDragDropAnswers reconstructs comma-containing drag-and-drop choices using dragHomes', () => {
    const code = fs.readFileSync(bundlePath, 'utf8');
    const fnSplit = extractBlock(
      code,
      'function splitDragDropAnswers(',
      'function placeDragDropChoice('
    );

    const ctx = vm.createContext({
      normalizeChoice: (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ''),
      cleanDOMToAI: (el: { text: string }) => el.text,
    });
    vm.runInContext(fnSplit, ctx);

    const rawAnswer =
      'Push the current input symbol into the stack., Replace the right-hand side of a production at the top of the stack with its left-hand side., If the top of the stack element matches with the current input symbol, pop it., If the input string is fully read and only if the start symbol \'S\' remains in the stack, pop it and go to the final state .';

    const dragHomes = [
      { text: 'Push the current input symbol into the stack.' },
      { text: 'Replace the right-hand side of a production at the top of the stack with its left-hand side.' },
      { text: 'If the top of the stack element matches with the current input symbol, pop it.' },
      { text: 'If the input string is fully read and only if the start symbol \'S\' remains in the stack, pop it and go to the final state .' },
    ];

    const parts = ctx.splitDragDropAnswers(rawAnswer, 4, dragHomes);
    expect(parts).toHaveLength(4);
    expect(parts[2]).toBe('If the top of the stack element matches with the current input symbol, pop it.');
    expect(parts[3]).toContain('final state');
  });

  it('updater includes force-update minVersion and cached latestVersion auto-detection', () => {
    const code = fs.readFileSync(bundlePath, 'utf8');
    expect(code).toContain('const requiredVer = validMinVersion || remoteVer;');
    expect(code).toContain("showCompatibilityBlock('version', requiredVer)");
    expect(code).toContain("localStorage.getItem('amaes_cached_latest_version')");
    expect(code).toContain('Download Update (v');
    expect(code).toContain('/downloads/${downloadFilename}');
  });
});
