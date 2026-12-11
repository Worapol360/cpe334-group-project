import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const OWNER_EMAIL = 'owner1@example.test';
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-09 owner survey detail contract', () => {
  it('TC-F09-15: owner detail exposes eligibility only in the contract representation', async () => {
    const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
    if (!owner) throw new Error('Seed owner not found');
    const survey = await prisma.survey.create({
      data: {
        ownerId: owner.id,
        title: 'TC-F09-15 owner detail contract',
        description: 'Contract fixture',
        status: 'draft',
        mode: 'identified',
      },
    });

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: OWNER_EMAIL, password: SEED_PASSWORD });
    expect(login.status).toBe(200);
    const detail = await request(app)
      .get(`/api/owner/surveys/${survey.id}`)
      .set('Cookie', cookieFrom(login));

    expect(detail.status).toBe(200);
    const result = detail.body.survey;
    expect(Object.keys(result).sort()).toEqual(
      [
        'closedAt',
        'createdAt',
        'description',
        'eligibility',
        'id',
        'mode',
        'ownerId',
        'publishedAt',
        'questions',
        'status',
        'title',
      ].sort(),
    );
    expect(result.eligibility).toEqual({ mode: 'all', respondentIds: [] });
    expect(result).not.toHaveProperty('eligibilityMode');
    expect(result).not.toHaveProperty('eligibilities');
  });
});
