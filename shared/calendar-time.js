export const OVERDUE_AFTER_MINUTES = 60;
export const STUDY_TIME_ZONE = 'Europe/Warsaw';

const formatterCache = new Map();

function assertDate(value, label) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError(`${label} musi być prawidłową datą.`);
  return date;
}

function formattersFor(timeZone) {
  if (!formatterCache.has(timeZone)) {
    formatterCache.set(timeZone, {
      date: new Intl.DateTimeFormat('pl-PL', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone,
      }),
      dateKey: new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone,
      }),
      time: new Intl.DateTimeFormat('pl-PL', {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone,
      }),
    });
  }
  return formatterCache.get(timeZone);
}

function partsFor(date, formatter) {
  const parts = formatter.formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

function formattedDateKey(date, formatter) {
  const values = partsFor(date, formatter);
  return `${values.year}-${values.month}-${values.day}`;
}

export function dateKeyInTimeZone(value, timeZone) {
  const date = assertDate(value, 'Data');
  return formattedDateKey(date, formattersFor(timeZone).dateKey);
}

export function startOfLocalDay(value, timeZone) {
  const date = assertDate(value, 'Data');
  const formatters = formattersFor(timeZone);
  const dateKey = formattedDateKey(date, formatters.dateKey);
  const [year, month, day] = dateKey.split('-').map(Number);
  const targetLocalTime = Date.UTC(year, month - 1, day);
  let timestamp = targetLocalTime;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const candidate = new Date(timestamp);
    const localDate = partsFor(candidate, formatters.dateKey);
    const localTime = partsFor(candidate, formatters.time);
    const localTimestamp = Date.UTC(
      Number(localDate.year),
      Number(localDate.month) - 1,
      Number(localDate.day),
      Number(localTime.hour),
      Number(localTime.minute),
    );
    const adjustedTimestamp = targetLocalTime - (localTimestamp - timestamp);
    if (adjustedTimestamp === timestamp) return candidate;
    timestamp = adjustedTimestamp;
  }

  throw new RangeError('Nie można wyznaczyć początku dnia w podanej strefie czasowej.');
}

export function startOfLocalHour(value, timeZone) {
  const date = assertDate(value, 'Data');
  const { minute } = partsFor(date, formattersFor(timeZone).time);
  return new Date(
    date.getTime()
      - Number(minute) * 60_000
      - date.getUTCSeconds() * 1_000
      - date.getUTCMilliseconds(),
  );
}

export function formatLateness(dueAt, now = new Date()) {
  const dueDate = assertDate(dueAt, 'Termin powtórki');
  const currentDate = assertDate(now, 'Bieżący czas');
  const minutesLate = Math.max(0, Math.floor((currentDate.getTime() - dueDate.getTime()) / 60_000));
  const hours = Math.floor(minutesLate / 60);
  const minutes = minutesLate % 60;
  return hours ? `od ${hours} godz. ${minutes} min` : `od ${minutes} min`;
}

export function calendarEntryPresentation(entry, {
  now = new Date(),
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
} = {}) {
  const currentDate = assertDate(now, 'Bieżący czas');
  const formatters = formattersFor(timeZone);
  const todayKey = formattedDateKey(currentDate, formatters.dateKey);

  if (entry.nextReviewAt === null || entry.nextReviewAt === undefined) {
    return { status: 'new', time: null, date: null, lateness: null };
  }

  const dueDate = assertDate(entry.nextReviewAt, 'Termin powtórki');
  const minutesUntilOrLate = (currentDate.getTime() - dueDate.getTime()) / 60_000;
  const status = minutesUntilOrLate < 0
    ? 'future'
    : minutesUntilOrLate >= OVERDUE_AFTER_MINUTES
      ? 'overdue'
      : 'due';
  const dueDateKey = formattedDateKey(dueDate, formatters.dateKey);

  return {
    status,
    time: formatters.time.format(dueDate),
    date: dueDateKey === todayKey ? null : formatters.date.format(dueDate),
    lateness: status === 'overdue' ? formatLateness(dueDate, currentDate) : null,
  };
}

export function calendarLessonTimes(entries, options = {}) {
  const seen = new Set();
  return entries.flatMap((entry) => {
    const presentation = calendarEntryPresentation(entry, options);
    if (!presentation.time) return [];

    const key = `${presentation.date ?? ''}:${presentation.time}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      dateTime: entry.nextReviewAt,
      time: presentation.time,
      date: presentation.date,
    }];
  });
}

export function sortCalendarEntries(entries, now = new Date()) {
  const currentTime = assertDate(now, 'Bieżący czas').getTime();
  const overdueThreshold = currentTime - OVERDUE_AFTER_MINUTES * 60_000;

  function sortTime(entry) {
    return entry.nextReviewAt == null
      ? currentTime
      : assertDate(entry.nextReviewAt, 'Termin powtórki').getTime();
  }

  function priority(entry) {
    const time = sortTime(entry);
    if (time <= overdueThreshold) return 0;
    if (time <= currentTime) return 1;
    return 2;
  }

  return [...entries].sort((first, second) => {
    return priority(first) - priority(second)
      || sortTime(first) - sortTime(second)
      || Number(first.cardId) - Number(second.cardId)
      || first.direction.localeCompare(second.direction);
  });
}
