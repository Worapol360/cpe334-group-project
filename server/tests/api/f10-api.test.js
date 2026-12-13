import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const OWNER2 = 'owner2@example.test';
const RESPONDENT1 = 'respondent1@example.test';
const RESPONDENT2 = 'respondent2@example.test';

// Sprint 1 F-05 privacy and aggregate regressions remain covered by
// tests/api/f05-api.test.js (TC-F05-06/07/11); this suite adds raw access only.
function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return cookieFrom(res);
}

function getRawResponses(surveyId, cookie, query = {}) {
  const req = request(app).get(`/api/owner/surveys/${surveyId}/responses`).query(query);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

async function createSurvey({ ownerEmail = OWNER1, status = 'published', title = 'F-10 API survey' } = {}) {
  const owner = await prisma.user.findUnique({ where: { email: ownerEmail } });
  const survey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'F-10 raw-response fixture',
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
                { position: 3, label: 'CI/CD' },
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
  return survey;
}

async function createAllTypeSurvey() {
  const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: 'F-10 all answer types',
      status: 'published',
      mode: 'identified',
      publishedAt: new Date('2026-12-01T10:00:00.000Z'),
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
                { position: 3, label: 'CI/CD' },
              ],
            },
          },
          { position: 2, text: 'Rate the lab', type: 'rating' },
          {
            position: 3,
            text: 'Select topics',
            type: 'multi_select',
            minSelections: 1,
            maxSelections: 3,
            options: {
              create: [
                { position: 1, label: 'Git' },
                { position: 2, label: 'Testing' },
                { position: 3, label: 'CI/CD' },
              ],
            },
          },
          { position: 4, text: 'What should improve?', type: 'free_text' },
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

async function submitAllTypes(survey, email = RESPONDENT1, freeText = 'lab was useful') {
  const cookie = await loginUser(email);
  const [single, rating, multi, text] = survey.questions;
  const answers = [
    { questionId: single.id, optionId: single.options[1].id },
    { questionId: rating.id, ratingValue: 4 },
    { questionId: multi.id, optionIds: [multi.options[0].id, multi.options[2].id] },
    { questionId: text.id, text: freeText },
  ];
  const before = Date.now();
  const submitted = await request(app)
    .post(`/api/surveys/${survey.id}/responses`)
    .set('Cookie', cookie)
    .send({ answers });
  const after = Date.now();
  expect(submitted.status).toBe(201);
  return { answers, before, after, submitted };
}

async function createResponseRows(surveyId, count, prefix = 'f10-voter-') {
  const users = await Promise.all(
    Array.from({ length: count }, (_, index) =>
      prisma.user.create({
        data: {
          email: `${prefix}${index + 1}@example.test`,
          displayName: `F-10 Respondent ${index + 1}`,
          role: 'respondent',
          passwordHash: 'not-a-real-hash',
        },
      }),
    ),
  );
  const base = Date.parse('2026-12-01T00:00:00.000Z');
  await prisma.response.createMany({
    data: users.map((respondent, index) => ({
      surveyId,
      respondentId: respondent.id,
      submittedAt: new Date(base + index * 60_000),
    })),
  });
  return prisma.response.findMany({
    where: { surveyId },
    include: { respondent: true },
    orderBy: { submittedAt: 'asc' },
  });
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
  const keys = collectKeys(body);
  for (const key of keys) {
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

describe('F-10 Raw-response Access API Tests', () => {
  it('TC-F10-01: owner receives newest-first raw rows with identified respondent and every answer type matching stored rows', async () => {
    const survey = await createAllTypeSurvey();
    const { answers: submittedAnswers, before, after, submitted } = await submitAllTypes(survey);
    const ownerCookie = await loginUser(OWNER1);
    const owner2 = await prisma.user.findUnique({ where: { email: OWNER2 } });

    const res = await getRawResponses(survey.id, ownerCookie, {
      ownerId: owner2.id,
      status: 'draft',
      role: 'respondent',
    });

    expect(res.status).toBe(200);
    const row = res.body.responses[0];
    expect(res.body).toMatchObject({ page: 1, limit: 20, total: 1 });
    expect(row.responseId).toBe(submitted.body.response.id);

    const stored = await prisma.response.findUnique({
      where: { id: row.responseId },
      include: {
        respondent: true,
        answers: {
          include: { question: true, option: true, answerOptions: { include: { option: true } } },
        },
      },
    });
    expect(row.respondent).toEqual({
      id: stored.respondent.id,
      displayName: stored.respondent.displayName,
      email: stored.respondent.email,
    });
    expect(row.submittedAt).toBe(stored.submittedAt.toISOString());
    const submittedAt = Date.parse(row.submittedAt);
    expect(Number.isNaN(submittedAt)).toBe(false);
    expect(submittedAt).toBeGreaterThanOrEqual(before - 5000);
    expect(submittedAt).toBeLessThanOrEqual(after + 5000);

    const [single, rating, multi, freeText] = survey.questions;
    expect(row.answers).toHaveLength(4);
    expect(row.answers.find((answer) => answer.questionId === single.id)).toMatchObject({
      questionId: single.id,
      type: 'single_choice',
      optionId: single.options[1].id,
      optionLabel: 'Testing',
    });
    expect(row.answers.find((answer) => answer.questionId === rating.id)).toMatchObject({
      questionId: rating.id,
      type: 'rating',
      ratingValue: 4,
    });
    expect(row.answers.find((answer) => answer.questionId === multi.id)).toMatchObject({
      questionId: multi.id,
      type: 'multi_select',
      optionIds: [multi.options[0].id, multi.options[2].id],
      optionLabels: ['Git', 'CI/CD'],
    });
    expect(row.answers.find((answer) => answer.questionId === freeText.id)).toMatchObject({
      questionId: freeText.id,
      text: submittedAnswers.find((answer) => answer.questionId === freeText.id).text,
    });
    expect(row.answers.find((answer) => answer.questionId === freeText.id).text).toBe('lab was useful');
    expect(res.body.responses.map((response) => response.submittedAt)).toEqual([
      expect.any(String),
    ]);
  });

  it('TC-F10-02: response body recursively excludes password hashes, tokens, sessions, and internal fields', async () => {
    const survey = await createAllTypeSurvey();
    await submitAllTypes(survey);
    const ownerCookie = await loginUser(OWNER1);

    const res = await getRawResponses(survey.id, ownerCookie);

    expect(res.status).toBe(200);
    expectNoPrivateFields(res.body);
    expect(res.body.responses[0].respondent).toEqual(
      expect.objectContaining({ id: expect.any(Number), displayName: expect.any(String), email: expect.any(String) }),
    );
  });

  it('TC-F10-03: viewer total equals the F-05 summary responseCount', async () => {
    const survey = await createSurvey();
    await createResponseRows(survey.id, 3);
    const ownerCookie = await loginUser(OWNER1);

    const [raw, summary] = await Promise.all([
      getRawResponses(survey.id, ownerCookie),
      request(app).get(`/api/owner/surveys/${survey.id}/summary`).set('Cookie', ownerCookie),
    ]);

    expect(raw.status).toBe(200);
    expect(summary.status).toBe(200);
    expect(raw.body.total).toBe(3);
    expect(raw.body.total).toBe(summary.body.summary.responseCount);
  });

  it('TC-F10-04: draft is denied with 409 while a closed survey remains readable', async () => {
    const draft = await createSurvey({ status: 'draft', title: 'F-10 draft' });
    const closed = await createSurvey({ status: 'closed', title: 'F-10 closed' });
    await createResponseRows(closed.id, 1, 'f10-closed-');
    const ownerCookie = await loginUser(OWNER1);

    const denied = await getRawResponses(draft.id, ownerCookie);
    expect(denied.status).toBe(409);
    expect(denied.body.error?.code).toBe('INVALID_STATE_TRANSITION');
    expectNoResponseData(denied.body);

    const readable = await getRawResponses(closed.id, ownerCookie);
    expect(readable.status).toBe(200);
    expect(readable.body.total).toBe(1);
    expect(readable.body.responses).toHaveLength(1);
  });

  it('TC-F10-05: other owner gets 404, respondent 403, and anonymous 401 without response data', async () => {
    const survey = await createSurvey();
    await createResponseRows(survey.id, 1);
    const owner2Cookie = await loginUser(OWNER2);
    const respondentCookie = await loginUser(RESPONDENT1);

    const denied = [
      [await getRawResponses(survey.id, owner2Cookie), 404],
      [await getRawResponses(survey.id, respondentCookie), 403],
      [await getRawResponses(survey.id, null), 401],
    ];

    for (const [res, status] of denied) {
      expect(res.status).toBe(status);
      expectNoResponseData(res.body);
      expectNoPrivateFields(res.body);
    }
  });

  it('TC-F10-06: pagination defaults, maximum, first/last boundaries, stable order, empty page, and invalid values', async () => {
    const survey = await createSurvey();
    const stored = await createResponseRows(survey.id, 21);
    const ownerCookie = await loginUser(OWNER1);
    const newestFirst = stored.slice().reverse().map((row) => row.id);

    const first = await getRawResponses(survey.id, ownerCookie);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ page: 1, limit: 20, total: 21 });
    expect(first.body.responses.map((row) => row.responseId)).toEqual(newestFirst.slice(0, 20));
    const repeated = await getRawResponses(survey.id, ownerCookie);
    expect(repeated.body.responses.map((row) => row.responseId)).toEqual(
      first.body.responses.map((row) => row.responseId),
    );

    const last = await getRawResponses(survey.id, ownerCookie, { page: 2, limit: 20 });
    expect(last.status).toBe(200);
    expect(last.body).toMatchObject({ page: 2, limit: 20, total: 21 });
    expect(last.body.responses.map((row) => row.responseId)).toEqual(newestFirst.slice(20));

    const maximum = await getRawResponses(survey.id, ownerCookie, { limit: 100 });
    expect(maximum.status).toBe(200);
    expect(maximum.body).toMatchObject({ page: 1, limit: 100, total: 21 });
    expect(maximum.body.responses).toHaveLength(21);

    const beyondLast = await getRawResponses(survey.id, ownerCookie, { page: 999, limit: 20 });
    expect(beyondLast.status).toBe(200);
    expect(beyondLast.body).toMatchObject({ page: 999, limit: 20, total: 21, responses: [] });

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
      const invalid = await getRawResponses(survey.id, ownerCookie, query);
      expect(invalid.status).toBe(422);
      expect(invalid.body.error?.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(invalid.body.error?.fields)).toBe(true);
      expect(invalid.body.error.fields.map((entry) => entry.field)).toContain(field);
      expectNoResponseData(invalid.body);
    }
  });

  it('TC-F10-07: free-text answer appears verbatim in its raw response row', async () => {
    const survey = await createAllTypeSurvey();
    const exactText = 'lab was useful — include this entire comment';
    await submitAllTypes(survey, RESPONDENT1, exactText);
    const ownerCookie = await loginUser(OWNER1);

    const res = await getRawResponses(survey.id, ownerCookie);

    expect(res.status).toBe(200);
    const answer = res.body.responses[0].answers.find(
      (row) => row.questionId === survey.questions[3].id,
    );
    expect(answer.text).toBe(exactText);
  });

  it('TC-F10-08: anonymous mode returns an answer-only viewer (updated by F-12, see CHG-13)', async () => {
    const survey = await createSurvey();
    const ownerCookie = await loginUser(OWNER1);
    const findUnique = prisma.survey.findUnique.bind(prisma.survey);
    vi.spyOn(prisma.survey, 'findUnique').mockImplementation(async (args) => {
      const found = await findUnique(args);
      return args.where?.id === survey.id && found ? { ...found, mode: 'anonymous' } : found;
    });

    const res = await getRawResponses(survey.id, ownerCookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ responses: [], page: 1, limit: 20, total: 0 });
    expectNoPrivateFields(res.body);
  });

  it('TC-F10-09: published survey with no responses returns the empty page and zero total', async () => {
    const survey = await createSurvey();
    const ownerCookie = await loginUser(OWNER1);

    const res = await getRawResponses(survey.id, ownerCookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ responses: [], page: 1, limit: 20, total: 0 });
  });

  it('TC-F10-13: non-numeric and other-owner IDs return 404; anonymous mode returns answer-only data (updated by F-12, see CHG-13)', async () => {
    const ownSurvey = await createSurvey();
    const otherSurvey = await createSurvey({ ownerEmail: OWNER2, title: 'F-10 other owner' });
    await createResponseRows(otherSurvey.id, 1, 'f10-other-');
    const ownerCookie = await loginUser(OWNER1);

    const malformed = await getRawResponses('12abc', ownerCookie);
    expect(malformed.status).toBe(404);
    expectNoResponseData(malformed.body);

    const otherOwner = await getRawResponses(otherSurvey.id, ownerCookie);
    expect(otherOwner.status).toBe(404);
    expectNoResponseData(otherOwner.body);
    expect(JSON.stringify(otherOwner.body)).not.toContain('F-10 other owner');

    const findUnique = prisma.survey.findUnique.bind(prisma.survey);
    vi.spyOn(prisma.survey, 'findUnique').mockImplementation(async (args) => {
      const found = await findUnique(args);
      return args.where?.id === ownSurvey.id && found ? { ...found, mode: 'anonymous' } : found;
    });
    const anonymousMode = await getRawResponses(ownSurvey.id, ownerCookie);
    expect(anonymousMode.status).toBe(200);
    expect(anonymousMode.body).toEqual({ responses: [], page: 1, limit: 20, total: 0 });
    expectNoPrivateFields(anonymousMode.body);
  });

  it('TC-F10-14: authenticated owner gets 404 for a nonexistent numeric survey ID', async () => {
    const ownerCookie = await loginUser(OWNER1);

    const res = await getRawResponses(999999999, ownerCookie);

    expect(res.status).toBe(404);
    expectNoResponseData(res.body);
    expectNoPrivateFields(res.body);
  });
});
