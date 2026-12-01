import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createLocalStore } from '../server/blob-store.js';

test('local blob store persists text and binary data and rejects path traversal', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'fiszki-blobs-'));
  const store = createLocalStore('test', directory);
  try {
    await store.set('secret', 'a local token secret');
    assert.equal(await store.get('secret'), 'a local token secret');
    assert.equal(await store.get('missing'), null);

    await store.set('image.png', new Uint8Array([0, 1, 255]));
    assert.deepEqual(Buffer.from(await store.get('image.png', { type: 'arrayBuffer' })), Buffer.from([0, 1, 255]));
    await assert.rejects(store.get('../outside'), /Nieprawidłowy klucz/);

    await store.delete('secret');
    assert.equal(await store.get('secret'), null);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
