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

const DRAFT_TITLE = 'Quarterly Team Feedback';
const PUBLISHED_TITLE = 'Course CPE334 Feedback';
const CLOSED_TITLE = 'Past Semester Survey';
const OWNER2_DRAFT_TITLE = 'Owner Two Private Survey';

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return cookieFrom(res);
}

async function getSeedSurvey(title) {
  return prisma.survey.findFirst({
    where: { title },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      },
    },
  });
}

async function snapshotSurvey(surveyId) {
  const survey = await prisma.survey.findUnique({ where: { id: surveyId } });
  const questions = await prisma.question.findMany({
    where: { surveyId },
    orderBy: { position: 'asc' },
    include: { options: { orderBy: { position: 'asc' } } },
  });
  const responses = await prisma.response.count({ where: { surveyId } });
  if (!survey) return { survey: null, questions: [], responses };
  return {
    survey: {
      title: survey.title,
      description: survey.description,
      status: survey.status,
      mode: survey.mode,
      publishedAt: survey.publishedAt ? survey.publishedAt.toISOString() : null,
    },
    questions: questions.map((q) => ({
      id: q.id,
      position: q.position,
      text: q.text,
      type: q.type,
      options: q.options.map((o) => ({ id: o.id, position: o.position, label: o.label })),
    })),
    responses,
  };
}

async function insertResponse(survey, respondentEmail) {
  const respondent = await prisma.user.findUnique({ where: { email: respondentEmail } });
  const single = survey.questions.find((q) => q.type === 'single_choice');
  const rating = survey.questions.find((q) => q.type === 'rating');
  return prisma.response.create({
    data: {
      surveyId: survey.id,
      respondentId: respondent.id,
      answers: {
        create: [
          { questionId: single.id, optionId: single.options[0].id },
          { questionId: rating.id, ratingValue: 4 },
        ],
      },
    },
  });
}

function putSurvey(cookie, id, body) {
  const req = request(app).put(`/api/owner/surveys/${id}`);
  if (cookie) req.set('Cookie', cookie);
  return req.send(body);
}

function deleteSurvey(cookie, id) {
  const req = request(app).delete(`/api/owner/surveys/${id}`);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

function duplicateSurvey(cookie, id) {
  const req = request(app).post(`/api/owner/surveys/${id}/duplicate`);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

const EDITED_BODY = {
  title: 'Course CPE334 feedback (week 11)',
  description: 'Revised',
  questions: [
    {
      text: 'Pick the best topic',
      type: 'single_choice',
      options: ['Git', 'Testing', 'CI/CD'],
    },
    { text: 'Rate the lab', type: 'rating' },
  ],
};

const TWENTY_ONE_QUESTIONS = Array.from({ length: 21 }, (_, i) => ({
  text: `Question ${i + 1}`,
  type: 'rating',
}));

const INVALID_EDIT_BODIES = [
  { label: 'blank title', body: { ...EDITED_BODY, title: '' }, field: 'title' },
  { label: 'zero questions', body: { ...EDITED_BODY, questions: [] }, field: 'questions' },
  { label: '21 questions', body: { ...EDITED_BODY, questions: TWENTY_ONE_QUESTIONS }, field: 'questions' },
  {
    label: 'single_choice with 1 option',
    body: {
      ...EDITED_BODY,
      questions: [{ text: 'Pick one', type: 'single_choice', options: ['only option'] }],
    },
    field: 'questions[0].options',
  },
];

beforeEach(async () => {
  await resetAndSeed();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-06 Draft Survey Management API Tests', () => {
  it('TC-F06-01: PUT on an owner draft with a valid edited body -> 200, the new set is persisted in order and the old questions/options are gone', async () => {
    const cookie = await loginUser(OWNER1);
    const survey = await getSeedSurvey(DRAFT_TITLE);
    expect(survey).not.toBeNull();
    const oldQuestionIds = survey.questions.map((q) => q.id);
    const oldOptionIds = survey.questions.flatMap((q) => q.options.map((o) => o.id));

    const res = await putSurvey(cookie, survey.id, EDITED_BODY);

    expect(res.status).toBe(200);
    expect(res.body.survey).toBeDefined();
    expect(res.body.survey.id).toBe(survey.id);
    expect(res.body.survey.title).toBe(EDITED_BODY.title);
    expect(res.body.survey.description).toBe(EDITED_BODY.description);
    expect(res.body.survey.status).toBe('draft');
    expect(res.body.survey.mode).toBe('identified');
    expect(res.body.survey.questions).toHaveLength(2);
    expect(res.body.survey.questions.map((q) => q.text)).toEqual([
      'Pick the best topic',
      'Rate the lab',
    ]);
    expect(res.body.survey.questions.map((q) => q.position)).toEqual([1, 2]);
    expect(res.body.survey.questions[0].options.map((o) => o.label)).toEqual([
      'Git',
      'Testing',
      'CI/CD',
    ]);

    const dbSurvey = await getSeedSurvey(EDITED_BODY.title);
    expect(dbSurvey).not.toBeNull();
    expect(dbSurvey.id).toBe(survey.id);
    expect(dbSurvey.questions).toHaveLength(2);
    expect(dbSurvey.questions.map((q) => q.text)).toEqual([
      'Pick the best topic',
      'Rate the lab',
    ]);

    const newQuestionIds = dbSurvey.questions.map((q) => q.id);
    for (const oldId of oldQuestionIds) {
      expect(newQuestionIds).not.toContain(oldId);
    }
    const oldRowsLeft = await prisma.question.count({ where: { id: { in: oldQuestionIds } } });
    expect(oldRowsLeft).toBe(0);
    const oldOptionsLeft = await prisma.questionOption.count({
      where: { id: { in: oldOptionIds } },
    });
    expect(oldOptionsLeft).toBe(0);
  });

  it('TC-F06-02 (API part): invalid edit bodies -> 422 VALIDATION_ERROR with field names and no stored change; the valid body is accepted', async () => {
    const cookie = await loginUser(OWNER1);
    const survey = await getSeedSurvey(DRAFT_TITLE);
    const before = await snapshotSurvey(survey.id);

    for (const { label, body, field } of INVALID_EDIT_BODIES) {
      const res = await putSurvey(cookie, survey.id, body);
      expect(res.status, `PUT with ${label} must be rejected`).toBe(422);
      expect(res.body.error?.code).toBe('VALIDATION_ERROR');
      expect(
        JSON.stringify(res.body.error?.fields ?? []),
        `PUT with ${label} must report field "${field}"`,
      ).toContain(field);
    }

    // no rows for rejects: the original definition is untouched
    expect(await snapshotSurvey(survey.id)).toEqual(before);

    const ok = await putSurvey(cookie, survey.id, EDITED_BODY);
    expect(ok.status).toBe(200);
    expect(ok.body.survey.title).toBe(EDITED_BODY.title);
    const after = await snapshotSurvey(survey.id);
    expect(after.survey.title).toBe(EDITED_BODY.title);
    expect(after.questions).toHaveLength(2);
  });

  it('TC-F06-03: PUT, DELETE and duplicate on a published and on a closed survey -> 409 INVALID_STATE_TRANSITION each with status, structure and responses unchanged', async () => {
    const cookie = await loginUser(OWNER1);
    const published = await getSeedSurvey(PUBLISHED_TITLE);
    const closed = await getSeedSurvey(CLOSED_TITLE);
    await insertResponse(published, RESPONDENT1);
    await insertResponse(closed, RESPONDENT2);

    for (const survey of [published, closed]) {
      const before = await snapshotSurvey(survey.id);

      const putRes = await putSurvey(cookie, survey.id, EDITED_BODY);
      const deleteRes = await deleteSurvey(cookie, survey.id);
      const duplicateRes = await duplicateSurvey(cookie, survey.id);

      for (const res of [putRes, deleteRes, duplicateRes]) {
        expect(res.status).toBe(409);
        expect(res.body.error?.code).toBe('INVALID_STATE_TRANSITION');
      }

      expect(await snapshotSurvey(survey.id)).toEqual(before);
    }
  });

  it('TC-F06-04: owner1 calling an F-06 endpoint on owner2 draft -> 404 with no survey data in the body', async () => {
    const cookie = await loginUser(OWNER1);
    const survey = await getSeedSurvey(OWNER2_DRAFT_TITLE);
    expect(survey).not.toBeNull();
    const before = await snapshotSurvey(survey.id);

    const results = await Promise.all([
      putSurvey(cookie, survey.id, EDITED_BODY),
      deleteSurvey(cookie, survey.id),
      duplicateSurvey(cookie, survey.id),
    ]);

    for (const res of results) {
      expect(res.status).toBe(404);
      expect(res.body.error?.code).toBe('NOT_FOUND');
      expect(res.body.error?.message).toMatch(/survey/i);
      expect(res.body.survey).toBeUndefined();
      expect(res.body.title).toBeUndefined();
      expect(res.body.questions).toBeUndefined();
    }

    expect(await snapshotSurvey(survey.id)).toEqual(before);
  });

  it('TC-F06-05: F-06 endpoints as a respondent -> 403 and with no session -> 401, denied bodies contain no survey data', async () => {
    const survey = await getSeedSurvey(DRAFT_TITLE);
    const respondentCookie = await loginUser(RESPONDENT1);
    const before = await snapshotSurvey(survey.id);

    const asRespondent = await Promise.all([
      putSurvey(respondentCookie, survey.id, EDITED_BODY),
      deleteSurvey(respondentCookie, survey.id),
      duplicateSurvey(respondentCookie, survey.id),
    ]);
    for (const res of asRespondent) {
      expect(res.status).toBe(403);
      expect(res.body.error?.code).toBe('FORBIDDEN');
      expect(res.body.survey).toBeUndefined();
      expect(res.body.questions).toBeUndefined();
    }

    const anonymous = await Promise.all([
      putSurvey(null, survey.id, EDITED_BODY),
      deleteSurvey(null, survey.id),
      duplicateSurvey(null, survey.id),
    ]);
    for (const res of anonymous) {
      expect(res.status).toBe(401);
      expect(res.body.error?.code).toBe('UNAUTHENTICATED');
      expect(res.body.survey).toBeUndefined();
      expect(res.body.questions).toBeUndefined();
    }

    expect(await snapshotSurvey(survey.id)).toEqual(before);
  });

  it('TC-F06-06: DELETE an owner draft -> 204, then detail is 404, the list no longer contains it and the rows are gone', async () => {
    const cookie = await loginUser(OWNER1);
    const survey = await getSeedSurvey(DRAFT_TITLE);
    const optionIds = survey.questions.flatMap((q) => q.options.map((o) => o.id));

    const delRes = await deleteSurvey(cookie, survey.id);
    expect(delRes.status).toBe(204);
    expect(delRes.body).toEqual({});

    const detailRes = await request(app)
      .get(`/api/owner/surveys/${survey.id}`)
      .set('Cookie', cookie);
    expect(detailRes.status).toBe(404);
    expect(detailRes.body.survey).toBeUndefined();

    const listRes = await request(app).get('/api/owner/surveys').set('Cookie', cookie);
    expect(listRes.status).toBe(200);
    expect(listRes.body.surveys.map((s) => s.id)).not.toContain(survey.id);

    expect(await prisma.survey.findUnique({ where: { id: survey.id } })).toBeNull();
    expect(await prisma.question.count({ where: { surveyId: survey.id } })).toBe(0);
    expect(await prisma.questionOption.count({ where: { id: { in: optionIds } } })).toBe(0);
  });

  it('TC-F06-07: duplicate an owner draft -> 201 new draft copy with the questions copied in order under new ids, the original unchanged and zero responses on the copy', async () => {
    const cookie = await loginUser(OWNER1);
    const original = await getSeedSurvey(DRAFT_TITLE);
    const before = await snapshotSurvey(original.id);

    const res = await duplicateSurvey(cookie, original.id);

    expect(res.status).toBe(201);
    const copy = res.body.survey;
    expect(copy).toBeDefined();
    expect(copy.id).not.toBe(original.id);
    expect(copy.status).toBe('draft');
    expect(copy.publishedAt).toBeNull();
    expect(copy.title).toBe(`${original.title} (copy)`);
    expect(copy.questions).toHaveLength(original.questions.length);
    expect(copy.questions.map((q) => q.text)).toEqual(original.questions.map((q) => q.text));
    expect(copy.questions.map((q) => q.type)).toEqual(original.questions.map((q) => q.type));
    expect(copy.questions.map((q) => q.id)).not.toEqual(original.questions.map((q) => q.id));
    expect(copy.questions[0].options.map((o) => o.label)).toEqual(
      original.questions[0].options.map((o) => o.label),
    );
    for (const option of copy.questions[0].options) {
      expect(original.questions[0].options.map((o) => o.id)).not.toContain(option.id);
    }

    const dbCopy = await getSeedSurvey(copy.title);
    expect(dbCopy).not.toBeNull();
    expect(dbCopy.id).toBe(copy.id);
    expect(dbCopy.status).toBe('draft');
    expect(dbCopy.questions.map((q) => q.text)).toEqual(original.questions.map((q) => q.text));

    expect(await snapshotSurvey(original.id)).toEqual(before);
    expect(await prisma.response.count({ where: { surveyId: copy.id } })).toBe(0);
  });

  it('TC-F06-08: AC-F06-08 invalid edit bodies -> 422 VALIDATION_ERROR naming the field and the original structure stays intact', async () => {
    const cookie = await loginUser(OWNER1);
    const survey = await getSeedSurvey(DRAFT_TITLE);
    const before = await snapshotSurvey(survey.id);

    for (const { label, body, field } of INVALID_EDIT_BODIES) {
      const res = await putSurvey(cookie, survey.id, body);
      expect(res.status, `PUT with ${label} must be rejected`).toBe(422);
      expect(res.body.error?.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(res.body.error?.fields)).toBe(true);
      expect(res.body.error.fields.length).toBeGreaterThan(0);
      expect(res.body.error.fields).toContainEqual(expect.objectContaining({ field }));
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toMatch(/\n\s*at\s/);
      expect(await snapshotSurvey(survey.id)).toEqual(before);
    }
  });

  it('TC-F06-11 (updated by CHG-11): publish racing delete on the same draft -> one winner and one contract-correct loser', async () => {
    const cookie = await loginUser(OWNER1);
    const survey = await getSeedSurvey(DRAFT_TITLE);
    const questionIdsBefore = await prisma.question.findMany({
      where: { surveyId: survey.id },
      select: { id: true },
    });
    expect(questionIdsBefore.length).toBeGreaterThan(0);

    const [publishRes, deleteRes] = await Promise.all([
      request(app)
        .post(`/api/owner/surveys/${survey.id}/publish`)
        .set('Cookie', cookie),
      deleteSurvey(cookie, survey.id),
    ]);

    const results = [publishRes, deleteRes];
    const winners = results.filter((r) => r.status === 200 || r.status === 204);
    const losers = results.filter((r) => r.status === 404 || r.status === 409);

    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(losers[0].body.error?.code).toBe(
      losers[0].status === 404 ? 'NOT_FOUND' : 'INVALID_STATE_TRANSITION',
    );

    const after = await snapshotSurvey(survey.id);
    if (after.survey === null) {
      // Updated by CHG-11: deleted survey is not found by the losing publish.
      expect(publishRes.status).toBe(404);
      expect(deleteRes.status).toBe(204);
      expect(after.questions).toEqual([]);
      expect(after.responses).toBe(0);
    } else {
      // publish won: the whole definition must still be there
      expect(publishRes.status).toBe(200);
      expect(deleteRes.status).toBe(409);
      expect(after.survey.status).toBe('published');
      expect(after.questions.map((q) => q.id)).toEqual(questionIdsBefore.map((q) => q.id));
      for (const question of after.questions) {
        if (question.type === 'single_choice' || question.type === 'multi_select') {
          expect(question.options.length).toBeGreaterThan(0);
        }
      }
    }
  });

  describe('Sprint 1 protection set (single_choice and rating behave exactly as before)', () => {
    it('protects TC-F02-01/TC-F02-03/TC-F02-05/TC-F03-01: create and publish boundaries are unchanged', async () => {
      const cookie = await loginUser(OWNER1);
      const base = {
        title: 'Sprint 1 protection fixture',
        questions: [
          { text: 'Pick one', type: 'single_choice', options: ['A', 'B'] },
          { text: 'Rate it', type: 'rating' },
        ],
      };

      const created = await request(app)
        .post('/api/owner/surveys')
        .set('Cookie', cookie)
        .send(base);
      expect(created.status).toBe(201);
      expect(created.body.survey.status).toBe('draft');

      const longTitle = await request(app)
        .post('/api/owner/surveys')
        .set('Cookie', cookie)
        .send({ ...base, title: 'A'.repeat(201) });
      expect(longTitle.status).toBe(422);
      expect(longTitle.body.error?.code).toBe('VALIDATION_ERROR');

      const oneOption = await request(app)
        .post('/api/owner/surveys')
        .set('Cookie', cookie)
        .send({
          ...base,
          questions: [{ text: 'Pick one', type: 'single_choice', options: ['only'] }],
        });
      expect(oneOption.status).toBe(422);

      const published = await request(app)
        .post(`/api/owner/surveys/${created.body.survey.id}/publish`)
        .set('Cookie', cookie);
      expect(published.status).toBe(200);
      expect(published.body.survey.status).toBe('published');
      expect(published.body.survey.publishedAt).not.toBeNull();

      const closed = await getSeedSurvey(CLOSED_TITLE);
      const republish = await request(app)
        .post(`/api/owner/surveys/${closed.id}/publish`)
        .set('Cookie', cookie);
      expect(republish.status).toBe(409);
    });
  });
});
