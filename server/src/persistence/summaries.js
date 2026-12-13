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
