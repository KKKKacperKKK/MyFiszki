export const CARD_TEXT_MAX_LENGTH = 2000;

export const CARD_IMPORT_LIMITS = Object.freeze({
  fileSizeBytes: 2 * 1024 * 1024,
  cards: 5000,
  fieldLength: CARD_TEXT_MAX_LENGTH,
});
