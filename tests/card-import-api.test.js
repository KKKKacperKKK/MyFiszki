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
  throw new Error('Refusing card import API tests: DATABASE_URL must use localhost:54330 and a database name containing test.');
}

const JWT_SECRET = 'card-import-test-secret-only-0123456789-abcdefghij';
let server;
let db;
let closeDatabase;
const userIds = [];
const triggerName = `card_import_fail_${process.pid}`;
const functionName = `${triggerName}_function`;

after(async () => {
  if (db) await db.run(`DROP TRIGGER IF EXISTS ${triggerName} ON cards`);
  if (db) await db.run(`DROP FUNCTION IF EXISTS ${functionName}()`);
  if (db) {
    for (const userId of userIds) await db.run('DELETE FROM users WHERE id = ?', userId);
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  if (closeDatabase) await closeDatabase();
});

test('card import is atomic, scoped to the owner, and creates due cards without progress', async () => {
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

  async function request(method, path, { token, json, text } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (json !== undefined) headers['Content-Type'] = 'application/json';
    if (text !== undefined) headers['Content-Type'] = 'text/plain';
    const response = await fetch(origin + path, {
      method,
      headers,
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
      ...(text !== undefined ? { body: text } : {}),
    });
    const body = response.status === 204 ? null : await response.json();
    return { status: response.status, body };
  }

  async function createAccount(username) {
    const response = await request('POST', '/api/auth/register', {
      json: { username, password: 'card-import-test-password' },
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    userIds.push(response.body.user.id);
    return response.body.token;
  }

  async function createDeck(token, name) {
    const response = await request('POST', '/api/decks', { token, json: { name } });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body.deck.id;
  }

  const suffix = Date.now().toString(36);
  const ownerToken = await createAccount(`import_owner_${suffix}`);
  const otherToken = await createAccount(`import_other_${suffix}`);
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
  const progressRows = await db.all('SELECT card_id FROM learning_progress WHERE card_id = ANY(?::bigint[])', cardIds);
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

  await db.run(
    `CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN
       IF NEW.front = 'force-failure' THEN RAISE EXCEPTION 'intentional import rollback test'; END IF;
       RETURN NEW;
     END
     $$`,
  );
  await db.run(`CREATE TRIGGER ${triggerName} BEFORE INSERT ON cards FOR EACH ROW EXECUTE FUNCTION ${functionName}()`);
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
