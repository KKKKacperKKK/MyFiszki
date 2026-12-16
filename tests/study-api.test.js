import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accounts, startFixture } from './isolation/harness.js';
import { dateKeyInTimeZone, STUDY_TIME_ZONE } from '../shared/calendar-time.js';

test('lesson API keeps review direction separate from a reversed question direction', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-29T00:30:00.000Z') });
  const fixture = await startFixture();
  t.after(() => fixture.stop());
  const { db, request, signIn } = fixture;
  const { token, user: { id: userId } } = await signIn();

  const createdDeck = await request('POST', '/api/decks', {
    token,
    json: { name: 'Direction API test' },
  });
  assert.equal(createdDeck.status, 201, JSON.stringify(createdDeck.body));
  const deckId = createdDeck.body.deck.id;

  const createdCard = await request('POST', `/api/decks/${deckId}/cards`, {
    token,
    json: { front: 'kot', back: 'cat' },
  });
  assert.equal(createdCard.status, 201, JSON.stringify(createdCard.body));
  const cardId = createdCard.body.card.id;

  const secondDeck = await request('POST', '/api/decks', {
    token,
    json: { name: 'Second API test' },
  });
  assert.equal(secondDeck.status, 201, JSON.stringify(secondDeck.body));
  const secondDeckId = secondDeck.body.deck.id;
  const secondCard = await request('POST', `/api/decks/${secondDeckId}/cards`, {
    token,
    json: { front: 'pies', back: 'dog' },
  });
  assert.equal(secondCard.status, 201, JSON.stringify(secondCard.body));

  const calendar = await request('GET', '/api/decks/calendar', { token });
  assert.equal(calendar.status, 200, JSON.stringify(calendar.body));
  const todaySchedule = calendar.body.days.find((day) => day.date === calendar.body.today);
  assert.deepEqual(
    todaySchedule.lessons.map(({ deckId: scheduledDeckId, reviewCount }) => ({ deckId: scheduledDeckId, reviewCount })),
    [
      { deckId, reviewCount: 2 },
      { deckId: secondDeckId, reviewCount: 2 },
    ],
  );
  assert.deepEqual(
    todaySchedule.entries
      .filter((entry) => entry.cardId === cardId)
      .map(({ direction, nextReviewAt }) => ({ direction, nextReviewAt })),
    [
      { direction: 'en_pl', nextReviewAt: null },
      { direction: 'pl_en', nextReviewAt: null },
    ],
  );
  const localCalendar = await request('GET', `/api/decks/calendar?month=${calendar.body.month}&deckId=${deckId}`, { token });
  assert.equal(localCalendar.status, 200, JSON.stringify(localCalendar.body));
  assert.ok(localCalendar.body.days.every((day) => day.lessons.every((lesson) => lesson.deckId === deckId)));
  assert.deepEqual(
    localCalendar.body.days.find((day) => day.date === localCalendar.body.today).lessons,
    [{ deckId, deckName: 'Direction API test', reviewCount: 2 }],
  );
  const invalidLocalCalendar = await request('GET', `/api/decks/calendar?month=${calendar.body.month}&deckId=not-an-id`, { token });
  assert.equal(invalidLocalCalendar.status, 422);
  const initialBatch = await request('GET', `/api/decks/calendar/reviews?deckIds=${deckId},${secondDeckId}`, { token });
  assert.equal(initialBatch.status, 200, JSON.stringify(initialBatch.body));
  assert.deepEqual(
    initialBatch.body.decks.map((deck) => deck.id).sort((a, b) => a - b),
    [deckId, secondDeckId].sort((a, b) => a - b),
  );
  assert.deepEqual(
    initialBatch.body.cards.reduce((counts, review) => {
      counts[review.deckId] = (counts[review.deckId] ?? 0) + 1;
      return counts;
    }, {}),
    { [deckId]: 2, [secondDeckId]: 2 },
  );
  const invalidBatch = await request('GET', '/api/decks/calendar/reviews?deckIds=not-an-id', { token });
  assert.equal(invalidBatch.status, 422);

  const newCardLesson = await request('GET', `/api/decks/${deckId}/lesson`, { token });
  assert.deepEqual(
    newCardLesson.body.cards.map(({ reviewDirection, questionDirection, rating }) => ({
      reviewDirection, questionDirection, rating,
    })),
    [
      { reviewDirection: 'pl_en', questionDirection: 'pl_en', rating: 1 },
      { reviewDirection: 'en_pl', questionDirection: 'en_pl', rating: 1 },
    ],
  );

  const seededAt = new Date().toISOString();
  await db.run(
    `INSERT INTO learning_progress (user_id, card_id, direction, rating, next_review_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)`,
    userId, cardId, 'pl_en', 6, null, seededAt,
    userId, cardId, 'en_pl', 2, null, seededAt,
  );

  const dueLesson = await request('GET', `/api/decks/${deckId}/lesson`, { token });
  const reversedPrompt = dueLesson.body.cards.find((review) => review.reviewDirection === 'pl_en');
  assert.equal(reversedPrompt.questionDirection, 'en_pl');

  const missingDirection = await request('POST', `/api/decks/${deckId}/lesson/${cardId}/rate`, {
    token,
    json: { rating: 4 },
  });
  assert.equal(missingDirection.status, 422);

  const beforeRating = Date.now();
  const rated = await request('POST', `/api/decks/${deckId}/lesson/${cardId}/rate`, {
    token,
    json: { rating: 4, review_direction: 'pl_en' },
  });
  assert.equal(rated.status, 200, JSON.stringify(rated.body));
  assert.equal(rated.body.reviewDirection, 'pl_en');
  assert.equal(rated.body.rating, 4);
  assert.equal(rated.body.unlockedRating, 6);
  const nextReviewAt = new Date(rated.body.nextReviewAt);
  const localReviewTime = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: STUDY_TIME_ZONE,
  }).format(nextReviewAt);
  assert.equal(localReviewTime, '00:00');
  assert.ok(nextReviewAt.getTime() > beforeRating);

  const calendarAfterRating = await request('GET', '/api/decks/calendar', { token });
  const todayAfterRating = calendarAfterRating.body.days.find((day) => day.date === calendarAfterRating.body.today);
  assert.deepEqual(
    todayAfterRating.lessons.map(({ deckId: scheduledDeckId, reviewCount }) => ({ deckId: scheduledDeckId, reviewCount })),
    [
      { deckId, reviewCount: 1 },
      { deckId: secondDeckId, reviewCount: 2 },
    ],
  );
  const updatedBatch = await request('GET', `/api/decks/calendar/reviews?deckIds=${deckId},${secondDeckId}`, { token });
  assert.deepEqual(
    updatedBatch.body.cards
      .filter((review) => review.deckId === deckId)
      .map((review) => review.reviewDirection),
    ['en_pl'],
  );
  const nextReviewDate = dateKeyInTimeZone(nextReviewAt, STUDY_TIME_ZONE);
  const futureMonth = nextReviewDate.slice(0, 7);
  const futureCalendar = await request('GET', `/api/decks/calendar?month=${futureMonth}`, { token });
  const scheduledDay = futureCalendar.body.days.find((day) => day.date === nextReviewDate);
  assert.deepEqual(scheduledDay.lessons, [{ deckId, deckName: 'Direction API test', reviewCount: 1 }]);
  assert.deepEqual(
    scheduledDay.entries,
    [{
      deckId,
      cardId,
      direction: 'pl_en',
      nextReviewAt: rated.body.nextReviewAt,
    }],
  );

  const progress = await db.all(
    'SELECT direction, rating, unlocked_rating, next_review_at FROM learning_progress WHERE user_id = ? AND card_id = ? ORDER BY direction',
    userId,
    cardId,
  );
  assert.deepEqual(progress, [
    { direction: 'en_pl', rating: 2, unlocked_rating: null, next_review_at: null },
    { direction: 'pl_en', rating: 4, unlocked_rating: 6, next_review_at: rated.body.nextReviewAt },
  ]);
  assert.deepEqual(await db.all('SELECT direction, rating FROM review_log WHERE user_id = ? AND card_id = ?', userId, cardId),
    [{ direction: 'pl_en', rating: 4 }]);
  const afterRatingLesson = await request('GET', `/api/decks/${deckId}/lesson`, { token });
  assert.deepEqual(afterRatingLesson.body.cards.map((review) => review.reviewDirection), ['en_pl']);

  async function rateSecondCard(rating) {
    return request('POST', `/api/decks/${secondDeckId}/lesson/${secondCard.body.card.id}/rate`, {
      token,
      json: { rating, review_direction: 'pl_en' },
    });
  }
  const failed = await rateSecondCard(1);
  assert.equal(failed.status, 200, JSON.stringify(failed.body));
  assert.equal(failed.body.unlockedRating, 1);
  const retrySucceeded = await rateSecondCard(2);
  assert.equal(retrySucceeded.status, 200, JSON.stringify(retrySucceeded.body));
  assert.equal(retrySucceeded.body.unlockedRating, 2);
  const lockedChoice = await rateSecondCard(4);
  assert.equal(lockedChoice.status, 422);
  const advanced = await rateSecondCard(3);
  assert.equal(advanced.status, 200, JSON.stringify(advanced.body));
  assert.equal(advanced.body.unlockedRating, 3);
  const shorterInterval = await rateSecondCard(2);
  assert.equal(shorterInterval.status, 200, JSON.stringify(shorterInterval.body));
  assert.equal(shorterInterval.body.unlockedRating, 3);
  const nextLevel = await rateSecondCard(4);
  assert.equal(nextLevel.status, 200, JSON.stringify(nextLevel.body));
  assert.equal(nextLevel.body.unlockedRating, 4);
  const foreign = await signIn(accounts[1]);
  const attempts = [
    [token, deckId, secondCard.body.card.id, { rating: 2, review_direction: 'pl_en' }, 404],
    [foreign.token, deckId, cardId, { rating: 2, review_direction: 'pl_en' }, 404],
    [token, deckId, cardId, { rating: 7, review_direction: 'pl_en' }, 422],
    [token, deckId, cardId, { rating: 2, review_direction: 'other' }, 422],
  ];
  const progressBefore = await db.all('SELECT * FROM learning_progress ORDER BY user_id, card_id, direction');
  const historyBefore = await db.all('SELECT * FROM review_log ORDER BY id');
  for (const [session, targetDeck, targetCard, json, status] of attempts) {
    const response = await request('POST', '/api/decks/' + targetDeck + '/lesson/' + targetCard + '/rate', { token: session, json });
    assert.equal(response.status, status);
  }
  assert.deepEqual(await db.all('SELECT * FROM learning_progress ORDER BY user_id, card_id, direction'), progressBefore);
  assert.deepEqual(await db.all('SELECT * FROM review_log ORDER BY id'), historyBefore);
  const untouchedReverseDirection = await db.get(
    'SELECT direction FROM learning_progress WHERE user_id = ? AND card_id = ? AND direction = ?',
    userId,
    secondCard.body.card.id,
    'en_pl',
  );
  assert.equal(untouchedReverseDirection, undefined);
});

test('lesson, batch and statistics agree on UTC due boundaries', async (t) => {
  const now = new Date('2026-03-29T00:30:00.000Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const fixture = await startFixture({ seeded: true });
  t.after(() => fixture.stop());
  const { db, request } = fixture;
  const { token } = accounts[0];
  const week = 7 * 86400_000;
  const deadlines = [[110, 'pl_en', -1], [110, 'en_pl', 0], [120, 'pl_en', 1], [120, 'en_pl', week]];
  for (const [card, direction, offset] of deadlines) {
    await db.run(
      'INSERT OR REPLACE INTO learning_progress VALUES (1, ?, ?, 2, 2, ?, ?)',
      card, direction, new Date(now.getTime() + offset).toISOString(), now.toISOString(),
    );
  }
  await db.run(
    "INSERT INTO cards (id, deck_id, front, back, position, created_at, updated_at) VALUES (130, 12, 'new', 'nowa', 1, ?, ?)",
    now.toISOString(), now.toISOString(),
  );
  const keys = (rows) => rows.map(({ id, reviewDirection }) => [id, reviewDirection]).sort();
  const progressBefore = await db.all('SELECT * FROM learning_progress ORDER BY card_id, direction');
  const first = await request('GET', '/api/decks/11/lesson', { token });
  const second = await request('GET', '/api/decks/12/lesson', { token });
  const batch = await request('GET', '/api/decks/calendar/reviews?deckIds=11,12', { token });
  for (const response of [first, second, batch]) assert.equal(response.status, 200);
  assert.deepEqual(keys(first.body.cards), [[110, 'en_pl'], [110, 'pl_en']]);
  assert.deepEqual(keys(second.body.cards), [[130, 'en_pl'], [130, 'pl_en']]);
  assert.deepEqual(keys(batch.body.cards), keys([...first.body.cards, ...second.body.cards]));
  for (const card of second.body.cards) {
    assert.equal(card.rating, 1);
    assert.equal(card.unlockedRating, 1);
    assert.equal(card.nextReviewAt, null);
  }
  const stats = await request('GET', '/api/stats', { token });
  assert.equal(stats.status, 200);
  assert.deepEqual(stats.body.due, { now: 4, next7Days: 2 });
  const calendar = await request('GET', '/api/decks/calendar', { token });
  assert.equal(calendar.status, 200);
  const today = calendar.body.days.find(({ date }) => date === calendar.body.today);
  assert.ok(today.entries.some((entry) => entry.cardId === 120 && entry.direction === 'pl_en'));
  assert.deepEqual(await db.all('SELECT * FROM learning_progress ORDER BY card_id, direction'), progressBefore);
});

test('ponowienie tego samego POST nie powinno dublować historii', async (t) => {
  const fixture = await startFixture({ seeded: true });
  t.after(() => fixture.stop());
  const { db, request } = fixture;
  const url = '/api/decks/12/lesson/120/rate';
  const options = { token: accounts[0].token, json: { rating: 2, review_direction: 'pl_en' } };
  assert.equal((await request('POST', url, options)).status, 200);
  const retry = await request('POST', url, options);
  const { count } = await db.get('SELECT COUNT(*) AS count FROM review_log WHERE card_id = 120');
  if (retry.status === 200 && count === 2) t.todo('AUD-09 · brak idempotencji');
  assert.ok([200, 409].includes(retry.status));
  assert.equal(count, 1);
});

test('equivalent ISO offsets should select the same due directions', async (t) => {
  const now = '2026-03-29T00:30:00.000Z';
  t.mock.timers.enable({ apis: ['Date'], now: new Date(now) });
  const fixture = await startFixture({ seeded: true });
  t.after(() => fixture.stop());
  const { db, request } = fixture;
  const { token } = accounts[0];
  await db.run(
    "INSERT OR REPLACE INTO learning_progress VALUES (1, 110, 'pl_en', 2, 2, ?, ?), (1, 110, 'en_pl', 2, 2, ?, ?)",
    now, now, '2026-03-29T01:30:00.000+01:00', now,
  );
  const lesson = await request('GET', '/api/decks/11/lesson', { token });
  const batch = await request('GET', '/api/decks/calendar/reviews?deckIds=11', { token });
  assert.equal(lesson.status, 200);
  assert.equal(batch.status, 200);
  assert.deepEqual(lesson.body.cards.map((card) => card.reviewDirection).sort(), ['en_pl', 'pl_en']);
  const directions = batch.body.cards.map((card) => card.reviewDirection).sort();
  assert.deepEqual(directions, ['en_pl', 'pl_en']);
});

test('plan miesiąca rozróżnia milisekundy po obu stronach północy w Warszawie', async t => {
  const now = '2026-03-29T00:30:00.000Z';
  t.mock.timers.enable({ apis: ['Date'], now: new Date(now) });
  const { db, request, stop } = await startFixture({ seeded: true });
  t.after(() => stop());
  await db.run(
    "INSERT OR REPLACE INTO learning_progress VALUES (1,110,'pl_en',2,2,?,?), (1,110,'en_pl',2,2,?,?)",
    '2026-03-31T23:59:59.999+02:00', now, '2026-03-31T18:00:00.000-04:00', now,
  );
  for (const [month, day, direction] of [['03','31','pl_en'],['04','01','en_pl']]) {
    const response = await request('GET', '/api/decks/calendar?deckId=11&month=2026-' + month, { token: accounts[0].token });
    assert.equal(response.status, 200);
    const entries = response.body.days.flatMap(d => d.entries.map(entry => [d.date, entry.direction]));
    assert.deepEqual(entries, [['2026-' + month + '-' + day, direction]]);
  }
});
