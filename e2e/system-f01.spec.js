/**
 * TC-E2E-05 — regression for UAT finding F-01 (Lab 6 Part D).
 *
 * Owner (owner2) opening /surveys by URL must be blocked by the frontend
 * route guard and see the Not Allowed page, not the respondent view.
 * Same assertion style as TC-E2E-03 in system.spec.js.
 */
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER2_EMAIL = 'owner2@example.test';
const RESPONDENT_EMAIL = 'respondent1@example.test';
const PUB_SURVEY_TITLE = 'Course CPE334 Feedback';

/* ------------------------------------------------------------------ */
/*  Helpers (same as system.spec.js)                                  */
/* ------------------------------------------------------------------ */
async function loginAs(page, email) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
}

async function logout(page) {
  await page.getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login/);
}

/* ================================================================== */
/*  TC-E2E-05  Role restriction: owner → respondent area               */
/* ================================================================== */
test('TC-E2E-05 owner opening /surveys sees Not Allowed (regression for UAT finding F-01)', async ({
  page,
}) => {
  // 1. Obtain the seeded published survey id through the existing helpers
  await loginAs(page, RESPONDENT_EMAIL);
  await expect(page).toHaveURL(/\/surveys/);
  const surveyLink = page.getByRole('link', { name: PUB_SURVEY_TITLE });
  const surveyHref = await surveyLink.getAttribute('href');
  await logout(page);

  // 2. Log in as the seeded owner (owner2)
  await loginAs(page, OWNER2_EMAIL);
  await expect(page).toHaveURL(/\/owner\/surveys/);

  // 3. Navigate directly to the respondent area
  await page.goto('/surveys');

  // 4. Not Allowed page is shown (same assertion style as TC-E2E-03)
  await expect(page.getByRole('heading', { name: 'Not allowed' })).toBeVisible();
  await expect(page.getByText('You do not have permission to view this page.')).toBeVisible();

  // 5. Respondent "Published surveys" content is NOT visible
  await expect(page.getByRole('heading', { name: 'Published surveys' })).toHaveCount(0);

  // 6. No API permission error text is shown on the page
  await expect(page.getByText('You do not have permission to perform this action')).toHaveCount(0);
  await expect(page.getByTestId('error-message')).toHaveCount(0);

  // 7. Same guard also protects /surveys/:id (role="respondent" in App.jsx)
  await page.goto(surveyHref);
  await expect(page.getByRole('heading', { name: 'Not allowed' })).toBeVisible();
  await expect(page.getByText('You do not have permission to view this page.')).toBeVisible();
});
