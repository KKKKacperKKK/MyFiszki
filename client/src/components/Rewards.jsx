import { Avatar, Identity, Featured } from './Collection.jsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Space, Row } from './Space.jsx';
import { Goal } from './Progress.jsx';
import { ratingsLabel } from '../lib/utils.js';
import { weekSummary } from '../lib/practice.js';
import { useDocumentTitle, useFetch } from '../lib/hooks.js';
import { usePreferences } from '../lib/preferences.jsx';
import { Button } from './ui.jsx';

const periods = { week: 'Tydzień', month: 'Miesiąc', all: 'Od początku' };

function Ranking() {
  useDocumentTitle('Ranking');
  const [period, select] = useState('week');
  const { data, error, reload } = useFetch('/rewards/ranking?period=' + period);
  useEffect(() => {
    function refresh() { if (!document.hidden) reload(); }
    window.addEventListener('focus', refresh);
    const timer = setInterval(refresh, 120000);
    return () => { window.removeEventListener('focus', refresh); clearInterval(timer); };
  }, [reload]);
  const people = data?.participants ?? [];
  return <section className="ranking" aria-labelledby="ranking-title">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 id="ranking-title" className="text-3xl">Ranking</h1>
      <Link to="/statistics/profile" className="cta px-5">Mój profil</Link>
    </div>
    <div className="periods" role="group" aria-label="Zakres rankingu">
      {Object.entries(periods).map(([id,label]) => <button key={id} aria-pressed={period === id} onClick={() => select(id)}>{label}</button>)}
    </div>
    {error ? <div role="alert">Nie udało się odczytać rankingu. <Button onClick={reload}>Ponów</Button></div> :
      !data ? <p role="status">Wczytywanie rankingu…</p> :
      people.length === 0 ? <p className="py-6">Nikt jeszcze nie dołączył do rankingu.</p> :
      <>
        <ol className="podium" aria-label="Podium">
          {people.slice(0,3).map((person,i) => <li key={i} data-rank={person.rank}>
            <img src={'/art/' + (['star','paw','leaf'][person.rank-1] ?? 'star') + '.webp'} alt="" />
            <strong>{person.rank}</strong><b><Identity person={person}/></b><span>{person.xp} XP</span>
          </li>)}
        </ol>
        <table aria-label={'Ranking · ' + periods[period]}>
          <colgroup><col /><col /><col /><col /></colgroup>
          <thead><tr><th scope="col"><span className="sr-only">Miejsce</span></th><th scope="col">Uczestnicy</th><th scope="col">Poziom</th><th scope="col">XP</th></tr></thead>
          <tbody>{people.map((p,i) => <tr key={i} className={p.mine ? 'mine' : undefined}>
            <td>{p.rank}</td>
            <th scope="row"><div className="flex items-center gap-2"><Avatar profile={p} size={46}/><Identity person={p}/></div></th>
            <td>{p.level}</td><td>{p.xp}</td></tr>)}</tbody>
        </table>
      </>}
    <p className="mt-4 text-sm text-muted">Równe XP oznaczają wspólne miejsce. Tydzień zaczyna się w poniedziałek. Miesiąc zaczyna się pierwszego dnia. Liczymy czas w Warszawie. Po zamknięciu okresu co najmniej dwie osoby muszą mieć dodatnie XP. Trofea otrzymuje tygodniowe podium i zwycięzca miesiąca.</p>
  </section>;
}

export function Rewards({ stats, ranking = false }) {
  const { rewards, goal } = usePreferences();
  const { data, error, reload } = useFetch('/rewards');
  if (error) return <p role="alert">Nagrody są niedostępne. <Button onClick={reload}>Ponów</Button></p>;
  if (!data) return <p role="status">Wczytywanie postępów…</p>;
  if (ranking) return data.enabled ? <Ranking /> : <p>Ranking jest wyłączony.</p>;
  const showXP = data.enabled && rewards;
  return <div className="rewards-progress mb-9">
    <Space title="Twoje postępy" label="Postępy" art="riko" aside={<>
      {showXP && <Summary />}
      <Goal today={stats.totals.reviewsToday} compact />
    </>}>
      {showXP && <>
        <div className="mt-3 flex items-center justify-between text-xl font-semibold text-accent">
          <span>Poziom {data.level} · {data.xp} XP</span><img width="80" height="80" alt="" src="/art/star.webp" />
        </div>
        <progress value={data.xp % 100} max="100" aria-label="Postęp poziomu" className="w-full accent-accent" />
        <p className="mb-3 text-muted">{100 - data.xp % 100} XP do poziomu {data.level + 1}</p>
      </>}
      <Row label="Cel dzienny" detail={goal ? stats.totals.reviewsToday + ' z ' + goal : 'Wyłączony'} to="#cel" />
      <Row label="Ostatnie 7 dni" detail={ratingsLabel(weekSummary(stats.days).total)} to="#tydzien" />
      <Row label="Passa" detail={stats.streak.current === 1 ? '1 dzień' : stats.streak.current + ' dni'} to="#passa" />
      <Link to={showXP ? '#odznaki' : '#passa'} className="cta mt-auto">{showXP ? 'Osiągnięcia i zasady' : 'Statystyki'}</Link>
    </Space>
    {showXP && <>
        <p id="odznaki" className="mt-2 text-muted">5 XP za pierwszą należną ocenę kierunku dziennie. Limit to 100 XP dziennie. Do kolejnego poziomu brakuje {100 - data.xp % 100} XP.</p>
      </>}
  </div>;
}

function Summary(){
 const {data}=useFetch('/rewards/collection');
 return <section className="rewards-profile paper grid gap-3 p-4">
   {data && <div className="flex items-center gap-3">
     <Avatar profile={data.profile} size={72} />
     <b className="min-w-0 wrap-anywhere">{data.profile.name}</b>
     <Featured id={data.profile.featured} />
   </div>}
   <Link className="cta px-3 text-center" to="/statistics/profile#gear">Zarządzaj postacią</Link>
   <div className="flex flex-wrap justify-center gap-4">
     <Link className="underline" to="/statistics/profile">Mój profil</Link>
     <Link className="underline" to="/statistics/profile#gallery">Odznaki</Link>
   </div>
 </section>;
}
