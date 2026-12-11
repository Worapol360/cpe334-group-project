import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
dotenv.config({ path: path.join(serverRoot, '.env') });

const appUrl = process.env.DATABASE_URL;
const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl || testUrl === appUrl) {
  throw new Error(
    'Migration 007/008 test requires a dedicated DATABASE_URL_TEST distinct from DATABASE_URL.',
  );
}

const { prisma } = await import('../harness/db.js');
const migrationsDir = path.join(serverRoot, 'prisma', 'migrations');
const prismaCli = path.join(serverRoot, 'node_modules', 'prisma', 'build', 'index.js');

function databaseNameOf(url) {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}

function quoteIdentifier(identifier) {
  return `"${identifier.replace(/"/g, '""')}"`;
}

const testDatabaseName = databaseNameOf(testUrl);
const scratchName = `${testDatabaseName}_mig007008`;
if (
  scratchName === testDatabaseName ||
  scratchName.length > 63 ||
  (appUrl && scratchName === databaseNameOf(appUrl))
) {
  throw new Error('Migration scratch database name is unsafe or collides with an application database.');
}

const scratchUrl = new URL(testUrl);
scratchUrl.pathname = `/${scratchName}`;
const scratchUrlString = scratchUrl.toString();

function applySqlFile(migrationName) {
  const sqlFile = path.join(migrationsDir, migrationName, 'migration.sql');
  try {
    execFileSync(
      process.execPath,
      [prismaCli, 'db', 'execute', '--file', sqlFile, '--url', scratchUrlString],
      { cwd: serverRoot, stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (error) {
    throw new Error(
      `Migration ${migrationName} failed on the scratch test database (exit ${error.status ?? 'unknown'}).`,
    );
  }
}

async function snapshotExistingRows(client) {
  const users = await client.$queryRaw`
    SELECT id, email, display_name, role, created_at FROM users ORDER BY id`;
  const surveys = await client.$queryRaw`
    SELECT id, owner_id, title, description, status, mode, created_at, published_at
    FROM surveys ORDER BY id`;
  const questions = await client.$queryRaw`
    SELECT id, survey_id, position, text, type, min_selections, max_selections
    FROM questions ORDER BY id`;
  const options = await client.$queryRaw`
    SELECT id, question_id, position, label FROM question_options ORDER BY id`;
  const responses = await client.$queryRaw`
    SELECT id, survey_id, respondent_id, submitted_at FROM responses ORDER BY id`;
  const answers = await client.$queryRaw`
    SELECT id, response_id, question_id, option_id, rating_value, text_value
    FROM answers ORDER BY id`;
  const answerOptions = await client.$queryRaw`
    SELECT answer_id, option_id, response_id FROM answer_options ORDER BY answer_id, option_id`;
  return { users, surveys, questions, options, responses, answers, answerOptions };
}

const migrationDirs = fs
  .readdirSync(migrationsDir)
  .filter((name) => fs.statSync(path.join(migrationsDir, name)).isDirectory())
  .sort();
const migration007 = migrationDirs.find((name) => name.includes('_007_'));
const migration008 = migrationDirs.find((name) => name.includes('_008_'));
const migrationsBefore007 = migration007
  ? migrationDirs.filter((name) => name < migration007)
  : [];

let scratch = null;
let fixture = null;
let before007 = null;

beforeAll(async () => {
  if (!migration007 || !migration008 || migration008 <= migration007 || !migrationsBefore007.length) {
    throw new Error('Expected ordered migrations before 007, then migrations 007 and 008.');
  }

  await prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${quoteIdentifier(scratchName)} WITH (FORCE)`);
  await prisma.$executeRawUnsafe(`CREATE DATABASE ${quoteIdentifier(scratchName)}`);
  for (const migrationName of migrationsBefore007) {
    applySqlFile(migrationName);
  }

  scratch = new PrismaClient({ datasourceUrl: scratchUrlString });

  const [owner] = await scratch.$queryRaw`
    INSERT INTO users (email, password_hash, display_name, role)
    VALUES ('mig-owner-007@example.test', 'not-a-real-hash', 'Migration Owner', 'owner')
    RETURNING id`;
  const [respondent] = await scratch.$queryRaw`
    INSERT INTO users (email, password_hash, display_name, role)
    VALUES ('mig-respondent-007@example.test', 'not-a-real-hash', 'Migration Respondent', 'respondent')
    RETURNING id`;

  const [publishedSurvey] = await scratch.$queryRaw`
    INSERT INTO surveys (owner_id, title, description, status, mode, published_at)
    VALUES (${owner.id}, 'Published migration fixture', 'older data', 'published', 'identified', ${new Date()})
    RETURNING id`;
  const [draftSurvey] = await scratch.$queryRaw`
    INSERT INTO surveys (owner_id, title, description, status, mode, published_at)
    VALUES (${owner.id}, 'Draft migration fixture', 'older data', 'draft', 'identified', NULL)
    RETURNING id`;

  const [singleChoice] = await scratch.$queryRaw`
    INSERT INTO questions (survey_id, position, text, type)
    VALUES (${publishedSurvey.id}, 1, 'Choose one', 'single_choice')
    RETURNING id`;
  const [rating] = await scratch.$queryRaw`
    INSERT INTO questions (survey_id, position, text, type)
    VALUES (${publishedSurvey.id}, 2, 'Rate the lab', 'rating')
    RETURNING id`;
  const [freeText] = await scratch.$queryRaw`
    INSERT INTO questions (survey_id, position, text, type)
    VALUES (${publishedSurvey.id}, 3, 'What can improve?', 'free_text')
    RETURNING id`;
  await scratch.$queryRaw`
    INSERT INTO questions (survey_id, position, text, type)
    VALUES (${draftSurvey.id}, 1, 'Draft question', 'single_choice')`;
  const [option] = await scratch.$queryRaw`
    INSERT INTO question_options (question_id, position, label)
    VALUES (${singleChoice.id}, 1, 'Option A')
    RETURNING id`;

  const [response] = await scratch.$queryRaw`
    INSERT INTO responses (survey_id, respondent_id)
    VALUES (${publishedSurvey.id}, ${respondent.id})
    RETURNING id`;
  await scratch.$queryRaw`
    INSERT INTO answers (response_id, question_id, option_id, rating_value, text_value)
    VALUES (${response.id}, ${singleChoice.id}, ${option.id}, NULL, NULL)`;
  await scratch.$queryRaw`
    INSERT INTO answers (response_id, question_id, option_id, rating_value, text_value)
    VALUES (${response.id}, ${rating.id}, NULL, 4, NULL)`;
  await scratch.$queryRaw`
    INSERT INTO answers (response_id, question_id, option_id, rating_value, text_value)
    VALUES (${response.id}, ${freeText.id}, NULL, NULL, 'An existing free-text answer')`;

  fixture = {
    ownerId: owner.id,
    respondentId: respondent.id,
    publishedSurveyId: publishedSurvey.id,
    draftSurveyId: draftSurvey.id,
  };
  before007 = await snapshotExistingRows(scratch);
});

afterAll(async () => {
  if (scratch) await scratch.$disconnect();
  await prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${quoteIdentifier(scratchName)} WITH (FORCE)`);
  await prisma.$disconnect();
});

describe('Migrations 007 and 008 on older Sprint 1/F-06/F-07 data', () => {
  it(
    'TC-F08-13: migration 007 adds closed_at without changing existing rows',
    async () => {
      expect(before007).not.toBeNull();
      applySqlFile(migration007);

      expect(await snapshotExistingRows(scratch)).toEqual(before007);
      const publishedRows = await scratch.$queryRaw`
        SELECT closed_at FROM surveys
        WHERE id = ${fixture.publishedSurveyId} AND status = 'published'`;
      expect(publishedRows).toHaveLength(1);
      expect(publishedRows[0].closed_at).toBeNull();
    },
    60000,
  );

  it(
    'TC-F09-16: migration 008 backfills all eligibility and adds enforced relations',
    async () => {
      applySqlFile(migration008);

      expect(await snapshotExistingRows(scratch)).toEqual(before007);
      const surveys = await scratch.$queryRaw`
        SELECT id, eligibility_mode FROM surveys ORDER BY id`;
      expect(surveys).toEqual([
        { id: fixture.publishedSurveyId, eligibility_mode: 'all' },
        { id: fixture.draftSurveyId, eligibility_mode: 'all' },
      ]);

      const relation = await scratch.$queryRaw`
        SELECT to_regclass('public.survey_eligibilities')::text AS table_name`;
      expect(relation[0].table_name).toBe('survey_eligibilities');

      await expect(
        scratch.$executeRaw`
          UPDATE surveys SET eligibility_mode = 'invalid'
          WHERE id = ${fixture.draftSurveyId}`,
      ).rejects.toThrow();

      await scratch.$executeRaw`
        INSERT INTO survey_eligibilities (survey_id, respondent_id)
        VALUES (${fixture.draftSurveyId}, ${fixture.respondentId})`;
      await expect(
        scratch.$executeRaw`
          INSERT INTO survey_eligibilities (survey_id, respondent_id)
          VALUES (${fixture.draftSurveyId}, ${fixture.respondentId})`,
      ).rejects.toThrow();
      await expect(
        scratch.$executeRaw`
          INSERT INTO survey_eligibilities (survey_id, respondent_id)
          VALUES (${fixture.draftSurveyId}, 2000000000)`,
      ).rejects.toThrow();

      const [cascadeSurvey] = await scratch.$queryRaw`
        INSERT INTO surveys (owner_id, title, description, status, mode)
        VALUES (${fixture.ownerId}, 'Eligibility cascade fixture', NULL, 'draft', 'identified')
        RETURNING id`;
      await scratch.$executeRaw`
        INSERT INTO survey_eligibilities (survey_id, respondent_id)
        VALUES (${cascadeSurvey.id}, ${fixture.respondentId})`;
      await scratch.$executeRaw`
        DELETE FROM surveys WHERE id = ${cascadeSurvey.id}`;
      const remainingEligibility = await scratch.$queryRaw`
        SELECT count(*)::int AS count FROM survey_eligibilities
        WHERE survey_id = ${cascadeSurvey.id}`;
      expect(remainingEligibility[0].count).toBe(0);
    },
    60000,
  );
});
