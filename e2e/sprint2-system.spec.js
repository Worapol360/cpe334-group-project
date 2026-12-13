import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const RESPONDENT_EMAIL = 'respondent1@example.test';
const NON_ELIGIBLE_EMAIL = 'respondent2@example.test';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');
const createdTitles = new Set();
let prisma;

function uniqueTitle(prefix) {
  const title = `${prefix} ${randomUUID()}`;
  createdTitles.add(title);
  return title;
}

async function loginAs(page, email) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/(owner\/)?surveys/);
}

async function logout(page) {
  await page.getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login/);
}

async function createPublishedSurvey(page, title, questions, respondentIds = null) {
  const created = await page.request.post('/api/owner/surveys', {
    data: { title, description: 'Issue #78 browser fixture', questions },
  });
  expect(created.status()).toBe(201);
  const survey = (await created.json()).survey;

  if (respondentIds) {
    const eligibility = await page.request.put(
      `/api/owner/surveys/${survey.id}/eligibility`,
      { data: { mode: 'selected', respondentIds } },
    );
    expect(eligibility.status()).toBe(200);
  }

  const published = await page.request.post(`/api/owner/surveys/${survey.id}/publish`);
  expect(published.status()).toBe(200);
  return survey;
}

async function getRespondentId(page, email) {
  const response = await page.request.get('/api/owner/surveys/respondents');
  expect(response.status()).toBe(200);
  const { respondents } = await response.json();
  const respondent = respondents.find((item) => item.email === email);
  expect(respondent, `seeded respondent ${email} is available`).toBeTruthy();
  return respondent.id;
}

async function answerFreeTextAndMultiSelect(page, survey, freeText) {
  const freeTextQuestion = survey.questions.find((question) => question.type === 'free_text');
  const multiSelectQuestion = survey.questions.find((question) => question.type === 'multi_select');
  expect(freeTextQuestion).toBeTruthy();
  expect(multiSelectQuestion).toBeTruthy();

  await page.goto(`/surveys/${survey.id}`);
  await page.getByTestId(`answer-text-${freeTextQuestion.id}`).fill(freeText);
  const multiOptions = page.getByTestId(`answer-ms-${multiSelectQuestion.id}`);
  await multiOptions.nth(0).check();
  await multiOptions.nth(2).check();
  await page.getByTestId('submit-response-button').click();
  await expect(page).toHaveURL(/\/responses\/\d+$/);
  await expect(page.getByText(/Your response was recorded/i)).toBeVisible();
  return {
    responseId: Number(page.url().match(/\/responses\/(\d+)$/)[1]),
    freeTextQuestion,
    multiSelectQuestion,
  };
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

test('TC-E2E-08: owner creates with selected eligibility, publishes, then closes the survey', async ({
  page,
}) => {
  const title = uniqueTitle('TC-E2E-08 selected eligibility');
  await loginAs(page, OWNER_EMAIL);
  const respondentId = await getRespondentId(page, RESPONDENT_EMAIL);

  await page.goto('/owner/surveys/new');
  await page.getByTestId('elig-mode-selected').check();
  await expect(page.getByTestId(`elig-option-${respondentId}`)).toBeVisible();
  await page.getByTestId(`elig-option-${respondentId}`).check();
  await page.getByTestId('survey-title-input').fill(title);
  await page.getByTestId('question-text-0').fill('Choose one option');
  await page.getByTestId('option-input-0-0').fill('Option A');
  await page.getByTestId('option-input-0-1').fill('Option B');
  await page.getByTestId('submit-survey-btn').click();

  await expect(page).toHaveURL(/\/owner\/surveys\/\d+$/);
  const surveyId = Number(page.url().match(/\/owner\/surveys\/(\d+)$/)[1]);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.getByTestId('eligibility-summary')).toHaveText('Selected: 1 respondents');

  await page.getByTestId('publish-button').click();
  await expect(page.getByTestId('publish-confirm-dialog')).toBeVisible();
  await page.getByTestId('publish-confirm-button').click();
  await expect(page.getByTestId('status-badge')).toHaveText('published');

  await page.getByTestId('survey-close').click();
  const closeDialog = page.getByTestId('survey-close-confirm');
  await expect(closeDialog).toBeVisible();
  await closeDialog.getByRole('button', { name: /^(close|confirm)$/i }).click();
  await expect(page.getByTestId('status-badge')).toHaveText('closed');
  await expect(page.getByTestId('survey-closed-at')).toContainText(/Closed at/);

  const stored = await prisma.survey.findUnique({ where: { id: surveyId } });
  expect(stored.status).toBe('closed');
  expect(stored.closedAt).not.toBeNull();
});

test('TC-E2E-09: respondent submits free_text and multi_select and sees the response in history', async ({
  page,
}) => {
  const title = uniqueTitle('TC-E2E-09 response history');
  await loginAs(page, OWNER_EMAIL);
  const survey = await createPublishedSurvey(page, title, [
    { text: 'What should improve?', type: 'free_text' },
    {
      text: 'Which topics helped?',
      type: 'multi_select',
      options: ['Git', 'Testing', 'CI/CD'],
      minSelections: 1,
      maxSelections: 3,
    },
  ]);
  await logout(page);
  await loginAs(page, RESPONDENT_EMAIL);

  const freeText = `response ${randomUUID()}`;
  const { responseId, multiSelectQuestion } = await answerFreeTextAndMultiSelect(
    page,
    survey,
    freeText,
  );
  await page.goto('/responses');
  const historyItem = page.getByTestId(`hist-item-${responseId}`);
  await expect(historyItem).toContainText(title);
  await historyItem.getByRole('link', { name: title, exact: true }).click();
  await expect(page).toHaveURL(`/responses/${responseId}`);
  await expect(page.getByText(freeText, { exact: true })).toBeVisible();
  await expect(page.getByText('Git, CI/CD', { exact: true })).toBeVisible();
  expect(multiSelectQuestion.options).toHaveLength(3);
});

test('TC-E2E-10: owner raw-response viewer total matches the summary for free_text and multi_select', async ({
  page,
}) => {
  const title = uniqueTitle('TC-E2E-10 raw and summary');
  await loginAs(page, OWNER_EMAIL);
  const survey = await createPublishedSurvey(page, title, [
    { text: 'Raw text prompt', type: 'free_text' },
    {
      text: 'Raw selection prompt',
      type: 'multi_select',
      options: ['Git', 'Testing', 'CI/CD'],
      minSelections: 1,
      maxSelections: 3,
    },
  ]);

  await logout(page);
  await loginAs(page, RESPONDENT_EMAIL);
  const freeText = `private raw answer ${randomUUID()}`;
  await answerFreeTextAndMultiSelect(page, survey, freeText);

  await logout(page);
  await loginAs(page, OWNER_EMAIL);
  await page.goto(`/owner/surveys/${survey.id}`);
  await page.getByRole('link', { name: /view raw responses/i }).click();
  await expect(page).toHaveURL(`/owner/surveys/${survey.id}/responses`);
  const rawTotal = page.getByTestId('raw-total');
  await expect(rawTotal).toHaveText('1 response');
  const rawTotalText = await rawTotal.textContent();
  await expect(page.getByText(freeText, { exact: true })).toBeVisible();
  await expect(page.getByText('Git, CI/CD', { exact: true })).toBeVisible();

  await page.goto(`/owner/surveys/${survey.id}/summary`);
  const summaryCount = page.getByTestId('summary-response-count');
  await expect(summaryCount).toHaveText(rawTotalText);
  const freeTextQuestion = survey.questions.find((question) => question.type === 'free_text');
  const multiSelectQuestion = survey.questions.find((question) => question.type === 'multi_select');
  await expect(page.getByTestId(`ft-answer-count-${freeTextQuestion.id}`)).toContainText('1 answer');
  await expect(page.getByTestId(`ms-count-${multiSelectQuestion.options[0].id}`)).toHaveText('1');
  await expect(page.getByTestId(`ms-count-${multiSelectQuestion.options[1].id}`)).toHaveText('0');
  await expect(page.getByTestId(`ms-count-${multiSelectQuestion.options[2].id}`)).toHaveText('1');
  await expect(page.getByText(freeText, { exact: true })).toHaveCount(0);
});

test('TC-E2E-11: non-eligible respondent cannot list or open a selected-eligibility survey', async ({
  page,
}) => {
  const title = uniqueTitle('TC-E2E-11 hidden selected survey');
  await loginAs(page, OWNER_EMAIL);
  const eligibleId = await getRespondentId(page, RESPONDENT_EMAIL);
  const survey = await createPublishedSurvey(
    page,
    title,
    [{ text: 'Visible only to one respondent', type: 'free_text' }],
    [eligibleId],
  );

  await logout(page);
  await loginAs(page, NON_ELIGIBLE_EMAIL);
  await page.goto('/surveys');
  await expect(page.getByTestId('loading')).toHaveCount(0);
  await expect(page.getByRole('link', { name: title, exact: true })).toHaveCount(0);

  await page.goto(`/surveys/${survey.id}`);
  await expect(page.getByTestId('error-message')).toHaveText('Survey not found');
  await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(0);
  const hidden = await page.request.get(`/api/surveys/${survey.id}`);
  expect(hidden.status()).toBe(404);
});
