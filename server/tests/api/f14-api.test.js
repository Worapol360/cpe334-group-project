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
const SUPPRESSED_BODY = {
  suppressed: true,
  message: 'Results are hidden to protect respondent anonymity',
};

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

async function createRespondents(count, prefix = 'f14') {
  const emails = Array.from({ length: count }, (_, index) => `${prefix}-${index + 1}@example.test`);
  await prisma.user.createMany({
    data: emails.map((email, index) => ({
      email,
      displayName: `F-14 Respondent ${prefix} ${index + 1}`,
      role: 'respondent',
      passwordHash: 'not-used-by-fixture',
    })),
    skipDuplicates: true,
  });
  return prisma.user.findMany({ where: { email: { in: emails } }, orderBy: { id: 'asc' } });
}

function allTypeQuestions() {
  return [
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
          { position: 1, label: 'X' },
          { position: 2, label: 'Y' },
          { position: 3, label: 'Z' },
        ],
      },
    },
    { position: 4, text: 'Comment', type: 'free_text' },
  ];
}

async function createSurvey({
  ownerEmail = OWNER1,
  title = 'F-14 fixture survey',
  status = 'published',
  mode = 'identified',
  questions = allTypeQuestions(),
} = {}) {
  const owner = await findUser(ownerEmail);
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'F-14 API fixture',
      status,
      mode,
      publishedAt: status === 'draft' ? null : new Date('2026-11-15T10:00:00.000Z'),
      closedAt: status === 'closed' ? new Date('2026-11-16T10:00:00.000Z') : null,
      questions: { create: questions },
    },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      },
    },
  });
}

async function ensureUser(email, displayName = 'F-14 Fixture Respondent') {
  return prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      displayName,
      role: 'respondent',
      passwordHash: 'not-used-by-fixture',
    },
  });
}

async function createIdentifiedResponse(
  survey,
  {
    email = RESPONDENT1,
    submittedAt = new Date('2026-12-01T10:00:00.000Z'),
    singleIndex = 0,
    multiIndexes = [0],
    rating = 3,
    freeText = 'F-14 free-text secret',
  } = {},
) {
  const respondent = await ensureUser(email);
  const [single, ratingQuestion, multi, textQuestion] = survey.questions;
  const response = await prisma.response.create({
    data: { surveyId: survey.id, respondentId: respondent.id, submittedAt },
  });

  await prisma.answer.create({
    data: { responseId: response.id, questionId: single.id, optionId: single.options[singleIndex].id },
  });
  await prisma.answer.create({
    data: { responseId: response.id, questionId: ratingQuestion.id, ratingValue: rating },
  });
  const multiAnswer = await prisma.answer.create({
    data: {
      responseId: response.id,
      questionId: multi.id,
      optionId: multi.options[multiIndexes[0]].id,
    },
  });
  if (multiIndexes.length > 0) {
    await prisma.answerOption.createMany({
      data: multiIndexes.map((index) => ({
        answerId: multiAnswer.id,
        optionId: multi.options[index].id,
        responseId: response.id,
      })),
    });
  }
  await prisma.answer.create({
    data: { responseId: response.id, questionId: textQuestion.id, textValue: freeText },
  });

  return response;
}

async function createAnonymousResponse(
  survey,
  { singleIndex = 0, multiIndexes = [0], rating = 3, freeText = 'F-14 anonymous comment' } = {},
) {
  const [single, ratingQuestion, multi, textQuestion] = survey.questions;
  const response = await prisma.anonymousResponse.create({ data: { surveyId: survey.id } });

  await prisma.anonymousAnswer.create({
    data: {
      anonymousResponseId: response.id,
      questionId: single.id,
      optionId: single.options[singleIndex].id,
    },
  });
  await prisma.anonymousAnswer.create({
    data: {
      anonymousResponseId: response.id,
      questionId: ratingQuestion.id,
      ratingValue: rating,
    },
  });
  const multiAnswer = await prisma.anonymousAnswer.create({
    data: {
      anonymousResponseId: response.id,
      questionId: multi.id,
      optionId: multi.options[multiIndexes[0]].id,
    },
  });
  if (multiIndexes.length > 0) {
    await prisma.anonymousAnswerOption.createMany({
      data: multiIndexes.map((index) => ({
        anonymousAnswerId: multiAnswer.id,
        optionId: multi.options[index].id,
      })),
    });
  }
  await prisma.anonymousAnswer.create({
    data: {
      anonymousResponseId: response.id,
      questionId: textQuestion.id,
      textValue: freeText,
    },
  });

  return response;
}

function analysisRequest(surveyId, cookie, query) {
  const req = request(app).get(`/api/owner/surveys/${surveyId}/analysis`);
  if (query) req.query(query);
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

function expectValidation(res) {
  expect(res.status).toBe(422);
  expect(res.body.error?.code).toBe('VALIDATION_ERROR');
  expect(Array.isArray(res.body.error?.fields)).toBe(true);
  expect(res.body.error.fields.length).toBeGreaterThan(0);
  expect(res.body.summary).toBeUndefined();
  expect(JSON.stringify(res.body)).not.toContain('responseCount');
}

function expectSuppressed(res) {
  expect(res.status).toBe(200);
  expect(res.body).toEqual(SUPPRESSED_BODY);
  expect(res.body.summary).toBeUndefined();
  expect(res.body.questions).toBeUndefined();
  expect(res.body.responseCount).toBeUndefined();
  expect(res.body.generatedAt).toBeUndefined();
}

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-14 advanced analysis and filtering API tests', () => {
  it('TC-F14-03: single-choice, multi-select and rating filters match supported answer predicates while free text is rejected and raw rows never appear', async () => {
    const survey = await createSurvey({ title: 'TC-F14-03 filter types' });
    const [single, ratingQuestion, multi, textQuestion] = survey.questions;
    await createIdentifiedResponse(survey, {
      email: RESPONDENT1,
      singleIndex: 0,
      multiIndexes: [0, 1],
      rating: 3,
      freeText: 'tc-f14-03-secret-one',
    });
    await createIdentifiedResponse(survey, {
      email: RESPONDENT2,
      singleIndex: 0,
      multiIndexes: [1],
      rating: 4,
      freeText: 'tc-f14-03-secret-two',
    });
    await createIdentifiedResponse(survey, {
      email: 'f14-03-third@example.test',
      singleIndex: 1,
      multiIndexes: [2],
      rating: 5,
      freeText: 'tc-f14-03-secret-three',
    });
    const ownerCookie = await loginUser(OWNER1);

    const singleFiltered = await analysisRequest(survey.id, ownerCookie, {
      answerFilters: JSON.stringify([{ questionId: single.id, values: [single.options[0].id] }]),
    });
    expect(singleFiltered.status).toBe(200);
    expect(singleFiltered.body.summary.responseCount).toBe(2);
    const singleResult = singleFiltered.body.summary.questions.find(
      (question) => question.questionId === single.id,
    );
    expect(singleResult.options.map((option) => option.count)).toEqual([2, 0, 0]);

    const multiFiltered = await analysisRequest(survey.id, ownerCookie, {
      answerFilters: JSON.stringify([{ questionId: multi.id, values: [multi.options[1].id] }]),
    });
    expect(multiFiltered.status).toBe(200);
    expect(multiFiltered.body.summary.responseCount).toBe(2);
    const multiResult = multiFiltered.body.summary.questions.find(
      (question) => question.questionId === multi.id,
    );
    expect(multiResult.options.map((option) => option.count)).toEqual([1, 2, 0]);

    const ratingFiltered = await analysisRequest(survey.id, ownerCookie, {
      answerFilters: JSON.stringify([{ questionId: ratingQuestion.id, values: [4] }]),
    });
    expect(ratingFiltered.status).toBe(200);
    expect(ratingFiltered.body.summary.responseCount).toBe(1);
    const rating = ratingFiltered.body.summary.questions.find(
      (question) => question.questionId === ratingQuestion.id,
    );
    expect(rating.distribution).toEqual({ 1: 0, 2: 0, 3: 0, 4: 1, 5: 0 });
    expect(rating.average).toBe(4);

    const freeTextFilter = await analysisRequest(survey.id, ownerCookie, {
      answerFilters: JSON.stringify([{ questionId: textQuestion.id, values: ['anything'] }]),
    });
    expectValidation(freeTextFilter);

    for (const res of [singleFiltered, multiFiltered, ratingFiltered]) {
      const blob = JSON.stringify(res.body);
      expect(blob).not.toContain('tc-f14-03-secret');
      expect(blob).not.toContain('F-14 free-text secret');
      const keys = collectKeys(res.body);
      for (const forbidden of ['answers', 'responseId', 'respondentId', 'textValue']) {
        expect(keys.has(forbidden)).toBe(false);
      }
    }
  });

  it('TC-F14-04: combined date and answer filters AND across questions, OR within values, use the filtered denominator and allow multi-select percentages above 100%', async () => {
    const survey = await createSurvey({ title: 'TC-F14-04 combined filters' });
    const [single, ratingQuestion, multi] = survey.questions;
    const rawRows = [
      {
        email: 'f14-04-a@example.test',
        submittedAt: new Date('2026-12-01T00:00:00.000Z'),
        singleIndex: 0,
        multiIndexes: [0, 1],
        rating: 5,
      },
      {
        email: 'f14-04-b@example.test',
        submittedAt: new Date('2026-12-02T12:00:00.000Z'),
        singleIndex: 0,
        multiIndexes: [1],
        rating: 4,
      },
      {
        email: 'f14-04-c@example.test',
        submittedAt: new Date('2026-12-03T23:59:59.999Z'),
        singleIndex: 1,
        multiIndexes: [0],
        rating: 3,
      },
      {
        email: 'f14-04-d@example.test',
        submittedAt: new Date('2026-12-04T00:00:00.000Z'),
        singleIndex: 0,
        multiIndexes: [0],
        rating: 5,
      },
    ];
    for (const row of rawRows) {
      await createIdentifiedResponse(survey, row);
    }
    const ownerCookie = await loginUser(OWNER1);

    const answerFilters = [
      { questionId: single.id, values: [single.options[0].id, single.options[1].id] },
      { questionId: multi.id, values: [multi.options[0].id] },
    ];
    const res = await analysisRequest(survey.id, ownerCookie, {
      from: '2026-12-01',
      to: '2026-12-03',
      answerFilters: JSON.stringify(answerFilters),
    });

    const matchingRows = rawRows.filter(
      (row) =>
        row.submittedAt >= new Date('2026-12-01T00:00:00.000Z') &&
        row.submittedAt < new Date('2026-12-04T00:00:00.000Z') &&
        row.multiIndexes.includes(0),
    );
    expect(matchingRows).toHaveLength(2);

    expect(res.status).toBe(200);
    const summary = res.body.summary;
    expect(summary.responseCount).toBe(matchingRows.length);

    const singleResult = summary.questions.find((question) => question.questionId === single.id);
    const expectedSingleCounts = single.options.map(
      (_, optionIndex) => matchingRows.filter((row) => row.singleIndex === optionIndex).length,
    );
    expect(singleResult.options.map((option) => option.count)).toEqual(expectedSingleCounts);
    expect(singleResult.options.map((option) => option.percent)).toEqual([50, 50, 0]);

    const multiResult = summary.questions.find((question) => question.questionId === multi.id);
    const expectedMultiCounts = multi.options.map(
      (_, optionIndex) =>
        matchingRows.filter((row) => row.multiIndexes.includes(optionIndex)).length,
    );
    expect(multiResult.options.map((option) => option.count)).toEqual(expectedMultiCounts);
    const multiPercents = multiResult.options
      .filter((option) => option.count > 0)
      .map((option) => option.percent);
    expect(multiPercents).toEqual([100, 50]);
    expect(multiPercents.reduce((sum, percent) => sum + percent, 0)).toBeGreaterThan(100);

    const rating = summary.questions.find((question) => question.questionId === ratingQuestion.id);
    expect(rating.distribution).toEqual({ 1: 0, 2: 0, 3: 1, 4: 0, 5: 1 });
    expect(rating.average).toBe(4);

    expect(res.body.filters).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-03',
      answerFilters,
    });
    expect(res.headers['cache-control']).toContain('no-store');
  });

  it('TC-F14-05: malformed dates, reversed ranges, bad JSON, unknown/foreign/free-text/duplicate filters, invalid ratings and 21 filters return 422 with fields[] while the 20-filter limit is accepted', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const manyQuestions = Array.from({ length: 21 }, (_, index) => ({
      position: index + 1,
      text: `Single question ${index + 1}`,
      type: 'single_choice',
      options: {
        create: [
          { position: 1, label: 'Yes' },
          { position: 2, label: 'No' },
        ],
      },
    }));
    const survey = await createSurvey({
      title: 'TC-F14-05 validation',
      questions: [
        ...manyQuestions,
        { position: 22, text: 'Rating question', type: 'rating' },
        { position: 23, text: 'Free text question', type: 'free_text' },
      ],
    });
    const questions = survey.questions;
    const single = questions[0];
    const otherSingle = questions[1];
    const rating = questions.find((question) => question.type === 'rating');
    const freeText = questions.find((question) => question.type === 'free_text');

    const invalidQueries = [
      { from: 'not-a-date' },
      { from: '2026-12-31', to: '2026-12-01' },
      { answerFilters: '[{' },
      {
        answerFilters: JSON.stringify([
          { questionId: 999999999, values: [single.options[0].id] },
        ]),
      },
      {
        answerFilters: JSON.stringify([
          { questionId: single.id, values: [otherSingle.options[0].id] },
        ]),
      },
      {
        answerFilters: JSON.stringify([{ questionId: freeText.id, values: ['free text'] }]),
      },
      {
        answerFilters: JSON.stringify([
          { questionId: single.id, values: [single.options[0].id] },
          { questionId: single.id, values: [single.options[1].id] },
        ]),
      },
      {
        answerFilters: JSON.stringify([
          { questionId: single.id, values: [single.options[0].id, single.options[0].id] },
        ]),
      },
      {
        answerFilters: JSON.stringify([{ questionId: rating.id, values: [6] }]),
      },
    ];
    for (const query of invalidQueries) {
      const res = await analysisRequest(survey.id, ownerCookie, query);
      expectValidation(res);
    }

    const twentyFilters = JSON.stringify(
      questions.slice(0, 20).map((question) => ({
        questionId: question.id,
        values: [question.options[0].id],
      })),
    );
    const atLimit = await analysisRequest(survey.id, ownerCookie, { answerFilters: twentyFilters });
    expect(atLimit.status).toBe(200);
    expect(atLimit.body.summary.responseCount).toBe(0);

    const twentyOneFilters = JSON.stringify(
      questions.slice(0, 21).map((question) => ({
        questionId: question.id,
        values: [question.options[0].id],
      })),
    );
    expectValidation(
      await analysisRequest(survey.id, ownerCookie, { answerFilters: twentyOneFilters }),
    );
  });

  it('TC-F14-06: anonymous 401, Respondent 403, owning Owner 200, other Owner and unknown ids 404 without summary counts in denied bodies', async () => {
    const survey = await createSurvey({ title: 'TC-F14-06 access matrix' });
    await createIdentifiedResponse(survey, { email: RESPONDENT1 });
    const ownerCookie = await loginUser(OWNER1);
    const owner2Cookie = await loginUser(OWNER2);
    const respondentCookie = await loginUser(RESPONDENT1);

    const ok = await analysisRequest(survey.id, ownerCookie);
    expect(ok.status).toBe(200);
    expect(ok.body.summary.responseCount).toBe(1);

    const denied = [
      [await analysisRequest(survey.id, null), 401, 'UNAUTHENTICATED'],
      [await analysisRequest(survey.id, respondentCookie), 403, 'FORBIDDEN'],
      [await analysisRequest(survey.id, owner2Cookie), 404, 'NOT_FOUND'],
      [await analysisRequest(999999999, ownerCookie), 404, 'NOT_FOUND'],
    ];
    for (const [res, status, code] of denied) {
      expect(res.status).toBe(status);
      expect(res.body.error?.code).toBe(code);
      expect(res.body.summary).toBeUndefined();
      expect(res.body.responseCount).toBeUndefined();
      const blob = JSON.stringify(res.body);
      expect(blob).not.toContain('responseCount');
      expect(blob).not.toContain('questions');
      expect(blob).not.toContain('TC-F14-06 access matrix');
    }
  });

  it('TC-F14-07: draft 409, published and closed 200, unknown and other-owner surveys 404', async () => {
    const draft = await createSurvey({ title: 'TC-F14-07 draft', status: 'draft' });
    const published = await createSurvey({ title: 'TC-F14-07 published', status: 'published' });
    const closed = await createSurvey({ title: 'TC-F14-07 closed', status: 'closed' });
    const otherOwner = await createSurvey({
      title: 'TC-F14-07 other owner',
      status: 'published',
      ownerEmail: OWNER2,
    });
    const ownerCookie = await loginUser(OWNER1);

    const draftRes = await analysisRequest(draft.id, ownerCookie);
    expect(draftRes.status).toBe(409);
    expect(draftRes.body.error?.code).toBe('INVALID_STATE_TRANSITION');
    expect(draftRes.body.summary).toBeUndefined();

    for (const survey of [published, closed]) {
      const res = await analysisRequest(survey.id, ownerCookie);
      expect(res.status).toBe(200);
      expect(res.body.summary.surveyId).toBe(survey.id);
    }

    for (const id of [999999999, '-1', '12abc']) {
      const res = await analysisRequest(id, ownerCookie);
      expect(res.status).toBe(404);
      expect(res.body.error?.code).toBe('NOT_FOUND');
      expect(res.body.summary).toBeUndefined();
    }

    const otherRes = await analysisRequest(otherOwner.id, ownerCookie);
    expect(otherRes.status).toBe(404);
    expect(otherRes.body.error?.code).toBe('NOT_FOUND');
    expect(otherRes.body.summary).toBeUndefined();
  });

  it('TC-F14-08: anonymous results with 0, 1 or 4 matches and stacked filters below the minimum return only the suppression body with no counts, rows or timing', async () => {
    const ownerCookie = await loginUser(OWNER1);

    const emptySurvey = await createSurvey({ title: 'TC-F14-08 empty', mode: 'anonymous' });
    expectSuppressed(await analysisRequest(emptySurvey.id, ownerCookie));

    const oneSurvey = await createSurvey({ title: 'TC-F14-08 one', mode: 'anonymous' });
    const [oneSingle] = oneSurvey.questions;
    await createAnonymousResponse(oneSurvey, { singleIndex: 0 });
    expectSuppressed(await analysisRequest(oneSurvey.id, ownerCookie));
    expectSuppressed(
      await analysisRequest(oneSurvey.id, ownerCookie, {
        answerFilters: JSON.stringify([
          { questionId: oneSingle.id, values: [oneSingle.options[0].id] },
        ]),
      }),
    );
    expectSuppressed(
      await analysisRequest(oneSurvey.id, ownerCookie, {
        answerFilters: JSON.stringify([
          { questionId: oneSingle.id, values: [oneSingle.options[1].id] },
        ]),
      }),
    );

    const fourSurvey = await createSurvey({ title: 'TC-F14-08 four', mode: 'anonymous' });
    for (let index = 0; index < 4; index += 1) {
      await createAnonymousResponse(fourSurvey, { singleIndex: 0 });
    }
    const fourRes = await analysisRequest(fourSurvey.id, ownerCookie);
    expectSuppressed(fourRes);
    expect(JSON.stringify(fourRes.body)).not.toMatch(
      /count|percent|average|distribution|generatedAt|response|submitted|participat|date/i,
    );

    const stackedSurvey = await createSurvey({ title: 'TC-F14-08 stacked', mode: 'anonymous' });
    const [stackedSingle, stackedRating] = stackedSurvey.questions;
    for (let index = 0; index < 6; index += 1) {
      await createAnonymousResponse(stackedSurvey, {
        singleIndex: index < 5 ? 0 : 1,
        rating: index < 4 ? 5 : 4,
      });
    }
    const visible = await analysisRequest(stackedSurvey.id, ownerCookie, {
      answerFilters: JSON.stringify([
        { questionId: stackedSingle.id, values: [stackedSingle.options[0].id] },
      ]),
    });
    expect(visible.status).toBe(200);
    expect(visible.body.summary.responseCount).toBe(5);

    const stacked = await analysisRequest(stackedSurvey.id, ownerCookie, {
      answerFilters: JSON.stringify([
        { questionId: stackedSingle.id, values: [stackedSingle.options[0].id] },
        { questionId: stackedRating.id, values: [5] },
      ]),
    });
    expectSuppressed(stacked);
  });

  it('TC-F14-09: anonymous results are visible at exactly 5 responses while identified results below 5 are not threshold-suppressed', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const anonymousSurvey = await createSurvey({
      title: 'TC-F14-09 anonymous five',
      mode: 'anonymous',
    });
    for (let index = 0; index < 5; index += 1) {
      await createAnonymousResponse(anonymousSurvey, { singleIndex: index % 2 });
    }

    const anonymousRes = await analysisRequest(anonymousSurvey.id, ownerCookie);
    expect(anonymousRes.status).toBe(200);
    expect(anonymousRes.body.suppressed).toBeUndefined();
    expect(anonymousRes.body.summary.responseCount).toBe(5);
    expect(anonymousRes.body.summary.questions.length).toBeGreaterThan(0);

    const identifiedSurvey = await createSurvey({ title: 'TC-F14-09 identified three' });
    for (let index = 0; index < 3; index += 1) {
      await createIdentifiedResponse(identifiedSurvey, {
        email: `f14-09-identified-${index + 1}@example.test`,
        singleIndex: index % 2,
      });
    }
    const identifiedRes = await analysisRequest(identifiedSurvey.id, ownerCookie);
    expect(identifiedRes.status).toBe(200);
    expect(identifiedRes.body.suppressed).toBeUndefined();
    expect(identifiedRes.body.summary.responseCount).toBe(3);
  });

  it('TC-F14-10: an anonymous survey rejects from, to and both date parameters with 422 and field entries, without joining participation dates', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey({ title: 'TC-F14-10 anonymous dates', mode: 'anonymous' });
    for (let index = 0; index < 5; index += 1) {
      await createAnonymousResponse(survey, { singleIndex: index % 2 });
    }

    for (const query of [
      { from: '2026-12-01' },
      { to: '2026-12-03' },
      { from: '2026-12-01', to: '2026-12-03' },
    ]) {
      const res = await analysisRequest(survey.id, ownerCookie, query);
      expectValidation(res);
      const fieldsBlob = JSON.stringify(res.body.error.fields);
      for (const parameter of Object.keys(query)) {
        expect(fieldsBlob).toContain(parameter);
      }
      expect(res.body.summary).toBeUndefined();
      expect(res.body.responseCount).toBeUndefined();
      expect(res.body.questions).toBeUndefined();
    }
  });

  it('TC-F14-11: analysis returns a summary-only projection with no response rows, free text, identities, participation keys, sessions or credentials', async () => {
    const survey = await createSurvey({ title: 'TC-F14-11 privacy' });
    const [single] = survey.questions;
    await createIdentifiedResponse(survey, {
      email: RESPONDENT1,
      singleIndex: 0,
      freeText: 'tc-f14-11-private-free-text',
    });
    await createIdentifiedResponse(survey, {
      email: RESPONDENT2,
      singleIndex: 0,
      freeText: 'tc-f14-11-private-free-text-two',
    });
    const ownerCookie = await loginUser(OWNER1);
    const res = await analysisRequest(survey.id, ownerCookie, {
      answerFilters: JSON.stringify([{ questionId: single.id, values: [single.options[0].id] }]),
    });

    expect(res.status).toBe(200);
    expect(res.body.summary.responseCount).toBe(2);

    const keys = collectKeys(res.body);
    for (const forbidden of [
      'answers',
      'responseId',
      'respondentId',
      'respondent',
      'userId',
      'email',
      'displayName',
      'textValue',
      'submittedAt',
      'participatedAt',
      'participationId',
      'session',
      'token',
      'passwordHash',
    ]) {
      expect(keys.has(forbidden)).toBe(false);
    }

    const blob = JSON.stringify(res.body);
    for (const secret of [
      'tc-f14-11-private-free-text',
      RESPONDENT1,
      RESPONDENT2,
      'Respondent One',
      'Respondent Two',
      'password',
    ]) {
      expect(blob).not.toContain(secret);
    }
  });
});
