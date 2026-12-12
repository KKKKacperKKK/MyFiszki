import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accounts, startFixture } from './isolation/harness.js';

test('study settings are private, resettable, and used by rating schedules', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-29T00:30:00.000Z') });
  const fixture = await startFixture();
  t.after(() => fixture.stop());
  const { db, request, signIn } = fixture;
  const { token } = await signIn();
  const { token: secondToken } = await signIn(accounts[1]);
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

  const lesson = await request('GET', '/api/decks/' + createdDeck.body.deck.id + '/lesson', { token });
  assert.equal(lesson.status, 200);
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
  assert.equal(difference, customIntervals[1] * 60_000);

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
  assert.deepEqual(await db.get('SELECT next_review_at FROM learning_progress WHERE card_id = ?', createdCard.body.card.id),
    { next_review_at: rated.body.nextReviewAt });
});
