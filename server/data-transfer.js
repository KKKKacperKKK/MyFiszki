import { validationError } from './errors.js';

const INSERT_BATCH_SIZE = 100;

export function parseIncludeDates(value) {
  if (value === undefined || value === 'true') return true;
  if (value === 'false') return false;
  throw validationError({ includeDates: 'Wybierz true albo false.' });
}

async function insertRows(tx, table, columns, rows, valuesForRow) {
  for (let offset = 0; offset < rows.length; offset += INSERT_BATCH_SIZE) {
    const batch = rows.slice(offset, offset + INSERT_BATCH_SIZE);
    const placeholders = batch.map(() => `(${columns.map(() => '?').join(', ')})`).join(', ');
    await tx.run(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${placeholders}`,
      ...batch.flatMap(valuesForRow),
    );
  }
}

export async function insertBackupCards(tx, { userId, deckId, cards, firstPosition, now }) {
  let insertedCount = 0;

  for (let offset = 0; offset < cards.length; offset += INSERT_BATCH_SIZE) {
    const batch = cards.slice(offset, offset + INSERT_BATCH_SIZE);
    const cardPositions = batch.map((_, index) => firstPosition + insertedCount + index);
    const placeholders = batch.map(() => '(?, ?, ?, NULL, NULL, ?, ?, ?, ?)').join(', ');
    const inserted = await tx.all(
      `INSERT INTO cards (deck_id, front, back, image_file, image_url, image_side, position, created_at, updated_at)
       VALUES ${placeholders} RETURNING id, position`,
      ...batch.flatMap((card, index) => [
        deckId,
        card.front,
        card.back,
        'both',
        cardPositions[index],
        now,
        now,
      ]),
    );
    const idsByPosition = new Map(inserted.map((row) => [row.position, row.id]));

    const progressRows = [];
    const reviewRows = [];
    batch.forEach((card, index) => {
      const cardId = idsByPosition.get(cardPositions[index]);
      for (const progress of card.learningProgress ?? []) {
        progressRows.push({ cardId, progress });
      }
      for (const review of card.reviewHistory ?? []) {
        if (review.reviewedAt) reviewRows.push({ cardId, review });
      }
    });

    await insertRows(
      tx,
      'learning_progress',
      ['user_id', 'card_id', 'direction', 'rating', 'unlocked_rating', 'next_review_at', 'updated_at'],
      progressRows,
      ({ cardId, progress }) => [
        userId,
        cardId,
        progress.direction,
        progress.rating,
        progress.unlockedRating,
        progress.nextReviewAt ?? now,
        now,
      ],
    );
    await insertRows(
      tx,
      'review_log',
      ['user_id', 'card_id', 'direction', 'rating', 'reviewed_at'],
      reviewRows,
      ({ cardId, review }) => [userId, cardId, review.direction, review.rating, review.reviewedAt],
    );

    insertedCount += batch.length;
  }

  return insertedCount;
}
