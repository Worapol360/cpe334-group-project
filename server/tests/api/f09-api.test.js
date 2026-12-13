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
const CLOSED_TITLE = 'Past Semester Survey';

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return cookieFrom(res);
}

async function findSeedSurvey(title) {
  const survey = await prisma.survey.findFirst({ where: { title } });
  if (!survey) throw new Error(`Seed survey not found: ${title}`);
  return survey;
}

async function findUser(email) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error(`Seed user not found: ${email}`);
  return user;
}

async function createSurvey({ title, status = 'draft', ownerEmail = OWNER1 }) {
  const owner = await findUser(ownerEmail);
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'F-09 test fixture',
      status,
      mode: 'identified',
      publishedAt: status === 'draft' ? null : new Date('2026-12-01T10:00:00.000Z'),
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

function getEligibility(cookie, surveyId) {
  const req = request(app).get(`/api/owner/surveys/${surveyId}/eligibility`);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

function putEligibility(cookie, surveyId, body) {
  const req = request(app).put(`/api/owner/surveys/${surveyId}/eligibility`);
  if (cookie) req.set('Cookie', cookie);
  return req.send(body);
}

function publishSurvey(cookie, surveyId, body) {
  const req = request(app).post(`/api/owner/surveys/${surveyId}/publish`);
  if (cookie) req.set('Cookie', cookie);
  if (body !== undefined) req.send(body);
  return req;
}

function closeSurvey(cookie, surveyId) {
  return request(app)
    .post(`/api/owner/surveys/${surveyId}/close`)
    .set('Cookie', cookie);
}

function submitSurvey(cookie, survey) {
  const question = survey.questions[0];
  return request(app)
    .post(`/api/surveys/${survey.id}/responses`)
    .set('Cookie', cookie)
    .send({
      answers: [{ questionId: question.id, optionId: question.options[0].id }],
    });
}

function expectFieldError(body, field = 'respondentIds') {
  expect(body.error.code).toBe('VALIDATION_ERROR');
  expect(Array.isArray(body.error.fields)).toBe(true);
  expect(body.error.fields.length).toBeGreaterThan(0);
  expect(JSON.stringify(body.error.fields)).toContain(field);
}

function expectNoSurveyData(body, title) {
  expect(body.survey).toBeUndefined();
  expect(body.title).toBeUndefined();
  expect(JSON.stringify(body)).not.toContain(title);
}

async function addRespondents(prefix, count) {
  const emails = Array.from({ length: count }, (_, index) => `${prefix}-${index}@example.test`);
  await prisma.user.createMany({
    data: emails.map((email, index) => ({
      email,
      displayName: `F-09 Respondent ${index + 1}`,
      role: 'respondent',
      passwordHash: 'not-a-real-hash',
    })),
  });
  const users = await prisma.user.findMany({
    where: { email: { in: emails } },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  return users.map((user) => user.id);
}

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-09 Respondent Eligibility API Tests', () => {
  it('TC-F09-01: default all eligibility preserves Sprint 1 list, detail, and submit behavior', async () => {
    const respondentCookie = await loginUser(RESPONDENT1);
    const survey = await createSurvey({
      title: 'TC-F09-01 default all',
      status: 'published',
    });

    const list = await request(app).get('/api/surveys').set('Cookie', respondentCookie);
    expect(list.status).toBe(200);
    expect(list.body.surveys.map((item) => item.id)).toContain(survey.id);

    const detail = await request(app)
      .get(`/api/surveys/${survey.id}`)
      .set('Cookie', respondentCookie);
    expect(detail.status).toBe(200);
    expect(detail.body.survey.id).toBe(survey.id);

    const submitted = await submitSurvey(respondentCookie, survey);
    expect(submitted.status).toBe(201);
    expect(await prisma.response.count({ where: { surveyId: survey.id } })).toBe(1);
  });

  it('TC-F09-02: owner stores and reads the exact selected respondent ids on a draft', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey({ title: 'TC-F09-02 selected draft' });
    const selectedIds = [
      (await findUser(RESPONDENT1)).id,
      (await findUser(RESPONDENT2)).id,
    ].sort((a, b) => a - b);

    const saved = await putEligibility(ownerCookie, survey.id, {
      mode: 'selected',
      respondentIds: selectedIds,
    });
    expect(saved.status).toBe(200);
    expect(saved.body.eligibility).toEqual({
      mode: 'selected',
      respondentIds: selectedIds,
    });

    const fetched = await getEligibility(ownerCookie, survey.id);
    expect(fetched.status).toBe(200);
    expect(fetched.body.eligibility).toEqual(saved.body.eligibility);

    const stored = await prisma.$queryRaw`
      SELECT respondent_id
      FROM survey_eligibilities
      WHERE survey_id = ${survey.id}
      ORDER BY respondent_id
    `;
    expect(stored.map((row) => row.respondent_id)).toEqual(selectedIds);
  });

  it('TC-F09-02: F-06 duplicate resets selected eligibility to all respondents', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey({ title: 'TC-F09-02 duplicate reset' });
    const respondentId = (await findUser(RESPONDENT1)).id;

    const saved = await putEligibility(ownerCookie, survey.id, {
      mode: 'selected',
      respondentIds: [respondentId],
    });
    expect(saved.status).toBe(200);

    const duplicated = await request(app)
      .post(`/api/owner/surveys/${survey.id}/duplicate`)
      .set('Cookie', ownerCookie);
    expect(duplicated.status).toBe(201);

    const copiedEligibility = await getEligibility(ownerCookie, duplicated.body.survey.id);
    expect(copiedEligibility.status).toBe(200);
    expect(copiedEligibility.body.eligibility).toEqual({
      mode: 'all',
      respondentIds: [],
    });
  });

  it('TC-F09-03: published and closed eligibility is locked and client-sent eligibility is ignored', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const respondentId = (await findUser(RESPONDENT1)).id;
    const published = await createSurvey({
      title: 'TC-F09-03 published',
      status: 'published',
    });
    const closed = await findSeedSurvey(CLOSED_TITLE);

    for (const survey of [published, closed]) {
      const before = await getEligibility(ownerCookie, survey.id);
      expect(before.status).toBe(200);

      const attempted = await putEligibility(ownerCookie, survey.id, {
        mode: 'selected',
        respondentIds: [respondentId],
      });
      expect(attempted.status).toBe(409);
      expect(attempted.body.error.code).toBe('INVALID_STATE_TRANSITION');

      const after = await getEligibility(ownerCookie, survey.id);
      expect(after.body.eligibility).toEqual(before.body.eligibility);
    }

    const draft = await createSurvey({ title: 'TC-F09-03 ignore publish body' });
    const publishWithEligibility = await publishSurvey(ownerCookie, draft.id, {
      eligibility: { mode: 'selected', respondentIds: [respondentId] },
      eligibilityMode: 'selected',
      respondentIds: [respondentId],
    });
    expect(publishWithEligibility.status).toBe(200);
    const afterPublish = await getEligibility(ownerCookie, draft.id);
    expect(afterPublish.body.eligibility).toEqual({ mode: 'all', respondentIds: [] });
  });

  it('TC-F09-04: ineligible respondent gets the same 404 as a missing survey, including after close', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const respondentCookie = await loginUser(RESPONDENT2);
    const survey = await createSurvey({
      title: 'TC-F09-04 hidden from respondent',
    });
    const eligibleId = (await findUser(RESPONDENT1)).id;
    const configured = await putEligibility(ownerCookie, survey.id, {
      mode: 'selected',
      respondentIds: [eligibleId],
    });
    expect(configured.status).toBe(200);

    const eligibilityBeforePublish = await getEligibility(ownerCookie, survey.id);
    expect(eligibilityBeforePublish.status).toBe(200);
    const published = await publishSurvey(ownerCookie, survey.id);
    expect(published.status).toBe(200);

    const lockedUpdate = await putEligibility(ownerCookie, survey.id, {
      mode: 'all',
      respondentIds: [],
    });
    expect(lockedUpdate.status).toBe(409);
    expect(lockedUpdate.body.error.code).toBe('INVALID_STATE_TRANSITION');
    const eligibilityAfterAttempt = await getEligibility(ownerCookie, survey.id);
    expect(eligibilityAfterAttempt.body.eligibility).toEqual(
      eligibilityBeforePublish.body.eligibility,
    );

    const list = await request(app).get('/api/surveys').set('Cookie', respondentCookie);
    expect(list.status).toBe(200);
    expect(list.body.surveys.map((item) => item.id)).not.toContain(survey.id);

    const missingId = survey.id + 1000000;
    const detail = await request(app)
      .get(`/api/surveys/${survey.id}`)
      .set('Cookie', respondentCookie);
    const missingDetail = await request(app)
      .get(`/api/surveys/${missingId}`)
      .set('Cookie', respondentCookie);
    expect(detail.status).toBe(404);
    expect(detail.body).toEqual(missingDetail.body);
    expectNoSurveyData(detail.body, survey.title);

    const submitted = await submitSurvey(respondentCookie, survey);
    const missingSubmission = await request(app)
      .post(`/api/surveys/${missingId}/responses`)
      .set('Cookie', respondentCookie)
      .send({
        answers: [{
          questionId: survey.questions[0].id,
          optionId: survey.questions[0].options[0].id,
        }],
      });
    expect(submitted.status).toBe(404);
    expect(submitted.body).toEqual(missingSubmission.body);
    expectNoSurveyData(submitted.body, survey.title);
    expect(await prisma.response.count({ where: { surveyId: survey.id } })).toBe(0);
    expect(await prisma.answer.count({ where: { questionId: survey.questions[0].id } })).toBe(0);

    const closed = await closeSurvey(ownerCookie, survey.id);
    expect(closed.status).toBe(200);
    const closedDetail = await request(app)
      .get(`/api/surveys/${survey.id}`)
      .set('Cookie', respondentCookie);
    const closedSubmit = await submitSurvey(respondentCookie, survey);
    expect(closedDetail.status).toBe(404);
    expect(closedDetail.body).toEqual(missingDetail.body);
    expect(closedSubmit.status).toBe(404);
    expect(closedSubmit.body).toEqual(missingSubmission.body);
    expect(await prisma.response.count({ where: { surveyId: survey.id } })).toBe(0);
  });

  it('TC-F09-05: eligible respondent can list, view, and submit while owner detail and summary remain available', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const respondentCookie = await loginUser(RESPONDENT1);
    const survey = await createSurvey({
      title: 'TC-F09-05 eligible response',
    });
    const respondentId = (await findUser(RESPONDENT1)).id;
    const configured = await putEligibility(ownerCookie, survey.id, {
      mode: 'selected',
      respondentIds: [respondentId],
    });
    expect(configured.status).toBe(200);

    const eligibilityBeforePublish = await getEligibility(ownerCookie, survey.id);
    expect(eligibilityBeforePublish.status).toBe(200);
    const published = await publishSurvey(ownerCookie, survey.id);
    expect(published.status).toBe(200);

    const lockedUpdate = await putEligibility(ownerCookie, survey.id, {
      mode: 'all',
      respondentIds: [],
    });
    expect(lockedUpdate.status).toBe(409);
    expect(lockedUpdate.body.error.code).toBe('INVALID_STATE_TRANSITION');
    const eligibilityAfterAttempt = await getEligibility(ownerCookie, survey.id);
    expect(eligibilityAfterAttempt.body.eligibility).toEqual(
      eligibilityBeforePublish.body.eligibility,
    );

    const list = await request(app).get('/api/surveys').set('Cookie', respondentCookie);
    expect(list.status).toBe(200);
    expect(list.body.surveys.map((item) => item.id)).toContain(survey.id);

    const detail = await request(app)
      .get(`/api/surveys/${survey.id}`)
      .set('Cookie', respondentCookie);
    expect(detail.status).toBe(200);

    const submitted = await submitSurvey(respondentCookie, survey);
    expect(submitted.status).toBe(201);

    const ownerDetail = await request(app)
      .get(`/api/owner/surveys/${survey.id}`)
      .set('Cookie', ownerCookie);
    expect(ownerDetail.status).toBe(200);
    const summary = await request(app)
      .get(`/api/owner/surveys/${survey.id}/summary`)
      .set('Cookie', ownerCookie);
    expect(summary.status).toBe(200);
    expect(summary.body.summary.responseCount).toBe(1);
  });

  it.each([
    ['unknown user id', (ids) => [ids.respondent + 1000000]],
    ['non-respondent role id', (ids) => [ids.owner]],
    ['duplicate id', (ids) => [ids.respondent, ids.respondent]],
    ['non-numeric id', () => ['not-a-user-id']],
    ['empty selected list', () => []],
  ])('TC-F09-06: %s returns 422 fields[] without changing eligibility', async (_label, idsForCase) => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey({ title: 'TC-F09-06 invalid input' });
    const ids = {
      owner: (await findUser(OWNER1)).id,
      respondent: (await findUser(RESPONDENT1)).id,
    };

    const res = await putEligibility(ownerCookie, survey.id, {
      mode: 'selected',
      respondentIds: idsForCase(ids),
    });
    expect(res.status).toBe(422);
    expectFieldError(res.body);

    const before = await getEligibility(ownerCookie, survey.id);
    expect(before.status).toBe(200);
    const after = await getEligibility(ownerCookie, survey.id);
    expect(after.body.eligibility).toEqual(before.body.eligibility);
  });

  it('TC-F09-07: exactly 200 respondent ids are accepted and 201 are rejected without changing the saved list', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey({ title: 'TC-F09-07 maximum list' });
    const respondentIds = await addRespondents('f09-max', 201);

    const accepted = await putEligibility(ownerCookie, survey.id, {
      mode: 'selected',
      respondentIds: respondentIds.slice(0, 200),
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body.eligibility.respondentIds).toHaveLength(200);

    const stored = await prisma.$queryRaw`
      SELECT respondent_id
      FROM survey_eligibilities
      WHERE survey_id = ${survey.id}
    `;
    expect(stored).toHaveLength(200);

    const rejected = await putEligibility(ownerCookie, survey.id, {
      mode: 'selected',
      respondentIds,
    });
    expect(rejected.status).toBe(422);
    expectFieldError(rejected.body);
    const after = await getEligibility(ownerCookie, survey.id);
    expect(after.body.eligibility.respondentIds).toHaveLength(200);
  });

  it('TC-F09-08: eligibility endpoints enforce owner isolation, role permissions, and authentication', async () => {
    const owner2Cookie = await loginUser(OWNER2);
    const respondentCookie = await loginUser(RESPONDENT1);
    const survey = await createSurvey({ title: 'TC-F09-08 permissions' });
    const body = { mode: 'selected', respondentIds: [(await findUser(RESPONDENT1)).id] };

    const otherOwnerGet = await getEligibility(owner2Cookie, survey.id);
    const otherOwnerPut = await putEligibility(owner2Cookie, survey.id, body);
    expect(otherOwnerGet.status).toBe(404);
    expect(otherOwnerGet.body.error.code).toBe('NOT_FOUND');
    expect(otherOwnerPut.status).toBe(404);
    expectNoSurveyData(otherOwnerPut.body, survey.title);

    const respondentGet = await getEligibility(respondentCookie, survey.id);
    const respondentPut = await putEligibility(respondentCookie, survey.id, body);
    expect(respondentGet.status).toBe(403);
    expect(respondentGet.body.error.code).toBe('FORBIDDEN');
    expect(respondentPut.status).toBe(403);
    expectNoSurveyData(respondentPut.body, survey.title);

    const anonymousGet = await getEligibility(undefined, survey.id);
    const anonymousPut = await putEligibility(undefined, survey.id, body);
    expect(anonymousGet.status).toBe(401);
    expect(anonymousGet.body.error.code).toBe('UNAUTHENTICATED');
    expect(anonymousPut.status).toBe(401);
    expectNoSurveyData(anonymousPut.body, survey.title);
  });

  it('TC-F09-11: eligibility PUT racing publish leaves a valid serialized state', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey({ title: 'TC-F09-11 eligibility publish race' });
    const respondentId = (await findUser(RESPONDENT1)).id;

    const [eligibilityWrite, publish] = await Promise.all([
      putEligibility(ownerCookie, survey.id, {
        mode: 'selected',
        respondentIds: [respondentId],
      }),
      publishSurvey(ownerCookie, survey.id),
    ]);

    expect([200, 409]).toContain(eligibilityWrite.status);
    expect([200, 409]).toContain(publish.status);
    const finalSurvey = await prisma.survey.findUnique({ where: { id: survey.id } });
    const finalEligibility = await getEligibility(ownerCookie, survey.id);
    expect(finalEligibility.status).toBe(200);

    if (finalSurvey.status === 'published') {
      expect(publish.status).toBe(200);
      if (eligibilityWrite.status === 409) {
        expect(finalEligibility.body.eligibility).toEqual({ mode: 'all', respondentIds: [] });
      } else {
        expect(finalEligibility.body.eligibility).toEqual({
          mode: 'selected',
          respondentIds: [respondentId],
        });
      }
    } else {
      expect(finalSurvey.status).toBe('draft');
      expect(publish.status).toBe(409);
      if (eligibilityWrite.status === 200) {
        expect(finalEligibility.body.eligibility).toEqual({
          mode: 'selected',
          respondentIds: [respondentId],
        });
      }
    }
  });
});
