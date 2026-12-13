/**
 * F-13 CSV export encoding (pure module).
 *
 * Rules from docs/sprints/sprint-3/api-spec.md §F-13:
 *  - formula guard: if the first non-space/tab character is =, +, - or @,
 *    prefix the whole cell with one apostrophe (value otherwise untouched);
 *  - RFC 4180 quoting: quote cells containing comma, double quote, CR or LF
 *    and double embedded quotes;
 *  - records joined with CRLF; the document is UTF-8 with a BOM.
 */

export const IDENTITY_COLUMNS = [
  'respondent_id',
  'respondent_name',
  'respondent_email',
  'submitted_at',
];

const FORMULA_PREFIXES = new Set(['=', '+', '-', '@']);

export function neutralizeFormula(cell) {
  const value = cell === null || cell === undefined ? '' : String(cell);
  let index = 0;
  while (index < value.length && (value[index] === ' ' || value[index] === '\t')) {
    index += 1;
  }
  if (index >= value.length) return value;
  return FORMULA_PREFIXES.has(value[index]) ? `'${value}` : value;
}

export function encodeCsvCell(cell) {
  const guarded = neutralizeFormula(cell);
  if (guarded === '') return '';
  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

export function buildCsv(records) {
  const body = records
    .map((record) => record.map((cell) => encodeCsvCell(cell)).join(','))
    .join('\r\n');
  return `\ufeff${body}\r\n`;
}

export function exportFilename(surveyId) {
  return `survey-${surveyId}-results.csv`;
}

function answerCell(question, answer) {
  if (!answer) return '';
  if (question.type === 'single_choice') {
    return answer.option?.label ?? '';
  }
  if (question.type === 'rating') {
    return answer.ratingValue === null || answer.ratingValue === undefined
      ? ''
      : String(answer.ratingValue);
  }
  if (question.type === 'free_text') {
    return answer.textValue ?? '';
  }
  if (question.type === 'multi_select') {
    return (answer.answerOptions ?? [])
      .slice()
      .sort((left, right) => left.option.position - right.option.position)
      .map((entry) => entry.option.label)
      .join('; ');
  }
  return '';
}

export function buildSurveyCsv({ mode, questions, responses }) {
  const questionHeaders = questions.map((question) => question.text);
  const header = mode === 'anonymous'
    ? questionHeaders
    : [...IDENTITY_COLUMNS, ...questionHeaders];

  const records = [header];
  for (const response of responses) {
    const cells = mode === 'anonymous'
      ? []
      : [
          String(response.respondent.id),
          response.respondent.displayName,
          response.respondent.email,
          response.submittedAt.toISOString(),
        ];
    const answersByQuestion = new Map(
      response.answers.map((answer) => [answer.questionId, answer]),
    );
    for (const question of questions) {
      cells.push(answerCell(question, answersByQuestion.get(question.id)));
    }
    records.push(cells);
  }

  return buildCsv(records);
}
