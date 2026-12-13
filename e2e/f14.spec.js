import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const RESPONDENT1_EMAIL = 'respondent1@example.test';
const RESPONDENT2_EMAIL = 'respondent2@example.test';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');

let prisma;
let identifiedSurvey;
let anonymousSurvey;
const createdSurveyIds = [];

function uniqueTitle(label) {
  return `TC-F14 ${label} ${randomUUID()}`;
}

async function login(page, email) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/owner\/surveys/);
}

test.beforeAll(async () => {
  const harness = await import(pathToFileURL(harnessPath).href);
  prisma = harness.prisma;
  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
  const r1 = await prisma.user.findUnique({ where: { email: RESPONDENT1_EMAIL } });
  const r2 = await prisma.user.findUnique({ where: { email: RESPONDENT2_EMAIL } });

  identifiedSurvey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: uniqueTitle('identified analysis'),
      description: 'TC-F14-12 identified fixture',
      status: 'published',
      mode: 'identified',
      publishedAt: new Date('2026-12-01T00:00:00.000Z'),
      questions: {
        create: [
          {
            position: 1,
            text: 'Preferred topic',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Git' },
                { position: 2, label: 'Testing' },
                { position: 3, label: 'Unused Option' },
              ],
            },
          },
          { position: 2, text: 'Lab rating', type: 'rating' },
          { position: 3, text: 'Comments', type: 'free_text' },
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
  createdSurveyIds.push(identifiedSurvey.id);

  const [idChoiceQ, idRatingQ, idTextQ] = identifiedSurvey.questions;
  await prisma.response.create({
    data: {
      surveyId: identifiedSurvey.id,
      respondentId: r1.id,
      submittedAt: new Date('2026-12-02T10:00:00.000Z'),
      answers: {
        create: [
          { questionId: idChoiceQ.id, optionId: idChoiceQ.options[0].id },
          { questionId: idRatingQ.id, ratingValue: 5 },
          { questionId: idTextQ.id, textValue: 'SECRET-RAW-COMMENT-1' },
        ],
      },
    },
  });
  await prisma.response.create({
    data: {
      surveyId: identifiedSurvey.id,
      respondentId: r2.id,
      submittedAt: new Date('2026-12-04T10:00:00.000Z'),
      answers: {
        create: [
          { questionId: idChoiceQ.id, optionId: idChoiceQ.options[1].id },
          { questionId: idRatingQ.id, ratingValue: 3 },
          { questionId: idTextQ.id, textValue: 'SECRET-RAW-COMMENT-2' },
        ],
      },
    },
  });

  // Anonymous survey with 5 responses: 3 pick option 0 ("Yes"), 2 pick option 1 ("No")
  anonymousSurvey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: uniqueTitle('anonymous analysis'),
      description: 'TC-F14-12 anonymous fixture',
      status: 'published',
      mode: 'anonymous',
      publishedAt: new Date('2026-12-01T00:00:00.000Z'),
      questions: {
        create: [
          {
            position: 1,
            text: 'Would you recommend?',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Yes' },
                { position: 2, label: 'No' },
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
  createdSurveyIds.push(anonymousSurvey.id);

  const [anonQ] = anonymousSurvey.questions;
  for (let i = 0; i < 5; i += 1) {
    await prisma.anonymousResponse.create({
      data: {
        surveyId: anonymousSurvey.id,
        answers: {
          create: [
            {
              questionId: anonQ.id,
              optionId: i < 3 ? anonQ.options[0].id : anonQ.options[1].id,
            },
          ],
        },
      },
    });
  }
});

test.afterAll(async () => {
  if (prisma && createdSurveyIds.length > 0) {
    await prisma.survey.deleteMany({ where: { id: { in: createdSurveyIds } } });
  }
});

test('TC-F14-12: owner recovers from 500 via Retry, filters, sees empty state, clears, compares panels and fits 375px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await login(page, OWNER_EMAIL);

  let analysisCalls = 0;
  let failAnalysis = true;
  await page.route(`**/api/owner/surveys/${identifiedSurvey.id}/analysis*`, async (route) => {
    analysisCalls += 1;
    if (failAnalysis) {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'INTERNAL_ERROR', message: 'Temporary analysis failure' },
        }),
      });
      return;
    }
    await route.continue();
  });

  await page.goto(`/owner/surveys/${identifiedSurvey.id}/analysis`);

  const panelA = page.getByTestId('analysis-panel-a');
  await expect(panelA.getByTestId('analysis-error')).toBeVisible();
  await expect(panelA.getByTestId('analysis-retry')).toBeVisible();
  failAnalysis = false;
  await panelA.getByTestId('analysis-retry').click();
  expect(analysisCalls).toBeGreaterThanOrEqual(2);

  await expect(panelA.getByTestId('analysis-response-count')).toContainText('2 responses');
  await expect(page.getByText('SECRET-RAW-COMMENT-1')).toHaveCount(0);

  const [choiceQ, , freeTextQ] = identifiedSurvey.questions;
  // Free-text question is not filterable
  await expect(panelA.getByTestId(`analysis-filter-question-${freeTextQ.id}`)).toHaveCount(0);

  // Filter to unused option -> 0 matching responses -> ordinary empty summary state
  const choiceGroupA = panelA.getByTestId(`analysis-filter-question-${choiceQ.id}`);
  await choiceGroupA.getByTestId(`analysis-filter-value-${choiceQ.options[2].id}`).click();
  await expect(panelA.getByTestId('analysis-response-count')).toContainText('0 responses');
  await expect(panelA.getByTestId('analysis-empty')).toBeVisible();

  // Clear filters -> restores 2 responses
  await panelA.getByTestId('analysis-clear').click();
  await expect(panelA.getByTestId('analysis-response-count')).toContainText('2 responses');

  // Enable Compare mode -> Panel A filtered to Option 0 (1 response), Panel B unfiltered (2 responses)
  await page.getByTestId('analysis-compare').click();
  const panelB = page.getByTestId('analysis-panel-b');
  await expect(panelB).toBeVisible();
  await expect(panelB.getByTestId('analysis-response-count')).toContainText('2 responses');

  await choiceGroupA.getByTestId(`analysis-filter-value-${choiceQ.options[0].id}`).click();
  await expect(panelA.getByTestId('analysis-response-count')).toContainText('1 response');
  await expect(panelB.getByTestId('analysis-response-count')).toContainText('2 responses');

  // No horizontal scroll at 375 px
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
});

test('TC-F14-12: anonymous analysis disables date controls and suppresses panels independently below 5 matches', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await login(page, OWNER_EMAIL);
  await page.goto(`/owner/surveys/${anonymousSurvey.id}/analysis`);

  const panelA = page.getByTestId('analysis-panel-a');
  await expect(panelA.getByTestId('analysis-from')).toBeDisabled();
  await expect(panelA.getByTestId('analysis-to')).toBeDisabled();
  await expect(panelA.getByTestId('analysis-response-count')).toContainText('5 responses');

  // Compare mode: Panel A stays at 5 (visible), Panel B filters to "Yes" (3 matches < 5 -> suppressed without count)
  await page.getByTestId('analysis-compare').click();
  const panelB = page.getByTestId('analysis-panel-b');
  await expect(panelB.getByTestId('analysis-response-count')).toContainText('5 responses');

  const [anonQ] = anonymousSurvey.questions;
  await panelB
    .getByTestId(`analysis-filter-question-${anonQ.id}`)
    .getByTestId(`analysis-filter-value-${anonQ.options[0].id}`)
    .click();

  await expect(panelB.getByTestId('analysis-suppressed')).toHaveText(
    'Results are hidden to protect respondent anonymity',
  );
  await expect(panelB.getByTestId('analysis-response-count')).toHaveCount(0);
  // Panel A remains visible and unaffected
  await expect(panelA.getByTestId('analysis-response-count')).toContainText('5 responses');

  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
});
