import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const SURVEY_TITLE = 'TC-F10-10 E2E raw response fixture';
const EMPTY_TITLE = 'TC-F10-10 E2E empty response fixture';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');

let survey;
let emptySurvey;
let newestResponseId;
let oldestResponseId;

async function loginAs(page, email) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/owner\/surveys/);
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
      description: 'F-10 raw response viewer E2E fixture',
      status: 'published',
      mode: 'identified',
      publishedAt: new Date(),
      questions: {
        create: [
          {
            position: 1,
            text: 'Which lab should we improve?',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Git' },
                { position: 2, label: 'Testing' },
              ],
            },
          },
        ],
      },
    },
    include: { questions: { include: { options: { orderBy: { position: 'asc' } } } } },
  });

  const respondents = await Promise.all(
    Array.from({ length: 21 }, (_, index) =>
      prisma.user.create({
        data: {
          email: `f10-e2e-${index + 1}@example.test`,
          displayName: `F-10 E2E Respondent ${index + 1}`,
          role: 'respondent',
          passwordHash: 'not-a-real-hash',
        },
      }),
    ),
  );
  const start = Date.parse('2026-12-01T00:00:00.000Z');
  const [question] = survey.questions;
  const responses = [];
  for (let index = 0; index < respondents.length; index += 1) {
    responses.push(
      await prisma.response.create({
        data: {
          surveyId: survey.id,
          respondentId: respondents[index].id,
          submittedAt: new Date(start + index * 60_000),
          answers: {
            create: [
              {
                questionId: question.id,
                optionId: question.options[index % question.options.length].id,
              },
            ],
          },
        },
      }),
    );
  }
  newestResponseId = responses[responses.length - 1].id;
  oldestResponseId = responses[0].id;

  emptySurvey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: EMPTY_TITLE,
      description: 'F-10 empty state fixture',
      status: 'published',
      mode: 'identified',
      publishedAt: new Date(),
      questions: {
        create: [
          {
            position: 1,
            text: 'Pick one',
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
});

test('TC-F10-10: owner opens raw responses, retries an error, paginates, and sees the empty state', async ({
  page,
}) => {
  await loginAs(page, OWNER_EMAIL);
  await page.goto(`/owner/surveys/${survey.id}`);
  const viewerLink = page.getByRole('link', { name: /view raw responses/i });
  await expect(viewerLink).toBeVisible();

  let calls = 0;
  let failResponses = true;
  await page.route(`**/api/owner/surveys/${survey.id}/responses*`, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue();
      return;
    }

    calls += 1;
    if (failResponses) {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Injected failure' } }),
      });
      return;
    }
    await route.continue();
  });

  await viewerLink.click();
  await expect(page).toHaveURL(`/owner/surveys/${survey.id}/responses`);
  await expect(page.getByTestId('raw-error')).toBeVisible();
  failResponses = false;
  await page.getByTestId('raw-retry').click();

  await expect(page.getByTestId('raw-page')).toContainText('Page 1 of 2');
  await expect(page.getByTestId('raw-total')).toContainText('21 responses');
  await expect(page.getByTestId(`raw-respondent-${newestResponseId}`)).toBeVisible();
  await expect(page.getByText('F-10 E2E Respondent 21')).toBeVisible();
  await expect(
    page.getByTestId(`raw-respondent-${newestResponseId}`).getByText('Which lab should we improve?'),
  ).toBeVisible();

  await page.getByTestId('raw-next').click();
  await expect(page.getByTestId('raw-page')).toContainText('Page 2 of 2');
  await expect(page.getByTestId(`raw-respondent-${oldestResponseId}`)).toBeVisible();
  await expect(page.getByTestId('raw-next')).toBeDisabled();
  expect(calls).toBeGreaterThanOrEqual(2);

  await page.goto(`/owner/surveys/${emptySurvey.id}/responses`);
  await expect(page.getByTestId('raw-empty')).toHaveText('No responses yet');
});

test('TC-F10-16: rendered response total matches the responses API total', async ({ page }) => {
  await loginAs(page, OWNER_EMAIL);
  await page.goto(`/owner/surveys/${survey.id}`);
  const viewerLink = page.getByRole('link', { name: /view raw responses/i });
  await expect(viewerLink).toBeVisible();

  const responsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === 'GET' &&
      url.pathname === `/api/owner/surveys/${survey.id}/responses`
    );
  });
  await viewerLink.click();
  const apiResponse = await responsePromise;

  expect(apiResponse.status()).toBe(200);
  const payload = await apiResponse.json();
  expect(payload.total).toBe(21);
  await expect(page.getByTestId('raw-total')).toHaveText(`${payload.total} responses`);
});
