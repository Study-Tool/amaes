import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  isConfirmedCandidate,
  normalizeChoice,
  normalizeQuestionMatchKey,
  normalizeText,
  questionTextMatches,
  splitMultiBlankAnswersSafe,
  stripQuestionMarkup,
  unscriptDigits,
} from '../utils/matching';

function loadDetectorAndSolverMatchingFns() {
  const rootDir = path.resolve(import.meta.dirname, '..', 'toolkit-src');
  const detectorSrc = fs.readFileSync(path.join(rootDir, 'moodle', 'detector.js'), 'utf8');
  const solverSrc = fs.readFileSync(path.join(rootDir, 'quiz', 'solver.js'), 'utf8');

  const detStart = detectorSrc.indexOf('    function normalizeText(');
  const detEnd = detectorSrc.indexOf('    // Auto-closes Moodle 4', detStart);
  if (detStart === -1 || detEnd === -1) {
    throw new Error('Could not locate matching functions in detector.js');
  }
  const detSlice = detectorSrc.slice(detStart, detEnd);

  const confStart = solverSrc.indexOf('    function isConfirmedCandidate(');
  const confEnd = solverSrc.indexOf('    function getStudyGuideInfo(', confStart);
  if (confStart === -1 || confEnd === -1) {
    throw new Error('Could not locate isConfirmedCandidate in solver.js');
  }
  const confSlice = solverSrc.slice(confStart, confEnd);

  const entities: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
  };

  const sandbox: Record<string, unknown> = {
    DOMParser: class {
      parseFromString(str: string) {
        const textContent = String(str || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/gi, (m) => entities[m.toLowerCase()] ?? m);
        return {
          body: {
            textContent,
            querySelectorAll: () => [],
          },
        };
      }
    },
  };

  vm.runInNewContext(`${detSlice}\n${confSlice}`, sandbox);
  return sandbox as {
    unscriptDigits: typeof unscriptDigits;
    normalizeText: typeof normalizeText;
    stripQuestionMarkup: typeof stripQuestionMarkup;
    normalizeChoice: typeof normalizeChoice;
    normalizeQuestionMatchKey: typeof normalizeQuestionMatchKey;
    questionTextMatches: typeof questionTextMatches;
    splitMultiBlankAnswersSafe: typeof splitMultiBlankAnswersSafe;
    isConfirmedCandidate: typeof isConfirmedCandidate;
  };
}

describe('matching TypeScript module', () => {
  it('normalizes superscripts, HTML entities, numbering, and preambles', () => {
    expect(unscriptDigits('x² + y₁')).toBe('x2 + y1');
    expect(normalizeText('1. Choose the best answer: What is 2² &amp; 3?')).toBe('what is 22 & 3');
    expect(normalizeText('Question #4: OSI has 7 layers. Select one:')).toBe('osi has 7 layers');
  });

  it('normalizes choices cleanly without stripping negative numbers', () => {
    expect(normalizeChoice('a. Common Law')).toBe('common law');
    expect(normalizeChoice('b) -42 ✓')).toBe('-42');
    expect(normalizeChoice('True (Correct)')).toBe('true');
  });

  it('matches questions safely while guarding negations and code tokens', () => {
    const base = 'Which protocol operates at the transport layer of the OSI model?';
    expect(questionTextMatches(base, '1. ' + base)).toBe(true);
    expect(
      questionTextMatches(
        'Which protocol operates at the transport layer?',
        'Which protocol does NOT operate at the transport layer?',
      ),
    ).toBe(false);
    expect(stripQuestionMarkup('Fill in [blank:1] with [moodle-asset:img.png]')).toBe('Fill in   with  ');
    expect(normalizeQuestionMatchKey('Identify: ___ is a protocol.')).toBe('is a protocol');
  });

  it('validates confirmed candidates across all non-AI verified sources', () => {
    expect(isConfirmedCandidate({ verified: true, source: 'Grades-Harvester' })).toBe(true);
    expect(isConfirmedCandidate({ verified: true, source: 'community_contribution' })).toBe(true);
    expect(isConfirmedCandidate({ verified: true, source: 'Review' })).toBe(true);
    expect(isConfirmedCandidate({ verified: false, source: 'amauoed' })).toBe(false);
    expect(isConfirmedCandidate({ verified: true, isAiSuggestion: true, source: 'Google Gemini AI' })).toBe(false);
    expect(
      isConfirmedCandidate({
        verified: true,
        isAiSuggestion: true,
        source: 'Google Gemini AI',
        evidenceType: 'moodle_review',
      }),
    ).toBe(true);
    expect(isConfirmedCandidate({ verified: true, deduced: true, source: 'Review', answer: 'Alpha' })).toBe(false);
    expect(isConfirmedCandidate({ verified: true, source: 'Elimination Deduction', answer: 'Alpha' })).toBe(false);
    expect(isConfirmedCandidate({ verified: true, source: 'anomaly_demoted', answer: 'Alpha' })).toBe(false);
    expect(isConfirmedCandidate({ verified: true, source: 'Review', answer: '' })).toBe(false);
    expect(isConfirmedCandidate({ verified: true, source: 'Review', ansRaw: '' })).toBe(false);
    expect(isConfirmedCandidate({ verified: true, source: 'Review', ansRaw: '', answers: ['Alpha'] })).toBe(true);
  });

  it('strips nested moodle-asset, Image, and blank tokens in stripQuestionMarkup', () => {
    expect(
      stripQuestionMarkup(
        'Look at [Image: [moodle-asset:204780/Table2.PNG]] and complete [blank:1] with [Dropdown 1: state diagram].',
      ),
    ).toBe('Look at   and complete   with  .');
    expect(
      stripQuestionMarkup('Nested [Image: outer [moodle-asset:diagram.png] caption] text'),
    ).toBe('Nested   text');
  });

  it('normalizes Identify:, Answer Question 14, jQuery method used to, and creates -> create in normalizeQuestionMatchKey', () => {
    expect(
      normalizeQuestionMatchKey('Identify: A set of parallel conducting lines connecting CPU components.'),
    ).toBe('a set of parallel conducting lines connecting cpu components');
    expect(
      normalizeQuestionMatchKey('These lines, collectively, are called the Answer Question 14.'),
    ).toBe('these lines, collectively, are called the');
    expect(
      normalizeQuestionMatchKey('Answer Question 14: What connects the CPU to main memory?'),
    ).toBe('what connects the cpu to main memory');
    expect(
      normalizeQuestionMatchKey('jQuery method used to creates a new DOM element dynamically.'),
    ).toBe('create a new dom element dynamically');
  });

  it('rejects blank-vs-statement, .val()/.hide() code-token, and polarity-flip collisions in questionTextMatches', () => {
    // Blank-vs-statement collision
    expect(
      questionTextMatches(
        '[____] is the process of breaking down a large network into smaller subnets',
        'Segment is the process of breaking down a large network into smaller subnets',
      ),
    ).toBe(false);

    // Code-token prefix/extra collisions (.val(), .hide())
    expect(
      questionTextMatches(
        '.val() method gets the current value of the first element in the set of matched elements',
        'method gets the current value of the first element in the set of matched elements',
      ),
    ).toBe(false);
    expect(
      questionTextMatches(
        'Which method hides the selected elements immediately?',
        'Which .hide() method hides the selected elements immediately?',
      ),
    ).toBe(false);

    // Polarity flips (not, never, no, false, true)
    const stem = 'The transport layer guarantees reliable delivery of packets across the network';
    for (const qualifier of ['not', 'never', 'no', 'false', 'true']) {
      expect(questionTextMatches(stem, `${qualifier} ${stem}`)).toBe(false);
      expect(questionTextMatches(stem, `${stem} ${qualifier}`)).toBe(false);
    }
  });

  it('keeps detector.js and solver.js matching helpers in strict parity with utils/matching.ts', () => {
    const runtime = loadDetectorAndSolverMatchingFns();

    const textSamples = [
      '1. Choose the best answer: What is 2² &amp; 3?',
      'Question #4: OSI has 7 layers. Select one:',
      'Identify: These lines, collectively, are called the Answer Question 14.',
      'jQuery method used to creates a new element [Image: [moodle-asset:pic.png]] [blank:1]',
      'At which values of x is f continuous? [____: -2, 1]',
    ];
    for (const s of textSamples) {
      expect(runtime.unscriptDigits(s)).toBe(unscriptDigits(s));
      expect(runtime.normalizeText(s)).toBe(normalizeText(s));
      expect(runtime.stripQuestionMarkup(s)).toBe(stripQuestionMarkup(s));
      expect(runtime.normalizeQuestionMatchKey(s)).toBe(normalizeQuestionMatchKey(s));
    }

    const choiceSamples = [
      'a. Common Law',
      'b) -42 ✓',
      'True (Correct)',
      'c. https://semestral.amaes.com/pluginfile.php/123/question/answer/45/67/img.png',
    ];
    for (const c of choiceSamples) {
      expect(runtime.normalizeChoice(c)).toBe(normalizeChoice(c));
    }

    const matchPairs: Array<[string, string]> = [
      [
        'Which protocol operates at the transport layer of the OSI model?',
        '1. Which protocol operates at the transport layer of the OSI model?',
      ],
      [
        '[____] is the process of breaking down a large network into smaller subnets',
        'Segment is the process of breaking down a large network into smaller subnets',
      ],
      [
        '.val() method gets the value of the first matched element in the document',
        'method gets the value of the first matched element in the document',
      ],
      [
        'Which method hides the selected elements immediately?',
        'Which .hide() method hides the selected elements immediately?',
      ],
      [
        'The transport layer guarantees reliable delivery of packets across the network',
        'The transport layer guarantees reliable delivery of packets across the network false',
      ],
    ];
    for (const [left, right] of matchPairs) {
      expect(runtime.questionTextMatches(left, right)).toBe(questionTextMatches(left, right));
    }

    const candidateSamples = [
      { verified: true, source: 'Grades-Harvester' },
      { verified: true, source: 'community_contribution' },
      { verified: true, source: 'Review' },
      { verified: false, source: 'amauoed' },
      { verified: true, isAiSuggestion: true, source: 'Google Gemini AI' },
      {
        verified: true,
        isAiSuggestion: true,
        source: 'Google Gemini AI',
        evidenceType: 'moodle_review',
      },
      { verified: true, evidenceType: 'ai_inference', source: 'review_screen' },
      { verified: true, source: 'ai_assistant', evidenceType: 'moodle_100_percent' },
      { verified: true, deduced: true, source: 'Review', answer: 'Option A' },
      { verified: true, source: 'Elimination Deduction', evidenceType: 'moodle_review_elimination', answer: 'Option A' },
      { verified: true, source: 'anomaly_demoted', answer: 'Option A' },
      { verified: true, source: 'Review', answer: '' },
      { verified: true, source: 'Review', ansRaw: '' },
      { verified: true, source: 'Review', answer: '', answers: ['Option A'] },
    ];
    for (const cand of candidateSamples) {
      expect(runtime.isConfirmedCandidate(cand)).toBe(isConfirmedCandidate(cand));
    }

    const splitCases: Array<[string, string[]]> = [
      ['{3, 6}', ['{3, 6}']],
      ['{a,b}', ['{a,b}']],
      ['[(a+b)*], (q0, a)', ['[(a+b)*]', '(q0, a)']],
      ['{Q, Σ, q0, F, δ}; accept, reject', ['{Q, Σ, q0, F, δ}', 'accept', 'reject']],
    ];
    for (const [raw, expected] of splitCases) {
      expect(splitMultiBlankAnswersSafe(raw)).toEqual(expected);
      expect((runtime.splitMultiBlankAnswersSafe as (s: string) => string[])(raw)).toEqual(expected);
    }

    const hyphenSamples = ['right\u2011hand', 'left\u2013hand', 'non\u2014deterministic', 'sub\u2212set'];
    for (const sample of hyphenSamples) {
      expect(runtime.normalizeText(sample)).toBe(normalizeText(sample));
      expect(runtime.normalizeChoice(sample)).toBe(normalizeChoice(sample));
      expect(normalizeText(sample)).not.toMatch(/[\u2010-\u2014\u2212]/);
      expect(normalizeChoice(sample)).not.toMatch(/[\u2010-\u2014\u2212]/);
    }
  });
});
