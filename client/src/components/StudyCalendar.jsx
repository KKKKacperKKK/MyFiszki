import { useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { Button } from './ui.jsx';
import { LessonList } from './LessonList.jsx';
import { cx } from '../lib/utils.js';
import { calendarLessonTimes, STUDY_TIME_ZONE } from '../../../shared/calendar-time.js';

const WEEKDAYS = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Niedz'];

function dateLabel(date, options) {
  return new Date(`${date}T00:00:00.000Z`).toLocaleDateString('pl-PL', {
    ...options,
    timeZone: 'UTC',
  });
}

function deckAvailabilityLabel(count) {
  if (count === 1) return '1 zestaw oczekuje na zrobienie';
  const lastTwoDigits = count % 100;
  const lastDigit = count % 10;
  const noun = lastDigit >= 2 && lastDigit <= 4 && (lastTwoDigits < 12 || lastTwoDigits > 14) ? 'zestawy' : 'zestawów';
  return `${count} ${noun} oczekują na zrobienie`;
}

function calendarCells(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  const firstDay = new Date(Date.UTC(year, monthNumber - 1, 1));
  const dayOffset = (firstDay.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const cellCount = Math.ceil((dayOffset + daysInMonth) / 7) * 7;

  return Array.from({ length: cellCount }, (_, index) => {
    const date = new Date(Date.UTC(year, monthNumber - 1, index - dayOffset + 1));
    return {
      date: date.toISOString().slice(0, 10),
      inMonth: date.getUTCMonth() === monthNumber - 1,
    };
  });
}

export default function StudyCalendar({
  month,
  globalCalendar,
  deckName,
  today,
  selectedDate,
  days,
  loading,
  error,
  onRetry,
  starting,
  startError,
  onMonthChange,
  onDateSelect,
  onToday,
  onStartLesson,
  onStartAllLessons,
}) {
  const [now, setNow] = useState(() => new Date());
  const timeZone = STUDY_TIME_ZONE;

  useEffect(() => {
    const refreshNow = () => {
      if (!document.hidden) setNow(new Date());
    };
    const timer = window.setInterval(refreshNow, 60_000);
    document.addEventListener('visibilitychange', refreshNow);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshNow);
    };
  }, []);

  const lessonsByDate = new Map(days.map((day) => [day.date, day.lessons]));
  const cells = calendarCells(month);
  const selectedEntries = days.find((day) => day.date === selectedDate)?.entries ?? [];
  const entriesByDeck = new Map();
  const firstEntryIndexByDeck = new Map();
  selectedEntries.forEach((entry, index) => {
    const deckEntries = entriesByDeck.get(entry.deckId) ?? [];
    deckEntries.push(entry);
    entriesByDeck.set(entry.deckId, deckEntries);
    if (!firstEntryIndexByDeck.has(entry.deckId)) firstEntryIndexByDeck.set(entry.deckId, index);
  });
  const selectedLessons = (lessonsByDate.get(selectedDate) ?? [])
    .map((lesson) => ({ ...lesson, entries: entriesByDeck.get(lesson.deckId) ?? [] }))
    .sort((first, second) => firstEntryIndexByDeck.get(first.deckId) - firstEntryIndexByDeck.get(second.deckId));
  const isSelectedToday = selectedDate === today;
  const monthTitle = dateLabel(`${month}-01`, { month: 'long', year: 'numeric' });

  return (
    <section className="w-full rounded-3xl border border-line bg-surface p-4 text-left shadow-sm sm:p-6" aria-labelledby="study-calendar-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-accent">
            <CalendarDays className="size-5" aria-hidden="true" />
            <h2 id="study-calendar-title" className="font-semibold text-ink">Kalendarz lekcji</h2>
          </div>
          <p className="mt-1 text-sm text-muted">
            {globalCalendar ? 'Zaplanowane powtórki ze wszystkich zestawów' : `Terminy powtórek: ${deckName}`}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={onToday}>Dzisiaj</Button>
      </div>

      <div className="mt-5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onMonthChange(-1)}
          className="inline-flex size-10 items-center justify-center rounded-xl text-muted transition-colors hover:bg-subtle hover:text-ink"
          aria-label="Poprzedni miesiąc"
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <h3 className="font-semibold capitalize">{monthTitle}</h3>
        <button
          type="button"
          onClick={() => onMonthChange(1)}
          className="inline-flex size-10 items-center justify-center rounded-xl text-muted transition-colors hover:bg-subtle hover:text-ink"
          aria-label="Następny miesiąc"
        >
          <ChevronRight className="size-5" aria-hidden="true" />
        </button>
      </div>

      {error ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3" role="alert">
          <p className="text-sm text-danger">{error}</p>
          <Button size="sm" variant="ghost" onClick={onRetry}>Spróbuj ponownie</Button>
        </div>
      ) : null}
      {loading ? <p className="mt-3 text-sm text-muted" role="status">Wczytywanie kalendarza…</p> : null}

      <div className="mt-3 grid grid-cols-7 gap-1 text-center sm:gap-2" aria-label="Dni tygodnia">
        {WEEKDAYS.map((weekday) => (
          <span key={weekday} className="py-2 text-xs font-medium text-muted">{weekday}</span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-2" role="group" aria-label="Wybierz dzień">
        {cells.map(({ date, inMonth }) => {
          const dateLessons = lessonsByDate.get(date) ?? [];
          const lessonCount = dateLessons.length;
          const isToday = date === today;
          const isSelected = date === selectedDate;
          const label = `${dateLabel(date, { dateStyle: 'full' })}${lessonCount ? `, ${deckAvailabilityLabel(lessonCount)}` : ''}`;

          return (
            <button
              key={date}
              type="button"
              disabled={!inMonth}
              onClick={() => onDateSelect(date)}
              aria-label={label}
              aria-pressed={isSelected}
              aria-current={isToday ? 'date' : undefined}
              className={cx(
                'relative flex h-12 flex-col items-center justify-center rounded-xl text-sm transition-colors disabled:pointer-events-none disabled:opacity-0 sm:h-20 sm:justify-start sm:pt-2',
                isSelected ? 'bg-accent text-white' : 'text-ink hover:bg-subtle',
                isToday && !isSelected ? 'ring-2 ring-accent ring-inset' : '',
              )}
            >
              <span className="flex items-center gap-1">
                {Number(date.slice(-2))}
                {lessonCount ? (
                  <span className={cx('mt-0.5 min-w-4 rounded-full px-1 text-[10px] leading-4', isSelected ? 'bg-white/20 text-white' : 'bg-accent-soft text-accent')}>
                    {lessonCount}
                  </span>
                ) : null}
              </span>
              {lessonCount ? (
                <span className="mt-1 hidden w-full flex-col items-center gap-0.5 overflow-hidden px-1 text-[9px] leading-3 sm:flex">
                  {dateLessons.slice(0, 2).map((lesson) => (
                    <span key={lesson.deckId} className="line-clamp-2 w-full whitespace-normal break-words px-0.5 text-[8px] leading-3" title={lesson.deckName}>
                      {lesson.deckName}
                    </span>
                  ))}
                  {lessonCount > 2 ? <span>+{lessonCount - 2} kolejne</span> : null}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <section className="mt-5 border-t border-line pt-4" aria-live="polite">
        <h3 className="font-semibold capitalize">{dateLabel(selectedDate, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
        {startError ? <p className="mt-2 text-sm text-danger" role="alert">{startError}</p> : null}
        {selectedLessons.length ? (
          <LessonList key={selectedDate} count={selectedLessons.length} label="Lekcje wybranego dnia" className="mt-3">
            {selectedLessons.map((lesson) => {
              const lessonTimes = calendarLessonTimes(lesson.entries, { now, timeZone });
              return (
              <li key={lesson.deckId} className="flex flex-col gap-3 rounded-2xl bg-subtle p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{lesson.deckName}</p>
                  {lessonTimes.length ? (
                    <p
                      className="mt-1 inline-flex flex-wrap items-center gap-x-1.5 text-sm text-muted"
                      aria-label={`Godziny powtórek: ${lessonTimes.map(({ time, date }) => [time, date].filter(Boolean).join(', ')).join('; ')}`}
                    >
                      <Clock className="size-4" aria-hidden="true" />
                      <span>{lessonTimes.length === 1 ? 'Godzina powtórki:' : 'Godziny powtórek:'}</span>
                      {lessonTimes.map(({ dateTime, time, date }) => (
                        <span key={`${date ?? 'dzisiaj'}-${time}`} className="whitespace-nowrap">
                          <time dateTime={dateTime}>{time}</time>
                          {date ? `, ${date}` : ''}
                        </span>
                      ))}
                    </p>
                  ) : null}
                </div>
                {isSelectedToday ? (
                  <Button variant="primary" loading={starting} disabled={starting} onClick={() => onStartLesson(lesson.deckId)}>
                    Zrób tę lekcję
                  </Button>
                ) : null}
              </li>
              );
            })}
          </LessonList>
        ) : (
          <p className="mt-2 text-sm text-muted">Na ten dzień nie ma zaplanowanych powtórek.</p>
        )}
        {selectedLessons.length > 0 && <p className="mt-3 text-sm text-muted">
          {isSelectedToday ? 'Pozostało lekcji' : 'Zaplanowane lekcje'} · {selectedLessons.length}
          {selectedLessons.length > 3 && ' · Przewiń listę, aby zobaczyć kolejne'}
        </p>}
        {globalCalendar && isSelectedToday && selectedLessons.length > 1 ? (
          <Button
            className="mt-3 w-full"
            variant="primary"
            loading={starting}
            disabled={starting}
            onClick={() => onStartAllLessons(selectedLessons.map((lesson) => lesson.deckId))}
          >
            Zrób wszystkie ({selectedLessons.length})
          </Button>
        ) : null}
      </section>
    </section>
  );
}
