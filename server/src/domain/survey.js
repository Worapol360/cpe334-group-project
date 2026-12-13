/**
 * Survey domain validation according to BR-05 (Specification F-02, F-06, F-07).
 *
 * Rules:
 *  - title: required after trimming, <= 200 characters.
 *  - description: optional, <= 2000 characters.
 *  - questions: 1 to 20 questions.
 *  - question.text: required after trimming, <= 500 characters.
 *  - question.type: in {'single_choice', 'rating', 'free_text', 'multi_select'}.
 *  - question.type in {'single_choice', 'multi_select'}: 2 to 10 options, each non-empty string <= 200 chars.
 *  - question.type === 'rating': no options permitted (scale fixed 1-5).
 *  - question.type === 'free_text': no options permitted.
 *  - question.type === 'multi_select': optional minSelections/maxSelections,
 *    integers with 1 <= min <= max <= option count (defaults 1 and option count).
 *  - client values for ownerId and status are ignored.
 */

const TITLE_MAX = 200;
const DESC_MAX = 2000;
const QUESTIONS_MIN = 1;
const QUESTIONS_MAX = 20;
const QUESTION_TEXT_MAX = 500;
const ALLOWED_QUESTION_TYPES = ['single_choice', 'rating', 'free_text', 'multi_select'];
const CHOICE_TYPES = ['single_choice', 'multi_select'];
const OPTIONS_MIN = 2;
const OPTIONS_MAX = 10;
const OPTION_LABEL_MAX = 200;
const SELECTIONS_MIN = 1;
const ELIGIBILITY_RESPONDENTS_MAX = 200;
const SURVEY_MODES = ['identified', 'anonymous'];

export function validateSurveyMode(value, { allowMissing = false } = {}) {
  if (value === undefined && allowMissing) {
    return { valid: true, mode: 'identified', fields: [] };
  }
  if (!SURVEY_MODES.includes(value)) {
    return {
      valid: false,
      fields: [{ field: 'mode', message: 'Mode must be identified or anonymous' }],
    };
  }
  return { valid: true, mode: value, fields: [] };
}

export function isRespondentEligible(eligibility, respondentId) {
  if (eligibility?.mode === 'all') return true;
  return eligibility?.mode === 'selected' &&
    Array.isArray(eligibility.respondentIds) &&
    eligibility.respondentIds.includes(respondentId);
}

export function validateEligibilityInput(body) {
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const fields = [];
  const allowedModes = ['all', 'selected'];

  if (!allowedModes.includes(source.mode)) {
    fields.push({ field: 'mode', message: 'Mode must be all or selected' });
  }

  if (!Array.isArray(source.respondentIds)) {
    fields.push({ field: 'respondentIds', message: 'Respondent ids must be an array' });
    return { valid: false, fields };
  }

  const respondentIds = source.respondentIds;
  if (source.mode === 'selected') {
    if (respondentIds.length === 0) {
      fields.push({ field: 'respondentIds', message: 'Select at least one respondent' });
    }
    if (respondentIds.length > ELIGIBILITY_RESPONDENTS_MAX) {
      fields.push({
        field: 'respondentIds',
        message: `Select at most ${ELIGIBILITY_RESPONDENTS_MAX} respondents`,
      });
    }
  } else if (source.mode === 'all' && respondentIds.length > 0) {
    fields.push({ field: 'respondentIds', message: 'All mode cannot include respondent ids' });
  }

  respondentIds.forEach((id, index) => {
    if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) {
      fields.push({
        field: `respondentIds[${index}]`,
        message: 'Respondent id must be a positive integer',
      });
    }
  });

  if (new Set(respondentIds).size !== respondentIds.length) {
    fields.push({ field: 'respondentIds', message: 'Respondent ids must be unique' });
  }

  return {
    valid: fields.length === 0,
    fields,
    mode: source.mode,
    respondentIds,
  };
}

function sanitizeSelectionBound(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value)) return { invalid: true };
  return value;
}

export function validateSurveyInput(body) {
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const fields = [];

  // 1. Title validation
  let sanitizedTitle = undefined;
  if (source.title === undefined || source.title === null || typeof source.title !== 'string') {
    fields.push({ field: 'title', message: 'Title is required' });
  } else {
    const trimmedTitle = source.title.trim();
    if (trimmedTitle.length === 0) {
      fields.push({ field: 'title', message: 'Title is required' });
    } else if (trimmedTitle.length > TITLE_MAX) {
      fields.push({
        field: 'title',
        message: `Title must be at most ${TITLE_MAX} characters`,
      });
    } else {
      sanitizedTitle = trimmedTitle;
    }
  }

  // 2. Description validation (optional)
  let sanitizedDescription = null;
  if (source.description !== undefined && source.description !== null) {
    if (typeof source.description !== 'string') {
      fields.push({ field: 'description', message: 'Description must be a string' });
    } else {
      const trimmedDesc = source.description.trim();
      if (trimmedDesc.length > DESC_MAX) {
        fields.push({
          field: 'description',
          message: `Description must be at most ${DESC_MAX} characters`,
        });
      } else {
        sanitizedDescription = trimmedDesc.length > 0 ? trimmedDesc : null;
      }
    }
  }

  // 3. Questions array validation
  const rawQuestions = source.questions;
  const sanitizedQuestions = [];

  if (!Array.isArray(rawQuestions)) {
    fields.push({ field: 'questions', message: 'Questions must be an array' });
  } else if (rawQuestions.length < QUESTIONS_MIN) {
    fields.push({
      field: 'questions',
      message: `Survey must have at least ${QUESTIONS_MIN} question`,
    });
  } else if (rawQuestions.length > QUESTIONS_MAX) {
    fields.push({
      field: 'questions',
      message: `Survey can have at most ${QUESTIONS_MAX} questions`,
    });
  } else {
    rawQuestions.forEach((q, qIndex) => {
      const qPrefix = `questions[${qIndex}]`;
      if (!q || typeof q !== 'object' || Array.isArray(q)) {
        fields.push({ field: qPrefix, message: 'Question must be an object' });
        return;
      }

      // Question text
      let sanitizedQText = undefined;
      if (q.text === undefined || q.text === null || typeof q.text !== 'string') {
        fields.push({ field: `${qPrefix}.text`, message: 'Question text is required' });
      } else {
        const trimmedQText = q.text.trim();
        if (trimmedQText.length === 0) {
          fields.push({ field: `${qPrefix}.text`, message: 'Question text is required' });
        } else if (trimmedQText.length > QUESTION_TEXT_MAX) {
          fields.push({
            field: `${qPrefix}.text`,
            message: `Question text must be at most ${QUESTION_TEXT_MAX} characters`,
          });
        } else {
          sanitizedQText = trimmedQText;
        }
      }

      // Question type
      if (!ALLOWED_QUESTION_TYPES.includes(q.type)) {
        fields.push({
          field: `${qPrefix}.type`,
          message: `Question type must be one of: ${ALLOWED_QUESTION_TYPES.join(', ')}`,
        });
      }

      // Options validation for choice-based question types
      let sanitizedOptions = undefined;
      if (CHOICE_TYPES.includes(q.type)) {
        if (!Array.isArray(q.options)) {
          fields.push({
            field: `${qPrefix}.options`,
            message: `Options must be an array for ${q.type} questions`,
          });
        } else if (q.options.length < OPTIONS_MIN || q.options.length > OPTIONS_MAX) {
          fields.push({
            field: `${qPrefix}.options`,
            message: `Question must have between ${OPTIONS_MIN} and ${OPTIONS_MAX} options`,
          });
        } else {
          sanitizedOptions = [];
          q.options.forEach((opt, optIndex) => {
            const optPrefix = `${qPrefix}.options[${optIndex}]`;
            const labelStr = typeof opt === 'string' ? opt : opt?.label;
            if (typeof labelStr !== 'string' || labelStr.trim().length === 0) {
              fields.push({ field: optPrefix, message: 'Option label is required' });
            } else if (labelStr.trim().length > OPTION_LABEL_MAX) {
              fields.push({
                field: optPrefix,
                message: `Option label must be at most ${OPTION_LABEL_MAX} characters`,
              });
            } else {
              sanitizedOptions.push({
                position: optIndex + 1,
                label: labelStr.trim(),
              });
            }
          });
        }
      } else if (q.type === 'rating') {
        if (q.options !== undefined && q.options !== null) {
          if (!Array.isArray(q.options) || q.options.length > 0) {
            fields.push({
              field: `${qPrefix}.options`,
              message: 'Rating questions cannot have options',
            });
          }
        }
      } else if (q.type === 'free_text') {
        if (q.options !== undefined && q.options !== null) {
          if (!Array.isArray(q.options) || q.options.length > 0) {
            fields.push({
              field: `${qPrefix}.options`,
              message: 'Free text questions cannot have options',
            });
          }
        }
      }

      // Selection bounds (multi_select only)
      let sanitizedMinSelections = null;
      let sanitizedMaxSelections = null;
      if (q.type === 'multi_select') {
        const optionCount = Array.isArray(sanitizedOptions) ? sanitizedOptions.length : 0;
        const min = sanitizeSelectionBound(q.minSelections);
        const max = sanitizeSelectionBound(q.maxSelections);

        if (min && min.invalid) {
          fields.push({
            field: `${qPrefix}.minSelections`,
            message: 'minSelections must be an integer',
          });
        } else if (min !== null && min < SELECTIONS_MIN) {
          fields.push({
            field: `${qPrefix}.minSelections`,
            message: `minSelections must be at least ${SELECTIONS_MIN}`,
          });
        }

        if (max && max.invalid) {
          fields.push({
            field: `${qPrefix}.maxSelections`,
            message: 'maxSelections must be an integer',
          });
        } else if (max !== null && max < SELECTIONS_MIN) {
          fields.push({
            field: `${qPrefix}.maxSelections`,
            message: `maxSelections must be at least ${SELECTIONS_MIN}`,
          });
        }

        if (typeof min === 'number' && typeof max === 'number' && min > max) {
          fields.push({
            field: `${qPrefix}.minSelections`,
            message: 'minSelections must be at most maxSelections',
          });
        }

        if (typeof min === 'number' && min > optionCount) {
          fields.push({
            field: `${qPrefix}.minSelections`,
            message: `minSelections must be at most the number of options (${optionCount})`,
          });
        }

        if (typeof max === 'number' && max > optionCount) {
          fields.push({
            field: `${qPrefix}.maxSelections`,
            message: `maxSelections must be at most the number of options (${optionCount})`,
          });
        }

        sanitizedMinSelections = typeof min === 'number' ? min : null;
        sanitizedMaxSelections = typeof max === 'number' ? max : null;
      }

      if (fields.length === 0) {
        sanitizedQuestions.push({
          position: qIndex + 1,
          text: sanitizedQText,
          type: q.type,
          options: sanitizedOptions || [],
          minSelections: sanitizedMinSelections,
          maxSelections: sanitizedMaxSelections,
        });
      }
    });
  }

  const valid = fields.length === 0;

  return {
    valid,
    fields,
    title: sanitizedTitle,
    description: sanitizedDescription,
    questions: valid ? sanitizedQuestions : undefined,
  };
}
