import { Router } from 'express';
import { aggregateStatistics, localDateKey, normalizeTimeZone } from '../statistics.js';

export function statisticsRoutes({ db, auth }) {
  const router = Router();
  router.use(auth.requireAuth);

  router.get('/', async (req, res) => {
    const timeZone = normalizeTimeZone(typeof req.query.timeZone === 'string' ? req.query.timeZone : null);
    const now = new Date();
    const reviewEvents = await db.all(
      `SELECT card_id, direction, rating, reviewed_at
         FROM review_log
        WHERE user_id = ? AND julianday(reviewed_at) <= julianday(?)
        ORDER BY reviewed_at, id`,
      req.user.id, now.toISOString(),
    );
    const reviewsByDate = new Map();
    for (const review of reviewEvents) {
      const date = localDateKey(review.reviewed_at, timeZone);
      let totals = reviewsByDate.get(date);
      if (!totals) {
        totals = { date, review_count: 0, words: new Set() };
        reviewsByDate.set(date, totals);
      }
      totals.review_count += 1;
      totals.words.add(review.card_id);
    }
    const dailyReviews = [...reviewsByDate.values()].map(({ date, review_count, words }) => ({
      date,
      review_count,
      unique_words: words.size,
    }));
    const cardRows = await db.all(
      `SELECT c.id AS card_id, c.created_at AS created_at, directions.direction AS direction,
              lp.rating AS rating, lp.next_review_at AS next_review_at, lp.updated_at AS updated_at
         FROM decks d
         JOIN cards c ON c.deck_id = d.id
         CROSS JOIN (SELECT 'pl_en' AS direction UNION ALL SELECT 'en_pl') AS directions
         LEFT JOIN learning_progress lp
           ON lp.user_id = d.user_id AND lp.card_id = c.id AND lp.direction = directions.direction
        WHERE d.user_id = ?
        ORDER BY c.id, directions.direction`,
      req.user.id,
    );
    res.json({
      ...aggregateStatistics({ dailyReviews, cardRows, reviewEvents, now, timeZone }),
    });
  });

  return router;
}
