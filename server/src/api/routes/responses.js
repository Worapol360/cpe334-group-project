import { Router } from 'express';
import { prisma } from '../../persistence/prisma.js';
import {
  findResponseForRespondent,
  findResponseHistoryPage,
  responseExists,
} from '../../persistence/responses.js';
import { projectResponseHistory } from '../../domain/response.js';
import { asyncHandler, errorBody } from '../errors.js';
import { loadSession, requireRole } from '../middleware/session.js';
import { parsePagination } from '../pagination.js';

export const responsesRouter = Router();

responsesRouter.use(loadSession);
responsesRouter.use(requireRole('respondent'));

responsesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const pagination = parsePagination(req.query);
    if (pagination.fields) {
      res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', pagination.fields));
      return;
    }

    const { page, limit } = pagination;
    const result = await findResponseHistoryPage(prisma, {
      respondentId: req.user.id,
      skip: (page - 1) * limit,
      take: limit,
    });
    const responses = projectResponseHistory({
      rows: result.rows,
      respondentId: req.user.id,
    });

    res.status(200).json({ responses, page, limit, total: result.total });
  }),
);

responsesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Response not found'));
      return;
    }

    const responseId = parseInt(req.params.id, 10);
    if (!Number.isSafeInteger(responseId)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Response not found'));
      return;
    }

    const response = await findResponseForRespondent(prisma, responseId, req.user.id);
    if (!response) {
      const exists = await responseExists(prisma, responseId);
      if (exists) {
        res.status(403).json(errorBody('FORBIDDEN', 'Forbidden'));
      } else {
        res.status(404).json(errorBody('NOT_FOUND', 'Response not found'));
      }
      return;
    }

    res.status(200).json({
      response: {
        id: response.id,
        surveyId: response.surveyId,
        surveyTitle: response.survey.title,
        submittedAt: response.submittedAt.toISOString(),
        answers: response.answers.map((a) => ({
          questionId: a.questionId,
          questionText: a.question.text,
          type: a.question.type,
          optionId: a.optionId,
          optionLabel: a.option?.label ?? null,
          ratingValue: a.ratingValue,
          text: a.textValue ?? null,
          optionIds: a.answerOptions.map((row) => row.optionId),
          optionLabels: a.answerOptions.map((row) => row.option.label),
        })),
      },
    });
  }),
);

