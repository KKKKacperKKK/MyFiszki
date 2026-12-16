import { api } from '../lib/api.js';
import { Riko } from '../components/Riko.jsx';
import { StudyProgress } from '../components/StudyProgress.jsx';
import { useSyncExternalStore, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { Link, Navigate, useParams } from 'react-router';
import { Button, ButtonLink, StatePanel } from '../components/ui.jsx';
import { useDocumentTitle, useFetch, useVoices } from '../lib/hooks.js';
import { usePreferences } from '../lib/preferences.jsx';
import { detectDeckLanguages, resolveSpeechLanguage } from '../lib/lang.js';
import { getSpeakingKey, subscribeSpeaking, isVoiceMissing, speak, speechSupported, stopSpeaking } from '../lib/speech.js';
import { normalizeAnswer } from '../lib/practice.js';

function Exercise({ deck, cards, listening }) {
  const [combo,series]=useState(0);
  const [played,heard]=useState(false);
  const [index, setIndex] = useState(0);
  const [reverse, setReverse] = useState(false);
  const [input, setInput] = useState('');
  const [compared, setCompared] = useState(false);
  const [showText, setShowText] = useState(false);
  const [failed, setFailed] = useState(false);
  const speaking = useSyncExternalStore(subscribeSpeaking, getSpeakingKey) === "practice";
  const detected = useMemo(() => detectDeckLanguages(cards), [cards]);
  const field = useRef(null);
  const prompt = useRef(null);
  const { riko } = usePreferences();
  useVoices();
  useEffect(() => {
    if (!compared) field.current?.focus({ preventScroll: true });
    return stopSpeaking;
  }, [index, reverse, compared]);
  function reset(next) {
    stopSpeaking();
    prompt.current=null;series(0);heard(false);setIndex(next);
    setInput('');
    setCompared(false);
    setShowText(false);
    setFailed(false);
  }
  const progress = <StudyProgress completed={index} total={cards.length}
    label={listening ? "Postęp słuchania" : "Postęp wpisywania"}
    description={`Przejrzane lub pominięte fiszki: ${index} z ${cards.length}.`} />;
  const card = cards[index];
  if (!card) return <div className="mx-auto max-w-xl"><Riko action="finish" className="riko-practice-end" />{progress}<StatePanel title="Koniec ćwiczenia" actions={<>
    <Button variant="primary" onClick={() => reset(0)}>Jeszcze raz</Button>
    <ButtonLink to={`/decks/${deck.id}`}>Wróć do zestawu</ButtonLink>
  </>}>Harmonogram powtórek pozostał bez zmian.</StatePanel></div>;

  const [a, b] = reverse ? ['back', 'front'] : ['front', 'back'];
  const lang = side => resolveSpeechLanguage(card[side], deck[side + 'Lang'], detected[side]);
  const from = lang(a);
  const to = lang(b);
  const unavailable = !speechSupported || isVoiceMissing(from) || failed;
  const matches = !!input.trim() && normalizeAnswer(input, to) === normalizeAnswer(card[b], to);
  function begin(){
    if(!prompt.current) {
      const body={card:card.id,mode:listening?'listen':'type',reverse};
      prompt.current=api('/rewards/prompt',{method:'POST',body})
        .then(({operation})=>({...body,operation})).catch(()=>null);
    }
  }
  function listen() {
    if (speaking) { stopSpeaking(); return; }
    begin();heard(true);
    setFailed(!speak({ key: 'practice', text: card[a], lang: from, onError: () => setFailed(true) }));
  }
  function submit(e) {
    e.preventDefault();
    if (compared) reset(index + 1);
    else if (listening || input.trim()) {
      setCompared(true);
      if(!input.trim() || (listening && (!played||unavailable||showText)))return;
      const pending=prompt.current;
      pending?.then(body=>body&&api('/rewards/practice',{method:'POST',body:{...body,answer:input}}))
        .then(result=>{
          if(!result)return;
          if(result.correct) window.dispatchEvent(new Event('discover'));
          if(prompt.current===pending&&field.current?.readOnly&&field.current.value===input)series(result.combo);
        }).catch(()=>{});
    }
  }
  return <div className="practice-grid">
    <form className="paper exercise" onSubmit={submit}>
      <div className="eyebrow flex flex-wrap items-center justify-between gap-2">
        {listening ? 'Słuchanie' : 'Wpisywanie'}
        <button type="button" className="min-h-11 underline" onClick={() => { reset(index); setReverse(!reverse); }} aria-label="Zmień kierunek">
          {from.split('-')[0].toUpperCase()} → {to.split('-')[0].toUpperCase()} <ArrowLeftRight className="inline" size={16} />
        </button>
      </div>
      <h1>{listening ? 'Posłuchaj i przypomnij' : 'Wpisz tłumaczenie'}</h1>
      {progress}
      {riko && <Riko className="riko-exercise" action={combo && combo%5===0 ? "combo" : compared && input.trim() && !matches ? "support" : compared || speaking ? "study" : "idle"} />}
      <img className="mx-auto w-28" alt="" src={listening ? '/art/phones.webp' : '/art/keys.webp'} />
      {listening && (unavailable ? <p role="status">Brak głosu dla tego języka. Możesz ćwiczyć z tekstem.</p> :
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={listen}>{speaking ? "Zatrzymaj odsłuch" : "Odtwórz słowo"}</Button>
          {!showText && !compared && <Button variant="ghost" onClick={() => setShowText(true)}>Odsłoń tekst</Button>}
        </div>)}
      {(!listening || unavailable || showText || compared) && <p className="text-center text-2xl font-semibold whitespace-pre-wrap wrap-anywhere" lang={from} dir="auto">{card[a]}</p>}
      {listening&&<small>Po odsłuchu możesz wpisać tłumaczenie przed odsłonięciem tekstu.</small>}
      {<textarea ref={field} lang={to} dir="auto" aria-label="Twoja odpowiedź" rows="2" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} readOnly={compared}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form.requestSubmit(); } }}
        placeholder="Twoja odpowiedź" value={input} onChange={e => { if(!listening)begin();setInput(e.target.value); }} />}
      <div aria-live="polite">
        {compared ? <>
          <p className="font-semibold">{!input.trim() ? 'Tłumaczenie' : matches ? 'Zgadza się!' : 'Porównaj z fiszką'}</p>
          <p className="text-xl text-accent whitespace-pre-wrap wrap-anywhere" lang={to} dir="auto">{card[b]}</p>
          {!listening && !matches && <Button variant="ghost" onClick={() => {prompt.current=null;begin();setCompared(false);}}>Popraw</Button>}
        </> : !listening && 'Zachowaj pisownię i znaki.'}
      </div>
      {!compared && <Button className="self-end" variant="ghost" onClick={() => reset(index + 1)}>Pomiń</Button>}
      <Button type="submit" className="mt-auto" size="lg" variant="primary" disabled={!listening && !input.trim()}>
        {compared ? 'Dalej' : listening && !input.trim() ? 'Pokaż tłumaczenie' : 'Porównaj'}
      </Button>
      <small className="text-center text-muted">Bez ocen i XP</small>
    </form>
    <aside><h2 className="text-xl wrap-anywhere">{deck.name}</h2>
      <Link className="font-semibold text-accent underline" to={`/decks/${deck.id}/practice/${listening ? 'type' : 'listen'}`}>{listening ? 'Wpisywanie' : 'Słuchanie'}</Link>
    </aside>
  </div>;
}

export default function PracticePage() {
  const { deckId, mode } = useParams();
  const { data, status, error, reload } = useFetch('/decks/' + deckId);
  useDocumentTitle(mode === 'listen' ? 'Słuchanie' : 'Wpisywanie');
  if (!['type', 'listen'].includes(mode)) return <Navigate to="/decks" replace />;
  if (status === 'loading') return <p role="status">Wczytywanie ćwiczenia…</p>;
  if (error) return <StatePanel title={error.message} actions={<Button onClick={reload}>Ponów</Button>} />;
  if (!data.cards.length) return <StatePanel title="Zestaw jest pusty" actions={<ButtonLink to={`/decks/${deckId}`}>Dodaj fiszkę</ButtonLink>} />;
  return <Exercise key={mode+deckId} {...data} listening={mode === 'listen'} />;
}
