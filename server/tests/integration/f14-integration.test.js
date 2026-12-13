import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const TEST_DATABASE_URL = process.env.DATABASE_URL_TEST;
const TEST_DATABASE_NAME = TEST_DATABASE_URL
  ? decodeURIComponent(new URL(TEST_DATABASE_URL).pathname.slice(1))
  : '';

if (!TEST_DATABASE_URL || process.env.DATABASE_URL !== TEST_DATABASE_URL || !TEST_DATABASE_NAME) {
  throw new Error('F-14 integration tests require DATABASE_URL to be DATABASE_URL_TEST.');
}

let originalDatabaseTimezone;

function quoteIdentifier(identifier) {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function quoteLiteral(value) {
  return `'${value.replace(/'/g, "''")}'`;
}

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: SEED_PASSWORD });
  expect(res.status).toBe(200);
  return cookieFrom(res);
}

async function findOwner(email = OWNER1) {
  const owner = await prisma.user.findUnique({ where: { email } });
  if (!owner) throw new Error(`Seed owner not found: ${email}`);
  return owner;
}

async function createSurvey({ title, status = 'published', mode = 'identified', questions }) {
  const owner = await findOwner();
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'F-14 integration fixture',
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

async function createRespondents(count, prefix) {
  const emails = Array.from({ length: count }, (_, index) => `${prefix}-${index + 1}@example.test`);
  await prisma.user.createMany({
    data: emails.map((email, index) => ({
      email,
      displayName: `F-14 ${prefix} ${index + 1}`,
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

async function createIdentifiedResponse(
  survey,
  { email, submittedAt, singleIndex = 0, multiIndexes = [0], rating = 3, freeText = 'comment' },
) {
  const respondent = await prisma.user.findUnique({ where: { email } });
  if (!respondent) throw new Error(`Fixture respondent not found: ${email}`);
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

function getAnalysis(surveyId, cookie, query) {
  const req = request(app).get(`/api/owner/surveys/${surveyId}/analysis`);
  if (query) req.query(query);
  if (cookie) req.set('Cookie', cookie);
  return req;
}

function normalizedSummary(body) {
  const copy = JSON.parse(JSON.stringify(body.summary));
  delete copy.generatedAt;
  return copy;
}

beforeAll(async () => {
  const [database] = await prisma.$queryRaw`
    SELECT oid, datname
    FROM pg_database
    WHERE datname = current_database()
  `;
  if (database.datname !== TEST_DATABASE_NAME) {
    throw new Error('F-14 integration test is connected to a database other than DATABASE_URL_TEST.');
  }
  const [databaseSettings] = await prisma.$queryRaw`
    SELECT setconfig
    FROM pg_db_role_setting
    WHERE setdatabase = ${database.oid}
      AND setrole = 0
  `;
  const timezoneSetting = (databaseSettings?.setconfig || []).find((setting) =>
    setting.toLowerCase().startsWith('timezone='),
  );
  originalDatabaseTimezone = timezoneSetting
    ? timezoneSetting.slice(timezoneSetting.indexOf('=') + 1)
    : null;

  await prisma.$executeRawUnsafe(
    `ALTER DATABASE ${quoteIdentifier(TEST_DATABASE_NAME)} SET timezone TO 'Asia/Bangkok'`,
  );
  await prisma.$disconnect();
  await prisma.$connect();

  const [connectionTimezone] = await prisma.$queryRaw`SHOW TIME ZONE`;
  if (Object.values(connectionTimezone)[0] !== 'Asia/Bangkok') {
    throw new Error('Prisma connection did not adopt the F-14 test database timezone.');
  }
});

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  if (originalDatabaseTimezone !== undefined) {
    const database = quoteIdentifier(TEST_DATABASE_NAME);
    if (originalDatabaseTimezone === null) {
      await prisma.$executeRawUnsafe(`ALTER DATABASE ${database} RESET timezone`);
    } else {
      await prisma.$executeRawUnsafe(
        `ALTER DATABASE ${database} SET timezone TO ${quoteLiteral(originalDatabaseTimezone)}`,
      );
    }
    await prisma.$disconnect();
    await prisma.$connect();
  }
  await prisma.$disconnect();
});

describe('F-14 analysis integration and NFR-11 performance', () => {
  it('TC-F14-01: unfiltered analysis returns the same F-05 aggregate shape, counts, distributions, percentages, averages and response count for the same fixture', async () => {
    const survey = await createSurvey({ title: 'TC-F14-01 F-05 consistency', questions: allTypeQuestions() });
    await createRespondents(3, 'f14-01');
    const rows = [
      { email: 'f14-01-1@example.test', singleIndex: 0, multiIndexes: [0, 1], rating: 3, freeText: 'one' },
      { email: 'f14-01-2@example.test', singleIndex: 0, multiIndexes: [1], rating: 4, freeText: 'two' },
      { email: 'f14-01-3@example.test', singleIndex: 1, multiIndexes: [2], rating: 5, freeText: 'three' },
    ];
    for (const [index, row] of rows.entries()) {
      await createIdentifiedResponse(survey, {
        ...row,
        submittedAt: new Date(`2026-12-0${index + 1}T10:00:00.000Z`),
      });
    }
    const ownerCookie = await loginUser(OWNER1);

    const [analysis, summary] = await Promise.all([
      getAnalysis(survey.id, ownerCookie),
      request(app).get(`/api/owner/surveys/${survey.id}/summary`).set('Cookie', ownerCookie),
    ]);

    expect(analysis.status).toBe(200);
    expect(summary.status).toBe(200);
    expect(analysis.headers['cache-control']).toContain('no-store');
    expect(analysis.body.summary.surveyId).toBe(survey.id);
    expect(analysis.body.summary.responseCount).toBe(3);
    expect(normalizedSummary(analysis.body)).toEqual(normalizedSummary(summary.body));
  });

  it('TC-F14-02: inclusive UTC date boundaries include both edge days, exclude outside records and stay stable with the DB timezone set to Asia/Bangkok', async () => {
    const survey = await createSurvey({
      title: 'TC-F14-02 UTC boundaries',
      questions: [
        {
          position: 1,
          text: 'Pick one',
          type: 'single_choice',
          options: {
            create: [
              { position: 1, label: 'A' },
              { position: 2, label: 'B' },
            ],
          },
        },
      ],
    });
    const respondents = await createRespondents(6, 'f14-02');
    const fixtures = [
      ['2026-11-30T16:59:59.999Z', 0],
      ['2026-11-30T23:59:59.999Z', 0],
      ['2026-12-01T00:00:00.000Z', 0],
      ['2026-12-02T12:00:00.000Z', 1],
      ['2026-12-03T23:59:59.999Z', 0],
      ['2026-12-04T00:00:00.000Z', 1],
    ];
    for (const [index, [submittedAt, optionIndex]] of fixtures.entries()) {
      const response = await prisma.response.create({
        data: {
          surveyId: survey.id,
          respondentId: respondents[index].id,
          submittedAt: new Date(submittedAt),
        },
      });
      await prisma.answer.create({
        data: {
          responseId: response.id,
          questionId: survey.questions[0].id,
          optionId: survey.questions[0].options[optionIndex].id,
        },
      });
    }
    const ownerCookie = await loginUser(OWNER1);

    const res = await getAnalysis(survey.id, ownerCookie, { from: '2026-12-01', to: '2026-12-03' });
    expect(res.status).toBe(200);
    expect(res.body.summary.responseCount).toBe(3);

    const question = res.body.summary.questions.find(
      (entry) => entry.questionId === survey.questions[0].id,
    );
    expect(question.options.map((option) => option.count)).toEqual([2, 1]);

    const [connectionTimezone] = await prisma.$queryRaw`SHOW TIME ZONE`;
    expect(Object.values(connectionTimezone)[0]).toBe('Asia/Bangkok');
  });

  it(
    'TC-F14-13: the NFR-11 local 500-response x 10-question fixture has a nearest-rank p95 below 2,000 ms over 100 warmed unfiltered analysis calls',
    async () => {
      const survey = await createSurvey({
        title: 'TC-F14-13 NFR-11 performance',
        questions: [
          ...Array.from({ length: 5 }, (_, index) => ({
            position: index + 1,
            text: `Single choice ${index + 1}`,
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'A' },
                { position: 2, label: 'B' },
                { position: 3, label: 'C' },
              ],
            },
          })),
          ...Array.from({ length: 3 }, (_, index) => ({
            position: index + 6,
            text: `Rating ${index + 1}`,
            type: 'rating',
          })),
          ...Array.from({ length: 2 }, (_, index) => ({
            position: index + 9,
            text: `Free text ${index + 1}`,
            type: 'free_text',
          })),
        ],
      });
      const respondents = await createRespondents(500, 'f14-13');
      await prisma.response.createMany({
        data: respondents.map((respondent, index) => ({
          surveyId: survey.id,
          respondentId: respondent.id,
          submittedAt: new Date(Date.UTC(2026, 11, 1, 0, 0, 0, index)),
        })),
      });
      const responses = await prisma.response.findMany({
        where: { surveyId: survey.id },
        select: { id: true, respondentId: true },
        orderBy: { id: 'asc' },
      });
      expect(responses).toHaveLength(500);

      const answerRows = [];
      for (const [index, response] of responses.entries()) {
        const [single1, single2, single3, single4, single5, rating1, rating2, rating3, text1, text2] =
          survey.questions;
        answerRows.push(
          { responseId: response.id, questionId: single1.id, optionId: single1.options[index % 3].id },
          { responseId: response.id, questionId: single2.id, optionId: single2.options[(index + 1) % 3].id },
          { responseId: response.id, questionId: single3.id, optionId: single3.options[(index + 2) % 3].id },
          { responseId: response.id, questionId: single4.id, optionId: single4.options[index % 3].id },
          { responseId: response.id, questionId: single5.id, optionId: single5.options[(index + 1) % 3].id },
          { responseId: response.id, questionId: rating1.id, ratingValue: (index % 5) + 1 },
          { responseId: response.id, questionId: rating2.id, ratingValue: ((index + 1) % 5) + 1 },
          { responseId: response.id, questionId: rating3.id, ratingValue: ((index + 2) % 5) + 1 },
          { responseId: response.id, questionId: text1.id, textValue: `comment ${index}` },
          { responseId: response.id, questionId: text2.id, textValue: `note ${index}` },
        );
      }
      await prisma.answer.createMany({ data: answerRows });
      expect(
        await prisma.answer.count({
          where: { response: { is: { surveyId: survey.id } } },
        }),
      ).toBe(5000);

      const ownerCookie = await loginUser(OWNER1);

      for (let index = 0; index < 10; index += 1) {
        const res = await getAnalysis(survey.id, ownerCookie);
        expect(res.status).toBe(200);
        expect(res.body.summary.responseCount).toBe(500);
      }

      const durations = [];
      for (let index = 0; index < 100; index += 1) {
        const startedAt = performance.now();
        const res = await getAnalysis(survey.id, ownerCookie);
        durations.push(performance.now() - startedAt);
        expect(res.status).toBe(200);
      }

      durations.sort((left, right) => left - right);
      const nearestRankIndex = Math.ceil(0.95 * durations.length) - 1;
      const p95 = durations[nearestRankIndex];
      expect(durations).toHaveLength(100);
      expect(p95).toBeLessThan(2000);
    },
    180000,
  );
});
