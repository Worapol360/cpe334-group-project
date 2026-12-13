/**
 * Responses persistence layer (F-04, F-09)
 *
 * Implements atomic transactional creation of responses with answers,
 * and scoped response queries.
 */
import { isRespondentEligible } from '../domain/survey.js';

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

export class ResponseValidationError extends Error {
  constructor(fields) {
    super('Validation failed');
    this.name = 'ResponseValidationError';
    this.code = 'VALIDATION_ERROR';
    this.fields = fields;
  }
}

export async function createResponseWithAnswers(
  prisma,
  { surveyId, respondentId, validateAnswers },
) {
  try {
    return await prisma.$transaction(async (tx) => {
      // Intentional row lock: submissions serialize with close, so none can pass the published
      // check after close commits; concurrent submissions for this survey queue here.
      const [survey] = await tx.$queryRaw`
        SELECT id, status, eligibility_mode
        FROM surveys
        WHERE id = ${surveyId}
        FOR UPDATE
      `;
      if (!survey) throw new SurveyNotFoundError();

      let eligibleRespondentIds = [];
      if (survey.eligibility_mode === 'selected') {
        const eligibility = await tx.surveyEligibility.findMany({
          where: { surveyId, respondentId },
          select: { respondentId: true },
        });
        eligibleRespondentIds = eligibility.map((entry) => entry.respondentId);
      }
      if (!isRespondentEligible(
        { mode: survey.eligibility_mode, respondentIds: eligibleRespondentIds },
        respondentId,
      )) {
        throw new SurveyNotFoundError();
      }
      if (survey.status !== 'published') throw new SurveyNotOpenError();

      const existing = await tx.response.findUnique({
        where: { surveyId_respondentId: { surveyId, respondentId } },
      });
      if (existing) {
        throw new DuplicateResponseError(
          'You have already submitted a response to this survey',
        );
      }

      const surveyWithQuestions = await tx.survey.findUnique({
        where: { id: surveyId },
        include: {
          questions: {
            orderBy: { position: 'asc' },
            include: { options: { orderBy: { position: 'asc' } } },
          },
        },
      });
      const validation = validateAnswers(surveyWithQuestions);
      if (!validation.valid) throw new ResponseValidationError(validation.fields);

      // 1. Create response record (UNIQUE(survey_id, respondent_id) enforced by DB)
      const response = await tx.response.create({
        data: {
          surveyId,
          respondentId,
          submittedAt: new Date(),
        },
      });

      // 2. Insert answer rows atomically
      for (const ans of validation.answers) {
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

export async function findResponseHistoryPage(prisma, { respondentId, skip, take }) {
  const where = { respondentId };
  const total = await prisma.response.count({ where });
  if (skip >= total) return { total, rows: [] };

  const rows = await prisma.response.findMany({
    where,
    orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
    skip,
    take,
    select: {
      id: true,
      respondentId: true,
      surveyId: true,
      submittedAt: true,
      survey: { select: { title: true } },
    },
  });
  return { total, rows };
}

export async function findResponseForRespondent(prisma, id, respondentId) {
  return prisma.response.findUnique({
    where: { id, respondentId },
    select: {
      id: true,
      surveyId: true,
      submittedAt: true,
      survey: {
        select: {
          title: true,
        },
      },
      answers: {
        orderBy: { questionId: 'asc' },
        select: {
          questionId: true,
          optionId: true,
          ratingValue: true,
          textValue: true,
          question: {
            select: {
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
            select: {
              optionId: true,
              option: { select: { label: true } },
            },
            orderBy: { optionId: 'asc' },
          },
        },
      },
    },
  });
}

export async function responseExists(prisma, id) {
  return prisma.response.findUnique({
    where: { id },
    select: { id: true },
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

export async function findRawResponsesPage(prisma, { surveyId, ownerId, skip, take }) {
  const where = {
    surveyId,
    survey: { is: { ownerId } },
  };
  const total = await prisma.response.count({ where });
  if (skip >= total) return { total, responses: [] };

  const responses = await prisma.response.findMany({
    where,
    orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
    skip,
    take,
    select: {
      id: true,
      submittedAt: true,
      respondent: {
        select: {
          id: true,
          displayName: true,
          email: true,
        },
      },
      answers: {
        orderBy: { questionId: 'asc' },
        select: {
          questionId: true,
          textValue: true,
          optionId: true,
          ratingValue: true,
          question: {
            select: {
              text: true,
              type: true,
            },
          },
          option: {
            select: { label: true },
          },
          answerOptions: {
            orderBy: { optionId: 'asc' },
            select: {
              optionId: true,
              option: { select: { label: true } },
            },
          },
        },
      },
    },
  });
  return { total, responses };
}

