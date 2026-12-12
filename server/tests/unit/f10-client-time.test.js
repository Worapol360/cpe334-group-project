import { afterEach, describe, expect, it } from 'vitest';
import { formatSubmittedAt } from '../../../client/src/pages/OwnerSurveyResponses.jsx';

const originalTimezone = process.env.TZ;

afterEach(() => {
  if (originalTimezone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = originalTimezone;
  }
});

describe('F-10 client submitted-time formatting', () => {
  it('TC-F10-17: formats an ISO UTC timestamp in the configured local timezone', () => {
    process.env.TZ = 'Asia/Bangkok';

    expect(formatSubmittedAt('2026-06-15T08:30:00.000Z')).toBe('2026-06-15 15:30:00');
  });
});
