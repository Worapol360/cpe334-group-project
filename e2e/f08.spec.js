import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const RESPONDENT_EMAIL = 'respondent1@example.test';
const SURVEY_TITLE = 'TC-F08-09 E2E close survey';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');

let survey;

async function loginAs(page, email) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/(owner\/)?surveys/);
}

test.beforeAll(async () => {
  const harness = await import(pathToFileURL(harnessPath).href);
  const { prisma } = harness;
  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
  if (!owner) throw new Error('seeded owner not found');

  survey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: SURVEY_TITLE,
      description: 'F-08 close confirmation fixture',
      status: 'published',
      mode: 'identified',
      publishedAt: new Date('2026-12-01T10:00:00.000Z'),
      questions: {
        create: [
          {
            position: 1,
            text: 'Which aspect did you find most valuable?',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Lectures and Materials' },
                { position: 2, label: 'Hands-on Labs' },
              ],
            },
          },
        ],
      },
    },
  });
});

test('TC-F08-09: owner cancels then confirms close; respondent no longer sees the closed survey', async ({
  page,
}) => {
  await loginAs(page, OWNER_EMAIL);
  await page.goto(`/owner/surveys/${survey.id}`);

  let closeRequests = 0;
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      request.url().endsWith(`/api/owner/surveys/${survey.id}/close`)
    ) {
      closeRequests += 1;
    }
  });

  await page.getByTestId('survey-close').click();
  const cancelDialog = page.getByTestId('survey-close-confirm');
  await expect(cancelDialog).toBeVisible();
  await expect(cancelDialog).toContainText(SURVEY_TITLE);
  await expect(cancelDialog).toContainText(/no new responses/i);
  await cancelDialog.getByRole('button', { name: /cancel/i }).click();
  await expect(cancelDialog).toHaveCount(0);
  expect(closeRequests).toBe(0);

  await page.getByTestId('survey-close').click();
  const confirmDialog = page.getByTestId('survey-close-confirm');
  await expect(confirmDialog).toBeVisible();
  const closeResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith(`/api/owner/surveys/${survey.id}/close`),
  );
  await confirmDialog.getByRole('button', { name: /^(close|confirm)$/i }).click();
  const closeResponse = await closeResponsePromise;
  expect(closeResponse.status()).toBe(200);
  const closeBody = await closeResponse.json();
  expect(closeBody.survey.status).toBe('closed');
  expect(closeBody.survey.closedAt).toEqual(expect.any(String));

  await expect(page.getByTestId('status-badge')).toHaveText('closed');
  await expect(page.getByTestId('survey-close')).toHaveCount(0);
  await expect(page.getByText(/closed at/i)).toBeVisible();

  await page.getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login/);
  await loginAs(page, RESPONDENT_EMAIL);
  await page.goto('/surveys');
  await expect(page.getByRole('link', { name: SURVEY_TITLE, exact: true })).toHaveCount(0);

  const list = await page.request.get('/api/surveys');
  expect(list.status()).toBe(200);
  expect((await list.json()).surveys.map((item) => item.id)).not.toContain(survey.id);
  const detail = await page.request.get(`/api/surveys/${survey.id}`);
  expect(detail.status()).toBe(404);
});
