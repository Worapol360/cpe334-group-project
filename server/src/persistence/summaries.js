/**
 * Summary persistence layer (F-05, F-07)
 *
 * Grouped, aggregate-only reads for the owner summary. Grouped counts are
 * produced per (question, option, rating) cell for choice/rating questions,
 * per question for free_text answers and per option for multi_select
 * selections; no per-response rows are loaded, so respondent data never
 * reaches the API layer.
 */

export async function loadSummaryCounts(client, surveyId) {
  const [
    identifiedResponseCount,
    anonymousResponseCount,
    identifiedGrouped,
    anonymousGrouped,
    identifiedMultiSelectRows,
    anonymousMultiSelectRows,
  ] = await Promise.all([
    client.response.count({ where: { surveyId } }),
    client.anonymousResponse.count({ where: { surveyId } }),
    client.answer.groupBy({
      by: ['questionId', 'optionId', 'ratingValue'],
      where: { response: { is: { surveyId } } },
      _count: { _all: true },
    }),
    client.anonymousAnswer.groupBy({
      by: ['questionId', 'optionId', 'ratingValue'],
      where: { anonymousResponse: { is: { surveyId } } },
      _count: { _all: true },
    }),
    client.answerOption.groupBy({
      by: ['optionId'],
      where: { response: { is: { surveyId } } },
      _count: { _all: true },
    }),
    client.anonymousAnswerOption.groupBy({
      by: ['optionId'],
      where: {
        anonymousAnswer: {
          is: { anonymousResponse: { is: { surveyId } } },
        },
      },
      _count: { _all: true },
    }),
  ]);

  const counts = [...identifiedGrouped, ...anonymousGrouped].map((row) => ({
    questionId: row.questionId,
    optionId: row.optionId,
    ratingValue: row.ratingValue,
    count: row._count._all,
  }));

  // answers_value_check guarantees that exactly one of option_id, rating_value
  // and text_value is set, so a row without option/rating is a free_text answer.
  const freeTextCounts = counts
    .filter((row) => row.optionId === null && row.ratingValue === null)
    .map((row) => ({ questionId: row.questionId, count: row.count }));

  return {
    counts,
    freeTextCounts,
    multiSelectCounts: [...identifiedMultiSelectRows, ...anonymousMultiSelectRows].map((row) => ({
      optionId: row.optionId,
      count: row._count._all,
    })),
    responseCount: identifiedResponseCount + anonymousResponseCount,
  };
}

function buildAnswerPredicateClauses(predicates) {
  return predicates.map((predicate) => {
    if (predicate.type === 'single_choice') {
      return {
        answers: {
          some: {
            questionId: predicate.questionId,
            optionId: { in: predicate.values },
          },
        },
      };
    }
    if (predicate.type === 'rating') {
      return {
        answers: {
          some: {
            questionId: predicate.questionId,
            ratingValue: { in: predicate.values },
          },
        },
      };
    }
    return {
      answers: {
        some: {
          questionId: predicate.questionId,
          answerOptions: {
            some: {
              optionId: { in: predicate.values },
            },
          },
        },
      },
    };
  });
}

function formatGroupedSummaryCounts(responseCount, groupedRows, multiSelectRows) {
  const counts = groupedRows.map((row) => ({
    questionId: row.questionId,
    optionId: row.optionId,
    ratingValue: row.ratingValue,
    count: row._count._all,
  }));

  const freeTextCounts = counts
    .filter((row) => row.optionId === null && row.ratingValue === null)
    .map((row) => ({ questionId: row.questionId, count: row.count }));

  const multiSelectCounts = multiSelectRows.map((row) => ({
    optionId: row.optionId,
    count: row._count._all,
  }));

  return {
    counts,
    freeTextCounts,
    multiSelectCounts,
    responseCount,
  };
}

export async function loadAnalysisCounts(
  client,
  {
    survey,
    fromUtcStart = null,
    toUtcExclusiveEnd = null,
    predicates = [],
    minAnonymousResponses = 5,
  },
) {
  const answerClauses = buildAnswerPredicateClauses(predicates);

  if (survey.mode === 'anonymous') {
    // F-12 / F-14 separation: query only anonymous_responses / anonymous_answers /
    // anonymous_answer_options; never join users or participations.
    const anonWhere = { surveyId: survey.id };
    if (answerClauses.length > 0) {
      anonWhere.AND = answerClauses;
    }

    const responseCount = await client.anonymousResponse.count({ where: anonWhere });
    if (responseCount < minAnonymousResponses) {
      return { suppressed: true };
    }

    const [groupedRows, multiSelectRows] = await Promise.all([
      client.anonymousAnswer.groupBy({
        by: ['questionId', 'optionId', 'ratingValue'],
        where: { anonymousResponse: { is: anonWhere } },
        _count: { _all: true },
      }),
      client.anonymousAnswerOption.groupBy({
        by: ['optionId'],
        where: {
          anonymousAnswer: {
            is: { anonymousResponse: { is: anonWhere } },
          },
        },
        _count: { _all: true },
      }),
    ]);

    return {
      suppressed: false,
      counts: formatGroupedSummaryCounts(responseCount, groupedRows, multiSelectRows),
    };
  }

  const responseWhere = { surveyId: survey.id };
  if (fromUtcStart || toUtcExclusiveEnd) {
    responseWhere.submittedAt = {};
    if (fromUtcStart) responseWhere.submittedAt.gte = fromUtcStart;
    if (toUtcExclusiveEnd) responseWhere.submittedAt.lt = toUtcExclusiveEnd;
  }
  if (answerClauses.length > 0) {
    responseWhere.AND = answerClauses;
  }

  const [responseCount, groupedRows, multiSelectRows] = await Promise.all([
    client.response.count({ where: responseWhere }),
    client.answer.groupBy({
      by: ['questionId', 'optionId', 'ratingValue'],
      where: { response: { is: responseWhere } },
      _count: { _all: true },
    }),
    client.answerOption.groupBy({
      by: ['optionId'],
      where: { response: { is: responseWhere } },
      _count: { _all: true },
    }),
  ]);

  return {
    suppressed: false,
    counts: formatGroupedSummaryCounts(responseCount, groupedRows, multiSelectRows),
  };
}
