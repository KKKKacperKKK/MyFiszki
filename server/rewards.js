import { collectionRoutes, membership, finalize } from './collection.js';
import { validateDisplayName } from './display-name.js';
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { HttpError, notFound, validationError } from './errors.js';
import { isDue } from './leitner.js';
import { dateKeyInTimeZone, STUDY_TIME_ZONE } from '../shared/calendar-time.js';

export const operationValid = id => typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id);
const dayOf = date => dateKeyInTimeZone(date, STUDY_TIME_ZONE);
const level = xp => 1 + Math.floor(xp / 100);

export async function receipt(db, user, operation, expected) {
  const found = await db.get(
    'SELECT deck_id, card_id, direction, rating, result FROM review_receipts WHERE user_id = ? AND operation = ?',
    user, operation,
  );
  if (!found) return null;
  if (expected && (found.deck_id !== expected.deckId || found.card_id !== expected.cardId ||
    found.direction !== expected.direction || found.rating !== expected.rating)) {
    throw new HttpError(409, 'operation_conflict', 'Ta operacja dotyczy już innej oceny.');
  }
  return JSON.parse(found.result);
}

// Zapis razem z oceną. Wyłącznie dane serwera sprzed przejścia Leitnera określają uprawnienie.
export async function confirmReview(tx, { user, operation, deck, card, previous, now, result }) {
  const normalized = [card.front, card.back].map(s => s.normalize('NFC').trim().replace(/\s+/gu, ' '));
  const fingerprint = createHash('sha256').update(JSON.stringify([user, ...normalized])).digest('hex');
  const due = previous?.next_review_at;
  const eligible = due == null || (Number.isFinite(Date.parse(due)) && isDue(due, now));
  await tx.run(
    `INSERT INTO review_receipts(user_id, operation, deck_id, card_id, direction, rating, result, day, fingerprint, eligible, pending)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    user, operation, deck, card.id, result.reviewDirection, result.rating, JSON.stringify(result),
    dayOf(now), fingerprint, Number(eligible),
  );
}

// Osobna transakcja po zatwierdzeniu nauki. Nieudana próba pozostawia zdarzenie do rozliczenia.
async function settle(db, user) {
  if (!await db.get('SELECT 1 FROM review_receipts WHERE user_id = ? AND pending = 1 LIMIT 1', user)) return;
  await db.transaction(async tx => {
    const queue = await tx.all(
      'SELECT operation, day, eligible FROM review_receipts WHERE user_id = ? AND pending = 1 ORDER BY rowid LIMIT 20', user,
    );
    for (const { operation, day, eligible } of queue) {
      // Dwie istniejące fiszki mogą mieć tę samą treść. Blokujemy jej ponowne
      // nagrodzenie pod innym ID, gdy wcześniej nagrodzona fiszka już nie istnieje.
      const insert = eligible && await tx.run(
        `INSERT INTO xp_events(user_id, operation, day, card_id, direction, fingerprint)
         SELECT user_id, operation, day, card_id, direction, fingerprint FROM review_receipts r
         WHERE user_id = ? AND operation = ? AND pending = 1 AND eligible = 1
           AND NOT EXISTS (
             SELECT 1 FROM xp_events e
             WHERE e.user_id = r.user_id AND e.day = r.day AND e.direction = r.direction
               AND e.fingerprint = r.fingerprint
               AND NOT EXISTS (
                 SELECT 1 FROM cards c JOIN decks d ON d.id = c.deck_id
                 WHERE c.id = e.card_id AND d.user_id = e.user_id
               )
           )
           AND (SELECT COUNT(*) FROM xp_events WHERE user_id = ? AND day = ?) < 20
         ON CONFLICT DO NOTHING`, user, operation, user, day,
      );
      const earned = await tx.all('SELECT code FROM earned_badges WHERE user_id = ?', user);
      const has = code => earned.some(badge => badge.code === code);
      const codes = [];
      if (!has('first')) codes.push('first');
      if (!has('three')) {
        const previousDays = await tx.all(
          'SELECT DISTINCT day FROM review_receipts WHERE user_id = ? AND pending = 0 AND day <> ? LIMIT 2',
          user, day,
        );
        if (previousDays.length === 2) codes.push('three');
      }
      if (insert?.changes && !has('fifty') &&
          await tx.get('SELECT 1 FROM xp_events WHERE user_id = ? LIMIT 1 OFFSET 49', user)) {
        codes.push('fifty');
      }
      for (const code of codes) {
        await tx.run('INSERT INTO earned_badges VALUES (?, ?, ?) ON CONFLICT DO NOTHING', user, code, operation);
      }
      await tx.run('UPDATE review_receipts SET pending = 0 WHERE user_id = ? AND operation = ?', user, operation);
    }
  });
}

export async function rewardResult(db, user, operation, result) {
  try {
    await settle(db, user);
    const record = await db.get(
      `SELECT r.pending, xp.operation IS NOT NULL AS earned FROM review_receipts r
       LEFT JOIN xp_events xp USING(user_id, operation) WHERE r.user_id = ? AND r.operation = ?`, user, operation,
    );
    const badges = await db.all('SELECT code FROM earned_badges WHERE user_id = ? AND operation = ?', user, operation);
    return { ...result, reward: { xp: record.earned * 5, badges: badges.map(b => b.code), pending: !!record.pending } };
  } catch {
    return { ...result, reward: { pending: true } };
  }
}

export function periodStart(period, now) {
  const today = dayOf(now);
  if (period === 'all') return '0001-01-01';
  if (period === 'month') return today.slice(0, 7) + '-01';
  if (period !== 'week') throw validationError({ period: 'Wybierz zakres rankingu.' });
  const date = new Date(today + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

export function rewardRoutes({ db, auth, rewardsEnabled }) {
  const router = Router();
  router.use(auth.requireAuth);
  router.use((req, res, next) => {
    if (!rewardsEnabled) {
      if (req.method === 'GET' && req.path === '/') return res.json({ enabled: false });
      throw notFound();
    }
    if (!['GET', 'HEAD'].includes(req.method) && (!req.is('application/json') || req.get('sec-fetch-site') === 'cross-site')) {
      throw new HttpError(403, 'forbidden', 'Nie można zmienić ustawień rankingu.');
    }
    next();
  });

  collectionRoutes(router,db,dayOf,settle);
  router.get('/receipts/:operation', async (req, res) => {
    const { operation } = req.params;
    const user = req.user.id;
    const result = operationValid(operation) && await receipt(db, user, operation);
    if (!result) throw notFound('Brak potwierdzenia oceny.');
    res.json(await rewardResult(db, user, operation, result));
  });
  router.get('/', async (req, res) => {
    const user = req.user.id;
    await settle(db, user);
    const { xp } = await db.get('SELECT COUNT(*) * 5 AS xp FROM xp_events WHERE user_id = ?', user);
    const badges = await db.all('SELECT code FROM earned_badges WHERE user_id = ?', user);
    const profile = await db.get('SELECT display_name AS name, avatar FROM ranking_profiles WHERE user_id = ?', user);
    res.json({ enabled: true, xp, level: level(xp), badges: badges.map(b => b.code), profile: profile ?? null });
  });
  router.put('/profile', async (req, res) => {
    const { avatar, name } = req.body ?? {};
    const alias = validateDisplayName(name);
    if (!['boat', 'leaf', 'bag', 'star', 'paw'].includes(avatar)) {
      throw validationError({ avatar: 'Wybierz awatar z listy.' });
    }
    await db.transaction(async tx=>{
      await membership(tx,req.user.id,true,dayOf(new Date()));
      await tx.run(
      `INSERT INTO ranking_profiles(user_id, display_name, avatar) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET display_name = excluded.display_name, avatar = excluded.avatar`,
      req.user.id, alias, avatar,
    );
    });
    res.json({ name: alias, avatar });
  });
  router.delete('/profile', async (req, res) => {
    await db.transaction(async tx=>{
      await membership(tx,req.user.id,false,dayOf(new Date()));
      await tx.run("UPDATE explorers SET settings=json_set(settings,'$.visible',json('false')) WHERE user_id=?",req.user.id);
      await tx.run('DELETE FROM ranking_profiles WHERE user_id = ?', req.user.id);
    });
    res.sendStatus(204);
  });
  router.get('/ranking', async (req, res) => {
    const now = new Date();
    const start = periodStart(req.query.period, now);
    await db.transaction(tx=>finalize(tx,dayOf(now)));
    const rows = await db.all(
      `SELECT x.settings,x.handle,p.display_name AS name, p.avatar, p.user_id = ? AS mine,
              (SELECT COUNT(*) * 5 FROM xp_events e WHERE e.user_id = p.user_id) AS lifetime,
              (SELECT COUNT(*) * 5 FROM xp_events e WHERE e.user_id = p.user_id AND day BETWEEN ? AND ?) AS points
       FROM ranking_profiles p LEFT JOIN explorers x ON x.user_id=p.user_id ORDER BY points DESC, name COLLATE NOCASE, p.user_id`,
      req.user.id, start, dayOf(now),
    );
    let rank = 0;
    const participants = rows.map(({ settings, handle, name, avatar, mine, lifetime, points }, index) => {
      if (!index || points !== rows[index - 1].points) rank = index + 1;
      const p=settings?JSON.parse(settings):{};
      return { animal:p.animal,items:p.items,featured:p.featured,handle:p.visible?handle:undefined,name, avatar, mine: !!mine, level: level(lifetime), xp: points, rank };
    });
    res.json({ participants });
  });
  return router;
}
