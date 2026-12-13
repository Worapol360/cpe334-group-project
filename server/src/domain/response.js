/**
 * Response domain validation according to BR-06 (Specification F-04, F-07).
 *
 * Rules:
 * - survey must have questions.
 * - body must contain an answers array.
 * - every question of the survey must have exactly one answer (no missing, no duplicate).
 * - no answers for foreign questionIds (questions not in this survey).
 * - for single_choice question:
 *   - optionId must be an integer matching an option belonging to that question.
 *   - ratingValue must be null/undefined.
 * - for rating question:
 *   - ratingValue must be an integer between 1 and 5.
 *   - optionId must be null/undefined.
 * - for free_text question:
 *   - text must be a non-empty string after trimming, at most 1000 characters.
 * - for multi_select question:
 *   - optionIds must be an array of distinct integers matching options of that question.
 *   - the number of selections must respect minSelections/maxSelections
 *     (defaults: 1 and the number of options).
 */

const FREE_TEXT_MAX = 1000;
const SELECTIONS_MIN = 1;

export function projectResponseHistory({ rows, respondentId }) {
  return rows
    .filter((row) => row.mode === 'anonymous' || row.respondentId === respondentId)
    .slice()
    .sort((left, right) => {
      const leftTime = left.mode === 'anonymous' ? left.participatedAt : left.submittedAt;
      const rightTime = right.mode === 'anonymous' ? right.participatedAt : right.submittedAt;
      const bySubmittedAt = new Date(rightTime).getTime() - new Date(leftTime).getTime();
      if (bySubmittedAt) return bySubmittedAt;
      if (left.mode !== 'anonymous' && right.mode !== 'anonymous') return right.id - left.id;
      return right.surveyId - left.surveyId;
    })
    .map((row) => row.mode === 'anonymous'
      ? {
          surveyId: row.surveyId,
          title: row.survey.title,
          participatedOn: new Date(row.participatedAt).toISOString().slice(0, 10),
          mode: 'anonymous',
          detailAvailable: false,
        }
      : {
          responseId: row.id,
          surveyId: row.surveyId,
          title: row.survey.title,
          submittedAt: new Date(row.submittedAt).toISOString(),
        });
}

function registerIfClean(fields, prefix, answersByQuestionId, qId, value) {
  if (fields.length === 0 || !fields.some((f) => f.field.startsWith(prefix))) {
    answersByQuestionId.set(qId, value);
  }
}

export function validateResponse(survey, body) {
  const fields = [];
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const rawAnswers = source.answers;

  const surveyQuestions = Array.isArray(survey?.questions) ? survey.questions : [];
  const questionMap = new Map();
  for (const q of surveyQuestions) {
    questionMap.set(q.id, q);
  }

  if (!Array.isArray(rawAnswers)) {
    fields.push({
      field: 'answers',
      message: 'Answers must be an array',
    });
    return { valid: false, fields };
  }

  // Track answers provided per question
  const answersByQuestionId = new Map();
  const sanitizedAnswers = [];

  for (let i = 0; i < rawAnswers.length; i++) {
    const ans = rawAnswers[i];
    const prefix = `answers[${i}]`;

    if (!ans || typeof ans !== 'object' || Array.isArray(ans)) {
      fields.push({ field: prefix, message: 'Answer must be an object' });
      continue;
    }

    const { questionId, optionId, ratingValue } = ans;

    if (questionId === undefined || questionId === null || typeof questionId !== 'number' || !Number.isInteger(questionId)) {
      fields.push({ field: `${prefix}.questionId`, message: 'Question ID is required and must be an integer' });
      continue;
    }

    const qId = questionId;
    const question = questionMap.get(qId);

    if (!question) {
      fields.push({
        field: `${prefix}.questionId`,
        message: `Question ${qId} does not belong to survey ${survey?.id}`,
      });
      continue;
    }

    if (answersByQuestionId.has(qId)) {
      fields.push({
        field: `${prefix}.questionId`,
        message: `Duplicate answer for question ${qId}: "${question.text}"`,
      });
      continue;
    }

    // Validate by question type
    if (question.type === 'single_choice') {
      if (optionId === undefined || optionId === null) {
        fields.push({
          field: `${prefix}.optionId`,
          message: `Option is required for single_choice question ${qId}: "${question.text}"`,
        });
      } else if (typeof optionId !== 'number' || !Number.isInteger(optionId)) {
        fields.push({
          field: `${prefix}.optionId`,
          message: `Option ID must be an integer for question ${qId}`,
        });
      } else {
        const optId = optionId;
        const validOption = Array.isArray(question.options) && question.options.some((o) => o.id === optId);
        if (!validOption) {
          fields.push({
            field: `${prefix}.optionId`,
            message: `Option ${optId} is not a valid option for question ${qId}: "${question.text}"`,
          });
        }
      }

      if (ratingValue !== undefined && ratingValue !== null) {
        fields.push({
          field: `${prefix}.ratingValue`,
          message: `Rating value must not be provided for single_choice question ${qId}`,
        });
      }

      if (fields.length === 0 || !fields.some((f) => f.field.startsWith(prefix))) {
        answersByQuestionId.set(qId, {
          questionId: qId,
          optionId,
          ratingValue: null,
        });
      }
    } else if (question.type === 'rating') {
      if (ratingValue === undefined || ratingValue === null) {
        fields.push({
          field: `${prefix}.ratingValue`,
          message: `Rating value is required for rating question ${qId}: "${question.text}"`,
        });
      } else if (
        typeof ratingValue !== 'number' ||
        !Number.isInteger(ratingValue) ||
        ratingValue < 1 ||
        ratingValue > 5
      ) {
        fields.push({
          field: `${prefix}.ratingValue`,
          message: `Rating value for question ${qId} must be an integer between 1 and 5`,
        });
      }

      if (optionId !== undefined && optionId !== null) {
        fields.push({
          field: `${prefix}.optionId`,
          message: `Option ID must not be provided for rating question ${qId}`,
        });
      }

      if (fields.length === 0 || !fields.some((f) => f.field.startsWith(prefix))) {
        answersByQuestionId.set(qId, {
          questionId: qId,
          optionId: null,
          ratingValue,
        });
      }
    } else if (question.type === 'free_text') {
      const { text } = ans;
      let sanitizedText = null;

      if (text === undefined || text === null || typeof text !== 'string') {
        fields.push({
          field: `${prefix}.text`,
          message: `Free text answer is required for question ${qId}: "${question.text}"`,
        });
      } else {
        const trimmedText = text.trim();
        if (trimmedText.length === 0) {
          fields.push({
            field: `${prefix}.text`,
            message: `Free text answer for question ${qId}: "${question.text}" must not be empty`,
          });
        } else if (trimmedText.length > FREE_TEXT_MAX) {
          fields.push({
            field: `${prefix}.text`,
            message: `Free text answer for question ${qId}: "${question.text}" must be at most ${FREE_TEXT_MAX} characters`,
          });
        } else {
          sanitizedText = trimmedText;
        }
      }

      if (sanitizedText !== null) {
        registerIfClean(fields, prefix, answersByQuestionId, qId, {
          questionId: qId,
          optionId: null,
          ratingValue: null,
          text: sanitizedText,
        });
      }
    } else if (question.type === 'multi_select') {
      const { optionIds } = ans;
      const options = Array.isArray(question.options) ? question.options : [];
      const min =
        typeof question.minSelections === 'number' ? question.minSelections : SELECTIONS_MIN;
      const max =
        typeof question.maxSelections === 'number' ? question.maxSelections : options.length;
      let sanitizedOptionIds = null;

      if (!Array.isArray(optionIds)) {
        fields.push({
          field: `${prefix}.optionIds`,
          message: `Selections are required for multi_select question ${qId}: "${question.text}"`,
        });
      } else {
        const seen = new Set();
        let hasDuplicate = false;
        let hasUnknown = false;
        const validIds = [];

        for (const optionId of optionIds) {
          if (typeof optionId !== 'number' || !Number.isInteger(optionId)) {
            fields.push({
              field: `${prefix}.optionIds`,
              message: `Every selection for question ${qId} must be an integer option id`,
            });
            break;
          }
          if (seen.has(optionId)) {
            hasDuplicate = true;
          }
          seen.add(optionId);
          const belongs = options.some((o) => o.id === optionId);
          if (!belongs) {
            hasUnknown = true;
          } else {
            validIds.push(optionId);
          }
        }

        if (hasDuplicate) {
          fields.push({
            field: `${prefix}.optionIds`,
            message: `Duplicate selection for question ${qId}: "${question.text}"`,
          });
        }
        if (hasUnknown) {
          fields.push({
            field: `${prefix}.optionIds`,
            message: `Selection is not an option of question ${qId}: "${question.text}"`,
          });
        }

        if (!hasDuplicate && !hasUnknown) {
          if (validIds.length < min) {
            fields.push({
              field: `${prefix}.optionIds`,
              message: `Question ${qId} requires at least ${min} selections`,
            });
          } else if (validIds.length > max) {
            fields.push({
              field: `${prefix}.optionIds`,
              message: `Question ${qId} allows at most ${max} selections`,
            });
          } else {
            sanitizedOptionIds = validIds;
          }
        }
      }

      if (sanitizedOptionIds !== null) {
        registerIfClean(fields, prefix, answersByQuestionId, qId, {
          questionId: qId,
          optionId: sanitizedOptionIds[0],
          ratingValue: null,
          text: null,
          optionIds: sanitizedOptionIds,
        });
      }
    }
  }

  // Check for missing questions in the survey
  for (const q of surveyQuestions) {
    if (!answersByQuestionId.has(q.id)) {
      fields.push({
        field: `answers[${q.id}]`,
        message: `Missing answer for question ${q.id}: "${q.text}"`,
      });
    }
  }

  const valid = fields.length === 0;

  return {
    valid,
    fields,
    answers: valid ? Array.from(answersByQuestionId.values()) : undefined,
  };
}

export const validateResponseInput = validateResponse;
