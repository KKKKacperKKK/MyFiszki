import { Router } from 'express';
import { admin } from '@netlify/identity';
import { toUser } from '../serializers.js';

export function authRoutes({ db, auth, uploads, deleteIdentity = (id) => admin.deleteUser(id) }) {
  const router = Router();

  router.get('/me', auth.requireAuth, (req, res) => {
    res.json({ user: toUser(req.user) });
  });

  // Usunięcie konta razem ze wszystkimi zestawami, fiszkami i przesłanymi obrazkami.
  router.delete('/account', auth.requireAuth, async (req, res) => {
    const files = await db.transaction(async (tx) => {
      const rows = await tx.all(
        `SELECT c.image_file FROM cards c
           JOIN decks d ON d.id = c.deck_id
          WHERE d.user_id = ? AND c.image_file IS NOT NULL`,
        req.user.id,
      );
      await tx.run('DELETE FROM users WHERE id = ?', req.user.id); // kaskadowo usuwa zestawy i fiszki
      return rows.map((row) => row.image_file);
    });

    await uploads.remove(...files);
    try {
      await deleteIdentity(req.identityUser.id);
    } catch (err) {
      console.warn('Nie udało się usunąć użytkownika z Netlify Identity:', err?.message);
    }
    auth.forget(auth.readToken(req));
    res.status(204).end();
  });

  return router;
}
