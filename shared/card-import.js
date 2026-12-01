import { CARD_IMPORT_LIMITS } from './constants.js';

function cardKey(polish, english) {
  return `${polish.toLowerCase().normalize('NFC')}\u0000${english.toLowerCase().normalize('NFC')}`;
}

function normalizeSide(value) {
  return typeof value === 'string' ? value.trim().normalize('NFC') : null;
}

function invalidCard(index, reason) {
  return { index, reason };
}

export function cardImportFileProblem(file) {
  if (!file || typeof file.name !== 'string' || !/\.json$/i.test(file.name)) {
    return 'Wybierz plik z rozszerzeniem .json.';
  }
  if (file.size > CARD_IMPORT_LIMITS.fileSizeBytes) {
    return 'Plik może mieć maksymalnie 2 MB.';
  }
  return null;
}

export function parseCardImport(source, { existingCards = [] } = {}) {
  if (typeof source !== 'string') {
    return { error: 'Nie udało się odczytać pliku JSON.', cards: [], problems: [], duplicates: [], totalCards: 0 };
  }
  if (new TextEncoder().encode(source).byteLength > CARD_IMPORT_LIMITS.fileSizeBytes) {
    return { error: 'Plik może mieć maksymalnie 2 MB.', cards: [], problems: [], duplicates: [], totalCards: 0 };
  }

  let parsed;
  try {
    parsed = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    return { error: 'Plik nie zawiera prawidłowego JSON-a.', cards: [], problems: [], duplicates: [], totalCards: 0 };
  }

  const rawCards = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Array.isArray(parsed.cards)
      ? parsed.cards
      : null;
  if (!rawCards) {
    return {
      error: 'JSON musi być listą fiszek albo obiektem zawierającym listę „cards”.',
      cards: [],
      problems: [],
      duplicates: [],
      totalCards: 0,
    };
  }
  if (rawCards.length === 0) {
    return { error: 'Plik JSON nie zawiera żadnych fiszek.', cards: [], problems: [], duplicates: [], totalCards: 0 };
  }
  if (rawCards.length > CARD_IMPORT_LIMITS.cards) {
    return {
      error: `Jeden plik może zawierać maksymalnie ${CARD_IMPORT_LIMITS.cards} fiszek.`,
      cards: [],
      problems: [],
      duplicates: [],
      totalCards: rawCards.length,
    };
  }

  const existingKeys = new Set(existingCards.map((card) => cardKey(
    normalizeSide(card.front) ?? '',
    normalizeSide(card.back) ?? '',
  )));
  const seenKeys = new Map();
  const cards = [];
  const problems = [];
  const duplicates = [];

  rawCards.forEach((value, offset) => {
    const index = offset + 1;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      problems.push(invalidCard(index, 'Element musi być obiektem fiszki.'));
      return;
    }

    const polish = normalizeSide(value.polish);
    const english = normalizeSide(value.english);
    const issues = [];

    if (!polish) issues.push('Brakuje tekstu po stronie polskiej.');
    else if ([...polish].length > CARD_IMPORT_LIMITS.fieldLength) {
      issues.push(`Tekst po polsku może mieć maksymalnie ${CARD_IMPORT_LIMITS.fieldLength} znaków.`);
    }
    if (!english) issues.push('Brakuje tekstu po stronie angielskiej.');
    else if ([...english].length > CARD_IMPORT_LIMITS.fieldLength) {
      issues.push(`Tekst po angielsku może mieć maksymalnie ${CARD_IMPORT_LIMITS.fieldLength} znaków.`);
    }

    if (issues.length) {
      problems.push(invalidCard(index, issues.join(' ')));
      return;
    }

    const key = cardKey(polish, english);
    cards.push({ index, polish, english, front: polish, back: english });

    if (existingKeys.has(key)) {
      duplicates.push({ index, source: 'deck' });
    } else if (seenKeys.has(key)) {
      duplicates.push({ index, source: 'file', duplicateOfIndex: seenKeys.get(key) });
    } else {
      seenKeys.set(key, index);
    }
  });

  return { error: null, cards, problems, duplicates, totalCards: rawCards.length };
}
