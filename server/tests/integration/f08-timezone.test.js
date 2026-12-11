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
  throw new Error('F-08 timezone test requires DATABASE_URL to be DATABASE_URL_TEST.');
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
  return cookieFrom(res);
}

async function createPublishedSurvey(title) {
  const owner = await prisma.user.findUnique({ where: { email: OWNER1 } });
  if (!owner) throw new Error(`Seed owner not found: ${OWNER1}`);
  const publishedAt = new Date();
  const survey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'F-08 timezone fixture',
      status: 'published',
      mode: 'identified',
      publishedAt,
      questions: {
        create: [
          {
            position: 1,
            text: 'Choose one',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Option A' },
                { position: 2, label: 'Option B' },
              ],
            },
          },
        ],
      },
    },
  });
  return { survey, publishedAt };
}

beforeAll(async () => {
  const [database] = await prisma.$queryRaw`
    SELECT oid, datname
    FROM pg_database
    WHERE datname = current_database()
  `;
  if (database.datname !== TEST_DATABASE_NAME) {
    throw new Error('F-08 timezone test is connected to a database other than DATABASE_URL_TEST.');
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
    throw new Error('Prisma connection did not adopt the test database timezone.');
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

describe('F-08 closed_at timezone behavior', () => {
  it('TC-F08-12: closing a published survey stores both timestamps on the application clock', async () => {
    const ownerCookie = await loginOwner();
    const createStartedAt = new Date();
    const { survey, publishedAt } = await createPublishedSurvey('TC-F08-12 timezone close');
    const closeStartedAt = new Date();

    const closed = await request(app)
      .post(`/api/owner/surveys/${survey.id}/close`)
      .set('Cookie', ownerCookie);

    const closeCompletedAt = new Date();
    expect(closed.status).toBe(200);
    expect(closed.body.survey.publishedAt).toBe(publishedAt.toISOString());
    expect(
      Math.abs(Date.parse(closed.body.survey.publishedAt) - createStartedAt.getTime()),
    ).toBeLessThan(5000);
    expect(
      Math.abs(Date.parse(closed.body.survey.closedAt) - closeStartedAt.getTime()),
    ).toBeLessThan(5000);
    expect(
      Math.abs(Date.parse(closed.body.survey.closedAt) - closeCompletedAt.getTime()),
    ).toBeLessThan(5000);
  });
});
