import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarMonthRange, summarizeStudyCalendar } from '../server/study-calendar.js';

const now = new Date('2026-11-27T18:55:00.000Z');

test('calendar month range is valid, exclusive at the end, and defaults to the current month', () => {
  assert.deepEqual(calendarMonthRange(undefined, now), {
    month: '2026-11',
    start: '2026-10-31T23:00:00.000Z',
    end: '2026-11-30T23:00:00.000Z',
    today: '2026-11-27',
  });
  assert.equal(calendarMonthRange('2024-02', now).end, '2024-02-29T23:00:00.000Z');
  assert.throws(() => calendarMonthRange('2026-13', now), TypeError);
  assert.throws(() => calendarMonthRange('2026-1', now), TypeError);
});

test('calendar groups missing and overdue reviews on today and future reviews by date and deck', () => {
  const summary = summarizeStudyCalendar([
    { deck_id: 3, deck_name: 'Angielski', card_id: 10, direction: 'pl_en', next_review_at: null },
    { deck_id: 3, deck_name: 'Angielski', card_id: 10, direction: 'en_pl', next_review_at: '2026-11-20T00:00:00.000Z' },
    { deck_id: 8, deck_name: 'Polski', card_id: 20, direction: 'pl_en', next_review_at: '2026-11-28T00:00:00.000Z' },
    { deck_id: 8, deck_name: 'Polski', card_id: 20, direction: 'en_pl', next_review_at: '2026-12-01T00:00:00.000Z' },
  ], { month: '2026-11', now });

  assert.deepEqual(summary, {
    month: '2026-11',
    today: '2026-11-27',
    days: [
      {
        date: '2026-11-27',
        lessons: [{ deckId: 3, deckName: 'Angielski', reviewCount: 2 }],
        entries: [
          { deckId: 3, cardId: 10, direction: 'en_pl', nextReviewAt: '2026-11-20T00:00:00.000Z' },
          { deckId: 3, cardId: 10, direction: 'pl_en', nextReviewAt: null },
        ],
      },
      {
        date: '2026-11-28',
        lessons: [{ deckId: 8, deckName: 'Polski', reviewCount: 1 }],
        entries: [
          { deckId: 8, cardId: 20, direction: 'pl_en', nextReviewAt: '2026-11-28T00:00:00.000Z' },
        ],
      },
    ],
  });
});

test('calendar does not place past-due reviews on previously viewed months', () => {
  const summary = summarizeStudyCalendar([
    { deck_id: 3, deck_name: 'Angielski', card_id: 10, direction: 'pl_en', next_review_at: '2026-11-20T00:00:00.000Z' },
  ], { month: '2026-10', now });
  assert.deepEqual(summary.days, []);
});

test('calendar reuses due-review logic for each directional entry and sorts within its day', () => {
  const summary = summarizeStudyCalendar([
    { deck_id: 3, deck_name: 'Angielski', card_id: 10, direction: 'pl_en', next_review_at: '2026-11-27T18:55:00.000Z' },
    { deck_id: 3, deck_name: 'Angielski', card_id: 10, direction: 'en_pl', next_review_at: '2026-11-27T18:54:00.000Z' },
    { deck_id: 3, deck_name: 'Angielski', card_id: 11, direction: 'pl_en', next_review_at: null },
  ], { month: '2026-11', now });

  assert.deepEqual(summary.days[0].entries.map(({ cardId, direction }) => [cardId, direction]), [
    [10, 'en_pl'],
    [10, 'pl_en'],
    [11, 'pl_en'],
  ]);
});
