import { describe, expect, it } from 'vitest';

describe('F-10 raw-response policy unit tests', () => {
  it('TC-F10-11: policy allows the owning owner for published/closed surveys (updated by F-12, see CHG-13)', async () => {
    const publication = await import('../../src/domain/publication.js');
    const canViewRawResponses = publication.canViewRawResponses;
    expect(canViewRawResponses).toBeTypeOf('function');
    if (typeof canViewRawResponses !== 'function') return;

    const owner = { id: 7, role: 'owner' };
    const survey = { ownerId: 7, status: 'published', mode: 'identified' };
    expect(canViewRawResponses({ actor: owner, survey })).toBe(true);
    expect(
      canViewRawResponses({
        actor: owner,
        survey: { ...survey, status: 'closed' },
      }),
    ).toBe(true);
    expect(
      canViewRawResponses({
        actor: owner,
        survey: { ...survey, status: 'draft' },
      }),
    ).toBe(false);
    expect(
      canViewRawResponses({
        actor: { ...owner, id: 8 },
        survey,
      }),
    ).toBe(false);
    expect(
      canViewRawResponses({
        actor: { ...owner, role: 'respondent' },
        survey,
      }),
    ).toBe(false);
    expect(
      canViewRawResponses({
        actor: owner,
        survey: { ...survey, mode: 'anonymous' },
      }),
    ).toBe(true);
    expect(
      canViewRawResponses({
        actor: owner,
        survey: { ...survey, mode: 'unsupported' },
      }),
    ).toBe(false);
  });
});
