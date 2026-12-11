import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const RESPONDENT1 = 'respondent1@example.test';

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return cookieFrom(res);
}

async function createPublishedSurvey(title) {
  const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
  if (!owner) throw new Error(`Seed owner not found: ${OWNER1}`);
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'F-08 integration race fixture',
      status: 'published',
      mode: 'identified',
      publishedAt: new Date(),
      questions: {
        create: [
          {
            position: 1,
            text: 'Choose one',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Option A' },
                { position: 2, label: 'Option B' },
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

async function storedCloseTime(surveyId) {
  const [row] = await prisma.$queryRaw`
    SELECT status, closed_at
    FROM surveys
    WHERE id = ${surveyId}
  `;
  return row;
}

function closeRequest(cookie, surveyId) {
  return request(app)
    .post(`/api/owner/surveys/${surveyId}/close`)
    .set('Cookie', cookie);
}

function submitRequest(cookie, survey) {
  const question = survey.questions[0];
  return request(app)
    .post(`/api/surveys/${survey.id}/responses`)
    .set('Cookie', cookie)
    .send({
      answers: [{ questionId: question.id, optionId: question.options[0].id }],
    });
}

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-08 Close Survey Integration Tests', () => {
  it('TC-F08-05: valid submission after close -> 409 SURVEY_NOT_OPEN and zero response/answer rows', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const respondentCookie = await loginUser(RESPONDENT1);
    const survey = await createPublishedSurvey('TC-F08-05 submit after close');

    const closed = await closeRequest(ownerCookie, survey.id);
    expect(closed.status).toBe(200);

    const submitted = await submitRequest(respondentCookie, survey);
    expect(submitted.status).toBe(409);
    expect(submitted.body.error.code).toBe('SURVEY_NOT_OPEN');
    expect(await prisma.response.count({ where: { surveyId: survey.id } })).toBe(0);
    expect(
      await prisma.answer.count({ where: { questionId: survey.questions[0].id } }),
    ).toBe(0);
  });

  it('TC-F08-11: 20 close races and 20 close/submit races preserve conditional state and transaction ordering', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const respondentCookie = await loginUser(RESPONDENT1);

    for (let index = 0; index < 20; index += 1) {
      const survey = await createPublishedSurvey(`TC-F08-11 close race ${index}`);
      const results = await Promise.all([
        closeRequest(ownerCookie, survey.id),
        closeRequest(ownerCookie, survey.id),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
      expect(results.find((result) => result.status === 409).body.error.code).toBe(
        'INVALID_STATE_TRANSITION',
      );
      const state = await storedCloseTime(survey.id);
      expect(state.status).toBe('closed');
      expect(state.closed_at).not.toBeNull();
      expect(
        results.find((result) => result.status === 200).body.survey.closedAt,
      ).toBe(state.closed_at.toISOString());
    }

    for (let index = 0; index < 20; index += 1) {
      const survey = await createPublishedSurvey(`TC-F08-11 submit race ${index}`);
      const [closed, submitted] = await Promise.all([
        closeRequest(ownerCookie, survey.id),
        submitRequest(respondentCookie, survey),
      ]);
      expect(closed.status).toBe(200);

      const state = await storedCloseTime(survey.id);
      expect(state.status).toBe('closed');
      expect(state.closed_at).not.toBeNull();
      const responses = await prisma.response.findMany({
        where: { surveyId: survey.id },
        include: { answers: true },
      });

      if (submitted.status === 409) {
        expect(submitted.body.error.code).toBe('SURVEY_NOT_OPEN');
        expect(responses).toHaveLength(0);
        expect(
          await prisma.answer.count({ where: { questionId: survey.questions[0].id } }),
        ).toBe(0);
      } else {
        expect(submitted.status).toBe(201);
        expect(responses).toHaveLength(1);
        expect(responses[0].answers).toHaveLength(1);
        expect(responses[0].submittedAt.getTime()).toBeLessThanOrEqual(
          state.closed_at.getTime(),
        );
      }
    }
  });
});
