import { dueReviewsForCard, REVIEW_DIRECTIONS, reviewTransition } from './leitner.js';

export const DEFAULT_TIME_ZONE = 'Europe/Warsaw';
export const LEARNED_MIN_RATING = 4;
const IN_PROGRESS_MIN_RATING = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || !timeZone.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimeZone(timeZone) {
  return isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
}

export function localDateKey(value, timeZone = DEFAULT_TIME_ZONE) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('Bieżący czas musi być prawidłową datą.');
  if (!isValidTimeZone(timeZone)) throw new TypeError('Strefa czasowa musi być prawidłową strefą IANA.');
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
}

function shiftDateKey(dateKey, offset) {
  if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new TypeError('Data musi mieć format RRRR-MM-DD.');
  }
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dateKey) {
    throw new TypeError('Data musi być prawidłowym dniem kalendarzowym.');
  }
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function statusForRating(rating) {
  if (rating >= LEARNED_MIN_RATING) return 'learned';
  if (rating >= IN_PROGRESS_MIN_RATING) return 'inProgress';
  return 'notLearned';
}

function emptyStatusCounts() {
  return { notLearned: 0, inProgress: 0, learned: 0 };
}

function addReviewableRange(ranges, start, end, lowerBound, upperBound) {
  if (!start || !end) return;
  const first = start < lowerBound ? lowerBound : start;
  const last = end > upperBound ? upperBound : end;
  if (first > last) return;

  ranges.set(first, (ranges.get(first) ?? 0) + 1);
  const afterLast = shiftDateKey(last, 1);
  ranges.set(afterLast, (ranges.get(afterLast) ?? 0) - 1);
}

function reviewableDaysForStreak(cardRows, reviewEvents, startDate, today, timeZone) {
  const cardsById = new Map();
  for (const row of cardRows) {
    const cardId = row.cardId ?? row.card_id;
    if (cardId === undefined || cardId === null) throw new TypeError('Karta musi mieć identyfikator.');
    if (!cardsById.has(cardId)) {
      cardsById.set(cardId, {
        createdAt: row.createdAt ?? row.created_at ?? null,
        progress: new Map(),
      });
    }
    if (row.rating !== null && row.rating !== undefined) {
      cardsById.get(cardId).progress.set(row.direction, {
        rating: Number(row.rating),
        nextReviewAt: row.nextReviewAt ?? row.next_review_at ?? null,
        updatedAt: row.updatedAt ?? row.updated_at ?? null,
      });
    }
  }

  const eventsByDirection = new Map();
  for (const event of reviewEvents) {
    const cardId = event.cardId ?? event.card_id;
    const direction = event.direction;
    if (cardId === undefined || cardId === null || !REVIEW_DIRECTIONS.includes(direction)) {
      throw new TypeError('Wpis historii powtórek musi mieć prawidłową fiszkę i kierunek.');
    }
    if (!cardsById.has(cardId)) cardsById.set(cardId, { createdAt: null, progress: new Map() });
    const reviewedAt = event.reviewedAt ?? event.reviewed_at;
    const eventTime = reviewedAt instanceof Date ? reviewedAt : new Date(reviewedAt);
    if (!Number.isFinite(eventTime.getTime())) throw new TypeError('Data powtórki musi być prawidłowa.');
    const key = `${cardId}:${direction}`;
    if (!eventsByDirection.has(key)) eventsByDirection.set(key, []);
    eventsByDirection.get(key).push({ ...event, cardId, direction, reviewedAt: eventTime });
  }

  const ranges = new Map();
  for (const [cardId, card] of cardsById) {
    const createdDate = card.createdAt ? localDateKey(card.createdAt, timeZone) : startDate;
    for (const direction of REVIEW_DIRECTIONS) {
      const key = `${cardId}:${direction}`;
      const events = (eventsByDirection.get(key) ?? []).sort((a, b) => a.reviewedAt - b.reviewedAt);
      const progress = card.progress.get(direction);

      if (events.length) {
        const firstEventDate = localDateKey(events[0].reviewedAt, timeZone);
        addReviewableRange(
          ranges,
          createdDate < startDate ? startDate : createdDate,
          firstEventDate,
          startDate,
          today,
        );

        events.forEach((event, index) => {
          const nextReviewAt = reviewTransition({ rating: Number(event.rating), now: event.reviewedAt }).nextReviewAt;
          const dueDate = localDateKey(nextReviewAt, timeZone);
          const nextEventDate = events[index + 1]
            ? localDateKey(events[index + 1].reviewedAt, timeZone)
            : today;
          addReviewableRange(ranges, dueDate, nextEventDate, startDate, today);
        });
        continue;
      }

      if (!progress) {
        addReviewableRange(ranges, createdDate < startDate ? startDate : createdDate, today, startDate, today);
        continue;
      }

      const updatedDate = progress.updatedAt ? localDateKey(progress.updatedAt, timeZone) : null;
      if (updatedDate && updatedDate >= startDate) {
        addReviewableRange(ranges, startDate, updatedDate, startDate, today);
      }
      const dueDate = progress.nextReviewAt
        ? localDateKey(progress.nextReviewAt, timeZone)
        : (updatedDate && updatedDate >= startDate ? updatedDate : startDate);
      addReviewableRange(ranges, dueDate, today, startDate, today);
    }
  }

  const boundaries = [...ranges.entries()].sort(([dateA], [dateB]) => dateA.localeCompare(dateB));
  const reviewableDays = new Set();
  let boundaryIndex = 0;
  let activeRanges = 0;
  for (let date = startDate; date <= today; date = shiftDateKey(date, 1)) {
    while (boundaryIndex < boundaries.length && boundaries[boundaryIndex][0] <= date) {
      activeRanges += boundaries[boundaryIndex][1];
      boundaryIndex += 1;
    }
    if (activeRanges > 0) reviewableDays.add(date);
  }
  return reviewableDays;
}

function buildProgressSummary(cardRows, now) {
  const cardsById = new Map();
  for (const row of cardRows) {
    const cardId = row.cardId ?? row.card_id;
    if (cardId === undefined || cardId === null) throw new TypeError('Karta musi mieć identyfikator.');
    if (!cardsById.has(cardId)) cardsById.set(cardId, []);
    if (row.rating !== null && row.rating !== undefined) {
      cardsById.get(cardId).push({
        direction: row.direction,
        rating: Number(row.rating),
        nextReviewAt: row.nextReviewAt ?? row.next_review_at ?? null,
      });
    }
  }

  const directionStatuses = emptyStatusCounts();
  const wordStatuses = emptyStatusCounts();
  const ratingDistribution = Array.from({ length: 6 }, (_, index) => ({ rating: index + 1, count: 0 }));
  let dueNow = 0;
  let dueByNextWeek = 0;
  const nextWeek = new Date(now.getTime() + 7 * DAY_MS);

  for (const [cardId, progress] of cardsById) {
    const ratings = REVIEW_DIRECTIONS.map((direction) => {
      const state = progress.find((entry) => entry.direction === direction);
      const rating = state?.rating ?? 1;
      directionStatuses[statusForRating(rating)] += 1;
      ratingDistribution[rating - 1].count += 1;
      return rating;
    });

    const wordStatus = ratings.every((rating) => rating >= LEARNED_MIN_RATING)
      ? 'learned'
      : ratings.every((rating) => rating === 1)
        ? 'notLearned'
        : 'inProgress';
    wordStatuses[wordStatus] += 1;

    const card = { id: cardId };
    dueNow += dueReviewsForCard(card, progress, now).length;
    dueByNextWeek += dueReviewsForCard(card, progress, nextWeek).length;
  }

  return {
    words: Object.fromEntries(Object.entries(wordStatuses).map(([status, count]) => [
      status,
      { count, percent: cardsById.size ? Math.round((count / cardsById.size) * 10000) / 100 : 0 },
    ])),
    directions: directionStatuses,
    ratingDistribution,
    dueNow,
    dueNext7Days: dueByNextWeek - dueNow,
    totalWords: cardsById.size,
  };
}

export function aggregateStatistics({
  dailyReviews,
  cardRows,
  reviewEvents = [],
  now = new Date(),
  timeZone = DEFAULT_TIME_ZONE,
}) {
  const currentTime = now instanceof Date ? new Date(now) : new Date(now);
  if (!Number.isFinite(currentTime.getTime())) throw new TypeError('Bieżący czas musi być prawidłową datą.');
  if (!isValidTimeZone(timeZone)) throw new TypeError('Strefa czasowa musi być prawidłową strefą IANA.');

  const dailyByDate = new Map();
  for (const row of dailyReviews) {
    const date = row.date ?? row.review_date;
    if (typeof date !== 'string') throw new TypeError('Dzień powtórki musi być tekstem.');
    const reviewCount = Number(row.reviewCount ?? row.review_count);
    const uniqueWords = Number(row.uniqueWords ?? row.unique_words);
    if (!Number.isInteger(reviewCount) || reviewCount < 0 || !Number.isInteger(uniqueWords) || uniqueWords < 0) {
      throw new TypeError('Liczby powtórek muszą być nieujemnymi liczbami całkowitymi.');
    }
    dailyByDate.set(date, { reviews: reviewCount, words: uniqueWords });
  }

  const today = localDateKey(currentTime, timeZone);
  const reviewedDates = [...dailyByDate.entries()]
    .filter(([, values]) => values.reviews > 0)
    .map(([date]) => date)
    .sort();
  const eligibleEvents = reviewEvents.filter((event) => {
    const reviewedAt = event.reviewedAt ?? event.reviewed_at;
    const date = reviewedAt instanceof Date ? reviewedAt : new Date(reviewedAt);
    return date.getTime() <= currentTime.getTime();
  });
  const trackedFrom = eligibleEvents.length
    ? eligibleEvents
      .map((event) => localDateKey(event.reviewedAt ?? event.reviewed_at, timeZone))
      .sort()[0]
    : null;
  const reviewableDays = trackedFrom
    ? reviewableDaysForStreak(cardRows, eligibleEvents, trackedFrom, today, timeZone)
    : new Set();

  let longestStreak = 0;
  let currentRun = 0;
  if (trackedFrom) {
    for (let date = trackedFrom; date <= today; date = shiftDateKey(date, 1)) {
      if ((dailyByDate.get(date)?.reviews ?? 0) > 0) {
        currentRun += 1;
        longestStreak = Math.max(longestStreak, currentRun);
      } else if (reviewableDays.has(date)) {
        currentRun = 0;
      }
    }
  }

  let currentStreak = 0;
  if (trackedFrom) {
    for (let date = today; date >= trackedFrom; date = shiftDateKey(date, -1)) {
      if ((dailyByDate.get(date)?.reviews ?? 0) > 0) {
        currentStreak += 1;
      } else if (date !== today && reviewableDays.has(date)) {
        break;
      }
    }
  }

  const hasLessonToday = cardRows.some((row) => {
    const nextReviewAt = row.nextReviewAt ?? row.next_review_at ?? null;
    return nextReviewAt === null || localDateKey(nextReviewAt, timeZone) <= today;
  });
  const days = Array.from({ length: 30 }, (_, index) => {
    const date = shiftDateKey(today, index - 29);
    const values = dailyByDate.get(date) ?? { reviews: 0, words: 0 };
    return { date, reviews: values.reviews, words: values.words };
  });
  const progress = buildProgressSummary(cardRows, currentTime);
  const reviewsEver = [...dailyByDate.values()].reduce((total, day) => total + day.reviews, 0);

  return {
    timeZone,
    streak: {
      current: currentStreak,
      longest: longestStreak,
      frozenToday: !hasLessonToday && (dailyByDate.get(today)?.reviews ?? 0) === 0,
    },
    days,
    learning: { words: progress.words, directions: progress.directions },
    ratingDistribution: progress.ratingDistribution,
    due: { now: progress.dueNow, next7Days: progress.dueNext7Days },
    totals: {
      words: progress.totalWords,
      reviews: reviewsEver,
      reviewsToday: dailyByDate.get(today)?.reviews ?? 0,
    },
  };
}
