import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harnessPath = path.join(rootDir, 'server', 'tests', 'harness', 'db.js');

const DRAFT_TITLE = 'F-06 E2E Draft A';
const EDIT_TITLE = 'F-06 E2E Draft B';
const DELETE_TITLE = 'F-06 E2E Draft C';
const PUBLISHED_TITLE = 'F-06 E2E Published';
const QUESTION_TEXT = 'Which aspect did you find most valuable?';

// Per-test draft fixtures created straight in the test DB (TC-F06-10a/b/c).
let draftFixture;
let editFixture;
let deleteFixture;
let publishedFixture;

async function loginAs(page, email) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(SEED_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/owner\/surveys/);
}

function choiceSurveyData(ownerId, title, description) {
  return {
    data: {
      ownerId,
      title,
      description,
      status: 'draft',
      mode: 'identified',
      questions: {
        create: [
          {
            position: 1,
            text: QUESTION_TEXT,
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Lectures and Materials' },
                { position: 2, label: 'Hands-on Labs' },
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
  };
}

test.beforeAll(async () => {
  const harness = await import(pathToFileURL(harnessPath).href);
  const { prisma } = harness;

  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
  if (!owner) throw new Error('seeded owner not found');

  draftFixture = await prisma.survey.create(
    choiceSurveyData(owner.id, DRAFT_TITLE, 'F-06 edit fixture'),
  );
  editFixture = await prisma.survey.create(
    choiceSurveyData(owner.id, EDIT_TITLE, 'F-06 save fixture'),
  );
  deleteFixture = await prisma.survey.create(
    choiceSurveyData(owner.id, DELETE_TITLE, 'F-06 duplicate/delete fixture'),
  );
  const publishedArgs = choiceSurveyData(owner.id, PUBLISHED_TITLE, 'F-06 published fixture');
  publishedFixture = await prisma.survey.create({
    ...publishedArgs,
    data: { ...publishedArgs.data, status: 'published', publishedAt: new Date() },
  });
});

test('TC-F06-10a: draft detail renders Edit/Duplicate/Delete, Edit opens the pre-filled edit form; published detail hides the controls', async ({
  page,
}) => {
  await loginAs(page, OWNER_EMAIL);

  await page.goto('/owner/surveys');
  await expect(page.getByRole('link', { name: DRAFT_TITLE })).toBeVisible();
  await expect(page.getByTestId('survey-duplicate').first()).toBeVisible();

  await page.goto(`/owner/surveys/${draftFixture.id}`);
  await expect(page).toHaveURL(new RegExp(`/owner/surveys/${draftFixture.id}$`));
  const edit = page.getByTestId('survey-edit');
  await expect(edit).toBeVisible();
  await expect(page.getByTestId('survey-duplicate')).toBeVisible();
  await expect(page.getByTestId('survey-delete')).toBeVisible();

  await edit.click();
  await expect(page).toHaveURL(new RegExp(`/owner/surveys/${draftFixture.id}/edit$`));
  await expect(page.getByTestId('survey-save')).toBeVisible();
  await expect(page.getByTestId('survey-title-input')).toHaveValue(DRAFT_TITLE);
  await expect(page.getByTestId('question-text-0')).toHaveValue(QUESTION_TEXT);

  await page.goto(`/owner/surveys/${publishedFixture.id}`);
  await expect(page.getByTestId('survey-edit')).toHaveCount(0);
  await expect(page.getByTestId('survey-duplicate')).toHaveCount(0);
  await expect(page.getByTestId('survey-delete')).toHaveCount(0);
});

test('TC-F06-10b: edit form shows inline errors for an invalid save without losing data, then saves and redirects to the detail', async ({
  page,
}) => {
  await loginAs(page, OWNER_EMAIL);
  await page.goto(`/owner/surveys/${editFixture.id}/edit`);

  await expect(page).toHaveURL(new RegExp(`/owner/surveys/${editFixture.id}/edit$`));
  await expect(page.getByTestId('survey-title-input')).toHaveValue(EDIT_TITLE);
  await expect(page.getByTestId('question-text-0')).toHaveValue(QUESTION_TEXT);

  await page.getByTestId('survey-title-input').fill('');
  await page.getByTestId('survey-save').click();

  const titleField = page.getByTestId('survey-title-input').locator('..');
  await expect(titleField.getByText(/required/i)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/owner/surveys/${editFixture.id}/edit$`));
  await expect(page.getByTestId('question-text-0')).toHaveValue(QUESTION_TEXT);

  const newTitle = 'F-06 E2E Edited Title';
  await page.getByTestId('survey-title-input').fill(newTitle);
  await page.getByTestId('survey-save').click();

  await expect(page).toHaveURL(new RegExp(`/owner/surveys/${editFixture.id}$`));
  await expect(page.getByRole('heading', { level: 1, name: newTitle })).toBeVisible();

  await page.goto('/owner/surveys');
  await expect(page.getByRole('link', { name: newTitle })).toBeVisible();
});

test('TC-F06-10c: Duplicate opens a new draft copy; Delete keeps the survey on Cancel and removes it from the list on confirm', async ({
  page,
}) => {
  await loginAs(page, OWNER_EMAIL);
  await page.goto(`/owner/surveys/${deleteFixture.id}`);
  await expect(page).toHaveURL(new RegExp(`/owner/surveys/${deleteFixture.id}$`));

  await page.getByTestId('survey-duplicate').click();
  await expect(page).toHaveURL(new RegExp(`/owner/surveys/\\d+$`));
  const copyId = Number(page.url().match(/\/owner\/surveys\/(\d+)/)[1]);
  expect(copyId).not.toBe(deleteFixture.id);
  await expect(page.getByRole('heading', { level: 1, name: `${DELETE_TITLE} (copy)` })).toBeVisible();
  await expect(page.getByText('draft', { exact: true })).toBeVisible();

  await page.goto(`/owner/surveys/${deleteFixture.id}`);
  await expect(page.getByRole('heading', { level: 1, name: DELETE_TITLE })).toBeVisible();

  await page.getByTestId('survey-delete').click();
  const dialog = page.getByTestId('survey-delete-confirm');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(DELETE_TITLE);
  await dialog.getByRole('button', { name: /cancel/i }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/owner/surveys/${deleteFixture.id}$`));
  await expect(page.getByRole('heading', { level: 1, name: DELETE_TITLE })).toBeVisible();

  await page.getByTestId('survey-delete').click();
  const confirmDialog = page.getByTestId('survey-delete-confirm');
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: /^delete$/i }).click();

  await expect(page).toHaveURL(/\/owner\/surveys$/);
  await expect(page.getByRole('link', { name: DELETE_TITLE, exact: true })).toHaveCount(0);
});
