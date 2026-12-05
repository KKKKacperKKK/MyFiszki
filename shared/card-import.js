import { ACCOUNT_IMPORT_LIMITS, CARD_IMPORT_LIMITS } from './constants.js';
import { DATA_BACKUP_VERSION, DECK_BACKUP_FORMAT } from './data-transfer.js';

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
  if (file.size > ACCOUNT_IMPORT_LIMITS.fileSizeBytes) {
    return 'Plik może mieć maksymalnie 25 MB.';
  }
  return null;
}

function parseLearningProgress(value, issues) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push('Dane postępu nauki muszą być listą.');
    return [];
  }

  return value.flatMap((entry) => {
    if (
      !entry
      || typeof entry !== 'object'
      || Array.isArray(entry)
      || !['pl_en', 'en_pl'].includes(entry.direction)
      || !Number.isInteger(entry.rating)
      || entry.rating < 1
      || entry.rating > 6
      || !Number.isInteger(entry.unlockedRating)
      || entry.unlockedRating < 1
      || entry.unlockedRating > 6
      || (entry.nextReviewAt !== undefined
        && (typeof entry.nextReviewAt !== 'string' || Number.isNaN(Date.parse(entry.nextReviewAt))))
  ) {
      issues.push('Dane postępu nauki zawierają nieprawidłową ocenę, kierunek lub datę.');
      return [];
    }

    return [{
      direction: entry.direction,
      rating: entry.rating,
      unlockedRating: entry.unlockedRating,
      ...(entry.nextReviewAt !== undefined ? { nextReviewAt: entry.nextReviewAt } : {}),
    }];
  });
}

function parseReviewHistory(value, issues) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.push('Historia ocen musi być listą.');
    return [];
  }

  return value.flatMap((entry) => {
    if (
      !entry
      || typeof entry !== 'object'
      || Array.isArray(entry)
      || !['pl_en', 'en_pl'].includes(entry.direction)
      || !Number.isInteger(entry.rating)
      || entry.rating < 1
      || entry.rating > 6
      || typeof entry.reviewedAt !== 'string'
      || Number.isNaN(Date.parse(entry.reviewedAt))
  ) {
      issues.push('Historia ocen zawiera nieprawidłową ocenę, kierunek lub datę.');
      return [];
    }

    return [{ direction: entry.direction, rating: entry.rating, reviewedAt: entry.reviewedAt }];
  });
}

export function parseCardImport(source, {
  existingCards = [],
  maxFileSizeBytes = ACCOUNT_IMPORT_LIMITS.fileSizeBytes,
  maxCards = CARD_IMPORT_LIMITS.cards,
} = {}) {
  if (typeof source !== 'string') {
    return { error: 'Nie udało się odczytać pliku JSON.', cards: [], problems: [], duplicates: [], totalCards: 0 };
  }
  const sourceSize = new TextEncoder().encode(source).byteLength;
  if (sourceSize > maxFileSizeBytes) {
    return {
      error: `Plik może mieć maksymalnie ${Math.floor(maxFileSizeBytes / (1024 * 1024))} MB.`,
      cards: [],
      problems: [],
      duplicates: [],
      totalCards: 0,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    if (sourceSize > CARD_IMPORT_LIMITS.fileSizeBytes) {
      return {
        error: 'Zwykły plik fiszek może mieć maksymalnie 2 MB.',
        cards: [],
        problems: [],
        duplicates: [],
        totalCards: 0,
      };
    }
    return { error: 'Plik nie zawiera prawidłowego JSON-a.', cards: [], problems: [], duplicates: [], totalCards: 0 };
  }

  const isDeckBackup = parsed?.format === DECK_BACKUP_FORMAT && parsed?.version === DATA_BACKUP_VERSION;
  if (!isDeckBackup && sourceSize > CARD_IMPORT_LIMITS.fileSizeBytes) {
    return {
      error: 'Zwykły plik fiszek może mieć maksymalnie 2 MB.',
      cards: [],
      problems: [],
      duplicates: [],
      totalCards: 0,
    };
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
  if (rawCards.length > maxCards) {
    return {
      error: `Jeden plik może zawierać maksymalnie ${maxCards} fiszek.`,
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

    const front = normalizeSide(isDeckBackup ? (value.front ?? value.polish) : value.polish);
    const back = normalizeSide(isDeckBackup ? (value.back ?? value.english) : value.english);
    const issues = [];

    if (!front) issues.push(isDeckBackup ? 'Brakuje tekstu awersu.' : 'Brakuje tekstu po stronie polskiej.');
    else if ([...front].length > CARD_IMPORT_LIMITS.fieldLength) {
      issues.push(`Tekst awersu może mieć maksymalnie ${CARD_IMPORT_LIMITS.fieldLength} znaków.`);
    }
    if (!back) issues.push(isDeckBackup ? 'Brakuje tekstu rewersu.' : 'Brakuje tekstu po stronie angielskiej.');
    else if ([...back].length > CARD_IMPORT_LIMITS.fieldLength) {
      issues.push(`Tekst rewersu może mieć maksymalnie ${CARD_IMPORT_LIMITS.fieldLength} znaków.`);
    }

    const learningProgress = isDeckBackup ? parseLearningProgress(value.learningProgress, issues) : [];
    const reviewHistory = isDeckBackup ? parseReviewHistory(value.reviewHistory, issues) : [];
    if (learningProgress.length > 2) issues.push('Fiszka może mieć najwyżej dwa wpisy postępu nauki.');
    if (new Set(learningProgress.map(({ direction }) => direction)).size !== learningProgress.length) {
      issues.push('Postęp nauki zawiera powtórzony kierunek.');
    }

    if (issues.length) {
      problems.push(invalidCard(index, issues.join(' ')));
      return;
    }

    const key = cardKey(front, back);
    cards.push({
      index,
      polish: front,
      english: back,
      front,
      back,
      learningProgress,
      reviewHistory,
    });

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
