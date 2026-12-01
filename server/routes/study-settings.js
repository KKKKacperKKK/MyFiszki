import { Router } from 'express';
import { validationError } from '../errors.js';
import { DEFAULT_INTERVALS, isValidStudyIntervals } from '../../shared/study-settings.js';
import { intervalsFromStudySettings, studyIntervalsForUser } from '../study-settings.js';

const COLUMNS = ['interval_1', 'interval_2', 'interval_3', 'interval_4', 'interval_5', 'interval_6'];

export function studySettingsRoutes({ db, auth }) {
  const router = Router();
  router.use(auth.requireAuth);

  router.get('/settings', async (req, res) => {
    res.json({ intervals: await studyIntervalsForUser(db, req.user.id) });
  });

  router.put('/settings', async (req, res) => {
    const intervals = req.body?.intervals;
    if (!isValidStudyIntervals(intervals)) {
      throw validationError({
        intervals: 'Podaj minuty od 1 do 525600 dla ocen 2–6 oraz od 0 do 525600 dla oceny 1.',
      });
    }

    const values = [req.user.id, ...intervals];
    const assignments = COLUMNS.map((column) => `${column} = excluded.${column}`).join(', ');
    const row = await db.get(
      `INSERT INTO study_settings (user_id, ${COLUMNS.join(', ')})
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET ${assignments}
       RETURNING ${COLUMNS.join(', ')}`,
      ...values,
    );
    res.json({ intervals: intervalsFromStudySettings(row) });
  });

  router.delete('/settings', async (req, res) => {
    await db.run('DELETE FROM study_settings WHERE user_id = ?', req.user.id);
    res.json({ intervals: [...DEFAULT_INTERVALS] });
  });

  return router;
}
