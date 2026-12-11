import { describe, expect, it } from 'vitest';
import { aggregate } from '../../src/domain/summary.js';

const FREE_TEXT_ID = 71;
const MULTI_ID = 72;
const GIT = 721;
const TESTING = 722;
const CI_CD = 723;

const ANSWER_PHRASES = ['Lab was useful', 'More worked examples', 'Needs more lab time'];

const FIXTURE_SURVEY = {
  id: 7,
  title: 'F-07 Summary Unit Fixture',
  status: 'published',
  questions: [
    {
      id: FREE_TEXT_ID,
      surveyId: 7,
      position: 1,
      text: 'What should we improve?',
      type: 'free_text',
      options: [],
    },
    {
      id: MULTI_ID,
      surveyId: 7,
      position: 2,
      text: 'Which topics did you like?',
      type: 'multi_select',
      options: [
        { id: GIT, questionId: MULTI_ID, position: 1, label: 'Git' },
        { id: TESTING, questionId: MULTI_ID, position: 2, label: 'Testing' },
        { id: CI_CD, questionId: MULTI_ID, position: 3, label: 'CI/CD' },
      ],
    },
  ],
};

function response(id, text, optionIds) {
  return {
    id,
    surveyId: 7,
    respondentId: id,
    answers: [
      { questionId: FREE_TEXT_ID, optionId: null, ratingValue: null, text },
      { questionId: MULTI_ID, optionId: optionIds[0], ratingValue: null, optionIds },
    ],
  };
}

// 3 respondents: multi counts Git 2 / Testing 1 / CI/CD 0; free_text answers 3.
const FIXTURE_RESPONSES = [
  response(701, ANSWER_PHRASES[0], [GIT]),
  response(702, ANSWER_PHRASES[1], [GIT]),
  response(703, ANSWER_PHRASES[2], [TESTING]),
];

function multiOptions(summary) {
  const question = summary.questions.find((q) => q.type === 'multi_select');
  expect(question).toBeDefined();
  return Object.fromEntries(question.options.map((o) => [o.label, o]));
}

function freeTextQuestion(summary) {
  const question = summary.questions.find((q) => q.type === 'free_text');
  expect(question).toBeDefined();
  return question;
}

function collectKeyEntries(node, entries = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectKeyEntries(item, entries);
  } else if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      entries.push([key, value]);
      collectKeyEntries(value, entries);
    }
  }
  return entries;
}

describe('F-07 summary extension unit tests (aggregate over multi_select and free_text)', () => {
  it('TC-F07-16 (multi_select): counts 2/1/0 over responseCount 3 -> percents 66.7/33.3/0.0 (1 decimal, denominator = responseCount)', () => {
    const summary = aggregate(FIXTURE_SURVEY, FIXTURE_RESPONSES);

    expect(summary.responseCount).toBe(3);
    const byLabel = multiOptions(summary);
    expect(byLabel.Git.count).toBe(2);
    expect(byLabel.Git.percent).toBe(66.7);
    expect(byLabel.Testing.count).toBe(1);
    expect(byLabel.Testing.percent).toBe(33.3);
    expect(byLabel['CI/CD'].count).toBe(0);
    expect(byLabel['CI/CD'].percent).toBe(0);
  });

  it('TC-F07-16 (multi_select): overlapping selections -> percents need not sum to 100 (2 respondents selecting Git+Testing give 100.0 each)', () => {
    const overlap = [
      response(711, ANSWER_PHRASES[0], [GIT, TESTING]),
      response(712, ANSWER_PHRASES[1], [GIT, TESTING]),
    ];
    const summary = aggregate(FIXTURE_SURVEY, overlap);

    expect(summary.responseCount).toBe(2);
    const byLabel = multiOptions(summary);
    expect(byLabel.Git.count).toBe(2);
    expect(byLabel.Git.percent).toBe(100);
    expect(byLabel.Testing.count).toBe(2);
    expect(byLabel.Testing.percent).toBe(100);
    expect(byLabel['CI/CD'].count).toBe(0);
    expect(byLabel['CI/CD'].percent).toBe(0);
    const sum = summary.questions
      .find((q) => q.type === 'multi_select')
      .options.reduce((total, option) => total + option.percent, 0);
    expect(sum).toBeGreaterThan(100);
  });

  it('TC-F07-16 (multi_select, empty): responseCount 0 -> every option count 0 and percent 0', () => {
    const summary = aggregate(FIXTURE_SURVEY, []);

    expect(summary.responseCount).toBe(0);
    const byLabel = multiOptions(summary);
    expect(byLabel.Git).toEqual({ optionId: GIT, label: 'Git', count: 0, percent: 0 });
    expect(byLabel.Testing).toEqual({ optionId: TESTING, label: 'Testing', count: 0, percent: 0 });
    expect(byLabel['CI/CD']).toEqual({ optionId: CI_CD, label: 'CI/CD', count: 0, percent: 0 });
    expect(freeTextQuestion(summary).answerCount).toBe(0);
  });

  it('TC-F07-16 (free_text): answerCount only (questionId/text/type/answerCount keys), and no answer text or respondent data appears anywhere in the output', () => {
    const summary = aggregate(FIXTURE_SURVEY, FIXTURE_RESPONSES);

    const freeText = freeTextQuestion(summary);
    expect(Object.keys(freeText).sort()).toEqual(['answerCount', 'questionId', 'text', 'type']);
    expect(freeText.answerCount).toBe(3);

    const serialized = JSON.stringify(summary);
    for (const phrase of ANSWER_PHRASES) {
      expect(serialized).not.toContain(phrase);
    }
    for (const identifier of ['respondent', '@example.test']) {
      expect(serialized).not.toContain(identifier);
    }

    // Recursive key scan: no raw-answer containers anywhere in the output,
    // and every `text` key must carry a survey question text, never a
    // respondent answer.
    const questionTexts = new Set(FIXTURE_SURVEY.questions.map((q) => q.text));
    for (const [key, value] of collectKeyEntries(summary)) {
      expect(['answers', 'texts']).not.toContain(key);
      if (key === 'text') {
        expect(questionTexts.has(value)).toBe(true);
      }
    }
  });

  it('TC-F07-16 (grouped counts): the persistence-shaped counts input produces the same numbers as the array input', () => {
    const grouped = {
      responseCount: 3,
      // multi_select answer rows also land in counts (first selection kept in option_id):
      // the array input above reduces to Git 2 / Testing 1 here.
      counts: [
        { questionId: MULTI_ID, optionId: GIT, ratingValue: null, count: 2 },
        { questionId: MULTI_ID, optionId: TESTING, ratingValue: null, count: 1 },
      ],
      freeTextCounts: [
        { questionId: FREE_TEXT_ID, count: 1 },
        { questionId: FREE_TEXT_ID, count: 1 },
        { questionId: FREE_TEXT_ID, count: 1 },
      ],
      multiSelectCounts: [
        { optionId: GIT, count: 2 },
        { optionId: TESTING, count: 1 },
      ],
    };
    const summary = aggregate(FIXTURE_SURVEY, grouped);

    expect(summary.responseCount).toBe(3);
    const byLabel = multiOptions(summary);
    expect(byLabel.Git.count).toBe(2);
    expect(byLabel.Git.percent).toBe(66.7);
    expect(byLabel.Testing.count).toBe(1);
    expect(byLabel.Testing.percent).toBe(33.3);
    expect(byLabel['CI/CD'].count).toBe(0);
    expect(byLabel['CI/CD'].percent).toBe(0);
    expect(freeTextQuestion(summary).answerCount).toBe(3);

    const fromArray = aggregate(FIXTURE_SURVEY, FIXTURE_RESPONSES);
    expect(summary).toEqual(fromArray);
  });
});
