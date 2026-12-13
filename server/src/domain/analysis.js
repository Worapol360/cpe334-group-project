/**
 * F-14 Advanced Analysis and Filtering domain rules (pure module).
 *
 * Validates UTC calendar date filters, encoded answerFilters predicates,
 * mode-specific restrictions (anonymous surveys reject date filters), and
 * the minimum-response anonymity suppression threshold (default 5, never < 5).
 */

export const ANONYMOUS_ANALYSIS_MIN_RESPONSES = 5;

export const SUPPRESSED_ANONYMOUS_BODY = Object.freeze({
  suppressed: true,
  message: 'Results are hidden to protect respondent anonymity',
});

const ALLOWED_QUERY_KEYS = new Set(['from', 'to', 'answerFilters']);
const FILTERABLE_TYPES = new Set(['single_choice', 'multi_select', 'rating']);
const MAX_QUESTION_FILTERS = 20;
const MAX_FILTER_VALUES = 10;

export function resolveAnonymousMinResponses(configured = ANONYMOUS_ANALYSIS_MIN_RESPONSES) {
  if (configured === undefined || configured === null || configured === '') {
    return ANONYMOUS_ANALYSIS_MIN_RESPONSES;
  }
  const parsed = typeof configured === 'number' ? configured : Number.parseInt(String(configured), 10);
  if (!Number.isInteger(parsed) || parsed < ANONYMOUS_ANALYSIS_MIN_RESPONSES) {
    return ANONYMOUS_ANALYSIS_MIN_RESPONSES;
  }
  return parsed;
}

export function shouldSuppressAnonymousAnalysis(
  mode,
  responseCount,
  minResponses = ANONYMOUS_ANALYSIS_MIN_RESPONSES,
) {
  return mode === 'anonymous' && responseCount < resolveAnonymousMinResponses(minResponses);
}

export function parseUtcCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  const start = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== value) {
    return null;
  }
  const nextDayStart = new Date(Date.UTC(year, month - 1, day + 1, 0, 0, 0, 0));
  return { start, nextDayStart };
}

export function parseAnalysisFilters(rawQuery, survey) {
  const query = rawQuery && typeof rawQuery === 'object' ? rawQuery : {};
  const fields = [];

  for (const key of Object.keys(query)) {
    if (!ALLOWED_QUERY_KEYS.has(key)) {
      fields.push({
        field: key,
        message: `Unsupported query parameter: ${key}`,
      });
    }
  }

  let from = null;
  let to = null;
  let fromUtcStart = null;
  let toUtcExclusiveEnd = null;

  if (survey?.mode === 'anonymous') {
    if (query.from !== undefined) {
      fields.push({
        field: 'from',
        message: 'Date filtering is not available for anonymous surveys',
      });
    }
    if (query.to !== undefined) {
      fields.push({
        field: 'to',
        message: 'Date filtering is not available for anonymous surveys',
      });
    }
  } else {
    let fromParsed = null;
    let toParsed = null;

    if (query.from !== undefined) {
      fromParsed = parseUtcCalendarDate(query.from);
      if (!fromParsed) {
        fields.push({
          field: 'from',
          message: 'from must be a valid YYYY-MM-DD UTC calendar date',
        });
      } else {
        from = query.from;
        fromUtcStart = fromParsed.start;
      }
    }

    if (query.to !== undefined) {
      toParsed = parseUtcCalendarDate(query.to);
      if (!toParsed) {
        fields.push({
          field: 'to',
          message: 'to must be a valid YYYY-MM-DD UTC calendar date',
        });
      } else {
        to = query.to;
        toUtcExclusiveEnd = toParsed.nextDayStart;
      }
    }

    if (fromParsed && toParsed && query.from > query.to) {
      fields.push({
        field: 'from',
        message: 'from must be on or before to',
      });
    }
  }

  const predicates = [];
  const publicAnswerFilters = [];

  if (query.answerFilters !== undefined) {
    if (typeof query.answerFilters !== 'string') {
      fields.push({
        field: 'answerFilters',
        message: 'answerFilters must be a JSON-encoded array',
      });
    } else {
      let parsed;
      try {
        parsed = JSON.parse(query.answerFilters);
      } catch {
        fields.push({
          field: 'answerFilters',
          message: 'answerFilters must be valid JSON',
        });
      }

      if (parsed !== undefined) {
        if (
          !Array.isArray(parsed) ||
          parsed.length < 1 ||
          parsed.length > MAX_QUESTION_FILTERS
        ) {
          fields.push({
            field: 'answerFilters',
            message: `answerFilters must be an array of 1 to ${MAX_QUESTION_FILTERS} question filters`,
          });
        } else {
          const questions = Array.isArray(survey?.questions) ? survey.questions : [];
          const questionById = new Map(questions.map((q) => [q.id, q]));
          const seenQuestions = new Set();

          parsed.forEach((entry, index) => {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
              fields.push({
                field: `answerFilters[${index}]`,
                message: 'Each filter must be an object with questionId and values',
              });
              return;
            }

            const { questionId, values } = entry;
            let validQuestion = null;

            if (typeof questionId !== 'number' || !Number.isSafeInteger(questionId) || questionId < 1) {
              fields.push({
                field: `answerFilters[${index}].questionId`,
                message: 'questionId must be a positive integer',
              });
            } else if (seenQuestions.has(questionId)) {
              fields.push({
                field: `answerFilters[${index}].questionId`,
                message: 'Duplicate questionId in answerFilters',
              });
            } else {
              seenQuestions.add(questionId);
              const found = questionById.get(questionId);
              if (!found) {
                fields.push({
                  field: `answerFilters[${index}].questionId`,
                  message: 'Question does not belong to this survey',
                });
              } else if (!FILTERABLE_TYPES.has(found.type)) {
                fields.push({
                  field: `answerFilters[${index}].questionId`,
                  message: `Question type "${found.type}" is not filterable`,
                });
              } else {
                validQuestion = found;
              }
            }

            if (!Array.isArray(values) || values.length < 1 || values.length > MAX_FILTER_VALUES) {
              fields.push({
                field: `answerFilters[${index}].values`,
                message: `values must be an array of 1 to ${MAX_FILTER_VALUES} distinct values`,
              });
              return;
            }

            const allIntegers = values.every(
              (v) => typeof v === 'number' && Number.isSafeInteger(v),
            );
            if (!allIntegers) {
              fields.push({
                field: `answerFilters[${index}].values`,
                message: 'Filter values must be integers',
              });
              return;
            }

            if (new Set(values).size !== values.length) {
              fields.push({
                field: `answerFilters[${index}].values`,
                message: 'Duplicate values are not allowed within a question filter',
              });
              return;
            }

            if (!validQuestion) return;

            if (validQuestion.type === 'rating') {
              const validRatings = values.every((v) => v >= 1 && v <= 5);
              if (!validRatings) {
                fields.push({
                  field: `answerFilters[${index}].values`,
                  message: 'Rating filter values must be integers between 1 and 5',
                });
                return;
              }
            } else {
              const allowedOptionIds = new Set(
                (validQuestion.options || []).map((opt) => opt.id),
              );
              const validOptions = values.every((v) => allowedOptionIds.has(v));
              if (!validOptions) {
                fields.push({
                  field: `answerFilters[${index}].values`,
                  message: 'Filter option IDs must belong to the specified question',
                });
                return;
              }
            }

            const copiedValues = [...values];
            predicates.push({
              questionId: validQuestion.id,
              type: validQuestion.type,
              values: copiedValues,
            });
            publicAnswerFilters.push({
              questionId: validQuestion.id,
              values: copiedValues,
            });
          });
        }
      }
    }
  }

  if (fields.length > 0) {
    return { valid: false, fields };
  }

  return {
    valid: true,
    from,
    to,
    fromUtcStart,
    toUtcExclusiveEnd,
    predicates,
    answerFilters: publicAnswerFilters,
  };
}
