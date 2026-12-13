import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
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
  throw new Error('F-14 integration tests require DATABASE_URL to equal DATABASE_URL_TEST.');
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

async function loginOwner() {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: OWNER1, password: SEED_PASSWORD });
  expect(res.status).toBe(200);
  return cookieFrom(res);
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
    throw new Error('Prisma connection did not adopt Asia/Bangkok timezone.');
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

describe('F-14 UTC date boundary invariance and NFR-11 performance benchmark', () => {
  it('TC-F14-02: date range filters include exact UTC boundary days and exclude before/after under Asia/Bangkok DB timezone', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const passwordHash = await bcrypt.hash(SEED_PASSWORD, 4);

    const survey = await prisma.survey.create({
      data: {
        ownerId: owner.id,
        title: 'TC-F14-02 UTC boundaries',
        status: 'published',
        mode: 'identified',
        publishedAt: new Date('2026-11-30T00:00:00.000Z'),
        questions: {
          create: [
            {
              position: 1,
              text: 'Boundary choice',
              type: 'single_choice',
              options: {
                create: [
                  { position: 1, label: 'Inside' },
                  { position: 2, label: 'Outside' },
                ],
              },
            },
          ],
        },
      },
      include: {
        questions: { include: { options: { orderBy: { position: 'asc' } } } },
      },
    });

    const [question] = survey.questions;
    const [insideOpt, outsideOpt] = question.options;

    const instants = [
      { iso: '2026-11-30T23:59:59.999Z', optionId: outsideOpt.id }, // excluded (1 ms before Dec 1 UTC)
      { iso: '2026-12-01T00:00:00.000Z', optionId: insideOpt.id },  // included (start instant)
      { iso: '2026-12-02T17:30:00.000Z', optionId: insideOpt.id },  // included
      { iso: '2026-12-03T23:59:59.999Z', optionId: insideOpt.id },  // included (Dec 4 06:59 Bangkok, still Dec 3 UTC!)
      { iso: '2026-12-04T00:00:00.000Z', optionId: outsideOpt.id }, // excluded (midnight following day UTC)
    ];

    for (let i = 0; i < instants.length; i += 1) {
      const respondent = await prisma.user.create({
        data: {
          email: `tc-f14-02-${i}@example.test`,
          passwordHash,
          displayName: `UTC Boundary User ${i}`,
          role: 'respondent',
        },
      });
      await prisma.response.create({
        data: {
          surveyId: survey.id,
          respondentId: respondent.id,
          submittedAt: new Date(instants[i].iso),
          answers: {
            create: [{ questionId: question.id, optionId: instants[i].optionId }],
          },
        },
      });
    }

    const ownerCookie = await loginOwner();
    const res = await request(app)
      .get(`/api/owner/surveys/${survey.id}/analysis`)
      .query({ from: '2026-12-01', to: '2026-12-03' })
      .set('Cookie', ownerCookie);

    expect(res.status).toBe(200);
    expect(res.body.summary.responseCount).toBe(3);
    expect(res.body.summary.questions[0].options).toEqual([
      { optionId: insideOpt.id, label: 'Inside', count: 3, percent: 100.0 },
      { optionId: outsideOpt.id, label: 'Outside', count: 0, percent: 0.0 },
    ]);
  });

  it(
    'TC-F14-13: NFR-11 benchmark on 500 responses x 10 questions completes 100 warmed unfiltered analysis calls with nearest-rank p95 < 2000 ms',
    async () => {
      const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
      const passwordHash = await bcrypt.hash(SEED_PASSWORD, 4);

      // 10 questions across all 4 supported question types (3 single, 3 multi, 2 rating, 2 free_text)
      const questionSpecs = [
        { position: 1, text: 'Q1 single', type: 'single_choice', opts: ['A1', 'B1', 'C1'] },
        { position: 2, text: 'Q2 single', type: 'single_choice', opts: ['A2', 'B2', 'C2'] },
        { position: 3, text: 'Q3 single', type: 'single_choice', opts: ['A3', 'B3', 'C3'] },
        { position: 4, text: 'Q4 multi', type: 'multi_select', opts: ['M1', 'M2', 'M3'] },
        { position: 5, text: 'Q5 multi', type: 'multi_select', opts: ['M4', 'M5', 'M6'] },
        { position: 6, text: 'Q6 multi', type: 'multi_select', opts: ['M7', 'M8', 'M9'] },
        { position: 7, text: 'Q7 rating', type: 'rating' },
        { position: 8, text: 'Q8 rating', type: 'rating' },
        { position: 9, text: 'Q9 text', type: 'free_text' },
        { position: 10, text: 'Q10 text', type: 'free_text' },
      ];

      const survey = await prisma.survey.create({
        data: {
          ownerId: owner.id,
          title: 'TC-F14-13 NFR-11 500x10 benchmark',
          status: 'published',
          mode: 'identified',
          publishedAt: new Date('2026-12-01T00:00:00.000Z'),
          questions: {
            create: questionSpecs.map((q) => ({
              position: q.position,
              text: q.text,
              type: q.type,
              minSelections: q.type === 'multi_select' ? 1 : null,
              maxSelections: q.type === 'multi_select' ? 3 : null,
              options: q.opts
                ? { create: q.opts.map((label, idx) => ({ position: idx + 1, label })) }
                : undefined,
            })),
          },
        },
        include: {
          questions: {
            orderBy: { position: 'asc' },
            include: { options: { orderBy: { position: 'asc' } } },
          },
        },
      });

      // Bulk-create 500 respondents + 500 responses + 5,000 answers (fixture setup excluded from timing)
      const userEmails = Array.from({ length: 500 }, (_, i) => `perf-${i + 1}@example.test`);
      await prisma.user.createMany({
        data: userEmails.map((email, i) => ({
          email,
          passwordHash,
          displayName: `Perf Respondent ${i + 1}`,
          role: 'respondent',
        })),
      });
      const users = await prisma.user.findMany({
        where: { email: { in: userEmails } },
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      expect(users).toHaveLength(500);

      const baseMs = Date.parse('2026-12-05T00:00:00.000Z');
      await prisma.response.createMany({
        data: users.map((u, i) => ({
          surveyId: survey.id,
          respondentId: u.id,
          submittedAt: new Date(baseMs + i * 1000),
        })),
      });
      const responses = await prisma.response.findMany({
        where: { surveyId: survey.id },
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      expect(responses).toHaveLength(500);

      const answerRows = [];
      for (let rIdx = 0; rIdx < responses.length; rIdx += 1) {
        const responseId = responses[rIdx].id;
        for (const q of survey.questions) {
          if (q.type === 'single_choice') {
            answerRows.push({
              responseId,
              questionId: q.id,
              optionId: q.options[rIdx % q.options.length].id,
              ratingValue: null,
              textValue: null,
            });
          } else if (q.type === 'multi_select') {
            answerRows.push({
              responseId,
              questionId: q.id,
              optionId: q.options[rIdx % q.options.length].id,
              ratingValue: null,
              textValue: null,
            });
          } else if (q.type === 'rating') {
            answerRows.push({
              responseId,
              questionId: q.id,
              optionId: null,
              ratingValue: (rIdx % 5) + 1,
              textValue: null,
            });
          } else {
            answerRows.push({
              responseId,
              questionId: q.id,
              optionId: null,
              ratingValue: null,
              textValue: `Feedback note ${rIdx + 1}`,
            });
          }
        }
      }
      await prisma.answer.createMany({ data: answerRows });

      const multiQuestionIds = survey.questions
        .filter((q) => q.type === 'multi_select')
        .map((q) => q.id);
      const multiByQuestionId = new Map(
        survey.questions.filter((q) => q.type === 'multi_select').map((q) => [q.id, q]),
      );
      const persistedMultiAnswers = await prisma.answer.findMany({
        where: {
          responseId: { in: responses.map((r) => r.id) },
          questionId: { in: multiQuestionIds },
        },
        select: { id: true, responseId: true, questionId: true },
      });

      const answerOptionRows = [];
      for (let i = 0; i < persistedMultiAnswers.length; i += 1) {
        const ans = persistedMultiAnswers[i];
        const q = multiByQuestionId.get(ans.questionId);
        answerOptionRows.push({
          answerId: ans.id,
          responseId: ans.responseId,
          optionId: q.options[i % q.options.length].id,
        });
        answerOptionRows.push({
          answerId: ans.id,
          responseId: ans.responseId,
          optionId: q.options[(i + 1) % q.options.length].id,
        });
      }
      await prisma.answerOption.createMany({ data: answerOptionRows });

      const ownerCookie = await loginOwner();
      const endpoint = `/api/owner/surveys/${survey.id}/analysis`;

      // Warm up 10 calls
      for (let w = 0; w < 10; w += 1) {
        const warmRes = await request(app).get(endpoint).set('Cookie', ownerCookie);
        expect(warmRes.status).toBe(200);
        expect(warmRes.body.summary.responseCount).toBe(500);
        expect(warmRes.body.summary.questions).toHaveLength(10);
      }

      // Time 100 unfiltered calls
      const durationsMs = [];
      for (let run = 0; run < 100; run += 1) {
        const start = performance.now();
        const res = await request(app).get(endpoint).set('Cookie', ownerCookie);
        const elapsed = performance.now() - start;
        expect(res.status).toBe(200);
        expect(res.body.summary.responseCount).toBe(500);
        durationsMs.push(elapsed);
      }

      const sorted = [...durationsMs].sort((a, b) => a - b);
      const p50 = sorted[Math.ceil(0.5 * sorted.length) - 1];
      const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
      const max = sorted[sorted.length - 1];
      console.info(
        `[NFR-11] 500x10 analysis (100 calls): p50=${p50.toFixed(2)}ms, p95=${p95.toFixed(2)}ms, max=${max.toFixed(2)}ms`,
      );

      expect(p95).toBeLessThan(2000);
    },
    60000,
  );
});
