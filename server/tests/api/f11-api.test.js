import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  return cookieFrom(res);
}

function getHistory(cookie, query = {}) {
  const req = request(app).get('/api/responses').query(query);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

function getResponseDetail(responseId, cookie) {
  const req = request(app).get(`/api/responses/${responseId}`);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

async function createHistorySurvey({
  ownerId,
  title,
  status = 'published',
} = {}) {
  return prisma.survey.create({
    data: {
      ownerId,
      title,
      description: 'F-11 response history fixture',
      status,
      mode: 'identified',
      publishedAt: status === 'draft' ? null : new Date('2026-12-01T10:00:00.000Z'),
      closedAt: status === 'closed' ? new Date('2026-12-02T10:00:00.000Z') : null,
      questions: {
        create: [
          {
            position: 1,
            text: 'Pick a topic',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Git' },
                { position: 2, label: 'Testing' },
              ],
            },
          },
        ],
      },
    },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      },
    },
  });
}

async function createHistoryRows({ ownerId, respondentId, count, prefix, status = 'published' }) {
  const surveys = await Promise.all(
    Array.from({ length: count }, (_, index) =>
      createHistorySurvey({
        ownerId,
        title: `${prefix} survey ${index + 1}`,
        status,
      }),
    ),
  );
  const start = Date.parse('2026-12-01T00:00:00.000Z');
  const rows = await Promise.all(
    surveys.map((survey, index) =>
      prisma.response.create({
        data: {
          surveyId: survey.id,
          respondentId,
          submittedAt: new Date(start + index * 60_000),
        },
        include: { survey: true },
      }),
    ),
  );
  return rows;
}

function collectKeys(value, acc = new Set()) {
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      acc.add(key);
      collectKeys(nested, acc);
    }
  }
  return acc;
}

function expectNoPrivateFields(body) {
  for (const key of collectKeys(body)) {
    expect(key).not.toMatch(
      /password|token|session|sid|revoked|last.?activity|expires|ownerId|owner_id|respondentId|respondent_id|role/i,
    );
  }
}

function expectNoResponseData(body) {
  expect(body.responses).toBeUndefined();
  expect(body.response).toBeUndefined();
  expect(body.answers).toBeUndefined();
}

beforeEach(async () => {
  await resetAndSeed();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-11 Respondent Response History API Tests', () => {
  it('TC-F11-01: returns only the respondent’s three rows newest first with exact DB values and a stable order', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const respondent = await prisma.user.findUnique({ where: { email: RESPONDENT1 } });
    const otherRespondent = await prisma.user.findUnique({ where: { email: RESPONDENT2 } });
    const ownRows = await createHistoryRows({
      ownerId: owner.id,
      respondentId: respondent.id,
      count: 3,
      prefix: 'F-11 ordered',
    });
    await createHistoryRows({
      ownerId: owner.id,
      respondentId: otherRespondent.id,
      count: 1,
      prefix: 'F-11 private',
    });
    const cookie = await loginUser(RESPONDENT1);

    const [first, repeated] = await Promise.all([getHistory(cookie), getHistory(cookie)]);

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ page: 1, limit: 20, total: 3 });
    const newestFirst = ownRows.slice().reverse();
    expect(first.body.responses.map((row) => row.responseId)).toEqual(
      newestFirst.map((row) => row.id),
    );
    expect(first.body.responses).toEqual(
      newestFirst.map((row) => ({
        responseId: row.id,
        surveyId: row.surveyId,
        title: row.survey.title,
        submittedAt: row.submittedAt.toISOString(),
      })),
    );
    for (const row of first.body.responses) {
      expect(Object.keys(row).sort()).toEqual(['responseId', 'submittedAt', 'surveyId', 'title']);
    }
    expect(repeated.body.responses).toEqual(first.body.responses);
    expectNoPrivateFields(first.body);
  });

  it('TC-F11-02: applies default and maximum page sizes, empty-page totals, and 422 validation fields', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const respondent = await prisma.user.findUnique({ where: { email: RESPONDENT1 } });
    const rows = await createHistoryRows({
      ownerId: owner.id,
      respondentId: respondent.id,
      count: 21,
      prefix: 'F-11 pagination',
    });
    const cookie = await loginUser(RESPONDENT1);
    const newestFirst = rows.slice().reverse().map((row) => row.id);

    const first = await getHistory(cookie);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ page: 1, limit: 20, total: 21 });
    expect(first.body.responses.map((row) => row.responseId)).toEqual(newestFirst.slice(0, 20));

    const last = await getHistory(cookie, { page: 2 });
    expect(last.status).toBe(200);
    expect(last.body).toMatchObject({ page: 2, limit: 20, total: 21 });
    expect(last.body.responses.map((row) => row.responseId)).toEqual(newestFirst.slice(20));

    const beyondLast = await getHistory(cookie, { page: 3 });
    expect(beyondLast.status).toBe(200);
    expect(beyondLast.body).toMatchObject({ page: 3, limit: 20, total: 21, responses: [] });

    const maximum = await getHistory(cookie, { limit: 100 });
    expect(maximum.status).toBe(200);
    expect(maximum.body).toMatchObject({ page: 1, limit: 100, total: 21 });
    expect(maximum.body.responses).toHaveLength(21);

    for (const [query, field] of [
      [{ limit: 101 }, 'limit'],
      [{ page: 0 }, 'page'],
      [{ page: -1 }, 'page'],
      [{ page: 'abc' }, 'page'],
      [{ page: '1.5' }, 'page'],
      [{ limit: 0 }, 'limit'],
      [{ limit: -1 }, 'limit'],
      [{ limit: 'abc' }, 'limit'],
      [{ limit: '1.5' }, 'limit'],
    ]) {
      const invalid = await getHistory(cookie, query);
      expect(invalid.status).toBe(422);
      expect(invalid.body.error?.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(invalid.body.error?.fields)).toBe(true);
      expect(invalid.body.error.fields.map((entry) => entry.field)).toContain(field);
      expectNoResponseData(invalid.body);
    }
  });

  it('TC-F11-03: returns the default empty page for a respondent with no responses', async () => {
    const cookie = await loginUser(RESPONDENT1);

    const res = await getHistory(cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ responses: [], page: 1, limit: 20, total: 0 });
  });

  it('TC-F11-04: denies another respondent, an owner, and an anonymous user access to response detail', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const respondent = await prisma.user.findUnique({ where: { email: RESPONDENT1 } });
    const survey = await createHistorySurvey({ ownerId: owner.id, title: 'F-11 detail access' });
    const question = survey.questions[0];
    const stored = await prisma.response.create({
      data: {
        surveyId: survey.id,
        respondentId: respondent.id,
        submittedAt: new Date(),
        answers: {
          create: [{ questionId: question.id, optionId: question.options[0].id }],
        },
      },
    });
    const respondent2Cookie = await loginUser(RESPONDENT2);
    const ownerCookie = await loginUser(OWNER1);

    const denied = [
      [await getResponseDetail(stored.id, respondent2Cookie), 403],
      [await getResponseDetail(stored.id, ownerCookie), 403],
      [await getResponseDetail(stored.id, null), 401],
    ];

    for (const [res, status] of denied) {
      expect(res.status).toBe(status);
      expect(res.body.response).toBeUndefined();
      expect(res.body.answers).toBeUndefined();
    }
  });

  it('TC-F11-05: keeps a response to a closed survey in the respondent’s history', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const respondent = await prisma.user.findUnique({ where: { email: RESPONDENT1 } });
    const [row] = await createHistoryRows({
      ownerId: owner.id,
      respondentId: respondent.id,
      count: 1,
      prefix: 'F-11 closed',
      status: 'closed',
    });
    const cookie = await loginUser(RESPONDENT1);

    const res = await getHistory(cookie);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.responses).toContainEqual({
      responseId: row.id,
      surveyId: row.surveyId,
      title: row.survey.title,
      submittedAt: row.submittedAt.toISOString(),
    });
  });

  it('TC-F11-06: ignores respondentId in both query and body and returns session-owned rows only', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const respondent1 = await prisma.user.findUnique({ where: { email: RESPONDENT1 } });
    const respondent2 = await prisma.user.findUnique({ where: { email: RESPONDENT2 } });
    const [ownRow] = await createHistoryRows({
      ownerId: owner.id,
      respondentId: respondent1.id,
      count: 1,
      prefix: 'F-11 own ignored-id',
    });
    const [otherRow] = await createHistoryRows({
      ownerId: owner.id,
      respondentId: respondent2.id,
      count: 1,
      prefix: 'F-11 other ignored-id',
    });
    const cookie = await loginUser(RESPONDENT1);

    const queryAttempt = await getHistory(cookie, { respondentId: respondent2.id });
    const bodyAttempt = await request(app)
      .get('/api/responses')
      .set('Cookie', cookie)
      .send({ respondentId: respondent2.id });

    for (const res of [queryAttempt, bodyAttempt]) {
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.responses.map((row) => row.responseId)).toEqual([ownRow.id]);
      expect(res.body.responses.map((row) => row.responseId)).not.toContain(otherRow.id);
    }
  });

  it('TC-F11-07: changes from empty to one stored response with a submission time within five seconds of the app clock', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const respondent = await prisma.user.findUnique({ where: { email: RESPONDENT1 } });
    const survey = await createHistorySurvey({ ownerId: owner.id, title: 'F-11 persistence journey' });
    const cookie = await loginUser(RESPONDENT1);
    const before = Date.now();

    const empty = await getHistory(cookie);
    expect(empty.status).toBe(200);
    expect(empty.body.total).toBe(0);

    const submitted = await request(app)
      .post(`/api/surveys/${survey.id}/responses`)
      .set('Cookie', cookie)
      .send({
        answers: [
          {
            questionId: survey.questions[0].id,
            optionId: survey.questions[0].options[0].id,
          },
        ],
      });
    const after = Date.now();
    expect(submitted.status).toBe(201);

    const [history, stored] = await Promise.all([
      getHistory(cookie),
      prisma.response.findUnique({
        where: { surveyId_respondentId: { surveyId: survey.id, respondentId: respondent.id } },
        include: { survey: true },
      }),
    ]);

    expect(history.status).toBe(200);
    expect(history.body.total).toBe(1);
    expect(history.body.responses).toHaveLength(1);
    expect(history.body.responses[0]).toEqual({
      responseId: stored.id,
      surveyId: stored.surveyId,
      title: stored.survey.title,
      submittedAt: stored.submittedAt.toISOString(),
    });
    const submittedAt = Date.parse(history.body.responses[0].submittedAt);
    expect(Number.isNaN(submittedAt)).toBe(false);
    expect(submittedAt).toBeGreaterThanOrEqual(before - 5000);
    expect(submittedAt).toBeLessThanOrEqual(after + 5000);
  });

  it('TC-F11-08: denies the owner list access with no response data', async () => {
    const ownerCookie = await loginUser(OWNER1);

    const res = await getHistory(ownerCookie);

    expect(res.status).toBe(403);
    expect(res.body.error?.code).toBe('FORBIDDEN');
    expectNoResponseData(res.body);
  });

  it('TC-F11-11: owner list and another respondent detail denials contain no answer or private data', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const respondent = await prisma.user.findUnique({ where: { email: RESPONDENT1 } });
    const survey = await createHistorySurvey({ ownerId: owner.id, title: 'F-11 denial privacy' });
    const stored = await prisma.response.create({
      data: {
        surveyId: survey.id,
        respondentId: respondent.id,
        submittedAt: new Date(),
        answers: {
          create: [
            {
              questionId: survey.questions[0].id,
              optionId: survey.questions[0].options[0].id,
            },
          ],
        },
      },
    });
    const ownerCookie = await loginUser(OWNER1);
    const respondent2Cookie = await loginUser(RESPONDENT2);

    const denied = [
      await getHistory(ownerCookie),
      await getResponseDetail(stored.id, respondent2Cookie),
    ];

    for (const res of denied) {
      expect(res.status).toBe(403);
      expectNoResponseData(res.body);
      expectNoPrivateFields(res.body);
    }
  });
});
