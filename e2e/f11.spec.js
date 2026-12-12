import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const RESPONDENT2_EMAIL = 'respondent2@example.test';
const EMPTY_RESPONDENT_EMAIL = 'f11-empty@example.test';
const HISTORY_RESPONDENT_EMAIL = 'f11-history@example.test';
const SINGLE_RESPONDENT_EMAIL = 'f11-single@example.test';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');

let newestResponseId;
let newestSurveyTitle;
let singleResponseId;
let singleSurveyTitle;

async function loginAs(page, email) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/surveys/);
}

test.beforeAll(async () => {
  const harness = await import(pathToFileURL(harnessPath).href);
  const { prisma } = harness;
  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
  const respondent2 = await prisma.user.findUnique({ where: { email: RESPONDENT2_EMAIL } });
  if (!owner || !respondent2) throw new Error('seeded F-11 users not found');

  const [, historyRespondent, singleRespondent] = await Promise.all([
    prisma.user.create({
      data: {
        email: EMPTY_RESPONDENT_EMAIL,
        displayName: 'F-11 Empty Respondent',
        role: 'respondent',
        passwordHash: respondent2.passwordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: HISTORY_RESPONDENT_EMAIL,
        displayName: 'F-11 History Respondent',
        role: 'respondent',
        passwordHash: respondent2.passwordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: SINGLE_RESPONDENT_EMAIL,
        displayName: 'F-11 Single-response Respondent',
        role: 'respondent',
        passwordHash: respondent2.passwordHash,
      },
    }),
  ]);

  const fixtures = await Promise.all(
    Array.from({ length: 22 }, (_, index) =>
      prisma.survey.create({
        data: {
          ownerId: owner.id,
          title: `TC-F11 E2E history survey ${index + 1}`,
          description: 'F-11 history E2E fixture',
          status: 'published',
          mode: 'identified',
          publishedAt: new Date('2026-12-01T10:00:00.000Z'),
        },
      }),
    ),
  );
  const start = Date.parse('2026-12-01T00:00:00.000Z');
  await prisma.response.createMany({
    data: fixtures.map((survey, index) => ({
      surveyId: survey.id,
      respondentId: index < 21 ? historyRespondent.id : singleRespondent.id,
      submittedAt: new Date(start + index * 60_000),
    })),
  });
  const rows = await prisma.response.findMany({
    where: { surveyId: { in: fixtures.map((survey) => survey.id) } },
    include: { survey: true },
    orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
  });
  const newestOwnRow = rows.find((row) => row.respondentId === historyRespondent.id);
  newestResponseId = newestOwnRow.id;
  newestSurveyTitle = newestOwnRow.survey.title;
  const singleRow = rows.find((row) => row.respondentId === singleRespondent.id);
  singleResponseId = singleRow.id;
  singleSurveyTitle = singleRow.survey.title;
});

test('TC-F11-03: respondent sees the history empty state and a link back to surveys', async ({ page }) => {
  await loginAs(page, EMPTY_RESPONDENT_EMAIL);
  await page.goto('/responses');

  await expect(page.getByTestId('hist-empty')).toHaveText('You have not answered any survey yet');
  await expect(page.getByRole('link', { name: /surveys/i })).toHaveAttribute('href', '/surveys');
});

test('TC-F11-09: respondent retries history error, paginates 21 rows, opens detail, and fits a 375px viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await loginAs(page, HISTORY_RESPONDENT_EMAIL);

  let failHistory = true;
  await page.route('**/api/responses*', async (route) => {
    if (route.request().method() === 'GET' && failHistory) {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Injected failure' } }),
      });
      return;
    }
    await route.continue();
  });

  await page.goto('/responses');
  await expect(page.getByTestId('hist-error')).toBeVisible();
  failHistory = false;
  await page.getByTestId('hist-retry').click();

  await expect(page.getByTestId('hist-page')).toContainText('Page 1 of 2');
  await expect(page.getByTestId('hist-total')).toContainText('21');
  await expect(page.getByTestId(`hist-item-${newestResponseId}`)).toContainText(newestSurveyTitle);
  expect(await page.locator('[data-testid^="hist-item-"]').count()).toBe(20);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
  ).toBe(true);

  await page.getByTestId('hist-next').click();
  await expect(page.getByTestId('hist-page')).toContainText('Page 2 of 2');
  await expect(page.getByTestId('hist-next')).toBeDisabled();

  await page.goto(`/responses/${newestResponseId}`);
  await expect(page).toHaveURL(`/responses/${newestResponseId}`);
  await expect(page.getByText(newestSurveyTitle)).toBeVisible();

  await page.getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login/);
  await loginAs(page, SINGLE_RESPONDENT_EMAIL);
  await page.goto('/responses');
  await expect(page.getByTestId(`hist-item-${singleResponseId}`)).toContainText(singleSurveyTitle);
  expect(await page.locator('[data-testid^="hist-item-"]').count()).toBe(1);
});
