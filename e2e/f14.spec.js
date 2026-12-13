import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');
let prisma;
let identifiedSurvey;
let anonymousSurvey;
const createdIds = [];

function uniqueTitle(label) {
  return `TC-F14 ${label} ${randomUUID()}`;
}

async function login(page, email, owner = false) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(owner ? /\/owner\/surveys/ : /\/surveys/);
}

async function createAnalysisSurvey({ title, mode, questions }) {
  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
  const survey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'TC-F14 E2E fixture',
      status: 'published',
      mode,
      publishedAt: new Date('2026-11-15T10:00:00.000Z'),
      questions: { create: questions },
    },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      },
    },
  });
  createdIds.push(survey.id);
  return survey;
}

function analysisQuestions() {
  return [
    {
      position: 1,
      text: 'Pick a topic',
      type: 'single_choice',
      options: {
        create: [
          { position: 1, label: 'Git' },
          { position: 2, label: 'Testing' },
        ],
      },
    },
    { position: 2, text: 'Rate the lab', type: 'rating' },
  ];
}

async function createIdentifiedResponse(survey, { email, submittedAt, optionIndex, rating }) {
  const respondent = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      displayName: `TC-F14 ${email}`,
      role: 'respondent',
      passwordHash: 'not-used-by-fixture',
    },
  });
  const [single, ratingQuestion] = survey.questions;
  const response = await prisma.response.create({
    data: { surveyId: survey.id, respondentId: respondent.id, submittedAt },
  });
  await prisma.answer.create({
    data: {
      responseId: response.id,
      questionId: single.id,
      optionId: single.options[optionIndex].id,
    },
  });
  await prisma.answer.create({
    data: {
      responseId: response.id,
      questionId: ratingQuestion.id,
      ratingValue: rating,
    },
  });
}

async function createAnonymousResponse(survey, { optionIndex, rating }) {
  const [single, ratingQuestion] = survey.questions;
  const response = await prisma.anonymousResponse.create({ data: { surveyId: survey.id } });
  await prisma.anonymousAnswer.create({
    data: {
      anonymousResponseId: response.id,
      questionId: single.id,
      optionId: single.options[optionIndex].id,
    },
  });
  await prisma.anonymousAnswer.create({
    data: {
      anonymousResponseId: response.id,
      questionId: ratingQuestion.id,
      ratingValue: rating,
    },
  });
}

async function selectAnswerFilter(page, questionId, optionId) {
  const questionControl = page.getByTestId(`analysis-filter-question-${questionId}`);
  const valueControl = page.getByTestId(`analysis-filter-value-${optionId}`).first();
  if ((await valueControl.count()) > 0) {
    const tagName = await valueControl.evaluate((element) => element.tagName);
    if (tagName === 'OPTION') {
      await questionControl.selectOption(String(optionId));
    } else {
      await valueControl.click();
    }
    return;
  }
  await questionControl.selectOption(String(optionId));
}

test.beforeAll(async () => {
  const harness = await import(pathToFileURL(harnessPath).href);
  prisma = harness.prisma;

  identifiedSurvey = await createAnalysisSurvey({
    title: uniqueTitle('identified analysis'),
    mode: 'identified',
    questions: analysisQuestions(),
  });
  const identifiedRows = [
    { email: 'tc-f14-identified-a@example.test', submittedAt: new Date('2026-12-01T00:00:00.000Z'), optionIndex: 0, rating: 5 },
    { email: 'tc-f14-identified-b@example.test', submittedAt: new Date('2026-12-02T12:00:00.000Z'), optionIndex: 1, rating: 4 },
    { email: 'tc-f14-identified-c@example.test', submittedAt: new Date('2026-12-03T23:59:59.999Z'), optionIndex: 0, rating: 3 },
  ];
  for (const row of identifiedRows) {
    await createIdentifiedResponse(identifiedSurvey, row);
  }

  anonymousSurvey = await createAnalysisSurvey({
    title: uniqueTitle('anonymous analysis'),
    mode: 'anonymous',
    questions: analysisQuestions(),
  });
  for (let index = 0; index < 4; index += 1) {
    await createAnonymousResponse(anonymousSurvey, { optionIndex: index % 2, rating: 2 + index });
  }
});

test.afterAll(async () => {
  if (prisma && createdIds.length > 0) {
    await prisma.survey.deleteMany({ where: { id: { in: createdIds } } });
  }
});

test('TC-F14-12: owner applies inclusive date and answer filters, sees updated F-05 numbers, clears back and has no horizontal overflow at 375 px', async ({
  page,
}) => {
  await login(page, OWNER_EMAIL, true);
  await page.goto(`/owner/surveys/${identifiedSurvey.id}/analysis`);

  const responseCount = page.getByTestId('analysis-response-count');
  await expect(responseCount).toContainText('3');

  const [single] = identifiedSurvey.questions;
  await page.getByTestId('analysis-from').fill('2026-12-01');
  await page.getByTestId('analysis-to').fill('2026-12-02');
  await expect(responseCount).toContainText('2');

  await selectAnswerFilter(page, single.id, single.options[0].id);
  await expect(responseCount).toContainText('1');
  await expect(page.getByTestId(`option-count-${single.options[0].id}`)).toHaveText('1');

  await page.getByTestId('analysis-clear').click();
  await expect(responseCount).toContainText('3');

  await page.setViewportSize({ width: 375, height: 900 });
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
});

test('TC-F14-12: anonymous analysis below the minimum shows only the suppression message, no counts or option values, and disables date controls', async ({
  page,
}) => {
  await login(page, OWNER_EMAIL, true);
  await page.goto(`/owner/surveys/${anonymousSurvey.id}/analysis`);

  const suppressed = page.getByTestId('analysis-suppressed');
  await expect(suppressed).toBeVisible();
  await expect(suppressed).toContainText('Results are hidden to protect respondent anonymity');

  await expect(page.getByTestId('analysis-response-count')).toHaveCount(0);
  await expect(page.locator('[data-testid^="option-count-"]')).toHaveCount(0);
  await expect(page.locator('[data-testid^="rating-count-"]')).toHaveCount(0);
  await expect(page.locator('[data-testid^="ms-count-"]')).toHaveCount(0);

  await expect(page.getByTestId('analysis-from')).toBeDisabled();
  await expect(page.getByTestId('analysis-to')).toBeDisabled();
  await expect(page.getByText(/anonymous answers have no submitted time/i)).toBeVisible();
});

test('TC-F14-12: compare mode shows two independent panels and keeps a suppressed anonymous side free of counts', async ({
  page,
}) => {
  await login(page, OWNER_EMAIL, true);
  await page.goto(`/owner/surveys/${identifiedSurvey.id}/analysis`);

  await page.getByTestId('analysis-compare').click();
  const panelA = page.getByTestId('analysis-panel-a');
  const panelB = page.getByTestId('analysis-panel-b');
  await expect(panelA).toBeVisible();
  await expect(panelB).toBeVisible();
  await expect(panelA.getByTestId('analysis-response-count')).toContainText('3');
  await expect(panelB.getByTestId('analysis-response-count')).toContainText('3');

  await page.goto(`/owner/surveys/${anonymousSurvey.id}/analysis`);
  await page.getByTestId('analysis-compare').click();
  await expect(page.getByTestId('analysis-panel-a').getByTestId('analysis-suppressed')).toBeVisible();
  await expect(page.getByTestId('analysis-panel-b').getByTestId('analysis-suppressed')).toBeVisible();
  await expect(page.getByTestId('analysis-response-count')).toHaveCount(0);
});

test('TC-F14-12: a 5xx response shows analysis-error with Retry and retrying reloads the success state', async ({
  page,
}) => {
  await login(page, OWNER_EMAIL, true);
  const analysisPattern = `**/api/owner/surveys/${identifiedSurvey.id}/analysis*`;
  await page.route(analysisPattern, (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Injected failure' } }),
    }),
  );

  await page.goto(`/owner/surveys/${identifiedSurvey.id}/analysis`);
  const error = page.getByTestId('analysis-error');
  await expect(error).toBeVisible();
  const retry = page.getByTestId('analysis-retry');
  await expect(retry).toBeVisible();

  await page.unroute(analysisPattern);
  await retry.click();
  await expect(page.getByTestId('analysis-error')).toHaveCount(0);
  await expect(page.getByTestId('analysis-response-count')).toContainText('3');
});
