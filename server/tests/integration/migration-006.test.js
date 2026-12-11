import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
dotenv.config({ path: path.join(serverRoot, '.env') });

// Refuse to run without a dedicated test database (mirrors tests/harness/db.js).
const appUrl = process.env.DATABASE_URL;
const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) {
  throw new Error(
    'DATABASE_URL_TEST is not set. Refusing to run the migration test without a dedicated test database.',
  );
}
if (testUrl === appUrl) {
  throw new Error(
    'DATABASE_URL_TEST equals DATABASE_URL. Refusing to run the migration test against the application database.',
  );
}

const { prisma } = await import('../harness/db.js');

const migrationsDir = path.join(serverRoot, 'prisma', 'migrations');
const prismaCli = path.join(serverRoot, 'node_modules', 'prisma', 'build', 'index.js');

function databaseNameOf(url) {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}

const dbName = databaseNameOf(testUrl);
const scratchName = `${dbName}_mig006`;
if (scratchName === dbName || (appUrl && scratchName === databaseNameOf(appUrl))) {
  throw new Error('Scratch database name collides with an application database. Refusing to continue.');
}
const scratchUrl = new URL(testUrl);
scratchUrl.pathname = `/${scratchName}`;
const scratchUrlString = scratchUrl.toString();

function applySqlFile(sqlFile, url) {
  execFileSync(process.execPath, [prismaCli, 'db', 'execute', '--file', sqlFile, '--url', url], {
    cwd: serverRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function snapshot(client) {
  const users = await client.$queryRaw`SELECT id, email, display_name, role FROM users ORDER BY id`;
  const surveys = await client.$queryRaw`
    SELECT id, owner_id, title, description, status, mode, created_at, published_at
    FROM surveys ORDER BY id`;
  const questions = await client.$queryRaw`
    SELECT id, survey_id, position, text, type FROM questions ORDER BY id`;
  const options = await client.$queryRaw`
    SELECT id, question_id, position, label FROM question_options ORDER BY id`;
  const responses = await client.$queryRaw`
    SELECT id, survey_id, respondent_id, submitted_at FROM responses ORDER BY id`;
  const answers = await client.$queryRaw`
    SELECT id, response_id, question_id, option_id, rating_value FROM answers ORDER BY id`;
  return { users, surveys, questions, options, responses, answers };
}

let scratch = null;
let fixture = null;
let before006 = null;
let migrationError = null;

const dirs = fs
  .readdirSync(migrationsDir)
  .filter((name) => fs.statSync(path.join(migrationsDir, name)).isDirectory())
  .sort();
const mig006 = dirs.find((name) => name.includes('_006_'));
// Ordering-based selection: every directory that sorts strictly before the 006
// migration is a pre-006 migration. Excluding by name match alone is wrong:
// a later migration whose name happens to contain "_006_" would be skipped,
// and migrations after 006 would be applied before the fixture is snapshotted.
const pre006 = mig006 ? dirs.filter((name) => name < mig006) : [];

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
  await prisma.$executeRawUnsafe(`CREATE DATABASE "${scratchName}"`);

  if (!mig006 || pre006.length === 0) {
    throw new Error('Expected Sprint 1 migrations plus 006_question_types under prisma/migrations');
  }

  for (const name of pre006) {
    applySqlFile(path.join(migrationsDir, name, 'migration.sql'), scratchUrlString);
  }

  scratch = new PrismaClient({ datasourceUrl: scratchUrlString });

  // Sprint 1 rows, inserted with pre-006 columns only.
  const [user] = await scratch.$queryRaw`
    INSERT INTO users (email, password_hash, display_name, role)
    VALUES ('mig-owner@example.test', 'not-a-real-hash', 'Mig Owner', 'owner')
    RETURNING id`;
  const [survey] = await scratch.$queryRaw`
    INSERT INTO surveys (owner_id, title, description, status, mode, published_at)
    VALUES (${user.id}, 'Sprint 1 Migration Fixture', 'pre-006 rows', 'published', 'identified', ${new Date()})
    RETURNING id`;
  const [singleQuestion] = await scratch.$queryRaw`
    INSERT INTO questions (survey_id, position, text, type)
    VALUES (${survey.id}, 1, 'Pick one', 'single_choice')
    RETURNING id`;
  const [ratingQuestion] = await scratch.$queryRaw`
    INSERT INTO questions (survey_id, position, text, type)
    VALUES (${survey.id}, 2, 'Rate the lab', 'rating')
    RETURNING id`;
  const options = await scratch.$queryRaw`
    INSERT INTO question_options (question_id, position, label)
    VALUES (${singleQuestion.id}, 1, 'A'), (${singleQuestion.id}, 2, 'B')
    RETURNING id, label`;
  const optionA = options.find((row) => row.label === 'A');
  const [response] = await scratch.$queryRaw`
    INSERT INTO responses (survey_id, respondent_id)
    VALUES (${survey.id}, ${user.id})
    RETURNING id`;
  await scratch.$queryRaw`
    INSERT INTO answers (response_id, question_id, option_id, rating_value)
    VALUES (${response.id}, ${singleQuestion.id}, ${optionA.id}, NULL)`;
  await scratch.$queryRaw`
    INSERT INTO answers (response_id, question_id, option_id, rating_value)
    VALUES (${response.id}, ${ratingQuestion.id}, NULL, 4)`;

  fixture = {
    surveyId: survey.id,
    singleQuestionId: singleQuestion.id,
    optionAId: optionA.id,
    responseId: response.id,
  };

  before006 = await snapshot(scratch);
});

afterAll(async () => {
  if (scratch) {
    await scratch.$disconnect();
  }
  await prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
  await prisma.$disconnect();
});

describe('F-07 migration 006_question_types on Sprint 1 data', () => {
  it(
    'TC-F07-17 (migration): 006 applies on top of the Sprint 1 migrations and leaves every pre-existing row unchanged',
    async () => {
      expect(before006).not.toBeNull();
      expect(mig006).toBeDefined();

      try {
        applySqlFile(path.join(migrationsDir, mig006, 'migration.sql'), scratchUrlString);
      } catch (error) {
        migrationError = error;
        throw error;
      }

      const after006 = await snapshot(scratch);
      expect(after006).toEqual(before006);
    },
    60000,
  );

  it('TC-F07-17 (constraints): widened questions_type_check accepts free_text/multi_select; answers_value_check keeps old rows valid and rejects a row with two values set', async () => {
    expect(migrationError).toBeNull();
    expect(fixture).not.toBeNull();

    await scratch.$executeRaw`
      INSERT INTO questions (survey_id, position, text, type)
      VALUES (${fixture.surveyId}, 98, 'Anything else?', 'free_text')`;
    await scratch.$executeRaw`
      INSERT INTO questions (survey_id, position, text, type)
      VALUES (${fixture.surveyId}, 99, 'Topics you liked', 'multi_select')`;
    const newTypes = await scratch.$queryRaw`
      SELECT type FROM questions
      WHERE survey_id = ${fixture.surveyId} AND position IN (98, 99)
      ORDER BY position`;
    expect(newTypes.map((row) => row.type)).toEqual(['free_text', 'multi_select']);

    const oldShapeAnswers = await scratch.$queryRaw`
      SELECT count(*)::int AS n FROM answers
      WHERE (option_id IS NOT NULL AND rating_value IS NULL AND text_value IS NULL)
         OR (option_id IS NULL AND rating_value IS NOT NULL AND text_value IS NULL)`;
    expect(oldShapeAnswers[0].n).toBe(2);

    await expect(
      scratch.$executeRaw`
        INSERT INTO answers (response_id, question_id, option_id, rating_value)
        VALUES (${fixture.responseId}, ${fixture.singleQuestionId}, ${fixture.optionAId}, 3)`,
    ).rejects.toThrow();

    const total = await scratch.$queryRaw`SELECT count(*)::int AS n FROM answers`;
    expect(total[0].n).toBe(2);
  });
});
