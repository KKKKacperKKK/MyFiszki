import assert from 'node:assert/strict';
import test from 'node:test';
import { filterCards } from '../client/src/lib/utils.js';

const cards = [
  { id: 1, front: 'House', back: 'Dom' },
  { id: 2, front: 'kot', back: 'Cat' },
  { id: 3, front: 'Bird', back: 'Ptak' },
];

test('searches both card sides without case sensitivity', () => {
  assert.deepEqual(filterCards(cards, 'HOUSE'), [cards[0]]);
  assert.deepEqual(filterCards(cards, 'dOm'), [cards[0]]);
  assert.deepEqual(filterCards(cards, 'cAT'), [cards[1]]);
});

test('an empty or whitespace-only search returns every card', () => {
  assert.deepEqual(filterCards(cards, ''), cards);
  assert.deepEqual(filterCards(cards, '  '), cards);
});
