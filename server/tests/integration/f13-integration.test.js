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
  throw new Error('F-13 integration tests require DATABASE_URL to be DATABASE_URL_TEST.');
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

function exportRequest(surveyId, cookie, { raw = false } = {}) {
  const req = request(app).get(`/api/owner/surveys/${surveyId}/export.csv`);
  if (cookie) req.set('Cookie', cookie);
  if (raw) {
    req.buffer(true).parse((res, callback) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(chunks)));
    });
  }
  return req;
}

function parseCsv(text) {
  const records = [];
  let record = [];
  let field = '';
  let inQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      inQuotes = true;
    } else if (char === ',') {
      record.push(field);
      field = '';
    } else if (char === '\r' && text[index + 1] === '\n') {
      record.push(field);
      field = '';
      records.push(record);
      record = [];
      index += 1;
    } else if (char === '\n' || char === '\r') {
      record.push(field);
      field = '';
      records.push(record);
      record = [];
    } else {
      field += char;
    }
  }
  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}

function decodeExport(res) {
  expect(Buffer.isBuffer(res.body)).toBe(true);
  const buffer = res.body;
  expect([buffer[0], buffer[1], buffer[2]]).toEqual([0xef, 0xbb, 0xbf]);
  const text = buffer.toString('utf8').replace(/^\ufeff/, '');
  return { text, rows: parseCsv(text) };
}

async function createCrosscheckSurvey() {
  const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: 'TC-F13-06 cross-check fixture',
      description: 'CSV rows reconciled with DB answers and F-05 summary',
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
          { position: 3, text: 'Rate the session', type: 'rating' },
          { position: 4, text: 'Comments', type: 'free_text' },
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

async function createExtraRespondents(prefix, count) {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
  return Promise.all(
    Array.from({ length: count }, (_, index) =>
      prisma.user.create({
        data: {
          email: `${prefix}-${index + 1}@example.test`,
          displayName: `TC-F13 Respondent ${index + 1}`,
          role: 'respondent',
          passwordHash,
        },
      }),
    ),
  );
}

async function submitFixture(survey, email, { singleIndex, multiIndexes, rating, freeText }) {
  const cookie = await loginUser(email);
  const [single, multi, ratingQ, textQ] = survey.questions;
  const res = await request(app)
    .post(`/api/surveys/${survey.id}/responses`)
    .set('Cookie', cookie)
    .send({
      answers: [
        { questionId: single.id, optionId: single.options[singleIndex].id },
        { questionId: multi.id, optionIds: multiIndexes.map((index) => multi.options[index].id) },
        { questionId: ratingQ.id, ratingValue: rating },
        { questionId: textQ.id, text: freeText },
      ],
    });
  expect(res.status).toBe(201);
  return res;
}

function buildStoredTuple(response, survey) {
  const [single, multi, ratingQ, textQ] = survey.questions;
  const byQuestion = new Map(response.answers.map((answer) => [answer.questionId, answer]));
  const multiLabels = byQuestion
    .get(multi.id)
    .answerOptions.map((entry) => ({ label: entry.option.label, position: entry.option.position }))
    .sort((left, right) => left.position - right.position)
    .map((entry) => entry.label)
    .join('; ');
  return [
    String(response.respondent.id),
    response.respondent.displayName,
    response.respondent.email,
    response.submittedAt.toISOString(),
    byQuestion.get(single.id).option.label,
    String(byQuestion.get(ratingQ.id).ratingValue),
    multiLabels,
    byQuestion.get(textQ.id).textValue ?? '',
  ].join('|');
}

beforeAll(async () => {
  const [database] = await prisma.$queryRaw`
    SELECT oid, datname
    FROM pg_database
    WHERE datname = current_database()
  `;
  if (database.datname !== TEST_DATABASE_NAME) {
    throw new Error('F-13 integration test is connected to a database other than DATABASE_URL_TEST.');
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
    throw new Error('Prisma connection did not adopt the F-13 test database timezone.');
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

describe('F-13 CSV export DB consistency and timestamps', () => {
  it('TC-F13-06: CSV row count equals DB count and F-05 responseCount, per-option counts match summary, values reconcile to stored answers', async () => {
    const survey = await createCrosscheckSurvey();
    const [third, fourth] = await createExtraRespondents('tc-f13-06', 2);
    const fixtures = [
      { email: RESPONDENT1, singleIndex: 0, multiIndexes: [0, 1], rating: 3, freeText: 'alpha comment' },
      { email: RESPONDENT2, singleIndex: 1, multiIndexes: [1, 2], rating: 4, freeText: 'beta comment' },
      { email: third.email, singleIndex: 1, multiIndexes: [2], rating: 5, freeText: 'gamma comment' },
      { email: fourth.email, singleIndex: 0, multiIndexes: [0], rating: 1, freeText: 'delta comment' },
    ];
    for (const fixture of fixtures) {
      await submitFixture(survey, fixture.email, fixture);
    }

    const ownerCookie = await loginUser(OWNER1);
    const [exportRes, summaryRes] = await Promise.all([
      exportRequest(survey.id, ownerCookie, { raw: true }),
      request(app).get(`/api/owner/surveys/${survey.id}/summary`).set('Cookie', ownerCookie),
    ]);
    expect(exportRes.status).toBe(200);
    expect(summaryRes.status).toBe(200);

    const { rows } = decodeExport(exportRes);
    const dataRows = rows.slice(1);
    const dbCount = await prisma.response.count({ where: { surveyId: survey.id } });
    expect(dbCount).toBe(4);
    expect(dataRows).toHaveLength(dbCount);
    const summary = summaryRes.body.summary;
    expect(dataRows).toHaveLength(summary.responseCount);

    const header = rows[0];
    const singleIndex = header.indexOf(survey.questions[0].text);
    const multiIndex = header.indexOf(survey.questions[1].text);
    const ratingIndex = header.indexOf(survey.questions[2].text);

    const singleCounts = new Map();
    const multiCounts = new Map();
    const ratingCounts = new Map();
    for (const row of dataRows) {
      const singleCell = row[singleIndex];
      singleCounts.set(singleCell, (singleCounts.get(singleCell) || 0) + 1);
      for (const label of row[multiIndex].split('; ')) {
        multiCounts.set(label, (multiCounts.get(label) || 0) + 1);
      }
      const ratingCell = Number(row[ratingIndex]);
      ratingCounts.set(ratingCell, (ratingCounts.get(ratingCell) || 0) + 1);
    }

    for (const question of summary.questions) {
      if (question.type === 'single_choice') {
        for (const option of question.options) {
          expect(singleCounts.get(option.label) || 0).toBe(option.count);
        }
      }
      if (question.type === 'multi_select') {
        for (const option of question.options) {
          expect(multiCounts.get(option.label) || 0).toBe(option.count);
        }
      }
      if (question.type === 'rating') {
        for (const value of [1, 2, 3, 4, 5]) {
          expect(ratingCounts.get(value) || 0).toBe(question.distribution[String(value)]);
        }
      }
    }

    const stored = await prisma.response.findMany({
      where: { surveyId: survey.id },
      include: {
        respondent: true,
        answers: { include: { option: true, answerOptions: { include: { option: true } } } },
      },
    });
    expect(stored).toHaveLength(4);
    const expectedTuples = stored.map((response) => buildStoredTuple(response, survey)).sort();
    const actualTuples = dataRows.map((row) => row.join('|')).sort();
    expect(actualTuples).toEqual(expectedTuples);
  });

  it('TC-F13-11: identified submitted_at is ISO UTC within the app clock and anonymous participation UTC date is stable in Asia/Bangkok', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const identifiedSurvey = await prisma.survey.create({
      data: {
        ownerId: owner.id,
        title: 'TC-F13-11 identified clock fixture',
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
                  { position: 1, label: 'Only option' },
                  { position: 2, label: 'Other' },
                ],
              },
            },
          ],
        },
      },
      include: { questions: { include: { options: { orderBy: { position: 'asc' } } } } },
    });

    const respondentCookie = await loginUser(RESPONDENT1);
    const identifiedBefore = Date.now();
    const identifiedSubmit = await request(app)
      .post(`/api/surveys/${identifiedSurvey.id}/responses`)
      .set('Cookie', respondentCookie)
      .send({
        answers: [
          {
            questionId: identifiedSurvey.questions[0].id,
            optionId: identifiedSurvey.questions[0].options[0].id,
          },
        ],
      });
    const identifiedAfter = Date.now();
    expect(identifiedSubmit.status).toBe(201);

    const ownerCookie = await loginUser(OWNER1);
    const exportRes = await exportRequest(identifiedSurvey.id, ownerCookie, { raw: true });
    expect(exportRes.status).toBe(200);
    const { rows } = decodeExport(exportRes);
    expect(rows).toHaveLength(2);
    const submittedAtCell = rows[1][3];
    expect(submittedAtCell).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(submittedAtCell).not.toMatch(/[+-]\d{2}:\d{2}$/);
    const parsedSubmittedAt = Date.parse(submittedAtCell);
    expect(Number.isNaN(parsedSubmittedAt)).toBe(false);
    expect(parsedSubmittedAt).toBeGreaterThanOrEqual(identifiedBefore - 5000);
    expect(parsedSubmittedAt).toBeLessThanOrEqual(identifiedAfter + 5000);
    const storedResponse = await prisma.response.findFirst({
      where: { surveyId: identifiedSurvey.id },
    });
    expect(submittedAtCell).toBe(storedResponse.submittedAt.toISOString());

    const anonymousSurvey = await prisma.survey.create({
      data: {
        ownerId: owner.id,
        title: 'TC-F13-11 anonymous clock fixture',
        status: 'published',
        mode: 'anonymous',
        publishedAt: new Date(),
        questions: {
          create: [
            {
              position: 1,
              text: 'Pick one',
              type: 'single_choice',
              options: {
                create: [
                  { position: 1, label: 'Choice A' },
                  { position: 2, label: 'Choice B' },
                ],
              },
            },
          ],
        },
      },
      include: { questions: { include: { options: { orderBy: { position: 'asc' } } } } },
    });

    const anonymousBefore = Date.now();
    const anonymousSubmit = await request(app)
      .post(`/api/surveys/${anonymousSurvey.id}/responses`)
      .set('Cookie', respondentCookie)
      .send({
        answers: [
          {
            questionId: anonymousSurvey.questions[0].id,
            optionId: anonymousSurvey.questions[0].options[1].id,
          },
        ],
      });
    const anonymousAfter = Date.now();
    expect(anonymousSubmit.status).toBe(201);

    const [participation] = await prisma.$queryRaw`
      SELECT participated_at
      FROM participations
      WHERE survey_id = ${anonymousSurvey.id}
    `;
    expect(participation.participated_at.getTime()).toBeGreaterThanOrEqual(anonymousBefore - 5000);
    expect(participation.participated_at.getTime()).toBeLessThanOrEqual(anonymousAfter + 5000);

    const history = await request(app).get('/api/responses').set('Cookie', respondentCookie);
    expect(history.status).toBe(200);
    const historyRow = history.body.responses.find((row) => row.surveyId === anonymousSurvey.id);
    expect(historyRow).toBeDefined();
    expect(historyRow.participatedOn).toBe(
      new Date(participation.participated_at).toISOString().slice(0, 10),
    );
    const allowedDates = [
      new Date(anonymousBefore).toISOString().slice(0, 10),
      new Date(anonymousAfter).toISOString().slice(0, 10),
    ];
    expect(allowedDates).toContain(historyRow.participatedOn);
  });
});
