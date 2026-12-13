import { describe, expect, it } from 'vitest';
import { aggregate } from '../../src/domain/summary.js';

async function loadAnalysisHelpers() {
  try {
    return await import('../../src/domain/analysis.js');
  } catch {
    return {};
  }
}

function requireFunction(helpers, name) {
  expect(typeof helpers[name]).toBe('function');
  return helpers[name];
}

const SURVEY = {
  id: 1,
  title: 'F-14 filter unit fixture',
  status: 'published',
  questions: [
    {
      id: 11,
      surveyId: 1,
      position: 1,
      text: 'Pick one',
      type: 'single_choice',
      options: [
        { id: 101, questionId: 11, position: 1, label: 'A' },
        { id: 102, questionId: 11, position: 2, label: 'B' },
        { id: 103, questionId: 11, position: 3, label: 'C' },
      ],
    },
    {
      id: 12,
      surveyId: 1,
      position: 2,
      text: 'Pick several',
      type: 'multi_select',
      options: [
        { id: 201, questionId: 12, position: 1, label: 'X' },
        { id: 202, questionId: 12, position: 2, label: 'Y' },
        { id: 203, questionId: 12, position: 3, label: 'Z' },
      ],
    },
    {
      id: 13,
      surveyId: 1,
      position: 3,
      text: 'Rate it',
      type: 'rating',
      options: [],
    },
  ],
};

const RESPONSES = [
  {
    id: 1,
    surveyId: 1,
    respondentId: 1,
    submittedAt: '2026-12-01T00:00:00.000Z',
    answers: [
      { questionId: 11, optionId: 101 },
      { questionId: 12, optionIds: [201, 202] },
      { questionId: 13, ratingValue: 5 },
    ],
  },
  {
    id: 2,
    surveyId: 1,
    respondentId: 2,
    submittedAt: '2026-12-02T12:00:00.000Z',
    answers: [
      { questionId: 11, optionId: 101 },
      { questionId: 12, optionIds: [202] },
      { questionId: 13, ratingValue: 4 },
    ],
  },
  {
    id: 3,
    surveyId: 1,
    respondentId: 3,
    submittedAt: '2026-12-03T23:59:59.999Z',
    answers: [
      { questionId: 11, optionId: 102 },
      { questionId: 12, optionIds: [203] },
      { questionId: 13, ratingValue: 3 },
    ],
  },
  {
    id: 4,
    surveyId: 1,
    respondentId: 4,
    submittedAt: '2026-12-04T00:00:00.000Z',
    answers: [
      { questionId: 11, optionId: 101 },
      { questionId: 12, optionIds: [201] },
      { questionId: 13, ratingValue: 5 },
    ],
  },
];

describe('F-14 filter and aggregation helper unit tests', () => {
  it('F-14 unit: UTC dates are inclusive at from 00:00Z and to at the following midnight UTC, independent of the host time zone', async () => {
    const helpers = await loadAnalysisHelpers();
    const utcDateRange = requireFunction(helpers, 'utcDateRange');

    const range = utcDateRange('2026-12-01', '2026-12-03');
    expect(range.gte).toBeInstanceOf(Date);
    expect(range.gte.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(range.lt).toBeInstanceOf(Date);
    expect(range.lt.toISOString()).toBe('2026-12-04T00:00:00.000Z');

    expect(utcDateRange('2026-12-01', undefined).gte.toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
    expect(utcDateRange('2026-12-01', undefined).lt).toBeNull();
    expect(utcDateRange(undefined, '2026-12-03').gte).toBeNull();
    expect(utcDateRange(undefined, '2026-12-03').lt.toISOString()).toBe(
      '2026-12-04T00:00:00.000Z',
    );

    expect(() => utcDateRange('2026-12-04', '2026-12-03')).toThrow();
    expect(() => utcDateRange('2026-13-01', undefined)).toThrow();
    expect(() => utcDateRange('not-a-date', undefined)).toThrow();
  });

  it('F-14 unit: answer filters AND across question IDs and OR within values, and multi-select matches any selected option', async () => {
    const helpers = await loadAnalysisHelpers();
    const filterResponses = requireFunction(helpers, 'filterResponses');

    const singleOrMulti = filterResponses(RESPONSES, {
      answerFilters: [
        { questionId: 11, values: [101] },
        { questionId: 12, values: [201, 202] },
      ],
    });
    expect(singleOrMulti.map((response) => response.id)).toEqual([1, 2, 4]);

    const multiAny = filterResponses(RESPONSES, {
      answerFilters: [{ questionId: 12, values: [203] }],
    });
    expect(multiAny.map((response) => response.id)).toEqual([3]);

    const rating = filterResponses(RESPONSES, {
      answerFilters: [{ questionId: 13, values: [4] }],
    });
    expect(rating.map((response) => response.id)).toEqual([2]);

    const andAcrossQuestions = filterResponses(RESPONSES, {
      answerFilters: [
        { questionId: 11, values: [101] },
        { questionId: 13, values: [4] },
      ],
    });
    expect(andAcrossQuestions.map((response) => response.id)).toEqual([2]);
  });

  it('F-14 unit: date filtering uses inclusive UTC calendar days and combines with answer filters', async () => {
    const helpers = await loadAnalysisHelpers();
    const filterResponses = requireFunction(helpers, 'filterResponses');

    const dateOnly = filterResponses(RESPONSES, { from: '2026-12-01', to: '2026-12-03' });
    expect(dateOnly.map((response) => response.id)).toEqual([1, 2, 3]);

    const combined = filterResponses(RESPONSES, {
      from: '2026-12-01',
      to: '2026-12-03',
      answerFilters: [
        { questionId: 11, values: [101] },
        { questionId: 12, values: [201] },
      ],
    });
    expect(combined.map((response) => response.id)).toEqual([1]);
  });

  it('F-14 unit: filtered aggregation uses the filtered count as denominator and multi-select percentages may exceed 100%', async () => {
    const helpers = await loadAnalysisHelpers();
    const filterResponses = requireFunction(helpers, 'filterResponses');

    const filtered = filterResponses(RESPONSES, {
      answerFilters: [{ questionId: 11, values: [101] }],
    });
    const summary = aggregate(SURVEY, filtered);

    expect(summary.responseCount).toBe(3);
    const single = summary.questions.find((question) => question.questionId === 11);
    expect(single.options.find((option) => option.optionId === 101).count).toBe(3);
    expect(single.options.find((option) => option.optionId === 101).percent).toBe(100);
    expect(single.options.find((option) => option.optionId === 102).percent).toBe(0);

    const multi = summary.questions.find((question) => question.questionId === 12);
    const multiPercents = multi.options.map((option) => option.percent);
    expect(multiPercents).toEqual([66.7, 66.7, 0]);
    expect(multiPercents.reduce((sum, percent) => sum + percent, 0)).toBeGreaterThan(100);

    const rating = summary.questions.find((question) => question.questionId === 13);
    expect(rating.distribution).toEqual({ 1: 0, 2: 0, 3: 0, 4: 1, 5: 2 });
    expect(rating.average).toBe(4.67);
  });

  it('F-14 unit: anonymous minimum defaults to 5, never drops below 5, and suppresses only anonymous results below the threshold', async () => {
    const helpers = await loadAnalysisHelpers();
    const resolveAnonymousAnalysisMin = requireFunction(helpers, 'resolveAnonymousAnalysisMin');
    const shouldSuppressAnalysis = requireFunction(helpers, 'shouldSuppressAnalysis');

    expect(resolveAnonymousAnalysisMin(undefined)).toBe(5);
    expect(resolveAnonymousAnalysisMin(null)).toBe(5);
    expect(resolveAnonymousAnalysisMin(4)).toBe(5);
    expect(resolveAnonymousAnalysisMin(3)).toBe(5);
    expect(resolveAnonymousAnalysisMin(5)).toBe(5);
    expect(resolveAnonymousAnalysisMin(7)).toBe(7);

    expect(shouldSuppressAnalysis({ mode: 'anonymous', responseCount: 0, minResponses: 5 })).toBe(true);
    expect(shouldSuppressAnalysis({ mode: 'anonymous', responseCount: 4, minResponses: 5 })).toBe(true);
    expect(shouldSuppressAnalysis({ mode: 'anonymous', responseCount: 5, minResponses: 5 })).toBe(false);
    expect(shouldSuppressAnalysis({ mode: 'identified', responseCount: 0, minResponses: 5 })).toBe(false);
    expect(shouldSuppressAnalysis({ mode: 'identified', responseCount: 4, minResponses: 5 })).toBe(false);
  });
});
