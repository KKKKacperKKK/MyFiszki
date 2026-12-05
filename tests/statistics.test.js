import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateStatistics,
  localDateKey,
  normalizeTimeZone,
} from '../server/statistics.js';
import { reviewTransition } from '../server/leitner.js';
import { STUDY_TIME_ZONE } from '../shared/calendar-time.js';

const now = new Date('2026-11-27T12:00:00.000Z');

function aggregate(dailyReviews, cardRows = [], options = {}) {
  const reviewEvents = options.reviewEvents ?? dailyReviews
    .filter((row) => Number(row.reviewCount ?? row.review_count) > 0)
    .map((row) => ({
      card_id: 1,
      direction: 'pl_en',
      rating: 1,
      reviewed_at: `${row.date ?? row.review_date}T12:00:00.000Z`,
    }));
  return aggregateStatistics({
    dailyReviews,
    cardRows,
    reviewEvents,
    now: options.now ?? now,
    timeZone: options.timeZone ?? 'UTC',
  });
}

test('streaks count consecutive local review days and preserve an unfinished today', () => {
  const result = aggregate([
    { date: '2026-11-24', review_count: 2, unique_words: 1 },
    { date: '2026-11-25', review_count: 1, unique_words: 1 },
    { date: '2026-11-26', review_count: 3, unique_words: 2 },
    { date: '2026-11-27', review_count: 0, unique_words: 0 },
  ]);
  assert.deepEqual(result.streak, { current: 3, longest: 3, frozenToday: true });
});

test('today reviews extend the current streak while a gap ends it', () => {
  const current = aggregate([
    { date: '2026-11-25', review_count: 1, unique_words: 1 },
    { date: '2026-11-26', review_count: 1, unique_words: 1 },
    { date: '2026-11-27', review_count: 1, unique_words: 1 },
  ]);
  assert.deepEqual(current.streak, { current: 3, longest: 3, frozenToday: false });

  const afterGap = aggregate([
    { date: '2026-11-24', review_count: 1, unique_words: 1 },
    { date: '2026-11-26', review_count: 1, unique_words: 1 },
  ]);
  assert.deepEqual(afterGap.streak, { current: 1, longest: 1, frozenToday: true });
});

test('longest streak is independent from the current streak', () => {
  const result = aggregate([
    { date: '2026-10-01', review_count: 1, unique_words: 1 },
    { date: '2026-10-02', review_count: 1, unique_words: 1 },
    { date: '2026-10-03', review_count: 1, unique_words: 1 },
    { date: '2026-11-26', review_count: 1, unique_words: 1 },
  ]);
  assert.deepEqual(result.streak, { current: 1, longest: 3, frozenToday: true });
});

test('local dates honor Warsaw midnight and daylight-saving transitions', () => {
  assert.equal(localDateKey('2026-11-26T22:59:00.000Z', 'Europe/Warsaw'), '2026-11-26');
  assert.equal(localDateKey('2026-11-26T23:00:00.000Z', 'Europe/Warsaw'), '2026-11-27');
  assert.equal(localDateKey('2026-03-29T00:30:00.000Z', 'Europe/Warsaw'), '2026-03-29');
  assert.equal(localDateKey('2026-03-29T01:30:00.000Z', 'Europe/Warsaw'), '2026-03-29');
  assert.equal(localDateKey('2026-03-29T22:30:00.000Z', 'Europe/Warsaw'), '2026-03-30');
});

test('daily series includes zero days and counts unique words separately from reviews', () => {
  const result = aggregate([
    { date: '2026-11-27', review_count: 3, unique_words: 2 },
    { date: '2026-11-25', review_count: 1, unique_words: 1 },
  ]);
  assert.equal(result.days.length, 30);
  assert.deepEqual(result.days.at(-1), { date: '2026-11-27', reviews: 3, words: 2 });
  assert.deepEqual(result.days.at(-2), { date: '2026-11-26', reviews: 0, words: 0 });
  assert.equal(result.totals.reviews, 4);
  assert.equal(result.totals.reviewsToday, 3);
});

test('word learning requires both directions and defaults missing progress to rating one', () => {
  const result = aggregate([], [
    { card_id: 1, direction: 'pl_en', rating: 4, next_review_at: null },
    { card_id: 1, direction: 'en_pl', rating: 3, next_review_at: null },
    { card_id: 2, direction: 'pl_en', rating: 4, next_review_at: null },
    { card_id: 2, direction: 'en_pl', rating: 4, next_review_at: null },
    { card_id: 3, direction: 'pl_en', rating: null, next_review_at: null },
    { card_id: 3, direction: 'en_pl', rating: null, next_review_at: null },
  ]);
  assert.deepEqual(result.learning.words, {
    notLearned: { count: 1, percent: 33.33 },
    inProgress: { count: 1, percent: 33.33 },
    learned: { count: 1, percent: 33.33 },
  });
  assert.deepEqual(result.learning.directions, { notLearned: 2, inProgress: 1, learned: 3 });
  assert.deepEqual(result.ratingDistribution, [
    { rating: 1, count: 2 },
    { rating: 2, count: 0 },
    { rating: 3, count: 1 },
    { rating: 4, count: 3 },
    { rating: 5, count: 0 },
    { rating: 6, count: 0 },
  ]);
});

test('due counts reuse directional scheduler rules for now and the following seven days', () => {
  const result = aggregate([], [
    { card_id: 1, direction: 'pl_en', rating: 2, next_review_at: '2026-11-27T11:00:00.000Z' },
    { card_id: 1, direction: 'en_pl', rating: 3, next_review_at: '2026-12-01T12:00:00.000Z' },
    { card_id: 2, direction: 'pl_en', rating: 4, next_review_at: '2026-12-05T12:00:00.000Z' },
    { card_id: 2, direction: 'en_pl', rating: null, next_review_at: null },
  ]);
  assert.deepEqual(result.due, { now: 2, next7Days: 1 });
});

test('days without lessons freeze the streak automatically without increasing it', () => {
  const firstReviewAt = '2026-11-01T10:00:00.000Z';
  const nextReviewAt = reviewTransition({ rating: 6, now: firstReviewAt }).nextReviewAt;
  const dailyReviews = [{ date: '2026-11-01', review_count: 2, unique_words: 1 }];
  const reviewEvents = ['pl_en', 'en_pl'].map((direction) => ({
    card_id: 1,
    direction,
    rating: 6,
    reviewed_at: firstReviewAt,
  }));
  const cardRows = ['pl_en', 'en_pl'].map((direction) => ({
    card_id: 1,
    created_at: '2026-10-01T00:00:00.000Z',
    direction,
    rating: 6,
    next_review_at: nextReviewAt,
    updated_at: firstReviewAt,
  }));

  const frozen = aggregateStatistics({
    dailyReviews,
    cardRows,
    reviewEvents,
    now: new Date('2026-11-27T12:00:00.000Z'),
    timeZone: STUDY_TIME_ZONE,
  });
  assert.deepEqual(frozen.streak, { current: 1, longest: 1, frozenToday: true });

  const dueToday = aggregateStatistics({
    dailyReviews,
    cardRows,
    reviewEvents,
    now: new Date('2026-12-01T12:00:00.000Z'),
    timeZone: STUDY_TIME_ZONE,
  });
  assert.deepEqual(dueToday.streak, { current: 1, longest: 1, frozenToday: false });

  const missedLesson = aggregateStatistics({
    dailyReviews,
    cardRows,
    reviewEvents,
    now: new Date('2026-12-02T12:00:00.000Z'),
    timeZone: STUDY_TIME_ZONE,
  });
  assert.equal(missedLesson.streak.current, 0);
});

test('invalid timezone input falls back to Europe/Warsaw', () => {
  assert.equal(normalizeTimeZone('Not/AZone'), 'Europe/Warsaw');
  assert.equal(normalizeTimeZone(undefined), 'Europe/Warsaw');
  assert.equal(normalizeTimeZone('UTC'), 'UTC');
});
