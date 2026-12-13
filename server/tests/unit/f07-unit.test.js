import { describe, expect, it } from 'vitest';
import { validateSurveyInput } from '../../src/domain/survey.js';
import { validateResponse } from '../../src/domain/response.js';

const FREE_TEXT_SURVEY = {
  id: 1,
  title: 'F-07 free_text unit fixture',
  questions: [
    {
      id: 101,
      surveyId: 1,
      position: 1,
      text: 'What should we improve?',
      type: 'free_text',
      options: [],
    },
  ],
};

const MULTI_SURVEY = {
  id: 2,
  title: 'F-07 multi_select unit fixture',
  questions: [
    {
      id: 102,
      surveyId: 2,
      position: 1,
      text: 'Which topics did you like?',
      type: 'multi_select',
      options: [
        { id: 201, questionId: 102, position: 1, label: 'Git' },
        { id: 202, questionId: 102, position: 2, label: 'Testing' },
        { id: 203, questionId: 102, position: 3, label: 'CI/CD' },
      ],
      minSelections: 1,
      maxSelections: 3,
    },
  ],
};

const STRICT_MULTI_SURVEY = {
  id: 3,
  title: 'F-07 strict multi_select unit fixture',
  questions: [
    {
      id: 103,
      surveyId: 3,
      position: 1,
      text: 'Pick at least three',
      type: 'multi_select',
      options: [
        { id: 501, questionId: 103, position: 1, label: 'A' },
        { id: 502, questionId: 103, position: 2, label: 'B' },
        { id: 503, questionId: 103, position: 3, label: 'C' },
        { id: 504, questionId: 103, position: 4, label: 'D' },
      ],
      minSelections: 3,
      maxSelections: 3,
    },
  ],
};

// An option id that belongs to a different survey/question entirely.
const FOREIGN_OPTION_ID = 401;

function multiSelectBody(optionCount, bounds = {}) {
  return {
    title: 'F-07 multi_select definition',
    questions: [
      {
        text: 'Which topics did you like?',
        type: 'multi_select',
        options: Array.from({ length: optionCount }, (_, i) => `Topic ${i + 1}`),
        ...bounds,
      },
    ],
  };
}

describe('F-07 Additional Question Types Unit Tests', () => {
  it('TC-F07-02 (unit part): multi_select with 1, 2, 10 and 11 options -> reject, accept, accept, reject', () => {
    const one = validateSurveyInput(multiSelectBody(1));
    expect(one.valid).toBe(false);
    expect(one.fields).toContainEqual(
      expect.objectContaining({ field: 'questions[0].options' }),
    );

    const two = validateSurveyInput(multiSelectBody(2));
    expect(two.valid).toBe(true);
    expect(two.questions).toHaveLength(1);
    expect(two.questions[0].type).toBe('multi_select');
    expect(two.questions[0].options).toHaveLength(2);

    const ten = validateSurveyInput(multiSelectBody(10));
    expect(ten.valid).toBe(true);
    expect(ten.questions[0].options).toHaveLength(10);

    const eleven = validateSurveyInput(multiSelectBody(11));
    expect(eleven.valid).toBe(false);
    expect(eleven.fields).toContainEqual(
      expect.objectContaining({ field: 'questions[0].options' }),
    );
  });

  it('TC-F07-07: minSelections > maxSelections, maxSelections > optionCount and minSelections = 0 -> 422 naming the selection bounds', () => {
    const inverted = validateSurveyInput(multiSelectBody(3, { minSelections: 4, maxSelections: 2 }));
    expect(inverted.valid).toBe(false);
    expect(inverted.fields.length).toBeGreaterThan(0);
    expect(JSON.stringify(inverted.fields)).toMatch(
      /minSelections|maxSelections|min.*max|max.*min/i,
    );

    const aboveOptions = validateSurveyInput(multiSelectBody(3, { minSelections: 1, maxSelections: 4 }));
    expect(aboveOptions.valid).toBe(false);
    expect(aboveOptions.fields.length).toBeGreaterThan(0);
    expect(JSON.stringify(aboveOptions.fields)).toMatch(
      /minSelections|maxSelections|min.*max|max.*min/i,
    );

    const zeroMin = validateSurveyInput(multiSelectBody(3, { minSelections: 0, maxSelections: 3 }));
    expect(zeroMin.valid).toBe(false);
    expect(zeroMin.fields.length).toBeGreaterThan(0);
    expect(JSON.stringify(zeroMin.fields)).toMatch(
      /minSelections|maxSelections|min.*max|max.*min/i,
    );
  });

  it('TC-F07-08 (unit part): single_choice with 1 option and rating values 0, 6, 3.5 and "a" are still rejected exactly as in Sprint 1', () => {
    const oneOption = validateSurveyInput({
      title: 'Regression fixture',
      questions: [{ text: 'Pick one', type: 'single_choice', options: ['only option'] }],
    });
    expect(oneOption.valid).toBe(false);
    expect(oneOption.fields).toContainEqual(
      expect.objectContaining({ field: 'questions[0].options' }),
    );

    const ratingSurvey = {
      id: 9,
      title: 'Rating regression fixture',
      questions: [
        { id: 901, surveyId: 9, position: 1, text: 'Rate the lab', type: 'rating', options: [] },
      ],
    };

    for (const ratingValue of [0, 6, 3.5, 'a']) {
      const result = validateResponse(ratingSurvey, {
        answers: [{ questionId: 901, ratingValue }],
      });
      expect(result.valid, `rating ${JSON.stringify(ratingValue)} must be rejected`).toBe(false);
      expect(result.fields.length).toBeGreaterThan(0);
    }

    const validRating = validateResponse(ratingSurvey, {
      answers: [{ questionId: 901, ratingValue: 3 }],
    });
    expect(validRating.valid).toBe(true);
  });

  it('TC-F07-13 (free_text): validateResponse accepts trimmed, bounded text and rejects empty, whitespace-only and over-long answers', () => {
    const accepted = validateResponse(FREE_TEXT_SURVEY, {
      answers: [{ questionId: 101, text: '  hello  ' }],
    });
    expect(accepted.valid).toBe(true);
    expect(accepted.answers).toContainEqual(
      expect.objectContaining({ questionId: 101, text: 'hello' }),
    );

    const thousand = validateResponse(FREE_TEXT_SURVEY, {
      answers: [{ questionId: 101, text: 'x'.repeat(1000) }],
    });
    expect(thousand.valid).toBe(true);

    const empty = validateResponse(FREE_TEXT_SURVEY, {
      answers: [{ questionId: 101, text: '' }],
    });
    expect(empty.valid).toBe(false);
    expect(empty.fields.length).toBeGreaterThan(0);

    const whitespace = validateResponse(FREE_TEXT_SURVEY, {
      answers: [{ questionId: 101, text: '   ' }],
    });
    expect(whitespace.valid).toBe(false);
    expect(whitespace.fields.length).toBeGreaterThan(0);

    const tooLong = validateResponse(FREE_TEXT_SURVEY, {
      answers: [{ questionId: 101, text: 'x'.repeat(1001) }],
    });
    expect(tooLong.valid).toBe(false);
    expect(tooLong.fields.length).toBeGreaterThan(0);

    const missing = validateResponse(FREE_TEXT_SURVEY, { answers: [{ questionId: 101 }] });
    expect(missing.valid).toBe(false);
  });

  it('TC-F07-13 (multi_select): validateResponse accepts in-bounds unique option ids and rejects duplicate, unknown, foreign and out-of-range selections', () => {
    const one = validateResponse(MULTI_SURVEY, {
      answers: [{ questionId: 102, optionIds: [201] }],
    });
    expect(one.valid).toBe(true);
    expect(one.answers).toContainEqual(
      expect.objectContaining({ questionId: 102, optionIds: [201] }),
    );

    const all = validateResponse(MULTI_SURVEY, {
      answers: [{ questionId: 102, optionIds: [201, 202, 203] }],
    });
    expect(all.valid).toBe(true);
    expect(all.answers).toContainEqual(
      expect.objectContaining({ questionId: 102, optionIds: [201, 202, 203] }),
    );

    const duplicate = validateResponse(MULTI_SURVEY, {
      answers: [{ questionId: 102, optionIds: [201, 201] }],
    });
    expect(duplicate.valid).toBe(false);
    expect(duplicate.fields.length).toBeGreaterThan(0);

    const unknown = validateResponse(MULTI_SURVEY, {
      answers: [{ questionId: 102, optionIds: [999999] }],
    });
    expect(unknown.valid).toBe(false);
    expect(unknown.fields.length).toBeGreaterThan(0);

    const foreign = validateResponse(MULTI_SURVEY, {
      answers: [{ questionId: 102, optionIds: [FOREIGN_OPTION_ID] }],
    });
    expect(foreign.valid).toBe(false);
    expect(foreign.fields.length).toBeGreaterThan(0);

    const belowMin = validateResponse(STRICT_MULTI_SURVEY, {
      answers: [{ questionId: 103, optionIds: [501, 502] }],
    });
    expect(belowMin.valid).toBe(false);
    expect(belowMin.fields.length).toBeGreaterThan(0);

    const aboveMax = validateResponse(STRICT_MULTI_SURVEY, {
      answers: [{ questionId: 103, optionIds: [501, 502, 503, 504] }],
    });
    expect(aboveMax.valid).toBe(false);
    expect(aboveMax.fields.length).toBeGreaterThan(0);
  });
});
