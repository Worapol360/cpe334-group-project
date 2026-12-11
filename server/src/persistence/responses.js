/**
 * Responses persistence layer (F-04)
 *
 * Implements atomic transactional creation of responses with answers,
 * and scoped response queries.
 */

export class DuplicateResponseError extends Error {
  constructor(message = 'Duplicate response') {
    super(message);
    this.name = 'DuplicateResponseError';
    this.code = 'DUPLICATE_RESPONSE';
  }
}

export class SurveyNotFoundError extends Error {
  constructor(message = 'Survey not found') {
    super(message);
    this.name = 'SurveyNotFoundError';
    this.code = 'NOT_FOUND';
  }
}

export class SurveyNotOpenError extends Error {
  constructor(message = 'Survey is not open for responses') {
    super(message);
    this.name = 'SurveyNotOpenError';
    this.code = 'SURVEY_NOT_OPEN';
  }
}

export async function createResponseWithAnswers(prisma, { surveyId, respondentId, answers }) {
  try {
    return await prisma.$transaction(async (tx) => {
      const [survey] = await tx.$queryRaw`
        SELECT status
        FROM surveys
        WHERE id = ${surveyId}
        FOR UPDATE
      `;
      if (!survey) throw new SurveyNotFoundError();
      if (survey.status !== 'published') throw new SurveyNotOpenError();

      // 1. Create response record (UNIQUE(survey_id, respondent_id) enforced by DB)
      const response = await tx.response.create({
        data: {
          surveyId,
          respondentId,
        },
      });

      // 2. Insert answer rows atomically
      for (const ans of answers) {
        const created = await tx.answer.create({
          data: {
            responseId: response.id,
            questionId: ans.questionId,
            optionId: ans.optionId !== undefined && ans.optionId !== null ? ans.optionId : null,
            ratingValue: ans.ratingValue !== undefined && ans.ratingValue !== null ? ans.ratingValue : null,
            textValue: typeof ans.text === 'string' ? ans.text : null,
          },
        });

        // multi_select selections are stored one row per selected option
        if (Array.isArray(ans.optionIds) && ans.optionIds.length > 0) {
          for (const optionId of ans.optionIds) {
            await tx.answerOption.create({
              data: {
                answerId: created.id,
                optionId,
                responseId: response.id,
              },
            });
          }
        }
      }

      return response;
    });
  } catch (err) {
    if (err.code === 'P2002') {
      // Unique constraint violation (survey_id, respondent_id)
      throw new DuplicateResponseError('You have already submitted a response to this survey');
    }
    throw err;
  }
}

export async function findResponseById(prisma, id) {
  return prisma.response.findUnique({
    where: { id },
    include: {
      survey: {
        select: {
          id: true,
          title: true,
        },
      },
      answers: {
        orderBy: { questionId: 'asc' },
        include: {
          question: {
            select: {
              id: true,
              text: true,
              type: true,
            },
          },
          option: {
            select: {
              id: true,
              label: true,
            },
          },
          answerOptions: {
            select: { optionId: true },
            orderBy: { optionId: 'asc' },
          },
        },
      },
    },
  });
}

export async function findResponseBySurveyAndRespondent(prisma, surveyId, respondentId) {
  return prisma.response.findUnique({
    where: {
      surveyId_respondentId: {
        surveyId,
        respondentId,
      },
    },
  });
}

