import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const RESPONDENT1 = 'respondent1@example.test';

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email, password = SEED_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return cookieFrom(res);
}

async function createSurvey(cookie, body) {
  const res = await request(app).post('/api/owner/surveys').set('Cookie', cookie).send(body);
  expect(res.status).toBe(201);
  expect(res.body.survey).toBeDefined();
  return res.body.survey;
}

async function publishSurvey(cookie, surveyId) {
  const res = await request(app)
    .post(`/api/owner/surveys/${surveyId}/publish`)
    .set('Cookie', cookie);
  expect(res.status).toBe(200);
  return res.body.survey;
}

async function submitAnswers(cookie, surveyId, answers) {
  return request(app)
    .post(`/api/surveys/${surveyId}/responses`)
    .set('Cookie', cookie)
    .send({ answers });
}

async function expectZeroRows(surveyId) {
  expect(await prisma.response.count({ where: { surveyId } })).toBe(0);
  expect(await prisma.answer.count()).toBe(0);
  expect(await prisma.answerOption.count()).toBe(0);
}

function expectValidation422(res, label) {
  expect(res.status, `${label} must be rejected with 422`).toBe(422);
  expect(res.body.error?.code).toBe('VALIDATION_ERROR');
  expect(Array.isArray(res.body.error?.fields)).toBe(true);
  expect(res.body.error.fields.length).toBeGreaterThan(0);
}

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-07 multi_select selection edge cases', () => {
  it('TC-F07-14: submit optionIds [] (below the default minSelections=1) -> 422 VALIDATION_ERROR with fields[] and zero rows stored', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey(ownerCookie, {
      title: 'F-07 Empty Selection Survey',
      description: 'multi_select with default bounds',
      questions: [
        {
          text: 'Which topics did you like?',
          type: 'multi_select',
          options: ['Git', 'Testing', 'CI/CD'],
        },
      ],
    });
    await publishSurvey(ownerCookie, survey.id);
    const question = survey.questions[0];

    const respondentCookie = await loginUser(RESPONDENT1);
    const res = await submitAnswers(respondentCookie, survey.id, [
      { questionId: question.id, optionIds: [] },
    ]);

    expectValidation422(res, 'empty optionIds []');
    await expectZeroRows(survey.id);
  });

  it('TC-F07-15: option id belonging to another question of the same survey and option id of another survey -> 422 with fields[] and zero rows each; a valid selection still passes', async () => {
    const ownerCookie = await loginUser(OWNER1);
    const survey = await createSurvey(ownerCookie, {
      title: 'F-07 Foreign Option Survey',
      description: 'two multi_select questions in one survey',
      questions: [
        { text: 'Topics you liked', type: 'multi_select', options: ['A', 'B'] },
        { text: 'More topics', type: 'multi_select', options: ['C', 'D'] },
      ],
    });
    await publishSurvey(ownerCookie, survey.id);

    const otherSurvey = await createSurvey(ownerCookie, {
      title: 'F-07 Other Survey',
      description: 'multi_select in a different survey',
      questions: [
        { text: 'Other topics', type: 'multi_select', options: ['X', 'Y'] },
      ],
    });
    await publishSurvey(ownerCookie, otherSurvey.id);

    const question = survey.questions[0];
    const otherQuestion = survey.questions[1];
    const optionA = question.options.find((o) => o.label === 'A');
    const optionOfOtherQuestion = otherQuestion.options.find((o) => o.label === 'C');
    const optionOfOtherSurvey = otherSurvey.questions[0].options.find((o) => o.label === 'X');
    expect(optionA).toBeDefined();
    expect(optionOfOtherQuestion).toBeDefined();
    expect(optionOfOtherSurvey).toBeDefined();

    const respondentCookie = await loginUser(RESPONDENT1);
    const answersFor = (firstSelections) => [
      { questionId: question.id, optionIds: firstSelections },
      { questionId: otherQuestion.id, optionIds: [optionOfOtherQuestion.id] },
    ];

    const sameSurvey = await submitAnswers(
      respondentCookie,
      survey.id,
      answersFor([optionOfOtherQuestion.id]),
    );
    expectValidation422(sameSurvey, 'option of another question in the same survey');
    expect(JSON.stringify(sameSurvey.body.error.fields)).toContain('optionIds');
    await expectZeroRows(survey.id);

    const foreignSurvey = await submitAnswers(
      respondentCookie,
      survey.id,
      answersFor([optionOfOtherSurvey.id]),
    );
    expectValidation422(foreignSurvey, 'option of another survey');
    expect(JSON.stringify(foreignSurvey.body.error.fields)).toContain('optionIds');
    await expectZeroRows(survey.id);

    const ok = await submitAnswers(respondentCookie, survey.id, answersFor([optionA.id]));
    expect(ok.status).toBe(201);
    expect(await prisma.response.count({ where: { surveyId: survey.id } })).toBe(1);
    expect(await prisma.answer.count()).toBe(2);
    expect(await prisma.answerOption.count()).toBe(2);
  });
});
