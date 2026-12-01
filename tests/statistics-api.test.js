import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL must point to a disposable local test database.');
const testDatabase = new URL(databaseUrl);
if (
  !['localhost', '127.0.0.1'].includes(testDatabase.hostname.toLowerCase())
  || !testDatabase.pathname.slice(1).toLowerCase().includes('test')
  || testDatabase.port !== '54330'
) {
  throw new Error('Refusing statistics API tests: DATABASE_URL must use localhost:54330 and a database name containing test.');
}

const JWT_SECRET = 'statistics-test-secret-only-0123456789-abcdefghij';
let server;
let db;
let closeDatabase;
const userIds = [];
let triggerName;
let functionName;

after(async () => {
  if (db && triggerName) await db.run(`DROP TRIGGER IF EXISTS ${triggerName} ON review_log`);
  if (db && functionName) await db.run(`DROP FUNCTION IF EXISTS ${functionName}()`);
  if (db && userIds.length) {
    for (const userId of userIds) await db.run('DELETE FROM users WHERE id = ?', userId);
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  if (closeDatabase) await closeDatabase();
});

test('statistics are user-scoped and rating logs commit or roll back with progress', async () => {
  const instance = await createApp(loadConfig({
    DATABASE_URL: databaseUrl,
    JWT_SECRET,
    BCRYPT_ROUNDS: '4',
  }));
  db = instance.db;
  closeDatabase = instance.close;
  server = await new Promise((resolve) => {
    const listening = instance.app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;

  async function request(method, path, { token, json } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (json !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(origin + path, {
      method,
      headers,
      ...(json === undefined ? {} : { body: JSON.stringify(json) }),
    });
    const body = await response.json();
    return { status: response.status, body };
  }

  async function createAccount(suffix) {
    const response = await request('POST', '/api/auth/register', {
      json: { username: `stats_${suffix}`, password: 'statistics-test-password' },
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    userIds.push(response.body.user.id);
    return response.body.token;
  }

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

  const suffix = Date.now().toString(36);
  const firstToken = await createAccount(`one_${suffix}`);
  const firstCard = await createCard(firstToken, 'Statistics owner');
  const constraints = await db.all(
    `SELECT conname, pg_get_constraintdef(oid) AS definition
       FROM pg_constraint
      WHERE conrelid = 'public.review_log'::regclass`,
  );
  const constraintByName = new Map(constraints.map(({ conname, definition }) => [conname, definition]));
  assert.match(constraintByName.get('review_log_rating_check'), /rating >= 1/);
  assert.match(constraintByName.get('review_log_rating_check'), /rating <= 6/);
  assert.match(constraintByName.get('review_log_direction_check'), /pl_en.*en_pl/);
  assert.match(constraintByName.get('review_log_user_id_users_id_fkey'), /ON DELETE CASCADE/);
  assert.match(constraintByName.get('review_log_card_id_cards_id_fkey'), /ON DELETE CASCADE/);
  const reviewIndex = await db.get(
    "SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_review_log_user_reviewed'",
  );
  assert.match(reviewIndex.indexdef, /\(user_id, reviewed_at\)/);

  const missingAuth = await request('GET', '/api/stats');
  assert.equal(missingAuth.status, 401);

  const invalidZone = await request('GET', '/api/stats?timeZone=Not%2FAZone', { token: firstToken });
  assert.equal(invalidZone.status, 200, JSON.stringify(invalidZone.body));
  assert.equal(invalidZone.body.timeZone, 'Europe/Warsaw');
  assert.equal(invalidZone.body.totals.words, 1);
  assert.equal(invalidZone.body.totals.reviews, 0);

  const successfulRating = await request('POST', `/api/decks/${firstCard.deckId}/lesson/${firstCard.cardId}/rate`, {
    token: firstToken,
    json: { rating: 4, review_direction: 'pl_en' },
  });
  assert.equal(successfulRating.status, 200, JSON.stringify(successfulRating.body));
  let logCount = await db.get(
    'SELECT COUNT(*)::int AS count FROM review_log WHERE user_id = ? AND card_id = ?',
    userIds[0],
    firstCard.cardId,
  );
  assert.equal(logCount.count, 1);
  const log = await db.get('SELECT direction, rating, reviewed_at FROM review_log WHERE user_id = ?', userIds[0]);
  assert.equal(log.direction, 'pl_en');
  assert.equal(log.rating, 4);
  assert.ok(log.reviewed_at);

  const secondSuccessfulRating = await request('POST', `/api/decks/${firstCard.deckId}/lesson/${firstCard.cardId}/rate`, {
    token: firstToken,
    json: { rating: 3, review_direction: 'en_pl' },
  });
  assert.equal(secondSuccessfulRating.status, 200, JSON.stringify(secondSuccessfulRating.body));
  logCount = await db.get(
    'SELECT COUNT(*)::int AS count FROM review_log WHERE user_id = ? AND card_id = ?',
    userIds[0],
    firstCard.cardId,
  );
  assert.equal(logCount.count, 2);
  const statsAfterBothDirections = await request('GET', '/api/stats?timeZone=UTC', { token: firstToken });
  assert.equal(statsAfterBothDirections.body.totals.reviews, 2);
  assert.equal(statsAfterBothDirections.body.days.at(-1).reviews, 2);
  assert.equal(statsAfterBothDirections.body.days.at(-1).words, 1);
  assert.equal(statsAfterBothDirections.body.streak.frozenToday, false);

  const functionSuffix = suffix.replace(/[^a-z0-9_]/gi, '');
  triggerName = `stats_fail_log_${functionSuffix}`;
  functionName = `stats_fail_log_fn_${functionSuffix}`;
  await db.run(
    `CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'intentional stats API test failure'; END; $$`,
  );
  await db.run(
    `CREATE TRIGGER ${triggerName} BEFORE INSERT ON review_log FOR EACH ROW EXECUTE FUNCTION ${functionName}()`,
  );

  const failedRating = await request('POST', `/api/decks/${firstCard.deckId}/lesson/${firstCard.cardId}/rate`, {
    token: firstToken,
    json: { rating: 6, review_direction: 'pl_en' },
  });
  assert.equal(failedRating.status, 500);
  const failedProgress = await db.get(
    'SELECT rating FROM learning_progress WHERE user_id = ? AND card_id = ? AND direction = ?',
    userIds[0],
    firstCard.cardId,
    'pl_en',
  );
  assert.deepEqual(failedProgress, { rating: 4 });
  logCount = await db.get(
    'SELECT COUNT(*)::int AS count FROM review_log WHERE user_id = ? AND card_id = ?',
    userIds[0],
    firstCard.cardId,
  );
  assert.equal(logCount.count, 2);

  await db.run(`DROP TRIGGER ${triggerName} ON review_log`);
  await db.run(`DROP FUNCTION ${functionName}()`);
  triggerName = null;
  functionName = null;

  await db.run(
    `INSERT INTO review_log (user_id, card_id, direction, rating, reviewed_at)
     VALUES (?, ?, 'pl_en', 1, ?), (?, ?, 'en_pl', 2, ?), (?, ?, 'pl_en', 3, ?)`,
    userIds[0], firstCard.cardId, '2026-03-29T00:30:00.000Z',
    userIds[0], firstCard.cardId, '2026-03-29T01:30:00.000Z',
    userIds[0], firstCard.cardId, '2026-03-29T22:30:00.000Z',
  );

  const secondToken = await createAccount(`two_${suffix}`);
  const secondCard = await createCard(secondToken, 'Other user statistics');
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
});
