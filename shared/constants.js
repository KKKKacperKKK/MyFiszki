export const CARD_TEXT_MAX_LENGTH = 2000;

export const CARD_IMPORT_LIMITS = Object.freeze({
  fileSizeBytes: 2 * 1024 * 1024,
  cards: 5000,
  fieldLength: CARD_TEXT_MAX_LENGTH,
});

export const ACCOUNT_IMPORT_LIMITS = Object.freeze({
  fileSizeBytes: 25 * 1024 * 1024,
  decks: 500,
  cardsPerDeck: 2000,
});
