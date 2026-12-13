import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const RESPONDENT1 = 'respondent1@example.test';
const RESPONDENT2 = 'respondent2@example.test';
const TEST_DATABASE_URL = process.env.DATABASE_URL_TEST;
const TEST_DATABASE_NAME = TEST_DATABASE_URL
  ? decodeURIComponent(new URL(TEST_DATABASE_URL).pathname.slice(1))
  : '';

if (!TEST_DATABASE_URL || process.env.DATABASE_URL !== TEST_DATABASE_URL || !TEST_DATABASE_NAME) {
  throw new Error('F-10 integration tests require DATABASE_URL to be DATABASE_URL_TEST.');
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

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return cookieFrom(res);
}

async function createThirdRespondent() {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
  return prisma.user.create({
    data: {
      email: 'f10-crosscheck-respondent3@example.test',
      displayName: 'F-10 Crosscheck Three',
      role: 'respondent',
      passwordHash,
    },
  });
}

async function createCrosscheckSurvey() {
  const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: 'F-10 F-05 cross-check fixture',
      description: 'Single-choice and multi-select raw data compared with F-05 counts',
      status: 'published',
      mode: 'identified',
      publishedAt: new Date(),
      questions: {
        create: [
          {
            position: 1,
            text: 'Choose one option',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'A' },
                { position: 2, label: 'B' },
                { position: 3, label: 'C' },
              ],
            },
          },
          {
            position: 2,
            text: 'Choose multiple options',
            type: 'multi_select',
            minSelections: 1,
            maxSelections: 3,
            options: {
              create: [
                { position: 1, label: 'A' },
                { position: 2, label: 'B' },
                { position: 3, label: 'C' },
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

async function submitFixtureResponse(survey, email, singleIndex, multiIndexes) {
  const cookie = await loginUser(email);
  const [single, multi] = survey.questions;
  return request(app)
    .post(`/api/surveys/${survey.id}/responses`)
    .set('Cookie', cookie)
    .send({
      answers: [
        { questionId: single.id, optionId: single.options[singleIndex].id },
        { questionId: multi.id, optionIds: multiIndexes.map((index) => multi.options[index].id) },
      ],
    });
}

function rawRequest(surveyId, cookie) {
  return request(app).get(`/api/owner/surveys/${surveyId}/responses`).set('Cookie', cookie);
}

beforeAll(async () => {
  const [database] = await prisma.$queryRaw`
    SELECT oid, datname
    FROM pg_database
    WHERE datname = current_database()
  `;
  if (database.datname !== TEST_DATABASE_NAME) {
    throw new Error('F-10 integration test is connected to a database other than DATABASE_URL_TEST.');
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
    throw new Error('Prisma connection did not adopt the F-10 test database timezone.');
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

describe('F-10 raw-response DB consistency and timestamps', () => {
  it('TC-F10-12: per-option raw counts match F-05 summary counts without multi-select join overcounting', async () => {
    const survey = await createCrosscheckSurvey();
    const third = await createThirdRespondent();
    const submissions = [
      [RESPONDENT1, 0, [0, 1]],
      [RESPONDENT2, 0, [1, 2]],
      [third.email, 1, [0]],
    ];
    for (const [email, singleIndex, multiIndexes] of submissions) {
      const submitted = await submitFixtureResponse(survey, email, singleIndex, multiIndexes);
      expect(submitted.status).toBe(201);
    }
    const ownerCookie = await loginUser(OWNER1);

    const [raw, summary] = await Promise.all([
      rawRequest(survey.id, ownerCookie),
      request(app).get(`/api/owner/surveys/${survey.id}/summary`).set('Cookie', ownerCookie),
    ]);

    expect(raw.status).toBe(200);
    expect(summary.status).toBe(200);
    expect(raw.body.total).toBe(3);
    expect(raw.body.total).toBe(summary.body.summary.responseCount);

    const rawCounts = new Map();
    for (const response of raw.body.responses) {
      for (const answer of response.answers) {
        const optionIds =
          answer.type === 'multi_select' ? answer.optionIds : [answer.optionId];
        for (const optionId of optionIds) {
          rawCounts.set(optionId, (rawCounts.get(optionId) || 0) + 1);
        }
      }
    }
    for (const question of summary.body.summary.questions) {
      for (const option of question.options) {
        expect(rawCounts.get(option.optionId) || 0).toBe(option.count);
      }
    }
  });

  it('TC-F10-15: closed survey raw counts across pages match F-05 response and per-option counts', async () => {
    const survey = await createCrosscheckSurvey();
    const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
    const respondents = await Promise.all(
      Array.from({ length: 21 }, (_, index) =>
        prisma.user.create({
          data: {
            email: `f10-paged-respondent-${index + 1}@example.test`,
            displayName: `F-10 Paged Respondent ${index + 1}`,
            role: 'respondent',
            passwordHash,
          },
        }),
      ),
    );

    for (let index = 0; index < respondents.length; index += 1) {
      const multiIndexes = index % 2 === 0 ? [0, 1] : [1, 2];
      const submitted = await submitFixtureResponse(
        survey,
        respondents[index].email,
        index % 3,
        multiIndexes,
      );
      expect(submitted.status).toBe(201);
    }

    await prisma.survey.update({
      where: { id: survey.id },
      data: { status: 'closed', closedAt: new Date() },
    });
    const ownerCookie = await loginUser(OWNER1);
    const getPage = (page) =>
      request(app)
        .get(`/api/owner/surveys/${survey.id}/responses`)
        .query({ page, limit: 20 })
        .set('Cookie', ownerCookie);
    const [firstPage, secondPage, summary] = await Promise.all([
      getPage(1),
      getPage(2),
      request(app).get(`/api/owner/surveys/${survey.id}/summary`).set('Cookie', ownerCookie),
    ]);

    expect(firstPage.status).toBe(200);
    expect(secondPage.status).toBe(200);
    expect(summary.status).toBe(200);
    expect(firstPage.body).toMatchObject({ page: 1, limit: 20, total: 21 });
    expect(secondPage.body).toMatchObject({ page: 2, limit: 20, total: 21 });
    expect(firstPage.body.responses).toHaveLength(20);
    expect(secondPage.body.responses).toHaveLength(1);
    const rawResponses = [...firstPage.body.responses, ...secondPage.body.responses];
    expect(rawResponses).toHaveLength(summary.body.summary.responseCount);

    const rawCounts = new Map();
    for (const response of rawResponses) {
      for (const answer of response.answers) {
        const optionIds =
          answer.type === 'multi_select' ? answer.optionIds : [answer.optionId];
        for (const optionId of optionIds) {
          rawCounts.set(optionId, (rawCounts.get(optionId) || 0) + 1);
        }
      }
    }
    for (const question of summary.body.summary.questions) {
      for (const option of question.options) {
        expect(rawCounts.get(option.optionId) || 0).toBe(option.count);
      }
    }
  });

  it('TC-F10-01 (time-zone regression): submittedAt remains within five seconds of the app clock in a non-UTC DB zone', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const respondent = await prisma.user.findUnique({ where: { email: RESPONDENT1 } });
    const survey = await prisma.survey.create({
      data: {
        ownerId: owner.id,
        title: 'F-10 timezone fixture',
        status: 'published',
        mode: 'identified',
        publishedAt: new Date(),
        questions: {
          create: [
            {
              position: 1,
              text: 'Choose one',
              type: 'single_choice',
              options: { create: [{ position: 1, label: 'Only option' }, { position: 2, label: 'Other' }] },
            },
          ],
        },
      },
      include: { questions: { include: { options: { orderBy: { position: 'asc' } } } } },
    });
    const cookie = await loginUser(RESPONDENT1);
    const before = Date.now();
    const submission = await request(app)
      .post(`/api/surveys/${survey.id}/responses`)
      .set('Cookie', cookie)
      .send({
        answers: [
          { questionId: survey.questions[0].id, optionId: survey.questions[0].options[0].id },
        ],
      });
    const after = Date.now();
    expect(submission.status).toBe(201);

    const ownerCookie = await loginUser(OWNER1);
    const raw = await rawRequest(survey.id, ownerCookie);
    expect(raw.status).toBe(200);
    const rawRow = raw.body.responses[0];
    expect(rawRow.respondent).toMatchObject({
      id: respondent.id,
      displayName: respondent.displayName,
      email: respondent.email,
    });
    const submittedAt = Date.parse(rawRow.submittedAt);
    expect(Number.isNaN(submittedAt)).toBe(false);
    expect(submittedAt).toBeGreaterThanOrEqual(before - 5000);
    expect(submittedAt).toBeLessThanOrEqual(after + 5000);
  });
});
