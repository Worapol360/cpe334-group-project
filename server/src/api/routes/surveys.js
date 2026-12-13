import { Router } from 'express';
import { prisma } from '../../persistence/prisma.js';
import { listPublishedSurveys, findPublishedSurveyById } from '../../persistence/surveys.js';
import {
  createResponseWithAnswers,
  findResponseBySurveyAndRespondent,
  DuplicateResponseError,
  ResponseValidationError,
  SurveyNotFoundError,
  SurveyNotOpenError,
} from '../../persistence/responses.js';
import { validateResponse } from '../../domain/response.js';
import { asyncHandler, errorBody } from '../errors.js';
import { loadSession, requireRole } from '../middleware/session.js';

export const surveysRouter = Router();

const requireRespondent = requireRole('respondent');

surveysRouter.use(loadSession);

surveysRouter.get(
  '/',
  requireRespondent,
  asyncHandler(async (req, res) => {
    const surveys = await listPublishedSurveys(prisma, req.user?.id);
    res.status(200).json({ surveys });
  }),
);

surveysRouter.get(
  '/:id',
  requireRespondent,
  asyncHandler(async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const surveyId = parseInt(req.params.id, 10);
    const survey = await findPublishedSurveyById(prisma, surveyId, req.user.id);
    if (!survey) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    let myResponseId = null;
    if (req.user?.id) {
      const myResp = await findResponseBySurveyAndRespondent(prisma, survey.id, req.user.id);
      if (myResp) {
        myResponseId = myResp.id;
      }
    }

    res.status(200).json({ survey: { ...survey, myResponseId } });
  }),
);

surveysRouter.post(
  '/:id/responses',
  requireRespondent,
  asyncHandler(async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const surveyId = parseInt(req.params.id, 10);
    try {
      const response = await createResponseWithAnswers(prisma, {
        surveyId,
        respondentId: req.user.id,
        validateAnswers: (survey) => validateResponse(survey, req.body),
      });

      res.status(201).json({
        response: {
          id: response.id,
          surveyId: response.surveyId,
          submittedAt: response.submittedAt.toISOString(),
        },
      });
    } catch (err) {
      if (err instanceof DuplicateResponseError || err.code === 'DUPLICATE_RESPONSE') {
        res.status(409).json(errorBody('DUPLICATE_RESPONSE', 'You have already submitted a response to this survey'));
        return;
      }
      if (err instanceof ResponseValidationError || err.code === 'VALIDATION_ERROR') {
        res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', err.fields));
        return;
      }
      if (err instanceof SurveyNotOpenError || err.code === 'SURVEY_NOT_OPEN') {
        res.status(409).json(errorBody('SURVEY_NOT_OPEN', 'Survey is not open for responses'));
        return;
      }
      if (err instanceof SurveyNotFoundError || err.code === 'NOT_FOUND') {
        res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
        return;
      }
      throw err;
    }
  }),
);
