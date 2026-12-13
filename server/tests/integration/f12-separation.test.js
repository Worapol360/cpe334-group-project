import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const RESPONDENT_EMAIL = 'respondent1@example.test';
const TEST_DATABASE_URL = process.env.DATABASE_URL_TEST;
const TEST_DATABASE_NAME = TEST_DATABASE_URL
  ? decodeURIComponent(new URL(TEST_DATABASE_URL).pathname.slice(1))
  : '';

if (!TEST_DATABASE_URL || process.env.DATABASE_URL !== TEST_DATABASE_URL || !TEST_DATABASE_NAME) {
  throw new Error('F-12 separation tests require DATABASE_URL to be DATABASE_URL_TEST.');
}

let originalDatabaseTimezone;
let survey;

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

async function login(email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: SEED_PASSWORD });
  expect(res.status).toBe(200);
  return cookieFrom(res);
}

async function createPublishedAnonymousSurvey() {
  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: 'TC-F12-10 separation fixture',
      status: 'published',
      mode: 'anonymous',
      publishedAt: new Date('2026-12-01T10:00:00.000Z'),
      questions: {
        create: [
          {
            position: 1,
            text: 'Choose one',
            type: 'single_choice',
            options: { create: [{ position: 1, label: 'Option A' }, { position: 2, label: 'Option B' }] },
          },
        ],
      },
    },
    include: { questions: { include: { options: { orderBy: { position: 'asc' } } } } },
  });
}

async function submitOne(cookie, targetSurvey = survey) {
  return request(app)
    .post(`/api/surveys/${targetSurvey.id}/responses`)
    .set('Cookie', cookie)
    .send({
      answers: [
        {
          questionId: targetSurvey.questions[0].id,
          optionId: targetSurvey.questions[0].options[0].id,
        },
      ],
    });
}

async function anonymousCounts(surveyId) {
  const [participations, responses, answers] = await Promise.all([
    prisma.$queryRaw`SELECT COUNT(*)::int AS count FROM participations WHERE survey_id = ${surveyId}`,
    prisma.$queryRaw`SELECT COUNT(*)::int AS count FROM anonymous_responses WHERE survey_id = ${surveyId}`,
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS count
      FROM anonymous_answers aa
      JOIN anonymous_responses ar ON ar.id = aa.anonymous_response_id
      WHERE ar.survey_id = ${surveyId}
    `,
  ]);
  return [participations[0].count, responses[0].count, answers[0].count];
}

beforeAll(async () => {
  const [database] = await prisma.$queryRaw`
    SELECT oid, datname FROM pg_database WHERE datname = current_database()
  `;
  if (database.datname !== TEST_DATABASE_NAME) {
    throw new Error('F-12 separation tests are connected to a database other than DATABASE_URL_TEST.');
  }
  const [settings] = await prisma.$queryRaw`
    SELECT setconfig
    FROM pg_db_role_setting
    WHERE setdatabase = ${database.oid} AND setrole = 0
  `;
  const timezoneSetting = (settings?.setconfig || []).find((setting) =>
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
    throw new Error('Prisma connection did not adopt the F-12 test database timezone.');
  }
});

beforeEach(async () => {
  await resetAndSeed();
  survey = await createPublishedAnonymousSurvey();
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

describe('F-12 anonymous response separation and transaction boundary', () => {
  it('TC-F12-10: catalog and viewer projection contain no answer-to-user or answer-to-participation link', async () => {
    const ownerCookie = await login(OWNER_EMAIL);
    const respondentCookie = await login(RESPONDENT_EMAIL);
    const submitted = await submitOne(respondentCookie);
    expect(submitted.status).toBe(201);

    const columns = await prisma.$queryRaw`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN (
          'participations', 'anonymous_responses', 'anonymous_answers', 'anonymous_answer_options'
        )
      ORDER BY table_name, ordinal_position
    `;
    const byTable = new Map();
    for (const column of columns) {
      if (!byTable.has(column.table_name)) byTable.set(column.table_name, []);
      byTable.get(column.table_name).push(column.column_name);
    }
    for (const table of ['anonymous_responses', 'anonymous_answers', 'anonymous_answer_options']) {
      expect(byTable.get(table)).toBeDefined();
      expect(byTable.get(table)).not.toContain('respondent_id');
      expect(byTable.get(table)).not.toContain('participation_id');
      expect(byTable.get(table)).not.toContain('participated_at');
      expect(byTable.get(table)).not.toContain('submitted_at');
    }
    expect(byTable.get('anonymous_responses')).not.toContain('response_id');
    expect(byTable.get('participations')).not.toContain('anonymous_response_id');
    expect(byTable.get('participations')).not.toContain('anonymous_answer_id');
    expect(byTable.get('anonymous_responses')).toContain('display_order_key');

    const foreignKeys = await prisma.$queryRaw`
      SELECT source.relname AS source_table, target.relname AS target_table
      FROM pg_constraint constraint_row
      JOIN pg_class source ON source.oid = constraint_row.conrelid
      JOIN pg_class target ON target.oid = constraint_row.confrelid
      JOIN pg_namespace namespace_row ON namespace_row.oid = source.relnamespace
      WHERE constraint_row.contype = 'f'
        AND namespace_row.nspname = 'public'
        AND source.relname IN ('anonymous_responses', 'anonymous_answers', 'anonymous_answer_options')
    `;
    for (const key of foreignKeys) {
      expect(key.target_table).not.toBe('users');
      expect(key.target_table).not.toBe('participations');
    }
    expect(foreignKeys.some((key) => key.source_table === 'anonymous_responses' && key.target_table === 'surveys')).toBe(true);

    const identifiedRelations = await prisma.$queryRaw`
      SELECT constraint_row.conname
      FROM pg_constraint constraint_row
      JOIN pg_class source ON source.oid = constraint_row.conrelid
      JOIN pg_class target ON target.oid = constraint_row.confrelid
      WHERE constraint_row.contype = 'f'
        AND source.relname = 'responses'
        AND target.relname = 'users'
    `;
    expect(identifiedRelations.length).toBeGreaterThan(0);

    const raw = await request(app)
      .get(`/api/owner/surveys/${survey.id}/responses`)
      .set('Cookie', ownerCookie);
    expect(raw.status).toBe(200);
    expect(Object.keys(raw.body.responses[0]).sort()).toEqual(['answers']);
    for (const key of Object.keys(raw.body.responses[0].answers[0])) {
      expect(key).not.toMatch(/respondent|participation|user|email|name|submitted|response.?id/i);
    }

    const identityJoinPath = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS count
      FROM pg_constraint constraint_row
      JOIN pg_class source ON source.oid = constraint_row.conrelid
      JOIN pg_class target ON target.oid = constraint_row.confrelid
      WHERE constraint_row.contype = 'f'
        AND source.relname IN ('anonymous_responses', 'anonymous_answers', 'anonymous_answer_options')
        AND target.relname IN ('users', 'participations')
    `;
    expect(identityJoinPath[0].count).toBe(0);
  });

  it('TC-F12-11: participation UTC date follows the app clock under Asia/Bangkok and a second-write fault rolls back', async () => {
    const respondentCookie = await login(RESPONDENT_EMAIL);
    const appClockBefore = Date.now();
    const submitted = await submitOne(respondentCookie);
    const appClockAfter = Date.now();
    expect(submitted.status).toBe(201);

    const [participation] = await prisma.$queryRaw`
      SELECT participated_at
      FROM participations
      WHERE survey_id = ${survey.id}
    `;
    expect(participation.participated_at.getTime()).toBeGreaterThanOrEqual(appClockBefore - 5000);
    expect(participation.participated_at.getTime()).toBeLessThanOrEqual(appClockAfter + 5000);
    const history = await request(app).get('/api/responses').set('Cookie', respondentCookie);
    const historyRow = history.body.responses.find((row) => row.surveyId === survey.id);
    expect(historyRow.participatedOn).toBe(participation.participated_at.toISOString().slice(0, 10));

    const faultSurvey = await createPublishedAnonymousSurvey();
    await prisma.$executeRawUnsafe(`
      CREATE FUNCTION f12_fail_anonymous_answer_insert() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'F-12 injected second-write failure';
      END;
      $$ LANGUAGE plpgsql
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER f12_fail_anonymous_answer_insert
      BEFORE INSERT ON anonymous_answers
      FOR EACH ROW EXECUTE FUNCTION f12_fail_anonymous_answer_insert()
    `);
    try {
      const failed = await submitOne(respondentCookie, faultSurvey);
      expect(failed.status).toBe(500);
      expect(failed.body.error?.code).toBe('INTERNAL_ERROR');
      expect(await anonymousCounts(faultSurvey.id)).toEqual([0, 0, 0]);
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS f12_fail_anonymous_answer_insert ON anonymous_answers');
      await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS f12_fail_anonymous_answer_insert()');
    }
  });
});
