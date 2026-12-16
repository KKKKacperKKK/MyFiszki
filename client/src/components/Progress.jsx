import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from './ui.jsx';
import { usePreferences } from '../lib/preferences.jsx';
import { ratingsLabel } from '../lib/utils.js';
import { weekSummary } from '../lib/practice.js';

const weekday = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', timeZone: 'UTC' });

export function Week({ days, compact = false }) {
  const { week, total, active } = weekSummary(days);
  const max = Math.max(1, ...week.map(d => d.reviews));
  return <section className="week" id={compact ? undefined : "tydzien"}>
    <h2 className="flex items-center justify-between"><span>{compact ? '7 dni' : 'Ostatnie 7 dni'}</span><b>{ratingsLabel(total)}</b></h2>
    <ol className="bars">
      {week.map(({ date, reviews }) => <li key={date} title={date + ' · ' + reviews}>
        <strong>{reviews}</strong>
        <span style={{ height: Math.max(2, 65 * reviews / max) }} />
        <time dateTime={date}>{weekday.format(new Date(date)).slice(0,2)}</time>
      </li>)}
    </ol>
    {!compact && <p className="mt-4 text-sm text-muted">Dni nauki w ostatnich 7 dniach: {active}</p>}
  </section>;
}

export function Goal({ today, compact = false }) {
  const { goal, update, localOnly } = usePreferences();
  const [draft, setDraft] = useState(String(goal || 12));
  const [editing, setEditing] = useState(false);
  const summary = <>
    <h2>Cel dzienny</h2>
    {goal > 0 ? <>
      <p><strong>{today}</strong> z {goal} {goal === 1 ? "oceny" : "ocen"}</p>
      <progress className="w-full" style={goal <= 24 ? { '--segments': goal } : { mask: 'none' }} aria-label="Realizacja celu" max={goal} value={Math.min(goal, today)} />
      {today >= goal && !compact && <p role="status">Cel osiągnięty!</p>}
    </> : <p>{ratingsLabel(today)} dzisiaj · Ustaw cel</p>}
  </>;
  if (compact) return <Link className="goal" to="/statistics#cel">{summary}</Link>;
  return <section className="goal" id="cel">
    {summary}
    {editing ? <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={e => {
      e.preventDefault();
      update({ goal: Number(draft) });
      setEditing(false);
    }}>
      <label>Liczba ocen dziennie<input required type="number" min="1" max="9999" step="1" value={draft} onChange={e => setDraft(e.target.value)} /></label>
      <Button type="submit" variant="primary">Zapisz</Button>
      <Button onClick={() => setEditing(false)}>Anuluj</Button>
    </form> : <div className="mt-4 flex flex-wrap gap-2">
      <Button onClick={() => { setDraft(String(goal || 12)); setEditing(true); }}>{goal ? 'Zmień cel' : 'Ustaw cel'}</Button>
      {goal > 0 && <Button onClick={() => update({ goal: 0 })}>Wyłącz</Button>}
    </div>}
    <p className="mt-3 text-sm text-muted">Liczą się zapisane oceny. Cel obowiązuje na tym urządzeniu, bez kar i premii.</p>
    {localOnly && <p role="alert">Ustawienie działa tylko w tej sesji.</p>}
  </section>;
}
