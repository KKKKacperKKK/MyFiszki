import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  availableRatingsForReview,
  chooseNextReview,
  DEFAULT_INTERVALS,
  dueReviewsForCard,
  intervalMinutesForRating,
  isDue,
  isRetryAfterFailure,
  questionDirectionForReview,
  reconcileReviewQueue,
  rememberRecentItem,
  removeReviewFromQueue,
  reviewKey,
  reviewTransition,
  shuffleReviewQueue,
  unlockedRatingAfterChoice,
} from '../server/leitner.js';
import { startOfLocalDay, STUDY_TIME_ZONE } from '../shared/calendar-time.js';

const now = new Date('2026-01-01T12:00:00.000Z');
const atDay = (days) => {
  const date = new Date(now);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
};
const review = (id, reviewDirection = 'pl_en', extra = {}) => ({ id, reviewDirection, ...extra });

test('fixed rating intervals map ratings 1–6 to the default minutes', () => {
  assert.deepEqual(DEFAULT_INTERVALS, [0, 1440, 2880, 10080, 20160, 43200]);
  assert.deepEqual(
    DEFAULT_INTERVALS.map((_, index) => intervalMinutesForRating(index + 1)),
    DEFAULT_INTERVALS,
  );
  assert.deepEqual(
    DEFAULT_INTERVALS.map((_, index) => reviewTransition({ rating: index + 1, now }).nextReviewAt),
    [
      now.toISOString(),
      ...DEFAULT_INTERVALS.slice(1).map((minutes) => {
        const date = new Date(now.getTime() + minutes * 60_000);
        return startOfLocalDay(date, STUDY_TIME_ZONE).toISOString();
      }),
    ],
  );
});

test('interval overrides require whole minutes from one minute to one year', () => {
  assert.equal(intervalMinutesForRating(3, [0, 1, 9, 10080, 20160, 43200]), 9);
  assert.equal(intervalMinutesForRating(1, [0, 1, 9, 10080, 20160, 43200]), 0);
  assert.throws(() => intervalMinutesForRating(0), TypeError);
  assert.throws(() => intervalMinutesForRating(7), TypeError);
  assert.throws(() => intervalMinutesForRating(2, [0, -1, 2, 7, 14, 30]), TypeError);
  assert.throws(() => intervalMinutesForRating(2, [0, 0, 2, 7, 14, 30]), TypeError);
  assert.throws(() => intervalMinutesForRating(2, [0, 1.5, 2, 7, 14]), TypeError);
  assert.throws(() => intervalMinutesForRating(6, [0, 1, 2, 7, 14, 525601]), TypeError);
});

test('review intervals align to the inferred minute, hour, or day boundary', () => {
  assert.equal(
    reviewTransition({ rating: 2, now: '2026-11-27T18:51:00+01:00' }).nextReviewAt,
    '2026-11-27T23:00:00.000Z',
  );
  assert.equal(
    reviewTransition({ rating: 1, now: '2026-11-27T18:51:00+01:00' }).nextReviewAt,
    '2026-11-27T17:51:00.000Z',
  );
  assert.equal(
    reviewTransition({
      rating: 2,
      now: '2026-12-02T08:36:42.123+01:00',
      intervals: [0, 480, 960, 10080, 20160, 43200],
    }).nextReviewAt,
    '2026-12-02T15:00:00.000Z',
  );
  assert.equal(
    reviewTransition({
      rating: 2,
      now: '2026-12-02T08:36:42.123Z',
      intervals: [0, 7, 14, 21, 28, 35],
    }).nextReviewAt,
    '2026-12-02T08:43:00.000Z',
  );
  assert.equal(
    reviewTransition({
      rating: 2,
      now: '2026-12-02T18:48:00.000+01:00',
      intervals: [0, 525600, 525599, 525598, 525597, 525596],
    }).nextReviewAt,
    '2027-12-01T23:00:00.000Z',
  );
});

test('missing and null due dates are due immediately; past and equal dates are due', () => {
  assert.equal(isDue(null, now), true);
  assert.equal(isDue(undefined, now), true);
  assert.equal(isDue(atDay(-1), now), true);
  assert.equal(isDue(now.toISOString(), now), true);
  assert.equal(isDue(atDay(1), now), false);
  assert.throws(() => isDue('not-a-date', now), TypeError);
  assert.throws(() => isDue(null, 'not-a-date'), TypeError);
});

test('only a previously rated failure uses the short retry choices', () => {
  assert.equal(isRetryAfterFailure({ rating: 1, nextReviewAt: atDay(0) }), true);
  assert.equal(isRetryAfterFailure({ rating: 1, nextReviewAt: null }), false);
  assert.equal(isRetryAfterFailure({ rating: 1 }), false);
  assert.equal(isRetryAfterFailure({ rating: 2, nextReviewAt: atDay(0) }), false);
});

test('review choices unlock progressively, reset on failure, and retain the stage on shorter intervals', () => {
  assert.deepEqual(availableRatingsForReview({ rating: 1, unlockedRating: 1, nextReviewAt: null }), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(availableRatingsForReview({ rating: 1, unlockedRating: 1, nextReviewAt: atDay(0) }), [1, 2]);
  assert.deepEqual(availableRatingsForReview({ rating: 2, unlockedRating: 2, nextReviewAt: atDay(1) }), [1, 2, 3]);
  assert.deepEqual(availableRatingsForReview({ rating: 3, unlockedRating: 3, nextReviewAt: atDay(2) }), [1, 2, 3, 4]);
  assert.deepEqual(availableRatingsForReview({ rating: 4, unlockedRating: 4, nextReviewAt: atDay(7) }), [1, 2, 3, 4, 5]);
  assert.deepEqual(availableRatingsForReview({ rating: 5, unlockedRating: 5, nextReviewAt: atDay(14) }), [1, 2, 3, 4, 5, 6]);

  assert.equal(unlockedRatingAfterChoice(2, 1), 1);
  assert.equal(unlockedRatingAfterChoice(3, 2), 3);
  assert.equal(unlockedRatingAfterChoice(3, 3), 3);
  assert.equal(unlockedRatingAfterChoice(3, 4), 4);
  assert.throws(() => unlockedRatingAfterChoice(0, 2), TypeError);
  assert.throws(() => unlockedRatingAfterChoice(2, 7), TypeError);
});

test('each direction is due independently and missing state defaults to rating 1', () => {
  const card = { id: 8, front: 'kot', back: 'cat' };
  const due = dueReviewsForCard(card, [
    { direction: 'pl_en', rating: 4, nextReviewAt: atDay(1) },
    { direction: 'en_pl', rating: 2, nextReviewAt: null },
  ], now);
  assert.deepEqual(
    due.map(({ reviewDirection, questionDirection, rating }) => ({ reviewDirection, questionDirection, rating })),
    [{ reviewDirection: 'en_pl', questionDirection: 'en_pl', rating: 2 }],
  );

  assert.deepEqual(
    dueReviewsForCard(card, [], now).map(({ reviewDirection, questionDirection, rating }) => ({
      reviewDirection, questionDirection, rating,
    })),
    [
      { reviewDirection: 'pl_en', questionDirection: 'pl_en', rating: 1 },
      { reviewDirection: 'en_pl', questionDirection: 'en_pl', rating: 1 },
    ],
  );
});

test('rating 6 reverses the prompt without changing the scheduled review direction', () => {
  assert.equal(questionDirectionForReview('pl_en', 5), 'pl_en');
  assert.equal(questionDirectionForReview('pl_en', 6), 'en_pl');
  assert.equal(questionDirectionForReview('en_pl', 6), 'pl_en');
  const [dueReview] = dueReviewsForCard(
    { id: 3, front: 'kot', back: 'cat' },
    [{ direction: 'pl_en', rating: 6, nextReviewAt: null }],
    now,
  );
  assert.equal(dueReview.reviewDirection, 'pl_en');
  assert.equal(dueReview.questionDirection, 'en_pl');
});

test('Fisher–Yates shuffle randomizes a copy with the supplied random source', () => {
  const cards = [review(1), review(2), review(3)];
  const values = [0, 0];
  assert.deepEqual(shuffleReviewQueue(cards, () => values.shift()), [review(2), review(3), review(1)]);
  assert.deepEqual(cards, [review(1), review(2), review(3)]);
});

test('queue reconciliation removes stale reviews and only shuffles newly due reviews', () => {
  const first = review(1);
  const second = review(2);
  const stale = review(4);
  const addedA = review(3);
  const addedB = review(5);
  const queue = reconcileReviewQueue(
    [first, second, stale],
    [second, addedA, first, addedB],
    { now, random: () => 0 },
  );
  assert.deepEqual(queue, [first, second, addedB, addedA]);

  assert.deepEqual(
    reconcileReviewQueue(
      [review(6, 'pl_en', { nextReviewAt: atDay(1) })],
      [review(6, 'pl_en', { nextReviewAt: atDay(1) })],
      { now },
    ),
    [],
  );
});

test('rated zero-day reviews are not re-added during the same session', () => {
  const rated = review(1, 'pl_en');
  const stillDue = review(2, 'pl_en');
  const updatedRatedReview = review(1, 'pl_en', { rating: 1, nextReviewAt: now.toISOString() });
  assert.deepEqual(
    reconcileReviewQueue([], [updatedRatedReview, stillDue], {
      now,
      ratedReviewKeys: new Set([reviewKey(rated)]),
      random: () => 0,
    }),
    [stillDue],
  );
});

test('recent item avoidance prefers other cards and falls back when all are recent', () => {
  const queue = [review(1, 'en_pl'), review(2), review(3)];
  assert.equal(chooseNextReview(queue, [1]).id, 2);
  assert.equal(chooseNextReview([queue[0], queue[1]], [1, 2]).id, 1);
});

test('rated reviews can be removed and exhausted queues return no review', () => {
  const queue = [review(1), review(2, 'en_pl')];
  assert.deepEqual(removeReviewFromQueue(queue, review(1)), [queue[1]]);
  assert.equal(chooseNextReview([]), null);
});

test('recent history contains only the five most recently shown distinct item IDs', () => {
  let recent = [];
  for (let id = 1; id <= 6; id += 1) recent = rememberRecentItem(recent, id);
  assert.deepEqual(recent, [2, 3, 4, 5, 6]);
  assert.deepEqual(rememberRecentItem(recent, 4), [2, 3, 5, 6, 4]);
});
