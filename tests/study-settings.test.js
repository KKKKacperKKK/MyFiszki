import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  convertIntervalAmount,
  DEFAULT_INTERVALS,
  formatStudyInterval,
  intervalInputForMinutes,
  isValidStudyIntervals,
  minutesFromIntervalAmount,
} from '../shared/study-settings.js';
import { intervalsFromStudySettings } from '../server/study-settings.js';

test('study intervals accept whole minutes from one minute to one year', () => {
  assert.deepEqual(DEFAULT_INTERVALS, [0, 1440, 2880, 10080, 20160, 43200]);
  assert.equal(isValidStudyIntervals([0, 1, 1, 1, 1, 1]), true);
  assert.equal(isValidStudyIntervals([0, 1, 1, 1, 1, 525600]), true);
  assert.equal(isValidStudyIntervals([0, 3, 5, 8, 15, 30]), true);
  assert.equal(isValidStudyIntervals([0, 0, 1, 1, 1, 1]), false);
  assert.equal(isValidStudyIntervals([0, 1, 2, 7, 14]), false);
  assert.equal(isValidStudyIntervals([0, -1, 2, 7, 14, 30]), false);
  assert.equal(isValidStudyIntervals([0, 1.5, 2, 7, 14, 30]), false);
  assert.equal(isValidStudyIntervals([0, 1, 2, 7, 14, Number.MAX_SAFE_INTEGER]), false);
  assert.equal(isValidStudyIntervals([0, 1, 2, 7, 14, 525601]), false);
});

test('duration inputs convert units and show a readable interval preview', () => {
  assert.deepEqual(intervalInputForMinutes(1440), { amount: '1', unit: 'days' });
  assert.equal(minutesFromIntervalAmount('2', 'hours'), 120);
  assert.equal(minutesFromIntervalAmount('1.5', 'hours'), 90);
  assert.equal(minutesFromIntervalAmount('0.01', 'hours'), Number.NaN);
  assert.equal(minutesFromIntervalAmount('1', 'years'), 525600);
  assert.equal(
    minutesFromIntervalAmount(convertIntervalAmount('40000', 'minutes', 'days'), 'days'),
    40000,
  );
  assert.equal(formatStudyInterval(0), 'od razu');
  assert.equal(formatStudyInterval(40000), '27 dni, 18 godz., 40 min');
  assert.equal(formatStudyInterval(525600), '1 rok (365 dni)');
});

test('missing settings resolve to defaults and saved database rows resolve to their intervals', () => {
  assert.deepEqual(intervalsFromStudySettings(null), DEFAULT_INTERVALS);
  assert.deepEqual(intervalsFromStudySettings({
    interval_1: 0,
    interval_2: 3,
    interval_3: 5,
    interval_4: 8,
    interval_5: 15,
    interval_6: 30,
  }), [0, 3, 5, 8, 15, 30]);
});
