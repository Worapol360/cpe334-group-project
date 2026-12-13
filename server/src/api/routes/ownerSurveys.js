import { Router } from 'express';
import { prisma } from '../../persistence/prisma.js';
import {
  createSurveyWithQuestions,
  updateSurveyMode,
  listSurveysByOwner,
  findSurveyScope,
  findSurveyById,
  publishSurveyIfDraft,
  closeSurveyIfPublished,
  replaceSurveyDefinition,
  duplicateSurveyAsDraft,
  deleteSurveyIfDraft,
} from '../../persistence/surveys.js';
import {
  findExportAnonymousResponses,
  findExportIdentifiedResponses,
  findRawAnonymousResponsesPage,
  findRawResponsesPage,
} from '../../persistence/responses.js';
import { loadSummaryCounts } from '../../persistence/summaries.js';
import {
  findFilteredAnonymousResponseIds,
  findFilteredIdentifiedResponseIds,
  loadAnonymousSummaryCounts,
  loadIdentifiedSummaryCounts,
} from '../../persistence/analysis.js';
import { buildSurveyCsv, exportFilename } from '../../domain/csv.js';
import { validateSurveyInput, validateSurveyMode } from '../../domain/survey.js';
import { canViewRawResponses, publishSurvey } from '../../domain/publication.js';
import { aggregate } from '../../domain/summary.js';
import {
  resolveAnonymousAnalysisMin,
  shouldSuppressAnalysis,
  SUPPRESSED_MESSAGE,
  validateAnalysisDates,
  validateAnswerFilters,
} from '../../domain/analysis.js';
import { config } from '../../config.js';
import {
  findSurveyEligibility,
  listRespondents,
  updateSurveyEligibility,
} from '../../persistence/eligibilities.js';
import { asyncHandler, errorBody } from '../errors.js';
import { loadSession, requireRole } from '../middleware/session.js';
import { parsePagination } from '../pagination.js';

export const ownerSurveysRouter = Router();

export { encodeCsvCell, neutralizeFormula } from '../../domain/csv.js';

ownerSurveysRouter.use(loadSession);
ownerSurveysRouter.use(requireRole('owner'));

function projectQuestions(questions) {
  return questions.map((question) => ({
    id: question.id,
    surveyId: question.surveyId,
    position: question.position,
    text: question.text,
    type: question.type,
    minSelections: question.minSelections,
    maxSelections: question.maxSelections,
    options: question.options.map((option) => ({
      id: option.id,
      questionId: option.questionId,
      position: option.position,
      label: option.label,
    })),
  }));
}

function projectCreatedSurvey(survey) {
  return {
    id: survey.id,
    ownerId: survey.ownerId,
    title: survey.title,
    description: survey.description,
    status: survey.status,
    mode: survey.mode,
    eligibilityMode: survey.eligibilityMode,
    createdAt: survey.createdAt,
    publishedAt: survey.publishedAt,
    closedAt: survey.closedAt,
    questions: projectQuestions(survey.questions),
    eligibilities: survey.eligibilities.map((entry) => ({
      respondentId: entry.respondentId,
    })),
  };
}

/**
 * F-06 scope rule: an unknown id, a non-numeric id and another owner's survey
 * are all a 404 so that F-06 endpoints never leak survey data.
 */
async function findOwnedSurvey(req, res) {
  if (!/^\d+$/.test(req.params.id)) {
    res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
    return null;
  }

  const survey = await findSurveyById(prisma, parseInt(req.params.id, 10));
  if (!survey || survey.ownerId !== req.user.id) {
    res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
    return null;
  }

  return survey;
}

function sendNotDraft(res) {
  res
    .status(409)
    .json(
      errorBody('INVALID_STATE_TRANSITION', 'Only draft surveys can be modified'),
    );
}

async function respondToPublishMiss(res, surveyId, ownerId, error) {
  const current = await findSurveyById(prisma, surveyId);
  if (!current || current.ownerId !== ownerId) {
    res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
    return;
  }

  if (current.status !== 'draft') {
    const message = current.status === 'published'
      ? 'Survey has already been published'
      : `Survey cannot be published from status "${current.status}"`;
    res.status(409).json(errorBody('INVALID_STATE_TRANSITION', message));
    return;
  }

  throw error || new Error('Conditional publish did not update the existing draft');
}

ownerSurveysRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const surveys = await listSurveysByOwner(prisma, req.user.id);
    res.status(200).json({ surveys });
  }),
);

ownerSurveysRouter.get(
  '/respondents',
  asyncHandler(async (req, res) => {
    const respondents = await listRespondents(prisma);
    res.status(200).json({ respondents });
  }),
);

ownerSurveysRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const surveyId = parseInt(req.params.id, 10);

    const survey = await findSurveyById(prisma, surveyId);
    if (!survey) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    if (survey.ownerId !== req.user.id) {
      res.status(403).json(errorBody('FORBIDDEN', 'You do not have permission to access this survey'));
      return;
    }

    res.status(200).json({
      survey: {
        id: survey.id,
        ownerId: survey.ownerId,
        title: survey.title,
        description: survey.description,
        status: survey.status,
        mode: survey.mode,
        createdAt: survey.createdAt,
        publishedAt: survey.publishedAt,
        closedAt: survey.closedAt,
        questions: projectQuestions(survey.questions),
        eligibility: {
          mode: survey.eligibilityMode,
          respondentIds: survey.eligibilities.map((entry) => entry.respondentId),
        },
      },
    });
  }),
);

ownerSurveysRouter.patch(
  '/:id/mode',
  asyncHandler(async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }
    const surveyId = Number(req.params.id);
    if (!Number.isSafeInteger(surveyId)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const modeResult = validateSurveyMode(req.body?.mode);
    if (!modeResult.valid) {
      res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', modeResult.fields));
      return;
    }

    const result = await updateSurveyMode(prisma, {
      surveyId,
      ownerId: req.user.id,
      mode: modeResult.mode,
    });
    if (result.outcome === 'not_found') {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }
    if (result.outcome === 'conflict') {
      sendNotDraft(res);
      return;
    }
    res.status(200).json({ survey: result.survey });
  }),
);

ownerSurveysRouter.get(
  '/:id/eligibility',
  asyncHandler(async (req, res) => {
    const survey = await findOwnedSurvey(req, res);
    if (!survey) return;

    const eligibility = await findSurveyEligibility(prisma, survey.id);
    if (!eligibility) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    res.status(200).json({ eligibility });
  }),
);

ownerSurveysRouter.put(
  '/:id/eligibility',
  asyncHandler(async (req, res) => {
    const survey = await findOwnedSurvey(req, res);
    if (!survey) return;

    const result = await updateSurveyEligibility(prisma, {
      surveyId: survey.id,
      ownerId: req.user.id,
      body: req.body,
    });

    if (result.outcome === 'not_found') {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }
    if (result.outcome === 'conflict') {
      sendNotDraft(res);
      return;
    }
    if (result.outcome === 'invalid') {
      res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', result.fields));
      return;
    }

    res.status(200).json({ eligibility: result.eligibility });
  }),
);

ownerSurveysRouter.get(
  '/:id/summary',
  asyncHandler(async (req, res) => {
    // Freshness contract (F-05): never serve a cached aggregate.
    res.set('Cache-Control', 'no-store');

    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const surveyId = parseInt(req.params.id, 10);

    const survey = await findSurveyById(prisma, surveyId);
    if (!survey) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    if (survey.ownerId !== req.user.id) {
      res.status(403).json(errorBody('FORBIDDEN', 'You do not have permission to access this survey'));
      return;
    }

    // Grouped counts only; no per-response rows are loaded or returned (BR-07)
    const counts = await loadSummaryCounts(prisma, surveyId);
    const summary = aggregate(survey, counts);

    res.status(200).json({
      summary: { ...summary, generatedAt: new Date().toISOString() },
    });
  }),
);

ownerSurveysRouter.get(
  '/:id/analysis',
  asyncHandler(async (req, res) => {
    // F-14 freshness contract: filtered aggregates are never cached.
    res.set('Cache-Control', 'no-store');

    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const survey = await findSurveyById(prisma, parseInt(req.params.id, 10));
    if (!survey || survey.ownerId !== req.user.id) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }
    if (!['published', 'closed'].includes(survey.status)) {
      res
        .status(409)
        .json(errorBody('INVALID_STATE_TRANSITION', 'Analysis is available after publishing'));
      return;
    }

    const rawFrom = req.query.from;
    const rawTo = req.query.to;
    const rawAnswerFilters = req.query.answerFilters;

    // Anonymous responses have no submitted timestamp and are intentionally
    // not joinable to participation time, so date filters are unavailable.
    if (survey.mode === 'anonymous') {
      const fields = [];
      if (rawFrom !== undefined) {
        fields.push({ field: 'from', message: 'Date filters are unavailable for anonymous surveys' });
      }
      if (rawTo !== undefined) {
        fields.push({ field: 'to', message: 'Date filters are unavailable for anonymous surveys' });
      }
      if (fields.length > 0) {
        res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', fields));
        return;
      }
    }

    const dateResult = validateAnalysisDates(rawFrom, rawTo);
    if (!dateResult.valid) {
      res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', dateResult.fields));
      return;
    }

    const filterResult = validateAnswerFilters(rawAnswerFilters, survey);
    if (!filterResult.valid) {
      res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', filterResult.fields));
      return;
    }

    // Response selection and aggregate reads share one Repeatable Read snapshot.
    const snapshot = await prisma.$transaction(
      async (tx) => {
        if (survey.mode === 'anonymous') {
          const responseIds = await findFilteredAnonymousResponseIds(tx, survey, {
            answerFilters: filterResult.answerFilters,
          });
          const minResponses = resolveAnonymousAnalysisMin(config.anonymousAnalysisMinResponses);
          if (
            shouldSuppressAnalysis({
              mode: 'anonymous',
              responseCount: responseIds.length,
              minResponses,
            })
          ) {
            return { suppressed: true };
          }
          return { counts: await loadAnonymousSummaryCounts(tx, responseIds) };
        }

        const responseIds = await findFilteredIdentifiedResponseIds(tx, survey, {
          range: dateResult.range,
          answerFilters: filterResult.answerFilters,
        });
        return { counts: await loadIdentifiedSummaryCounts(tx, responseIds) };
      },
      { isolationLevel: 'RepeatableRead' },
    );

    if (snapshot.suppressed) {
      res.status(200).json({ suppressed: true, message: SUPPRESSED_MESSAGE });
      return;
    }
    const counts = snapshot.counts;

    const summary = aggregate(survey, counts);
    const body = { summary: { ...summary, generatedAt: new Date().toISOString() } };
    if (rawFrom !== undefined || rawTo !== undefined || rawAnswerFilters !== undefined) {
      body.filters = {
        from: dateResult.from,
        to: dateResult.to,
        answerFilters: filterResult.answerFilters,
      };
    }
    res.status(200).json(body);
  }),
);

ownerSurveysRouter.get(
  '/:id/responses',
  asyncHandler(async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const surveyId = Number(req.params.id);
    if (!Number.isSafeInteger(surveyId)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const survey = await prisma.survey.findUnique({
      where: { id: surveyId },
      select: { id: true, ownerId: true, status: true, mode: true },
    });
    if (!survey || survey.ownerId !== req.user.id) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }
    if (!canViewRawResponses({ actor: req.user, survey })) {
      res
        .status(409)
        .json(errorBody('INVALID_STATE_TRANSITION', 'Raw responses are available after publishing'));
      return;
    }

    const pagination = parsePagination(req.query);
    if (pagination.fields) {
      res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', pagination.fields));
      return;
    }

    const { page, limit } = pagination;
    const paginationArgs = {
      surveyId,
      ownerId: req.user.id,
      skip: (page - 1) * limit,
      take: limit,
    };
    const result = survey.mode === 'anonymous'
      ? await findRawAnonymousResponsesPage(prisma, paginationArgs)
      : await findRawResponsesPage(prisma, paginationArgs);
    const responses = survey.mode === 'anonymous'
      ? result.responses.map((response) => ({
          answers: response.answers.map((answer) => {
            const common = {
              questionId: answer.questionId,
              questionText: answer.question.text,
              type: answer.question.type,
            };
            if (answer.question.type === 'free_text') return { ...common, text: answer.textValue };
            if (answer.question.type === 'rating') return { ...common, ratingValue: answer.ratingValue };
            if (answer.question.type === 'single_choice') {
              return { ...common, optionId: answer.optionId, optionLabel: answer.option?.label ?? null };
            }
            if (answer.question.type === 'multi_select') {
              return {
                ...common,
                optionIds: answer.answerOptions.map((selection) => selection.optionId),
                optionLabels: answer.answerOptions.map((selection) => selection.option.label),
              };
            }
            throw new Error(`Unsupported response question type: ${answer.question.type}`);
          }),
        }))
      : result.responses.map((response) => ({
          responseId: response.id,
          submittedAt: response.submittedAt.toISOString(),
          respondent: {
            id: response.respondent.id,
            displayName: response.respondent.displayName,
            email: response.respondent.email,
          },
          answers: response.answers.map((answer) => {
            const common = {
              questionId: answer.questionId,
              questionText: answer.question.text,
              type: answer.question.type,
            };
            if (answer.question.type === 'free_text') {
              return { ...common, text: answer.textValue };
            }
            if (answer.question.type === 'rating') {
              return { ...common, ratingValue: answer.ratingValue };
            }
            if (answer.question.type === 'single_choice') {
              return {
                ...common,
                optionId: answer.optionId,
                optionLabel: answer.option?.label ?? null,
              };
            }
            if (answer.question.type === 'multi_select') {
              return {
                ...common,
                optionIds: answer.answerOptions.map((selection) => selection.optionId),
                optionLabels: answer.answerOptions.map((selection) => selection.option.label),
              };
            }
            throw new Error(`Unsupported response question type: ${answer.question.type}`);
          }),
        }));

    res.status(200).json({ responses, page, limit, total: result.total });
  }),
);

ownerSurveysRouter.get(
  '/:id/export.csv',
  asyncHandler(async (req, res) => {
    const queryKeys = Object.keys(req.query ?? {});
    if (queryKeys.length > 0) {
      const fields = queryKeys.map((field) => ({
        field,
        message: `Unsupported query parameter: ${field}`,
      }));
      res
        .status(422)
        .json(errorBody('VALIDATION_ERROR', 'CSV export does not accept query parameters', fields));
      return;
    }

    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const surveyId = Number(req.params.id);
    if (!Number.isSafeInteger(surveyId)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const snapshot = await prisma.$transaction(
      async (tx) => {
        const survey = await findSurveyById(tx, surveyId);
        if (!survey || survey.ownerId !== req.user.id) {
          return { outcome: 'missing' };
        }
        if (!['published', 'closed'].includes(survey.status)) {
          return { outcome: 'draft' };
        }

        const responses = survey.mode === 'anonymous'
          ? await findExportAnonymousResponses(tx, surveyId, req.user.id)
          : await findExportIdentifiedResponses(tx, surveyId, req.user.id);

        return {
          outcome: 'ok',
          csv: buildSurveyCsv({ mode: survey.mode, questions: survey.questions, responses }),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );

    if (snapshot.outcome === 'missing') {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }
    if (snapshot.outcome === 'draft') {
      res
        .status(409)
        .json(errorBody('INVALID_STATE_TRANSITION', 'CSV export is available after publishing'));
      return;
    }

    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${exportFilename(surveyId)}"`);
    res.set('Cache-Control', 'no-store');
    res.status(200).send(snapshot.csv);
  }),
);

ownerSurveysRouter.post(
  '/:id/close',
  asyncHandler(async (req, res) => {
    const existing = await findOwnedSurvey(req, res);
    if (!existing) return;

    const closed = await closeSurveyIfPublished(prisma, {
      surveyId: existing.id,
      ownerId: req.user.id,
    });
    if (!closed) {
      res
        .status(409)
        .json(errorBody('INVALID_STATE_TRANSITION', 'Survey is already closed or not published'));
      return;
    }

    const survey = await prisma.survey.findUnique({
      where: { id: existing.id },
      select: {
        id: true,
        status: true,
        publishedAt: true,
        closedAt: true,
      },
    });
    res.status(200).json({ survey });
  }),
);

ownerSurveysRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const result = validateSurveyInput(req.body);
    if (!result.valid) {
      res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', result.fields));
      return;
    }

    const modeResult = validateSurveyMode(req.body?.mode, { allowMissing: true });
    if (!modeResult.valid) {
      res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', modeResult.fields));
      return;
    }

    const survey = await createSurveyWithQuestions(prisma, {
      ownerId: req.user.id,
      title: result.title,
      description: result.description,
      questions: result.questions,
      mode: modeResult.mode,
    });

    res.status(201).json({ survey: projectCreatedSurvey(survey) });
  }),
);

ownerSurveysRouter.post(
  '/:id/publish',
  asyncHandler(async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const surveyId = parseInt(req.params.id, 10);

    // Scope first: unknown ids are 404 and another owner's survey is 403.
    const scope = await findSurveyScope(prisma, surveyId);
    if (!scope) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    if (scope.ownerId !== req.user.id) {
      res.status(403).json(errorBody('FORBIDDEN', 'You do not have permission to access this survey'));
      return;
    }

    // Read, BR-05 validation and the draft-only write share one Repeatable
    // Read transaction so the definition comes from a single snapshot.
    let outcome;
    let exhaustedSerializationError;
    for (let retry = 0; ; retry += 1) {
      try {
        outcome = await prisma.$transaction(
          async (tx) => {
            const survey = await findSurveyById(tx, surveyId);
            if (!survey) return { kind: 'gone' };
            const result = publishSurvey(survey);
            if (!result.ok) {
              return result.code === 'INVALID_STATE_TRANSITION'
                ? { kind: 'not_draft', message: result.message }
                : { kind: 'invalid', fields: result.fields };
            }

            const published = await publishSurveyIfDraft(tx, surveyId, result.publishedAt);
            if (!published) {
              return { kind: 'conditional_miss' };
            }

            return { kind: 'ok' };
          },
          { isolationLevel: 'RepeatableRead' },
        );
        break;
      } catch (error) {
        if (error?.code !== 'P2034') throw error;
        if (retry >= 3) {
          exhaustedSerializationError = error;
          break;
        }
      }
    }

    if (exhaustedSerializationError) {
      await respondToPublishMiss(res, surveyId, req.user.id, exhaustedSerializationError);
      return;
    }

    if (outcome.kind === 'gone' || outcome.kind === 'conditional_miss') {
      await respondToPublishMiss(
        res,
        surveyId,
        req.user.id,
        new Error('Conditional publish did not update the existing draft'),
      );
      return;
    }

    if (outcome.kind === 'not_draft') {
      res.status(409).json(errorBody('INVALID_STATE_TRANSITION', outcome.message));
      return;
    }

    if (outcome.kind === 'invalid') {
      res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', outcome.fields));
      return;
    }

    const updated = await findSurveyById(prisma, surveyId);
    res.status(200).json({ survey: updated });
  }),
);

// F-06: replace the whole definition of a draft survey (BR-05 re-applied).
ownerSurveysRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const existing = await findOwnedSurvey(req, res);
    if (!existing) return;

    if (existing.status !== 'draft') {
      sendNotDraft(res);
      return;
    }

    const result = validateSurveyInput(req.body);
    if (!result.valid) {
      res.status(422).json(errorBody('VALIDATION_ERROR', 'Validation failed', result.fields));
      return;
    }

    const updated = await replaceSurveyDefinition(prisma, {
      surveyId: existing.id,
      ownerId: req.user.id,
      title: result.title,
      description: result.description,
      questions: result.questions,
    });

    if (!updated) {
      sendNotDraft(res);
      return;
    }

    res.status(200).json({ survey: updated });
  }),
);

// F-06: delete a draft survey (204, no body).
ownerSurveysRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    const surveyId = parseInt(req.params.id, 10);

    // Scope probe first: unknown or foreign ids are a plain 404 before any
    // write is attempted.
    const scope = await findSurveyScope(prisma, surveyId);
    if (!scope || scope.ownerId !== req.user.id) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    // Conditional delete: the draft-only guard is part of the statement itself,
    // so a concurrent publish turns this into a no-op instead of a lost row.
    const deleted = await deleteSurveyIfDraft(prisma, {
      surveyId,
      ownerId: req.user.id,
    });

    if (deleted) {
      res.status(204).end();
      return;
    }

    const current = await findSurveyScope(prisma, surveyId);
    if (!current || current.ownerId !== req.user.id) {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }

    sendNotDraft(res);
  }),
);

// F-06: copy a draft survey into a new draft with fresh ids.
ownerSurveysRouter.post(
  '/:id/duplicate',
  asyncHandler(async (req, res) => {
    const existing = await findOwnedSurvey(req, res);
    if (!existing) return;

    if (existing.status !== 'draft') {
      sendNotDraft(res);
      return;
    }

    const result = await duplicateSurveyAsDraft(prisma, {
      surveyId: existing.id,
      ownerId: req.user.id,
    });

    if (result.outcome === 'not_found') {
      res.status(404).json(errorBody('NOT_FOUND', 'Survey not found'));
      return;
    }
    if (result.outcome === 'conflict') {
      sendNotDraft(res);
      return;
    }

    res.status(201).json({ survey: result.survey });
  }),
);

