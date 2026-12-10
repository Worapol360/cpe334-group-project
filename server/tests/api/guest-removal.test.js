import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

// Pin the runtime environment BEFORE config/app load: the removed guest
// preview must be unreachable even in its only former operating mode
// (development/test + X-Dev-Client header).
process.env.APP_ENV = 'development';

const { prisma, resetAndSeed } = await import('../harness/db.js');
const { config } = await import('../../src/config.js');
const { createApp } = await import('../../src/app.js');

const app = createApp();
const PUBLISHED_TITLE = 'Course CPE334 Feedback';

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function getPublishedSurvey() {
  const survey = await prisma.survey.findFirst({
    where: { title: PUBLISHED_TITLE, status: 'published' },
  });
  expect(survey).not.toBeNull();
  return survey;
}

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Guest preview and password fallback removal (PR #81)', () => {
  it('TC-PR81-01: POST /api/auth/guest with X-Dev-Client: 1 -> 404, no guest user and no session row', async () => {
    const usersBefore = await prisma.user.count();
    const sessionsBefore = await prisma.session.count();

    const res = await request(app)
      .post('/api/auth/guest')
      .set('X-Dev-Client', '1');

    expect(res.status).toBe(404);
    expect(res.body.error?.code).toBe('NOT_FOUND');

    expect(await prisma.user.count()).toBe(usersBefore);
    expect(await prisma.session.count()).toBe(sessionsBefore);
    expect(
      await prisma.user.findUnique({ where: { email: 'guest@example.test' } }),
    ).toBeNull();
  });

  it('TC-PR81-02: GET /api/surveys/{id} without a session but with X-Dev-Client: 1 -> 401, not 200', async () => {
    const survey = await getPublishedSurvey();

    const res = await request(app)
      .get(`/api/surveys/${survey.id}`)
      .set('X-Dev-Client', '1');

    expect(res.status).toBe(401);
    expect(res.body.error?.code).toBe('UNAUTHENTICATED');
    expect(res.body.survey).toBeUndefined();
  });

  it('TC-PR81-03: a non-bcrypt passwordHash cannot log in with the seed password -> 401 and no session row', async () => {
    const email = 'legacy-hash@example.test';
    const user = await prisma.user.create({
      data: {
        email,
        displayName: 'Legacy Hash User',
        role: 'respondent',
        passwordHash: 'not-a-real-hash',
      },
    });

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email, password: config.seedPassword });

    expect(res.status).toBe(401);
    expect(res.body.error?.code).toBe('INVALID_CREDENTIALS');
    expect(cookieFrom(res)).toBeUndefined();

    const sessions = await prisma.session.findMany({ where: { userId: user.id } });
    expect(sessions).toHaveLength(0);
  });

  it('TC-PR81-04 (sanity): unauthenticated GET /api/surveys/{id} without the header -> 401; a Respondent session -> 200', async () => {
    const survey = await getPublishedSurvey();

    const anonymous = await request(app).get(`/api/surveys/${survey.id}`);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error?.code).toBe('UNAUTHENTICATED');

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'respondent1@example.test', password: config.seedPassword });
    expect(login.status).toBe(200);

    const asRespondent = await request(app)
      .get(`/api/surveys/${survey.id}`)
      .set('Cookie', cookieFrom(login));
    expect(asRespondent.status).toBe(200);
    expect(asRespondent.body.survey.id).toBe(survey.id);
  });
});
