import { Riko } from './Riko.jsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { STUDY_TIME_ZONE, dateKeyInTimeZone } from '../../../shared/calendar-time.js';
import { usePreferences } from '../lib/preferences.jsx';
import { directionsLabel } from '../lib/utils.js';
import { dailyPlan } from '../lib/practice.js';
import { Button } from './ui.jsx';
import { LessonList } from './LessonList.jsx';

const time = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit', timeZone: STUDY_TIME_ZONE });

export function Row({ label, detail, to, ...props }) {
  const fragment = to?.startsWith('#');
  const Target = fragment ? 'a' : to ? Link : 'button';
  return <Target {...(fragment ? { href: to } : to ? { to } : { type:'button' })} className="space-row" {...props}>
    <strong>{label}</strong><span>{detail}</span><ChevronRight size={18} aria-hidden="true" />
  </Target>;
}

export function Space({ label, title, art = 'island', className = '', companion, aside, children }) {
  const { riko } = usePreferences();
  return <div className={'practice-grid space ' + className + (!riko && !aside ? ' alone' : '')}>
    <section className="paper spread">
      <div className="eyebrow">{label || new Date().toLocaleDateString('pl-PL', { weekday:'long', month:'long', day:'numeric', timeZone:STUDY_TIME_ZONE })}</div>
      <h1>{title}</h1>
      {children}
    </section>
    {riko && companion ? companion : ((riko && art) || aside) && <aside>
      {riko && art === 'riko' ? <div className="riko-world"><img alt="" width="1536" height="1024" src="/art/coast.webp" /><Riko /></div> : riko && art && <img width="680" height="453" alt="" src={'/art/' + art + '.webp'} />}
      {aside}
    </aside>}
  </div>;
}

export function Today({ decks, calendar, start, starting, error, refresh }) {
  const [now, update] = useState(Date.now);
  useEffect(() => {
    const check = () => {
      const current = new Date();
      if (dateKeyInTimeZone(current, STUDY_TIME_ZONE) !== calendar.today) refresh();
      else update(current.getTime());
    };
    const timer = setInterval(check, 30000);
    window.addEventListener('focus', check);
    return () => { clearInterval(timer); window.removeEventListener('focus', check); };
  }, [calendar.today, refresh]);
  const { sorted, due, later } = dailyPlan(decks, calendar, now);
  const ready = sorted.filter(deck => deck.due);
  return <Space title="Plan dnia" art={null} className="daily-plan">
    <p className="my-4 text-lg font-semibold text-accent">Teraz · {directionsLabel(due)}</p>
    {ready.length > 0 && <LessonList count={ready.length} label="Lekcje dostępne teraz">
      {ready.map(d => <li key={d.id}><Row label={d.name} detail={directionsLabel(d.due)} disabled={starting} onClick={() => start(d.id)} /></li>)}
    </LessonList>}
    {later && <Row label={'Później · ' + time.format(later.time)} detail={`${later.name} · ${directionsLabel(later.count)}`} to="#kalendarz" />}
    <Row label="Kalendarz" detail="Wszystkie terminy" to="#kalendarz" />
    {error && <p role="alert" className="text-danger">{error}</p>}
    {due > 0 ? <Button variant="primary" size="lg" className="mt-auto" loading={starting} onClick={() => start(ready.map(d => d.id))}>Zacznij powtórkę</Button> :
      <Link to="/decks" className="cta mt-auto">Wybierz zestaw</Link>}
  </Space>;
}
