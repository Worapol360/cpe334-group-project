import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const RESPONDENT1 = 'respondent1@example.test';
const RESPONDENT2 = 'respondent2@example.test';
const RESPONDENT3 = 'respondent3@example.test';

const FORBIDDEN_KEYS = [
  'respondentId',
  'email',
  'displayName',
  'responseId',
  'answers',
  'userId',
];

const FREE_TEXT_BODY = {
  title: 'F-07 Free Text Survey',
  description: 'free_text definition fixture',
  questions: [{ text: 'What should we improve?', type: 'free_text' }],
};

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return cookieFrom(res);
}

function multiSelectBody({
  optionLabels = ['Git', 'Testing', 'CI/CD'],
  minSelections,
  maxSelections,
  title = 'F-07 Multi Select Survey',
} = {}) {
  const question = {
    text: 'Which topics did you like?',
    type: 'multi_select',
    options: optionLabels,
  };
  if (minSelections !== undefined) question.minSelections = minSelections;
  if (maxSelections !== undefined) question.maxSelections = maxSelections;
  return {
    title,
    description: 'multi_select definition fixture',
    questions: [question],
  };
}

async function createSurvey(cookie, body) {
  const res = await request(app).post('/api/owner/surveys').set('Cookie', cookie).send(body);
  expect(res.status, `POST /api/owner/surveys must accept the F-07 definition (${body.questions.map((q) => q.type).join(', ')})`).toBe(201);
  expect(res.body.survey).toBeDefined();
  return res.body.survey;
}

async function publishSurvey(cookie, surveyId) {
  const res = await request(app)
    .post(`/api/owner/surveys/${surveyId}/publish`)
    .set('Cookie', cookie);
  expect(res.status).toBe(200);
  return res.body.survey;
}

function getSurveyDetail(surveyId, cookie) {
  const req = request(app).get(`/api/surveys/${surveyId}`);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

async function submitAnswers(cookie, surveyId, answers) {
  return request(app)
    .post(`/api/surveys/${surveyId}/responses`)
    .set('Cookie', cookie)
    .send({ answers });
}

function getSummary(surveyId, cookie) {
  const req = request(app).get(`/api/owner/surveys/${surveyId}/summary`);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

// Stored multi_select selections live in the answer_options join table
// (feature-specs.md F-07, "Data model changes").
async function storedOptionIds(responseId) {
  const rows = await prisma.$queryRaw`
    SELECT option_id FROM answer_options WHERE response_id = ${responseId} ORDER BY option_id
  `;
  return rows.map((row) => row.option_id);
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

async function createThirdRespondent() {
  const existing = await prisma.user.findUnique({ where: { email: RESPONDENT3 } });
  if (existing) return existing;
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
  return prisma.user.create({
    data: {
      email: RESPONDENT3,
      displayName: 'Respondent Three',
      role: 'respondent',
      passwordHash,
    },
  });
}

const SUMMARY_FREE_TEXTS = ['Lab was useful', 'More worked examples', 'Needs more lab time'];

async function storeSummaryFixture() {
  const ownerCookie = await loginUser(OWNER1);
  const survey = await createSurvey(ownerCookie, {
    title: 'F-07 Summary Fixture',
    description: 'free_text + multi_select summary fixture',
    questions: [
      { text: 'What should we improve?', type: 'free_text' },
      {
        text: 'Which topics did you like?',
        type: 'multi_select',
        options: ['Git', 'Testing', 'CI/CD'],
        minSelections: 1,
        maxSelections: 3,
      },
    ],
  });
  await publishSurvey(ownerCookie, survey.id);

  const fresh = await prisma.survey.findUnique({
    where: { id: survey.id },
    include: {
      questions: { orderBy: { position: 'asc' }, include: { options: { orderBy: { position: 'asc' } } } },
    },
  });
  const freeTextQuestion = fresh.questions.find((q) => q.type === 'free_text');
  const multiQuestion = fresh.questions.find((q) => q.type === 'multi_select');
  const git = multiQuestion.options.find((o) => o.label === 'Git');
  const testing = multiQuestion.options.find((o) => o.label === 'Testing');

  const submissions = [
    { email: RESPONDENT1, text: SUMMARY_FREE_TEXTS[0], optionIds: [git.id] },
    { email: RESPONDENT2, text: SUMMARY_FREE_TEXTS[1], optionIds: [git.id] },
    { email: RESPONDENT3, text: SUMMARY_FREE_TEXTS[2], optionIds: [testing.id] },
  ];
  await createThirdRespondent();
  for (const submission of submissions) {
    const cookie = await loginUser(submission.email);
    const res = await submitAnswers(cookie, fresh.id, [
      { questionId: freeTextQuestion.id, text: submission.text },
      { questionId: multiQuestion.id, optionIds: submission.optionIds },
    ]);
    expect(res.status).toBe(201);
  }

  return fresh;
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

describe('F-07 Additional Question Types API Tests', () => {
  it('TC-F07-01: owner creates a survey with one free_text question -> 201, type stored and no options', async () => {
    const cookie = await loginUser(OWNER1);

    const res = await request(app)
      .post('/api/owner/surveys')
      .set('Cookie', cookie)
      .send(FREE_TEXT_BODY);

    expect(res.status).toBe(201);
    expect(res.body.survey.status).toBe('draft');
    expect(res.body.survey.questions).toHaveLength(1);
    expect(res.body.survey.questions[0].type).toBe('free_text');
    expect(res.body.survey.questions[0].options).toEqual([]);

    const dbQuestion = await prisma.question.findUnique({
      where: { id: res.body.survey.questions[0].id },
      include: { options: true },
    });
    expect(dbQuestion).not.toBeNull();
    expect(dbQuestion.type).toBe('free_text');
    expect(dbQuestion.options).toHaveLength(0);
  });

  it('TC-F07-02 (API part): multi_select with 1, 2, 10 and 11 options -> 422, 201, 201, 422 with no rows stored for the rejects', async () => {
    const cookie = await loginUser(OWNER1);
    const initialSurveys = await prisma.survey.count();

    const labels = (count) => Array.from({ length: count }, (_, i) => `Topic ${i + 1}`);

    const one = await request(app)
      .post('/api/owner/surveys')
      .set('Cookie', cookie)
      .send(multiSelectBody({ optionLabels: labels(1) }));
    expect(one.status).toBe(422);
    expect(one.body.error?.code).toBe('VALIDATION_ERROR');
    expect(await prisma.survey.count()).toBe(initialSurveys);

    const two = await request(app)
      .post('/api/owner/surveys')
      .set('Cookie', cookie)
      .send(multiSelectBody({ optionLabels: labels(2) }));
    expect(two.status).toBe(201);
    expect(two.body.survey.questions[0].type).toBe('multi_select');
    expect(two.body.survey.questions[0].options).toHaveLength(2);

    const ten = await request(app)
      .post('/api/owner/surveys')
      .set('Cookie', cookie)
      .send(multiSelectBody({ optionLabels: labels(10) }));
    expect(ten.status).toBe(201);
    expect(ten.body.survey.questions[0].options).toHaveLength(10);

    const eleven = await request(app)
      .post('/api/owner/surveys')
      .set('Cookie', cookie)
      .send(multiSelectBody({ optionLabels: labels(11) }));
    expect(eleven.status).toBe(422);
    expect(eleven.body.error?.code).toBe('VALIDATION_ERROR');
    expect(await prisma.survey.count()).toBe(initialSurveys + 2);
  });

  it('TC-F07-03: respondent submits "  hello  " to a published free_text question -> 201 and the stored value is trimmed to "hello"', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey(ownerCookie, FREE_TEXT_BODY);
    await publishSurvey(ownerCookie, survey.id);

    const detail = await getSurveyDetail(survey.id, await loginUser(RESPONDENT1));
    expect(detail.status).toBe(200);
    const question = detail.body.survey.questions[0];

    const respondentCookie = await loginUser(RESPONDENT1);
    const res = await submitAnswers(respondentCookie, survey.id, [
      { questionId: question.id, text: '  hello  ' },
    ]);

    expect(res.status).toBe(201);
    const responseId = res.body.response.id;

    const answerRow = await prisma.answer.findFirst({
      where: { responseId, questionId: question.id },
    });
    expect(answerRow).not.toBeNull();

    const ownDetail = await request(app)
      .get(`/api/responses/${responseId}`)
      .set('Cookie', respondentCookie);
    expect(ownDetail.status).toBe(200);
    expect(ownDetail.body.response.answers).toContainEqual(
      expect.objectContaining({ questionId: question.id, text: 'hello' }),
    );
  });

  it('TC-F07-04: empty, whitespace-only and 1001-char free_text answers -> 422 naming the question with zero rows stored', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey(ownerCookie, FREE_TEXT_BODY);
    await publishSurvey(ownerCookie, survey.id);
    const question = survey.questions[0];
    const respondentCookie = await loginUser(RESPONDENT1);

    for (const text of ['', '   ', 'x'.repeat(1001)]) {
      const res = await submitAnswers(respondentCookie, survey.id, [
        { questionId: question.id, text },
      ]);

      expect(res.status, `text of length ${text.length} must be rejected`).toBe(422);
      expect(res.body.error?.code).toBe('VALIDATION_ERROR');
      const fields = res.body.error?.fields ?? [];
      expect(fields.length).toBeGreaterThan(0);
      const named = fields.some(
        (f) =>
          String(f.field).includes(String(question.id)) ||
          String(f.message).includes(String(question.id)) ||
          String(f.message).includes(question.text),
      );
      expect(named, '422 fields[] must name the free_text question').toBe(true);
    }

    expect(await prisma.response.count({ where: { surveyId: survey.id } })).toBe(0);
    expect(await prisma.answer.count()).toBe(0);
  });

  it('TC-F07-05: multi_select (A,B,C; min 1, max 3) accepts {A} and {A,B,C} -> 201 each with the stored selections matching', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey(
      ownerCookie,
      multiSelectBody({
        title: 'F-07 Selection Bounds Survey',
        optionLabels: ['A', 'B', 'C'],
        minSelections: 1,
        maxSelections: 3,
      }),
    );
    await publishSurvey(ownerCookie, survey.id);
    const question = survey.questions[0];
    const optionA = question.options.find((o) => o.label === 'A');
    const optionB = question.options.find((o) => o.label === 'B');
    const optionC = question.options.find((o) => o.label === 'C');

    const cookie1 = await loginUser(RESPONDENT1);
    const first = await submitAnswers(cookie1, survey.id, [
      { questionId: question.id, optionIds: [optionA.id] },
    ]);
    expect(first.status).toBe(201);
    const firstResponseId = first.body.response.id;
    expect(await storedOptionIds(firstResponseId)).toEqual([optionA.id]);

    const cookie2 = await loginUser(RESPONDENT2);
    const second = await submitAnswers(cookie2, survey.id, [
      { questionId: question.id, optionIds: [optionA.id, optionB.id, optionC.id] },
    ]);
    expect(second.status).toBe(201);
    const secondResponseId = second.body.response.id;
    expect(await storedOptionIds(secondResponseId)).toEqual([
      optionA.id,
      optionB.id,
      optionC.id,
    ]);

    expect(await prisma.response.count({ where: { surveyId: survey.id } })).toBe(2);
  });

  it('TC-F07-06: duplicate option ids, unknown option id, below minSelections and above maxSelections -> 422 with fields[] each and zero rows', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey(
      ownerCookie,
      multiSelectBody({
        title: 'F-07 Selection Rejection Survey',
        optionLabels: ['A', 'B', 'C', 'D'],
        minSelections: 3,
        maxSelections: 3,
      }),
    );
    await publishSurvey(ownerCookie, survey.id);
    const question = survey.questions[0];
    const optionIds = question.options.map((o) => o.id);
    const respondentCookie = await loginUser(RESPONDENT1);

    const cases = [
      { label: 'duplicate option ids', optionIds: [optionIds[0], optionIds[0]] },
      { label: 'unknown option id', optionIds: [999999] },
      { label: 'below minSelections', optionIds: [optionIds[0], optionIds[1]] },
      { label: 'above maxSelections', optionIds },
    ];

    for (const { label, optionIds: selection } of cases) {
      const res = await submitAnswers(respondentCookie, survey.id, [
        { questionId: question.id, optionIds: selection },
      ]);
      expect(res.status, `${label} must be rejected`).toBe(422);
      expect(res.body.error?.code).toBe('VALIDATION_ERROR');
      expect(res.body.error?.fields?.length).toBeGreaterThan(0);
      expect(await prisma.response.count({ where: { surveyId: survey.id } })).toBe(0);
    }
    expect(await prisma.answer.count()).toBe(0);
  });

  it('TC-F07-08 (API part): single_choice with 1 option and rating answers 0, 6, 3.5 and "a" are still rejected exactly as in Sprint 1', async () => {
    const cookie = await loginUser(OWNER1);

    const oneOption = await request(app)
      .post('/api/owner/surveys')
      .set('Cookie', cookie)
      .send({
        title: 'Sprint 1 parity fixture',
        questions: [{ text: 'Pick one', type: 'single_choice', options: ['only option'] }],
      });
    expect(oneOption.status).toBe(422);
    expect(oneOption.body.error?.code).toBe('VALIDATION_ERROR');

    const published = await prisma.survey.findFirst({
      where: { title: 'Course CPE334 Feedback', status: 'published' },
      include: {
        questions: { orderBy: { position: 'asc' }, include: { options: { orderBy: { position: 'asc' } } } },
      },
    });
    const ratingQuestion = published.questions.find((q) => q.type === 'rating');
    const singleQuestion = published.questions.find((q) => q.type === 'single_choice');
    const respondentCookie = await loginUser(RESPONDENT1);

    for (const ratingValue of [0, 6, 3.5, 'a']) {
      const res = await submitAnswers(respondentCookie, published.id, [
        { questionId: singleQuestion.id, optionId: singleQuestion.options[0].id },
        { questionId: ratingQuestion.id, ratingValue },
      ]);
      expect(res.status, `rating ${JSON.stringify(ratingValue)} must be rejected`).toBe(422);
      expect(res.body.error?.code).toBe('VALIDATION_ERROR');
    }
    expect(await prisma.response.count({ where: { surveyId: published.id } })).toBe(0);
  });

  it('TC-F07-09: 3 respondents on multi_select (counts 2/1/0) and free_text (3 answers) -> summary percents 66.7/33.3/0.0, answerCount 3 and no text values', async () => {
    const survey = await storeSummaryFixture();
    const ownerCookie = await loginUser(OWNER1);

    const res = await getSummary(survey.id, ownerCookie);

    expect(res.status).toBe(200);
    const summary = res.body.summary;
    expect(summary.responseCount).toBe(3);

    const multi = summary.questions.find((q) => q.type === 'multi_select');
    expect(multi).toBeDefined();
    const byLabel = Object.fromEntries(multi.options.map((o) => [o.label, o]));
    expect(byLabel.Git.count).toBe(2);
    expect(byLabel.Git.percent).toBe(66.7);
    expect(byLabel.Testing.count).toBe(1);
    expect(byLabel.Testing.percent).toBe(33.3);
    expect(byLabel['CI/CD'].count).toBe(0);
    expect(byLabel['CI/CD'].percent).toBe(0);

    const freeText = summary.questions.find((q) => q.type === 'free_text');
    expect(freeText).toBeDefined();
    expect(freeText.answerCount).toBe(3);

    const serialized = JSON.stringify(res.body);
    for (const phrase of SUMMARY_FREE_TEXTS) {
      expect(serialized, 'summary must not contain free-text answer values').not.toContain(phrase);
    }
  });

  it('TC-F07-10: summary of a survey containing free_text answers -> recursive scan finds no free-text string and no respondent identifiers', async () => {
    const survey = await storeSummaryFixture();
    const ownerCookie = await loginUser(OWNER1);

    const res = await getSummary(survey.id, ownerCookie);

    expect(res.status).toBe(200);
    expect(res.body.summary.responseCount).toBe(3);

    const keys = collectKeys(res.body);
    for (const forbidden of FORBIDDEN_KEYS) {
      expect(keys.has(forbidden)).toBe(false);
    }

    const serialized = JSON.stringify(res.body);
    for (const phrase of SUMMARY_FREE_TEXTS) {
      expect(serialized).not.toContain(phrase);
    }
    for (const respondent of ['respondent1@example.test', 'Respondent One']) {
      expect(serialized).not.toContain(respondent);
    }
  });

  it('TC-F07-11: create body with mode "anonymous" and status "published" carrying a new-type question -> ignored, stored as identified draft', async () => {
    const cookie = await loginUser(OWNER1);
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });

    const res = await request(app)
      .post('/api/owner/surveys')
      .set('Cookie', cookie)
      .send({ ...FREE_TEXT_BODY, mode: 'anonymous', status: 'published', ownerId: owner.id });

    expect(res.status).toBe(201);
    expect(res.body.survey.mode).toBe('identified');
    expect(res.body.survey.status).toBe('draft');
    expect(res.body.survey.ownerId).toBe(owner.id);

    const dbSurvey = await prisma.survey.findUnique({ where: { id: res.body.survey.id } });
    expect(dbSurvey.mode).toBe('identified');
    expect(dbSurvey.status).toBe('draft');
    expect(dbSurvey.publishedAt).toBeNull();
    expect(dbSurvey.ownerId).toBe(owner.id);
  });

  describe('Sprint 1 protection set (single_choice and rating behave exactly as before)', () => {
    it('protects TC-F02-05/TC-F04-06/TC-F04-07/TC-F04-08: single_choice and rating validation and submission are unchanged', async () => {
      const ownerCookie = await loginUser(OWNER1);

      const oneOption = await request(app)
        .post('/api/owner/surveys')
        .set('Cookie', ownerCookie)
        .send({
          title: 'Sprint 1 protection fixture',
          questions: [{ text: 'Pick one', type: 'single_choice', options: ['only option'] }],
        });
      expect(oneOption.status).toBe(422);

      const published = await prisma.survey.findFirst({
        where: { title: 'Course CPE334 Feedback', status: 'published' },
        include: {
          questions: {
            orderBy: { position: 'asc' },
            include: { options: { orderBy: { position: 'asc' } } },
          },
        },
      });
      const singleQuestion = published.questions.find((q) => q.type === 'single_choice');
      const ratingQuestion = published.questions.find((q) => q.type === 'rating');
      const respondentCookie = await loginUser(RESPONDENT1);

      const missingAnswer = await submitAnswers(respondentCookie, published.id, [
        { questionId: singleQuestion.id, optionId: singleQuestion.options[0].id },
      ]);
      expect(missingAnswer.status).toBe(422);
      expect(missingAnswer.body.error?.code).toBe('VALIDATION_ERROR');

      const badRating = await submitAnswers(respondentCookie, published.id, [
        { questionId: singleQuestion.id, optionId: singleQuestion.options[0].id },
        { questionId: ratingQuestion.id, ratingValue: 6 },
      ]);
      expect(badRating.status).toBe(422);

      const valid = await submitAnswers(respondentCookie, published.id, [
        { questionId: singleQuestion.id, optionId: singleQuestion.options[0].id },
        { questionId: ratingQuestion.id, ratingValue: 4 },
      ]);
      expect(valid.status).toBe(201);
      expect(await prisma.response.count({ where: { surveyId: published.id } })).toBe(1);
    });
  });
});
