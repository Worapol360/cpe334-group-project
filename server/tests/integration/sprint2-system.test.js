import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const OWNER2 = 'owner2@example.test';
const RESPONDENT1 = 'respondent1@example.test';
const RESPONDENT2 = 'respondent2@example.test';

let trackedSurveyIds = [];
let trackedUserIds = [];
let fixtureNumber = 0;

const QUESTION_DEFINITIONS = [
  {
    position: 1,
    text: 'Choose one option',
    type: 'single_choice',
    options: {
      create: [
        { position: 1, label: 'Option A' },
        { position: 2, label: 'Option B' },
      ],
    },
  },
  { position: 2, text: 'Rate the experience', type: 'rating' },
  { position: 3, text: 'What should change?', type: 'free_text' },
  {
    position: 4,
    text: 'Choose multiple options',
    type: 'multi_select',
    minSelections: 1,
    maxSelections: 2,
    options: {
      create: [
        { position: 1, label: 'Topic A' },
        { position: 2, label: 'Topic B' },
      ],
    },
  },
];

function createBody(title = uniqueTitle('create')) {
  return {
    title,
    description: 'Sprint 2 system test fixture',
    questions: [
      { text: 'Choose one option', type: 'single_choice', options: ['Option A', 'Option B'] },
      { text: 'Rate the experience', type: 'rating' },
      { text: 'What should change?', type: 'free_text' },
      {
        text: 'Choose multiple options',
        type: 'multi_select',
        options: ['Topic A', 'Topic B'],
        minSelections: 1,
        maxSelections: 2,
      },
    ],
  };
}

function editBody(title = uniqueTitle('edited')) {
  return {
    title,
    description: 'Edited Sprint 2 system test fixture',
    questions: [
      { text: 'Edited single choice', type: 'single_choice', options: ['Edited A', 'Edited B'] },
      { text: 'Edited rating', type: 'rating' },
      { text: 'Edited free text', type: 'free_text' },
      {
        text: 'Edited multi select',
        type: 'multi_select',
        options: ['Edited topic A', 'Edited topic B'],
        minSelections: 1,
        maxSelections: 2,
      },
    ],
  };
}

function uniqueTitle(prefix) {
  fixtureNumber += 1;
  return `TC-INT-78 ${prefix} ${Date.now()}-${fixtureNumber}`;
}

function trackSurvey(id) {
  if (id && !trackedSurveyIds.includes(id)) trackedSurveyIds.push(id);
}

async function findUser(email) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error(`Seed user not found: ${email}`);
  return user;
}

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status, `login for ${email} must succeed`).toBe(200);
  const rawCookie = res.headers['set-cookie'];
  return Array.isArray(rawCookie) ? rawCookie[0] : rawCookie;
}

async function createFixture({
  ownerEmail = OWNER1,
  status = 'draft',
  eligibleRespondentIds = null,
  title = uniqueTitle('fixture'),
} = {}) {
  const owner = await findUser(ownerEmail);
  const now = new Date();
  const survey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'Sprint 2 system test fixture',
      status,
      mode: 'identified',
      eligibilityMode: eligibleRespondentIds ? 'selected' : 'all',
      publishedAt: status === 'draft' ? null : now,
      closedAt: status === 'closed' ? now : null,
      questions: { create: QUESTION_DEFINITIONS },
      ...(eligibleRespondentIds
        ? { eligibilities: { create: eligibleRespondentIds.map((respondentId) => ({ respondentId })) } }
        : {}),
    },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      },
    },
  });
  trackSurvey(survey.id);
  return survey;
}

function answerBody(survey) {
  return {
    answers: survey.questions.map((question) => {
      if (question.type === 'single_choice') {
        return { questionId: question.id, optionId: question.options[0].id };
      }
      if (question.type === 'rating') {
        return { questionId: question.id, ratingValue: 4 };
      }
      if (question.type === 'free_text') {
        return { questionId: question.id, text: 'A useful free-text answer' };
      }
      return {
        questionId: question.id,
        optionIds: question.options.slice(0, 2).map((option) => option.id),
      };
    }),
  };
}

async function submitResponse(cookie, survey) {
  return request(app)
    .post(`/api/surveys/${survey.id}/responses`)
    .set('Cookie', cookie)
    .send(answerBody(survey));
}

async function snapshotDomain(targetSurveyId) {
  const [surveys, questions, options, eligibilities, responses, answers, answerOptions, target] =
    await Promise.all([
      prisma.survey.count(),
      prisma.question.count(),
      prisma.questionOption.count(),
      prisma.surveyEligibility.count(),
      prisma.response.count(),
      prisma.answer.count(),
      prisma.answerOption.count(),
      targetSurveyId
        ? prisma.survey.findUnique({
            where: { id: targetSurveyId },
            include: {
              questions: {
                orderBy: { position: 'asc' },
                include: { options: { orderBy: { position: 'asc' } } },
              },
              eligibilities: { orderBy: { respondentId: 'asc' } },
              responses: {
                orderBy: { id: 'asc' },
                include: {
                  answers: {
                    orderBy: { id: 'asc' },
                    include: { answerOptions: { orderBy: { optionId: 'asc' } } },
                  },
                },
              },
            },
          })
        : Promise.resolve(null),
    ]);
  return {
    counts: { surveys, questions, options, eligibilities, responses, answers, answerOptions },
    target: target ? JSON.parse(JSON.stringify(target)) : null,
  };
}

function assertNoResourceData(body) {
  for (const key of ['survey', 'surveys', 'question', 'questions', 'response', 'responses', 'answers', 'eligibility', 'respondents']) {
    expect(body[key]).toBeUndefined();
  }
}

function assertSafeErrorBody(response) {
  expect(response.body.error).toMatchObject({
    code: expect.any(String),
    message: expect.any(String),
  });
  const serialized = JSON.stringify(response.body);
  expect(serialized).not.toMatch(/(?:\bat\s+[\w./\\-]+\.js|stack|node_modules|pg_catalog|SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+.+\s+SET)/i);
  expect(serialized).not.toContain('internal_sprint2_table');
}

async function requestAs(method, path, cookie, body) {
  let req = request(app)[method](path);
  if (cookie) req = req.set('Cookie', cookie);
  if (body !== undefined) req = req.send(body);
  return req;
}

beforeEach(async () => {
  await resetAndSeed();
  trackedSurveyIds = [];
  trackedUserIds = [];
  fixtureNumber = 0;
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (trackedSurveyIds.length > 0) {
    await prisma.survey.deleteMany({ where: { id: { in: trackedSurveyIds } } });
  }
  if (trackedUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: trackedUserIds } } });
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Sprint 2 system tests (Issue #78)', () => {
  it(
    'TC-INT-14: data-driven endpoint permission matrix and denied-write persistence',
    async () => {
      const cookies = {
        respondent: await loginUser(RESPONDENT1),
        eligible: await loginUser(RESPONDENT1),
        ineligible: await loginUser(RESPONDENT2),
        owner: await loginUser(OWNER1),
        otherOwner: await loginUser(OWNER2),
      };
      const respondent1 = await findUser(RESPONDENT1);
      const respondentsList = {
        anonymous: 401,
        respondent: 403,
        owner: 200,
        otherOwner: 200,
      };
      const ownerCells = [
        ['anonymous', 401],
        ['respondent', 403],
        ['owner', 200],
        ['otherOwner', 404],
      ];
      const deleteCells = [
        ['anonymous', 401],
        ['respondent', 403],
        ['owner', 204],
        ['otherOwner', 404],
      ];
      const duplicateCells = [
        ['anonymous', 401],
        ['respondent', 403],
        ['owner', 201],
        ['otherOwner', 404],
      ];
      const noOwnerTargetCells = [
        ['anonymous', 401],
        ['respondent', 403],
        ['owner', 201],
        ['otherOwner', 201],
      ];
      const matrix = [
        { label: 'PUT /api/owner/surveys/{id}', operation: 'edit', fixture: 'draft', cells: ownerCells, write: true },
        { label: 'DELETE /api/owner/surveys/{id}', operation: 'delete', fixture: 'draft', cells: deleteCells, write: true },
        { label: 'POST /api/owner/surveys/{id}/duplicate', operation: 'duplicate', fixture: 'draft', cells: duplicateCells, write: true },
        { label: 'POST /api/owner/surveys', operation: 'create', cells: noOwnerTargetCells, write: true },
        {
          label: 'POST /api/surveys/{id}/responses',
          operation: 'submit',
          fixture: 'selected',
          cells: [['anonymous', 401], ['eligible', 201], ['ineligible', 404], ['owner', 403], ['otherOwner', 403]],
          write: true,
        },
        { label: 'POST /api/owner/surveys/{id}/close', operation: 'close', fixture: 'published', cells: ownerCells, write: true },
        { label: 'GET /api/owner/surveys/{id}/eligibility', operation: 'getEligibility', fixture: 'draft', cells: ownerCells },
        { label: 'PUT /api/owner/surveys/{id}/eligibility', operation: 'putEligibility', fixture: 'draft', cells: ownerCells, write: true },
        { label: 'GET /api/owner/surveys/respondents', operation: 'respondents', cells: Object.entries(respondentsList) },
        {
          label: 'GET /api/surveys',
          operation: 'surveyList',
          fixture: 'selected',
          cells: [['anonymous', 401], ['eligible', 200], ['ineligible', 200], ['owner', 403], ['otherOwner', 403]],
        },
        {
          label: 'GET /api/surveys/{id}',
          operation: 'surveyDetail',
          fixture: 'selected',
          cells: [['anonymous', 401], ['eligible', 200], ['ineligible', 404], ['owner', 403], ['otherOwner', 403]],
        },
        { label: 'GET /api/owner/surveys/{id}/responses', operation: 'rawResponses', fixture: 'published', cells: ownerCells },
        {
          label: 'GET /api/responses',
          operation: 'history',
          fixture: 'response',
          cells: [['anonymous', 401], ['respondent', 200], ['ineligible', 200], ['owner', 403], ['otherOwner', 403]],
        },
        {
          label: 'GET /api/responses/{id}',
          operation: 'responseDetail',
          fixture: 'response',
          cells: [['anonymous', 401], ['respondent', 200], ['ineligible', 403], ['owner', 403], ['otherOwner', 403]],
        },
      ];

      for (const row of matrix) {
        for (const [actor, expectedStatus] of row.cells) {
          let survey = null;
          let responseId = null;
          if (row.fixture) {
            survey = await createFixture({
              ownerEmail: OWNER1,
              status: row.fixture === 'draft' ? 'draft' : 'published',
              eligibleRespondentIds:
                row.fixture === 'selected' ? [respondent1.id] : null,
            });
          }
          if (row.fixture === 'response') {
            const submitted = await submitResponse(cookies.respondent, survey);
            expect(submitted.status, `${row.label} fixture submission`).toBe(201);
            responseId = submitted.body.response.id;
          }

          const cookie = cookies[actor] || null;
          const before = row.write && expectedStatus >= 400
            ? await snapshotDomain(survey?.id)
            : null;
          let response;
          const surveyPath = survey ? `/api/owner/surveys/${survey.id}` : '';

          switch (row.operation) {
            case 'edit':
              response = await requestAs('put', surveyPath, cookie, editBody(uniqueTitle('denied edit')));
              break;
            case 'delete':
              response = await requestAs('delete', surveyPath, cookie);
              break;
            case 'duplicate':
              response = await requestAs('post', `${surveyPath}/duplicate`, cookie);
              break;
            case 'create':
              response = await requestAs('post', '/api/owner/surveys', cookie, createBody(uniqueTitle('permission create')));
              break;
            case 'submit':
              response = await requestAs('post', `/api/surveys/${survey.id}/responses`, cookie, answerBody(survey));
              break;
            case 'close':
              response = await requestAs('post', `${surveyPath}/close`, cookie);
              break;
            case 'getEligibility':
              response = await requestAs('get', `${surveyPath}/eligibility`, cookie);
              break;
            case 'putEligibility':
              response = await requestAs('put', `${surveyPath}/eligibility`, cookie, {
                mode: 'selected',
                respondentIds: [respondent1.id],
              });
              break;
            case 'respondents':
              response = await requestAs('get', '/api/owner/surveys/respondents', cookie);
              break;
            case 'surveyList':
              response = await requestAs('get', '/api/surveys', cookie);
              break;
            case 'surveyDetail':
              response = await requestAs('get', `/api/surveys/${survey.id}`, cookie);
              break;
            case 'rawResponses':
              response = await requestAs('get', `${surveyPath}/responses`, cookie);
              break;
            case 'history':
              response = await requestAs('get', '/api/responses', cookie);
              break;
            case 'responseDetail':
              response = await requestAs('get', `/api/responses/${responseId}`, cookie);
              break;
            default:
              throw new Error(`Unhandled permission matrix operation: ${row.operation}`);
          }

          expect(response.status, `${row.label} × ${actor}`).toBe(expectedStatus);
          if (expectedStatus >= 400) {
            assertNoResourceData(response.body);
            assertSafeErrorBody(response);
          }
          if (before) {
            expect(await snapshotDomain(survey?.id), `${row.label} × ${actor} must not write`).toEqual(before);
          }
          if (row.operation === 'respondents' && expectedStatus === 200) {
            expect(Array.isArray(response.body.respondents)).toBe(true);
            for (const respondent of response.body.respondents) {
              expect(Object.keys(respondent).sort()).toEqual(['displayName', 'email', 'id']);
            }
          }
          if (row.operation === 'surveyList' && actor === 'eligible') {
            expect(response.body.surveys.map((item) => item.id)).toContain(survey.id);
          }
          if (row.operation === 'surveyList' && actor === 'ineligible') {
            expect(response.body.surveys.map((item) => item.id)).not.toContain(survey.id);
          }
          if (row.operation === 'surveyDetail' && expectedStatus === 200) {
            expect(response.body.survey.id).toBe(survey.id);
          }
          if (row.operation === 'history' && actor === 'respondent') {
            expect(response.body.responses.map((item) => item.responseId)).toContain(responseId);
          }
          if (row.operation === 'history' && actor === 'ineligible') {
            expect(response.body.responses.map((item) => item.responseId)).not.toContain(responseId);
          }
          if (row.operation === 'duplicate' && expectedStatus === 201) trackSurvey(response.body.survey.id);
          if (row.operation === 'create' && expectedStatus === 201) trackSurvey(response.body.survey.id);
        }
      }
    },
    120000,
  );

  it('TC-INT-15: create, edit, publish, eligibility, response, close, and history journey', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const respondentCookie = await loginUser(RESPONDENT1);
    const excludedCookie = await loginUser(RESPONDENT2);
    const respondent = await findUser(RESPONDENT1);
    const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
    const afterCloseRespondent = await prisma.user.create({
      data: {
        email: `tc-int-15-${Date.now()}@example.test`,
        displayName: 'TC-INT-15 Post-close Respondent',
        role: 'respondent',
        passwordHash,
      },
    });
    trackedUserIds.push(afterCloseRespondent.id);

    const created = await request(app)
      .post('/api/owner/surveys')
      .set('Cookie', ownerCookie)
      .send(createBody(uniqueTitle('journey')));
    expect(created.status).toBe(201);
    const surveyId = created.body.survey.id;
    trackSurvey(surveyId);

    const configured = await request(app)
      .put(`/api/owner/surveys/${surveyId}/eligibility`)
      .set('Cookie', ownerCookie)
      .send({ mode: 'selected', respondentIds: [respondent.id, afterCloseRespondent.id] });
    expect(configured.status).toBe(200);
    expect(configured.body.eligibility.respondentIds.sort((a, b) => a - b)).toEqual(
      [respondent.id, afterCloseRespondent.id].sort((a, b) => a - b),
    );

    const initialQuestions = created.body.survey.questions;
    const updatedBody = createBody(uniqueTitle('journey edited'));
    updatedBody.description = 'Edited before publication';
    updatedBody.questions[2].text = 'What should change after the edit?';
    const edited = await request(app)
      .put(`/api/owner/surveys/${surveyId}`)
      .set('Cookie', ownerCookie)
      .send(updatedBody);
    expect(edited.status).toBe(200);
    expect(edited.body.survey.questions.map((question) => question.type)).toEqual([
      'single_choice',
      'rating',
      'free_text',
      'multi_select',
    ]);
    expect(edited.body.survey.questions.map((question) => question.id)).not.toEqual(
      initialQuestions.map((question) => question.id),
    );

    const published = await request(app)
      .post(`/api/owner/surveys/${surveyId}/publish`)
      .set('Cookie', ownerCookie);
    expect(published.status).toBe(200);
    expect(published.body.survey.status).toBe('published');

    const listed = await request(app).get('/api/surveys').set('Cookie', respondentCookie);
    expect(listed.status).toBe(200);
    expect(listed.body.surveys.map((item) => item.id)).toContain(surveyId);
    const opened = await request(app).get(`/api/surveys/${surveyId}`).set('Cookie', respondentCookie);
    expect(opened.status).toBe(200);
    const questions = opened.body.survey.questions;
    expect(questions.map((question) => question.type)).toEqual([
      'single_choice',
      'rating',
      'free_text',
      'multi_select',
    ]);

    const submitted = await request(app)
      .post(`/api/surveys/${surveyId}/responses`)
      .set('Cookie', respondentCookie)
      .send(answerBody({ questions }));
    expect(submitted.status).toBe(201);
    const responseId = submitted.body.response.id;

    const excludedList = await request(app).get('/api/surveys').set('Cookie', excludedCookie);
    expect(excludedList.status).toBe(200);
    expect(excludedList.body.surveys.map((item) => item.id)).not.toContain(surveyId);
    const excludedDetail = await request(app)
      .get(`/api/surveys/${surveyId}`)
      .set('Cookie', excludedCookie);
    expect(excludedDetail.status).toBe(404);
    const missingDetail = await request(app)
      .get(`/api/surveys/${surveyId + 1000000}`)
      .set('Cookie', excludedCookie);
    expect(excludedDetail.body).toEqual(missingDetail.body);
    const beforeExcludedSubmit = await snapshotDomain(surveyId);
    const excludedSubmit = await request(app)
      .post(`/api/surveys/${surveyId}/responses`)
      .set('Cookie', excludedCookie)
      .send(answerBody({ questions }));
    expect(excludedSubmit.status).toBe(404);
    expect(await snapshotDomain(surveyId)).toEqual(beforeExcludedSubmit);

    const [summary, raw] = await Promise.all([
      request(app).get(`/api/owner/surveys/${surveyId}/summary`).set('Cookie', ownerCookie),
      request(app).get(`/api/owner/surveys/${surveyId}/responses`).set('Cookie', ownerCookie),
    ]);
    expect(summary.status).toBe(200);
    expect(raw.status).toBe(200);
    expect(summary.body.summary.responseCount).toBe(1);
    expect(raw.body.total).toBe(summary.body.summary.responseCount);
    expect(raw.body.total).toBe(await prisma.response.count({ where: { surveyId } }));
    expect(raw.body.responses[0].answers).toHaveLength(4);
    const freeTextSummary = summary.body.summary.questions.find((question) => question.type === 'free_text');
    expect(freeTextSummary.answerCount).toBe(1);
    expect(JSON.stringify(summary.body.summary)).not.toContain('A useful free-text answer');

    const closed = await request(app)
      .post(`/api/owner/surveys/${surveyId}/close`)
      .set('Cookie', ownerCookie);
    expect(closed.status).toBe(200);
    expect(closed.body.survey.status).toBe('closed');
    const storedClosed = await prisma.survey.findUnique({ where: { id: surveyId } });
    expect(storedClosed.closedAt).not.toBeNull();

    const afterCloseCookie = await loginUser(afterCloseRespondent.email);
    const beforeRejectedSubmit = await snapshotDomain(surveyId);
    const rejected = await request(app)
      .post(`/api/surveys/${surveyId}/responses`)
      .set('Cookie', afterCloseCookie)
      .send(answerBody({ questions }));
    expect(rejected.status).toBe(409);
    expect(rejected.body.error.code).toBe('SURVEY_NOT_OPEN');
    expect(await snapshotDomain(surveyId)).toEqual(beforeRejectedSubmit);

    const history = await request(app).get('/api/responses').set('Cookie', respondentCookie);
    expect(history.status).toBe(200);
    expect(history.body.responses).toContainEqual(
      expect.objectContaining({ responseId, surveyId, title: updatedBody.title }),
    );
    const responseDetail = await request(app)
      .get(`/api/responses/${responseId}`)
      .set('Cookie', respondentCookie);
    expect(responseDetail.status).toBe(200);
    expect(responseDetail.body.response.surveyId).toBe(surveyId);
    const summaryAfterClose = await request(app)
      .get(`/api/owner/surveys/${surveyId}/summary`)
      .set('Cookie', ownerCookie);
    expect(summaryAfterClose.status).toBe(200);
    expect(summaryAfterClose.body.summary.responseCount).toBe(1);
  });

  it('TC-INT-16: close/submit, double-submit, and publish/edit/delete races preserve allowed final states', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const respondentCookie = await loginUser(RESPONDENT1);

    for (let index = 0; index < 10; index += 1) {
      const closeRaceSurvey = await createFixture({
        status: 'published',
        title: uniqueTitle(`close-submit race ${index + 1}`),
      });
      const closeRaceStartedAt = Date.now();
      const [closeResult, submitResult] = await Promise.all([
        request(app).post(`/api/owner/surveys/${closeRaceSurvey.id}/close`).set('Cookie', ownerCookie),
        submitResponse(respondentCookie, closeRaceSurvey),
      ]);
      const closeRaceCompletedAt = Date.now();
      expect(closeResult.status).toBe(200);
      const closeState = await prisma.survey.findUnique({ where: { id: closeRaceSurvey.id } });
      expect(closeState.status).toBe('closed');
      expect(closeState.closedAt).not.toBeNull();
      expect(closeState.closedAt.getTime()).toBeGreaterThanOrEqual(closeRaceStartedAt - 5000);
      expect(closeState.closedAt.getTime()).toBeLessThanOrEqual(closeRaceCompletedAt + 5000);
      const closeRaceResponses = await prisma.response.findMany({
        where: { surveyId: closeRaceSurvey.id },
      });
      if (submitResult.status === 201) {
        expect(closeRaceResponses).toHaveLength(1);
        expect(closeRaceResponses[0].surveyId).toBe(closeRaceSurvey.id);
        expect(closeRaceResponses[0].submittedAt.getTime()).toBeLessThanOrEqual(
          closeState.closedAt.getTime() + 5000,
        );
      } else {
        expect(submitResult.status).toBe(409);
        expect(submitResult.body.error.code).toBe('SURVEY_NOT_OPEN');
        expect(closeRaceResponses).toHaveLength(0);
        expect(
          await prisma.answer.count({ where: { question: { surveyId: closeRaceSurvey.id } } }),
        ).toBe(0);
      }
    }

    const doubleSubmitSurvey = await createFixture({ status: 'published' });
    const [firstSubmit, secondSubmit] = await Promise.all([
      submitResponse(respondentCookie, doubleSubmitSurvey),
      submitResponse(respondentCookie, doubleSubmitSurvey),
    ]);
    expect([firstSubmit.status, secondSubmit.status].sort()).toEqual([201, 409]);
    const duplicateResult = [firstSubmit, secondSubmit].find((result) => result.status === 409);
    expect(duplicateResult.body.error.code).toBe('DUPLICATE_RESPONSE');
    expect(await prisma.response.count({ where: { surveyId: doubleSubmitSurvey.id } })).toBe(1);

    for (let index = 0; index < 10; index += 1) {
      const editRaceSurvey = await createFixture({
        status: 'draft',
        title: uniqueTitle(`publish-edit race ${index + 1}`),
      });
      const originalContent = {
        title: editRaceSurvey.title,
        description: editRaceSurvey.description,
        questions: editRaceSurvey.questions.map((question) => ({
          text: question.text,
          type: question.type,
          options: question.options.map((option) => option.label),
          minSelections: question.minSelections,
          maxSelections: question.maxSelections,
        })),
      };
      const fullEditedContent = editBody(uniqueTitle('race edited'));
      const [editResult, publishResult] = await Promise.all([
        request(app)
          .put(`/api/owner/surveys/${editRaceSurvey.id}`)
          .set('Cookie', ownerCookie)
          .send(fullEditedContent),
        request(app).post(`/api/owner/surveys/${editRaceSurvey.id}/publish`).set('Cookie', ownerCookie),
      ]);
      expect([200, 409]).toContain(editResult.status);
      expect(
        publishResult.status,
        `publish must succeed during edit race: ${JSON.stringify(publishResult.body)}`,
      ).toBe(200);
      expect(publishResult.body.survey.status).toBe('published');
      const editedFinal = await prisma.survey.findUnique({
        where: { id: editRaceSurvey.id },
        include: {
          questions: {
            orderBy: { position: 'asc' },
            include: { options: { orderBy: { position: 'asc' } } },
          },
        },
      });
      expect(editedFinal.status).toBe('published');
      if (editResult.status === 200) {
        expect(editedFinal.title).toBe(fullEditedContent.title);
        expect(editedFinal.description).toBe(fullEditedContent.description);
        expect(editedFinal.questions.map((question) => question.text)).toEqual(
          fullEditedContent.questions.map((question) => question.text),
        );
        expect(editedFinal.questions.map((question) => question.type)).toEqual(
          fullEditedContent.questions.map((question) => question.type),
        );
        expect(editedFinal.questions.map((question) => question.options.map((option) => option.label))).toEqual(
          fullEditedContent.questions.map((question) => question.options || []),
        );
        expect(editedFinal.questions.map((question) => [question.minSelections, question.maxSelections])).toEqual(
          fullEditedContent.questions.map((question) => [
            question.minSelections ?? null,
            question.maxSelections ?? null,
          ]),
        );
      } else {
        expect(editResult.body.error.code).toBe('INVALID_STATE_TRANSITION');
        expect(editedFinal.title).toBe(originalContent.title);
        expect(editedFinal.description).toBe(originalContent.description);
        expect(editedFinal.questions.map((question) => question.text)).toEqual(
          originalContent.questions.map((question) => question.text),
        );
        expect(editedFinal.questions.map((question) => question.type)).toEqual(
          originalContent.questions.map((question) => question.type),
        );
        expect(editedFinal.questions.map((question) => question.options.map((option) => option.label))).toEqual(
          originalContent.questions.map((question) => question.options),
        );
        expect(editedFinal.questions.map((question) => [question.minSelections, question.maxSelections])).toEqual(
          originalContent.questions.map((question) => [question.minSelections, question.maxSelections]),
        );
      }
    }

    const deleteRaceSurvey = await createFixture({ status: 'draft' });
    const [racePublish, raceDelete] = await Promise.all([
      request(app).post(`/api/owner/surveys/${deleteRaceSurvey.id}/publish`).set('Cookie', ownerCookie),
      request(app).delete(`/api/owner/surveys/${deleteRaceSurvey.id}`).set('Cookie', ownerCookie),
    ]);
    const finalDeleteRaceSurvey = await prisma.survey.findUnique({
      where: { id: deleteRaceSurvey.id },
      include: { questions: { include: { options: true } } },
    });
    if ([200, 204].includes(raceDelete.status)) {
      expect(racePublish.status).toBe(404);
      expect(racePublish.body.error.code).toBe('NOT_FOUND');
      expect(finalDeleteRaceSurvey).toBeNull();
      expect(await prisma.question.count({ where: { surveyId: deleteRaceSurvey.id } })).toBe(0);
    } else {
      expect(racePublish.status).toBe(200);
      expect(raceDelete.status).toBe(409);
      expect(raceDelete.body.error.code).toBe('INVALID_STATE_TRANSITION');
      expect(finalDeleteRaceSurvey.status).toBe('published');
      expect(finalDeleteRaceSurvey.questions).toHaveLength(4);
      expect(finalDeleteRaceSurvey.questions.every((question) => question.options.length === (question.type === 'single_choice' || question.type === 'multi_select' ? 2 : 0))).toBe(true);
    }
  });

  it(
    'TC-INT-17: Lab 7 idle/absolute expiry and renewal cover each Sprint 2 endpoint family',
    async () => {
      const idleMinutes = config.sessionIdleMinutes;
      const absoluteMinutes = config.sessionAbsoluteMinutes;
      const respondent = await findUser(RESPONDENT1);

      const cases = [
        {
          family: 'F-06',
          email: OWNER1,
          create: () => createFixture({ status: 'draft' }),
          path: (survey) => `/api/owner/surveys/${survey.id}`,
          method: 'put',
          body: () => editBody(uniqueTitle('session edit')),
          followUp: (survey, cookie) => requestAs('get', `/api/owner/surveys/${survey.id}`, cookie),
        },
        {
          family: 'F-07',
          email: RESPONDENT1,
          create: () => createFixture({ status: 'published' }),
          path: (survey) => `/api/surveys/${survey.id}/responses`,
          method: 'post',
          body: (survey) => answerBody(survey),
          followUp: (_survey, cookie, response) =>
            requestAs('get', `/api/responses/${response.body.response.id}`, cookie),
        },
        {
          family: 'F-08',
          email: OWNER1,
          create: () => createFixture({ status: 'published' }),
          path: (survey) => `/api/owner/surveys/${survey.id}/close`,
          method: 'post',
          followUp: (survey, cookie) => requestAs('get', `/api/owner/surveys/${survey.id}`, cookie),
        },
        {
          family: 'F-09',
          email: OWNER1,
          create: () => createFixture({ status: 'draft' }),
          path: (survey) => `/api/owner/surveys/${survey.id}/eligibility`,
          method: 'put',
          body: () => ({ mode: 'selected', respondentIds: [respondent.id] }),
          followUp: (survey, cookie) =>
            requestAs('get', `/api/owner/surveys/${survey.id}/eligibility`, cookie),
        },
        {
          family: 'F-10',
          email: OWNER1,
          create: () => createFixture({ status: 'published' }),
          path: (survey) => `/api/owner/surveys/${survey.id}/responses`,
          method: 'get',
          followUp: (survey, cookie) =>
            requestAs('get', `/api/owner/surveys/${survey.id}/responses`, cookie),
        },
        {
          family: 'F-11',
          email: RESPONDENT1,
          create: () => createFixture({ status: 'published' }),
          prepare: async (survey, cookie) => {
            const submitted = await submitResponse(cookie, survey);
            expect(submitted.status).toBe(201);
            return submitted;
          },
          path: () => '/api/responses',
          method: 'get',
          followUp: (_survey, cookie) => requestAs('get', '/api/responses', cookie),
        },
      ];

      for (const endpoint of cases) {
        const survey = await endpoint.create();
        const cookie = await loginUser(endpoint.email);
        const user = await findUser(endpoint.email);
        const session = await prisma.session.findFirst({
          where: { userId: user.id },
          orderBy: { id: 'desc' },
        });
        expect(session).not.toBeNull();
        if (endpoint.prepare) await endpoint.prepare(survey, cookie);
        const now = Date.now();

        await prisma.session.update({
          where: { id: session.id },
          data: {
            createdAt: new Date(now - 60_000),
            lastActivityAt: new Date(now - idleMinutes * 60_000 - 1_000),
            expiresAt: new Date(now + absoluteMinutes * 60_000),
          },
        });
        const idleExpired = await requestAs(
          endpoint.method,
          endpoint.path(survey),
          cookie,
          endpoint.body ? endpoint.body(survey) : undefined,
        );
        expect(idleExpired.status, `${endpoint.family} idle expiry`).toBe(401);
        expect(idleExpired.body.error.code).toBe('UNAUTHENTICATED');
        assertNoResourceData(idleExpired.body);
        assertSafeErrorBody(idleExpired);

        const absoluteNow = Date.now();
        await prisma.session.update({
          where: { id: session.id },
          data: {
            createdAt: new Date(absoluteNow - absoluteMinutes * 60_000 - 1_000),
            lastActivityAt: new Date(absoluteNow - 1_000),
            expiresAt: new Date(absoluteNow + absoluteMinutes * 60_000),
          },
        });
        const absoluteExpired = await requestAs(
          endpoint.method,
          endpoint.path(survey),
          cookie,
          endpoint.body ? endpoint.body(survey) : undefined,
        );
        expect(absoluteExpired.status, `${endpoint.family} absolute expiry`).toBe(401);
        expect(absoluteExpired.body.error.code).toBe('UNAUTHENTICATED');
        assertNoResourceData(absoluteExpired.body);
        assertSafeErrorBody(absoluteExpired);

        const renewalNow = Date.now();
        const nearIdleAt = new Date(renewalNow - idleMinutes * 60_000 + 60_000);
        await prisma.session.update({
          where: { id: session.id },
          data: {
            createdAt: new Date(renewalNow - 60_000),
            lastActivityAt: nearIdleAt,
            expiresAt: new Date(renewalNow + absoluteMinutes * 60_000),
          },
        });
        const beforeRenewal = await prisma.session.findUnique({ where: { id: session.id } });
        const renewed = await requestAs(
          endpoint.method,
          endpoint.path(survey),
          cookie,
          endpoint.body ? endpoint.body(survey) : undefined,
        );
        expect(renewed.status, `${endpoint.family} near-idle request`).toBe(
          endpoint.family === 'F-07' ? 201 : 200,
        );
        const afterRenewal = await prisma.session.findUnique({ where: { id: session.id } });
        expect(afterRenewal.lastActivityAt.getTime()).toBeGreaterThan(
          beforeRenewal.lastActivityAt.getTime(),
        );

        const followUp = await endpoint.followUp(survey, cookie, renewed);
        expect(followUp.status, `${endpoint.family} request after renewal`).toBe(200);
      }
    },
    120000,
  );

  it('TC-INT-18: recursively scans representative 4xx and injected 5xx bodies for SQL and stack traces', async () => {
    const respondent = await findUser(RESPONDENT1);
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createFixture({
      status: 'published',
      eligibleRespondentIds: [respondent.id],
    });
    const submitted = await submitResponse(await loginUser(RESPONDENT1), survey);
    expect(submitted.status).toBe(201);
    const responseId = submitted.body.response.id;
    const unauthenticated = [
      await requestAs('put', `/api/owner/surveys/${survey.id}`, null, editBody()),
      await requestAs('delete', `/api/owner/surveys/${survey.id}`, null),
      await requestAs('post', `/api/owner/surveys/${survey.id}/duplicate`, null),
      await requestAs('post', '/api/owner/surveys', null, createBody()),
      await requestAs('post', `/api/surveys/${survey.id}/responses`, null, answerBody(survey)),
      await requestAs('post', `/api/owner/surveys/${survey.id}/close`, null),
      await requestAs('get', `/api/owner/surveys/${survey.id}/eligibility`, null),
      await requestAs('put', `/api/owner/surveys/${survey.id}/eligibility`, null, {
        mode: 'selected',
        respondentIds: [respondent.id],
      }),
      await requestAs('get', '/api/owner/surveys/respondents', null),
      await requestAs('get', `/api/owner/surveys/${survey.id}/responses`, null),
      await requestAs('get', '/api/responses', null),
      await requestAs('get', `/api/responses/${responseId}`, null),
    ];
    for (const response of unauthenticated) {
      expect(response.status).toBe(401);
      assertSafeErrorBody(response);
    }

    const injectedFailure = () => new Error('SELECT secret FROM internal_sprint2_table');
    const serverErrors = [];
    const editFailureSurvey = await createFixture({ status: 'draft' });
    vi.spyOn(prisma, '$transaction').mockImplementation(async () => {
      throw injectedFailure();
    });
    serverErrors.push(
      await request(app)
        .put(`/api/owner/surveys/${editFailureSurvey.id}`)
        .set('Cookie', ownerCookie)
        .send(editBody()),
    );
    vi.restoreAllMocks();

    vi.spyOn(prisma.survey, 'updateMany').mockRejectedValue(injectedFailure());
    serverErrors.push(
      await request(app)
        .post(`/api/owner/surveys/${survey.id}/close`)
        .set('Cookie', ownerCookie),
    );
    vi.restoreAllMocks();

    const submissionSurvey = await createFixture({ status: 'published' });
    const respondentCookie = await loginUser(RESPONDENT1);
    vi.spyOn(prisma, '$transaction').mockImplementation(async () => {
      throw injectedFailure();
    });
    serverErrors.push(await submitResponse(respondentCookie, submissionSurvey));
    vi.restoreAllMocks();

    const draftSurvey = await createFixture({ status: 'draft' });
    const respondentId = respondent.id;
    vi.spyOn(prisma, '$transaction').mockImplementation(async () => {
      throw injectedFailure();
    });
    serverErrors.push(
      await request(app)
        .put(`/api/owner/surveys/${draftSurvey.id}/eligibility`)
        .set('Cookie', ownerCookie)
        .send({ mode: 'selected', respondentIds: [respondentId] }),
    );
    vi.restoreAllMocks();

    vi.spyOn(prisma.user, 'findMany').mockRejectedValue(injectedFailure());
    serverErrors.push(await request(app).get('/api/owner/surveys/respondents').set('Cookie', ownerCookie));
    vi.restoreAllMocks();

    vi.spyOn(prisma.response, 'findMany').mockRejectedValue(injectedFailure());
    serverErrors.push(
      await request(app)
        .get(`/api/owner/surveys/${survey.id}/responses`)
        .set('Cookie', ownerCookie),
    );
    vi.restoreAllMocks();

    vi.spyOn(prisma.response, 'findMany').mockRejectedValue(injectedFailure());
    serverErrors.push(await request(app).get('/api/responses').set('Cookie', await loginUser(RESPONDENT1)));
    vi.restoreAllMocks();

    for (const response of serverErrors) {
      expect(response.status).toBe(500);
      assertSafeErrorBody(response);
    }
  });
});
