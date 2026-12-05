import { Router } from 'express';
import express from 'express';
import { ACCOUNT_IMPORT_LIMITS } from '../../shared/constants.js';
import {
  ACCOUNT_BACKUP_FORMAT,
  DATA_BACKUP_VERSION,
  DECK_BACKUP_FORMAT,
  createAccountBackup,
} from '../../shared/data-transfer.js';
import { isValidStudyIntervals } from '../../shared/study-settings.js';
import { HttpError } from '../errors.js';
import { insertBackupCards, parseIncludeDates } from '../data-transfer.js';
import { studyIntervalsForUser } from '../study-settings.js';
import { parseDeck } from '../validation.js';
import { parseCardImport } from '../../shared/card-import.js';

const DECK_WITHOUT_COUNT = 'SELECT * FROM decks WHERE user_id = ? ORDER BY updated_at DESC, id DESC';

function invalidBackup(message = 'Plik nie jest prawidłową kopią konta.') {
  return new HttpError(422, 'invalid_backup', message);
}

export function parseAccountBackup(source) {
  let backup;
  try {
    backup = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw invalidBackup('Plik nie zawiera prawidłowego JSON-a.');
  }

  if (backup?.format === DECK_BACKUP_FORMAT) {
    if (backup.version !== DATA_BACKUP_VERSION || !backup.deck || typeof backup.deck !== 'object' || !Array.isArray(backup.cards)) {
      throw invalidBackup('Eksport zestawu ma nieprawidłowy format.');
    }
    const deck = parseDeck({
      name: backup.deck.name,
      description: backup.deck.description,
      frontLang: backup.deck.frontLang,
      backLang: backup.deck.backLang,
    });
    if (!backup.cards.length) return [{ deck, cards: [] }];
    const parsedCards = parseCardImport(source, {
      maxFileSizeBytes: ACCOUNT_IMPORT_LIMITS.fileSizeBytes,
      maxCards: ACCOUNT_IMPORT_LIMITS.cardsPerDeck,
    });
    if (parsedCards.error || parsedCards.problems.length) {
      throw invalidBackup('Eksport zestawu zawiera nieprawidłowe fiszki.');
    }
    return [{ deck, cards: parsedCards.cards }];
  }

  if (backup?.format !== ACCOUNT_BACKUP_FORMAT) {
    const legacy = parseCardImport(source, { maxCards: ACCOUNT_IMPORT_LIMITS.cardsPerDeck });
    if (!legacy.error && legacy.problems.length === 0) {
      return [{
        deck: parseDeck({ name: 'Import z JSON', frontLang: 'pl', backLang: 'en' }),
        cards: legacy.cards,
      }];
    }
    throw invalidBackup('Wybierz kopię konta lub prawidłowy plik fiszek JSON.');
  }
  if (backup.version !== DATA_BACKUP_VERSION) throw invalidBackup('Ta wersja kopii konta nie jest obsługiwana.');

  if (
    !backup
    || typeof backup !== 'object'
    || Array.isArray(backup)
    || !Array.isArray(backup.decks)
    || backup.decks.length > ACCOUNT_IMPORT_LIMITS.decks
  ) {
    throw invalidBackup();
  }
  if (!backup.studySettings || !isValidStudyIntervals(backup.studySettings.intervals)) {
    throw invalidBackup('Kopia konta zawiera nieprawidłowe ustawienia nauki.');
  }

  return backup.decks.map((rawDeck, index) => {
    if (!rawDeck || typeof rawDeck !== 'object' || Array.isArray(rawDeck) || !Array.isArray(rawDeck.cards)) {
      throw invalidBackup(`Zestaw ${index + 1} ma nieprawidłowy format.`);
    }

    const deck = parseDeck({
      name: rawDeck.name,
      description: rawDeck.description,
      frontLang: rawDeck.frontLang,
      backLang: rawDeck.backLang,
    });
    let cards = [];
    if (rawDeck.cards.length) {
      const parsedCards = parseCardImport(JSON.stringify({
        format: DECK_BACKUP_FORMAT,
        version: DATA_BACKUP_VERSION,
        cards: rawDeck.cards,
      }), {
        maxFileSizeBytes: ACCOUNT_IMPORT_LIMITS.fileSizeBytes,
        maxCards: ACCOUNT_IMPORT_LIMITS.cardsPerDeck,
      });
      if (parsedCards.error || parsedCards.problems.length) {
        throw invalidBackup(`Zestaw ${index + 1} zawiera nieprawidłowe fiszki.`);
      }
      cards = parsedCards.cards;
    }

    return { deck, cards };
  });
}

export function dataRoutes({ db, auth }) {
  const router = Router();
  router.use(auth.requireAuth);

  router.get('/export', async (req, res) => {
    const includeDates = parseIncludeDates(req.query.includeDates);
    const decks = await db.all(DECK_WITHOUT_COUNT, req.user.id);
    const cards = await db.all(
      `SELECT c.* FROM cards c
         JOIN decks d ON d.id = c.deck_id
        WHERE d.user_id = ?
        ORDER BY d.id, c.position, c.id`,
      req.user.id,
    );
    const progressRows = await db.all(
      `SELECT lp.card_id, lp.direction, lp.rating, lp.unlocked_rating, lp.next_review_at
         FROM learning_progress lp
         JOIN cards c ON c.id = lp.card_id
         JOIN decks d ON d.id = c.deck_id
        WHERE lp.user_id = ? AND d.user_id = ?`,
      req.user.id,
      req.user.id,
    );
    const reviewRows = await db.all(
      `SELECT rl.card_id, rl.direction, rl.rating, rl.reviewed_at
         FROM review_log rl
         JOIN cards c ON c.id = rl.card_id
         JOIN decks d ON d.id = c.deck_id
        WHERE rl.user_id = ? AND d.user_id = ?
        ORDER BY rl.reviewed_at, rl.card_id`,
      req.user.id,
      req.user.id,
    );

    res.json(createAccountBackup(
      decks,
      cards,
      progressRows,
      reviewRows,
      await studyIntervalsForUser(db, req.user.id),
      { includeDates },
    ));
  });

  router.post(
    '/import',
    express.text({ type: 'text/plain', limit: `${ACCOUNT_IMPORT_LIMITS.fileSizeBytes}b` }),
    async (req, res) => {
      if (typeof req.body !== 'string' || Buffer.byteLength(req.body, 'utf8') > ACCOUNT_IMPORT_LIMITS.fileSizeBytes) {
        throw invalidBackup('Plik kopii może mieć maksymalnie 25 MB.');
      }
      const decksToImport = parseAccountBackup(req.body);
      const existing = await db.get('SELECT COUNT(*) AS total FROM decks WHERE user_id = ?', req.user.id);
      if (existing.total + decksToImport.length > ACCOUNT_IMPORT_LIMITS.decks) {
        throw new HttpError(409, 'limit_reached', `Na koncie może być maksymalnie ${ACCOUNT_IMPORT_LIMITS.decks} zestawów.`);
      }

      const now = new Date().toISOString();
      const result = await db.transaction(async (tx) => {
        let cardCount = 0;
        for (const { deck, cards } of decksToImport) {
          const insertedDeck = await tx.get(
            `INSERT INTO decks (user_id, name, description, front_lang, back_lang, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
            req.user.id,
            deck.name,
            deck.description,
            deck.frontLang,
            deck.backLang,
            now,
            now,
          );
          cardCount += await insertBackupCards(tx, {
            userId: req.user.id,
            deckId: insertedDeck.id,
            cards,
            firstPosition: 0,
            now,
          });
        }
        return { decks: decksToImport.length, cards: cardCount };
      });

      res.status(201).json(result);
    },
  );

  return router;
}
