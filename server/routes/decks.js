import { randomUUID } from 'node:crypto';
import { confirmReview, operationValid, receipt, rewardResult } from '../rewards.js';
import { Router } from 'express';
import express from 'express';
import { HttpError, notFound, validationError } from '../errors.js';
import { SAMPLE_DECK, sampleImage } from '../sample-deck.js';
import { toCard, toDeck } from '../serializers.js';
import { parseCard, parseDeck, parseId } from '../validation.js';
import {
  availableRatingsForReview,
  dueReviewsForCard,
  questionDirectionForReview,
  REVIEW_DIRECTIONS,
  reviewTransition,
  unlockedRatingAfterChoice,
} from '../leitner.js';
import { calendarMonthRange, summarizeStudyCalendar } from '../study-calendar.js';
import { studyIntervalsForUser } from '../study-settings.js';
import { ACCOUNT_IMPORT_LIMITS, CARD_IMPORT_LIMITS } from '../../shared/constants.js';
import { parseCardImport } from '../../shared/card-import.js';
import { createDeckBackup } from '../../shared/data-transfer.js';
import { insertBackupCards, parseIncludeDates } from '../data-transfer.js';

const MAX_DECKS_PER_USER = 500;
export const MAX_CARDS_PER_DECK = 2000;

const DECK_WITH_COUNT = `
  SELECT d.*, (SELECT COUNT(*) FROM cards c WHERE c.deck_id = d.id) AS card_count
    FROM decks d`;

export function deckRoutes({ db, auth, uploads, rewardsEnabled }) {
  const router = Router();
  router.use(auth.requireAuth);

  // Każde zapytanie o zestaw zawiera warunek `user_id = ?` — cudzy zestaw wygląda
  // dokładnie tak samo jak nieistniejący (404), więc nie da się nawet sprawdzić, czy istnieje.
  async function findDeck(req) {
    const id = parseId(req.params.deckId);
    const deck = id ? await db.get(`${DECK_WITH_COUNT} WHERE d.id = ? AND d.user_id = ?`, id, req.user.id) : null;
    if (!deck) throw notFound('Nie znaleziono zestawu.');
    return deck;
  }

  async function assertCanCreateDeck(userId) {
    const { total } = await db.get('SELECT COUNT(*) AS total FROM decks WHERE user_id = ?', userId);
    if (total >= MAX_DECKS_PER_USER) {
      throw new HttpError(409, 'limit_reached', `Osiągnięto limit ${MAX_DECKS_PER_USER} zestawów na koncie.`);
    }
  }

  router.get('/:deckId/export', async (req, res) => {
    const deck = await findDeck(req);
    const cards = await db.all('SELECT * FROM cards WHERE deck_id = ? ORDER BY position, id', deck.id);
    const progressRows = await db.all(
      `SELECT lp.card_id, lp.direction, lp.rating, lp.unlocked_rating, lp.next_review_at
         FROM learning_progress lp
         JOIN cards c ON c.id = lp.card_id
        WHERE lp.user_id = ? AND c.deck_id = ?`,
      req.user.id,
      deck.id,
    );
    const reviewRows = await db.all(
      `SELECT rl.card_id, rl.direction, rl.rating, rl.reviewed_at
         FROM review_log rl
         JOIN cards c ON c.id = rl.card_id
        WHERE rl.user_id = ? AND c.deck_id = ?
        ORDER BY rl.reviewed_at, rl.card_id`,
      req.user.id,
      deck.id,
    );

    res.json(createDeckBackup(deck, cards, progressRows, reviewRows, {
      includeDates: parseIncludeDates(req.query.includeDates),
    }));
  });

  async function insertDeck(client, userId, deck, now) {
    const row = await client.get(
      `INSERT INTO decks (user_id, name, description, front_lang, back_lang, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      userId,
      deck.name,
      deck.description,
      deck.frontLang,
      deck.backLang,
      now,
      now,
    );
    return row.id;
  }

  router.get('/', async (req, res) => {
    const rows = await db.all(`${DECK_WITH_COUNT} WHERE d.user_id = ? ORDER BY d.updated_at DESC, d.id DESC`, req.user.id);
    res.json({ decks: rows.map(toDeck) });
  });

  router.get('/calendar', async (req, res) => {
    const now = new Date();
    let range;
    try {
      range = calendarMonthRange(req.query.month, now);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw validationError({ month: 'Wybierz prawidłowy miesiąc.' });
    }

    let deckId = null;
    if (req.query.deckId !== undefined) {
      if (typeof req.query.deckId !== 'string' || !(deckId = parseId(req.query.deckId))) {
        throw validationError({ deckId: 'Podaj prawidłowy identyfikator zestawu.' });
      }
      const deck = await db.get('SELECT id FROM decks WHERE id = ? AND user_id = ?', deckId, req.user.id);
      if (!deck) throw notFound('Nie znaleziono zestawu.');
    }

    const includeOverdue = range.month === range.today.slice(0, 7);
    const rows = await db.all(
      `SELECT d.id AS deck_id, d.name AS deck_name, c.id AS card_id, directions.direction AS direction,
              lp.next_review_at AS next_review_at
         FROM decks d
         JOIN cards c ON c.deck_id = d.id
         CROSS JOIN (SELECT 'pl_en' AS direction UNION ALL SELECT 'en_pl') AS directions
         LEFT JOIN learning_progress lp
           ON lp.user_id = d.user_id AND lp.card_id = c.id AND lp.direction = directions.direction
        WHERE d.user_id = ?
          AND (
            (julianday(lp.next_review_at) >= julianday(?) AND julianday(lp.next_review_at) < julianday(?))
            ${includeOverdue ? 'OR julianday(lp.next_review_at) < julianday(?) OR lp.next_review_at IS NULL' : ''}
          )
          ${deckId ? 'AND d.id = ?' : ''}
        ORDER BY d.name, c.id, directions.direction`,
      req.user.id,
      range.start,
      range.end,
      ...(includeOverdue ? [range.start] : []),
      ...(deckId ? [deckId] : []),
    );

    res.json(summarizeStudyCalendar(rows, { month: range.month, now }));
  });

  router.get('/calendar/reviews', async (req, res) => {
    let deckIds = null;
    if (req.query.deckIds !== undefined) {
      if (typeof req.query.deckIds !== 'string') {
        throw validationError({ deckIds: 'Podaj prawidłowe identyfikatory zestawów.' });
      }
      const requestedIds = req.query.deckIds.split(',');
      const parsedIds = requestedIds.map(parseId);
      if (
        requestedIds.length === 0
        || requestedIds.length > MAX_DECKS_PER_USER
        || parsedIds.some((id) => !id)
        || new Set(parsedIds).size !== parsedIds.length
      ) {
        throw validationError({ deckIds: 'Podaj prawidłowe identyfikatory zestawów.' });
      }
      deckIds = parsedIds;
    }

    const deckFilter = deckIds ? ` AND d.id IN (${deckIds.map(() => '?').join(', ')})` : '';
    const deckParams = deckIds ?? [];
    const decks = await db.all(
      `${DECK_WITH_COUNT} WHERE d.user_id = ?${deckFilter} ORDER BY d.name, d.id`,
      req.user.id,
      ...deckParams,
    );
    const now = new Date().toISOString();
    const rows = await db.all(
      `SELECT c.*, d.id AS deck_id, directions.direction AS review_direction,
              lp.rating AS review_rating, lp.unlocked_rating AS review_unlocked_rating,
              lp.next_review_at AS review_next_review_at
         FROM decks d
         JOIN cards c ON c.deck_id = d.id
         CROSS JOIN (SELECT 'pl_en' AS direction UNION ALL SELECT 'en_pl') AS directions
         LEFT JOIN learning_progress lp
           ON lp.user_id = d.user_id AND lp.card_id = c.id AND lp.direction = directions.direction
        WHERE d.user_id = ?
          AND (lp.next_review_at IS NULL OR julianday(lp.next_review_at) <= julianday(?))
          ${deckFilter}
        ORDER BY d.name, c.position, c.id, directions.direction`,
      req.user.id,
      now,
      ...deckParams,
    );

    res.json({
      decks: decks.map(toDeck),
      cards: rows.map((row) => {
        const rating = row.review_rating ?? 1;
        return {
          ...toCard(row),
          deckId: row.deck_id,
          reviewDirection: row.review_direction,
          questionDirection: questionDirectionForReview(row.review_direction, rating),
          rating,
          unlockedRating: row.review_unlocked_rating ?? rating,
          nextReviewAt: row.review_next_review_at,
        };
      }),
    });
  });

  router.post('/', async (req, res) => {
    const input = parseDeck(req.body);
    await assertCanCreateDeck(req.user.id);

    const deckId = await insertDeck(db, req.user.id, input, new Date().toISOString());
    const deck = await db.get(`${DECK_WITH_COUNT} WHERE d.id = ?`, deckId);
    res.status(201).json({ deck: toDeck(deck) });
  });

  // Przykładowy zestaw z obrazkami — żeby od razu można było wypróbować tryb nauki.
  router.post('/sample', async (req, res) => {
    await assertCanCreateDeck(req.user.id);

    const savedFiles = new Map();
    try {
      for (const card of SAMPLE_DECK.cards) {
        if (card.image) {
          savedFiles.set(card.image, await uploads.save(sampleImage(card.image)));
        }
      }

      const deckId = await db.transaction(async (tx) => {
        const now = new Date().toISOString();
        const id = await insertDeck(tx, req.user.id, SAMPLE_DECK, now);
        for (const [position, card] of SAMPLE_DECK.cards.entries()) {
          await tx.run(
            `INSERT INTO cards (deck_id, front, back, image_file, image_side, position, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            id,
            card.front,
            card.back,
            card.image ? savedFiles.get(card.image) : null,
            card.imageSide ?? 'both',
            position,
            now,
            now,
          );
        }
        return id;
      });

      const deck = await db.get(`${DECK_WITH_COUNT} WHERE d.id = ?`, deckId);
      res.status(201).json({ deck: toDeck(deck) });
    } catch (err) {
      await uploads.remove(...savedFiles.values());
      throw err;
    }
  });

  router.get('/:deckId', async (req, res) => {
    const deck = await findDeck(req);
    const cards = await db.all('SELECT * FROM cards WHERE deck_id = ? ORDER BY position, id', deck.id);
    res.json({ deck: toDeck(deck), cards: cards.map(toCard) });
  });

  router.get('/:deckId/lesson', async (req, res) => {
    const deck = await findDeck(req);
    const now = new Date().toISOString();
    const rows = await db.all(
      `SELECT c.*, lp.direction AS progress_direction, lp.rating AS progress_rating,
              lp.unlocked_rating AS progress_unlocked_rating, lp.next_review_at AS progress_next_review_at
         FROM cards c
         LEFT JOIN learning_progress lp ON lp.card_id = c.id AND lp.user_id = ?
        WHERE c.deck_id = ?
        ORDER BY c.position, c.id, lp.direction`,
      req.user.id,
      deck.id,
    );
    const cardsById = new Map();
    for (const row of rows) {
      let entry = cardsById.get(row.id);
      if (!entry) {
        const { progress_direction, progress_rating, progress_unlocked_rating, progress_next_review_at, ...card } = row;
        entry = { card, progress: [] };
        cardsById.set(row.id, entry);
      }
      if (row.progress_direction) {
        entry.progress.push({
          direction: row.progress_direction,
          rating: row.progress_rating,
          unlockedRating: row.progress_unlocked_rating,
          nextReviewAt: row.progress_next_review_at,
        });
      }
    }

    const dueReviews = [...cardsById.values()]
      .flatMap(({ card, progress }) => dueReviewsForCard(card, progress, now))
      .map((review) => ({
        ...toCard(review),
        reviewDirection: review.reviewDirection,
        questionDirection: review.questionDirection,
        rating: review.rating,
        unlockedRating: review.unlockedRating,
        nextReviewAt: review.nextReviewAt,
      }));

    res.json({ deck: toDeck(deck), cards: dueReviews });
  });

  router.post('/:deckId/lesson/:cardId/rate', async (req, res) => {
    const deck = await findDeck(req);
    const cardId = parseId(req.params.cardId);
    const rating = req.body?.rating;
    const reviewDirection = req.body?.review_direction;
    if (!Number.isInteger(rating) || rating < 1 || rating > 6) {
      throw validationError({ rating: 'Wybierz ocenę powtórki od 1 do 6.' });
    }
    if (!REVIEW_DIRECTIONS.includes(reviewDirection)) {
      throw validationError({ review_direction: 'Wybierz prawidłowy kierunek powtórki.' });
    }
    if (!cardId) throw notFound('Nie znaleziono fiszki.');

    const operation = req.body.operationId === undefined ? randomUUID() : req.body.operationId;
    if (!operationValid(operation)) throw validationError({ operationId: 'Nieprawidłowy identyfikator oceny.' });
    const user = req.user.id;
    const result = await db.transaction(async (tx) => {
      if (rewardsEnabled) {
        const saved = await receipt(tx, user, operation, { deckId: deck.id, cardId, direction: reviewDirection, rating });
        if (saved) return saved;
      }
      const current = await tx.get(
        `SELECT c.id, c.front, c.back
           FROM cards c
           JOIN decks d ON d.id = c.deck_id
           WHERE c.id = ? AND c.deck_id = ? AND d.user_id = ?`,
        cardId,
        deck.id,
        req.user.id,
      );
      if (!current) throw notFound('Nie znaleziono fiszki.');

      const currentProgress = await tx.get(
        `SELECT rating, unlocked_rating, next_review_at
           FROM learning_progress
         WHERE user_id = ? AND card_id = ? AND direction = ?`,
        req.user.id,
        cardId,
        reviewDirection,
      );
      const currentRating = currentProgress?.rating ?? 1;
      const currentUnlockedRating = Math.max(
        currentProgress?.unlocked_rating ?? 1,
        currentRating,
      );
      if (!availableRatingsForReview({
        rating: currentRating,
        unlockedRating: currentUnlockedRating,
        nextReviewAt: currentProgress?.next_review_at ?? null,
      }).includes(rating)) {
        throw validationError({ rating: 'Ta ocena nie jest jeszcze odblokowana.' });
      }
      const unlockedRating = unlockedRatingAfterChoice(
        currentUnlockedRating,
        rating,
      );
      const now = new Date();
      const intervals = await studyIntervalsForUser(tx, req.user.id);
      const next = reviewTransition({ rating, now, intervals });
      const progress = await tx.get(
        `INSERT INTO learning_progress (user_id, card_id, direction, rating, unlocked_rating, next_review_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, card_id, direction) DO UPDATE SET
           rating = excluded.rating,
           unlocked_rating = excluded.unlocked_rating,
           next_review_at = excluded.next_review_at,
           updated_at = excluded.updated_at
         RETURNING direction, rating, unlocked_rating, next_review_at`,
        req.user.id,
        cardId,
        reviewDirection,
        next.rating,
        unlockedRating,
        next.nextReviewAt,
        now.toISOString(),
      );
      await tx.run(
        'INSERT INTO review_log (user_id, card_id, direction, rating, reviewed_at) VALUES (?, ?, ?, ?, ?)',
        req.user.id,
        cardId,
        reviewDirection,
        rating,
        now.toISOString(),
      );
      const outcome = {
        rating: progress.rating, unlockedRating: progress.unlocked_rating,
        reviewDirection: progress.direction, nextReviewAt: progress.next_review_at,
      };
      if (rewardsEnabled) await confirmReview(tx, {
        user, operation, deck: deck.id, card: current, previous: currentProgress, now, result: outcome,
      });
      return outcome;
    });
    // Starszy klient otrzymuje dotychczasową odpowiedź, a punkty trafiają do rankingu od razu.
    const settled = rewardsEnabled ? await rewardResult(db, user, operation, result) : result;
    res.json(req.body.operationId ? settled : result);
  });

  router.patch('/:deckId', async (req, res) => {
    const deck = await findDeck(req);
    const input = parseDeck(req.body, { partial: true });

    await db.run(
      'UPDATE decks SET name = ?, description = ?, front_lang = ?, back_lang = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      input.name ?? deck.name,
      input.description ?? deck.description,
      input.frontLang ?? deck.front_lang,
      input.backLang ?? deck.back_lang,
      new Date().toISOString(),
      deck.id,
      req.user.id,
    );

    res.json({ deck: toDeck(await db.get(`${DECK_WITH_COUNT} WHERE d.id = ?`, deck.id)) });
  });

  router.delete('/:deckId', async (req, res) => {
    const deck = await findDeck(req);

    const files = await db.transaction(async (tx) => {
      const rows = await tx.all('SELECT image_file FROM cards WHERE deck_id = ? AND image_file IS NOT NULL', deck.id);
      await tx.run('DELETE FROM decks WHERE id = ? AND user_id = ?', deck.id, req.user.id); // fiszki znikają kaskadowo
      return rows.map((row) => row.image_file);
    });

    await uploads.remove(...files);
    res.status(204).end();
  });

  // Nowa fiszka. Przyjmuje JSON albo multipart/form-data (gdy dołączony jest plik `image`).
  router.post('/:deckId/cards', uploads.parseCardForm, async (req, res) => {
    const deck = await findDeck(req);
    const input = parseCard(req.body);

    if (deck.card_count >= MAX_CARDS_PER_DECK) {
      throw new HttpError(409, 'limit_reached', `Zestaw może mieć maksymalnie ${MAX_CARDS_PER_DECK} fiszek.`);
    }

    // Przesłany plik ma pierwszeństwo przed adresem URL.
    const imageFile = req.file ? await uploads.save(req.file.buffer) : null;
    const imageUrl = imageFile ? null : (input.imageUrl ?? null);

    try {
      const card = await db.transaction(async (tx) => {
        // Zestaw mógł zostać usunięty w trakcie zapisywania pliku.
        if (!(await tx.get('SELECT 1 AS found FROM decks WHERE id = ? AND user_id = ?', deck.id, req.user.id))) {
          throw notFound('Nie znaleziono zestawu.');
        }
        const now = new Date().toISOString();
        const { position } = await tx.get('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM cards WHERE deck_id = ?', deck.id);
        const inserted = await tx.get(
          `INSERT INTO cards (deck_id, front, back, image_file, image_url, image_side, position, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
          deck.id,
          input.front,
          input.back,
          imageFile,
          imageUrl,
          input.imageSide ?? 'both',
          position,
          now,
          now,
        );
        await tx.run('UPDATE decks SET updated_at = ? WHERE id = ?', now, deck.id);
        return inserted;
      });

      res.status(201).json({ card: toCard(card) });
    } catch (err) {
      await uploads.remove(imageFile); // nie zostawiamy osieroconych plików
      throw err;
    }
  });

  router.post(
    '/:deckId/cards/import',
    express.text({ type: 'text/plain', limit: `${ACCOUNT_IMPORT_LIMITS.fileSizeBytes}b` }),
    async (req, res) => {
      const deck = await findDeck(req);
      const source = req.body;
      const initialValidation = parseCardImport(source);
      if (initialValidation.error) {
        throw new HttpError(422, 'invalid_import', initialValidation.error);
      }
      if (initialValidation.problems.length) {
        const details = initialValidation.problems
          .map(({ index, reason }) => `Fiszka ${index}: ${reason}`)
          .join(' ');
        throw new HttpError(422, 'invalid_cards', `Nie można zaimportować pliku. ${details}`, { cards: details });
      }

      const skipDuplicates = req.query.skipDuplicates === 'true';
      const result = await db.transaction(async (tx) => {
        if (!(await tx.get('SELECT 1 AS found FROM decks WHERE id = ? AND user_id = ?', deck.id, req.user.id))) {
          throw notFound('Nie znaleziono zestawu.');
        }

        const existingCards = await tx.all(
          'SELECT front, back, position FROM cards WHERE deck_id = ? ORDER BY position, id',
          deck.id,
        );
        const validated = parseCardImport(source, { existingCards });
        if (validated.error) throw new HttpError(422, 'invalid_import', validated.error);
        if (validated.problems.length) {
          const details = validated.problems
            .map(({ index, reason }) => `Fiszka ${index}: ${reason}`)
            .join(' ');
          throw new HttpError(422, 'invalid_cards', `Nie można zaimportować pliku. ${details}`, { cards: details });
        }

        const duplicateIndexes = new Set(validated.duplicates.map(({ index }) => index));
        if (duplicateIndexes.size && !skipDuplicates) {
          const indexes = [...duplicateIndexes].join(',');
          throw new HttpError(
            409,
            'duplicates_found',
            'Znaleziono duplikaty. Wybierz ich pominięcie albo anuluj import.',
            { duplicateIndexes: indexes },
          );
        }

        const cardsToAdd = validated.cards.filter((card) => !duplicateIndexes.has(card.index));
        if (existingCards.length + cardsToAdd.length > MAX_CARDS_PER_DECK) {
          throw new HttpError(409, 'limit_reached', `Zestaw może mieć maksymalnie ${MAX_CARDS_PER_DECK} fiszek.`);
        }

        if (cardsToAdd.length === 0) {
          return { added: 0, skipped: duplicateIndexes.size };
        }

        const now = new Date().toISOString();
        const firstPosition = existingCards.reduce((max, card) => Math.max(max, card.position), -1) + 1;
        const added = await insertBackupCards(tx, {
          userId: req.user.id,
          deckId: deck.id,
          cards: cardsToAdd,
          firstPosition,
          now,
        });
        await tx.run('UPDATE decks SET updated_at = ? WHERE id = ?', now, deck.id);
        return { added, skipped: duplicateIndexes.size };
      });

      res.status(201).json(result);
    },
  );

  return router;
}
