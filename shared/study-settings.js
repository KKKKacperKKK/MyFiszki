export const DEFAULT_INTERVALS = Object.freeze([0, 1440, 2880, 10080, 20160, 43200]);

export const MAX_INTERVAL_MINUTES = 525_600;

export const INTERVAL_UNIT_MINUTES = Object.freeze({
  minutes: 1,
  hours: 60,
  days: 1440,
  years: MAX_INTERVAL_MINUTES,
});

export const INTERVAL_UNITS = Object.freeze([
  Object.freeze({ value: 'minutes', label: 'min' }),
  Object.freeze({ value: 'hours', label: 'godz.' }),
  Object.freeze({ value: 'days', label: 'dni' }),
  Object.freeze({ value: 'years', label: 'rok' }),
]);

export function intervalInputForMinutes(minutes) {
  const unit = ['years', 'days', 'hours', 'minutes']
    .find((candidate) => minutes === 0
      ? candidate === 'minutes'
      : minutes % INTERVAL_UNIT_MINUTES[candidate] === 0);

  return {
    amount: String(minutes / INTERVAL_UNIT_MINUTES[unit]),
    unit,
  };
}

export function convertIntervalAmount(amount, fromUnit, toUnit) {
  if (amount === '') return '';
  const fromFactor = INTERVAL_UNIT_MINUTES[fromUnit];
  const toFactor = INTERVAL_UNIT_MINUTES[toUnit];
  const value = Number(amount);
  if (!fromFactor || !toFactor || !Number.isFinite(value)) return String(amount);
  return String((value * fromFactor) / toFactor);
}

export function minutesFromIntervalAmount(amount, unit) {
  const factor = INTERVAL_UNIT_MINUTES[unit];
  const value = Number(amount);
  if (!factor || amount === '' || !Number.isFinite(value)) return Number.NaN;

  const rawMinutes = value * factor;
  const roundedMinutes = Math.round(rawMinutes);
  const precisionTolerance = Number.EPSILON * Math.max(1, Math.abs(rawMinutes)) * 4;

  return Number.isSafeInteger(roundedMinutes)
    && Math.abs(rawMinutes - roundedMinutes) <= precisionTolerance
    ? roundedMinutes
    : Number.NaN;
}

export function formatStudyInterval(minutes) {
  if (!Number.isSafeInteger(minutes) || minutes < 0) return '';
  if (minutes === 0) return 'od razu';
  if (minutes === MAX_INTERVAL_MINUTES) return '1 rok (365 dni)';

  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remainingMinutes = minutes % 60;
  const parts = [];

  if (days) parts.push(`${days} ${days === 1 ? 'dzień' : 'dni'}`);
  if (hours) parts.push(`${hours} godz.`);
  if (remainingMinutes) parts.push(`${remainingMinutes} min`);

  return parts.join(', ');
}

export function isValidStudyIntervals(intervals) {
  return Array.isArray(intervals)
    && intervals.length === 6
    && intervals.every((minutes, index) => (
      Number.isSafeInteger(minutes)
      && minutes >= (index === 0 ? 0 : 1)
      && minutes <= MAX_INTERVAL_MINUTES
    ));
}
