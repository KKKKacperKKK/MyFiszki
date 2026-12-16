import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyPlan, normalizeAnswer, weekSummary } from '../client/src/lib/practice.js';

test('pisanie porównuje NFC i odstępy, uwzględnia język, diakrytykę i interpunkcję', () => {
  const pl = value => normalizeAnswer(value, 'pl-PL');
  assert.equal(pl('  Z\u0307OŁĄDŹ \n  leśny! '), pl('żołądź leśny!'));
  assert.notEqual(pl('zaba'), pl('żaba'));
  assert.notEqual(pl('tak'), pl('tak!'));
  assert.equal(normalizeAnswer('I', 'tr-TR'), 'ı');
});

test('raport obejmuje siedem dni z dzisiejszym i oddziela oceny od aktywnych dni', () => {
  const days = [200,0,1,1,0,7,0,2].map(reviews => ({ reviews }));
  assert.deepEqual(weekSummary(days), { week:days.slice(1), active:4, total:11 });
});

test('pulpit oddziela kierunki należne i późniejsze, uwzględnia godzinę i rozstrzyga remis', () => {
  const now = '2026-03-29T10:00:00Z';
  const next = '2026-03-29T11:00:00Z';
  const decks = ['Abc', 'Zet', 'Pusty'].map((name,id) => ({ id, name, cardCount:id===2?0:3 }));
  const entries = [[1,null],[0,now],[1,next],[1,next]].map(([deckId,nextReviewAt]) => ({ deckId, nextReviewAt }));
  const calendar = { today:'2026-03-29', days:[{ date:'2026-03-29', entries }] };
  const plan = dailyPlan(decks,calendar,Date.parse(now));
  assert.equal(plan.due,2);
  assert.deepEqual(plan.sorted.map(d => d.name),['Zet','Abc']);
  assert.equal(plan.later.count,2);
  const updated = dailyPlan(decks,calendar,Date.parse(next));
  assert.equal(updated.due,4);
  assert.equal(updated.later,null);
});
