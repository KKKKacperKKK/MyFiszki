import { useEffect, useId, useState } from 'react';
import { ArrowLeft, CircleHelp, Clock3, RotateCcw, Save, Settings2 } from 'lucide-react';
import { Link } from 'react-router';
import { popoverPanelClass, usePopover } from '../components/Menu.jsx';
import { Alert, Button, Skeleton, StatePanel, inputClass } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useDocumentTitle, useFetch } from '../lib/hooks.js';
import { cx } from '../lib/utils.js';
import {
  DEFAULT_INTERVALS,
  convertIntervalAmount,
  formatStudyInterval,
  INTERVAL_UNIT_MINUTES,
  INTERVAL_UNITS,
  intervalInputForMinutes,
  isValidStudyIntervals,
  MAX_INTERVAL_MINUTES,
  minutesFromIntervalAmount,
} from '../../../shared/study-settings.js';

const RATING_LABELS = [
  'Nie wiem',
  'Ledwo',
  'Trudne',
  'Dobrze',
  'Łatwe',
  'Perfekcyjnie',
];

const RATING_HELP = [
  'Wybierz, gdy masz totalną pustkę i nie pamiętasz odpowiedzi. Ta ocena resetuje postęp kierunku i planuje powtórkę od razu. W natychmiastowej poprawce zobaczysz tylko „Nie wiem” i „Umiem”.',
  'Wybierz, gdy przypomniałeś sobie poprawną odpowiedź dopiero po podpowiedzi i dużym wysiłku. W natychmiastowej poprawce po ocenie 1 ten wybór nazywa się „Umiem”.',
  'Wybierz, gdy odpowiedź była poprawna, ale przypomniałeś ją sobie z wahaniem. Po wybraniu odblokuje się kolejny poziom ocen.',
  'Wybierz, gdy odpowiedziałeś poprawnie po chwili zastanowienia. Po wybraniu odblokuje się kolejny poziom ocen.',
  'Wybierz, gdy przypomniałeś sobie odpowiedź szybko i bez wahania. Po wybraniu odblokuje się ostatni poziom ocen.',
  'Wybierz, gdy słowo lub wyrażenie masz opanowane: rozumiesz jego znaczenie, znasz wymowę i wiesz, kiedy go użyć. To najwyższa ocena; pytanie w tym kierunku zostanie odwrócone.',
];

function RatingHelp({ rating, label, children }) {
  const id = useId();
  const headingId = `${id}-heading`;
  const { open, setOpen, close, containerRef, triggerRef } = usePopover();

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        className="inline-flex size-10 items-center justify-center rounded-xl text-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        aria-label={`Kiedy używać przycisku ${rating}. ${label}?`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <CircleHelp className="size-5" aria-hidden="true" />
      </button>
      {open ? (
        <div
          id={id}
          role="dialog"
          aria-labelledby={headingId}
          className={cx(popoverPanelClass, 'right-0 w-[min(22rem,calc(100vw-2rem))] p-4')}
        >
          <h3 id={headingId} className="text-sm font-semibold">{rating}. {label}</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted">{children}</p>
          <Button className="mt-3 w-full" size="sm" onClick={() => close()}>Zamknij opis</Button>
        </div>
      ) : null}
    </div>
  );
}

function RatingSetting({ rating, amount, unit, minutes, error, onChange, onUnitChange }) {
  const inputId = useId();
  const label = RATING_LABELS[rating - 1];
  const unitFactor = INTERVAL_UNIT_MINUTES[unit];

  return (
    <article className="flex items-start gap-2 rounded-2xl border border-line bg-surface p-3 sm:gap-4 sm:p-4">
      <span className="mt-2 flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-sm font-semibold text-accent">
        {rating}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">{label}</h3>
          <RatingHelp rating={rating} label={label}>{RATING_HELP[rating - 1]}</RatingHelp>
        </div>
        <label htmlFor={inputId} className="mt-1 block text-sm text-muted">Czas do następnej powtórki</label>
        <div className="mt-1 grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
          <input
            id={inputId}
            type="number"
            min={rating === 1 ? 0 : 1 / unitFactor}
            max={MAX_INTERVAL_MINUTES / unitFactor}
            step="any"
            inputMode="decimal"
            value={amount}
            onChange={onChange}
            aria-label={`Czas powtórki dla oceny ${rating}: ${label}`}
            aria-invalid={error ? true : undefined}
            className={cx(inputClass, 'tabular-nums')}
          />
          <select
            value={unit}
            onChange={onUnitChange}
            aria-label={`Jednostka czasu dla oceny ${rating}: ${label}`}
            className={cx(inputClass, 'px-2.5')}
          >
            {INTERVAL_UNITS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>
        <p className={cx(
          'mt-2 flex min-h-9 items-center gap-2 rounded-xl px-2.5 py-2 text-xs',
          error ? 'bg-danger-soft text-danger' : 'bg-subtle text-muted',
        )}>
          <Clock3 className="size-4 shrink-0" aria-hidden="true" />
          {error ? 'Wpisz czas w pełnych minutach, w zakresie do 365 dni.' : (
            <><span>Powtórka za</span><strong className="font-semibold text-ink">{formatStudyInterval(minutes)}</strong></>
          )}
        </p>
      </div>
    </article>
  );
}

export default function StudySettingsPage() {
  useDocumentTitle('Ustawienia nauki');
  const { status, data, error, reload, setData } = useFetch('/study/settings');
  const [draft, setDraft] = useState(() => DEFAULT_INTERVALS.map(intervalInputForMinutes));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (data?.intervals) setDraft(data.intervals.map(intervalInputForMinutes));
  }, [data]);

  const numericDraft = draft.map(({ amount, unit }) => minutesFromIntervalAmount(amount, unit));
  const validDraft = isValidStudyIntervals(numericDraft);
  const savedIntervals = data?.intervals ?? DEFAULT_INTERVALS;
  const hasChanges = !validDraft || numericDraft.some((value, index) => value !== savedIntervals[index]);
  const canReset = savedIntervals.some((value, index) => value !== DEFAULT_INTERVALS[index])
    || !validDraft
    || numericDraft.some((value, index) => value !== DEFAULT_INTERVALS[index]);

  async function saveSettings(event) {
    event.preventDefault();
    if (saving) return;
    if (!validDraft) {
      setFormError('Wprowadź czas z dokładnością do minuty. Zakres to 1 minuta–365 dni; dla „Nie wiem” można ustawić 0.');
      return;
    }

    setSaving(true);
    setFormError(null);
    setSaved(false);
    try {
      const result = await api('/study/settings', { method: 'PUT', body: { intervals: numericDraft } });
      setData(result);
      setDraft(result.intervals.map(intervalInputForMinutes));
      setSaved(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function resetSettings() {
    if (saving || !canReset) return;

    setSaving(true);
    setFormError(null);
    setSaved(false);
    try {
      const result = await api('/study/settings', { method: 'DELETE' });
      setData(result);
      setDraft(result.intervals.map(intervalInputForMinutes));
      setSaved(true);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (status === 'loading') {
    return <div className="mx-auto max-w-3xl" role="status" aria-label="Wczytywanie ustawień"><Skeleton className="h-[34rem] rounded-3xl" /></div>;
  }
  if (status === 'error') {
    return (
      <StatePanel title="Nie udało się wczytać ustawień nauki" actions={<Button variant="primary" onClick={reload}>Spróbuj ponownie</Button>}>
        {error.message}
      </StatePanel>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/" className="-ml-1 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-1 text-sm font-medium text-muted transition-colors hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Zestawy
      </Link>
      <div className="mt-4 flex items-center gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <Settings2 className="size-5" aria-hidden="true" />
        </div>
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">Ustawienia nauki</h1>
          <p className="mt-1 text-sm text-muted">Czasy powtórek i objaśnienia ocen.</p>
        </div>
      </div>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-4 sm:p-5" aria-labelledby="rating-rules-title">
        <h2 id="rating-rules-title" className="font-semibold">Jak odblokowują się przyciski?</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Na nowym kierunku dostępne są wszystkie oceny. Później widoczne są wcześniejsze oceny i najwyżej jeden nowy przycisk.
          Ocena 1 resetuje postęp; natychmiastowa poprawka udostępnia tylko „Nie wiem” i „Umiem”. Zmiana czasu dotyczy przyszłych ocen — nie przesuwa już zaplanowanych powtórek.
        </p>
      </section>

      <form className="mt-4" onSubmit={saveSettings}>
        <div className="grid gap-3 sm:grid-cols-2">
          {RATING_LABELS.map((label, index) => (
            <RatingSetting
              key={label}
              rating={index + 1}
              amount={draft[index].amount}
              unit={draft[index].unit}
              minutes={numericDraft[index]}
              error={!Number.isSafeInteger(numericDraft[index])
                || numericDraft[index] < (index === 0 ? 0 : 1)
                || numericDraft[index] > MAX_INTERVAL_MINUTES}
              onChange={(event) => {
                const next = [...draft];
                next[index] = { ...next[index], amount: event.target.value };
                setDraft(next);
                setFormError(null);
                setSaved(false);
              }}
              onUnitChange={(event) => {
                const nextUnit = event.target.value;
                const next = [...draft];
                next[index] = {
                  amount: convertIntervalAmount(draft[index].amount, draft[index].unit, nextUnit),
                  unit: nextUnit,
                };
                setDraft(next);
                setFormError(null);
                setSaved(false);
              }}
            />
          ))}
        </div>

        <p className="mt-3 text-sm text-muted">
          Wybierz minuty, godziny, dni lub rok — podgląd pokaże czytelny czas, np. „27 dni, 18 godz., 40 min”.
          Domyślne czasy to 0 min, 1, 2, 7, 14 i 30 dni. Maksimum to 1 rok (365 dni), a zapis ma dokładność do minuty.
          „0 min” oznacza powtórkę od razu i jest dozwolone dla przycisku „Nie wiem”. Ustawienia są zapisane na tym koncie.
        </p>
        {formError ? <Alert className="mt-4">{formError}</Alert> : null}
        {saved ? <p className="mt-4 text-sm font-medium text-success" role="status">Ustawienia zostały zapisane.</p> : null}

        <div className="mt-5 flex flex-wrap gap-2">
          <Button type="submit" variant="primary" icon={Save} loading={saving} disabled={!hasChanges}>
            Zapisz ustawienia
          </Button>
          <Button type="button" variant="secondary" icon={RotateCcw} loading={saving} disabled={!canReset} onClick={resetSettings}>
            Przywróć domyślne
          </Button>
        </div>
      </form>
    </div>
  );
}
