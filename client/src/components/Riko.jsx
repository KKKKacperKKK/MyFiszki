import { dialogue } from '../lib/dialogue.js';
const say=dialogue();
import { useEffect, useRef, useState } from 'react';
import { usePreferences } from '../lib/preferences.jsx';
import { api } from '../lib/api.js';
import { STUDY_TIME_ZONE, dateKeyInTimeZone } from '../../../shared/calendar-time.js';
import './riko.css';

// Pary oznaczają numer pozy na planszy i czas jej wyświetlania w ms.
const clips = {
  welcome: [[4,170],[5,350],[4,200],[5,350],[4,180]],
  study: [[8,360],[9,220],[8,220]],
  support: [[8,260],[4,540],[5,420],[4,260]],
  finish: [[15,200],[13,180],[14,300],[13,260],[15,540],[4,180]],
  level: [[15,230],[13,200],[14,280],[13,180],[14,300],[13,440],[4,180]],
  badge: [[4,230],[15,260],[13,220],[15,520],[4,180]],
  goal: [[4,200],[5,250],[13,420],[15,460],[4,180]],
};
clips.combo=clips.goal; clips.winner=clips.level; clips.podium=clips.badge;
const tags = { level:'Nowy poziom!', badge:'Nowa odznaka!', goal:'Cel osiągnięty!' };
const idleClips = ['study', 'welcome', 'support'];
const today = () => dateKeyInTimeZone(new Date(), STUDY_TIME_ZONE);

// Odczyty służą wyłącznie animacjom. Zapis oceny nie czeka na odpowiedź.
export function useLessonReactions() {
  const { riko, goal, rewards } = usePreferences();
  const [queue, setQueue] = useState([]);
  const baseline = useRef(null);
  const seen = useRef(new Set());
  useEffect(() => {
    if (!riko) return;
    const day = today();
    const snapshot = {
      day,
      saved: 0,
      earned: 0,
      level: rewards && api('/rewards').catch(() => null),
      count: goal && api('/stats?timeZone=' + encodeURIComponent(STUDY_TIME_ZONE))
        .then(s => s.totals.reviewsToday).catch(() => null),
    };
    baseline.current = snapshot;
    return () => { baseline.current = null; };
  }, [riko, goal, rewards]);

  function afterSave(result, operation) {
    window.dispatchEvent(new Event('discover'));
    const start = baseline.current;
    if (!start || seen.current.has(operation)) return;
    seen.current.add(operation);
    start.saved++;
    function enqueue(name, key) {
      if (baseline.current !== start || seen.current.has(key)) return;
      seen.current.add(key);
      setQueue(items => [...items, { name, key }]);
    }
    const reward = result.reward;
    if (rewards && reward && !reward.pending) {

      start.earned += reward.xp || 0;
      if (reward.xp) start.level.then(async initial => {
        if (!initial?.level || Math.floor((initial.xp + start.earned) / 100) < (start.levelConfirmed || initial.level)) return;
        const current = await api('/rewards');
        if (current.level > initial.level) {
          start.levelConfirmed = current.level;
          enqueue('level', 'level-' + current.level);
        }
      }).catch(() => {});
    }
    if (goal && start.day === today() && !seen.current.has(start.day)) {
      start.count.then(async count => {
        if (count == null || count >= goal || count + start.saved < goal) return;
        const stats = await api('/stats?timeZone=' + encodeURIComponent(STUDY_TIME_ZONE));
        if (start.day === today() && stats.totals.reviewsToday >= goal) enqueue('goal', start.day);
      }).catch(() => {});
    }
  }
  useEffect(() => {
    if (!queue.length) return;
    const timer = setTimeout(() => setQueue(items => items.slice(1)), 1900);
    return () => clearTimeout(timer);
  }, [queue[0]]);
  return { afterSave, event: queue[0] };
}

const started = new WeakSet();
let atlas;
function loadAtlas() {
  if (!atlas) {
    atlas = new Image();
    atlas.src = '/art/poses.webp?v=2';
  }
  return atlas;
}

export function Riko({ action = 'idle', event, className = '', loop = false }) {
  const { reduce, riko = true, comments = true, animations = true } = usePreferences() ?? {};
  const canvas = useRef(null);
  const player = useRef(null);
  const [tag, setTag] = useState('');
  useEffect(()=>{setTag('');},[animations,comments,reduce]);
  useEffect(() => {
    if (!riko) return;
    const el = canvas.current;
    const ctx = el.getContext('2d');
    if (!ctx) { el.dataset.fallback = 'true'; return; }
    const sheet = loadAtlas();
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    let bubble;
    function speak(name){
      if(!comments)return;
      const line=say(name,performance.now());
      if(!line)return;
      clearTimeout(bubble); setTag(line); bubble=setTimeout(()=>setTag(''),3500);
    }
    let frame, timer, disposed = false, ready = false, visible = true;
    let current = 0, last = -Infinity, busy = false, interrupted = false;
    let idleIndex = 0;
    let waiting = [];
    function paint(id, opacity = 1) {
      const col = id % 4;
      const row = Math.floor(id / 4);
      ctx.globalAlpha = opacity;
      ctx.drawImage(sheet, Math.round(col * 313.5), Math.round(row * 313.5), 313, 313, 0, 0, 313, 313);
    }
    function stop() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      if (busy) interrupted = true;
      busy = false;
    }
    function run() {
      if (!ready || !visible || document.hidden || disposed) return;
      if (interrupted) {
        ctx.clearRect(0, 0, 313, 313);
        paint(0);
        current = 0;
        interrupted = false;
      }
      const motionAllowed = animations && !reduce && !media.matches;
      if (!motionAllowed) waiting = [];
      const reaction = waiting.shift() ?? (loop && motionAllowed
        ? { name: idleClips[idleIndex++ % idleClips.length], ambient: true }
        : null);
      if (!reaction) {
        el.dataset.motion = 'still';
        busy = false;

        return;
      }
      const { name, event, ambient } = reaction;
      if (event) started.add(event);
      const steps = [...clips[name], [0, ambient ? 520 : 250]];
      busy = true;
      last = performance.now();
      el.dataset.motion = name;
      if (!ambient) speak(name);
      let i = 0;
      function step() {
        if (i === steps.length) { run(); return; }
        const [pose, duration] = steps[i++];
        // Mieszamy tylko pozy, w których obie przednie łapy pozostają na ziemi.
        // Nałożenie sylwetek z uniesionymi łapami dubluje kończyny.
        const grounded = id => id === 0 || id === 8 || id === 9;
        const fade = grounded(current) && grounded(pose) ? Math.min(duration * .55, 92) : 0;
        const start = performance.now();
        function draw(now) {
          const fraction = fade ? Math.min(1, Math.max(0, (now - start) / fade)) : 1;
          const t = fraction * fraction * (3 - 2 * fraction);
          ctx.clearRect(0,0,313,313);
          if (t < 1) paint(current,1-t);
          ctx.globalCompositeOperation = 'lighter';
          paint(pose,t);
          ctx.globalCompositeOperation = 'source-over';
          if (t < 1) frame = requestAnimationFrame(draw);
          else {
            current = pose;
            timer = setTimeout(step, Math.max(0, duration - (now-start)));
          }
        }
        frame = requestAnimationFrame(draw);
      }
      step();
    }
    player.current = (name, event) => {
      if (event && started.has(event)) return;
      if(!clips[name])return;
      if(name==='combo'&&busy&&el.dataset.motion==='study'){stop();interrupted=true;}
      if(reduce||!animations||media.matches){speak(name);return;}
      const important = name==='combo' || tags[name] || name === 'finish' || name === 'support';
      if (!important && (busy || performance.now() - last < 1800)) return;
      if (name === "support" && busy && el.dataset.motion === name) return;
      if (!waiting.some(item => item.name === name)) waiting.push({ name, event });
      if (!busy) run();
    };
    function resume() { stop(); run(); }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting !== visible) { visible = entry.isIntersecting; resume(); }
    });
    observer.observe(el);
    document.addEventListener('visibilitychange', resume);
    media.addEventListener('change', resume);
    sheet.decode().then(() => {
      if (disposed) return;
      ready = true;
      ctx.clearRect(0, 0, 313, 313);
      paint(0);
      delete el.dataset.fallback;
      run();
    }).catch(() => {
      if (!disposed) el.dataset.fallback = 'true';
    });
    return () => {
      clearTimeout(bubble); disposed = true;
      stop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', resume);
      media.removeEventListener('change', resume);
    };
  }, [reduce, riko, comments, animations, loop]);
  useEffect(() => { player.current?.(action); }, [action, riko]);
  useEffect(() => { if (event) player.current?.(event.name, event); }, [event]);
  if (!riko) return null;
  return <span aria-hidden="true" className={'riko-player ' + className}>
    <canvas ref={canvas} width="313" height="313" />
    {comments && tag && <span className="riko-tag">{tag}</span>}
  </span>;
}
