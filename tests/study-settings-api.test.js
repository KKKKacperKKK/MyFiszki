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
  throw new Error('Refusing study settings API tests: DATABASE_URL must use localhost:54330 and a database name containing test.');
}

const JWT_SECRET = 'study-settings-test-secret-only-0123456789-abcdefghij';
let server;
let db;
let closeDatabase;
const userIds = [];

after(async () => {
  if (db) {
    for (const userId of userIds) await db.run('DELETE FROM users WHERE id = ?', userId);
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  if (closeDatabase) await closeDatabase();
});

test('study settings are private, resettable, and used by rating schedules', async () => {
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
    const body = response.status === 204 ? null : await response.json();
    return { status: response.status, body };
  }

  async function register(username) {
    const result = await request('POST', '/api/auth/register', {
      json: { username, password: 'study-settings-test-password' },
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    userIds.push(result.body.user.id);
    return result.body.token;
  }

  const suffix = Date.now().toString(36);
  const token = await register(`settings_${suffix}`);
  const secondToken = await register(`settings_other_${suffix}`);
  const defaultIntervals = [0, 1440, 2880, 10080, 20160, 43200];

  const defaults = await request('GET', '/api/study/settings', { token });
  assert.equal(defaults.status, 200);
  assert.deepEqual(defaults.body.intervals, defaultIntervals);

  const createdDeck = await request('POST', '/api/decks', {
    token,
    json: { name: 'Study settings test' },
  });
  assert.equal(createdDeck.status, 201, JSON.stringify(createdDeck.body));
  const createdCard = await request('POST', `/api/decks/${createdDeck.body.deck.id}/cards`, {
    token,
    json: { front: 'kot', back: 'cat' },
  });
  assert.equal(createdCard.status, 201, JSON.stringify(createdCard.body));

  const customIntervals = [0, 3, 5, 8, 15, 30];
  const saved = await request('PUT', '/api/study/settings', {
    token,
    json: { intervals: customIntervals },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.intervals, customIntervals);

  const isolated = await request('GET', '/api/study/settings', { token: secondToken });
  assert.deepEqual(isolated.body.intervals, defaultIntervals);

  const beforeRating = new Date();
  const rated = await request(
    'POST',
    `/api/decks/${createdDeck.body.deck.id}/lesson/${createdCard.body.card.id}/rate`,
    { token, json: { rating: 2, review_direction: 'pl_en' } },
  );
  assert.equal(rated.status, 200, JSON.stringify(rated.body));
  const difference = new Date(rated.body.nextReviewAt).getTime() - beforeRating.getTime();
  assert.ok(Math.abs(difference - customIntervals[1] * 60_000) < 5_000);

  const invalid = await request('PUT', '/api/study/settings', {
    token,
    json: { intervals: [0, 1, 0, 7, 14, 30] },
  });
  assert.equal(invalid.status, 422);

  const reset = await request('DELETE', '/api/study/settings', { token });
  assert.equal(reset.status, 200);
  assert.deepEqual(reset.body.intervals, defaultIntervals);
  const reloaded = await request('GET', '/api/study/settings', { token });
  assert.deepEqual(reloaded.body.intervals, defaultIntervals);
});
