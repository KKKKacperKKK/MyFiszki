import { dueReviewsForCard } from './leitner.js';
import { sortCalendarEntries } from '../shared/calendar-time.js';

function assertDate(value, label) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError(`${label} musi być prawidłową datą.`);
  return date;
}

export function calendarMonthRange(month, now = new Date()) {
  const currentDate = assertDate(now, 'Bieżący czas');
  const today = currentDate.toISOString().slice(0, 10);
  const selectedMonth = month ?? today.slice(0, 7);
  if (typeof selectedMonth !== 'string' || !/^\d{4}-\d{2}$/.test(selectedMonth)) {
    throw new TypeError('Miesiąc musi mieć format RRRR-MM.');
  }

  const start = new Date(`${selectedMonth}-01T00:00:00.000Z`);
  if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 7) !== selectedMonth) {
    throw new TypeError('Wybrany miesiąc jest nieprawidłowy.');
  }
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);

  return {
    month: selectedMonth,
    start: start.toISOString(),
    end: end.toISOString(),
    today,
  };
}

export function summarizeStudyCalendar(entries, { month, now = new Date() } = {}) {
  const currentDate = assertDate(now, 'Bieżący czas');
  const range = calendarMonthRange(month, currentDate);
  const currentMonth = range.today.slice(0, 7);
  const lessonsByDate = new Map();
  const entriesByDate = new Map();

  for (const entry of entries) {
    const nextReviewAt = entry.next_review_at ?? null;
    let date;
    const dueReviewDirections = dueReviewsForCard(
      { id: entry.card_id },
      [{ direction: entry.direction, nextReviewAt }],
      currentDate,
    ).map(({ reviewDirection }) => reviewDirection);
    const isDue = dueReviewDirections.includes(entry.direction);

    if (isDue) {
      if (range.month !== currentMonth) continue;
      date = range.today;
    } else {
      const dueDate = assertDate(nextReviewAt, 'Termin powtórki');
      date = dueDate.toISOString().slice(0, 10);
    }

    if (date < range.start.slice(0, 10) || date >= range.end.slice(0, 10)) continue;

    let lessons = lessonsByDate.get(date);
    if (!lessons) {
      lessons = new Map();
      lessonsByDate.set(date, lessons);
    }
    const existing = lessons.get(entry.deck_id) ?? {
      deckId: entry.deck_id,
      deckName: entry.deck_name,
      reviewCount: 0,
    };
    existing.reviewCount += 1;
    lessons.set(entry.deck_id, existing);

    let dayEntries = entriesByDate.get(date);
    if (!dayEntries) {
      dayEntries = [];
      entriesByDate.set(date, dayEntries);
    }
    dayEntries.push({
      deckId: entry.deck_id,
      cardId: entry.card_id,
      direction: entry.direction,
      nextReviewAt: nextReviewAt === null ? null : assertDate(nextReviewAt, 'Termin powtórki').toISOString(),
    });
  }

  return {
    month: range.month,
    today: range.today,
    days: [...lessonsByDate.entries()]
      .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
      .map(([date, lessons]) => ({
        date,
        lessons: [...lessons.values()].sort((a, b) => a.deckName.localeCompare(b.deckName, 'pl')),
        entries: sortCalendarEntries(entriesByDate.get(date) ?? [], currentDate),
      })),
  };
}
