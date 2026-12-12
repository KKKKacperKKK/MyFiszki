import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { accounts, image as syntheticImage, startFixture } from './isolation/harness.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function cardForm(fields, file) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  if (file) form.set('image', new Blob([file.data], { type: file.type }), file.name);
  return form;
}

test('zasoby wymagają sesji zweryfikowanej w lokalnym Identity', async (t) => {
  const app = await startFixture();
  t.after(() => app.stop());
  for (const url of ['/api/auth/me', '/api/decks', '/api/study/settings', '/api/stats', '/api/data/export']) {
    assert.equal((await app.request('GET', url)).status, 401, url);
    assert.equal((await app.request('GET', url, { token: 'unrecognized-session' })).status, 401, url);
  }
  assert.deepEqual(await app.db.all('SELECT id FROM users'), []);
  const { token } = await app.signIn();
  const other = await app.signIn(accounts[1]);
  const both = await app.request('GET', '/api/auth/me', { token: other.token, headers: { Cookie: 'nf_jwt=' + token } });
  assert.equal(both.status, 200);
  assert.equal(both.body.user.id, other.user.id);
  const columns = await app.db.all('PRAGMA table_info(users)');
  assert.ok(columns.some(({ name }) => name === 'identity_id'));
  assert.ok(columns.every(({ name }) => !['email', 'phone', 'password', 'password_hash'].includes(name)));
});

test('awaria Identity nie udostępnia zasobu ani nie tworzy lokalnego profilu', async (t) => {
  const app = await startFixture({ identityFaults: { verifyUnavailable: true } });
  t.after(() => app.stop());
  const denied = await app.request('GET', '/api/decks', { token: accounts[0].token });
  assert.equal(denied.status, 503);
  assert.equal(denied.body.error.code, 'identity_unavailable');
  assert.deepEqual(await app.db.all('SELECT id FROM users'), []);
});

test('awaria transakcji usunięcia konta zachowuje profil, zasoby i tożsamość', async (t) => {
  const app = await startFixture({ seeded: true });
  t.after(() => app.stop());
  const [{ token }, other] = accounts;
  const files = app.uploadedFiles();
  assert.equal(files.length, 1);
  await app.db.run("CREATE TRIGGER fail_account_delete BEFORE DELETE ON users BEGIN SELECT RAISE(ABORT, 'intentional account delete failure'); END");
  t.mock.method(console, 'error', () => {});
  const failed = await app.request('DELETE', '/api/auth/account', { token });
  assert.equal(failed.status, 500);
  assert.equal(failed.body.error.code, 'internal_error');
  assert.deepEqual(app.deleted, []);
  assert.deepEqual(app.uploadedFiles(), files);
  assert.equal((await app.request('GET', '/api/cards/110/image', { token })).status, 200);
  assert.deepEqual((await app.request('GET', '/api/health/database-counts')).body, { users: 2, decks: 3, cards: 3 });
  await app.db.run('DROP TRIGGER fail_account_delete');
  assert.equal((await app.request('DELETE', '/api/auth/account', { token })).status, 204);
  assert.deepEqual(app.deleted, [accounts[0].id]);
  assert.deepEqual(app.uploadedFiles(), []);
  assert.equal((await app.request('GET', '/api/auth/me', { token })).status, 401);
  assert.equal((await app.request('GET', '/api/auth/me', { token: other.token })).status, 200);
});

describe('zestawy i fiszki', () => {
  let app;
  let token;
  before(async () => {
    app = await startFixture();
    ({ token } = await app.signIn());
  });
  after(() => app.stop());

  test('tworzenie, lista, edycja i usuwanie zestawu', async () => {
    const created = await app.request('POST', '/api/decks', { token, json: { name: '  Hiszpański   A1 ', description: 'Podstawy\njęzyka' } });
    assert.equal(created.status, 201);
    const { deck } = created.body;
    assert.equal(deck.name, 'Hiszpański A1');
    assert.equal(deck.description, 'Podstawy\njęzyka');
    assert.equal(deck.frontLang, 'auto');
    assert.equal(deck.backLang, 'auto');
    assert.equal(deck.cardCount, 0);

    const list = await app.request('GET', '/api/decks', { token });
    assert.ok(list.body.decks.some((item) => item.id === deck.id));

    const patched = await app.request('PATCH', `/api/decks/${deck.id}`, { token, json: { frontLang: 'es-ES', backLang: 'pl-PL' } });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.deck.name, 'Hiszpański A1', 'pola nieprzesłane w PATCH pozostają bez zmian');
    assert.equal(patched.body.deck.frontLang, 'es-ES');

    assert.equal((await app.request('PATCH', `/api/decks/${deck.id}`, { token, json: { name: '   ' } })).status, 422);
    assert.equal((await app.request('PATCH', `/api/decks/${deck.id}`, { token, json: { frontLang: 'x"><script>' } })).status, 422);
    assert.equal((await app.request('POST', '/api/decks', { token, json: { name: 'x'.repeat(81) } })).status, 422);

    assert.equal((await app.request('DELETE', `/api/decks/${deck.id}`, { token })).status, 204);
    assert.equal((await app.request('GET', `/api/decks/${deck.id}`, { token })).status, 404);
  });

  test('fiszki: dodawanie, kolejność, edycja i usuwanie', async () => {
    const deck = (await app.request('POST', '/api/decks', { token, json: { name: 'Kolejność' } })).body.deck;

    for (const [front, back] of [['jeden', 'one'], ['dwa', 'two'], ['trzy', 'three']]) {
      const response = await app.request('POST', `/api/decks/${deck.id}/cards`, { token, json: { front, back } });
      assert.equal(response.status, 201);
      assert.equal(response.body.card.image, null);
      assert.equal(response.body.card.imageSide, 'both');
    }

    const loaded = await app.request('GET', `/api/decks/${deck.id}`, { token });
    assert.deepEqual(loaded.body.cards.map((card) => card.front), ['jeden', 'dwa', 'trzy']);
    assert.equal(loaded.body.deck.cardCount, 3);

    const [first, second] = loaded.body.cards;
    const edited = await app.request('PATCH', `/api/cards/${first.id}`, { token, json: { back: 'uno\r\ndos' } });
    assert.equal(edited.body.card.front, 'jeden');
    assert.equal(edited.body.card.back, 'uno\ndos');

    assert.equal((await app.request('PATCH', `/api/cards/${first.id}`, { token, json: { front: '' } })).status, 422);
    assert.equal((await app.request('POST', `/api/decks/${deck.id}/cards`, { token, json: { front: 'tylko awers' } })).status, 422);
    assert.equal((await app.request('POST', `/api/decks/${deck.id}/cards`, { token, json: { front: 'a', back: 'x'.repeat(2001) } })).status, 422);

    assert.equal((await app.request('DELETE', `/api/cards/${second.id}`, { token })).status, 204);
    assert.equal((await app.request('DELETE', `/api/cards/${second.id}`, { token })).status, 404);
    const after = await app.request('GET', `/api/decks/${deck.id}`, { token });
    assert.deepEqual(after.body.cards.map((card) => card.front), ['jeden', 'trzy']);
  });

  test('treść jest zapisywana dosłownie (zapytania parametryzowane, brak interpretacji HTML/SQL)', async () => {
    const nasty = `Robert'); DROP TABLE cards;-- <img src=x onerror=alert(1)>`;
    const deck = (await app.request('POST', '/api/decks', { token, json: { name: nasty } })).body.deck;
    assert.equal(deck.name, nasty);
    const card = (await app.request('POST', `/api/decks/${deck.id}/cards`, { token, json: { front: nasty, back: nasty } })).body.card;
    assert.equal(card.front, nasty);
    assert.ok((await app.db.get('SELECT COUNT(*) AS n FROM cards')).n > 0);
  });

  test('obrazek z adresu URL: tylko http(s)', async () => {
    const deck = (await app.request('POST', '/api/decks', { token, json: { name: 'Adresy' } })).body.deck;

    const ok = await app.request('POST', `/api/decks/${deck.id}/cards`, {
      token,
      json: { front: 'a', back: 'b', imageUrl: ' https://example.com/kot.jpg ', imageSide: 'back' },
    });
    assert.equal(ok.status, 201);
    assert.deepEqual(ok.body.card.image, { kind: 'url', src: 'https://example.com/kot.jpg' });
    assert.equal(ok.body.card.imageSide, 'back');

    for (const imageUrl of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'file:///etc/passwd', 'kot.jpg', 'ftp://example.com/a.png']) {
      const response = await app.request('POST', `/api/decks/${deck.id}/cards`, { token, json: { front: 'a', back: 'b', imageUrl } });
      assert.equal(response.status, 422, imageUrl);
      assert.ok(response.body.error.fields.imageUrl);
    }

    const badSide = await app.request('POST', `/api/decks/${deck.id}/cards`, { token, json: { front: 'a', back: 'b', imageSide: 'middle' } });
    assert.equal(badSide.status, 422);
  });

  test('obrazek z dysku: zapis, odczyt tylko z tokenem, podmiana i usuwanie pliku', async () => {
    const deck = (await app.request('POST', '/api/decks', { token, json: { name: 'Pliki' } })).body.deck;

    const created = await app.request('POST', `/api/decks/${deck.id}/cards`, {
      token,
      form: cardForm({ front: 'kot', back: 'cat', imageSide: 'front' }, { data: PNG, type: 'image/png', name: '../../zdjecie.png' }),
    });
    assert.equal(created.status, 201);
    const { card } = created.body;
    assert.equal(card.image.kind, 'upload');
    assert.match(card.image.src, new RegExp(`^/api/cards/${card.id}/image\\?v=[a-f0-9]{12}$`));

    const fileName = (await app.db.get('SELECT image_file FROM cards WHERE id = ?', card.id)).image_file;
    assert.match(fileName, /^[a-f0-9]{32}\.png$/, 'nazwa pliku jest losowa, a nie wzięta od użytkownika');
    assert.deepEqual(app.uploadedFiles(), [fileName]);

    const image = await app.request('GET', card.image.src, { token });
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
    assert.match(image.headers.get('cache-control'), /private/);
    assert.ok(image.raw.equals(PNG));

    assert.equal((await app.request('GET', card.image.src)).status, 401, 'bez tokenu obrazek jest niedostępny');
    assert.equal((await app.request('GET', `/uploads/${fileName}`)).status, 404, 'pliki nie są serwowane publicznie');
    assert.equal((await app.request('GET', `/data/uploads/${fileName}`)).status, 404);

    // Edycja samego tekstu nie rusza obrazka.
    const textOnly = await app.request('PATCH', `/api/cards/${card.id}`, { token, json: { back: 'the cat' } });
    assert.deepEqual(textOnly.body.card.image, card.image);

    // Nowy plik zastępuje stary, a stary znika z dysku.
    const replaced = await app.request('PATCH', `/api/cards/${card.id}`, {
      token,
      form: cardForm({ front: 'kot' }, { data: PNG, type: 'image/png', name: 'nowy.png' }),
    });
    assert.equal(replaced.status, 200);
    assert.notEqual(replaced.body.card.image.src, card.image.src);
    assert.equal(app.uploadedFiles().length, 1);
    assert.ok(!app.uploadedFiles().includes(fileName));

    // Zamiana na adres URL usuwa plik.
    const toUrl = await app.request('PATCH', `/api/cards/${card.id}`, { token, json: { imageUrl: 'https://example.com/a.png' } });
    assert.equal(toUrl.body.card.image.kind, 'url');
    assert.deepEqual(app.uploadedFiles(), []);
    assert.equal((await app.request('GET', `/api/cards/${card.id}/image`, { token })).status, 404);

    // removeImage usuwa obrazek całkowicie.
    const removed = await app.request('PATCH', `/api/cards/${card.id}`, { token, json: { removeImage: true } });
    assert.equal(removed.body.card.image, null);
  });

  test('usunięcie fiszki i zestawu usuwa pliki obrazków', async () => {
    const deck = (await app.request('POST', '/api/decks', { token, json: { name: 'Sprzątanie' } })).body.deck;
    const upload = () =>
      app.request('POST', `/api/decks/${deck.id}/cards`, { token, form: cardForm({ front: 'a', back: 'b' }, { data: PNG, type: 'image/png', name: 'a.png' }) });

    const first = (await upload()).body.card;
    await upload();
    await upload();
    assert.equal(app.uploadedFiles().length, 3);

    await app.request('DELETE', `/api/cards/${first.id}`, { token });
    assert.equal(app.uploadedFiles().length, 2);

    await app.request('DELETE', `/api/decks/${deck.id}`, { token });
    assert.equal(app.uploadedFiles().length, 0);
    assert.equal((await app.db.get('SELECT COUNT(*) AS n FROM cards WHERE deck_id = ?', deck.id)).n, 0, 'fiszki usunięte kaskadowo');
  });

  test('odrzuca pliki, które nie są obrazami (liczy się zawartość, nie nazwa)', async () => {
    const deck = (await app.request('POST', '/api/decks', { token, json: { name: 'Złe pliki' } })).body.deck;
    const filesBefore = app.uploadedFiles().length;

    const attempts = [
      { data: Buffer.from('<html><script>alert(1)</script></html>'), type: 'image/png', name: 'udaje.png' },
      { data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), type: 'image/svg+xml', name: 'wektor.svg' },
      { data: Buffer.from('MZ' + 'x'.repeat(64)), type: 'image/jpeg', name: 'program.jpg' },
      { data: Buffer.alloc(0), type: 'image/png', name: 'pusty.png' },
    ];
    for (const file of attempts) {
      const response = await app.request('POST', `/api/decks/${deck.id}/cards`, { token, form: cardForm({ front: 'a', back: 'b' }, file) });
      assert.equal(response.status, 415, file.name);
      assert.equal(response.body.error.code, 'unsupported_image');
    }

    assert.equal(app.uploadedFiles().length, filesBefore, 'odrzucone pliki nie zostają na dysku');
    assert.equal((await app.request('GET', `/api/decks/${deck.id}`, { token })).body.cards.length, 0);
  });

  test('nieudany zapis fiszki nie zostawia osieroconego pliku', async (t) => {
    const deck = (await app.request('POST', '/api/decks', { token, json: { name: 'Sieroty' } })).body.deck;
    const card = (await app.request('POST', `/api/decks/${deck.id}/cards`, { token, json: { front: 'a', back: 'b' } })).body.card;
    const filesBefore = app.uploadedFiles().length;
    const file = { data: PNG, type: 'image/png', name: 'a.png' };

    // Błąd walidacji: plik w ogóle nie trafia na dysk.
    const invalid = await app.request('POST', `/api/decks/${deck.id}/cards`, { token, form: cardForm({ front: 'tylko awers', back: '' }, file) });
    assert.equal(invalid.status, 422);
    assert.equal(app.uploadedFiles().length, filesBefore);

    // Awaria bazy już po zapisaniu pliku: plik musi zostać posprzątany, a klient nie poznaje szczegółów błędu.
    t.mock.method(console, 'error', () => {});
    t.mock.method(app.db, 'transaction', () => {
      throw new Error('symulowana awaria bazy danych');
    });

    const attempts = [
      ['POST', `/api/decks/${deck.id}/cards`, cardForm({ front: 'a', back: 'b' }, file)],
      ['PATCH', `/api/cards/${card.id}`, cardForm({ front: 'zmiana' }, file)],
    ];
    for (const [method, url, form] of attempts) {
      const failed = await app.request(method, url, { token, form });
      assert.equal(failed.status, 500, `${method} ${url}`);
      assert.equal(failed.body.error.code, 'internal_error');
      assert.ok(!JSON.stringify(failed.body).includes('symulowana'), 'szczegóły błędu nie wyciekają do klienta');
      assert.equal(app.uploadedFiles().length, filesBefore, `${method}: plik został posprzątany`);
    }

    t.mock.restoreAll();
    assert.equal((await app.request('GET', `/api/decks/${deck.id}`, { token })).body.cards.length, 1);
  });

  test('przykładowy zestaw zawiera fiszki z obrazkami', async () => {
    const created = await app.request('POST', '/api/decks/sample', { token });
    assert.equal(created.status, 201);
    const loaded = await app.request('GET', `/api/decks/${created.body.deck.id}`, { token });
    assert.equal(loaded.body.cards.length, 10);
    assert.equal(loaded.body.deck.frontLang, 'auto');

    const withImages = loaded.body.cards.filter((card) => card.image);
    assert.equal(withImages.length, 3);
    for (const card of withImages) {
      const image = await app.request('GET', card.image.src, { token });
      assert.equal(image.status, 200);
      assert.equal(image.headers.get('content-type'), 'image/gif');
      assert.deepEqual(image.raw, syntheticImage);
    }
  });

  test('błędne żądania dostają czytelną odpowiedź JSON', async () => {
    const malformed = await app.request('POST', '/api/decks', { token, json: '{"name": ' });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error.code, 'invalid_json');

    const unknown = await app.request('GET', '/api/nie-ma-takiego', { token });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.error.code, 'not_found');

    for (const id of ['abc', '0', '-1', '1.5', '1e3', '99999999999999999999', '1 OR 1=1']) {
      assert.equal((await app.request('GET', `/api/decks/${encodeURIComponent(id)}`, { token })).status, 404, id);
    }
  });
});

describe('izolacja danych między użytkownikami', () => {
  let app;
  let alice;
  let bob;
  let deck;
  let card;

  before(async () => {
    app = await startFixture();
    alice = (await app.signIn()).token;
    bob = (await app.signIn(accounts[1])).token;

    deck = (await app.request('POST', '/api/decks', { token: alice, json: { name: 'Prywatny zestaw A', description: 'sekret' } })).body.deck;
    card = (
      await app.request('POST', `/api/decks/${deck.id}/cards`, {
        token: alice,
        form: cardForm({ front: 'tajne pytanie', back: 'tajna odpowiedź' }, { data: PNG, type: 'image/png', name: 'a.png' }),
      })
    ).body.card;
  });
  after(() => app.stop());

  test('lista zestawów zawiera wyłącznie własne zestawy', async () => {
    assert.deepEqual((await app.request('GET', '/api/decks', { token: bob })).body.decks, []);
    assert.equal((await app.request('GET', '/api/decks', { token: alice })).body.decks.length, 1);
  });

  test('cudzy zestaw i cudza fiszka są nieodróżnialne od nieistniejących (404)', async () => {
    const attempts = [
      ['GET', `/api/decks/${deck.id}`],
      ['PATCH', `/api/decks/${deck.id}`, { json: { name: 'Przejęty' } }],
      ['DELETE', `/api/decks/${deck.id}`],
      ['POST', `/api/decks/${deck.id}/cards`, { json: { front: 'wstrzyknięta', back: 'fiszka' } }],
      ['POST', `/api/decks/${deck.id}/cards`, { form: cardForm({ front: 'a', back: 'b' }, { data: PNG, type: 'image/png', name: 'a.png' }) }],
      ['GET', `/api/cards/${card.id}/image`],
      ['PATCH', `/api/cards/${card.id}`, { json: { front: 'zmienione' } }],
      ['PATCH', `/api/cards/${card.id}`, { json: { removeImage: true } }],
      ['DELETE', `/api/cards/${card.id}`],
    ];

    for (const [method, url, options] of attempts) {
      const asBob = await app.request(method, url, { token: bob, ...options });
      assert.equal(asBob.status, 404, `${method} ${url}`);
      assert.equal(asBob.body.error.code, 'not_found');
      assert.ok(!JSON.stringify(asBob.body).includes('Prywatny zestaw A'), 'odpowiedź nie ujawnia cudzych danych');
    }

    // Odpowiedź dla cudzego zasobu jest identyczna jak dla nieistniejącego.
    const foreign = await app.request('GET', `/api/decks/${deck.id}`, { token: bob });
    const missing = await app.request('GET', '/api/decks/987654', { token: bob });
    assert.deepEqual(foreign.body, missing.body);
  });

  test('po próbach dostępu dane właścicielki są nienaruszone', async () => {
    const loaded = await app.request('GET', `/api/decks/${deck.id}`, { token: alice });
    assert.equal(loaded.status, 200);
    assert.equal(loaded.body.deck.name, 'Prywatny zestaw A');
    assert.equal(loaded.body.cards.length, 1);
    assert.equal(loaded.body.cards[0].front, 'tajne pytanie');
    assert.equal(loaded.body.cards[0].image.kind, 'upload');
    assert.equal(app.uploadedFiles().length, 1, 'odrzucone przesłania Bogdana nie zostawiły plików');
    assert.equal((await app.request('GET', card.image.src, { token: alice })).status, 200);
  });
});

describe('limity i nagłówki bezpieczeństwa', () => {
  test('limit rozmiaru przesyłanego obrazka', async () => {
    const app = await startFixture({ config: { maxUploadBytes: 1024 } });
    try {
      const { token } = await app.signIn();
      const deck = (await app.request('POST', '/api/decks', { token, json: { name: 'Limit' } })).body.deck;
      const big = Buffer.concat([PNG, Buffer.alloc(4096)]);
      const response = await app.request('POST', `/api/decks/${deck.id}/cards`, {
        token,
        form: cardForm({ front: 'a', back: 'b' }, { data: big, type: 'image/png', name: 'duzy.png' }),
      });
      assert.equal(response.status, 413);
      assert.equal(response.body.error.code, 'file_too_large');
      assert.deepEqual(app.uploadedFiles(), []);
    } finally {
      await app.stop();
    }
  });

  test('nagłówki bezpieczeństwa i brak buforowania odpowiedzi API', async () => {
    const app = await startFixture();
    try {
      const response = await app.request('GET', '/api/health');
      assert.equal(response.status, 200);
      const csp = response.headers.get('content-security-policy');
      assert.match(csp, /default-src 'self'/);
      assert.match(csp, /script-src 'self'(;|$)/, "skrypty tylko z własnej domeny, bez 'unsafe-inline'");
      assert.match(csp, /frame-ancestors 'self'/);
      assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-powered-by'), null);
    } finally {
      await app.stop();
    }
  });

  test('ALLOW_EMBEDDING wyłącza blokadę osadzania w ramce', async () => {
    const app = await startFixture({ config: { allowEmbedding: true } });
    try {
      const response = await app.request('GET', '/api/health');
      assert.equal(response.headers.get('x-frame-options'), null);
      assert.doesNotMatch(response.headers.get('content-security-policy'), /frame-ancestors/);
    } finally {
      await app.stop();
    }
  });
});
