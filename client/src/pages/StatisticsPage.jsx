import { useId, useEffect } from 'react';
import { BarChart3, Clock3, Flame, Trophy, WifiOff } from 'lucide-react';
import { Button, Skeleton, StatePanel } from '../components/ui.jsx';
import { useDocumentTitle, useFetch } from '../lib/hooks.js';
import { cardsLabel, plural } from '../lib/utils.js';

import { dateKeyInTimeZone, STUDY_TIME_ZONE as timeZone } from '../../../shared/calendar-time.js';
import { Rewards } from '../components/Rewards.jsx';
import { Goal, Week } from '../components/Progress.jsx';
const STATUS_LABELS = [
  { key: 'notLearned', label: 'Nienauczone', className: 'bg-line-strong' },
  { key: 'inProgress', label: 'W trakcie', className: 'bg-warning' },
  { key: 'learned', label: 'Nauczone', className: 'bg-success' },
];

function formattedDay(date) {
  return new Date(`${date}T00:00:00.000Z`).toLocaleDateString('pl-PL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

function reviewLabel(count) {
  return `${count} ${plural(count, 'powtórka', 'powtórki', 'powtórek')}`;
}

function streakLabel(count) {
  return `${count} ${plural(count, 'dzień z powtórką', 'dni z powtórką', 'dni z powtórką')}`;
}

function StatCard({ icon: Icon, label, value, detail }) {
  return (
    <article className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm font-medium text-muted">
        <Icon className="size-4 text-accent" aria-hidden="true" />
        {label}
      </div>
      <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight">{value}</p>
      {detail ? <p className="mt-1 text-sm text-muted">{detail}</p> : null}
    </article>
  );
}

function DailyReviewsChart({ days }) {
  const id = useId();
  const maxWords = Math.max(1, ...days.map((day) => day.words));
  const width = 900;
  const baseY = 164;
  const chartHeight = 126;
  const slotWidth = width / days.length;
  const tickDays = days.filter((_, index) => index % 5 === 0 || index === days.length - 1);

  return (
    <section className="rounded-3xl border border-line bg-surface p-4 sm:p-6" aria-labelledby={`${id}-title`}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id={`${id}-title`} className="font-serif text-xl font-semibold tracking-tight">Ostatnie 30 dni</h2>
          <p className="mt-1 text-sm text-muted">Liczba unikalnych fiszek powtórzonych każdego dnia.</p>
        </div>
        <p id={`${id}-summary`} className="text-sm text-muted">
          Powtórzone fiszki razem: {cardsLabel(days.reduce((sum, day) => sum + day.words, 0))}.
        </p>
      </div>
      <div className="mt-5">
        <svg
          className="h-[180px] w-full text-ink"
          viewBox={`0 0 ${width} 220`}
          preserveAspectRatio="none"
          role="img"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-summary`}
        >
          <line x1="0" y1={baseY} x2={width} y2={baseY} className="stroke-line-strong" strokeWidth="1" />
          {days.map((day, index) => {
            const x = index * slotWidth + slotWidth * 0.28;
            const barWidth = slotWidth * 0.44;
            const barHeight = (day.words / maxWords) * chartHeight;
            const barLabel = `${formattedDay(day.date)}: ${cardsLabel(day.words)}, ${reviewLabel(day.reviews)}`;
            return (
              <g key={day.date}>
                <rect
                  x={x}
                  y={baseY - Math.max(barHeight, 1)}
                  width={barWidth}
                  height={Math.max(barHeight, 1)}
                  rx="3"
                  className={day.words ? 'fill-accent' : 'fill-line'}
                  aria-label={barLabel}
                >
                  <title>{barLabel}</title>
                </rect>
                {day.words ? (
                  <text x={x + barWidth / 2} y={baseY - barHeight - 6} textAnchor="middle" className="fill-ink max-sm:hidden" fontSize="11">
                    {day.words}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        <div className="flex justify-between text-[11px] text-muted" aria-hidden="true">
          {tickDays.map((day) => <span key={day.date}>{Number(day.date.slice(-2))}</span>)}
        </div>
      </div>
      <p className="mt-1 text-xs text-muted">Dzień miesiąca; szczegóły każdej kolumny są dostępne po najechaniu i dla czytników ekranu.</p>
    </section>
  );
}

function LearningProgress({ learning }) {
  const totalWords = STATUS_LABELS.reduce((sum, status) => sum + learning.words[status.key].count, 0);
  const totalDirections = STATUS_LABELS.reduce((sum, status) => sum + learning.directions[status.key], 0);

  return (
    <section className="rounded-3xl border border-line bg-surface p-4 sm:p-6" aria-labelledby="learning-progress-title">
      <h2 id="learning-progress-title" className="font-serif text-xl font-semibold tracking-tight">Postęp nauki</h2>
      <p className="mt-1 text-sm text-muted">Status fiszki uwzględnia oba kierunki.</p>
      <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-subtle" role="img" aria-label="Udział fiszek według statusu nauki">
        {STATUS_LABELS.map((status) => (
          <span
            key={status.key}
            className={status.className}
            style={{ width: `${learning.words[status.key].percent}%` }}
            title={`${status.label}: ${learning.words[status.key].count}`}
          />
        ))}
      </div>
      <ul className="mt-4 grid gap-3">
        {STATUS_LABELS.map((status) => {
          const words = learning.words[status.key];
          return (
            <li key={status.key} className="flex items-start justify-between gap-3 text-sm">
              <span className="flex items-center gap-2 text-muted">
                <span className={`size-2.5 shrink-0 rounded-sm ${status.className}`} aria-hidden="true" />
                {status.label}
              </span>
              <span className="text-right font-medium tabular-nums">
                {words.count} ({Math.round(words.percent)}%)
                <span className="block text-xs font-normal text-muted">{learning.directions[status.key]} kierunków</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
        Razem: {totalWords} fiszek i {totalDirections} kierunków.
      </p>
    </section>
  );
}

function RatingDistribution({ distribution }) {
  const maxCount = Math.max(1, ...distribution.map(({ count }) => count));
  return (
    <section className="rounded-3xl border border-line bg-surface p-4 sm:p-6" aria-labelledby="rating-distribution-title">
      <h2 id="rating-distribution-title" className="font-serif text-xl font-semibold tracking-tight">Rozkład ocen</h2>
      <p className="mt-1 text-sm text-muted">Liczba ocen dla każdego kierunku fiszki.</p>
      <ol className="mt-5 grid gap-3">
        {distribution.map(({ rating, count }) => (
          <li key={rating} className="grid grid-cols-[2rem_1fr_2rem] items-center gap-3 text-sm">
            <span className="font-medium tabular-nums">{rating}</span>
            <span className="h-2 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${(count / maxCount) * 100}%` }} />
            </span>
            <span className="text-right tabular-nums text-muted">{count}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function StatisticsPage() {
  useDocumentTitle('Postępy');
  const { status, data, error, reload } = useFetch(`/stats?timeZone=${encodeURIComponent(timeZone)}`);

  const lastDate = data?.days.at(-1)?.date;
  useEffect(() => {
    if (!lastDate) return;
    function checkDate() {
      if (dateKeyInTimeZone(new Date(), timeZone) !== lastDate) reload();
    }
    const timer = setInterval(checkDate, 30000);
    window.addEventListener('focus', checkDate);
    return () => { clearInterval(timer); window.removeEventListener('focus', checkDate); };
  }, [lastDate, reload]);

  useEffect(() => {
    if (status === 'ready' && window.location.hash === '#cel') document.getElementById('cel')?.scrollIntoView();
  }, [status]);

  return (
    <>
      <header className="sr-only">
        {status !== 'ready' && <h1>Postępy</h1>}
        {status === 'ready' ? (
          <p className="mt-2 text-sm text-muted sm:text-[15px]">
            {cardsLabel(data.totals.words)} · {reviewLabel(data.totals.reviews)} łącznie
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted sm:text-[15px]">Twoja nauka ze wszystkich zestawów</p>
        )}
      </header>

      {status === 'loading' ? (
        <div className="space-y-5" role="status" aria-label="Wczytywanie statystyk">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-32 rounded-2xl" />)}
          </div>
          <Skeleton className="h-72 rounded-3xl" />
          <div className="grid gap-5 lg:grid-cols-2">
            <Skeleton className="h-64 rounded-3xl" />
            <Skeleton className="h-64 rounded-3xl" />
          </div>
        </div>
      ) : null}

      {status === 'error' ? (
        <StatePanel
          icon={WifiOff}
          title="Nie udało się wczytać statystyk"
          actions={<Button variant="primary" onClick={reload}>Spróbuj ponownie</Button>}
        >
          {error.message}
        </StatePanel>
      ) : null}

      {status === 'ready' ? (
        <div className="space-y-5">
          <Rewards stats={data} />
          <div className="paper progress-grid"><Goal today={data.totals.reviewsToday} /><Week days={data.days} /></div>
          <section id="passa" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Podsumowanie nauki">
            <StatCard
              icon={Flame}
              label="Aktualna passa"
              value={data.streak.current}
              detail={data.streak.frozenToday && data.streak.current > 0
                ? 'Zamrożona dziś — brak lekcji'
                : streakLabel(data.streak.current)}
            />
            <StatCard icon={Trophy} label="Najdłuższa passa" value={data.streak.longest} detail={streakLabel(data.streak.longest)} />
            <StatCard icon={BarChart3} label="Powtórki dzisiaj" value={data.totals.reviewsToday} detail="zapisane oceny" />
            <StatCard icon={Clock3} label="Do powtórki teraz" value={data.due.now} detail={`Następne 7 dni: ${data.due.next7Days}`} />
          </section>

          {data.totals.reviews === 0 ? (
            <StatePanel
              icon={BarChart3}
              title="Zacznij naukę, żeby zobaczyć statystyki"
              className="max-w-none rounded-3xl border border-dashed border-line-strong bg-surface"
            >
              Gdy ocenisz pierwsze fiszki, zobaczysz tu historię powtórek i postęp ze wszystkich zestawów.
            </StatePanel>
          ) : (
            <>
              <DailyReviewsChart days={data.days} />
              <div className="grid gap-5 lg:grid-cols-2">
                <LearningProgress learning={data.learning} />
                <RatingDistribution distribution={data.ratingDistribution} />
              </div>
            </>
          )}
        </div>
      ) : null}
    </>
  );
}
