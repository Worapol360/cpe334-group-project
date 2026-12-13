import { describe, expect, it } from 'vitest';

describe('F-11 response history projection unit tests', () => {
  it('TC-F11-10: filters to the respondent, sorts newest-first with id tie-breaking, and returns only history fields', async () => {
    const responseDomain = await import('../../src/domain/response.js');
    const projectResponseHistory = responseDomain.projectResponseHistory;
    expect(projectResponseHistory).toBeTypeOf('function');
    if (typeof projectResponseHistory !== 'function') return;

    const timestamp = new Date('2026-12-10T12:00:00.000Z');
    const projected = projectResponseHistory({
      respondentId: 7,
      rows: [
        {
          id: 11,
          respondentId: 7,
          surveyId: 31,
          survey: { title: 'Older response' },
          submittedAt: new Date('2026-12-09T12:00:00.000Z'),
          answers: [{ text: 'private answer' }],
        },
        {
          id: 16,
          respondentId: 7,
          surveyId: 32,
          survey: { title: 'Newer tie, lower id' },
          submittedAt: timestamp,
          answers: [{ text: 'private answer' }],
        },
        {
          id: 17,
          respondentId: 7,
          surveyId: 33,
          survey: { title: 'Newer tie, higher id' },
          submittedAt: timestamp,
          answers: [{ text: 'private answer' }],
        },
        {
          id: 99,
          respondentId: 8,
          surveyId: 34,
          survey: { title: 'Other respondent' },
          submittedAt: new Date('2026-12-11T12:00:00.000Z'),
          answers: [{ text: 'private answer' }],
        },
      ],
    });

    expect(projected).toEqual([
      {
        responseId: 17,
        surveyId: 33,
        title: 'Newer tie, higher id',
        submittedAt: timestamp.toISOString(),
      },
      {
        responseId: 16,
        surveyId: 32,
        title: 'Newer tie, lower id',
        submittedAt: timestamp.toISOString(),
      },
      {
        responseId: 11,
        surveyId: 31,
        title: 'Older response',
        submittedAt: '2026-12-09T12:00:00.000Z',
      },
    ]);
    for (const row of projected) {
      expect(Object.keys(row).sort()).toEqual(['responseId', 'submittedAt', 'surveyId', 'title']);
    }
  });
});
