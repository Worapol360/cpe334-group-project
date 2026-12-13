import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const OWNER2 = 'owner2@example.test';
const RESPONDENT1 = 'respondent1@example.test';
const RESPONDENT2 = 'respondent2@example.test';

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: SEED_PASSWORD });
  expect(res.status).toBe(200);
  return cookieFrom(res);
}

async function findUser(email) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error(`Seed user not found: ${email}`);
  return user;
}

async function createSurvey({
  ownerEmail = OWNER1,
  title = 'F-12 anonymous survey',
  mode = 'anonymous',
  status = 'published',
  eligibilityMode = 'all',
  respondentIds = [],
  allTypes = true,
} = {}) {
  const owner = await findUser(ownerEmail);
  const questions = allTypes
    ? [
        {
          position: 1,
          text: 'Choose one',
          type: 'single_choice',
          options: { create: [{ position: 1, label: 'Option A' }, { position: 2, label: 'Option B' }] },
        },
        { position: 2, text: 'Rate this', type: 'rating' },
        {
          position: 3,
          text: 'Choose several',
          type: 'multi_select',
          minSelections: 1,
          maxSelections: 2,
          options: { create: [{ position: 1, label: 'First' }, { position: 2, label: 'Second' }] },
        },
        { position: 4, text: 'Comment', type: 'free_text' },
      ]
    : [
        {
          position: 1,
          text: 'Choose one',
          type: 'single_choice',
          options: { create: [{ position: 1, label: 'Option A' }, { position: 2, label: 'Option B' }] },
        },
      ];
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'F-12 API fixture',
      status,
      mode,
      eligibilityMode,
      publishedAt: status === 'draft' ? null : new Date('2026-12-01T10:00:00.000Z'),
      closedAt: status === 'closed' ? new Date('2026-12-02T10:00:00.000Z') : null,
      eligibilities:
        eligibilityMode === 'selected'
          ? { create: respondentIds.map((respondentId) => ({ respondentId })) }
          : undefined,
      questions: { create: questions },
    },
    include: { questions: { orderBy: { position: 'asc' }, include: { options: { orderBy: { position: 'asc' } } } } },
  });
}

function validAnswers(survey) {
  const [single, rating, multi, text] = survey.questions;
  return [
    { questionId: single.id, optionId: single.options[0].id },
    { questionId: rating.id, ratingValue: 4 },
    { questionId: multi.id, optionIds: [multi.options[0].id, multi.options[1].id] },
    { questionId: text.id, text: 'Useful feedback' },
  ];
}

function submit(cookie, surveyId, body) {
  const req = request(app).post(`/api/surveys/${surveyId}/responses`);
  if (cookie) req.set('Cookie', cookie);
  return req.send(body);
}

function setMode(cookie, surveyId, body) {
  const req = request(app).patch(`/api/owner/surveys/${surveyId}/mode`);
  if (cookie) req.set('Cookie', cookie);
  return req.send(body);
}

function getRaw(cookie, surveyId) {
  const req = request(app).get(`/api/owner/surveys/${surveyId}/responses`);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

function collectKeys(value, keys = new Set()) {
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      keys.add(key);
      collectKeys(nested, keys);
    }
  }
  return keys;
}

function expectNoIdentityOrTiming(body, allowedKeys = []) {
  for (const key of collectKeys(body)) {
    if (allowedKeys.includes(key)) continue;
    expect(key).not.toMatch(/respondent|participation|user|email|name|submitted.?at|participated.?at|participated.?on|response.?id/i);
  }
}

async function anonymousCounts(surveyId) {
  const [participations, responses, answers, options] = await Promise.all([
    prisma.$queryRaw`SELECT COUNT(*)::int AS count FROM participations WHERE survey_id = ${surveyId}`,
    prisma.$queryRaw`SELECT COUNT(*)::int AS count FROM anonymous_responses WHERE survey_id = ${surveyId}`,
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS count
      FROM anonymous_answers aa
      JOIN anonymous_responses ar ON ar.id = aa.anonymous_response_id
      WHERE ar.survey_id = ${surveyId}
    `,
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS count
      FROM anonymous_answer_options aao
      JOIN anonymous_answers aa ON aa.id = aao.anonymous_answer_id
      JOIN anonymous_responses ar ON ar.id = aa.anonymous_response_id
      WHERE ar.survey_id = ${surveyId}
    `,
  ]);
  return [participations[0].count, responses[0].count, answers[0].count, options[0].count];
}

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-12 Anonymous mode API', () => {
  it('TC-F12-01: create defaults to identified and explicitly identified preserves the Sprint 2 response shape', async () => {
    const cookie = await loginUser(OWNER1);
    const definition = {
      title: 'TC-F12-01 default mode',
      description: null,
      questions: [
        {
          position: 1,
          text: 'Choose one',
          type: 'single_choice',
          options: [{ position: 1, label: 'Option A' }, { position: 2, label: 'Option B' }],
        },
      ],
    };

    const omitted = await request(app).post('/api/owner/surveys').set('Cookie', cookie).send(definition);
    const explicit = await request(app)
      .post('/api/owner/surveys')
      .set('Cookie', cookie)
      .send({ ...definition, title: 'TC-F12-01 explicit mode', mode: 'identified' });

    expect(omitted.status).toBe(201);
    expect(explicit.status).toBe(201);
    expect(omitted.body.survey).toMatchObject({ status: 'draft', mode: 'identified' });
    expect(explicit.body.survey).toMatchObject({ status: 'draft', mode: 'identified' });
    expect(await prisma.survey.findUnique({ where: { id: omitted.body.survey.id } })).toMatchObject({
      mode: 'identified',
      status: 'draft',
    });
    expect(await prisma.survey.findUnique({ where: { id: explicit.body.survey.id } })).toMatchObject({
      mode: 'identified',
      status: 'draft',
    });
  });

  it('TC-F12-02: create accepts anonymous and rejects invalid mode with fields[] and no row', async () => {
    const cookie = await loginUser(OWNER1);
    const definition = {
      title: 'TC-F12-02 anonymous create',
      description: null,
      mode: 'anonymous',
      questions: [
        {
          position: 1,
          text: 'Choose one',
          type: 'single_choice',
          options: [{ position: 1, label: 'Option A' }, { position: 2, label: 'Option B' }],
        },
      ],
    };

    const created = await request(app).post('/api/owner/surveys').set('Cookie', cookie).send(definition);
    const invalid = await request(app)
      .post('/api/owner/surveys')
      .set('Cookie', cookie)
      .send({ ...definition, title: 'TC-F12-02 invalid mode', mode: 'secret' });

    expect(created.status).toBe(201);
    expect(created.body.survey).toMatchObject({ status: 'draft', mode: 'anonymous' });
    expect((await prisma.survey.findUnique({ where: { id: created.body.survey.id } })).mode).toBe('anonymous');
    expect(invalid.status).toBe(422);
    expect(invalid.body.error?.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(invalid.body.error?.fields)).toBe(true);
    expect(invalid.body.error.fields.length).toBeGreaterThan(0);
    expect(await prisma.survey.count({ where: { title: 'TC-F12-02 invalid mode' } })).toBe(0);
  });

  it('TC-F12-03: mode changes only on an owned draft and stays unchanged after publish', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const owner2Cookie = await loginUser(OWNER2);
    const respondentCookie = await loginUser(RESPONDENT1);
    const owner = await findUser(OWNER1);
    const draft = await createSurvey({ status: 'draft' });
    const published = await createSurvey({ title: 'TC-F12-03 published', status: 'published' });

    const changed = await setMode(ownerCookie, draft.id, {
      mode: 'anonymous',
      ownerId: (await findUser(OWNER2)).id,
      status: 'published',
    });
    expect(changed.status).toBe(200);
    expect(changed.body.survey).toMatchObject({ id: draft.id, status: 'draft', mode: 'anonymous' });
    const storedDraft = await prisma.survey.findUnique({ where: { id: draft.id } });
    expect(storedDraft).toMatchObject({ ownerId: owner.id, status: 'draft', mode: 'anonymous' });

    const locked = await setMode(ownerCookie, published.id, { mode: 'identified' });
    expect(locked.status).toBe(409);
    expect(locked.body.error?.code).toBe('INVALID_STATE_TRANSITION');
    expect((await prisma.survey.findUnique({ where: { id: published.id } })).mode).toBe('anonymous');

    for (const [res, status, code] of [
      [await setMode(undefined, draft.id, { mode: 'identified' }), 401, 'UNAUTHENTICATED'],
      [await setMode(respondentCookie, draft.id, { mode: 'identified' }), 403, 'FORBIDDEN'],
      [await setMode(owner2Cookie, draft.id, { mode: 'identified' }), 404, 'NOT_FOUND'],
      [await setMode(ownerCookie, 999999999, { mode: 'identified' }), 404, 'NOT_FOUND'],
    ]) {
      expect(res.status).toBe(status);
      expect(res.body.error?.code).toBe(code);
      expect(res.body.survey).toBeUndefined();
    }
  });

  it('TC-F12-04: anonymous submit stores all answer types and participation without a response identifier or timestamp', async () => {
    const survey = await createSurvey();
    const respondent = await findUser(RESPONDENT1);
    const cookie = await loginUser(RESPONDENT1);
    const before = Date.now();
    const res = await submit(cookie, survey.id, { mode: 'identified', answers: validAnswers(survey) });
    const after = Date.now();

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ message: 'Response submitted', mode: 'anonymous' });
    const [participations, responses, answers, options] = await anonymousCounts(survey.id);
    expect([participations, responses, answers, options]).toEqual([1, 1, 4, 2]);
    const [participation] = await prisma.$queryRaw`
      SELECT survey_id, respondent_id, participated_at
      FROM participations
      WHERE survey_id = ${survey.id}
    `;
    expect(participation).toMatchObject({ survey_id: survey.id, respondent_id: respondent.id });
    expect(participation.participated_at.getTime()).toBeGreaterThanOrEqual(before - 5000);
    expect(participation.participated_at.getTime()).toBeLessThanOrEqual(after + 5000);
    const rows = await prisma.$queryRaw`
      SELECT aa.*, ar.id AS anonymous_response_id
      FROM anonymous_answers aa
      JOIN anonymous_responses ar ON ar.id = aa.anonymous_response_id
      WHERE ar.survey_id = ${survey.id}
    `;
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row).not.toHaveProperty('respondent_id');
      expect(row).not.toHaveProperty('participation_id');
      expect(row).not.toHaveProperty('submitted_at');
      expect(row).not.toHaveProperty('participated_at');
    }
  });

  it('TC-F12-05: repeated and racing submissions by the same account leave one anonymous answer set', async () => {
    const survey = await createSurvey({ allTypes: false });
    const firstCookie = await loginUser(RESPONDENT1);
    const secondCookie = await loginUser(RESPONDENT1);
    const answer = { answers: [{ questionId: survey.questions[0].id, optionId: survey.questions[0].options[0].id }] };

    expect((await submit(firstCookie, survey.id, answer)).status).toBe(201);
    const repeat = await submit(secondCookie, survey.id, answer);
    expect(repeat.status).toBe(409);
    expect(repeat.body.error?.code).toBe('DUPLICATE_RESPONSE');

    const raceSurvey = await createSurvey({ title: 'TC-F12-05 race', allTypes: false });
    const requests = Array.from({ length: 5 }, (_, index) =>
      submit(index % 2 === 0 ? firstCookie : secondCookie, raceSurvey.id, {
        answers: [{ questionId: raceSurvey.questions[0].id, optionId: raceSurvey.questions[0].options[1].id }],
      }),
    );
    const results = await Promise.all(requests);
    expect(results.filter((result) => result.status === 201)).toHaveLength(1);
    expect(results.filter((result) => result.status === 409)).toHaveLength(4);
    expect(results.filter((result) => result.body.error?.code === 'DUPLICATE_RESPONSE')).toHaveLength(4);
    expect(await anonymousCounts(survey.id)).toEqual([1, 1, 1, 0]);
    expect(await anonymousCounts(raceSurvey.id)).toEqual([1, 1, 1, 0]);
  });

  it('TC-F12-06: anonymous, wrong-role, other-owner and unknown callers receive the exact F-12 status matrix', async () => {
    const survey = await createSurvey({ allTypes: false });
    const ownerCookie = await loginUser(OWNER1);
    const otherOwnerCookie = await loginUser(OWNER2);
    const respondentCookie = await loginUser(RESPONDENT1);
    const answer = { answers: [{ questionId: survey.questions[0].id, optionId: survey.questions[0].options[0].id }] };
    const attempts = [
      [await setMode(undefined, survey.id, { mode: 'identified' }), 401, 'UNAUTHENTICATED'],
      [await setMode(respondentCookie, survey.id, { mode: 'identified' }), 403, 'FORBIDDEN'],
      [await setMode(otherOwnerCookie, survey.id, { mode: 'identified' }), 404, 'NOT_FOUND'],
      [await submit(undefined, survey.id, answer), 401, 'UNAUTHENTICATED'],
      [await submit(ownerCookie, survey.id, answer), 403, 'FORBIDDEN'],
      [await submit(respondentCookie, 999999999, answer), 404, 'NOT_FOUND'],
      [await getRaw(undefined, survey.id), 401, 'UNAUTHENTICATED'],
      [await getRaw(respondentCookie, survey.id), 403, 'FORBIDDEN'],
      [await getRaw(otherOwnerCookie, survey.id), 404, 'NOT_FOUND'],
      [await getRaw(ownerCookie, 999999999), 404, 'NOT_FOUND'],
      [await request(app).get('/api/responses'), 401, 'UNAUTHENTICATED'],
      [await request(app).get('/api/responses').set('Cookie', ownerCookie), 403, 'FORBIDDEN'],
    ];

    for (const [res, status, code] of attempts) {
      expect(res.status).toBe(status);
      expect(res.body.error?.code).toBe(code);
      expect(res.body.responses).toBeUndefined();
      expect(res.body.response).toBeUndefined();
      expect(res.body.survey).toBeUndefined();
    }
    expect(await anonymousCounts(survey.id)).toEqual([0, 0, 0, 0]);
  });

  it('TC-F12-07: invalid answer shapes return fields[] and leave all anonymous persistence tables unchanged', async () => {
    const survey = await createSurvey({ allTypes: false });
    const cookie = await loginUser(RESPONDENT1);
    const question = survey.questions[0];
    const before = await anonymousCounts(survey.id);
    const invalidBodies = [
      { answers: [] },
      { answers: [{ questionId: question.id, optionId: question.options[0].id }, { questionId: 999999, ratingValue: 3 }] },
      { answers: [{ questionId: question.id, optionId: 999999 }] },
      { answers: [{ questionId: question.id, ratingValue: 9 }] },
    ];

    for (const body of invalidBodies) {
      const res = await submit(cookie, survey.id, body);
      expect(res.status).toBe(422);
      expect(res.body.error?.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(res.body.error?.fields)).toBe(true);
      expect(res.body.error.fields.length).toBeGreaterThan(0);
      expect(await anonymousCounts(survey.id)).toEqual(before);
    }
  });

  it('TC-F12-08: history exposes only anonymous survey title and UTC participation date; detail is exactly 404', async () => {
    const survey = await createSurvey({ title: 'TC-F12-08 anonymous history', allTypes: false });
    const cookie = await loginUser(RESPONDENT1);
    const submitted = await submit(cookie, survey.id, {
      answers: [{ questionId: survey.questions[0].id, optionId: survey.questions[0].options[0].id }],
    });
    expect(submitted.status).toBe(201);
    const [anonymousResponse] = await prisma.$queryRaw`
      SELECT id FROM anonymous_responses WHERE survey_id = ${survey.id}
    `;

    const history = await request(app).get('/api/responses').set('Cookie', cookie);
    expect(history.status).toBe(200);
    expect(history.body.responses).toContainEqual({
      surveyId: survey.id,
      title: survey.title,
      participatedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      mode: 'anonymous',
      detailAvailable: false,
    });
    const anonymousHistoryRow = history.body.responses.find((row) => row.surveyId === survey.id);
    expect(Object.keys(anonymousHistoryRow).sort()).toEqual(
      ['detailAvailable', 'mode', 'participatedOn', 'surveyId', 'title'].sort(),
    );
    expectNoIdentityOrTiming({ responses: [anonymousHistoryRow] }, ['participatedOn']);

    const detail = await request(app)
      .get(`/api/responses/${anonymousResponse.id}`)
      .set('Cookie', cookie);
    expect(detail.status).toBe(404);
    expect(detail.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Response not found' },
    });
  });

  it('TC-F12-09: anonymous F-05 count includes responses and F-10 shows answer-only rows after publish', async () => {
    const survey = await createSurvey({ title: 'TC-F12-09 anonymous viewer', allTypes: false });
    const respondentCookie = await loginUser(RESPONDENT1);
    const ownerCookie = await loginUser(OWNER1);
    const response = await submit(respondentCookie, survey.id, {
      answers: [{ questionId: survey.questions[0].id, optionId: survey.questions[0].options[1].id }],
    });
    expect(response.status).toBe(201);

    const [summary, raw] = await Promise.all([
      request(app).get(`/api/owner/surveys/${survey.id}/summary`).set('Cookie', ownerCookie),
      getRaw(ownerCookie, survey.id),
    ]);
    expect(summary.status).toBe(200);
    expect(summary.body.summary.responseCount).toBe(1);
    expect(raw.status).toBe(200);
    expect(raw.body).toMatchObject({ page: 1, limit: 20, total: 1 });
    expect(raw.body.responses[0].answers).toEqual([
      expect.objectContaining({ questionId: survey.questions[0].id, optionLabel: 'Option B' }),
    ]);
    expect(Object.keys(raw.body.responses[0]).sort()).toEqual(['answers']);
    expectNoIdentityOrTiming(raw.body);

    const draft = await createSurvey({ title: 'TC-F12-09 draft', status: 'draft', allTypes: false });
    const draftViewer = await getRaw(ownerCookie, draft.id);
    expect(draftViewer.status).toBe(409);
    expect(draftViewer.body.error?.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('TC-F12-12: five concurrent submissions accept exactly one and persist one participation and answer set', async () => {
    const survey = await createSurvey({ title: 'TC-F12-12 concurrent', allTypes: false });
    const cookies = await Promise.all([
      loginUser(RESPONDENT1),
      loginUser(RESPONDENT1),
      loginUser(RESPONDENT1),
      loginUser(RESPONDENT1),
      loginUser(RESPONDENT1),
    ]);
    const results = await Promise.all(
      cookies.map((cookie) =>
        submit(cookie, survey.id, {
          answers: [{ questionId: survey.questions[0].id, optionId: survey.questions[0].options[0].id }],
        }),
      ),
    );
    expect(results.filter((result) => result.status === 201)).toHaveLength(1);
    expect(results.filter((result) => result.status === 409)).toHaveLength(4);
    expect(results.filter((result) => result.body.error?.code === 'DUPLICATE_RESPONSE')).toHaveLength(4);
    expect(await anonymousCounts(survey.id)).toEqual([1, 1, 1, 0]);
    expectNoIdentityOrTiming(results.find((result) => result.status === 201).body);
  });
});
