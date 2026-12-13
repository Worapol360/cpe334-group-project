import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const RESPONDENT_EMAIL = 'respondent1@example.test';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');
let prisma;
let publishedSurvey;
let closedSurvey;
let draftSurvey;
const createdIds = [];

function uniqueTitle(label) {
  return `TC-F13 ${label} ${randomUUID()}`;
}

async function login(page, email, owner = false) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(owner ? /\/owner\/surveys/ : /\/surveys/);
}

async function createSurveyFixture({ title, status, withResponse = false }) {
  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
  const survey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'TC-F13 E2E fixture',
      status,
      mode: 'identified',
      publishedAt: status === 'draft' ? null : new Date(),
      closedAt: status === 'closed' ? new Date() : null,
      questions: {
        create: [
          {
            position: 1,
            text: status === 'published' ? 'Which lab should we improve?' : 'Pick one',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Hands-on Labs' },
                { position: 2, label: 'Lectures' },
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
  createdIds.push(survey.id);
  if (withResponse) {
    const respondent = await prisma.user.findUnique({ where: { email: RESPONDENT_EMAIL } });
    await prisma.response.create({
      data: {
        surveyId: survey.id,
        respondentId: respondent.id,
        submittedAt: new Date(),
        answers: {
          create: [
            {
              questionId: survey.questions[0].id,
              optionId: survey.questions[0].options[0].id,
            },
          ],
        },
      },
    });
  }
  return survey;
}

test.beforeAll(async () => {
  const harness = await import(pathToFileURL(harnessPath).href);
  prisma = harness.prisma;
  publishedSurvey = await createSurveyFixture({
    title: uniqueTitle('published export'),
    status: 'published',
    withResponse: true,
  });
  closedSurvey = await createSurveyFixture({
    title: uniqueTitle('closed empty export'),
    status: 'closed',
  });
  draftSurvey = await createSurveyFixture({
    title: uniqueTitle('draft export'),
    status: 'draft',
  });
});

test.afterAll(async () => {
  if (prisma && createdIds.length > 0) {
    await prisma.survey.deleteMany({ where: { id: { in: createdIds } } });
  }
});

test('TC-F13-01: owner exports a published survey and downloads survey-{id}-results.csv containing the header row', async ({
  page,
}) => {
  await login(page, OWNER_EMAIL, true);
  await page.goto(`/owner/surveys/${publishedSurvey.id}`);

  const exportButton = page.getByTestId('export-csv');
  await expect(exportButton).toBeVisible();

  const responsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/owner/surveys/${publishedSurvey.id}/export.csv`,
  );
  const downloadPromise = page.waitForEvent('download');
  await exportButton.click();
  const [download, apiResponse] = await Promise.all([downloadPromise, responsePromise]);

  expect(apiResponse.status()).toBe(200);
  expect(download.suggestedFilename()).toBe(`survey-${publishedSurvey.id}-results.csv`);

  const buffer = await readFile(await download.path());
  expect([buffer[0], buffer[1], buffer[2]]).toEqual([0xef, 0xbb, 0xbf]);
  const text = buffer.toString('utf8').replace(/^\ufeff/, '');
  const lines = text.split('\r\n').filter((line) => line.length > 0);
  expect(lines[0]).toBe(
    'respondent_id,respondent_name,respondent_email,submitted_at,Which lab should we improve?',
  );
  expect(lines).toHaveLength(2);
  expect(text).toContain('respondent1@example.test');
  expect(text).toContain('Hands-on Labs');
  expect(page.url()).toContain(`/owner/surveys/${publishedSurvey.id}`);
});

test('TC-F13-03: closed survey with zero responses downloads a header-only CSV', async ({ page }) => {
  await login(page, OWNER_EMAIL, true);
  await page.goto(`/owner/surveys/${closedSurvey.id}`);

  const exportButton = page.getByTestId('export-csv');
  await expect(exportButton).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await exportButton.click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe(`survey-${closedSurvey.id}-results.csv`);
  const buffer = await readFile(await download.path());
  expect([buffer[0], buffer[1], buffer[2]]).toEqual([0xef, 0xbb, 0xbf]);
  const text = buffer.toString('utf8').replace(/^\ufeff/, '');
  const lines = text.split('\r\n').filter((line) => line.length > 0);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toBe(
    'respondent_id,respondent_name,respondent_email,submitted_at,Pick one',
  );
});

test('TC-F13-08: draft survey hides or disables Export CSV with the publishing hint', async ({ page }) => {
  await login(page, OWNER_EMAIL, true);
  await page.goto(`/owner/surveys/${draftSurvey.id}`);

  const exportButton = page.getByTestId('export-csv');
  const visible = await exportButton.isVisible().catch(() => false);
  if (visible) {
    await expect(exportButton).toBeDisabled();
    await expect(page.getByText('Export is available after publishing')).toBeVisible();
  } else {
    await expect(exportButton).toHaveCount(0);
  }
});
