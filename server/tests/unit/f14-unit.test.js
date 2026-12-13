import { describe, expect, it } from 'vitest';

async function loadAnalysisHelpers() {
  return import('../../src/api/routes/ownerSurveys.js');
}

const SAMPLE_SURVEY = {
  id: 31,
  mode: 'identified',
  status: 'published',
  questions: [
    {
      id: 101,
      position: 1,
      text: 'Pick a topic',
      type: 'single_choice',
      options: [
        { id: 501, position: 1, label: 'Git' },
        { id: 502, position: 2, label: 'Testing' },
      ],
    },
    {
      id: 102,
      position: 2,
      text: 'Select tools',
      type: 'multi_select',
      options: [
        { id: 601, position: 1, label: 'Vitest' },
        { id: 602, position: 2, label: 'Playwright' },
        { id: 603, position: 3, label: 'Docker' },
      ],
    },
    {
      id: 103,
      position: 3,
      text: 'Rate the lab',
      type: 'rating',
      options: [],
    },
    {
      id: 104,
      position: 4,
      text: 'Comments',
      type: 'free_text',
      options: [],
    },
  ],
};

describe('F-14 analysis filter parsing and suppression unit tests', () => {
  it('TC-F14-02: parseAnalysisFilters converts inclusive UTC calendar dates into exact UTC instants', async () => {
    const { parseAnalysisFilters } = await loadAnalysisHelpers();
    expect(typeof parseAnalysisFilters).toBe('function');

    const result = parseAnalysisFilters(
      { from: '2026-12-01', to: '2026-12-03' },
      SAMPLE_SURVEY,
    );
    expect(result.valid).toBe(true);
    expect(result.from).toBe('2026-12-01');
    expect(result.to).toBe('2026-12-03');
    expect(result.fromUtcStart.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(result.toUtcExclusiveEnd.toISOString()).toBe('2026-12-04T00:00:00.000Z');
    expect(result.answerFilters).toEqual([]);
  });

  it('TC-F14-05: parseAnalysisFilters rejects invalid dates, reversed ranges, bad JSON, free_text, duplicates and foreign IDs', async () => {
    const { parseAnalysisFilters } = await loadAnalysisHelpers();
    expect(typeof parseAnalysisFilters).toBe('function');

    const invalidCases = [
      { query: { from: '2026-02-29' }, expectedField: 'from' },
      { query: { to: '2026-13-01' }, expectedField: 'to' },
      { query: { from: '2026/12/01' }, expectedField: 'from' },
      { query: { from: '2026-12-10', to: '2026-12-01' }, expectedField: 'from' },
      { query: { answerFilters: '{not-json' }, expectedField: 'answerFilters' },
      { query: { answerFilters: '[]' }, expectedField: 'answerFilters' },
      {
        query: {
          answerFilters: JSON.stringify(
            Array.from({ length: 21 }, (_, idx) => ({ questionId: idx + 1, values: [1] })),
          ),
        },
        expectedField: 'answerFilters',
      },
      {
        query: { answerFilters: JSON.stringify([{ questionId: 104, values: [1] }]) },
        expectedField: 'answerFilters[0].questionId',
      },
      {
        query: { answerFilters: JSON.stringify([{ questionId: 999, values: [501] }]) },
        expectedField: 'answerFilters[0].questionId',
      },
      {
        query: {
          answerFilters: JSON.stringify([
            { questionId: 101, values: [501] },
            { questionId: 101, values: [502] },
          ]),
        },
        expectedField: 'answerFilters[1].questionId',
      },
      {
        query: { answerFilters: JSON.stringify([{ questionId: 101, values: [601] }]) },
        expectedField: 'answerFilters[0].values',
      },
      {
        query: { answerFilters: JSON.stringify([{ questionId: 101, values: [501, 501] }]) },
        expectedField: 'answerFilters[0].values',
      },
      {
        query: { answerFilters: JSON.stringify([{ questionId: 103, values: [0] }]) },
        expectedField: 'answerFilters[0].values',
      },
      {
        query: { answerFilters: JSON.stringify([{ questionId: 103, values: [6] }]) },
        expectedField: 'answerFilters[0].values',
      },
      {
        query: { answerFilters: JSON.stringify([{ questionId: 103, values: ['4'] }]) },
        expectedField: 'answerFilters[0].values',
      },
      { query: { page: '1' }, expectedField: 'page' },
    ];

    for (const { query, expectedField } of invalidCases) {
      const res = parseAnalysisFilters(query, SAMPLE_SURVEY);
      expect(res.valid).toBe(false);
      expect(res.fields.some((entry) => entry.field === expectedField)).toBe(true);
    }
  });

  it('TC-F14-08 / TC-F14-09: ANONYMOUS_ANALYSIS_MIN_RESPONSES defaults to 5, never drops below 5, and suppresses only anonymous < 5', async () => {
    const {
      ANONYMOUS_ANALYSIS_MIN_RESPONSES,
      resolveAnonymousMinResponses,
      shouldSuppressAnonymousAnalysis,
    } = await loadAnalysisHelpers();

    expect(ANONYMOUS_ANALYSIS_MIN_RESPONSES).toBe(5);
    expect(typeof resolveAnonymousMinResponses).toBe('function');
    expect(typeof shouldSuppressAnonymousAnalysis).toBe('function');

    expect(resolveAnonymousMinResponses(undefined)).toBe(5);
    expect(resolveAnonymousMinResponses(0)).toBe(5);
    expect(resolveAnonymousMinResponses(4)).toBe(5);
    expect(resolveAnonymousMinResponses(-2)).toBe(5);
    expect(resolveAnonymousMinResponses('invalid')).toBe(5);
    expect(resolveAnonymousMinResponses(7)).toBe(7);

    for (const count of [0, 1, 4]) {
      expect(shouldSuppressAnonymousAnalysis('anonymous', count)).toBe(true);
      expect(shouldSuppressAnonymousAnalysis('identified', count)).toBe(false);
    }
    expect(shouldSuppressAnonymousAnalysis('anonymous', 5)).toBe(false);
    expect(shouldSuppressAnonymousAnalysis('anonymous', 12)).toBe(false);
  });

  it('TC-F14-10: parseAnalysisFilters rejects date parameters on anonymous surveys with a fields[] entry per parameter', async () => {
    const { parseAnalysisFilters } = await loadAnalysisHelpers();
    expect(typeof parseAnalysisFilters).toBe('function');

    const anonSurvey = { ...SAMPLE_SURVEY, mode: 'anonymous' };

    const onlyFrom = parseAnalysisFilters({ from: '2026-12-01' }, anonSurvey);
    expect(onlyFrom.valid).toBe(false);
    expect(onlyFrom.fields.map((f) => f.field)).toEqual(['from']);

    const onlyTo = parseAnalysisFilters({ to: '2026-12-03' }, anonSurvey);
    expect(onlyTo.valid).toBe(false);
    expect(onlyTo.fields.map((f) => f.field)).toEqual(['to']);

    const both = parseAnalysisFilters({ from: '2026-12-01', to: '2026-12-03' }, anonSurvey);
    expect(both.valid).toBe(false);
    expect(both.fields.map((f) => f.field)).toEqual(['from', 'to']);
  });
});
