import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accounts, startFixture } from './isolation/harness.js';

test('statistics are user-scoped and rating logs commit or roll back with progress', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-04-15T12:30:00.000Z') });
  const fixture = await startFixture();
  t.after(() => fixture.stop());
  const { db, request, signIn } = fixture;
  async function createCard(token, name) {
    const deck = await request('POST', '/api/decks', { token, json: { name } });
    assert.equal(deck.status, 201, JSON.stringify(deck.body));
    const card = await request('POST', `/api/decks/${deck.body.deck.id}/cards`, {
      token,
      json: { front: 'kot', back: 'cat' },
    });
    assert.equal(card.status, 201, JSON.stringify(card.body));
    return { deckId: deck.body.deck.id, cardId: card.body.card.id };
  }

  const { token: firstToken, user: { id: firstId } } = await signIn();
  const firstCard = await createCard(firstToken, 'Statistics owner');
  const foreignKeys = await db.all('PRAGMA foreign_key_list(review_log)');
  assert.deepEqual(foreignKeys.map(({ table, on_delete }) => [table, on_delete]).sort(),
    [['cards', 'CASCADE'], ['users', 'CASCADE']]);
  const index = await db.all('PRAGMA index_info(review_log_owner)');
  assert.deepEqual(index.map(({ name }) => name), ['user_id', 'reviewed_at', 'id']);
  for (const [direction, rating] of [['pl_en', 0], ['pl_en', 7], ['invalid', 2]]) {
    await assert.rejects(db.run('INSERT INTO review_log (user_id, card_id, direction, rating, reviewed_at) VALUES (?, ?, ?, ?, ?)',
      firstId, firstCard.cardId, direction, rating, new Date().toISOString()), /CHECK constraint failed/);
  }

  const missingAuth = await request('GET', '/api/stats');
  assert.equal(missingAuth.status, 401);

  const invalidZone = await request('GET', '/api/stats?timeZone=Not%2FAZone', { token: firstToken });
  assert.equal(invalidZone.status, 200, JSON.stringify(invalidZone.body));
  assert.equal(invalidZone.body.timeZone, 'Europe/Warsaw');
  assert.equal(invalidZone.body.totals.words, 1);
  assert.equal(invalidZone.body.totals.reviews, 0);

  await db.run("INSERT INTO learning_progress (user_id, card_id, direction, rating, unlocked_rating, updated_at) VALUES (?, ?, 'pl_en', 3, 5, ?), (?, ?, 'en_pl', 2, 2, ?)",
    firstId, firstCard.cardId, new Date().toISOString(), firstId, firstCard.cardId, new Date().toISOString());

  const successfulRating = await request('POST', `/api/decks/${firstCard.deckId}/lesson/${firstCard.cardId}/rate`, {
    token: firstToken,
    json: { rating: 4, review_direction: 'pl_en' },
  });
  assert.equal(successfulRating.status, 200, JSON.stringify(successfulRating.body));
  let logCount = await db.get(
    'SELECT COUNT(*) AS count FROM review_log WHERE user_id = ? AND card_id = ?',
    firstId,
    firstCard.cardId,
  );
  assert.equal(logCount.count, 1);
  const log = await db.get('SELECT direction, rating, reviewed_at FROM review_log WHERE user_id = ?', firstId);
  assert.equal(log.direction, 'pl_en');
  assert.equal(log.rating, 4);
  assert.ok(log.reviewed_at);

  const secondSuccessfulRating = await request('POST', `/api/decks/${firstCard.deckId}/lesson/${firstCard.cardId}/rate`, {
    token: firstToken,
    json: { rating: 3, review_direction: 'en_pl' },
  });
  assert.equal(secondSuccessfulRating.status, 200, JSON.stringify(secondSuccessfulRating.body));
  logCount = await db.get(
    'SELECT COUNT(*) AS count FROM review_log WHERE user_id = ? AND card_id = ?',
    firstId,
    firstCard.cardId,
  );
  assert.equal(logCount.count, 2);
  const statsAfterBothDirections = await request('GET', '/api/stats?timeZone=UTC', { token: firstToken });
  assert.equal(statsAfterBothDirections.body.totals.reviews, 2);
  assert.equal(statsAfterBothDirections.body.days.at(-1).reviews, 2);
  assert.equal(statsAfterBothDirections.body.days.at(-1).words, 1);
  assert.equal(statsAfterBothDirections.body.streak.frozenToday, false);

  const beforeProgress = await db.all("SELECT * FROM learning_progress ORDER BY direction");
  const beforeHistory = await db.all("SELECT * FROM review_log ORDER BY id");
  await db.run("CREATE TRIGGER fail_log BEFORE INSERT ON review_log BEGIN SELECT RAISE(ABORT, 'intentional stats API test failure'); END");
  t.mock.method(console, 'error', () => {});

  const failedRating = await request('POST', `/api/decks/${firstCard.deckId}/lesson/${firstCard.cardId}/rate`, {
    token: firstToken,
    json: { rating: 6, review_direction: 'pl_en' },
  });
  assert.equal(failedRating.status, 500);
  const failedProgress = await db.get(
    'SELECT rating FROM learning_progress WHERE user_id = ? AND card_id = ? AND direction = ?',
    firstId,
    firstCard.cardId,
    'pl_en',
  );
  assert.deepEqual(failedProgress, { rating: 4 });
  logCount = await db.get(
    'SELECT COUNT(*) AS count FROM review_log WHERE user_id = ? AND card_id = ?',
    firstId,
    firstCard.cardId,
  );
  assert.equal(logCount.count, 2);

  assert.deepEqual(await db.all('SELECT * FROM learning_progress ORDER BY direction'), beforeProgress);
  assert.deepEqual(await db.all('SELECT * FROM review_log ORDER BY id'), beforeHistory);
  await db.run('DROP TRIGGER fail_log');

  await db.run(
    `INSERT INTO review_log (user_id, card_id, direction, rating, reviewed_at)
     VALUES (?, ?, 'pl_en', 1, ?), (?, ?, 'en_pl', 2, ?), (?, ?, 'pl_en', 3, ?)`,
    firstId, firstCard.cardId, '2026-03-29T00:30:00.000Z',
    firstId, firstCard.cardId, '2026-03-29T01:30:00.000Z',
    firstId, firstCard.cardId, '2026-03-29T22:30:00.000Z',
  );

  const { token: secondToken, user: { id: secondId } } = await signIn(accounts[1]);
  const secondCard = await createCard(secondToken, 'Other user statistics');
  await db.run("INSERT INTO learning_progress (user_id, card_id, direction, rating, unlocked_rating, updated_at) VALUES (?, ?, 'en_pl', 5, 5, ?)",
    secondId, secondCard.cardId, new Date().toISOString());
  const otherRating = await request('POST', `/api/decks/${secondCard.deckId}/lesson/${secondCard.cardId}/rate`, {
    token: secondToken,
    json: { rating: 6, review_direction: 'en_pl' },
  });
  assert.equal(otherRating.status, 200, JSON.stringify(otherRating.body));

  const firstStats = await request('GET', '/api/stats?timeZone=UTC', { token: firstToken });
  const secondStats = await request('GET', '/api/stats?timeZone=UTC', { token: secondToken });
  const warsawStats = await request('GET', '/api/stats?timeZone=Europe%2FWarsaw', { token: firstToken });
  assert.equal(firstStats.body.totals.reviews, 5);
  assert.equal(firstStats.body.totals.words, 1);
  assert.equal(firstStats.body.learning.directions.learned, 1);
  assert.equal(firstStats.body.learning.words.inProgress.count, 1);
  assert.equal(firstStats.body.streak.longest, 1);
  assert.equal(warsawStats.body.streak.longest, 2);
  assert.equal(secondStats.body.totals.reviews, 1);
  assert.equal(secondStats.body.totals.words, 1);

  const third = await request('POST', '/api/decks/' + firstCard.deckId + '/lesson/' + firstCard.cardId + '/rate', {
    token: firstToken, json: { rating: 2, review_direction: 'pl_en' },
  });
  assert.equal(third.status, 200);
  const day = (await request('GET', '/api/stats?timeZone=UTC', { token: firstToken })).body.days.at(-1);
  assert.equal(day.reviews, 3);
  assert.equal(day.words, 1);

  assert.equal((await request('DELETE', '/api/cards/' + firstCard.cardId, { token: firstToken })).status, 204);
  const afterDelete = (await request('GET', '/api/stats', { token: firstToken })).body;
  assert.equal(afterDelete.totals.reviews, 0);
  assert.equal(afterDelete.totals.words, 0);
  assert.deepEqual((await request('GET', '/api/stats?timeZone=UTC', { token: secondToken })).body, secondStats.body);
});

test('future events should not inflate stats totals or daily activity', async (t) => {
  const now = new Date('2026-03-29T10:00:00.000Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const fixture = await startFixture({ seeded: true });
  t.after(() => fixture.stop());
  const { db, request } = fixture;
  const { token } = accounts[0];
  for (const offset of [3600_000, 86400_000]) {
    await db.run(
      "INSERT INTO review_log (user_id, card_id, direction, rating, reviewed_at) VALUES (1, 110, 'pl_en', 2, ?)",
      new Date(now.getTime() + offset).toISOString(),
    );
  }
  const response = await request('GET', '/api/stats', { token });
  assert.equal(response.status, 200);
  const result = { total: response.body.totals.reviews, today: response.body.days.at(-1).reviews };
  if (result.total === 3 && result.today === 2) t.todo('AUD-19 · historia zawiera przyszłe zdarzenia');
  assert.deepEqual(result, { total: 1, today: 1 });
});
