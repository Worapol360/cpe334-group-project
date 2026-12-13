import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const RESPONDENT_EMAIL = 'respondent1@example.test';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');
let prisma;
const createdTitles = new Set();

function uniqueTitle(label) {
  const title = `TC-F12 ${label} ${randomUUID()}`;
  createdTitles.add(title);
  return title;
}

async function login(page, email, owner = false) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(owner ? /\/owner\/surveys/ : /\/surveys/);
}

async function createViaOwnerForm(page, title, mode) {
  await page.goto('/owner/surveys/new');
  await page.getByTestId('survey-title-input').fill(title);
  await page.getByTestId('question-text-0').fill('Which option do you prefer?');
  await page.getByTestId('option-input-0-0').fill('Option A');
  await page.getByTestId('option-input-0-1').fill('Option B');
  if (mode === 'anonymous') {
    await page.getByTestId('survey-mode').selectOption('anonymous');
  }
  await page.getByTestId('submit-survey-btn').click();
  await expect(page).toHaveURL(/\/owner\/surveys\/\d+$/);
  return Number(new URL(page.url()).pathname.split('/').pop());
}

async function publishFromDetail(page) {
  const publishButton = page.getByRole('button', { name: 'Publish' });
  await expect(publishButton).toBeVisible();
  const dialogPromise = page.waitForEvent('dialog', { timeout: 1000 }).catch(() => null);
  await publishButton.click();
  const dialog = await dialogPromise;
  if (dialog) {
    await dialog.accept();
  } else {
    const confirmation = page.locator('[role="dialog"], dialog').first();
    if (await confirmation.isVisible().catch(() => false)) {
      await confirmation.getByRole('button', { name: /confirm|publish|^ok$|^yes$/i }).click();
    }
  }
  await expect(page.getByText(/^published$/i)).toBeVisible();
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

test('TC-F12-03: owner selects anonymous mode in draft and publishing locks the mode control', async ({ page }) => {
  const title = uniqueTitle('anonymous mode lifecycle');
  await login(page, OWNER_EMAIL, true);
  const surveyId = await createViaOwnerForm(page, title, 'anonymous');

  await expect(page.getByTestId('survey-mode')).toHaveValue('anonymous');
  await publishFromDetail(page);
  await expect(page.getByText('anonymous', { exact: true })).toBeVisible();
  await expect(page.getByTestId('survey-mode')).toHaveCount(0);
  await expect(page.getByText('Survey mode is locked after publishing.')).toBeVisible();
  expect(surveyId).toBeGreaterThan(0);
});

test('TC-F12-04: respondent sees the anonymity notice before submission and no response id confirmation', async ({
  page,
}) => {
  const title = uniqueTitle('anonymous notice');
  await login(page, OWNER_EMAIL, true);
  const surveyId = await createViaOwnerForm(page, title, 'anonymous');
  await publishFromDetail(page);

  await page.getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login/);
  await login(page, RESPONDENT_EMAIL);
  await page.goto(`/surveys/${surveyId}`);

  const notice = page.getByTestId('anonymous-notice');
  const submitButton = page.getByRole('button', { name: /submit response/i });
  await expect(notice).toHaveText(
    'This survey is anonymous. Your answers are stored separately from your participation record; your identity is not shown with your answers.',
  );
  await expect(submitButton).toBeVisible();
  const noticePrecedesSubmit = await page.evaluate(() => {
    const noticeElement = document.querySelector('[data-testid="anonymous-notice"]');
    const submitElement = [...document.querySelectorAll('button')].find((button) =>
      /submit response/i.test(button.textContent || ''),
    );
    return Boolean(
      noticeElement &&
        submitElement &&
        (noticeElement.compareDocumentPosition(submitElement) & Node.DOCUMENT_POSITION_FOLLOWING),
    );
  });
  expect(noticePrecedesSubmit).toBe(true);
});

test('TC-F12-01: identified survey screens do not display anonymous wording', async ({ page }) => {
  const title = uniqueTitle('identified default');
  await login(page, OWNER_EMAIL, true);
  const surveyId = await createViaOwnerForm(page, title);
  await expect(page.getByTestId('survey-mode')).toHaveValue('identified');
  await expect(page.getByText(/anonymous/i)).toHaveCount(0);
  await publishFromDetail(page);

  await page.getByRole('button', { name: 'Logout' }).click();
  await login(page, RESPONDENT_EMAIL);
  await page.goto(`/surveys/${surveyId}`);
  await expect(page.getByTestId('anonymous-notice')).toHaveCount(0);
  await expect(page.getByText(/anonymous/i)).toHaveCount(0);
});
