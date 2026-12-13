import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const RESPONDENT_EMAIL = 'respondent1@example.test';

const FREE_TEXT_QUESTION = 'What should we improve?';
const MULTI_QUESTION = 'Which topics did you like?';
const OPTION_LABELS = ['Git', 'Testing', 'CI/CD'];
const FREE_TEXT_ANSWER = 'Lab was useful';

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

// The type selector contract testid is `q-type-{index}` (ui-spec) while the
// Sprint 1 create form ships `question-type-{index}` — accept either.
function typeSelect(page, index) {
  return page
    .locator(`[data-testid="question-type-${index}"], [data-testid="q-type-${index}"]`)
    .first();
}

async function createAndPublishNewTypeSurvey(page, title) {
  await loginAs(page, OWNER_EMAIL);
  await page.goto('/owner/surveys/new');

  await page.getByTestId('survey-title-input').fill(title);
  await page.getByTestId('question-text-0').fill(FREE_TEXT_QUESTION);
  await typeSelect(page, 0).selectOption('free_text');

  await page.getByTestId('add-question-btn').click();
  await page.getByTestId('question-text-1').fill(MULTI_QUESTION);
  await typeSelect(page, 1).selectOption('multi_select');

  const optionInputs = page.locator('[data-testid^="option-input-1-"]');
  for (let i = 0; i < 10 && (await optionInputs.count()) < 3; i += 1) {
    await page.getByTestId('add-option-btn-1').click();
  }
  expect(await optionInputs.count(), 'multi_select must offer an options editor').toBeGreaterThanOrEqual(3);
  for (let i = 0; i < (await optionInputs.count()); i += 1) {
    await page.locator(`[data-testid="option-input-1-${i}"]`).fill(OPTION_LABELS[i] ?? `Extra ${i + 1}`);
  }

  await page.getByTestId('submit-survey-btn').click();
  await expect(page).toHaveURL(/\/owner\/surveys\/\d+$/);
  const surveyId = Number(page.url().match(/\/owner\/surveys\/(\d+)/)[1]);

  await page.getByTestId('publish-button').click();
  await page.getByTestId('publish-confirm-button').click();
  await expect(page.getByText(/^published$/i)).toBeVisible();
  await expect(page.getByTestId('publish-button')).toHaveCount(0);

  return surveyId;
}

async function getSurveyQuestions(page, surveyId) {
  const res = await page.request.get(`/api/surveys/${surveyId}`);
  expect(res.status()).toBe(200);
  const body = await res.json();
  return body.survey.questions;
}

async function answerWithNewTypes(page, surveyId, { text, labels }) {
  await page.goto(`/surveys/${surveyId}`);
  const questions = await getSurveyQuestions(page, surveyId);
  const freeQuestion = questions.find((q) => q.type === 'free_text');
  const multiQuestion = questions.find((q) => q.type === 'multi_select');
  expect(freeQuestion, 'survey must contain a free_text question').toBeTruthy();
  expect(multiQuestion, 'survey must contain a multi_select question').toBeTruthy();

  const textArea = page.getByTestId(`answer-text-${freeQuestion.id}`);
  await expect(textArea).toBeVisible();
  await expect(page.getByTestId(`answer-ms-${multiQuestion.id}`).first()).toBeVisible();

  // Empty submit -> inline error on every unanswered question, no navigation.
  await page.getByTestId('submit-response-button').click();
  await expect(page.getByTestId(`error-question-${freeQuestion.id}`)).toBeVisible();
  await expect(page.getByTestId(`error-question-${multiQuestion.id}`)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/surveys/${surveyId}$`));

  // Character bound: block + inline error beyond 1000 characters.
  await textArea.fill('x'.repeat(1001));
  const typed = await textArea.inputValue();
  if (typed.length > 1000) {
    await page.getByTestId('submit-response-button').click();
    await expect(page.getByTestId(`error-question-${freeQuestion.id}`)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/surveys/${surveyId}$`));
  } else {
    expect(typed).toHaveLength(1000);
  }

  await textArea.fill(text);

  const card = page.getByTestId(`question-card-${multiQuestion.position}`);
  for (const label of labels) {
    await card.getByLabel(label).check();
  }

  await page.getByTestId('submit-response-button').click();
  await expect(page).toHaveURL(/\/responses\/\d+$/);
  await expect(page.getByText(/Your response was recorded/i)).toBeVisible();

  return { freeQuestion, multiQuestion };
}

test('TC-F07-12a: create form offers the four question types with free_text and multi_select editors and rejects invalid selection bounds', async ({
  page,
}) => {
  await loginAs(page, OWNER_EMAIL);
  await page.goto('/owner/surveys/new');

  const select = typeSelect(page, 0);
  await expect(select).toBeVisible();
  const values = await select.locator('option').evaluateAll((opts) => opts.map((o) => o.value));
  expect(values).toEqual(
    expect.arrayContaining(['single_choice', 'rating', 'free_text', 'multi_select']),
  );

  await select.selectOption('free_text');
  await expect(page.getByTestId('option-input-0-0')).toHaveCount(0);

  await select.selectOption('multi_select');
  await expect(page.getByTestId('option-input-0-0')).toBeVisible();
  await expect(page.getByTestId('q-mmin-0')).toBeVisible();
  await expect(page.getByTestId('q-mmax-0')).toBeVisible();

  await page.getByTestId('survey-title-input').fill('F-07 Bounds Fixture');
  await page.getByTestId('question-text-0').fill(MULTI_QUESTION);
  await page.getByTestId('option-input-0-0').fill(OPTION_LABELS[0]);
  await page.getByTestId('option-input-0-1').fill(OPTION_LABELS[1]);
  await page.getByTestId('q-mmin-0').fill('3');
  await page.getByTestId('q-mmax-0').fill('1');
  await page.getByTestId('submit-survey-btn').click();

  await expect(page).toHaveURL(/\/owner\/surveys\/new/);
  const item = page.getByTestId('question-item-0');
  await expect(item.getByText(/must|invalid/i).first()).toBeVisible();
});

test('TC-F07-12b: respondent answer form renders a textarea and checkbox group with inline errors and accepts a valid submission', async ({
  page,
}) => {
  const surveyId = await createAndPublishNewTypeSurvey(page, 'F-07 E2E Answer Fixture');

  await logout(page);
  await loginAs(page, RESPONDENT_EMAIL);
  await answerWithNewTypes(page, surveyId, {
    text: FREE_TEXT_ANSWER,
    labels: [OPTION_LABELS[0], OPTION_LABELS[2]],
  });
});

test('TC-F07-12c: owner summary shows multi_select count/percent rows, a free_text answer count, no raw text and the empty state before responses', async ({
  page,
}) => {
  const surveyId = await createAndPublishNewTypeSurvey(page, 'F-07 E2E Summary Fixture');
  const ownerRes = await page.request.get(`/api/owner/surveys/${surveyId}`);
  expect(ownerRes.status()).toBe(200);
  const questions = (await ownerRes.json()).survey.questions;
  const freeQuestion = questions.find((q) => q.type === 'free_text');
  const multiQuestion = questions.find((q) => q.type === 'multi_select');
  expect(freeQuestion).toBeTruthy();
  expect(multiQuestion).toBeTruthy();

  // Empty state before any response.
  await page.goto(`/owner/surveys/${surveyId}/summary`);
  await expect(page.getByText('No responses yet')).toBeVisible();
  await expect(page.getByTestId('summary-error')).toHaveCount(0);

  await logout(page);
  await loginAs(page, RESPONDENT_EMAIL);
  await answerWithNewTypes(page, surveyId, {
    text: FREE_TEXT_ANSWER,
    labels: [OPTION_LABELS[0], OPTION_LABELS[2]],
  });

  await logout(page);
  await loginAs(page, OWNER_EMAIL);
  await page.goto(`/owner/surveys/${surveyId}/summary`);

  await expect(page.getByTestId('summary-response-count')).toHaveText('1 response');
  await expect(page.getByTestId('summary-error')).toHaveCount(0);

  const git = multiQuestion.options.find((o) => o.label === OPTION_LABELS[0]);
  const testing = multiQuestion.options.find((o) => o.label === OPTION_LABELS[1]);
  const ciCd = multiQuestion.options.find((o) => o.label === OPTION_LABELS[2]);
  expect(git).toBeTruthy();
  expect(testing).toBeTruthy();
  expect(ciCd).toBeTruthy();

  await expect(page.getByTestId(`ms-count-${git.id}`)).toHaveText('1');
  await expect(page.getByTestId(`ms-percent-${git.id}`)).toHaveText('100.0%');
  await expect(page.getByTestId(`ms-count-${testing.id}`)).toHaveText('0');
  await expect(page.getByTestId(`ms-percent-${testing.id}`)).toHaveText('0.0%');
  await expect(page.getByTestId(`ms-count-${ciCd.id}`)).toHaveText('1');
  await expect(page.getByTestId(`ms-percent-${ciCd.id}`)).toHaveText('100.0%');

  await expect(page.getByTestId(`ft-answer-count-${freeQuestion.id}`)).toHaveText(/1 answer/);

  await expect(page.getByText(FREE_TEXT_ANSWER)).toHaveCount(0);
});
