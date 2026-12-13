import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');
const createdTitles = new Set();
let prisma;

function uniqueTitle(label) {
  const title = `TC-F02-13 ${label} ${randomUUID()}`;
  createdTitles.add(title);
  return title;
}

async function loginAsOwner(page) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(OWNER_EMAIL);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/owner\/surveys/);
}

test.beforeAll(async () => {
  const harness = await import(pathToFileURL(harnessPath).href);
  prisma = harness.prisma;
});

test.afterEach(async () => {
  if (createdTitles.size > 0) {
    const rows = await prisma.survey.findMany({
      where: { title: { in: [...createdTitles] } },
      select: { id: true },
    });
    if (rows.length > 0) {
      await prisma.survey.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
    }
    createdTitles.clear();
  }
});

test('TC-F02-13 / TC-E2E-12: owner creates a survey, sees it in detail and list, and gets inline validation', async ({
  page,
}) => {
  const title = uniqueTitle('valid survey');
  const invalidTitle = uniqueTitle('invalid survey');
  await loginAsOwner(page);

  await page.goto('/owner/surveys/new');
  await page.getByTestId('survey-title-input').fill(title);
  await page.getByTestId('question-text-0').fill('Which option do you prefer?');
  await page.getByTestId('option-input-0-0').fill('Option A');
  await page.getByTestId('option-input-0-1').fill('Option B');
  await page.getByTestId('submit-survey-btn').click();

  await expect(page).toHaveURL(/\/owner\/surveys\/\d+$/);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.getByText('draft', { exact: true })).toBeVisible();

  await page.goto('/owner/surveys');
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();

  await page.goto('/owner/surveys/new');
  await page.getByTestId('submit-survey-btn').click();
  await expect(page.getByTestId('title-error')).toContainText(/required/i);
  await expect(page.getByTestId('question-item-0')).toContainText(/question text is required/i);

  await page.getByTestId('survey-title-input').fill(invalidTitle);
  await page.getByTestId('submit-survey-btn').click();
  await expect(page.getByTestId('question-item-0')).toContainText(/question text is required/i);
  const surveys = await page.request.get('/api/owner/surveys');
  expect(surveys.status()).toBe(200);
  expect((await surveys.json()).surveys.map((survey) => survey.title)).not.toContain(invalidTitle);
});
