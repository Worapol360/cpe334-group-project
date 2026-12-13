import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER_EMAIL = 'owner1@example.test';
const createdSurveyIds = [];

const ORIGINAL_QUESTIONS = [
  {
    position: 1,
    text: 'Original choice',
    type: 'single_choice',
    options: {
      create: [
        { position: 1, label: 'Option A' },
        { position: 2, label: 'Option B' },
      ],
    },
  },
  { position: 2, text: 'Original rating', type: 'rating' },
  { position: 3, text: 'Original free text', type: 'free_text' },
  {
    position: 4,
    text: 'Original multi select',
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

function editedDefinition(title) {
  return {
    title,
    description: 'Edited definition for publish race regression',
    questions: [
      { text: 'Edited choice', type: 'single_choice', options: ['Edited A', 'Edited B'] },
      { text: 'Edited rating', type: 'rating' },
      { text: 'Edited free text', type: 'free_text' },
      {
        text: 'Edited multi select',
        type: 'multi_select',
        options: ['Edited topic A', 'Edited topic B'],
        minSelections: 1,
        maxSelections: 2,
      },
    ],
  };
}

function questionContent(questions) {
  return questions.map((question) => ({
    text: question.text,
    type: question.type,
    options: (question.options || []).map((option) =>
      typeof option === 'string' ? option : option.label,
    ),
    minSelections: question.minSelections ?? null,
    maxSelections: question.maxSelections ?? null,
  }));
}

function surveyContent(survey) {
  return {
    title: survey.title,
    description: survey.description,
    questions: questionContent(survey.questions),
  };
}

async function loginOwner() {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email: OWNER_EMAIL, password: SEED_PASSWORD });
  expect(response.status).toBe(200);
  const cookie = response.headers['set-cookie'];
  return Array.isArray(cookie) ? cookie[0] : cookie;
}

async function createDraft(index) {
  const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
  expect(owner).not.toBeNull();
  const survey = await prisma.survey.create({
    data: {
      ownerId: owner.id,
      title: `TC-INT-19 draft ${Date.now()}-${index}`,
      description: 'Original definition for publish race regression',
      status: 'draft',
      mode: 'identified',
      eligibilityMode: 'all',
      questions: { create: ORIGINAL_QUESTIONS },
    },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      },
    },
  });
  createdSurveyIds.push(survey.id);
  return survey;
}

async function loadSurvey(id) {
  return prisma.survey.findUnique({
    where: { id },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      },
    },
  });
}

beforeEach(async () => {
  createdSurveyIds.length = 0;
  await resetAndSeed();
});

afterEach(async () => {
  if (createdSurveyIds.length > 0) {
    await prisma.survey.deleteMany({ where: { id: { in: createdSurveyIds } } });
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('TC-INT-19: publish remains successful during concurrent draft edits', () => {
  it('publishes each of 20 fresh drafts while a valid edit commits or loses the draft guard', async () => {
    const cookie = await loginOwner();
    const outcomes = [];

    for (let index = 0; index < 20; index += 1) {
      const original = await createDraft(index + 1);
      const originalDefinition = surveyContent(original);
      const edit = editedDefinition(`TC-INT-19 edited ${Date.now()}-${index + 1}`);
      const [editResult, publishResult] = await Promise.all([
        request(app)
          .put(`/api/owner/surveys/${original.id}`)
          .set('Cookie', cookie)
          .send(edit),
        request(app)
          .post(`/api/owner/surveys/${original.id}/publish`)
          .set('Cookie', cookie),
      ]);

      outcomes.push({
        index,
        originalDefinition,
        edit,
        editResult,
        publishResult,
        finalSurvey: await loadSurvey(original.id),
      });
    }

    for (const outcome of outcomes) {
      expect([200, 409], `iteration ${outcome.index + 1}: edit status`).toContain(
        outcome.editResult.status,
      );
      expect(
        outcome.publishResult.status,
        `iteration ${outcome.index + 1}: ${JSON.stringify(outcome.publishResult.body)}`,
      ).toBe(200);
      expect(outcome.finalSurvey).not.toBeNull();
      expect(outcome.finalSurvey.status).toBe('published');

      if (outcome.editResult.status === 200) {
        expect(surveyContent(outcome.finalSurvey)).toEqual(surveyContent(outcome.edit));
      } else {
        expect(outcome.editResult.body.error.code).toBe('INVALID_STATE_TRANSITION');
        expect(surveyContent(outcome.finalSurvey)).toEqual(outcome.originalDefinition);
      }
    }
  });
});
