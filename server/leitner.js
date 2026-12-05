// Fixed rating-to-interval scheduling and review-queue helpers (legacy filename retained).

import {
  DEFAULT_INTERVALS,
  intervalInputForMinutes,
  isValidStudyIntervals,
} from '../shared/study-settings.js';
import {
  startOfLocalDay,
  startOfLocalHour,
  STUDY_TIME_ZONE,
} from '../shared/calendar-time.js';

const MAX_RECENT_ITEMS = 5;

export const REVIEW_DIRECTIONS = Object.freeze(['pl_en', 'en_pl']);
export { DEFAULT_INTERVALS };

function assertRating(rating) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 6) {
    throw new TypeError('Ocena powtórki musi być liczbą całkowitą od 1 do 6.');
  }
}

function assertDate(value, label) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new TypeError(`${label} musi być prawidłową datą.`);
  }
  return date;
}

function assertDirection(direction) {
  if (!REVIEW_DIRECTIONS.includes(direction)) {
    throw new TypeError('Nieprawidłowy kierunek powtórki.');
  }
}

function itemId(review) {
  const id = review.cardId ?? review.id;
  if (id === undefined || id === null) {
    throw new TypeError('Powtórka musi mieć identyfikator fiszki.');
  }
  return id;
}

export function intervalMinutesForRating(rating, intervals = DEFAULT_INTERVALS) {
  assertRating(rating);
  if (!isValidStudyIntervals(intervals)) {
    throw new TypeError('Interwały muszą zawierać sześć całkowitych wartości minut od 1 do 525600; ocena 1 może wynosić 0.');
  }
  return intervals[rating - 1];
}

export function reviewTransition({ rating, now = new Date(), intervals = DEFAULT_INTERVALS }) {
  const currentDate = assertDate(now, 'Bieżący czas');
  const intervalMinutes = intervalMinutesForRating(rating, intervals);
  let nextReviewDate = new Date(currentDate.getTime() + intervalMinutes * 60_000);

  if (intervalMinutes > 0) {
    const { unit } = intervalInputForMinutes(intervalMinutes);
    if (unit === 'years' || unit === 'days') {
      nextReviewDate = startOfLocalDay(nextReviewDate, STUDY_TIME_ZONE);
    } else if (unit === 'hours') {
      nextReviewDate = startOfLocalHour(nextReviewDate, STUDY_TIME_ZONE);
    } else {
      nextReviewDate.setUTCSeconds(0, 0);
    }
  }

  return {
    rating,
    nextReviewAt: nextReviewDate.toISOString(),
  };
}

export function isDue(nextReviewAt, now = new Date()) {
  const currentTime = assertDate(now, 'Bieżący czas').getTime();
  if (nextReviewAt === null || nextReviewAt === undefined) return true;
  const dueTime = assertDate(nextReviewAt, 'Termin powtórki').getTime();
  return dueTime <= currentTime;
}

export function isRetryAfterFailure(review) {
  const nextReviewAt = review?.nextReviewAt ?? review?.next_review_at;
  return review?.rating === 1 && nextReviewAt !== null && nextReviewAt !== undefined;
}

export function availableRatingsForReview(review) {
  const rating = review?.rating ?? 1;
  assertRating(rating);
  if (isRetryAfterFailure(review)) return [1, 2];

  const nextReviewAt = review?.nextReviewAt ?? review?.next_review_at ?? null;
  if (nextReviewAt === null) return [1, 2, 3, 4, 5, 6];

  const unlockedRating = Math.max(review?.unlockedRating ?? review?.unlocked_rating ?? rating, rating);
  assertRating(unlockedRating);
  return Array.from({ length: Math.min(6, unlockedRating + 1) }, (_, index) => index + 1);
}

export function unlockedRatingAfterChoice(currentUnlockedRating, rating) {
  assertRating(currentUnlockedRating);
  assertRating(rating);
  return rating === 1 ? 1 : Math.max(currentUnlockedRating, rating);
}

export function questionDirectionForReview(reviewDirection, rating) {
  assertDirection(reviewDirection);
  assertRating(rating);
  if (rating !== 6) return reviewDirection;
  return reviewDirection === 'pl_en' ? 'en_pl' : 'pl_en';
}

export function dueReviewsForCard(card, progress = [], now = new Date()) {
  const progressByDirection = new Map();
  for (const entry of progress) {
    assertDirection(entry.direction);
    if (progressByDirection.has(entry.direction)) {
      throw new TypeError('Postęp powtórki zawiera zduplikowany kierunek.');
    }
    progressByDirection.set(entry.direction, entry);
  }

  return REVIEW_DIRECTIONS.flatMap((reviewDirection) => {
    const state = progressByDirection.get(reviewDirection);
    const rating = state?.rating ?? 1;
    const nextReviewAt = state?.nextReviewAt ?? null;
    if (!isDue(nextReviewAt, now)) return [];
    return [{
      ...card,
      reviewDirection,
      questionDirection: questionDirectionForReview(reviewDirection, rating),
      rating,
      unlockedRating: state?.unlockedRating ?? state?.unlocked_rating ?? rating,
      nextReviewAt,
    }];
  });
}

export function reviewKey(review) {
  assertDirection(review.reviewDirection);
  return `${itemId(review)}:${review.reviewDirection}`;
}

export function shuffleReviewQueue(reviews, random = Math.random) {
  if (typeof random !== 'function') throw new TypeError('Losowanie musi być funkcją.');
  const shuffled = [...reviews];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const value = random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) {
      throw new TypeError('Losowanie musi zwracać wartości od 0 do 1 (bez 1).');
    }
    const swapIndex = Math.floor(value * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

export function reconcileReviewQueue(queue, dueReviews, {
  now = new Date(),
  ratedReviewKeys = new Set(),
  random = Math.random,
} = {}) {
  const currentlyDue = dueReviews.filter((review) => isDue(review.nextReviewAt ?? null, now));
  const dueByKey = new Map();
  for (const review of currentlyDue) {
    const key = reviewKey(review);
    if (dueByKey.has(key)) throw new TypeError('Kolejka due zawiera zduplikowaną powtórkę.');
    dueByKey.set(key, review);
  }

  const remaining = [];
  const queuedKeys = new Set();
  for (const review of queue) {
    const key = reviewKey(review);
    const current = dueByKey.get(key);
    if (!current || ratedReviewKeys.has(key) || queuedKeys.has(key)) continue;
    queuedKeys.add(key);
    remaining.push(current);
  }

  const newlyDue = currentlyDue.filter((review) => {
    const key = reviewKey(review);
    return !queuedKeys.has(key) && !ratedReviewKeys.has(key);
  });
  return [...remaining, ...shuffleReviewQueue(newlyDue, random)];
}

export function removeReviewFromQueue(queue, review) {
  const key = reviewKey(review);
  return queue.filter((candidate) => reviewKey(candidate) !== key);
}

export function chooseNextReview(queue, recentItemIds = []) {
  return queue.find((review) => !recentItemIds.includes(itemId(review))) ?? queue[0] ?? null;
}

export function rememberRecentItem(recentItemIds, id) {
  if (id === undefined || id === null) throw new TypeError('Fiszka musi mieć identyfikator.');
  return [...recentItemIds.filter((recentId) => recentId !== id), id].slice(-MAX_RECENT_ITEMS);
}
