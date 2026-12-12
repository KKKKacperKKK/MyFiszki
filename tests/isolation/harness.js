import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { createApp } from '../../server/app.js';
import { createLocalStore } from '../../server/blob-store.js';
import { loadConfig } from '../../server/config.js';
import { connectLibsqlClient } from '../../server/db.js';
import { PIXEL } from './sample-images-data.js';

const host = '127.0.0.1';
const appOrigin = `http://${host}:18080`;
const identityOrigin = `http://${host}:18081`;
export const fixedTime = '2026-03-29T00:30:00.000Z';
export const accounts = [
  { id: 'fixture-a', token: 'synthetic-session-a', email: 'a@example.invalid' },
  { id: 'fixture-b', token: 'synthetic-session-b', email: 'b@example.invalid' },
];
export const imageName = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.gif';
export const image = Buffer.from(PIXEL, 'base64');

async function listen(server, port) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function localFetch(origin, pathname, options) {
  return fetch(`${origin}${pathname}`, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(2000),
  });
}

function identityFixture({ verifyUnavailable }) {
  const active = new Map(accounts.map((account) => [account.token, account]));
  const deleted = [];
  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/user') {
      if (verifyUnavailable) return req.socket.destroy();
      const profile = active.get(req.headers.authorization?.replace(/^Bearer /, ''));
      if (!profile) return res.writeHead(401).end();
      const { id, email } = profile;
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id, email }));
    }
    if (req.method === 'DELETE' && req.url.startsWith('/admin/users/')) {
      const profile = accounts.find(({ id }) => req.url === `/admin/users/${id}`);
      if (!profile || !active.delete(profile.token)) return res.writeHead(404).end();
      deleted.push(profile.id);
      return res.writeHead(204).end();
    }
    res.writeHead(404).end();
  });
  return {
    server,
    deleted,
    adapter: {
      verify: (_req, token) => localFetch(identityOrigin, '/user', { headers: { Authorization: `Bearer ${token}` } }),
      async deleteUser(id) {
        const result = await localFetch(identityOrigin, `/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
        assert.equal(result.status, 204);
      },
    },
  };
}

async function seed(db, store) {
  await db.transaction(async (tx) => {
    for (const [id, account] of accounts.entries()) {
      await tx.run('INSERT INTO users VALUES (?, ?, ?, ?, ?)', id + 1, account.id, account.id, account.id, fixedTime);
    }
    for (const [deck, owner] of [[11, 1], [12, 1], [21, 2]]) {
      await tx.run('INSERT INTO decks (id, user_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        deck, owner, `synthetic deck ${deck}`, fixedTime, fixedTime);
      await tx.run('INSERT INTO cards (id, deck_id, front, back, image_file, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
        deck * 10, deck, `synthetic front ${deck}`, `synthetic back ${deck}`, deck === 11 ? imageName : null, fixedTime, fixedTime);
    }
    await tx.run('INSERT INTO learning_progress VALUES (1, 110, ?, 2, 2, ?, ?)', 'pl_en', fixedTime, fixedTime);
    await tx.run('INSERT INTO review_log (user_id, card_id, direction, rating, reviewed_at) VALUES (1, 110, ?, 2, ?)',
      'pl_en', fixedTime);
    await tx.run('INSERT INTO study_settings VALUES (1, 0, 5, 15, 30, 60, 120)');
  });
  await store.set(imageName, image);
}

export async function startFixture({ seeded = false, config = {}, identityFaults = {} } = {}) {
  assert.equal(process.platform, 'linux');
  assert.equal(process.getuid(), 65534);
  assert.equal(process.env.TMPDIR, '/scratch');
  const root = await mkdtemp('/scratch/myfiszki-');
  let client;
  let app;
  let server;
  let identity;

  async function stop() {
    try {
      await Promise.all([server, identity?.server].filter(Boolean).map(close));
    } finally {
      try {
        if (app) await app.close();
        else client?.close();
      } finally {
        await rm(root, { force: true, recursive: true });
        await assert.rejects(access(root), { code: 'ENOENT' });
      }
    }
  }

  try {
    client = createClient({ url: pathToFileURL(root + '/synthetic.db').href });
    await client.executeMultiple(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
    const store = createLocalStore('card-images', root);
    identity = identityFixture(identityFaults);
    await listen(identity.server, 18081);
    app = await createApp({ ...loadConfig({}), ...config }, {
      connectDatabase: () => connectLibsqlClient(client),
      imageStore: store,
      identity: identity.adapter,
    });
    if (seeded) await seed(app.db, store);
    server = createServer(app.app);
    await listen(server, 18080);
    const imageDir = root + '/card-images';
    return {
      db: app.db, deleted: identity.deleted, store, stop,
      uploadedFiles: () => existsSync(imageDir) ? readdirSync(imageDir) : [],
      request,
      async signIn(account = accounts[0]) {
        const response = await request('GET', '/api/auth/me', { token: account.token });
        assert.equal(response.status, 200, JSON.stringify(response.body));
        return { user: response.body.user, token: account.token };
      },
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

export async function request(method, url, { token, json, text, form, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (token) init.headers.Authorization = 'Bearer ' + token;
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = typeof json === 'string' ? json : JSON.stringify(json);
  } else if (text !== undefined) {
    init.headers['Content-Type'] = 'text/plain';
    init.body = text;
  } else if (form) {
    init.body = form;
  }
  const response = await localFetch(appOrigin, url, init);
  const raw = Buffer.from(await response.arrayBuffer());
  const body = response.headers.get('content-type')?.includes('application/json') ? JSON.parse(raw.toString('utf8')) : null;
  return { status: response.status, headers: response.headers, body, raw };
}
