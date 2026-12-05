import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calendarEntryPresentation,
  calendarLessonTimes,
  dateKeyInTimeZone,
  formatLateness,
  OVERDUE_AFTER_MINUTES,
  startOfLocalDay,
  startOfLocalHour,
  sortCalendarEntries,
} from '../shared/calendar-time.js';

const timeZone = 'Europe/Warsaw';

test('local time boundaries use the configured time zone across daylight-saving changes', () => {
  assert.equal(
    dateKeyInTimeZone('2026-12-03T00:00:00.000Z', timeZone),
    '2026-12-03',
  );
  assert.equal(
    startOfLocalDay('2026-12-03T14:48:00.000Z', timeZone).toISOString(),
    '2026-12-02T23:00:00.000Z',
  );
  assert.equal(
    startOfLocalDay('2026-03-29T12:00:00.000Z', timeZone).toISOString(),
    '2026-03-28T23:00:00.000Z',
  );
  assert.equal(
    startOfLocalHour('2026-12-02T15:36:42.123Z', timeZone).toISOString(),
    '2026-12-02T15:00:00.000Z',
  );
});

test('calendar entries classify future, due, threshold, and new reviews', () => {
  const now = new Date('2026-11-28T12:00:00.000Z');
  const presentation = (nextReviewAt) => calendarEntryPresentation(
    { nextReviewAt },
    { now, timeZone },
  );

  assert.equal(presentation('2026-11-28T12:01:00.000Z').status, 'future');
  assert.equal(presentation(now).status, 'due');
  assert.equal(
    presentation(new Date(now.getTime() - OVERDUE_AFTER_MINUTES * 60_000 + 1_000).toISOString()).status,
    'due',
  );
  assert.equal(
    presentation(new Date(now.getTime() - OVERDUE_AFTER_MINUTES * 60_000).toISOString()).status,
    'overdue',
  );
  assert.equal(
    presentation(new Date(now.getTime() - OVERDUE_AFTER_MINUTES * 60_000 - 1_000).toISOString()).status,
    'overdue',
  );
  assert.deepEqual(presentation(null), { status: 'new', time: null, date: null, lateness: null });
});

test('formats lateness as elapsed hours and minutes', () => {
  assert.equal(
    formatLateness('2026-11-28T09:45:00.000Z', new Date('2026-11-28T11:55:00.000Z')),
    'od 2 godz. 10 min',
  );
  assert.equal(
    formatLateness('2026-11-28T11:54:00.000Z', new Date('2026-11-28T11:55:00.000Z')),
    'od 1 min',
  );
});

test('formats local dates around midnight and the Warsaw daylight-saving transition', () => {
  const afterLocalMidnight = calendarEntryPresentation(
    { nextReviewAt: '2026-11-28T23:30:00.000Z' },
    { now: new Date('2026-11-28T22:30:00.000Z'), timeZone },
  );
  assert.deepEqual(afterLocalMidnight, {
    status: 'future',
    time: '00:30',
    date: '29 lis 2026',
    lateness: null,
  });

  const afterDstJump = calendarEntryPresentation(
    { nextReviewAt: '2026-03-29T01:30:00.000Z' },
    { now: new Date('2026-03-29T00:30:00.000Z'), timeZone },
  );
  assert.equal(afterDstJump.time, '03:30');
  assert.equal(afterDstJump.date, null);
});

test('shows unique due times once at lesson level', () => {
  const lessonTimes = calendarLessonTimes([
    { nextReviewAt: '2026-11-28T12:00:00.000Z' },
    { nextReviewAt: '2026-11-28T12:00:00.000Z' },
    { nextReviewAt: null },
    { nextReviewAt: '2026-11-28T13:30:00.000Z' },
  ], {
    now: new Date('2026-11-28T11:00:00.000Z'),
    timeZone,
  });

  assert.deepEqual(lessonTimes, [
    { dateTime: '2026-11-28T12:00:00.000Z', time: '13:00', date: null },
    { dateTime: '2026-11-28T13:30:00.000Z', time: '14:30', date: null },
  ]);
});

test('sorts overdue entries first, then by due time within a day', () => {
  const entries = [
    { cardId: 3, direction: 'pl_en', nextReviewAt: '2026-11-28T12:30:00.000Z' },
    { cardId: 2, direction: 'pl_en', nextReviewAt: '2026-11-28T10:00:00.000Z' },
    { cardId: 1, direction: 'en_pl', nextReviewAt: null },
    { cardId: 2, direction: 'en_pl', nextReviewAt: '2026-11-28T10:00:00.000Z' },
  ];

  assert.deepEqual(
    sortCalendarEntries(entries, new Date('2026-11-28T13:00:00.000Z')).map(({ cardId, direction }) => [cardId, direction]),
    [[2, 'en_pl'], [2, 'pl_en'], [3, 'pl_en'], [1, 'en_pl']],
  );
});
