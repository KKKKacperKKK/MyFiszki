import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, CircleHelp, GraduationCap, PartyPopper, WifiOff } from 'lucide-react';
import { useParams } from 'react-router';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import StudyCalendar from '../components/StudyCalendar.jsx';
import { Button, ButtonLink, IconLink, Skeleton, StatePanel } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { STUDY_TIME_ZONE } from '../../../shared/calendar-time.js';
import { useDocumentTitle, useFetch } from '../lib/hooks.js';
import { detectDeckLanguages } from '../lib/lang.js';
import { cx } from '../lib/utils.js';
import {
  availableRatingsForReview,
  chooseNextReview,
  isRetryAfterFailure,
  reconcileReviewQueue,
  rememberRecentItem,
  removeReviewFromQueue,
  reviewKey,
  shuffleReviewQueue,
} from '../../../server/leitner.js';

function intervalLabel(minutes) {
  if (minutes === 0) return '0 min';
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? '1 dzień' : `${days} dni`;
  }
  if (minutes % 60 === 0) return `${minutes / 60} godz.`;
  return `${minutes} min`;
}

const RATING_DEFINITIONS = [
  {
    value: 1,
    label: 'Nie wiem',
    description: 'Totalna pustka — nie pamiętasz odpowiedzi. Ta ocena zaplanuje powtórkę od razu.',
    style: 'border-danger/40 text-danger hover:bg-danger-soft',
  },
  {
    value: 2,
    label: 'Ledwo',
    description: 'Przypomniałeś sobie odpowiedź dopiero po podpowiedzi i dużym wysiłku.',
    style: 'border-line-strong hover:bg-subtle',
  },
  {
    value: 3,
    label: 'Trudne',
    description: 'Podałeś poprawną odpowiedź, ale przypomniałeś ją sobie z wahaniem.',
    style: 'border-line-strong hover:bg-subtle',
  },
  {
    value: 4,
    label: 'Dobrze',
    description: 'Podałeś poprawną odpowiedź po chwili zastanowienia.',
    style: 'border-line-strong hover:bg-subtle',
  },
  {
    value: 5,
    label: 'Łatwe',
    description: 'Przypomniałeś sobie odpowiedź szybko i bez wahania.',
    style: 'border-accent/40 text-accent hover:bg-accent-soft',
  },
  {
    value: 6,
    label: 'Perfekcyjnie',
    description: 'Słowo lub wyrażenie masz opanowane: rozumiesz znaczenie, znasz wymowę i wiesz, kiedy go użyć.',
    style: 'border-accent/40 text-accent hover:bg-accent-soft',
  },
];

const RETRY_RATING_DEFINITIONS = [
  {
    label: 'Nie wiem',
    description: 'Nie pamiętasz odpowiedzi także przy tej ponownej próbie. Powtórka wróci od razu.',
  },
  {
    label: 'Umiem',
    description: 'Po poprzedniej próbie pamiętasz odpowiedź w miarę — udało Ci się ją odtworzyć.',
  },
];

function ratingOptionsForIntervals(intervals) {
  return RATING_DEFINITIONS.map((option) => ({
    ...option,
    interval: intervalLabel(intervals[option.value - 1]),
  }));
}

function RatingButton({ option, retryAfterFailure, disabled, onRate }) {
  const tooltipId = useId();
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const timerRef = useRef(null);
  const longPressRef = useRef(false);
  const focusedRef = useRef(false);
  const touchHoldUntilRef = useRef(0);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function startTimer(onOpen) {
    clearTimer();
    timerRef.current = window.setTimeout(onOpen, 500);
  }

  function handlePointerEnter(event) {
    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    startTimer(() => setTooltipOpen(true));
  }

  function handlePointerLeave(event) {
    clearTimer();
    if (event.pointerType === 'touch' && Date.now() < touchHoldUntilRef.current) return;
    if (!focusedRef.current) setTooltipOpen(false);
  }

  function handlePointerDown(event) {
    if (event.button !== 0) return;
    longPressRef.current = false;
    startTimer(() => {
      longPressRef.current = true;
      setTooltipOpen(true);
    });
  }

  function handlePointerUp(event) {
    clearTimer();
    if (event.pointerType === 'touch' && longPressRef.current) {
      touchHoldUntilRef.current = Date.now() + 3000;
      timerRef.current = window.setTimeout(() => setTooltipOpen(false), 3000);
    }
  }

  function handleClick(event) {
    if (longPressRef.current) {
      event.preventDefault();
      longPressRef.current = false;
      return;
    }
    onRate(option.value);
  }

  const tooltipPosition = option.value === 1
    ? 'left-0'
    : option.value === 6
      ? 'right-0'
      : option.value % 2 === 0
        ? 'right-0 sm:left-1/2 sm:-translate-x-1/2'
        : 'left-0 sm:left-1/2 sm:-translate-x-1/2';

  return (
    <div className="relative min-w-0">
      <button
        type="button"
        disabled={disabled}
        onClick={handleClick}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          clearTimer();
          if (!focusedRef.current) setTooltipOpen(false);
        }}
        onFocus={(event) => {
          focusedRef.current = event.currentTarget.matches(':focus-visible');
          if (focusedRef.current) setTooltipOpen(true);
        }}
        onBlur={() => {
          focusedRef.current = false;
          setTooltipOpen(false);
        }}
        aria-describedby={tooltipOpen ? tooltipId : undefined}
        className={cx('flex min-h-20 w-full select-none flex-col items-center justify-center rounded-xl border bg-surface px-2 py-2 text-sm font-semibold transition-colors disabled:opacity-50', option.style)}
      >
        <span>{retryAfterFailure ? option.label : `${option.value}. ${option.label}`}</span>
        <span className="mt-1 text-center text-xs font-normal opacity-75">Powtórka: {option.interval}</span>
      </button>
      {tooltipOpen ? (
        <span
          id={tooltipId}
          role="tooltip"
          className={cx(
            'absolute bottom-full z-30 mb-2 w-56 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-3 text-left text-xs font-normal leading-relaxed text-ink shadow-lg',
            tooltipPosition,
          )}
        >
          {option.description}
        </span>
      ) : null}
    </div>
  );
}

const directionLabel = (direction) => (direction === 'pl_en' ? 'polski → angielski' : 'angielski → polski');
const currentDateKey = () => new Date().toISOString().slice(0, 10);
const currentMonthKey = (date = currentDateKey()) => date.slice(0, 7);

function shiftMonth(month, offset) {
  const date = new Date(`${month}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function LessonShell({ deckId, returnTo, returnLabel, onBack, title, remaining, total, children }) {
  const progress = total ? Math.min(1, Math.max(0, (total - remaining) / total)) : 0;
  const backTo = returnTo ?? (deckId ? `/decks/${deckId}` : '/');
  const backText = returnLabel ?? (deckId ? 'Wróć do zestawu' : 'Wróć do zestawów');
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center gap-1 px-2 sm:h-16 sm:px-4">
        <IconLink
          to={backTo}
          label={backText}
          icon={ArrowLeft}
          onClick={onBack ? (event) => {
            event.preventDefault();
            onBack();
          } : undefined}
        />
        <p className="min-w-0 flex-1 truncate px-1 text-[15px] font-medium sm:text-base">{title}</p>
        <ThemeToggle />
      </header>
      {total > 0 ? (
        <div
          className="h-1 shrink-0 bg-subtle"
          role="progressbar"
          aria-label="Postęp lekcji"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={Math.max(0, total - remaining)}
        >
          <div className="h-full rounded-r-full bg-accent transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
        </div>
      ) : null}
      {children}
    </div>
  );
}

function LessonSession({ decks, initialCards, intervals, returnTo, returnLabel, onReturn }) {
  const deckById = useMemo(() => new Map(decks.map((deck) => [deck.id, deck])), [decks]);
  const detectedLanguagesByDeck = useMemo(
    () => new Map(decks.map((deck) => [
      deck.id,
      detectDeckLanguages(initialCards.filter((review) => review.deckId === deck.id)),
    ])),
    [decks, initialCards],
  );
  const [initialQueue] = useState(() => shuffleReviewQueue(initialCards));
  const [queue, setQueue] = useState(initialQueue);
  const queueRef = useRef(initialQueue);
  const initialReview = chooseNextReview(initialQueue);
  const [activeKey, setActiveKey] = useState(() => (initialReview ? reviewKey(initialReview) : null));
  const recentItemIdsRef = useRef([]);
  const ratedReviewKeys = useRef(new Set());
  const shownReviewKeys = useRef(new Set());
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [assessed, setAssessed] = useState(0);
  const [total, setTotal] = useState(initialCards.length);
  const [ratingCounts, setRatingCounts] = useState(() => Array(6).fill(0));
  const [nextReviewAt, setNextReviewAt] = useState(null);
  const [rateError, setRateError] = useState(null);
  const [ratingExplanationOpen, setRatingExplanationOpen] = useState(false);
  const currentReview = queue.find((review) => reviewKey(review) === activeKey) ?? null;
  const currentDeck = currentReview ? deckById.get(currentReview.deckId) : null;
  const allRatingOptions = useMemo(() => ratingOptionsForIntervals(intervals), [intervals]);

  useEffect(() => {
    setRatingExplanationOpen(false);
    if (!currentReview) return;
    const key = reviewKey(currentReview);
    if (shownReviewKeys.current.has(key)) return;
    shownReviewKeys.current.add(key);
    const updatedRecent = rememberRecentItem(recentItemIdsRef.current, currentReview.id);
    recentItemIdsRef.current = updatedRecent;
  }, [currentReview]);

  async function rate(rating) {
    if (!currentReview || !revealed || saving) return;
    setSaving(true);
    setRatingExplanationOpen(false);
    setRateError(null);
    const key = reviewKey(currentReview);
    let saved = false;
    try {
      const progress = await api(`/decks/${currentReview.deckId}/lesson/${currentReview.id}/rate`, {
        method: 'POST',
        body: { rating, review_direction: currentReview.reviewDirection },
      });
      saved = true;
      ratedReviewKeys.current.add(key);
      setAssessed((value) => value + 1);
      setRatingCounts((counts) => counts.map((count, index) => (index === rating - 1 ? count + 1 : count)));
      setNextReviewAt((current) => (!current || progress.nextReviewAt < current ? progress.nextReviewAt : current));
      setRevealed(false);

      const remaining = removeReviewFromQueue(queueRef.current, currentReview);
      queueRef.current = remaining;
      setQueue(remaining);
      const next = chooseNextReview(remaining, recentItemIdsRef.current);
      setActiveKey(next ? reviewKey(next) : null);
      setTotal(assessed + 1 + remaining.length);

      try {
        const deckIds = encodeURIComponent(decks.map((deck) => deck.id).join(','));
        const latest = await api(`/decks/calendar/reviews?deckIds=${deckIds}`);
        const reconciled = reconcileReviewQueue(queueRef.current, latest.cards, {
          now: new Date(),
          ratedReviewKeys: ratedReviewKeys.current,
        });
        queueRef.current = reconciled;
        setQueue(reconciled);
        setTotal(assessed + 1 + reconciled.length);
        setActiveKey((currentKey) => {
          if (currentKey && reconciled.some((review) => reviewKey(review) === currentKey)) return currentKey;
          const nextReview = chooseNextReview(reconciled, recentItemIdsRef.current);
          return nextReview ? reviewKey(nextReview) : null;
        });
      } catch (error) {
        setRateError(`Ocena została zapisana, ale nie udało się odświeżyć kolejki. ${error.message}`);
      }
    } catch (error) {
      setRateError(saved ? `Ocena została zapisana. ${error.message}` : error.message);
    } finally {
      setSaving(false);
    }
  }

  if (!currentReview) {
    return (
      <LessonShell returnTo={returnTo} returnLabel={returnLabel} onBack={onReturn} title="Lekcje ukończone" remaining={0} total={total}>
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center px-4 py-8 sm:px-6">
          <div className="mb-5 flex size-16 items-center justify-center rounded-full bg-accent-soft text-accent">
            <PartyPopper className="size-7" aria-hidden="true" />
          </div>
          <h1 className="text-center font-serif text-3xl font-semibold tracking-tight sm:text-4xl">Powtórki ukończone!</h1>
          <p className="mt-2 text-center text-muted">Oceniono {assessed} kierunków fiszek.</p>

          <section className="mt-7 w-full rounded-2xl border border-line bg-surface p-5" aria-labelledby="lesson-summary">
            <h2 id="lesson-summary" className="font-semibold">Rozkład ocen</h2>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              {allRatingOptions.map((option) => (
                <div key={option.value} className="rounded-xl bg-subtle p-3">
                  <dt className="text-muted">{option.value}. {option.label}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">{ratingCounts[option.value - 1]}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-sm text-muted">
              Najbliższa powtórka:{' '}
              <strong className="font-semibold text-ink">
                {nextReviewAt ? new Date(nextReviewAt).toLocaleDateString('pl-PL', { dateStyle: 'medium', timeZone: STUDY_TIME_ZONE }) : 'brak zaplanowanych'}
              </strong>
            </p>
          </section>

          {onReturn ? (
            <Button className="mt-7" variant="primary" onClick={onReturn}>{returnLabel}</Button>
          ) : (
            <ButtonLink className="mt-7" to={returnTo} variant="primary">{returnLabel}</ButtonLink>
          )}
        </main>
      </LessonShell>
    );
  }

  const detectedLanguages = detectedLanguagesByDeck.get(currentDeck.id);
  const configuredFrontLanguage = currentDeck.frontLang === 'auto' ? detectedLanguages.front : currentDeck.frontLang;
  const frontIsPolish = configuredFrontLanguage ? configuredFrontLanguage.split('-')[0].toLowerCase() === 'pl' : true;
  const questionIsPolish = currentReview.questionDirection === 'pl_en';
  const isFrontQuestion = questionIsPolish === frontIsPolish;
  const question = isFrontQuestion ? currentReview.front : currentReview.back;
  const answer = isFrontQuestion ? currentReview.back : currentReview.front;
  const retryAfterFailure = isRetryAfterFailure(currentReview);
  const allowedRatings = new Set(availableRatingsForReview(currentReview));
  const ratingOptions = retryAfterFailure
    ? [
      { ...allRatingOptions[0], ...RETRY_RATING_DEFINITIONS[0] },
      { ...allRatingOptions[1], ...RETRY_RATING_DEFINITIONS[1] },
    ]
    : allRatingOptions.filter((option) => allowedRatings.has(option.value));

  return (
    <LessonShell returnTo={returnTo} returnLabel={returnLabel} onBack={onReturn} title={`Lekcja · ${currentDeck.name}`} remaining={queue.length} total={total}>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-4 flex items-center justify-between gap-3 text-sm text-muted">
          <span>Pozostało w kolejce: <strong className="text-ink tabular-nums">{queue.length}</strong></span>
          <span>Powtórka: <strong className="text-ink">{directionLabel(currentReview.reviewDirection)}</strong></span>
        </div>
        <section className="rounded-[28px] border border-line bg-surface p-6 shadow-card sm:p-9" aria-live="polite">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
            {revealed ? 'Odpowiedź' : 'Pytanie'} · {directionLabel(currentReview.questionDirection)}
          </p>
          <h1 className="mt-5 whitespace-pre-wrap font-serif text-2xl font-medium leading-relaxed wrap-anywhere sm:text-3xl">
            {revealed ? answer : question}
          </h1>
        </section>

        {!revealed ? (
          <Button className="mt-5 self-center" variant="primary" size="lg" icon={Check} onClick={() => setRevealed(true)}>
            Pokaż odpowiedź
          </Button>
        ) : (
          <>
            <div className={cx('mt-5 grid gap-2', retryAfterFailure ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')}>
              {ratingOptions.map((option) => (
                <RatingButton
                  key={option.value}
                  option={option}
                  retryAfterFailure={retryAfterFailure}
                  disabled={saving}
                  onRate={rate}
                />
              ))}
            </div>
            {ratingOptions.length < 6 ? (
              <>
                <button
                  type="button"
                  className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-accent/50 bg-accent-soft px-3 text-sm font-semibold text-accent transition-colors hover:border-accent hover:bg-accent-soft/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  aria-expanded={ratingExplanationOpen}
                  aria-controls="rating-availability-explanation"
                  onClick={() => setRatingExplanationOpen((open) => !open)}
                >
                  <CircleHelp className="size-4" aria-hidden="true" />
                  <span>Dlaczego mniej ocen?</span>
                  <ChevronDown className={cx('size-4 transition-transform', ratingExplanationOpen && 'rotate-180')} aria-hidden="true" />
                </button>
                <p
                  id="rating-availability-explanation"
                  className="mt-2 rounded-xl bg-accent-soft px-3 py-2.5 text-sm leading-relaxed text-ink"
                  role="note"
                  hidden={!ratingExplanationOpen}
                >
                  To normalne, że widzisz mniej niż 6 ocen. Wcześniej nie pamiętałeś tej odpowiedzi, więc kolejne oceny odblokowują się stopniowo.
                  Trudno opanować ją perfekcyjnie po tak krótkim czasie — stopniowe powtórki pomagają utrwalić ją w odpowiednich odstępach.
                </p>
              </>
            ) : null}
          </>
        )}
        {rateError ? <p className="mt-3 text-center text-sm text-danger" role="alert">{rateError}</p> : null}
      </main>
    </LessonShell>
  );
}

export default function LessonPage({ globalCalendar = false }) {
  const { deckId: routeDeckId } = useParams();
  const deckId = globalCalendar ? null : routeDeckId;
  const { status, data, error, reload } = useFetch(globalCalendar ? '/decks' : `/decks/${deckId}`);
  const [lesson, setLesson] = useState(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(null);
  const [calendarMonth, setCalendarMonth] = useState(() => currentMonthKey());
  const [selectedDate, setSelectedDate] = useState(() => currentDateKey());
  const [calendarData, setCalendarData] = useState(null);
  const [calendarStatus, setCalendarStatus] = useState('loading');
  const [calendarError, setCalendarError] = useState(null);
  const [calendarReload, setCalendarReload] = useState(0);
  const sessionReturnTo = globalCalendar ? '/calendar' : `/decks/${deckId}`;
  const sessionReturnLabel = globalCalendar ? 'Wróć do kalendarza' : 'Wróć do zestawu';
  useDocumentTitle(globalCalendar ? 'Kalendarz lekcji' : data ? `Plan lekcji: ${data.deck.name}` : 'Plan lekcji');

  useEffect(() => {
    let active = true;
    setCalendarStatus('loading');
    setCalendarError(null);
    const deckFilter = globalCalendar ? '' : `&deckId=${encodeURIComponent(deckId)}`;
    api(`/decks/calendar?month=${calendarMonth}${deckFilter}`)
      .then((result) => {
        if (!active) return;
        setCalendarData(result);
        setCalendarStatus('success');
      })
      .catch((err) => {
        if (!active) return;
        setCalendarError(err.message);
        setCalendarStatus('error');
      });
    return () => {
      active = false;
    };
  }, [calendarMonth, calendarReload, deckId, globalCalendar]);

  async function startLesson(selectedDeckIds) {
    setStarting(true);
    setStartError(null);
    try {
      const deckIds = [...new Set(Array.isArray(selectedDeckIds) ? selectedDeckIds : [selectedDeckIds])];
      const requestedDeckIds = encodeURIComponent(deckIds.join(','));
      const [result, settings] = await Promise.all([
        api(`/decks/calendar/reviews?deckIds=${requestedDeckIds}`),
        api('/study/settings'),
      ]);
      setLesson({ ...result, intervals: settings.intervals });
    } catch (err) {
      setStartError(err.message);
    } finally {
      setStarting(false);
    }
  }

  function returnToCalendar() {
    setLesson(null);
    setStartError(null);
    setCalendarData(null);
    setCalendarReload((value) => value + 1);
  }

  const onReturn = globalCalendar ? returnToCalendar : undefined;

  if (status === 'loading') {
    return <div className="p-6" role="status" aria-label="Wczytywanie kalendarza"><Skeleton className="mx-auto h-64 max-w-2xl rounded-3xl" /></div>;
  }
  if (status === 'error') {
    const missing = error.status === 404;
    return <StatePanel icon={WifiOff} title={missing ? 'Nie znaleziono zestawu' : 'Nie udało się wczytać zestawu'} actions={<Button variant="primary" onClick={reload}>Spróbuj ponownie</Button>}>{error.message}</StatePanel>;
  }

  if (lesson) {
    if (!lesson.cards.length) {
      return (
        <LessonShell returnTo={sessionReturnTo} returnLabel={sessionReturnLabel} onBack={onReturn} title="Brak lekcji do wykonania" remaining={0} total={0}>
          <main className="flex flex-1 items-center justify-center px-4">
            <StatePanel
              title="Brak kierunków do powtórki"
              actions={onReturn ? (
                <Button variant="primary" onClick={onReturn}>{sessionReturnLabel}</Button>
              ) : (
                <ButtonLink to={sessionReturnTo} variant="primary">{sessionReturnLabel}</ButtonLink>
              )}
            >
              Terminy mogły się zmienić. W kalendarzu sprawdź ponownie, które zestawy czekają na powtórkę.
            </StatePanel>
          </main>
        </LessonShell>
      );
    }
    return (
      <LessonSession
        key={lesson.cards.map((card) => `${card.deckId}-${card.id}-${card.reviewDirection}`).join('|')}
        decks={lesson.decks}
        initialCards={lesson.cards}
        intervals={lesson.intervals}
        returnTo={sessionReturnTo}
        returnLabel={sessionReturnLabel}
        onReturn={onReturn}
      />
    );
  }

  const pageTitle = globalCalendar ? 'Kalendarz globalny' : `Plan lekcji · ${data.deck.name}`;
  const pageReturnTo = globalCalendar ? '/' : `/decks/${deckId}`;
  const pageReturnLabel = globalCalendar ? 'Wróć do zestawów' : 'Wróć do zestawu';

  return (
    <LessonShell returnTo={pageReturnTo} returnLabel={pageReturnLabel} title={pageTitle} remaining={0} total={0}>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center px-4 py-8 sm:px-6">
        <div className="mb-5 flex size-14 items-center justify-center rounded-full bg-accent-soft text-accent">
          <GraduationCap className="size-6" aria-hidden="true" />
        </div>
        <h1 className="text-center font-serif text-3xl font-semibold tracking-tight sm:text-4xl">Plan lekcji</h1>
        <p className="mb-6 mt-2 max-w-lg text-center text-muted">
          {globalCalendar
            ? 'Wybierz dzień, aby zobaczyć zaplanowane powtórki ze wszystkich zestawów.'
            : `Wybierz dzień, aby zobaczyć powtórki z zestawu „${data.deck.name}”.`}
        </p>
        <StudyCalendar
          month={calendarMonth}
          globalCalendar={globalCalendar}
          deckName={globalCalendar ? '' : data.deck.name}
          today={calendarData?.today ?? currentDateKey()}
          selectedDate={selectedDate}
          days={calendarData?.month === calendarMonth ? calendarData.days : []}
          loading={calendarStatus === 'loading'}
          error={calendarError}
          starting={starting}
          startError={startError}
          onMonthChange={(offset) => {
            const nextMonth = shiftMonth(calendarMonth, offset);
            setCalendarMonth(nextMonth);
            setSelectedDate(`${nextMonth}-01`);
          }}
          onDateSelect={setSelectedDate}
          onToday={() => {
            const today = currentDateKey();
            setCalendarMonth(currentMonthKey(today));
            setSelectedDate(today);
          }}
          onStartLesson={startLesson}
          onStartAllLessons={startLesson}
          onRetry={() => setCalendarReload((value) => value + 1)}
        />
        <ButtonLink className="mt-5" to={pageReturnTo} variant="ghost">{pageReturnLabel}</ButtonLink>
      </main>
    </LessonShell>
  );
}
