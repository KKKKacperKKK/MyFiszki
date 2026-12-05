import assert from 'node:assert/strict';
import { test } from 'node:test';
import { insertBackupCards, parseIncludeDates } from '../server/data-transfer.js';
import { parseAccountBackup } from '../server/routes/data.js';
import { createAccountBackup, createDeckBackup } from '../shared/data-transfer.js';

const deck = {
  id: 8,
  name: 'Podróże',
  description: 'Słówka',
  front_lang: 'pl',
  back_lang: 'en',
};
const card = {
  id: 13,
  deck_id: 8,
  front: 'dzień dobry',
  back: 'good morning',
  image_file: 'ignored.webp',
  image_url: 'https://example.test/image.png',
};
const progress = [{
  card_id: 13,
  direction: 'pl_en',
  rating: 3,
  unlocked_rating: 4,
  next_review_at: '2027-01-02T00:00:00.000Z',
}];
const reviews = [{
  card_id: 13,
  direction: 'pl_en',
  rating: 3,
  reviewed_at: '2026-12-01T10:00:00.000Z',
}];

test('deck export preserves card content and only includes learning dates when selected', () => {
  const withDates = createDeckBackup(deck, [card], progress, reviews, { includeDates: true });
  assert.deepEqual(Object.keys(withDates).sort(), ['cards', 'deck', 'format', 'version']);
  assert.deepEqual(withDates.deck, {
    name: 'Podróże',
    description: 'Słówka',
    frontLang: 'pl',
    backLang: 'en',
  });
  assert.deepEqual(withDates.cards[0], {
    polish: 'dzień dobry',
    english: 'good morning',
    learningProgress: [{
      direction: 'pl_en',
      rating: 3,
      unlockedRating: 4,
      nextReviewAt: '2027-01-02T00:00:00.000Z',
    }],
    reviewHistory: [{
      direction: 'pl_en',
      rating: 3,
      reviewedAt: '2026-12-01T10:00:00.000Z',
    }],
  });
  assert.equal(JSON.stringify(withDates).includes('image'), false);

  const withoutDates = createDeckBackup(deck, [card], progress, reviews, { includeDates: false });
  assert.equal('nextReviewAt' in withoutDates.cards[0].learningProgress[0], false);
  assert.equal('reviewHistory' in withoutDates.cards[0], false);
});

test('account export contains all decks and study intervals', () => {
  const backup = createAccountBackup([deck], [card], progress, reviews, [0, 5, 15, 60, 300, 1440], {
    includeDates: false,
  });
  assert.equal(backup.decks.length, 1);
  assert.equal(backup.decks[0].name, 'Podróże');
  assert.deepEqual(backup.studySettings.intervals, [0, 5, 15, 60, 300, 1440]);
  assert.equal('nextReviewAt' in backup.decks[0].cards[0].learningProgress[0], false);
});

test('import restores progress by inserted card and treats undated reviews as due now', async () => {
  const statements = [];
  const tx = {
    async all(_sql, ...args) {
      return args
        .filter((_, index) => index % 7 === 4)
        .map((position, index) => ({ id: 100 + index, position }))
        .reverse();
    },
    async run(sql, ...args) {
      statements.push({ sql, args });
    },
  };
  const now = '2026-12-02T00:00:00.000Z';
  const inserted = await insertBackupCards(tx, {
    userId: 7,
    deckId: 8,
    firstPosition: 12,
    now,
    cards: [
      {
        front: 'dom',
        back: 'house',
        learningProgress: [{ direction: 'pl_en', rating: 3, unlockedRating: 4 }],
        reviewHistory: [],
      },
      {
        front: 'kot',
        back: 'cat',
        learningProgress: [],
        reviewHistory: [{ direction: 'en_pl', rating: 2, reviewedAt: '2026-12-01T10:00:00.000Z' }],
      },
    ],
  });

  assert.equal(inserted, 2);
  const progress = statements.find(({ sql }) => sql.includes('learning_progress'));
  assert.deepEqual(progress.args, [7, 100, 'pl_en', 3, 4, now, now]);
  const reviews = statements.find(({ sql }) => sql.includes('review_log'));
  assert.deepEqual(reviews.args, [7, 101, 'en_pl', 2, '2026-12-01T10:00:00.000Z']);
});

test('export date option defaults to included and rejects other values', () => {
  assert.equal(parseIncludeDates(undefined), true);
  assert.equal(parseIncludeDates('false'), false);
  assert.throws(() => parseIncludeDates('yes'), (error) => Boolean(error.fields?.includeDates));
});

test('global import accepts account backups, deck exports, and legacy card files', () => {
  const deckBackup = createDeckBackup(deck, [card], progress, reviews, { includeDates: true });
  const importedDeck = parseAccountBackup(JSON.stringify(deckBackup));
  assert.equal(importedDeck[0].deck.name, 'Podróże');
  assert.equal(importedDeck[0].deck.frontLang, 'pl');
  assert.equal(importedDeck[0].cards[0].reviewHistory[0].reviewedAt, reviews[0].reviewed_at);

  const accountBackup = createAccountBackup([deck], [card], progress, reviews, [0, 5, 15, 60, 300, 1440], {
    includeDates: true,
  });
  assert.equal(parseAccountBackup(JSON.stringify(accountBackup)).length, 1);

  const legacy = parseAccountBackup(JSON.stringify({ cards: [{ polish: 'pies', english: 'dog' }] }));
  assert.equal(legacy[0].deck.name, 'Import z JSON');
  assert.deepEqual([legacy[0].cards[0].front, legacy[0].cards[0].back], ['pies', 'dog']);
});
