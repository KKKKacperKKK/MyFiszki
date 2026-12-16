import { useEffect, useState } from 'react';
import { Asterisk, CalendarCheck, ChartNoAxesColumn, House, UserRound, WalletMinimal } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Logo } from './ui.jsx';
import { dateKeyInTimeZone, STUDY_TIME_ZONE } from '../../../shared/calendar-time.js';

const links = [
  ['/', 'Pulpit', House], ['/decks', 'Zestawy', WalletMinimal],
  ['/calendar', 'Plan', CalendarCheck], ['/statistics', 'Postępy', ChartNoAxesColumn],
  ['/account', 'Profil', UserRound],
];

export function Navigation() {
  return <nav className="rail" aria-label="Główna">
    <span className="rail-mark" aria-hidden="true"><Asterisk size={46} strokeWidth={3} /></span>
    {links.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/'}>
      <Icon aria-hidden="true" size={24} />{label}
    </NavLink>)}
  </nav>;
}

export function Wordmark() {
  return <Link className="wordmark" to="/" aria-label="MyFiszki — pulpit"><Logo />MyFiszki</Link>;
}

function MastDate() {
  const [date, setDate] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setDate(new Date());
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  return <time dateTime={dateKeyInTimeZone(date, STUDY_TIME_ZONE)}>{date.toLocaleDateString('pl-PL', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: STUDY_TIME_ZONE,
  })}</time>;
}

export function Layout() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo(0,0);
    else document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [pathname, hash]);
  const practice = pathname.includes('/practice/');
  const inProgress = pathname === '/statistics' || pathname === '/statistics/ranking';
  return <div className={practice ? 'studio' : 'studio ambient-background'}>
    <a href="#main" className="sr-only focus:not-sr-only">Przejdź do treści</a>
    <Navigation />
    <main id="main" className="workspace" key={pathname}>
      <header className="mast"><Wordmark />
        {practice ? <Link to={pathname.split('/practice/')[0]}>← Wróć</Link> :
          <MastDate />}
      </header>
      {inProgress && <nav className="progress-tabs" aria-label="Sekcja Postępy">
        <NavLink to="/statistics" end>Podsumowanie</NavLink>
        <NavLink to="/statistics/ranking">Ranking</NavLink>
      </nav>}
      <Outlet />
    </main>
  </div>;
}
