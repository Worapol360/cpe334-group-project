import { describe, expect, it } from 'vitest';
import { validateSurveyInput } from '../../src/domain/survey.js';

const VALID_EDIT = {
  title: 'Course CPE334 feedback (week 11)',
  description: 'Revised',
  questions: [
    {
      text: 'Pick the best topic',
      type: 'single_choice',
      options: ['Git', 'Testing', 'CI/CD'],
    },
    { text: 'Rate the lab', type: 'rating' },
  ],
};

function twentyOneQuestions() {
  return Array.from({ length: 21 }, (_, i) => ({
    text: `Question ${i + 1}`,
    type: 'rating',
  }));
}

describe('F-06 Draft Survey Management Unit Tests (BR-05 re-applied on edit)', () => {
  it('TC-F06-02 (unit part): validateSurveyInput accepts the valid edited body and rejects "", 0 questions, 21 questions and a 1-option single_choice with the offending field names', () => {
    const valid = validateSurveyInput(VALID_EDIT);
    expect(valid.valid).toBe(true);
    expect(valid.title).toBe(VALID_EDIT.title);
    expect(valid.questions).toHaveLength(2);

    const emptyTitle = validateSurveyInput({ ...VALID_EDIT, title: '' });
    expect(emptyTitle.valid).toBe(false);
    expect(emptyTitle.fields).toContainEqual(expect.objectContaining({ field: 'title' }));

    const whitespaceTitle = validateSurveyInput({ ...VALID_EDIT, title: '   ' });
    expect(whitespaceTitle.valid).toBe(false);
    expect(whitespaceTitle.fields).toContainEqual(expect.objectContaining({ field: 'title' }));

    const noQuestions = validateSurveyInput({ ...VALID_EDIT, questions: [] });
    expect(noQuestions.valid).toBe(false);
    expect(noQuestions.fields).toContainEqual(expect.objectContaining({ field: 'questions' }));

    const tooMany = validateSurveyInput({ ...VALID_EDIT, questions: twentyOneQuestions() });
    expect(tooMany.valid).toBe(false);
    expect(tooMany.fields).toContainEqual(expect.objectContaining({ field: 'questions' }));

    const oneOption = validateSurveyInput({
      ...VALID_EDIT,
      questions: [
        { text: 'Pick one', type: 'single_choice', options: ['only option'] },
      ],
    });
    expect(oneOption.valid).toBe(false);
    expect(oneOption.fields).toContainEqual(
      expect.objectContaining({ field: 'questions[0].options' }),
    );
  });
});
