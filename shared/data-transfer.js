export const DECK_BACKUP_FORMAT = 'myfiszki-deck';
export const ACCOUNT_BACKUP_FORMAT = 'myfiszki-account';
export const DATA_BACKUP_VERSION = 1;

function cardProgress(card, progressByCard, reviewsByCard, includeDates) {
  const learningProgress = (progressByCard.get(card.id) ?? []).map((row) => ({
    direction: row.direction,
    rating: row.rating,
    unlockedRating: row.unlocked_rating ?? row.rating,
    ...(includeDates ? { nextReviewAt: row.next_review_at } : {}),
  }));
  const exported = {
    polish: card.front,
    english: card.back,
    learningProgress,
  };

  if (includeDates) {
    exported.reviewHistory = (reviewsByCard.get(card.id) ?? []).map((row) => ({
      direction: row.direction,
      rating: row.rating,
      reviewedAt: row.reviewed_at,
    }));
  }

  return exported;
}

function rowsByCard(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const items = grouped.get(row.card_id) ?? [];
    items.push(row);
    grouped.set(row.card_id, items);
  }
  return grouped;
}

function deckDetails(deck) {
  return {
    name: deck.name,
    description: deck.description ?? '',
    frontLang: deck.front_lang,
    backLang: deck.back_lang,
  };
}

export function createDeckBackup(deck, cards, progressRows, reviewRows, { includeDates }) {
  const progressByCard = rowsByCard(progressRows);
  const reviewsByCard = rowsByCard(reviewRows);
  return {
    format: DECK_BACKUP_FORMAT,
    version: DATA_BACKUP_VERSION,
    deck: deckDetails(deck),
    cards: cards.map((card) => cardProgress(card, progressByCard, reviewsByCard, includeDates)),
  };
}

export function createAccountBackup(decks, cards, progressRows, reviewRows, intervals, { includeDates }) {
  const cardsByDeck = new Map();
  for (const card of cards) {
    const items = cardsByDeck.get(card.deck_id) ?? [];
    items.push(card);
    cardsByDeck.set(card.deck_id, items);
  }

  const progressByCard = rowsByCard(progressRows);
  const reviewsByCard = rowsByCard(reviewRows);
  return {
    format: ACCOUNT_BACKUP_FORMAT,
    version: DATA_BACKUP_VERSION,
    decks: decks.map((deck) => ({
      ...deckDetails(deck),
      cards: (cardsByDeck.get(deck.id) ?? []).map((card) =>
        cardProgress(card, progressByCard, reviewsByCard, includeDates)),
    })),
    studySettings: { intervals },
  };
}
