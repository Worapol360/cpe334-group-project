import { expect, test } from '@playwright/test';

const OWNER_EMAIL = 'owner1@example.test';
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const ALL_TITLE = 'TC-F09-13 default eligibility survey';
const SELECTED_TITLE = 'TC-F09-14 failed eligibility survey';
const EDITED_TITLE = 'TC-F09-14 edited after eligibility failure';

async function loginAsOwner(page) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(OWNER_EMAIL);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/owner\/surveys/);
}

async function fillDefinition(page, title) {
  await page.getByTestId('survey-title-input').fill(title);
  await page.getByTestId('question-text-0').fill('How was your experience?');
  await page.getByTestId('option-input-0-0').fill('Good');
  await page.getByTestId('option-input-0-1').fill('Needs improvement');
}

async function ownerSurveys(page) {
  const response = await page.request.get('/api/owner/surveys');
  expect(response.status()).toBe(200);
  return (await response.json()).surveys;
}

test('TC-F09-13: default all eligibility creates a survey without an eligibility PUT', async ({
  page,
}) => {
  await loginAsOwner(page);
  const before = await ownerSurveys(page);
  let eligibilityPutCount = 0;
  page.on('request', (request) => {
    if (
      request.method() === 'PUT' &&
      /\/api\/owner\/surveys\/\d+\/eligibility$/.test(request.url())
    ) {
      eligibilityPutCount += 1;
    }
  });

  await page.goto('/owner/surveys/new');
  await fillDefinition(page, ALL_TITLE);
  const createResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith('/api/owner/surveys'),
  );
  await page.getByTestId('submit-survey-btn').click();
  const createResponse = await createResponsePromise;
  expect(createResponse.status()).toBe(201);
  const created = (await createResponse.json()).survey;

  await expect(page).toHaveURL(`/owner/surveys/${created.id}`);
  expect(eligibilityPutCount).toBe(0);
  const after = await ownerSurveys(page);
  expect(after.filter((survey) => !before.some((item) => item.id === survey.id))).toHaveLength(1);
  const detailResponse = await page.request.get(`/api/owner/surveys/${created.id}`);
  expect((await detailResponse.json()).survey.eligibility.mode).toBe('all');
});

test('TC-F09-14: failed selected eligibility PUT recovers to edit without duplicating the survey', async ({
  page,
}) => {
  await loginAsOwner(page);
  const before = await ownerSurveys(page);
  await page.goto('/owner/surveys/new');

  const respondentsResponse = await page.request.get('/api/owner/surveys/respondents');
  expect(respondentsResponse.status()).toBe(200);
  const { respondents } = await respondentsResponse.json();
  expect(respondents.length).toBeGreaterThan(0);
  await page.getByTestId('elig-mode-selected').check();
  await page.getByTestId(`elig-option-${respondents[0].id}`).check();
  await fillDefinition(page, SELECTED_TITLE);

  await page.route('**/api/owner/surveys/*/eligibility', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'TEST_FAILURE', message: 'Forced failure' } }),
      });
      return;
    }
    await route.continue();
  });

  const createResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith('/api/owner/surveys'),
  );
  await page.getByTestId('submit-survey-btn').click();
  const createResponse = await createResponsePromise;
  expect(createResponse.status()).toBe(201);
  const created = (await createResponse.json()).survey;

  await expect(page).toHaveURL(`/owner/surveys/${created.id}/edit`);
  await expect(page.getByTestId('eligibility-save-error')).toContainText(
    /survey was created, but the eligibility setting was not saved/i,
  );

  await page.getByTestId('survey-title-input').fill(EDITED_TITLE);
  await page.getByTestId('survey-save').click();
  await expect(page).toHaveURL(`/owner/surveys/${created.id}`);

  const after = await ownerSurveys(page);
  expect(after.filter((survey) => !before.some((item) => item.id === survey.id))).toHaveLength(1);
  expect(after.filter((survey) => survey.id === created.id)).toHaveLength(1);
  const detailResponse = await page.request.get(`/api/owner/surveys/${created.id}`);
  const detail = (await detailResponse.json()).survey;
  expect(detail.title).toBe(EDITED_TITLE);
  expect(detail.questions[0].text).toBe('How was your experience?');
});
