import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { accounts, fixedTime, imageName, image, request, startFixture } from './harness.js';

async function withFixture(run) {
  const fixture = await startFixture({ seeded: true });
  try {
    await run(fixture);
  } finally {
    await fixture.stop();
  }
}

const api = (path, account, options = {}) => request(options.method ?? 'GET', '/api' + path, { token: account?.token, ...options });
test('synthetic schema, FK, two accounts and Identity verification/deletion', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(fixedTime) });
  const [a, b] = accounts;
  await withFixture(async ({ db, deleted, store }) => {
    assert.deepEqual(await db.get('PRAGMA foreign_keys'), { foreign_keys: 1 });
    const orphan = "INSERT INTO decks (user_id, name, created_at, updated_at) VALUES (99, 'orphan', '', '')";
    await assert.rejects(db.run(orphan), /FOREIGN KEY constraint failed/);
    await assert.rejects(db.transaction(async (tx) => {
      assert.deepEqual(await tx.get('PRAGMA foreign_keys'), { foreign_keys: 1 });
      await tx.run(orphan);
    }), /FOREIGN KEY constraint failed/);
    assert.deepEqual(await db.all('PRAGMA foreign_key_check'), []);
    assert.deepEqual((await api('/health/database-counts')).body, { users: 2, decks: 3, cards: 3 });

    assert.equal((await api('/auth/me')).status, 401);
    assert.equal((await api('/auth/me', { token: 'unknown-session' })).status, 401);
    const me = await api('/auth/me', null, { headers: { Cookie: `nf_jwt=${a.token}` } });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.id, 1);
    for (const [account, id, own, other] of [[a, 1, [11, 12], 21], [b, 2, [21], 11]]) {
      const profile = await api('/auth/me', account);
      assert.equal(profile.status, 200);
      assert.equal(profile.body.user.id, id);
      const response = await api('/decks', account);
      assert.equal(response.status, 200);
      const { decks } = response.body;
      assert.deepEqual(decks.map((deck) => deck.id).sort(), own);
      assert.equal((await api(`/decks/${other}`, account)).status, 404);
    }
    const uploaded = await api('/cards/110/image', a);
    assert.equal(uploaded.status, 200);
    assert.equal(uploaded.headers.get('content-type'), 'image/gif');
    assert.deepEqual(Buffer.from(uploaded.raw), image);
    assert.equal((await api('/cards/110/image', b)).status, 404);
    assert.equal((await api('/cards/110/image')).status, 401);

    assert.equal((await api('/auth/account', a, { method: 'DELETE' })).status, 204);
    assert.deepEqual(deleted, [a.id]);
    assert.equal((await api('/auth/me', a)).status, 401);
    assert.equal((await api('/auth/me', b)).status, 200);
    assert.equal(await store.get(imageName), null);
    assert.deepEqual((await api('/health/database-counts')).body, { users: 1, decks: 1, cards: 1 });
    for (const table of ['learning_progress', 'review_log', 'study_settings']) {
      assert.deepEqual(await db.all(`SELECT * FROM ${table}`), []);
    }
    assert.deepEqual(await db.all('PRAGMA foreign_key_check'), []);
  });
});

test('fixture cleanup after failure and fresh restart', async () => {
  const before = await readdir('/scratch');
  await assert.rejects(withFixture(() => { throw new Error('synthetic failure'); }), /synthetic failure/);
  assert.deepEqual(await readdir('/scratch'), before);
  await withFixture(async () => {
    assert.deepEqual((await api('/health/database-counts')).body, { users: 2, decks: 3, cards: 3 });
  });
  assert.deepEqual(await readdir('/scratch'), before);
});
