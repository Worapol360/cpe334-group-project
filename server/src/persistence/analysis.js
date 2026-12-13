/**
 * F-14 filtered analysis persistence (FR-20, D-40..D-44).
 *
 * Date ranges are passed to Prisma as UTC Date boundaries so PostgreSQL never
 * applies a session timezone. Answer filters are translated to parameterized
 * Prisma predicates: OR within one question's values, AND across questions.
 * Only grouped aggregate rows are read; respondent-level data is never
 * returned from these helpers.
 */

function dateWhere(range) {
  if (!range || (!range.gte && !range.lt)) return {};
  return {
    submittedAt: {
      ...(range.gte ? { gte: range.gte } : {}),
      ...(range.lt ? { lt: range.lt } : {}),
    },
  };
}

function questionTypeById(survey) {
  return new Map(
    (Array.isArray(survey?.questions) ? survey.questions : []).map((question) => [
      question.id,
      question.type,
    ]),
  );
}

function identifiedAnswerWhere(filter, type) {
  if (type === 'rating') {
    return { questionId: filter.questionId, ratingValue: { in: filter.values } };
  }
  if (type === 'multi_select') {
    return {
      questionId: filter.questionId,
      answerOptions: { some: { optionId: { in: filter.values } } },
    };
  }
  return {
    questionId: filter.questionId,
    optionId: { in: filter.values },
  };
}

function anonymousAnswerWhere(filter, type) {
  if (type === 'rating') {
    return { questionId: filter.questionId, ratingValue: { in: filter.values } };
  }
  if (type === 'multi_select') {
    return {
      questionId: filter.questionId,
      answerOptions: { some: { optionId: { in: filter.values } } },
    };
  }
  return {
    questionId: filter.questionId,
    optionId: { in: filter.values },
  };
}

export async function findFilteredIdentifiedResponseIds(
  client,
  survey,
  { range, answerFilters } = {},
) {
  const types = questionTypeById(survey);
  const where = {
    surveyId: survey.id,
    ...dateWhere(range),
  };
  if (Array.isArray(answerFilters) && answerFilters.length > 0) {
    where.AND = answerFilters.map((filter) => ({
      answers: { some: identifiedAnswerWhere(filter, types.get(filter.questionId)) },
    }));
  }
  const rows = await client.response.findMany({ where, select: { id: true } });
  return rows.map((row) => row.id);
}

export async function findFilteredAnonymousResponseIds(
  client,
  survey,
  { answerFilters } = {},
) {
  const types = questionTypeById(survey);
  const where = { surveyId: survey.id };
  if (Array.isArray(answerFilters) && answerFilters.length > 0) {
    where.AND = answerFilters.map((filter) => ({
      answers: { some: anonymousAnswerWhere(filter, types.get(filter.questionId)) },
    }));
  }
  const rows = await client.anonymousResponse.findMany({ where, select: { id: true } });
  return rows.map((row) => row.id);
}

function groupedCounts(rows) {
  return rows.map((row) => ({
    questionId: row.questionId,
    optionId: row.optionId,
    ratingValue: row.ratingValue,
    count: row._count._all,
  }));
}

function emptyCounts() {
  return {
    responseCount: 0,
    counts: [],
    freeTextCounts: [],
    multiSelectCounts: [],
  };
}

export async function loadIdentifiedSummaryCounts(client, responseIds) {
  if (!Array.isArray(responseIds) || responseIds.length === 0) return emptyCounts();

  const [grouped, multiSelectRows] = await Promise.all([
    client.answer.groupBy({
      by: ['questionId', 'optionId', 'ratingValue'],
      where: { responseId: { in: responseIds } },
      _count: { _all: true },
    }),
    client.answerOption.groupBy({
      by: ['optionId'],
      where: { responseId: { in: responseIds } },
      _count: { _all: true },
    }),
  ]);

  const counts = groupedCounts(grouped);
  return {
    responseCount: responseIds.length,
    counts,
    freeTextCounts: counts
      .filter((row) => row.optionId === null && row.ratingValue === null)
      .map((row) => ({ questionId: row.questionId, count: row.count })),
    multiSelectCounts: multiSelectRows.map((row) => ({
      optionId: row.optionId,
      count: row._count._all,
    })),
  };
}

export async function loadAnonymousSummaryCounts(client, responseIds) {
  if (!Array.isArray(responseIds) || responseIds.length === 0) return emptyCounts();

  const [grouped, multiSelectRows] = await Promise.all([
    client.anonymousAnswer.groupBy({
      by: ['questionId', 'optionId', 'ratingValue'],
      where: { anonymousResponseId: { in: responseIds } },
      _count: { _all: true },
    }),
    client.anonymousAnswerOption.groupBy({
      by: ['optionId'],
      where: {
        anonymousAnswer: {
          is: { anonymousResponseId: { in: responseIds } },
        },
      },
      _count: { _all: true },
    }),
  ]);

  const counts = groupedCounts(grouped);
  return {
    responseCount: responseIds.length,
    counts,
    freeTextCounts: counts
      .filter((row) => row.optionId === null && row.ratingValue === null)
      .map((row) => ({ questionId: row.questionId, count: row.count })),
    multiSelectCounts: multiSelectRows.map((row) => ({
      optionId: row.optionId,
      count: row._count._all,
    })),
  };
}
