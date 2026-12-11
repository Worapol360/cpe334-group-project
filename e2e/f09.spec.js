import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const RESPONDENT1_EMAIL = 'respondent1@example.test';
const RESPONDENT2_EMAIL = 'respondent2@example.test';
const SURVEY_TITLE = 'TC-F09-09 E2E eligibility survey';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');

let survey;
let respondent1;
let respondent2;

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
  respondent1 = await prisma.user.findUnique({ where: { email: RESPONDENT1_EMAIL } });
  respondent2 = await prisma.user.findUnique({ where: { email: RESPONDENT2_EMAIL } });
  if (!owner || !respondent1 || !respondent2) throw new Error('seeded users not found');

  survey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: SURVEY_TITLE,
      description: 'F-09 eligibility editor fixture',
      status: 'draft',
      mode: 'identified',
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

test('TC-F09-09: owner selects respondents with inline validation and ineligible respondent sees not found', async ({
  page,
}) => {
  await loginAs(page, OWNER_EMAIL);
  await page.goto(`/owner/surveys/${survey.id}/edit`);

  await expect(page.getByTestId('elig-mode-all')).toBeChecked();
  await page.getByTestId('elig-mode-selected').check();
  await expect(page.getByTestId('elig-picker')).toBeVisible();
  await page.getByTestId('elig-save').click();
  await expect(page.getByTestId('elig-error')).toBeVisible();

  await page.getByTestId(`elig-option-${respondent1.id}`).check();
  const saveResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().endsWith(`/api/owner/surveys/${survey.id}/eligibility`),
  );
  await page.getByTestId('elig-save').click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.status()).toBe(200);

  const publish = await page.request.post(`/api/owner/surveys/${survey.id}/publish`);
  expect(publish.status()).toBe(200);
  await page.goto(`/owner/surveys/${survey.id}/edit`);
  await expect(page.getByTestId('elig-mode-all')).toBeDisabled();
  await expect(page.getByTestId('elig-mode-selected')).toBeDisabled();
  await expect(page.getByTestId('elig-locked-hint')).toContainText(
    'Eligibility is locked after publishing',
  );

  await page.getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login/);
  await loginAs(page, RESPONDENT2_EMAIL);

  const list = await page.request.get('/api/surveys');
  expect(list.status()).toBe(200);
  expect((await list.json()).surveys.map((item) => item.id)).not.toContain(survey.id);

  const detail = await page.request.get(`/api/surveys/${survey.id}`);
  expect(detail.status()).toBe(404);
  await page.goto(`/surveys/${survey.id}`);
  await expect(page.getByText(/not found/i)).toBeVisible();
});
