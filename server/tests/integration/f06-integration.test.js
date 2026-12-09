import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';

const DRAFT_TITLE = 'Quarterly Team Feedback';
const FAULT = 'injected fault on the 2nd question re-insert';

const EDITED_BODY = {
  title: 'Course CPE334 feedback (week 11)',
  description: 'Revised',
  questions: [
    {
      text: 'Pick the best topic',
      type: 'single_choice',
      options: ['Git', 'Testing', 'CI/CD'],
    },
    { text: 'Rate the lab', type: 'rating' },
  ],
};

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return cookieFrom(res);
}

async function getSeedSurvey(title) {
  return prisma.survey.findFirst({
    where: { title },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      },
    },
  });
}

async function snapshotSurvey(surveyId) {
  const survey = await prisma.survey.findUnique({ where: { id: surveyId } });
  const questions = await prisma.question.findMany({
    where: { surveyId },
    orderBy: { position: 'asc' },
    include: { options: { orderBy: { position: 'asc' } } },
  });
  const responses = await prisma.response.count({ where: { surveyId } });
  if (!survey) return { survey: null, questions: [], responses };
  return {
    survey: {
      title: survey.title,
      description: survey.description,
      status: survey.status,
      mode: survey.mode,
      publishedAt: survey.publishedAt ? survey.publishedAt.toISOString() : null,
    },
    questions: questions.map((q) => ({
      id: q.id,
      position: q.position,
      text: q.text,
      type: q.type,
      options: q.options.map((o) => ({ id: o.id, position: o.position, label: o.label })),
    })),
    responses,
  };
}

beforeEach(async () => {
  await resetAndSeed();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-06 Draft Survey Management Integration Tests', () => {
  it('TC-F06-09: fault injected on the 2nd question re-insert of an edit -> safe error envelope and the original structure intact (atomic rollback)', async () => {
    const cookie = await loginUser(OWNER1);
    const survey = await getSeedSurvey(DRAFT_TITLE);
    expect(survey).not.toBeNull();
    const before = await snapshotSurvey(survey.id);

    const originalTransaction = prisma.$transaction.bind(prisma);
    let questionWrites = 0;

    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback) =>
      originalTransaction(async (tx) => {
        const originalCreate = tx.question.create.bind(tx);
        const originalCreateMany = tx.question.createMany.bind(tx);

        tx.question.create = async (...args) => {
          questionWrites += 1;
          if (questionWrites >= 2) throw new Error(FAULT);
          return originalCreate(...args);
        };

        tx.question.createMany = async (args) => {
          const size = Array.isArray(args?.data) ? args.data.length : 1;
          questionWrites += Math.max(size, 1);
          if (questionWrites >= 2) throw new Error(FAULT);
          return originalCreateMany(args);
        };

        return callback(tx);
      }),
    );

    const res = await request(app)
      .put(`/api/owner/surveys/${survey.id}`)
      .set('Cookie', cookie)
      .send(EDITED_BODY);

    expect(res.status).toBe(500);
    expect(res.body.error?.code).toBe('INTERNAL_ERROR');
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toMatch(/\n\s*at\s/);
    expect(serialized).not.toContain('.js:');
    expect(serialized).not.toContain('SELECT');

    expect(await snapshotSurvey(survey.id)).toEqual(before);
  });
});
