import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardImportFileProblem, parseCardImport } from '../shared/card-import.js';
import { CARD_IMPORT_LIMITS } from '../shared/constants.js';

test('accepts both supported JSON shapes and ignores unknown review fields', () => {
  const arrayShape = parseCardImport(JSON.stringify([
    { polish: ' dom ', english: ' house ', name: 'ignored', rating: 6, nextReviewAt: '2027-01-01' },
  ]));
  assert.equal(arrayShape.error, null);
  assert.deepEqual(arrayShape.cards.map(({ front, back }) => ({ front, back })), [{ front: 'dom', back: 'house' }]);

  const objectShape = parseCardImport(JSON.stringify({
    name: 'ignored',
    description: 'ignored',
    cards: [{ polish: 'kot', english: 'cat', progress: { rating: 6 } }],
  }));
  assert.equal(objectShape.error, null);
  assert.deepEqual(objectShape.cards.map(({ front, back }) => ({ front, back })), [{ front: 'kot', back: 'cat' }]);
});

test('accepts a UTF-8 BOM and normalizes Polish text to NFC', () => {
  const parsed = parseCardImport('\uFEFF[{"polish":"o\\u0301s","english":"bear"}]');
  assert.equal(parsed.error, null);
  assert.equal(parsed.cards[0].front, 'ós');
  assert.equal(parsed.cards[0].front.normalize('NFC'), parsed.cards[0].front);
});

test('reports invalid card indexes for missing and empty sides', () => {
  const parsed = parseCardImport(JSON.stringify([
    { polish: '', english: 'house' },
    { polish: 'dom', english: '  ' },
    { polish: 42, english: 'cat' },
  ]));
  assert.deepEqual(parsed.problems.map(({ index }) => index), [1, 2, 3]);
  assert.match(parsed.problems[0].reason, /polskiej/);
  assert.match(parsed.problems[1].reason, /angielskiej/);
});

test('enforces the shared per-side text limit', () => {
  const valid = parseCardImport(JSON.stringify([{
    polish: 'ą'.repeat(CARD_IMPORT_LIMITS.fieldLength),
    english: 'house',
  }]));
  assert.equal(valid.problems.length, 0);

  const invalid = parseCardImport(JSON.stringify([{
    polish: 'ą'.repeat(CARD_IMPORT_LIMITS.fieldLength + 1),
    english: 'house',
  }]));
  assert.deepEqual(invalid.problems.map(({ index }) => index), [1]);
  assert.match(invalid.problems[0].reason, /maksymalnie 2000 znaków/);
});

test('detects trimmed, case-insensitive duplicates in the file and existing deck', () => {
  const parsed = parseCardImport(JSON.stringify([
    { polish: 'dom', english: 'house' },
    { polish: ' DOM ', english: 'HOUSE' },
    { polish: 'kot', english: 'cat' },
  ]), {
    existingCards: [{ front: ' KOT ', back: 'Cat' }],
  });
  assert.deepEqual(parsed.duplicates, [
    { index: 2, source: 'file', duplicateOfIndex: 1 },
    { index: 3, source: 'deck' },
  ]);
});

test('rejects invalid JSON, unsupported top-level data, empty lists, oversized input and card counts', () => {
  const invalidJson = parseCardImport('secret content that is not JSON');
  assert.match(invalidJson.error, /prawidłowego JSON-a/);
  assert.equal(invalidJson.error.includes('secret content'), false);

  assert.match(parseCardImport('{"cards":{}}').error, /listą fiszek/);
  assert.match(parseCardImport('[]').error, /nie zawiera żadnych fiszek/);
  assert.match(parseCardImport(' '.repeat(CARD_IMPORT_LIMITS.fileSizeBytes + 1)).error, /2 MB/);

  const oversizedList = JSON.stringify(Array.from({ length: CARD_IMPORT_LIMITS.cards + 1 }, () => ({
    polish: 'a',
    english: 'b',
  })));
  assert.match(parseCardImport(oversizedList).error, /maksymalnie 5000 fiszek/);
});

test('validates a JSON file type and keeps HTML-looking text as plain card data', () => {
  assert.equal(cardImportFileProblem({ name: 'cards.txt', type: 'text/plain', size: 10 }), 'Wybierz plik z rozszerzeniem .json.');
  assert.match(cardImportFileProblem({
    name: 'cards.json',
    type: 'application/json',
    size: CARD_IMPORT_LIMITS.fileSizeBytes + 1,
  }), /maksymalnie 2 MB/);
  assert.equal(cardImportFileProblem({ name: 'cards.json', type: '', size: 10 }), null);
  assert.equal(cardImportFileProblem({ name: 'cards.json', type: 'application/octet-stream', size: 10 }), null);

  const markup = '<script>alert(1)</script>';
  const parsed = parseCardImport(JSON.stringify([{ polish: markup, english: 'plain text' }]));
  assert.equal(parsed.cards[0].front, markup);
});
