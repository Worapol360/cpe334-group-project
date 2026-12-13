import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const OWNER2 = 'owner2@example.test';

const DRAFT_TITLE = 'Quarterly Team Feedback';
const EDITED_TITLE = 'Course CPE334 feedback (week 11)';

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return cookieFrom(res);
}

async function getSeedSurvey(title) {
  return prisma.survey.findFirst({ where: { title } });
}

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-06 client-sent ownerId/status/mode/role on PUT are ignored', () => {
  it('TC-F06-12: PUT carrying another owner\'s ownerId, status "published", mode "anonymous" and role "admin" -> 200 with the edit applied, but ownerId/status/mode/publishedAt and user roles unchanged in the DB', async () => {
    const cookie = await loginUser(OWNER1);
    const owner1 = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const owner2 = await prisma.user.findUnique({ where: { email: OWNER2 } });
    expect(owner1).not.toBeNull();
    expect(owner2).not.toBeNull();

    const survey = await getSeedSurvey(DRAFT_TITLE);
    expect(survey).not.toBeNull();
    expect(survey.ownerId).toBe(owner1.id);

    const owner1SurveysBefore = await prisma.survey.count({ where: { ownerId: owner1.id } });
    const owner2SurveysBefore = await prisma.survey.count({ where: { ownerId: owner2.id } });

    const res = await request(app)
      .put(`/api/owner/surveys/${survey.id}`)
      .set('Cookie', cookie)
      .send({
        title: EDITED_TITLE,
        description: 'Edited while trying to smuggle owner/status fields',
        questions: [
          {
            text: 'Pick the best topic',
            type: 'single_choice',
            options: ['Git', 'Testing', 'CI/CD'],
          },
          { text: 'Rate the lab', type: 'rating' },
        ],
        ownerId: owner2.id,
        status: 'published',
        mode: 'anonymous',
        role: 'admin',
      });

    expect(res.status).toBe(200);
    expect(res.body.survey).toBeDefined();
    expect(res.body.survey.id).toBe(survey.id);
    expect(res.body.survey.title).toBe(EDITED_TITLE);
    expect(res.body.survey.ownerId).toBe(owner1.id);
    expect(res.body.survey.status).toBe('draft');
    expect(res.body.survey.mode).toBe('identified');
    expect(res.body.survey.publishedAt).toBeNull();
    expect(res.body.survey.questions).toHaveLength(2);

    const dbSurvey = await prisma.survey.findUnique({ where: { id: survey.id } });
    expect(dbSurvey).not.toBeNull();
    expect(dbSurvey.title).toBe(EDITED_TITLE);
    expect(dbSurvey.ownerId).toBe(owner1.id);
    expect(dbSurvey.status).toBe('draft');
    expect(dbSurvey.mode).toBe('identified');
    expect(dbSurvey.publishedAt).toBeNull();

    expect(await prisma.survey.count({ where: { ownerId: owner1.id } })).toBe(owner1SurveysBefore);
    expect(await prisma.survey.count({ where: { ownerId: owner2.id } })).toBe(owner2SurveysBefore);

    const owner1After = await prisma.user.findUnique({ where: { email: OWNER1 } });
    const owner2After = await prisma.user.findUnique({ where: { email: OWNER2 } });
    expect(owner1After.role).toBe('owner');
    expect(owner2After.role).toBe('owner');
  });
});
