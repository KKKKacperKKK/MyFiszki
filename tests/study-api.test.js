import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { dateKeyInTimeZone, STUDY_TIME_ZONE } from '../shared/calendar-time.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL must point to a disposable local test database.');
const testDatabase = new URL(databaseUrl);
if (
  !['localhost', '127.0.0.1'].includes(testDatabase.hostname.toLowerCase())
  || !testDatabase.pathname.slice(1).toLowerCase().includes('test')
  || testDatabase.port !== '54330'
) {
  throw new Error('Refusing API tests: DATABASE_URL must use localhost:54330 and a database name containing test.');
}

const JWT_SECRET = 'study-test-secret-only-0123456789-abcdefghij';
let server;
let db;
let closeDatabase;
let userId;

after(async () => {
  if (db && userId !== undefined) await db.run('DELETE FROM users WHERE id = ?', userId);
  if (server) await new Promise((resolve) => server.close(resolve));
  if (closeDatabase) await closeDatabase();
});

test('lesson API keeps review direction separate from a reversed question direction', async () => {
  const config = loadConfig({
    DATABASE_URL: databaseUrl,
    JWT_SECRET,
    BCRYPT_ROUNDS: '4',
  });
  const instance = await createApp(config);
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

  const suffix = Date.now().toString(36);
  const registration = await request('POST', '/api/auth/register', {
    json: { username: `study_${suffix}`, password: 'study-test-password' },
  });
  assert.equal(registration.status, 201, JSON.stringify(registration.body));
  userId = registration.body.user.id;
  const token = registration.body.token;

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
    { direction: 'en_pl', rating: 2, unlocked_rating: 1, next_review_at: null },
    { direction: 'pl_en', rating: 4, unlocked_rating: 6, next_review_at: rated.body.nextReviewAt },
  ]);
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
  const untouchedReverseDirection = await db.get(
    'SELECT direction FROM learning_progress WHERE user_id = ? AND card_id = ? AND direction = ?',
    userId,
    secondCard.body.card.id,
    'en_pl',
  );
  assert.equal(untouchedReverseDirection, undefined);
});
