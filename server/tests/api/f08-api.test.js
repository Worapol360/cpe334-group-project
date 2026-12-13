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
const CLOSED_TITLE = 'Past Semester Survey';
const DRAFT_TITLE = 'Quarterly Team Feedback';

// Existing regression coverage remains in TC-F03-07/08, TC-F04-05, TC-F05-05,
// tests/api/f06-api.test.js, tests/api/f07-api.test.js and e2e/f06.spec.js/f07.spec.js.
function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return cookieFrom(res);
}

async function findSeedSurvey(title) {
  const survey = await prisma.survey.findFirst({ where: { title } });
  if (!survey) throw new Error(`Seed survey not found: ${title}`);
  return survey;
}

async function createPublishedSurvey({ ownerEmail = OWNER1, title, respondents = [] }) {
  const owner = await prisma.user.findUnique({ where: { email: ownerEmail } });
  if (!owner) throw new Error(`Seed owner not found: ${ownerEmail}`);

  const survey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'F-08 test fixture',
      status: 'published',
      mode: 'identified',
      publishedAt: new Date('2026-12-01T10:00:00.000Z'),
      questions: {
        create: [
          {
            position: 1,
            text: 'Which aspect did you find most valuable?',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Lectures and Materials' },
                { position: 2, label: 'Hands-on Labs' },
              ],
            },
          },
          { position: 2, text: 'How satisfied were you?', type: 'rating' },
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

  for (let index = 0; index < respondents.length; index += 1) {
    let respondent = await prisma.user.findUnique({
      where: { email: respondents[index] },
    });
    if (!respondent) {
      respondent = await prisma.user.create({
        data: {
          email: respondents[index],
          displayName: `F-08 Respondent ${index + 1}`,
          role: 'respondent',
          passwordHash: 'not-a-real-hash',
        },
      });
    }
    const [choice, rating] = survey.questions;
    await prisma.response.create({
      data: {
        surveyId: survey.id,
        respondentId: respondent.id,
        answers: {
          create: [
            { questionId: choice.id, optionId: choice.options[index % choice.options.length].id },
            { questionId: rating.id, ratingValue: 3 + (index % 3) },
          ],
        },
      },
    });
  }

  return survey;
}

async function closeSurvey(cookie, surveyId, body) {
  const req = request(app).post(`/api/owner/surveys/${surveyId}/close`);
  if (cookie) req.set('Cookie', cookie);
  if (body !== undefined) req.send(body);
  return req;
}

async function storedSurveyState(surveyId) {
  const [row] = await prisma.$queryRaw`
    SELECT id, owner_id, status, published_at, closed_at
    FROM surveys
    WHERE id = ${surveyId}
  `;
  return row;
}

function expectNoSurveyData(body, title) {
  expect(body.survey).toBeUndefined();
  expect(body.title).toBeUndefined();
  expect(JSON.stringify(body)).not.toContain(title);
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

describe('F-08 Close Survey API Tests', () => {
  it('TC-F08-01: owner closes own published survey -> 200, closedAt persisted, publishedAt unchanged, client fields ignored', async () => {
    const cookie = await loginUser(OWNER1);
    const survey = await createPublishedSurvey({
      title: 'TC-F08-01 close success',
      respondents: [RESPONDENT1],
    });
    const owner2 = await prisma.user.findUnique({ where: { email: OWNER2 } });
    const initial = await prisma.survey.findUnique({ where: { id: survey.id } });

    const res = await closeSurvey(cookie, survey.id, {
      status: 'published',
      closedAt: '2000-01-01T00:00:00.000Z',
      ownerId: owner2.id,
    });

    expect(res.status).toBe(200);
    expect(res.body.survey).toMatchObject({
      id: survey.id,
      status: 'closed',
      publishedAt: initial.publishedAt.toISOString(),
    });
    expect(res.body.survey.closedAt).toEqual(expect.any(String));
    expect(Number.isNaN(Date.parse(res.body.survey.closedAt))).toBe(false);
    expect(res.body.survey.ownerId).toBeUndefined();

    const detail = await request(app)
      .get(`/api/owner/surveys/${survey.id}`)
      .set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expect(detail.body.survey.status).toBe('closed');
    expect(detail.body.survey.publishedAt).toBe(initial.publishedAt.toISOString());

    const stored = await storedSurveyState(survey.id);
    expect(stored.status).toBe('closed');
    expect(stored.owner_id).toBe(initial.ownerId);
    expect(stored.published_at).toEqual(initial.publishedAt);
    expect(stored.closed_at).not.toBeNull();
    expect(stored.closed_at.toISOString()).toBe(res.body.survey.closedAt);
  });

  it('TC-F08-02: two concurrent close requests -> one 200 and one 409 with one persisted closedAt', async () => {
    const cookie = await loginUser(OWNER1);
    const survey = await createPublishedSurvey({ title: 'TC-F08-02 close race' });

    const results = await Promise.all([
      closeSurvey(cookie, survey.id),
      closeSurvey(cookie, survey.id),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const conflict = results.find((result) => result.status === 409);
    expect(conflict.body.error.code).toBe('INVALID_STATE_TRANSITION');

    const stored = await storedSurveyState(survey.id);
    expect(stored.status).toBe('closed');
    expect(stored.closed_at).not.toBeNull();
    const successes = results.filter((result) => result.status === 200);
    expect(successes).toHaveLength(1);
    expect(successes[0].body.survey.closedAt).toBe(stored.closed_at.toISOString());
  });

  it('TC-F08-03: closing draft or already-closed survey -> 409 INVALID_STATE_TRANSITION without changing state', async () => {
    const cookie = await loginUser(OWNER1);
    const draft = await findSeedSurvey(DRAFT_TITLE);
    const closed = await findSeedSurvey(CLOSED_TITLE);
    const draftBefore = await prisma.survey.findUnique({ where: { id: draft.id } });
    const closedBefore = await prisma.survey.findUnique({ where: { id: closed.id } });

    const draftRes = await closeSurvey(cookie, draft.id);
    expect(draftRes.status).toBe(409);
    expect(draftRes.body.error.code).toBe('INVALID_STATE_TRANSITION');

    const closedRes = await closeSurvey(cookie, closed.id);
    expect(closedRes.status).toBe(409);
    expect(closedRes.body.error.code).toBe('INVALID_STATE_TRANSITION');

    expect(await prisma.survey.findUnique({ where: { id: draft.id } })).toEqual(draftBefore);
    expect(await prisma.survey.findUnique({ where: { id: closed.id } })).toEqual(closedBefore);
    expect(await storedSurveyState(draft.id)).toMatchObject({
      status: draftBefore.status,
      published_at: draftBefore.publishedAt,
      closed_at: null,
    });
    expect(await storedSurveyState(closed.id)).toMatchObject({
      status: closedBefore.status,
      published_at: closedBefore.publishedAt,
      closed_at: null,
    });
  });

  it('TC-F08-04: other owner, respondent, anonymous, unknown and malformed ids receive contract errors without data changes', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const respondentCookie = await loginUser(RESPONDENT1);
    const otherOwnerSurvey = await createPublishedSurvey({
      ownerEmail: OWNER2,
      title: 'TC-F08-04 other owner',
    });
    const initial = await prisma.survey.findUnique({
      where: { id: otherOwnerSurvey.id },
    });

    const otherOwner = await closeSurvey(ownerCookie, otherOwnerSurvey.id);
    expect(otherOwner.status).toBe(404);
    expect(otherOwner.body.error.code).toBe('NOT_FOUND');
    expectNoSurveyData(otherOwner.body, 'TC-F08-04 other owner');

    const respondent = await closeSurvey(respondentCookie, otherOwnerSurvey.id);
    expect(respondent.status).toBe(403);
    expect(respondent.body.error.code).toBe('FORBIDDEN');
    expectNoSurveyData(respondent.body, 'TC-F08-04 other owner');

    const anonymous = await closeSurvey(undefined, otherOwnerSurvey.id);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('UNAUTHENTICATED');
    expectNoSurveyData(anonymous.body, 'TC-F08-04 other owner');

    const unknown = await closeSurvey(ownerCookie, 999999999);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('NOT_FOUND');
    const malformed = await closeSurvey(ownerCookie, 'not-a-number');
    expect(malformed.status).toBe(404);
    expect(malformed.body.error.code).toBe('NOT_FOUND');

    expect(await prisma.survey.findUnique({
      where: { id: otherOwnerSurvey.id },
    })).toEqual(initial);
  });

  it('TC-F08-06: pre-close responses remain readable and unchanged after close', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const respondentCookie = await loginUser(RESPONDENT1);
    const survey = await createPublishedSurvey({ title: 'TC-F08-06 preserved response' });
    const [choice, rating] = survey.questions;
    const submitted = await request(app)
      .post(`/api/surveys/${survey.id}/responses`)
      .set('Cookie', respondentCookie)
      .send({
        answers: [
          { questionId: choice.id, optionId: choice.options[0].id },
          { questionId: rating.id, ratingValue: 5 },
        ],
      });
    expect(submitted.status).toBe(201);
    const responseId = submitted.body.response.id;
    const beforeCount = await prisma.response.count({ where: { surveyId: survey.id } });
    const beforeAnswers = await prisma.answer.count({
      where: { questionId: { in: survey.questions.map((question) => question.id) } },
    });

    const closed = await closeSurvey(ownerCookie, survey.id);
    expect(closed.status).toBe(200);

    const fetched = await request(app)
      .get(`/api/responses/${responseId}`)
      .set('Cookie', respondentCookie);
    expect(fetched.status).toBe(200);
    expect(fetched.body.response.id).toBe(responseId);
    expect(fetched.body.response.surveyId).toBe(survey.id);
    expect(fetched.body.response.answers).toHaveLength(2);
    expect(await prisma.response.count({ where: { surveyId: survey.id } })).toBe(beforeCount);
    expect(
      await prisma.answer.count({
        where: { questionId: { in: survey.questions.map((question) => question.id) } },
      }),
    ).toBe(beforeAnswers);
  });

  it('TC-F08-07: closing a survey preserves its three-response owner summary', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createPublishedSurvey({
      title: 'TC-F08-07 summary survives close',
      respondents: [RESPONDENT1, RESPONDENT2, 'respondent3@example.test'],
    });

    const before = await request(app)
      .get(`/api/owner/surveys/${survey.id}/summary`)
      .set('Cookie', ownerCookie);
    expect(before.status).toBe(200);
    expect(before.body.summary.responseCount).toBe(3);

    const closed = await closeSurvey(ownerCookie, survey.id);
    expect(closed.status).toBe(200);

    const after = await request(app)
      .get(`/api/owner/surveys/${survey.id}/summary`)
      .set('Cookie', ownerCookie);
    expect(after.status).toBe(200);
    expect(after.body.summary.responseCount).toBe(before.body.summary.responseCount);
    expect(after.body.summary.questions).toEqual(before.body.summary.questions);
  });

  it('TC-F08-08: respondent list omits a closed survey and its detail remains 404', async () => {
    const respondentCookie = await loginUser(RESPONDENT1);
    const survey = await createPublishedSurvey({
      title: 'TC-F08-08 closed visibility',
    });
    await prisma.survey.update({
      where: { id: survey.id },
      data: { status: 'closed' },
    });

    const list = await request(app)
      .get('/api/surveys')
      .set('Cookie', respondentCookie);
    expect(list.status).toBe(200);
    expect(list.body.surveys.map((item) => item.id)).not.toContain(survey.id);

    const detail = await request(app)
      .get(`/api/surveys/${survey.id}`)
      .set('Cookie', respondentCookie);
    expect(detail.status).toBe(404);
    expect(detail.body.survey).toBeUndefined();
    expect(JSON.stringify(detail.body)).not.toContain(survey.title);
  });
});
