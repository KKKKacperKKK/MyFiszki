import { HttpError } from './errors.js';

const CACHE_MS = 60 * 1000;

function readToken(req) {
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
  if (bearer) return bearer[1];
  const cookie = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(req.get('cookie') || '');
  return cookie ? decodeURIComponent(cookie[1]) : null;
}

function identityOrigin(req) {
  if (process.env.IDENTITY_URL) return process.env.IDENTITY_URL.replace(/\/$/, '');
  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = req.get('x-forwarded-proto')?.split(',')[0] || (/^(localhost|127\.)/.test(host) ? 'http' : 'https');
  return `${proto}://${host}/.netlify/identity`;
}

/**
 * Uwierzytelnianie przez Netlify Identity. Token (cookie `nf_jwt` albo nagłówek Bearer)
 * jest weryfikowany w usłudze Identity, a użytkownik mapowany na wiersz w tabeli `users`.
 */
export function createAuth({
  db,
  verifyIdentity = (req, token) => fetch(`${identityOrigin(req)}/user`, {
    headers: { Authorization: `Bearer ${token}` },
  }),
}) {
  const cache = new Map(); // token → { identityUser, expires }

  async function verify(req, token) {
    const hit = cache.get(token);
    if (hit && hit.expires > Date.now()) return hit.identityUser;

    let response;
    try {
      response = await verifyIdentity(req, token);
    } catch {
      throw new HttpError(503, 'identity_unavailable', 'Usługa logowania jest chwilowo niedostępna.');
    }
    if (!response.ok) return null;
    const identityUser = await response.json();
    if (cache.size > 1000) cache.clear();
    cache.set(token, { identityUser, expires: Date.now() + CACHE_MS });
    return identityUser;
  }

  async function findOrCreateUser(identityUser) {
    const existing = await db.get('SELECT * FROM users WHERE identity_id = ?', identityUser.id);
    if (existing) return existing;
    const name = identityUser.user_metadata?.full_name || identityUser.email || 'Użytkownik';
    return db.get(
      `INSERT INTO users (username, username_key, identity_id, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (identity_id) DO UPDATE SET identity_id = excluded.identity_id RETURNING *`,
      name,
      `identity:${identityUser.id}`,
      identityUser.id,
      new Date().toISOString(),
    );
  }

  return {
    forget(token) {
      cache.delete(token);
    },
    readToken,

    /** Middleware: wymaga zalogowania przez Netlify Identity i ustawia `req.user` oraz `req.identityUser`. */
    async requireAuth(req, _res, next) {
      const token = readToken(req);
      if (!token) throw new HttpError(401, 'unauthorized', 'Zaloguj się, aby kontynuować.');
      const identityUser = await verify(req, token);
      if (!identityUser?.id) throw new HttpError(401, 'invalid_token', 'Sesja wygasła. Zaloguj się ponownie.');
      req.identityUser = identityUser;
      req.user = { ...(await findOrCreateUser(identityUser)), email: identityUser.email };
      next();
    },
  };
}
