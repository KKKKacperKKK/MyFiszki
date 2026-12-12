import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accounts, startFixture } from './isolation/harness.js';

test('card import is atomic, scoped to the owner, and creates due cards without progress', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-29T00:30:00.000Z') });
  const fixture = await startFixture();
  t.after(() => fixture.stop());
  const { db, request, signIn } = fixture;

  async function createDeck(token, name) {
    const response = await request('POST', '/api/decks', { token, json: { name } });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body.deck.id;
  }

  const { token: ownerToken } = await signIn();
  const { token: otherToken } = await signIn(accounts[1]);
  const ownerDeckId = await createDeck(ownerToken, 'JSON import owner');
  const otherDeckId = await createDeck(otherToken, 'JSON import other');

  const imported = await request('POST', `/api/decks/${ownerDeckId}/cards/import`, {
    token: ownerToken,
    text: JSON.stringify({
      cards: [
        { polish: 'dom', english: 'house', rating: 6, progress: { rating: 6 }, name: 'ignored' },
        { polish: 'kot', english: 'cat' },
        { polish: '<script>alert(1)</script>', english: '<b>tekst</b>' },
      ],
    }),
  });
  assert.equal(imported.status, 201, JSON.stringify(imported.body));
  assert.deepEqual(imported.body, { added: 3, skipped: 0 });

  const loaded = await request('GET', `/api/decks/${ownerDeckId}`, { token: ownerToken });
  assert.equal(loaded.status, 200, JSON.stringify(loaded.body));
  assert.deepEqual(
    loaded.body.cards.map(({ front, back }) => [front, back]),
    [
      ['dom', 'house'],
      ['kot', 'cat'],
      ['<script>alert(1)</script>', '<b>tekst</b>'],
    ],
  );
  const cardIds = loaded.body.cards.map(({ id }) => id);
  const progressRows = await db.all('SELECT card_id FROM learning_progress WHERE card_id IN (?, ?, ?)', ...cardIds);
  assert.deepEqual(progressRows, []);
  const dueLesson = await request('GET', `/api/decks/${ownerDeckId}/lesson`, { token: ownerToken });
  assert.equal(dueLesson.status, 200, JSON.stringify(dueLesson.body));
  assert.equal(dueLesson.body.cards.length, 6, 'all imported cards should be due in both directions');

  const duplicateSource = JSON.stringify([
    { polish: 'DOM', english: 'HOUSE' },
    { polish: 'pies', english: 'dog' },
  ]);
  const refusedDuplicates = await request('POST', `/api/decks/${ownerDeckId}/cards/import`, {
    token: ownerToken,
    text: duplicateSource,
  });
  assert.equal(refusedDuplicates.status, 409);
  assert.equal(refusedDuplicates.body.error.code, 'duplicates_found');
  const skippedDuplicates = await request('POST', `/api/decks/${ownerDeckId}/cards/import?skipDuplicates=true`, {
    token: ownerToken,
    text: duplicateSource,
  });
  assert.equal(skippedDuplicates.status, 201, JSON.stringify(skippedDuplicates.body));
  assert.deepEqual(skippedDuplicates.body, { added: 1, skipped: 1 });

  await db.run("CREATE TRIGGER fail_card_import BEFORE INSERT ON cards WHEN NEW.front = 'force-failure' BEGIN SELECT RAISE(ABORT, 'intentional import rollback test'); END");
  t.mock.method(console, 'error', () => {});
  const failedImport = await request('POST', `/api/decks/${ownerDeckId}/cards/import`, {
    token: ownerToken,
    text: JSON.stringify([
      { polish: 'powinno się wycofać', english: 'rollback' },
      { polish: 'force-failure', english: 'failure' },
    ]),
  });
  assert.equal(failedImport.status, 500);
  const afterFailure = await request('GET', `/api/decks/${ownerDeckId}`, { token: ownerToken });
  assert.equal(afterFailure.body.cards.length, 4, 'failed batch should not add any cards');

  const foreignImport = await request('POST', `/api/decks/${otherDeckId}/cards/import`, {
    token: ownerToken,
    text: JSON.stringify([{ polish: 'sekret', english: 'secret' }]),
  });
  assert.equal(foreignImport.status, 404);
  const foreignDeck = await request('GET', `/api/decks/${otherDeckId}`, { token: otherToken });
  assert.equal(foreignDeck.body.cards.length, 0);
});

test('account copies restore dated or dateless progress under new IDs without touching the source', async (t) => {
  const now = '2026-03-30T10:00:00.000Z';
  const old = '2026-03-29T00:30:00.000Z';
  t.mock.timers.enable({ apis: ['Date'], now: new Date(now) });
  const fixture = await startFixture({ seeded: true });
  t.after(() => fixture.stop());
  const { db, request } = fixture;
  const [a, b] = accounts;
  const sourceBefore = await db.all('SELECT * FROM learning_progress WHERE user_id = 1');
  for (const includeDates of [true, false]) {
    const backup = await request('GET', '/api/data/export?includeDates=' + includeDates, { token: a.token });
    assert.equal(backup.status, 200);
    assert.deepEqual(backup.body.decks.map(({ name }) => name).sort(),
      ['synthetic deck 11', 'synthetic deck 12']);
    const imported = await request('POST', '/api/data/import', {
      token: b.token, text: JSON.stringify(backup.body),
    });
    assert.equal(imported.status, 201, JSON.stringify(imported.body));
    assert.deepEqual(imported.body, { decks: 2, cards: 2 });
  }
  const copied = await db.all(
    `SELECT p.card_id, p.direction, p.rating, p.next_review_at, d.user_id AS owner
     FROM learning_progress p JOIN cards c ON p.card_id = c.id JOIN decks d ON d.id = c.deck_id
     WHERE p.user_id = 2 ORDER BY p.card_id`,
  );
  assert.equal(copied.length, 2);
  assert.equal(new Set(copied.map(({ card_id }) => card_id)).size, 2);
  assert.ok(copied.every(({ card_id }) => card_id !== 110));
  assert.deepEqual(copied.map(({ card_id, ...row }) => row), [
    { direction: 'pl_en', rating: 2, next_review_at: old, owner: 2 },
    { direction: 'pl_en', rating: 2, next_review_at: now, owner: 2 },
  ]);
  assert.deepEqual(await db.all('SELECT card_id, reviewed_at FROM review_log WHERE user_id = 2'),
    [{ card_id: copied[0].card_id, reviewed_at: old }]);
  assert.deepEqual(await db.all('SELECT * FROM learning_progress WHERE user_id = 1'), sourceBefore);

  const statsA = await request('GET', '/api/stats', { token: a.token });
  const statsB = await request('GET', '/api/stats', { token: b.token });
  assert.equal(statsA.status, 200);
  assert.equal(statsB.status, 200);
  assert.equal(statsA.body.totals.reviews, 1);
  assert.equal(statsB.body.totals.reviews, 1);
  assert.equal(statsB.body.totals.words, 5);
});
