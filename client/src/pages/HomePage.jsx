import { Riko } from '../components/Riko.jsx';
import { useEffect, useState } from 'react';
import { ArrowRight, Clock3 } from 'lucide-react';
import { Link } from 'react-router';
import { Goal, Week } from '../components/Progress.jsx';
import { Button, StatePanel } from '../components/ui.jsx';
import { useDocumentTitle, useFetch } from '../lib/hooks.js';
import { usePreferences } from '../lib/preferences.jsx';
import { dailyPlan } from '../lib/practice.js';
import { cardsLabel, plural } from '../lib/utils.js';
import { dateKeyInTimeZone, STUDY_TIME_ZONE } from '../../../shared/calendar-time.js';

const clock = new Intl.DateTimeFormat('pl-PL', { timeZone: STUDY_TIME_ZONE, hour: '2-digit', minute: '2-digit' });
const objects = ['boat', 'bag', 'leaf'];
function directions(n) {
  return plural(n, 'kierunek', 'kierunki', 'kierunków');
}

function Home({ date }) {
  const { riko, rewards } = usePreferences();
  const decks = useFetch('/decks');
  const calendar = useFetch('/decks/calendar?month=' + date.slice(0, 7));
  const stats = useFetch('/stats?timeZone=' + encodeURIComponent(STUDY_TIME_ZONE));
  const points = useFetch('/rewards');
  const failure = [calendar, decks].find(q => q.error);
  if (failure) return <StatePanel title="Nie udało się wczytać planu" actions={<Button onClick={failure.reload}>Ponów</Button>}>{failure.error.message}</StatePanel>;
  if (!decks.data || !calendar.data) return <p role="status">Wczytywanie planu…</p>;
  const { sorted, due, later } = dailyPlan(decks.data.decks, calendar.data, Date.now());
  const first = sorted[0];
  const destination = due ? '/calendar?start=now' : first ? '/decks/' + first.id : '/decks';
  const xp = rewards && points.data?.enabled;
  return <>
    <section className={'welcome' + (riko ? '' : ' quiet')}>
      <div className="paper ticket">
        <div className="spine">{xp ? <Link to="/statistics">Poziom {points.data.level}　·　{points.data.xp} XP</Link> : 'MyFiszki'}</div>
        <div className="eyebrow">Plan dnia　/　Teraz</div>
        <h1>{due ? <><b className={due > 99 ? 'large-count' : undefined}>{due}</b> <span>{directions(due)}<br /> do powtórki</span></> : first ? 'Teraz bez powtórek' : 'Twój pierwszy zestaw'}</h1>
        <Link className="cta" to={destination}>{due ? 'Zacznij powtórkę' : first ? 'Ucz się samodzielnie' : 'Przejdź do zestawów'}<ArrowRight aria-hidden="true" /></Link>
      </div>
      {riko && <div className="hero-art riko-world"><img alt="" width="1536" height="1024" fetchPriority="high" src="/art/coast.webp" /><Riko action="welcome" /></div>}
    </section>
    <div className="dashboard-bottom">
      <section className="library">
        <header className="flex items-center justify-between"><h2>Twoje zestawy</h2><Link to="/decks">Wszystkie →</Link></header>
        <div className="shelf">{sorted.slice(0,3).map((deck,i) =>
          <Link className="mini" key={deck.id} to={'/decks/' + deck.id}>
            <small>{deck.due} {directions(deck.due)}</small>
            <strong>{deck.name}</strong><span>{cardsLabel(deck.cardCount)}</span>
            <img src={'/art/' + objects[i] + '.webp'} alt="" />
          </Link>)}
          {!first && <Link className="mini" to="/decks">Utwórz zestaw lub dodaj fiszki</Link>}
        </div>
      </section>
      <Link to="/calendar" className="later">
        <Clock3 size={21} />
        {later ? <><b>{clock.format(later.time)}</b><span>{later.name} · {later.count} {directions(later.count)}</span></> : <span>Brak późniejszych powtórek na dziś</span>}
        <span className="ml-auto">Plan dnia →</span>
      </Link>
      <aside className="summary">
        {stats.data ? <>
          <Goal today={stats.data.totals.reviewsToday} compact />
          <Week days={stats.data.days} compact />
        </> : stats.error ? <Button onClick={stats.reload}>Ponów odczyt postępów</Button> : <p role="status">Wczytywanie…</p>}
        {xp && <Link className="mobile-level" to="/statistics">Poziom {points.data.level} · {points.data.xp} XP</Link>}
      </aside>
      <Link className="choose" to="/decks">Wybierz zestaw</Link>
    </div>
  </>;
}

export default function HomePage() {
  useDocumentTitle('Pulpit');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  const date = dateKeyInTimeZone(now, STUDY_TIME_ZONE);
  return <Home key={date} date={date} />;
}
