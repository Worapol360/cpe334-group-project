import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { prisma, resetAndSeed } from '../harness/db.js';

vi.mock('../../src/persistence/surveys.js', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    publishSurveyIfDraft: vi.fn(original.publishSurveyIfDraft),
  };
});

import { createApp } from '../../src/app.js';
import { publishSurveyIfDraft } from '../../src/persistence/surveys.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const OWNER2 = 'owner2@example.test';
const originalPublishSurveyIfDraft = publishSurveyIfDraft.getMockImplementation();
const createdSurveyIds = [];
let fixtureNumber = 0;

const QUESTIONS = [
  {
    position: 1,
    text: 'Choose one option',
    type: 'single_choice',
    options: {
      create: [
        { position: 1, label: 'Option A' },
        { position: 2, label: 'Option B' },
      ],
    },
  },
  { position: 2, text: 'Rate the experience', type: 'rating' },
  { position: 3, text: 'What should change?', type: 'free_text' },
  {
    position: 4,
    text: 'Choose multiple options',
    type: 'multi_select',
    minSelections: 1,
    maxSelections: 2,
    options: {
      create: [
        { position: 1, label: 'Topic A' },
        { position: 2, label: 'Topic B' },
      ],
    },
  },
];

function uniqueTitle() {
  fixtureNumber += 1;
  return `TC-INT-20 publish-delete ${Date.now()}-${fixtureNumber}`;
}

async function login(email) {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email, password: SEED_PASSWORD });
  expect(response.status).toBe(200);
  const cookies = response.headers['set-cookie'];
  return Array.isArray(cookies) ? cookies[0] : cookies;
}

async function createDraft(ownerEmail = OWNER1) {
  const owner = await prisma.user.findUnique({ where: { email: ownerEmail } });
  expect(owner).not.toBeNull();
  const survey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: uniqueTitle(),
      description: 'Publish/delete race fixture',
      status: 'draft',
      mode: 'identified',
      eligibilityMode: 'all',
      questions: { create: QUESTIONS },
    },
  });
  createdSurveyIds.push(survey.id);
  return survey;
}

beforeEach(async () => {
  createdSurveyIds.length = 0;
  publishSurveyIfDraft.mockReset();
  publishSurveyIfDraft.mockImplementation(originalPublishSurveyIfDraft);
  await resetAndSeed();
});

afterEach(async () => {
  publishSurveyIfDraft.mockReset();
  publishSurveyIfDraft.mockImplementation(originalPublishSurveyIfDraft);
  if (createdSurveyIds.length > 0) {
    await prisma.survey.deleteMany({ where: { id: { in: createdSurveyIds } } });
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('TC-INT-20: publish/delete race distinguishes missing surveys from invalid state', () => {
  it('returns 404 when a delete commits immediately before the conditional publish update', async () => {
    const ownerCookie = await login(OWNER1);
    const survey = await createDraft();
    let deleteTriggered = false;

    publishSurveyIfDraft.mockImplementation(async (tx, id, publishedAt) => {
      if (id === survey.id && !deleteTriggered) {
        deleteTriggered = true;
        await prisma.survey.delete({ where: { id } });
      }
      return originalPublishSurveyIfDraft(tx, id, publishedAt);
    });

    const response = await request(app)
      .post(`/api/owner/surveys/${survey.id}/publish`)
      .set('Cookie', ownerCookie);

    expect(deleteTriggered).toBe(true);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(await prisma.survey.findUnique({ where: { id: survey.id } })).toBeNull();
    expect(await prisma.question.count({ where: { surveyId: survey.id } })).toBe(0);
  });

  it('preserves existing publish statuses and F-06 other-owner privacy', async () => {
    const ownerCookie = await login(OWNER1);
    const otherOwnerCookie = await login(OWNER2);
    const survey = await createDraft();

    const otherOwnerPublish = await request(app)
      .post(`/api/owner/surveys/${survey.id}/publish`)
      .set('Cookie', otherOwnerCookie);
    expect(otherOwnerPublish.status).toBe(403);

    const otherOwnerDuplicate = await request(app)
      .post(`/api/owner/surveys/${survey.id}/duplicate`)
      .set('Cookie', otherOwnerCookie);
    expect(otherOwnerDuplicate.status).toBe(404);
    expect((await prisma.survey.findUnique({ where: { id: survey.id } })).status).toBe('draft');

    const firstPublish = await request(app)
      .post(`/api/owner/surveys/${survey.id}/publish`)
      .set('Cookie', ownerCookie);
    expect(firstPublish.status).toBe(200);

    const secondPublish = await request(app)
      .post(`/api/owner/surveys/${survey.id}/publish`)
      .set('Cookie', ownerCookie);
    expect(secondPublish.status).toBe(409);
    expect(secondPublish.body.error.code).toBe('INVALID_STATE_TRANSITION');

    const deletedSurvey = await createDraft();
    await prisma.survey.delete({ where: { id: deletedSurvey.id } });
    const missingPublish = await request(app)
      .post(`/api/owner/surveys/${deletedSurvey.id}/publish`)
      .set('Cookie', ownerCookie);
    expect(missingPublish.status).toBe(404);
    expect(missingPublish.body.error.code).toBe('NOT_FOUND');
  });
});
