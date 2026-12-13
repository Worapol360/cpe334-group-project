/**
 * F-14 advanced analysis filtering rules (FR-20, D-40..D-44).
 *
 * Pure helpers shared by the analysis endpoint and its unit tests. The
 * database-independent functions validate filter input, apply UTC calendar
 * date boundaries and response-level answer predicates, and keep anonymous
 * suppression ahead of any aggregate DTO construction.
 */

const FILTERABLE_TYPES = ['single_choice', 'multi_select', 'rating'];
const MAX_FILTERS = 20;
const MAX_VALUES = 10;
const MIN_ANONYMOUS_RESPONSES = 5;
const SUPPRESSED_MESSAGE = 'Results are hidden to protect respondent anonymity';

function isRealDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function dateOnlyToUtc(value, field) {
  if (!isRealDateString(value)) {
    throw new Error(`${field} must be a real YYYY-MM-DD UTC calendar date`);
  }
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Convert optional from/to calendar dates to an inclusive-exclusive UTC range:
 * from -> >= 00:00:00.000Z of that day, to -> < midnight UTC of the next day.
 */
export function utcDateRange(from, to) {
  let gte = null;
  let lt = null;

  if (from !== undefined && from !== null) {
    gte = dateOnlyToUtc(from, 'from');
  }
  if (to !== undefined && to !== null) {
    const toStart = dateOnlyToUtc(to, 'to');
    lt = new Date(toStart.getTime());
    lt.setUTCDate(lt.getUTCDate() + 1);
  }
  if (gte && lt && gte.getTime() >= lt.getTime()) {
    throw new Error('from must be on or before to');
  }
  return { gte, lt };
}

export function validateAnalysisDates(from, to) {
  const fields = [];
  let range = { gte: null, lt: null };
  try {
    range = utcDateRange(from, to);
  } catch (error) {
    if (from !== undefined && from !== null) {
      if (!isRealDateString(from)) {
        fields.push({ field: 'from', message: 'from must be a real YYYY-MM-DD UTC calendar date' });
      }
    }
    if (to !== undefined && to !== null) {
      if (!isRealDateString(to)) {
        fields.push({ field: 'to', message: 'to must be a real YYYY-MM-DD UTC calendar date' });
      }
    }
    if (
      fields.length === 0 ||
      (isRealDateString(from) && isRealDateString(to) && from > to)
    ) {
      fields.push({ field: 'from', message: 'from must be on or before to' });
    }
  }
  return { valid: fields.length === 0, fields, from: from ?? null, to: to ?? null, range };
}

function isPositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function validateAnswerFilters(rawAnswerFilters, survey) {
  if (
    rawAnswerFilters === undefined ||
    rawAnswerFilters === null
  ) {
    return { valid: true, fields: [], answerFilters: [] };
  }
  if (typeof rawAnswerFilters !== 'string') {
    return {
      valid: false,
      fields: [{ field: 'answerFilters', message: 'answerFilters must be a JSON array' }],
      answerFilters: [],
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawAnswerFilters);
  } catch {
    return {
      valid: false,
      fields: [{ field: 'answerFilters', message: 'answerFilters must be valid JSON' }],
      answerFilters: [],
    };
  }

  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > MAX_FILTERS) {
    return {
      valid: false,
      fields: [
        {
          field: 'answerFilters',
          message: `answerFilters must contain between 1 and ${MAX_FILTERS} filters`,
        },
      ],
      answerFilters: [],
    };
  }

  const questionsById = new Map(
    (Array.isArray(survey?.questions) ? survey.questions : []).map((question) => [
      question.id,
      question,
    ]),
  );
  const fields = [];
  const seenQuestions = new Set();
  const answerFilters = [];

  parsed.forEach((entry, index) => {
    const prefix = `answerFilters[${index}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      fields.push({ field: prefix, message: 'Filter must be an object' });
      return;
    }
    if (!isPositiveInteger(entry.questionId)) {
      fields.push({ field: `${prefix}.questionId`, message: 'questionId must be a positive integer' });
      return;
    }
    const question = questionsById.get(entry.questionId);
    if (!question) {
      fields.push({ field: `${prefix}.questionId`, message: 'Question does not belong to this survey' });
      return;
    }
    if (seenQuestions.has(entry.questionId)) {
      fields.push({ field: `${prefix}.questionId`, message: 'Question filters must be unique' });
      return;
    }
    seenQuestions.add(entry.questionId);

    if (!FILTERABLE_TYPES.includes(question.type)) {
      fields.push({ field: `${prefix}.questionId`, message: 'Question type is not filterable' });
      return;
    }
    if (
      !Array.isArray(entry.values) ||
      entry.values.length < 1 ||
      entry.values.length > MAX_VALUES
    ) {
      fields.push({
        field: `${prefix}.values`,
        message: `values must contain between 1 and ${MAX_VALUES} values`,
      });
      return;
    }
    if (new Set(entry.values).size !== entry.values.length) {
      fields.push({ field: `${prefix}.values`, message: 'values must be unique' });
      return;
    }

    const optionIds = new Set(
      (Array.isArray(question.options) ? question.options : []).map((option) => option.id),
    );
    const values = [];
    for (const [valueIndex, value] of entry.values.entries()) {
      if (!Number.isSafeInteger(value)) {
        fields.push({
          field: `${prefix}.values[${valueIndex}]`,
          message: 'Filter values must be integers',
        });
        continue;
      }
      if (question.type === 'rating') {
        if (value < 1 || value > 5) {
          fields.push({
            field: `${prefix}.values[${valueIndex}]`,
            message: 'Rating values must be between 1 and 5',
          });
        } else {
          values.push(value);
        }
      } else if (!optionIds.has(value)) {
        fields.push({
          field: `${prefix}.values[${valueIndex}]`,
          message: 'Option does not belong to this question',
        });
      } else {
        values.push(value);
      }
    }

    if (fields.length === 0) {
      answerFilters.push({ questionId: entry.questionId, values });
    }
  });

  return { valid: fields.length === 0, fields, answerFilters };
}

function matchesOneResponseAnswer(answer, values) {
  if (!answer) return false;
  if (Array.isArray(answer.optionIds)) {
    return answer.optionIds.some((optionId) => values.includes(optionId));
  }
  if (answer.optionId !== null && answer.optionId !== undefined) {
    return values.includes(answer.optionId);
  }
  if (answer.ratingValue !== null && answer.ratingValue !== undefined) {
    return values.includes(answer.ratingValue);
  }
  return false;
}

export function responseMatchesAnswerFilters(response, answerFilters) {
  if (!Array.isArray(answerFilters) || answerFilters.length === 0) return true;
  const answers = Array.isArray(response?.answers) ? response.answers : [];
  return answerFilters.every((filter) => {
    const answer = answers.find((entry) => entry.questionId === filter.questionId);
    return matchesOneResponseAnswer(answer, filter.values);
  });
}

export function filterResponses(responses, context = {}) {
  const { from, to, answerFilters } = context;
  const range = utcDateRange(from, to);
  return (Array.isArray(responses) ? responses : []).filter((response) => {
    if (range.gte || range.lt) {
      const submittedAt = response?.submittedAt ? new Date(response.submittedAt) : null;
      if (!submittedAt || Number.isNaN(submittedAt.getTime())) return false;
      if (range.gte && submittedAt.getTime() < range.gte.getTime()) return false;
      if (range.lt && submittedAt.getTime() >= range.lt.getTime()) return false;
    }
    return responseMatchesAnswerFilters(response, answerFilters);
  });
}

export function resolveAnonymousAnalysisMin(configured) {
  if (activeNumber(configured) && configured >= MIN_ANONYMOUS_RESPONSES) {
    return configured;
  }
  return MIN_ANONYMOUS_RESPONSES;
}

function activeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function shouldSuppressAnalysis({ mode, responseCount, minResponses }) {
  if (mode !== 'anonymous') return false;
  return responseCount < resolveAnonymousAnalysisMin(minResponses);
}

export { SUPPRESSED_MESSAGE };
