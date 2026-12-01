import { DEFAULT_INTERVALS } from '../shared/study-settings.js';

const SETTING_COLUMNS = [
  'interval_1',
  'interval_2',
  'interval_3',
  'interval_4',
  'interval_5',
  'interval_6',
];

export function intervalsFromStudySettings(row) {
  if (!row) return [...DEFAULT_INTERVALS];
  return SETTING_COLUMNS.map((column) => Number(row[column]));
}

export async function studyIntervalsForUser(db, userId) {
  const row = await db.get(
    `SELECT ${SETTING_COLUMNS.join(', ')} FROM study_settings WHERE user_id = ?`,
    userId,
  );
  return intervalsFromStudySettings(row);
}
