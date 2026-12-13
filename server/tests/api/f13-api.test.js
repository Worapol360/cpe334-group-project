import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { prisma, resetAndSeed } from '../harness/db.js';
import { createApp } from '../../src/app.js';

const app = createApp();
const SEED_PASSWORD = process.env.SEED_PASSWORD || 'change-me';
const OWNER1 = 'owner1@example.test';
const OWNER2 = 'owner2@example.test';
const RESPONDENT1 = 'respondent1@example.test';
const RESPONDENT2 = 'respondent2@example.test';

function cookieFrom(res) {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw[0] : raw;
}

async function loginUser(email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: SEED_PASSWORD });
  expect(res.status).toBe(200);
  return cookieFrom(res);
}

async function findUser(email) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error(`Seed user not found: ${email}`);
  return user;
}

function exportRequest(surveyId, cookie, { raw = false, query } = {}) {
  const req = request(app).get(`/api/owner/surveys/${surveyId}/export.csv`);
  if (query) req.query(query);
  if (cookie) req.set('Cookie', cookie);
  if (raw) {
    req.buffer(true).parse((res, callback) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(chunks)));
    });
  }
  return req;
}

function parseCsv(text) {
  const records = [];
  let record = [];
  let field = '';
  let inQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      inQuotes = true;
    } else if (char === ',') {
      record.push(field);
      field = '';
    } else if (char === '\r' && text[index + 1] === '\n') {
      record.push(field);
      field = '';
      records.push(record);
      record = [];
      index += 1;
    } else if (char === '\n' || char === '\r') {
      record.push(field);
      field = '';
      records.push(record);
      record = [];
    } else {
      field += char;
    }
  }
  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}

function decodeExport(res) {
  expect(Buffer.isBuffer(res.body)).toBe(true);
  const buffer = res.body;
  expect([buffer[0], buffer[1], buffer[2]]).toEqual([0xef, 0xbb, 0xbf]);
  const text = buffer.toString('utf8').replace(/^\ufeff/, '');
  return { text, rows: parseCsv(text) };
}

async function createAllTypeSurvey({
  title = 'TC-F13 all answer types',
  status = 'published',
  mode = 'identified',
  ownerEmail = OWNER1,
} = {}) {
  const owner = await findUser(ownerEmail);
  return prisma.survey.create({
    data: {
      ownerId: owner.id,
      title,
      description: 'TC-F13 fixture',
      status,
      mode,
      publishedAt: status === 'draft' ? null : new Date('2026-12-01T10:00:00.000Z'),
      closedAt: status === 'closed' ? new Date('2026-12-02T10:00:00.000Z') : null,
      questions: {
        create: [
          {
            position: 1,
            text: 'Pick a topic',
            type: 'single_choice',
            options: {
              create: [
                { position: 1, label: 'Git' },
                { position: 2, label: 'Testing' },
                { position: 3, label: 'CI/CD' },
              ],
            },
          },
          { position: 2, text: 'Rate the lab', type: 'rating' },
          {
            position: 3,
            text: 'Select topics',
            type: 'multi_select',
            minSelections: 1,
            maxSelections: 3,
            options: {
              create: [
                { position: 1, label: 'Git' },
                { position: 2, label: 'Testing' },
                { position: 3, label: 'CI/CD' },
              ],
            },
          },
          { position: 4, text: 'What should improve?', type: 'free_text' },
        ],
      },
    },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      },
    },
  });
}

async function submitAllTypes(
  survey,
  { email = RESPONDENT1, singleIndex = 1, rating = 4, multiIndexes = [0, 2], freeText = 'lab was useful' } = {},
) {
  const cookie = await loginUser(email);
  const [single, ratingQ, multi, textQ] = survey.questions;
  const res = await request(app)
    .post(`/api/surveys/${survey.id}/responses`)
    .set('Cookie', cookie)
    .send({
      answers: [
        { questionId: single.id, optionId: single.options[singleIndex].id },
        { questionId: ratingQ.id, ratingValue: rating },
        { questionId: multi.id, optionIds: multiIndexes.map((index) => multi.options[index].id) },
        { questionId: textQ.id, text: freeText },
      ],
    });
  expect(res.status).toBe(201);
  return res;
}

const IDENTITY_HEADER = ['respondent_id', 'respondent_name', 'respondent_email', 'submitted_at'];

beforeEach(async () => {
  await resetAndSeed();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('F-13 CSV export API tests', () => {
  it('TC-F13-01: identified export returns BOM, CRLF, identity headers then ordered question columns with stored answer values', async () => {
    const survey = await createAllTypeSurvey({ title: 'TC-F13-01 identified export' });
    await submitAllTypes(survey, {
      email: RESPONDENT1,
      singleIndex: 0,
      rating: 3,
      multiIndexes: [0, 1],
      freeText: 'first comment',
    });
    await submitAllTypes(survey, {
      email: RESPONDENT2,
      singleIndex: 2,
      rating: 5,
      multiIndexes: [2],
      freeText: 'second comment',
    });
    const ownerCookie = await loginUser(OWNER1);

    const res = await exportRequest(survey.id, ownerCookie, { raw: true });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(`attachment; filename="survey-${survey.id}-results.csv"`);
    expect(res.headers['cache-control']).toContain('no-store');

    const { text, rows } = decodeExport(res);
    expect(rows).toHaveLength(3);
    expect(text.endsWith('\r\n')).toBe(true);
    expect(/(^|[^\r])\n/.test(text)).toBe(false);
    expect(/\r(?!\n)/.test(text)).toBe(false);

    const [single, ratingQ, multi, textQ] = survey.questions;
    expect(rows[0]).toEqual([...IDENTITY_HEADER, single.text, ratingQ.text, multi.text, textQ.text]);

    const stored = await prisma.response.findMany({
      where: { surveyId: survey.id },
      include: {
        respondent: true,
        answers: { include: { option: true, answerOptions: { include: { option: true } } } },
      },
      orderBy: { id: 'asc' },
    });
    expect(stored).toHaveLength(2);
    for (const response of stored) {
      const row = rows.find((candidate) => candidate[2] === response.respondent.email);
      expect(row).toBeDefined();
      expect(row[0]).toBe(String(response.respondent.id));
      expect(row[1]).toBe(response.respondent.displayName);
      expect(row[3]).toBe(response.submittedAt.toISOString());
      const byQuestion = new Map(response.answers.map((answer) => [answer.questionId, answer]));
      expect(row[4]).toBe(byQuestion.get(single.id).option.label);
      expect(row[5]).toBe(String(byQuestion.get(ratingQ.id).ratingValue));
      const multiAnswer = byQuestion.get(multi.id);
      const multiLabels = multiAnswer.answerOptions
        .map((entry) => ({ label: entry.option.label, position: entry.option.position }))
        .sort((left, right) => left.position - right.position)
        .map((entry) => entry.label);
      expect(row[6]).toBe(multiLabels.join('; '));
      expect(row[7]).toBe(byQuestion.get(textQ.id).textValue);
    }
  });

  it('TC-F13-01: Content-Disposition uses survey-{id}-results.csv and never the raw survey title with quotes, slashes or CRLF', async () => {
    const owner = await findUser(OWNER1);
    const nastyTitle = '"ห้าม"/ข้าม\r\nบรรทัด "พิเศษ"';
    const survey = await prisma.survey.create({
      data: {
        ownerId: owner.id,
        title: nastyTitle,
        status: 'published',
        mode: 'identified',
        publishedAt: new Date('2026-12-01T10:00:00.000Z'),
        questions: {
          create: [
            {
              position: 1,
              text: 'Pick one',
              type: 'single_choice',
              options: {
                create: [
                  { position: 1, label: 'A' },
                  { position: 2, label: 'B' },
                ],
              },
            },
          ],
        },
      },
    });
    const ownerCookie = await loginUser(OWNER1);

    const res = await exportRequest(survey.id, ownerCookie, { raw: true });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe(`attachment; filename="survey-${survey.id}-results.csv"`);
    const headerBlob = Object.values(res.headers).join('\n');
    expect(headerBlob).not.toContain('ห้าม');
    expect(headerBlob).not.toContain('ข้าม');
    expect(headerBlob).not.toContain('บรรทัด');
    decodeExport(res);
  });

  it('TC-F13-02: anonymous export contains only question columns and answer cells with no identity, participation or time field', async () => {
    const survey = await createAllTypeSurvey({
      title: 'TC-F13-02 anonymous export',
      mode: 'anonymous',
    });
    await submitAllTypes(survey, {
      email: RESPONDENT1,
      singleIndex: 0,
      rating: 2,
      multiIndexes: [1],
      freeText: 'first comment',
    });
    await submitAllTypes(survey, {
      email: RESPONDENT2,
      singleIndex: 1,
      rating: 4,
      multiIndexes: [0, 2],
      freeText: 'second comment',
    });
    const ownerCookie = await loginUser(OWNER1);

    const res = await exportRequest(survey.id, ownerCookie, { raw: true });
    expect(res.status).toBe(200);
    const { rows } = decodeExport(res);

    const questionTexts = survey.questions.map((question) => question.text);
    expect(rows[0]).toEqual(questionTexts);

    const [anonCount] = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS count FROM anonymous_responses WHERE survey_id = ${survey.id}
    `;
    expect(anonCount.count).toBe(2);
    expect(rows).toHaveLength(anonCount.count + 1);

    const allCells = rows.flat();
    for (const cell of allCells) {
      expect(cell).not.toMatch(/respondent|participation|submitted|email|@example\.test/i);
      expect(cell).not.toMatch(/^\d{4}-\d{2}-\d{2}/);
    }
    for (const cell of allCells) {
      expect([RESPONDENT1, RESPONDENT2]).not.toContain(cell);
      expect(['Respondent One', 'Respondent Two']).not.toContain(cell);
    }
    expect(rows[0].join('|')).not.toMatch(/_id|name|email|submitted_at/i);
  });

  it('TC-F13-03: published and closed surveys with zero responses return a complete header row only', async () => {
    const ownerCookie = await loginUser(OWNER1);

    for (const status of ['published', 'closed']) {
      const survey = await createAllTypeSurvey({ title: `TC-F13-03 ${status} empty`, status });
      const res = await exportRequest(survey.id, ownerCookie, { raw: true });
      expect(res.status).toBe(200);
      const { text, rows } = decodeExport(res);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toEqual([
        ...IDENTITY_HEADER,
        'Pick a topic',
        'Rate the lab',
        'Select topics',
        'What should improve?',
      ]);
      expect(text.endsWith('\r\n')).toBe(true);
      expect(/(^|[^\r])\n/.test(text)).toBe(false);
      expect(/\r(?!\n)/.test(text)).toBe(false);
    }
  });

  it('TC-F13-04: Thai text, comma, quotes and CR/LF survive RFC 4180 escaping and multi-select uses "; " in option position order', async () => {
    const owner = await findUser(OWNER1);
    const survey = await prisma.survey.create({
      data: {
        ownerId: owner.id,
        title: 'TC-F13-04 escaping fixture',
        description: 'TC-F13-04 fixture',
        status: 'published',
        mode: 'identified',
        publishedAt: new Date('2026-12-01T10:00:00.000Z'),
        questions: {
          create: [
            {
              position: 1,
              text: 'เรื่องที่ชอบ',
              type: 'single_choice',
              options: {
                create: [
                  { position: 1, label: 'ไก่, หมู' },
                  { position: 2, label: 'ผัก' },
                ],
              },
            },
            {
              position: 2,
              text: 'หัวข้อที่เลือก',
              type: 'multi_select',
              minSelections: 1,
              maxSelections: 2,
              options: {
                create: [
                  { position: 2, label: 'ครั้งที่สอง' },
                  { position: 1, label: 'แรก, "หนึ่ง"' },
                ],
              },
            },
            { position: 3, text: 'ความคิดเห็น', type: 'free_text' },
          ],
        },
      },
      include: {
        questions: {
          orderBy: { position: 'asc' },
          include: { options: { orderBy: { position: 'asc' } } },
        },
      },
    });
    const [single, multi, textQ] = survey.questions;
    expect(multi.options[0].position).toBe(1);
    expect(multi.options[0].id).toBeGreaterThan(multi.options[1].id);
    const freeText = 'สวัสดี, "นี่คือ คอมเมนต์"\nบรรทัดใหม่';

    const cookie = await loginUser(RESPONDENT1);
    const submitted = await request(app)
      .post(`/api/surveys/${survey.id}/responses`)
      .set('Cookie', cookie)
      .send({
        answers: [
          { questionId: single.id, optionId: single.options[0].id },
          {
            questionId: multi.id,
            optionIds: [multi.options[1].id, multi.options[0].id],
          },
          { questionId: textQ.id, text: freeText },
        ],
      });
    expect(submitted.status).toBe(201);

    const ownerCookie = await loginUser(OWNER1);
    const res = await exportRequest(survey.id, ownerCookie, { raw: true });
    expect(res.status).toBe(200);
    const { text, rows } = decodeExport(res);

    expect(rows).toHaveLength(2);
    expect(text).toContain('"ไก่, หมู"');
    expect(text).toContain('""นี่คือ');

    const header = rows[0];
    const singleCell = rows[1][header.indexOf(single.text)];
    const multiCell = rows[1][header.indexOf(multi.text)];
    const freeCell = rows[1][header.indexOf(textQ.text)];
    expect(singleCell).toBe('ไก่, หมู');
    expect(multiCell).toBe('แรก, "หนึ่ง"; ครั้งที่สอง');
    expect(freeCell).toBe(freeText);
    expect(freeCell).toContain('สวัสดี');
  });

  it('TC-F13-05: formula prefixes are apostrophe-guarded before quoting while non-matching values stay unchanged', async () => {
    const owner = await findUser(OWNER1);
    const survey = await prisma.survey.create({
      data: {
        ownerId: owner.id,
        title: 'TC-F13-05 formula fixture',
        description: 'TC-F13-05 fixture',
        status: 'published',
        mode: 'identified',
        publishedAt: new Date('2026-12-01T10:00:00.000Z'),
        questions: {
          create: [
            {
              position: 1,
              text: 'Pick an option',
              type: 'single_choice',
              options: {
                create: [
                  { position: 1, label: '-negative' },
                  { position: 2, label: 'plain' },
                ],
              },
            },
            { position: 2, text: '=SUM(A1:A2)', type: 'free_text' },
            { position: 3, text: 'Notes', type: 'free_text' },
          ],
        },
      },
      include: {
        questions: {
          orderBy: { position: 'asc' },
          include: { options: { orderBy: { position: 'asc' } } },
        },
      },
    });
    const [optionQuestion, headerQuestion, notesQuestion] = survey.questions;
    const apiValues = ['=1+1', '+12345', 'hello', '1-1'];
    const directValues = ['  -5', '\t@mention'];
    const allValues = [...apiValues, ...directValues];
    const expected = ["'=1+1", "'+12345", 'hello', '1-1', "'  -5", "'\t@mention"];
    const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
    const submitters = await Promise.all(
      allValues.map((_, index) =>
        prisma.user.create({
          data: {
            email: `tc-f13-05-${index + 1}@example.test`,
            displayName: `TC-F13-05 Respondent ${index + 1}`,
            role: 'respondent',
            passwordHash,
          },
        }),
      ),
    );

    for (const [index, value] of apiValues.entries()) {
      const login = await request(app).post('/api/auth/login').send({
        email: submitters[index].email,
        password: SEED_PASSWORD,
      });
      expect(login.status).toBe(200);
      const submitted = await request(app)
        .post(`/api/surveys/${survey.id}/responses`)
        .set('Cookie', cookieFrom(login))
        .send({
          answers: [
            { questionId: optionQuestion.id, optionId: optionQuestion.options[0].id },
            { questionId: headerQuestion.id, text: value },
            { questionId: notesQuestion.id, text: value },
          ],
        });
      expect(submitted.status).toBe(201);
    }

    for (const [offset, value] of directValues.entries()) {
      const respondent = submitters[apiValues.length + offset];
      const response = await prisma.response.create({
        data: {
          surveyId: survey.id,
          respondentId: respondent.id,
          submittedAt: new Date('2026-12-03T10:00:00.000Z'),
        },
      });
      await prisma.answer.create({
        data: { responseId: response.id, questionId: optionQuestion.id, optionId: optionQuestion.options[0].id },
      });
      await prisma.answer.create({
        data: { responseId: response.id, questionId: headerQuestion.id, textValue: value },
      });
      await prisma.answer.create({
        data: { responseId: response.id, questionId: notesQuestion.id, textValue: value },
      });
    }

    const ownerCookie = await loginUser(OWNER1);
    const res = await exportRequest(survey.id, ownerCookie, { raw: true });
    expect(res.status).toBe(200);
    const { rows } = decodeExport(res);
    expect(rows).toHaveLength(allValues.length + 1);

    const header = rows[0];
    expect(header[4 + survey.questions.findIndex((question) => question.id === headerQuestion.id)]).toBe(
      "'=SUM(A1:A2)",
    );
    expect(header[4 + survey.questions.findIndex((question) => question.id === notesQuestion.id)]).toBe('Notes');

    const notesIndex = header.indexOf('Notes');
    const optionIndex = header.indexOf('Pick an option');
    const dataRows = rows.slice(1);
    for (const row of dataRows) {
      expect(row[optionIndex]).toBe("'-negative");
    }
    const notesCells = dataRows.map((row) => row[notesIndex]).sort();
    expect(notesCells).toEqual([...expected].sort());
    expect(dataRows.some((row) => row[notesIndex] === '=1+1')).toBe(false);
    expect(dataRows.some((row) => row[notesIndex] === "'=1+1")).toBe(true);
  });

  it('TC-F13-07: owner 200; other Owner, unknown, Respondent and anonymous receive 404/404/403/401 with no CSV or private data', async () => {
    const survey = await createAllTypeSurvey({ title: 'TC-F13-07 access matrix' });
    await submitAllTypes(survey, { email: RESPONDENT1, freeText: 'access-matrix-secret' });
    const ownerCookie = await loginUser(OWNER1);
    const owner2Cookie = await loginUser(OWNER2);
    const respondentCookie = await loginUser(RESPONDENT1);

    const ok = await exportRequest(survey.id, ownerCookie, { raw: true });
    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toContain('text/csv');
    decodeExport(ok);

    const denied = [
      [await exportRequest(survey.id, owner2Cookie), 404, 'NOT_FOUND'],
      [await exportRequest(999999999, ownerCookie), 404, 'NOT_FOUND'],
      [await exportRequest(survey.id, respondentCookie), 403, 'FORBIDDEN'],
      [await exportRequest(survey.id, null), 401, 'UNAUTHENTICATED'],
    ];
    for (const [res, status, code] of denied) {
      expect(res.status).toBe(status);
      expect(res.body.error?.code).toBe(code);
      expect(res.headers['content-type'] ?? '').not.toContain('text/csv');
      const blob = JSON.stringify(res.body);
      expect(blob).not.toContain('access-matrix-secret');
      expect(blob).not.toContain('Pick a topic');
      expect(blob).not.toContain(RESPONDENT1);
      expect(blob).not.toContain('Respondent One');
    }
  });

  it('TC-F13-08: draft 409 INVALID_STATE_TRANSITION, published and closed 200, unknown/non-numeric/other owner 404', async () => {
    const draft = await createAllTypeSurvey({ title: 'TC-F13-08 draft', status: 'draft' });
    const published = await createAllTypeSurvey({ title: 'TC-F13-08 published' });
    const closed = await createAllTypeSurvey({ title: 'TC-F13-08 closed', status: 'closed' });
    const other = await createAllTypeSurvey({ title: 'TC-F13-08 other owner', ownerEmail: OWNER2 });
    const ownerCookie = await loginUser(OWNER1);

    const draftRes = await exportRequest(draft.id, ownerCookie);
    expect(draftRes.status).toBe(409);
    expect(draftRes.body.error?.code).toBe('INVALID_STATE_TRANSITION');
    expect(draftRes.headers['content-type'] ?? '').not.toContain('text/csv');

    for (const survey of [published, closed]) {
      const res = await exportRequest(survey.id, ownerCookie, { raw: true });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
      decodeExport(res);
    }

    for (const id of [999999999, '12abc', '-1']) {
      const res = await exportRequest(id, ownerCookie);
      expect(res.status).toBe(404);
      expect(res.body.error?.code).toBe('NOT_FOUND');
      expect(res.headers['content-type'] ?? '').not.toContain('text/csv');
    }

    const otherRes = await exportRequest(other.id, ownerCookie);
    expect(otherRes.status).toBe(404);
    expect(otherRes.body.error?.code).toBe('NOT_FOUND');
    expect(otherRes.headers['content-type'] ?? '').not.toContain('text/csv');
  });

  it('TC-F13-10: one response stays one CSV row with all four question types in their columns', async () => {
    const survey = await createAllTypeSurvey({ title: 'TC-F13-10 row per response' });
    await submitAllTypes(survey, {
      email: RESPONDENT1,
      singleIndex: 1,
      rating: 4,
      multiIndexes: [0, 2],
      freeText: 'row per response',
    });
    await submitAllTypes(survey, {
      email: RESPONDENT2,
      singleIndex: 0,
      rating: 2,
      multiIndexes: [1],
      freeText: 'second row',
    });
    const ownerCookie = await loginUser(OWNER1);

    const res = await exportRequest(survey.id, ownerCookie, { raw: true });
    expect(res.status).toBe(200);
    const { rows } = decodeExport(res);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).toHaveLength(8);
    }

    const header = rows[0];
    const emailIndex = header.indexOf('respondent_email');
    const singleIndex = header.indexOf('Pick a topic');
    const ratingIndex = header.indexOf('Rate the lab');
    const multiIndex = header.indexOf('Select topics');
    const textIndex = header.indexOf('What should improve?');
    const row1 = rows.find((row) => row[emailIndex] === RESPONDENT1);
    const row2 = rows.find((row) => row[emailIndex] === RESPONDENT2);
    expect(row1).toBeDefined();
    expect(row2).toBeDefined();
    expect(row1[singleIndex]).toBe('Testing');
    expect(row1[ratingIndex]).toBe('4');
    expect(row1[multiIndex]).toBe('Git; CI/CD');
    expect(row1[multiIndex].split('; ')).toHaveLength(2);
    expect(row1[textIndex]).toBe('row per response');
    expect(row2[singleIndex]).toBe('Git');
    expect(row2[ratingIndex]).toBe('2');
    expect(row2[multiIndex]).toBe('Testing');
    expect(row2[textIndex]).toBe('second row');
  });

  it('TC-F13-12: unsupported query parameters return 422 VALIDATION_ERROR with fields[] and no CSV body', async () => {
    const survey = await createAllTypeSurvey({ title: 'TC-F13-12 query params' });
    await submitAllTypes(survey, { email: RESPONDENT1, freeText: 'unsupported-query-secret' });
    const ownerCookie = await loginUser(OWNER1);

    for (const query of [{ page: 0 }, { foo: 'bar' }]) {
      const res = await exportRequest(survey.id, ownerCookie, { query });
      expect(res.status).toBe(422);
      expect(res.body.error?.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(res.body.error?.fields)).toBe(true);
      expect(res.body.error.fields.length).toBeGreaterThan(0);
      expect(res.headers['content-type'] ?? '').not.toContain('text/csv');
      const blob = JSON.stringify(res.body);
      expect(blob).not.toContain('unsupported-query-secret');
      expect(blob).not.toContain('respondent_id');
    }
  });
});
