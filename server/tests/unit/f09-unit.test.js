import { describe, expect, it } from 'vitest';
import * as surveyDomain from '../../src/domain/survey.js';

describe('F-09 Respondent Eligibility Unit Tests', () => {
  it('TC-F09-10: eligibility predicate allows all mode and selected members, but rejects non-members', () => {
    expect(typeof surveyDomain.isRespondentEligible).toBe('function');

    const isRespondentEligible = surveyDomain.isRespondentEligible;
    expect(isRespondentEligible({ mode: 'all', respondentIds: [] }, 41)).toBe(true);
    expect(isRespondentEligible({ mode: 'selected', respondentIds: [41, 52] }, 41)).toBe(true);
    expect(isRespondentEligible({ mode: 'selected', respondentIds: [41, 52] }, 99)).toBe(false);
  });
});
