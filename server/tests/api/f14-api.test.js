import { afterAll, beforeEach, describe, expect, it } from 'vitest';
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

async function createExtraRespondents(prefix, count) {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
  const users = [];
  for (let i = 0; i < count; i += 1) {
    const user = await prisma.user.create({
      data: {
        email: `${prefix}-${i + 1}-${Date.now()}@example.test`,
        passwordHash,
        displayName: `Extra Respondent ${i + 1}`,
        role: 'respondent',
      },
    });
    users.push(user);
  }
  return users;
}

function analysisRequest(surveyId, cookie, query = undefined) {
  const req = request(app).get(`/api/owner/surveys/${surveyId}/analysis`);
  if (query) req.query(query);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

async function createAllTypeSurvey({
  title = 'TC-F14 all question types',
  status = 'published',
  mode = 'identified',
  ownerEmail = OWNER1,
} = {}) {
  const owner = await findUser(ownerEmail);
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'TC-F14 fixture',
      status,
      mode,
      publishedAt: status === 'draft' ? null : new Date('2026-12-01T00:00:00.000Z'),
      closedAt: status === 'closed' ? new Date('2026-12-10T00:00:00.000Z') : null,
      questions: {
        create: [
          {
            position: 1,
            text: 'Favorite module',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Git' },
                { position: 2, label: 'Testing' },
                { position: 3, label: 'CI/CD' },
              ],
            },
          },
          {
            position: 2,
            text: 'Tools used',
            type: 'multi_select',
            minSelections: 1,
            maxSelections: 3,
            options: {
              create: [
                { position: 1, label: 'Vitest' },
                { position: 2, label: 'Playwright' },
                { position: 3, label: 'Docker' },
              ],
            },
          },
          { position: 3, text: 'Overall rating', type: 'rating' },
          { position: 4, text: 'Open feedback', type: 'free_text' },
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

async function insertIdentifiedResponse(
  survey,
  respondentId,
  { singleIndex = 0, multiIndexes = [0], rating = 5, freeText = 'helpful', submittedAt } = {},
) {
  const [singleQ, multiQ, ratingQ, textQ] = survey.questions;
  const response = await prisma.response.create({
    data: {
      surveyId: survey.id,
      respondentId,
      submittedAt: submittedAt ? new Date(submittedAt) : new Date('2026-12-05T12:00:00.000Z'),
    },
  });

  await prisma.answer.create({
    data: {
      responseId: response.id,
      questionId: singleQ.id,
      optionId: singleQ.options[singleIndex].id,
    },
  });

  const multiAnswer = await prisma.answer.create({
    data: {
      responseId: response.id,
      questionId: multiQ.id,
      optionId: multiIndexes.length === 1 ? multiQ.options[multiIndexes[0]].id : null,
    },
  });
  await prisma.answerOption.createMany({
    data: multiIndexes.map((idx) => ({
      answerId: multiAnswer.id,
      optionId: multiQ.options[idx].id,
      responseId: response.id,
    })),
  });

  await prisma.answer.create({
    data: {
      responseId: response.id,
      questionId: ratingQ.id,
      ratingValue: rating,
    },
  });

  await prisma.answer.create({
    data: {
      responseId: response.id,
      questionId: textQ.id,
      textValue: freeText,
    },
  });

  return response;
}

async function submitAnonymousViaApi(
  survey,
  email,
  { singleIndex = 0, multiIndexes = [0], rating = 4, freeText = 'anon note' } = {},
) {
  const cookie = await loginUser(email);
  const [singleQ, multiQ, ratingQ, textQ] = survey.questions;
  const res = await request(app)
    .post(`/api/surveys/${survey.id}/responses`)
    .set('Cookie', cookie)
    .send({
      answers: [
        { questionId: singleQ.id, optionId: singleQ.options[singleIndex].id },
        { questionId: multiQ.id, optionIds: multiIndexes.map((idx) => multiQ.options[idx].id) },
        { questionId: ratingQ.id, ratingValue: rating },
        { questionId: textQ.id, text: freeText },
      ],
    });
  expect(res.status).toBe(201);
}

function collectKeysAndStrings(node, keys = new Set(), strings = []) {
  if (node === null || node === undefined) return { keys, strings };
  if (typeof node === 'string') {
    strings.push(node);
    return { keys, strings };
  }
  if (Array.isArray(node)) {
    for (const item of node) collectKeysAndStrings(item, keys, strings);
    return { keys, strings };
  }
  if (typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      keys.add(k);
      collectKeysAndStrings(v, keys, strings);
    }
  }
  return { keys, strings };
}

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-14 Advanced Analysis and Filtering API tests', () => {
  it('TC-F14-01: unfiltered analysis on published identified survey matches F-05 summary shape and numbers', async () => {
    const survey = await createAllTypeSurvey({ title: 'TC-F14-01 unfiltered parity' });
    const r1 = await findUser(RESPONDENT1);
    const r2 = await findUser(RESPONDENT2);
    const [r3] = await createExtraRespondents('tc-f14-01', 1);

    await insertIdentifiedResponse(survey, r1.id, {
      singleIndex: 0,
      multiIndexes: [0, 1],
      rating: 5,
      freeText: 'alpha',
    });
    await insertIdentifiedResponse(survey, r2.id, {
      singleIndex: 0,
      multiIndexes: [1, 2],
      rating: 4,
      freeText: 'beta',
    });
    await insertIdentifiedResponse(survey, r3.id, {
      singleIndex: 2,
      multiIndexes: [0],
      rating: 3,
      freeText: 'gamma',
    });

    const ownerCookie = await loginUser(OWNER1);
    const [summaryRes, analysisRes] = await Promise.all([
      request(app).get(`/api/owner/surveys/${survey.id}/summary`).set('Cookie', ownerCookie),
      analysisRequest(survey.id, ownerCookie),
    ]);

    expect(summaryRes.status).toBe(200);
    expect(analysisRes.status).toBe(200);
    expect(analysisRes.headers['cache-control']).toContain('no-store');
    expect(analysisRes.body.filters).toEqual({
      from: null,
      to: null,
      answerFilters: [],
    });

    const { generatedAt: summaryGen, ...expectedSummary } = summaryRes.body.summary;
    const { generatedAt: analysisGen, ...actualSummary } = analysisRes.body.summary;
    expect(typeof summaryGen).toBe('string');
    expect(typeof analysisGen).toBe('string');
    expect(actualSummary).toEqual(expectedSummary);
  });

  it('TC-F14-03: filters single_choice, multi_select (any-value match) and rating while returning no free_text values', async () => {
    const survey = await createAllTypeSurvey({ title: 'TC-F14-03 filter types' });
    const [singleQ, multiQ, ratingQ] = survey.questions;
    const r1 = await findUser(RESPONDENT1);
    const r2 = await findUser(RESPONDENT2);
    const [r3] = await createExtraRespondents('tc-f14-03', 1);

    await insertIdentifiedResponse(survey, r1.id, {
      singleIndex: 0,
      multiIndexes: [0, 1],
      rating: 5,
      freeText: 'PRIVATE-TEXT-1',
    });
    await insertIdentifiedResponse(survey, r2.id, {
      singleIndex: 1,
      multiIndexes: [1, 2],
      rating: 3,
      freeText: 'PRIVATE-TEXT-2',
    });
    await insertIdentifiedResponse(survey, r3.id, {
      singleIndex: 0,
      multiIndexes: [2],
      rating: 5,
      freeText: 'PRIVATE-TEXT-3',
    });

    const ownerCookie = await loginUser(OWNER1);

    const bySingle = await analysisRequest(survey.id, ownerCookie, {
      answerFilters: JSON.stringify([{ questionId: singleQ.id, values: [singleQ.options[0].id] }]),
    });
    expect(bySingle.status).toBe(200);
    expect(bySingle.body.summary.responseCount).toBe(2);

    const byMulti = await analysisRequest(survey.id, ownerCookie, {
      answerFilters: JSON.stringify([
        { questionId: multiQ.id, values: [multiQ.options[0].id, multiQ.options[1].id] },
      ]),
    });
    expect(byMulti.status).toBe(200);
    expect(byMulti.body.summary.responseCount).toBe(2);

    const byRating = await analysisRequest(survey.id, ownerCookie, {
      answerFilters: JSON.stringify([{ questionId: ratingQ.id, values: [3] }]),
    });
    expect(byRating.status).toBe(200);
    expect(byRating.body.summary.responseCount).toBe(1);
    const ratingSummary = byRating.body.summary.questions.find((q) => q.questionId === ratingQ.id);
    expect(ratingSummary.average).toBe(3);

    const serialized = JSON.stringify(byMulti.body);
    expect(serialized).not.toContain('PRIVATE-TEXT-');
  });

  it('TC-F14-04: combines AND across questions, OR within values, date range, and multi_select percents exceeding 100%', async () => {
    const survey = await createAllTypeSurvey({ title: 'TC-F14-04 combined filters' });
    const [singleQ, multiQ, ratingQ] = survey.questions;
    const r1 = await findUser(RESPONDENT1);
    const r2 = await findUser(RESPONDENT2);
    const [r3, r4] = await createExtraRespondents('tc-f14-04', 2);

    // Matches date (Dec 02), single (opt 0 or 1), rating (4 or 5); selects multi [0, 1]
    await insertIdentifiedResponse(survey, r1.id, {
      singleIndex: 0,
      multiIndexes: [0, 1],
      rating: 5,
      submittedAt: '2026-12-02T09:00:00.000Z',
    });
    // Matches date (Dec 03), single (opt 1), rating (4); selects multi [0, 1, 2]
    await insertIdentifiedResponse(survey, r2.id, {
      singleIndex: 1,
      multiIndexes: [0, 1, 2],
      rating: 4,
      submittedAt: '2026-12-03T18:00:00.000Z',
    });
    // Fails rating (rating = 2)
    await insertIdentifiedResponse(survey, r3.id, {
      singleIndex: 0,
      multiIndexes: [0],
      rating: 2,
      submittedAt: '2026-12-02T12:00:00.000Z',
    });
    // Fails date (Dec 05 > Dec 03)
    await insertIdentifiedResponse(survey, r4.id, {
      singleIndex: 0,
      multiIndexes: [0, 1],
      rating: 5,
      submittedAt: '2026-12-05T00:00:00.000Z',
    });

    const ownerCookie = await loginUser(OWNER1);
    const answerFilters = [
      { questionId: singleQ.id, values: [singleQ.options[0].id, singleQ.options[1].id] },
      { questionId: ratingQ.id, values: [4, 5] },
    ];
    const res = await analysisRequest(survey.id, ownerCookie, {
      from: '2026-12-02',
      to: '2026-12-03',
      answerFilters: JSON.stringify(answerFilters),
    });

    expect(res.status).toBe(200);
    expect(res.body.filters).toEqual({
      from: '2026-12-02',
      to: '2026-12-03',
      answerFilters,
    });
    expect(res.body.summary.responseCount).toBe(2);

    const multiSummary = res.body.summary.questions.find((q) => q.questionId === multiQ.id);
    // Both matching responses selected option 0 and option 1 (100% + 100% + 50% = 250% > 100%)
    expect(multiSummary.options.map((o) => ({ count: o.count, percent: o.percent }))).toEqual([
      { count: 2, percent: 100.0 },
      { count: 2, percent: 100.0 },
      { count: 1, percent: 50.0 },
    ]);
    const totalMultiPercent = multiSummary.options.reduce((sum, o) => sum + o.percent, 0);
    expect(totalMultiPercent).toBeGreaterThan(100);
  });

  it('TC-F14-05: returns 422 VALIDATION_ERROR with fields[] and no aggregate payload on invalid inputs', async () => {
    const survey = await createAllTypeSurvey({ title: 'TC-F14-05 validation' });
    const otherSurvey = await createAllTypeSurvey({ title: 'TC-F14-05 foreign' });
    const [singleQ, , ratingQ, textQ] = survey.questions;
    const ownerCookie = await loginUser(OWNER1);

    const invalidQueries = [
      { from: '2026-02-29' },
      { from: '2026-12-09', to: '2026-12-01' },
      { answerFilters: 'not-valid-json' },
      { answerFilters: JSON.stringify([]) },
      { answerFilters: JSON.stringify([{ questionId: textQ.id, values: [1] }]) },
      { answerFilters: JSON.stringify([{ questionId: otherSurvey.questions[0].id, values: [otherSurvey.questions[0].options[0].id] }]) },
      { answerFilters: JSON.stringify([{ questionId: singleQ.id, values: [otherSurvey.questions[0].options[0].id] }]) },
      {
        answerFilters: JSON.stringify([
          { questionId: singleQ.id, values: [singleQ.options[0].id] },
          { questionId: singleQ.id, values: [singleQ.options[1].id] },
        ]),
      },
      {
        answerFilters: JSON.stringify([
          { questionId: singleQ.id, values: [singleQ.options[0].id, singleQ.options[0].id] },
        ]),
      },
      { answerFilters: JSON.stringify([{ questionId: ratingQ.id, values: [6] }]) },
      {
        answerFilters: JSON.stringify(
          Array.from({ length: 21 }, (_, i) => ({ questionId: i + 1, values: [1] })),
        ),
      },
    ];

    for (const query of invalidQueries) {
      const res = await analysisRequest(survey.id, ownerCookie, query);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(res.body.error.fields)).toBe(true);
      expect(res.body.error.fields.length).toBeGreaterThan(0);
      expect(res.body.summary).toBeUndefined();
    }
  });

  it('TC-F14-06: enforces 401 anonymous, 403 respondent, 200 owning owner and 404 other owner without leaking counts', async () => {
    const survey = await createAllTypeSurvey({ title: 'TC-F14-06 access matrix' });
    const r1 = await findUser(RESPONDENT1);
    await insertIdentifiedResponse(survey, r1.id, { freeText: 'do-not-leak' });

    const owner1Cookie = await loginUser(OWNER1);
    const owner2Cookie = await loginUser(OWNER2);
    const respondentCookie = await loginUser(RESPONDENT1);

    const anonRes = await analysisRequest(survey.id, null);
    expect(anonRes.status).toBe(401);
    expect(anonRes.body.error.code).toBe('UNAUTHENTICATED');
    expect(anonRes.body.summary).toBeUndefined();

    const respRes = await analysisRequest(survey.id, respondentCookie);
    expect(respRes.status).toBe(403);
    expect(respRes.body.error.code).toBe('FORBIDDEN');
    expect(respRes.body.summary).toBeUndefined();

    const otherOwnerRes = await analysisRequest(survey.id, owner2Cookie);
    expect(otherOwnerRes.status).toBe(404);
    expect(otherOwnerRes.body.error.code).toBe('NOT_FOUND');
    expect(otherOwnerRes.body.summary).toBeUndefined();

    const ownRes = await analysisRequest(survey.id, owner1Cookie);
    expect(ownRes.status).toBe(200);
    expect(ownRes.body.summary.responseCount).toBe(1);
  });

  it('TC-F14-07: draft returns 409, published and closed return 200, missing/non-numeric/other-owner return 404', async () => {
    const draft = await createAllTypeSurvey({ title: 'TC-F14-07 draft', status: 'draft' });
    const published = await createAllTypeSurvey({ title: 'TC-F14-07 published', status: 'published' });
    const closed = await createAllTypeSurvey({ title: 'TC-F14-07 closed', status: 'closed' });
    const otherOwnerSurvey = await createAllTypeSurvey({
      title: 'TC-F14-07 owner2',
      ownerEmail: OWNER2,
    });
    const owner1Cookie = await loginUser(OWNER1);

    const draftRes = await analysisRequest(draft.id, owner1Cookie);
    expect(draftRes.status).toBe(409);
    expect(draftRes.body.error.code).toBe('INVALID_STATE_TRANSITION');

    const pubRes = await analysisRequest(published.id, owner1Cookie);
    expect(pubRes.status).toBe(200);

    const closedRes = await analysisRequest(closed.id, owner1Cookie);
    expect(closedRes.status).toBe(200);

    for (const badId of [999999999, 'not-a-number', otherOwnerSurvey.id]) {
      const notFound = await analysisRequest(badId, owner1Cookie);
      expect(notFound.status).toBe(404);
      expect(notFound.body.error.code).toBe('NOT_FOUND');
    }
  });

  it('TC-F14-08: anonymous survey with 0, 1 and 4 matching responses returns suppression body only', async () => {
    const ownerCookie = await loginUser(OWNER1);

    // 0 matches (unfiltered)
    const anon0 = await createAllTypeSurvey({ title: 'TC-F14-08 anon 0', mode: 'anonymous' });
    const res0 = await analysisRequest(anon0.id, ownerCookie);
    expect(res0.status).toBe(200);
    expect(res0.body).toEqual({
      suppressed: true,
      message: 'Results are hidden to protect respondent anonymity',
    });

    // 1 match (unfiltered)
    const anon1 = await createAllTypeSurvey({ title: 'TC-F14-08 anon 1', mode: 'anonymous' });
    await submitAnonymousViaApi(anon1, RESPONDENT1, { singleIndex: 0, rating: 5 });
    const res1 = await analysisRequest(anon1.id, ownerCookie);
    expect(res1.status).toBe(200);
    expect(res1.body).toEqual({
      suppressed: true,
      message: 'Results are hidden to protect respondent anonymity',
    });

    // 6 total responses, stacked filters narrow matches to 4, 1 and 0 -> all suppressed
    const anonStacked = await createAllTypeSurvey({
      title: 'TC-F14-08 anon stacked',
      mode: 'anonymous',
    });
    const extraUsers = await createExtraRespondents('tc-f14-08', 4);
    const allEmails = [RESPONDENT1, RESPONDENT2, ...extraUsers.map((u) => u.email)];
    // 4 choose single=0 & rating=5; 1 chooses single=0 & rating=2; 1 chooses single=1 & rating=5
    for (let i = 0; i < 4; i += 1) {
      await submitAnonymousViaApi(anonStacked, allEmails[i], { singleIndex: 0, rating: 5 });
    }
    await submitAnonymousViaApi(anonStacked, allEmails[4], { singleIndex: 0, rating: 2 });
    await submitAnonymousViaApi(anonStacked, allEmails[5], { singleIndex: 1, rating: 5 });

    const [singleQ, , ratingQ] = anonStacked.questions;
    const stacked4 = await analysisRequest(anonStacked.id, ownerCookie, {
      answerFilters: JSON.stringify([
        { questionId: singleQ.id, values: [singleQ.options[0].id] },
        { questionId: ratingQ.id, values: [5] },
      ]),
    });
    expect(stacked4.status).toBe(200);
    expect(stacked4.body).toEqual({
      suppressed: true,
      message: 'Results are hidden to protect respondent anonymity',
    });
    expect(Object.keys(stacked4.body).sort()).toEqual(['message', 'suppressed']);
  });

  it('TC-F14-09: anonymous survey is visible at exactly 5 matches while identified survey is visible below 5', async () => {
    const ownerCookie = await loginUser(OWNER1);

    const anon5 = await createAllTypeSurvey({ title: 'TC-F14-09 anon 5', mode: 'anonymous' });
    const extra = await createExtraRespondents('tc-f14-09', 3);
    const emails = [RESPONDENT1, RESPONDENT2, ...extra.map((u) => u.email)];
    for (const email of emails) {
      await submitAnonymousViaApi(anon5, email, { singleIndex: 0, rating: 4 });
    }

    const anonRes = await analysisRequest(anon5.id, ownerCookie);
    expect(anonRes.status).toBe(200);
    expect(anonRes.body.suppressed).toBeUndefined();
    expect(anonRes.body.summary.responseCount).toBe(5);

    const ident2 = await createAllTypeSurvey({ title: 'TC-F14-09 ident 2', mode: 'identified' });
    const r1 = await findUser(RESPONDENT1);
    const r2 = await findUser(RESPONDENT2);
    await insertIdentifiedResponse(ident2, r1.id);
    await insertIdentifiedResponse(ident2, r2.id);

    const identRes = await analysisRequest(ident2.id, ownerCookie);
    expect(identRes.status).toBe(200);
    expect(identRes.body.suppressed).toBeUndefined();
    expect(identRes.body.summary.responseCount).toBe(2);
  });

  it('TC-F14-10: anonymous survey rejects from, to and both date parameters with 422 fields[]', async () => {
    const anon = await createAllTypeSurvey({ title: 'TC-F14-10 anon dates', mode: 'anonymous' });
    const extra = await createExtraRespondents('tc-f14-10', 3);
    const emails = [RESPONDENT1, RESPONDENT2, ...extra.map((u) => u.email)];
    for (const email of emails) {
      await submitAnonymousViaApi(anon, email);
    }

    const ownerCookie = await loginUser(OWNER1);

    const resFrom = await analysisRequest(anon.id, ownerCookie, { from: '2026-12-01' });
    expect(resFrom.status).toBe(422);
    expect(resFrom.body.error.code).toBe('VALIDATION_ERROR');
    expect(resFrom.body.error.fields.map((f) => f.field)).toEqual(['from']);

    const resTo = await analysisRequest(anon.id, ownerCookie, { to: '2026-12-31' });
    expect(resTo.status).toBe(422);
    expect(resTo.body.error.code).toBe('VALIDATION_ERROR');
    expect(resTo.body.error.fields.map((f) => f.field)).toEqual(['to']);

    const resBoth = await analysisRequest(anon.id, ownerCookie, {
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(resBoth.status).toBe(422);
    expect(resBoth.body.error.code).toBe('VALIDATION_ERROR');
    expect(resBoth.body.error.fields.map((f) => f.field)).toEqual(['from', 'to']);
  });

  it('TC-F14-11: recursive inspection confirms no raw rows, free_text strings, identities, participation keys or secrets', async () => {
    const survey = await createAllTypeSurvey({ title: 'TC-F14-11 privacy projection' });
    const r1 = await findUser(RESPONDENT1);
    await insertIdentifiedResponse(survey, r1.id, {
      singleIndex: 0,
      multiIndexes: [0, 2],
      rating: 4,
      freeText: 'CONFIDENTIAL-VERBATIM-COMMENT-7788',
    });

    const ownerCookie = await loginUser(OWNER1);
    const res = await analysisRequest(survey.id, ownerCookie);
    expect(res.status).toBe(200);

    const { keys, strings } = collectKeysAndStrings(res.body);
    const forbiddenKeys = [
      'responses',
      'answers',
      'respondent',
      'respondentId',
      'respondent_id',
      'email',
      'displayName',
      'passwordHash',
      'password_hash',
      'tokenHash',
      'token_hash',
      'participations',
      'participatedAt',
      'participatedOn',
      'textValue',
      'sid',
    ];
    for (const forbidden of forbiddenKeys) {
      expect(keys.has(forbidden)).toBe(false);
    }

    for (const value of strings) {
      expect(value).not.toContain('CONFIDENTIAL-VERBATIM-COMMENT-7788');
      expect(value).not.toContain(RESPONDENT1);
      expect(value).not.toContain(r1.displayName);
    }
  });
});
