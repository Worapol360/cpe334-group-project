import { describe, expect, it } from 'vitest';

async function loadCsvHelpers() {
  return import('../../src/api/routes/ownerSurveys.js');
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

describe('F-13 CSV encoder and formula-protection helper unit tests', () => {
  it('TC-F13-09: neutralizeFormula prefixes =, +, - and @ after leading spaces/tabs and leaves every other cell unchanged', async () => {
    const { neutralizeFormula } = await loadCsvHelpers();
    expect(typeof neutralizeFormula).toBe('function');

    const table = [
      ['=1+1', "'=1+1"],
      ['+42', "'+42"],
      ['-42', "'-42"],
      ['@mention', "'@mention"],
      [' =1+1', "' =1+1"],
      ['\t+1', "'\t+1"],
      ['  -12.5', "'  -12.5"],
      ['\t\t@x', "'\t\t@x"],
      ['-', "'-"],
      ['+', "'+"],
      ['=a,b"z', '\'=a,b"z'],
      ['-5 and +6', '\'-5 and +6'],
      ['hello', 'hello'],
      ['5', '5'],
      ['1-1', '1-1'],
      [' normal', ' normal'],
      ['', ''],
      ['สวัสดี', 'สวัสดี'],
      [' สวัสดี', ' สวัสดี'],
    ];

    for (const [input, expected] of table) {
      expect(neutralizeFormula(input)).toBe(expected);
    }
  });

  it('TC-F13-09: encodeCsvCell neutralizes then RFC 4180-quotes so a parser recovers the guarded logical cell', async () => {
    const { encodeCsvCell } = await loadCsvHelpers();
    expect(typeof encodeCsvCell).toBe('function');

    const table = [
      ['plain text', 'plain text'],
      ['hello', 'hello'],
      ['1-1', '1-1'],
      ['a,b', 'a,b'],
      ['say "hi"', 'say "hi"'],
      ['line1\nline2', 'line1\nline2'],
      ['line1\r\nline2', 'line1\r\nline2'],
      ['=1+1', "'=1+1"],
      ['  =SUM(A1)', "'  =SUM(A1)"],
      ['\t@mention', "'\t@mention"],
      ['-5', "'-5"],
      ['+42', "'+42"],
      ['สวัสดี, ครับ', 'สวัสดี, ครับ'],
      ['สวัสดี, "ใหม่"\r\nบรรทัดสอง', 'สวัสดี, "ใหม่"\r\nบรรทัดสอง'],
    ];

    for (const [input, expected] of table) {
      const encoded = encodeCsvCell(input);
      const records = parseCsv(encoded);
      expect(records).toHaveLength(1);
      expect(records[0]).toHaveLength(1);
      expect(records[0][0]).toBe(expected);
    }

    expect(encodeCsvCell('')).toBe('');
  });

  it('TC-F13-09: encoded cells never inject extra records or columns for comma, quote, CRLF and formula values', async () => {
    const { encodeCsvCell } = await loadCsvHelpers();
    expect(typeof encodeCsvCell).toBe('function');

    const inputs = [
      'a,b',
      'say "hi"',
      'line1\r\nline2',
      '=a,b',
      '  =cmd,"x"',
      '\t@SUM(A1:B2),2',
      '-1,2',
      'สวัสดี, "ครับ"\r\nใหม่',
    ];

    for (const input of inputs) {
      const records = parseCsv(encodeCsvCell(input));
      expect(records).toHaveLength(1);
      expect(records[0]).toHaveLength(1);
    }
  });
});
