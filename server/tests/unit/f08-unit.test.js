import { describe, expect, it } from 'vitest';

const STATUSES = ['draft', 'published', 'closed'];

describe('F-08 Close Survey Unit Tests', () => {
  it('TC-F08-10: transition function over all 9 pairs allows only draft->published and published->closed', async () => {
    const { canTransition } = await import('../../src/domain/publication.js');
    const allowed = [];

    for (const from of STATUSES) {
      for (const to of STATUSES) {
        const result = canTransition(from, to);
        if (result) allowed.push(`${from}->${to}`);
        expect(result).toBe(
          (from === 'draft' && to === 'published') ||
            (from === 'published' && to === 'closed'),
        );
      }
    }

    expect(allowed).toEqual(['draft->published', 'published->closed']);
  });
});
