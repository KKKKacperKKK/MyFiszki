import { useEffect, useSyncExternalStore } from 'react';
import { Gauge, Volume2, VolumeX } from 'lucide-react';
import { languageName } from '../lib/lang.js';
import {
  getSpeakingKey,
  isSlowSpeech,
  isVoiceMissing,
  speak,
  speechSupported,
  stopSpeaking,
  subscribeSpeaking,
  subscribeSpeechRate,
  toggleSlowSpeech,
} from '../lib/speech.js';
import { cx } from '../lib/utils.js';
import { useToast } from './Toast.jsx';

const SIZES = { md: 'size-10', lg: 'size-11' };
const SIDE_NAMES = { front: 'awers', back: 'rewers' };

// O braku głosu dla danego języka informujemy tylko raz na sesję.
const warnedLanguages = new Set();

function Equalizer() {
  const bar = 'h-full w-[3px] origin-center rounded-full bg-current animate-eq';
  return (
    <span className="flex h-4 items-center gap-[3px]" aria-hidden="true">
      <span className={bar} />
      <span className={cx(bar, '[animation-delay:-0.3s]')} />
      <span className={cx(bar, '[animation-delay:-0.6s]')} />
    </span>
  );
}

/**
 * Ikona głośnika: czyta tekst na głos przez Web Speech API przeglądarki.
 * Ponowne kliknięcie w trakcie czytania zatrzymuje je.
 *
 * @param {object} props
 * @param {string} props.text      tekst do przeczytania
 * @param {string} props.lang      język w formacie BCP-47, np. 'pl-PL'
 * @param {string} props.speakKey  unikalny identyfikator tego przycisku
 * @param {'front' | 'back'} props.side
 */
export function SpeakButton({ text, lang, speakKey, side, size = 'md', className }) {
  const speaking = useSyncExternalStore(subscribeSpeaking, () => getSpeakingKey() === speakKey);
  const slowSpeech = useSyncExternalStore(subscribeSpeechRate, isSlowSpeech);
  const toast = useToast();

  // Zniknięcie przycisku (np. przejście do następnej fiszki) przerywa jego czytanie.
  useEffect(
    () => () => {
      if (getSpeakingKey() === speakKey) stopSpeaking();
    },
    [speakKey],
  );

  const baseClass = cx(
    'inline-flex shrink-0 items-center justify-center rounded-full transition-colors duration-150',
    SIZES[size],
    className,
  );

  if (!speechSupported) {
    const label = 'Ta przeglądarka nie obsługuje odczytu na głos';
    return (
      <button type="button" disabled aria-label={label} title={label} className={cx(baseClass, 'text-faint')}>
        <VolumeX className="size-5" aria-hidden="true" />
      </button>
    );
  }

  function handleClick(event) {
    event.stopPropagation(); // kliknięcie głośnika nie odwraca fiszki
    if (speaking) {
      stopSpeaking();
      return;
    }
    if (isVoiceMissing(lang) && !warnedLanguages.has(lang)) {
      warnedLanguages.add(lang);
      toast(`W tej przeglądarce nie ma głosu dla języka: ${languageName(lang)}. Odczyt może nie zadziałać.`, { type: 'error' });
    }
    speak({ key: speakKey, text, lang });
  }

  function handleSpeedClick(event) {
    event.stopPropagation();
    toggleSlowSpeech();
  }

  const label = speaking ? 'Zatrzymaj odczyt' : `Odczytaj ${SIDE_NAMES[side]} na głos`;
  const speedLabel = slowSpeech ? 'Przełącz na normalne tempo' : 'Odtwórz wolniej';

  return (
    <span className={cx('inline-flex items-center gap-0.5', className)}>
      <button
        type="button"
        onClick={handleClick}
        aria-label={label}
        aria-pressed={speaking}
        title={speaking ? label : `${label} — ${languageName(lang)}`}
        className={cx(
          'inline-flex shrink-0 items-center justify-center rounded-full transition-colors duration-150',
          SIZES[size],
          speaking ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-subtle hover:text-ink',
        )}
      >
        {speaking ? <Equalizer /> : <Volume2 className="size-5" aria-hidden="true" />}
      </button>
      <button
        type="button"
        onClick={handleSpeedClick}
        aria-label={speedLabel}
        aria-pressed={slowSpeech}
        title={speedLabel}
        className={cx(
          'inline-flex size-8 shrink-0 items-center justify-center gap-0.5 rounded-full text-[10px] font-semibold transition-colors duration-150',
          slowSpeech ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-subtle hover:text-ink',
        )}
      >
        <Gauge className="size-3.5" aria-hidden="true" />
        <span aria-hidden="true">{slowSpeech ? '0,65×' : '1×'}</span>
      </button>
    </span>
  );
}
