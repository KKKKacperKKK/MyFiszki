import { Riko, useLessonReactions } from '../components/Riko.jsx';
import { StudyProgress } from '../components/StudyProgress.jsx';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, CircleHelp, PartyPopper, WifiOff } from 'lucide-react';
import { useParams, useSearchParams } from 'react-router';
import { usePreferences } from '../lib/preferences.jsx';
import { CardImage } from '../components/CardImage.jsx';
import { SpeakButton } from '../components/SpeakButton.jsx';
import { Today, Space } from '../components/Space.jsx';
import { Navigation, Wordmark } from '../components/Layout.jsx';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import StudyCalendar from '../components/StudyCalendar.jsx';
import { Button, ButtonLink, IconLink, Skeleton, StatePanel } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { dateKeyInTimeZone, STUDY_TIME_ZONE } from '../../../shared/calendar-time.js';
import { useDocumentTitle, useFetch } from '../lib/hooks.js';
import { detectDeckLanguages, resolveSpeechLanguage } from '../lib/lang.js';
import { cx, directionsLabel } from '../lib/utils.js';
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

function reviewOperationId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // Starsze przeglądarki obsługujące Web Crypto, ale bez randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (byte, i) =>
    ([4, 6, 8, 10].includes(i) ? '-' : '') + byte.toString(16).padStart(2, '0')
  ).join('');
}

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
        <span className="mt-1 text-center text-xs font-normal">Powtórka: {option.interval}</span>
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
const currentDateKey = () => dateKeyInTimeZone(new Date(), STUDY_TIME_ZONE);
const currentMonthKey = (date = currentDateKey()) => date.slice(0, 7);

function shiftMonth(month, offset) {
  const date = new Date(`${month}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function LessonShell({ deckId, returnTo, returnLabel, onBack, title, plan = false, children }) {
  const backTo = returnTo ?? (deckId ? `/decks/${deckId}` : '/');
  const backText = returnLabel ?? (deckId ? 'Wróć do zestawu' : 'Wróć do zestawów');
  return (
    <div className={cx("session lesson-shell ambient-background flex min-h-dvh flex-col", plan && "plan-shell")}>
      <Navigation />
      <header className="flex h-14 shrink-0 items-center gap-1 px-2 sm:h-16 sm:px-4">
        <Wordmark />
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
  const total = assessed + queue.length;
  const [ratingCounts, setRatingCounts] = useState(() => Array(6).fill(0));
  const [nextReviewAt, setNextReviewAt] = useState(null);
  const [rateError, setRateError] = useState(null);
  const [pending, setPending] = useState(null);
  const [support, setSupport] = useState(false);
  const { afterSave, event } = useLessonReactions();
  const [sessionReward, setSessionReward] = useState({ xp: 0, badges: [], pending: false });
  const { rewards, riko } = usePreferences();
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

  const face = useRef(null);
  useEffect(() => {
    if (!activeKey || (!assessed && !revealed)) return;
    face.current?.focus({ preventScroll: true });
    if (face.current?.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  }, [activeKey, revealed, assessed]);

  async function rate(rating) {
    if (!currentReview || !revealed || saving) return;
    setSaving(true);
    setRatingExplanationOpen(false);
    setRateError(null);
    const key = reviewKey(currentReview);
    let saved = false;
    try {
      const operationId = pending?.operationId ?? reviewOperationId();
      const check = () => api('/rewards/receipts/' + operationId);
      let progress;
      try {
        progress = pending ? await check() : await api(`/decks/${currentReview.deckId}/lesson/${currentReview.id}/rate`, {
          method: 'POST',
          body: { operationId, rating, review_direction: currentReview.reviewDirection },
        });
      } catch (error) {
        if (!pending && error.status >= 400 && error.status < 500 && error.status !== 408) throw error;
        setPending({ operationId, rating });
        try {
          if (pending) throw error;
          progress = await check();
        } catch {
          setRateError('Nie ma potwierdzenia zapisu. Sprawdź wynik lub wróć do planu. Ocena nie zostanie wysłana ponownie.');
          return;
        }
      }
      setPending(null);
      saved = true;
      setSupport(rating === 1);
      if (rewards && progress.reward) {
        const { xp = 0, badges = [], pending = false } = progress.reward;
        setSessionReward(previous => ({
          xp: previous.xp + xp,
          badges: [...previous.badges, ...badges],
          pending: previous.pending || pending,
        }));
      }
      ratedReviewKeys.current.add(key);
      setRatingCounts((counts) => counts.map((count, index) => (index === rating - 1 ? count + 1 : count)));
      setNextReviewAt((current) => (!current || progress.nextReviewAt < current ? progress.nextReviewAt : current));

      let remaining = removeReviewFromQueue(queueRef.current, currentReview);
      const next = chooseNextReview(remaining, recentItemIdsRef.current);
      let nextKey = next ? reviewKey(next) : null;
      try {
        const deckIds = encodeURIComponent(decks.map((deck) => deck.id).join(','));
        const latest = await api(`/decks/calendar/reviews?deckIds=${deckIds}`);
        remaining = reconcileReviewQueue(remaining, latest.cards, {
          now: new Date(),
          ratedReviewKeys: ratedReviewKeys.current,
        });
        if (!remaining.some(review => reviewKey(review) === nextKey)) {
          const nextReview = chooseNextReview(remaining, recentItemIdsRef.current);
          nextKey = nextReview ? reviewKey(nextReview) : null;
        }
      } catch (error) {
        setRateError(`Ocena została zapisana, ale nie udało się odświeżyć kolejki. ${error.message}`);
      }
      queueRef.current = remaining;
      setQueue(remaining);
      setActiveKey(nextKey);
      setAssessed(value => value + 1);
      afterSave(progress, operationId);
      setRevealed(false);
    } catch (error) {
      setRateError(saved ? `Ocena została zapisana. ${error.message}` : error.message);
    } finally {
      setSaving(false);
    }
  }

  const badge = sessionReward.badges.at(-1);
  const rewardSummary = rewards && sessionReward.xp > 0 ? (
    <span className="lesson-reward" role="status">
      <img key={sessionReward.xp} alt="" width="34" height="34"
        src={badge === 'first' ? '/art/cards.webp' : badge === 'three' ? '/art/paw.webp' : '/art/star.webp'} />
      +{sessionReward.xp} XP
    </span>
  ) : null;



  const sessionProgress = <StudyProgress completed={assessed} total={total}
    label="Postęp powtórek" description={`Zapisane oceny: ${assessed} z ${total}. Pozostało w kolejce: ${queue.length}.`} />;

  if (!currentReview) {
    return (
      <LessonShell returnTo={returnTo} returnLabel={returnLabel} onBack={onReturn} title="Lekcje ukończone">
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center px-4 py-8 sm:px-6">
          <div className="mb-5 flex size-16 items-center justify-center rounded-full bg-accent-soft text-accent">
            {riko ? <Riko action="finish" event={event} className="riko-end" /> : <PartyPopper className="size-7" aria-hidden="true" />}
          </div>
          <h1 className="text-center font-serif text-3xl font-semibold tracking-tight sm:text-4xl">Powtórki ukończone!</h1>
          <p className="mt-2 text-center text-muted">Oceniono {directionsLabel(assessed)}.</p>

          {sessionProgress}
          {rewardSummary}
          {rewards && sessionReward.badges.length > 0 && (
            <p className="text-center text-accent" role="status">Zdobyte odznaki · {sessionReward.badges.map(code => ({
              first: 'Pierwsza ocena', three: '3 dni nauki', fifty: '50 nagrodzonych kierunków',
            })[code]).join(', ')}</p>
          )}
          {rewards && sessionReward.pending && <p role="status">Trwa rozliczanie nagród. Sprawdź wynik w Postępach.</p>}
          {rateError && <p role="alert" className="mt-3 text-danger">{rateError}</p>}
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
  const side = isFrontQuestion !== revealed ? 'front' : 'back';
  const lang = resolveSpeechLanguage(currentReview[side], currentDeck[side + 'Lang'], detectedLanguages[side]);
  const showImage = currentReview.image && (currentReview.imageSide === 'both' || side === currentReview.imageSide);
  const retryAfterFailure = isRetryAfterFailure(currentReview);
  const allowedRatings = new Set(availableRatingsForReview(currentReview));
  const ratingOptions = retryAfterFailure
    ? [
      { ...allRatingOptions[0], ...RETRY_RATING_DEFINITIONS[0] },
      { ...allRatingOptions[1], ...RETRY_RATING_DEFINITIONS[1] },
    ]
    : allRatingOptions.filter((option) => allowedRatings.has(option.value));

  return (
    <LessonShell returnTo={returnTo} returnLabel={returnLabel} onBack={onReturn} title={`Lekcja · ${currentDeck.name}`}>
      <main className="px-5 sm:px-10">
        <Space label={<span className="flex items-center justify-between">{revealed ? 'Odpowiedź' : 'Pytanie'}{rewardSummary}</span>} title="Powtórka" companion={<Riko className="riko-lesson" event={event} action={revealed ? "study" : support ? "support" : "idle"} />}>
        {sessionProgress}
        <div className="my-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
          <span>Pozostało w kolejce: <strong className="text-ink tabular-nums">{queue.length}</strong></span>
          <span>Powtórka: <strong className="text-ink">{directionLabel(currentReview.reviewDirection)}</strong></span>
        </div>
        <section ref={face} tabIndex={-1} className="lesson-face" aria-label={revealed ? "Odpowiedź" : "Pytanie"} aria-live="polite">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
            {revealed ? 'Odpowiedź' : 'Pytanie'} · {directionLabel(currentReview.questionDirection)}
          </p>
          {showImage && <CardImage image={currentReview.image} className="my-3 h-32" />}
          <p className="mt-3 whitespace-pre-wrap text-2xl font-semibold leading-relaxed wrap-anywhere sm:text-3xl" dir="auto" lang={lang}>
            {revealed ? answer : question}
          </p>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2">
            <span className="text-sm font-semibold wrap-anywhere">{currentDeck.name}</span>
            <SpeakButton side={side} lang={lang} text={currentReview[side]} speakKey={activeKey + side} />
          </div>
        </section>

        {!revealed ? (
          <Button className="mt-auto" variant="primary" size="lg" icon={Check} onClick={() => setRevealed(true)}>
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
                  disabled={saving || !!pending}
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
        {saving && <p role="status" className="mt-3 text-sm text-muted">Sprawdzanie zapisu i kolejki…</p>}
        {pending && <Button className="mt-4" loading={saving} onClick={() => rate(pending.rating)}>Sprawdź zapis</Button>}
        {rateError ? <p className="mt-3 text-center text-sm text-danger" role="alert">{rateError}</p> : null}
        </Space>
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
  const [dayPlan, setDayPlan] = useState(null);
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
        if (result.month === currentMonthKey()) setDayPlan({ deckId, calendar: result });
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

  useEffect(() => {
    if (lesson) window.scrollTo(0, 0);
  }, [lesson]);

  const [params, setParams] = useSearchParams();
  const launched = useRef(false);
  useEffect(() => {
    if (!globalCalendar || status !== 'ready' || params.get('start') !== 'now' || launched.current) return;
    launched.current = true;
    setParams({}, { replace: true });
    startLesson(null);
  }, [globalCalendar, status, params, setParams]);

  async function startLesson(selectedDeckIds) {
    setStarting(true);
    setStartError(null);
    try {
      const deckIds = [...new Set(Array.isArray(selectedDeckIds) ? selectedDeckIds : [selectedDeckIds])];
      const requestedDeckIds = encodeURIComponent(deckIds.join(','));
      const [result, settings] = await Promise.all([
        api(selectedDeckIds === null ? '/decks/calendar/reviews' : `/decks/calendar/reviews?deckIds=${requestedDeckIds}`),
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
    setDayPlan(null);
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
        <LessonShell returnTo={sessionReturnTo} returnLabel={sessionReturnLabel} onBack={onReturn} title="Brak lekcji do wykonania">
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
  const pageReturnLabel = globalCalendar ? 'Wróć na pulpit' : 'Wróć do zestawu';

  return (
    <LessonShell plan returnTo={pageReturnTo} returnLabel={pageReturnLabel} title={pageTitle}>
      <div className="plan-columns">
      {dayPlan?.deckId === deckId &&
        <div className="plan-day"><Today decks={globalCalendar ? data.decks : [data.deck]}
          calendar={dayPlan.calendar} start={startLesson} starting={starting} error={startError}
          refresh={() => { setCalendarMonth(currentMonthKey()); setSelectedDate(currentDateKey()); setCalendarReload(value => value + 1); }} />
          <img className="plan-art" loading="lazy" src="/art/calendar.webp" width="320" height="320" alt="" />
        </div>}
      <main id="kalendarz" className="plan-calendar">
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
      </div>
    </LessonShell>
  );
}
