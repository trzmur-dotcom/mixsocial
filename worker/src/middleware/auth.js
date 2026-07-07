// JWT auth middleware for Hono + D1.
import { verify } from 'hono/jwt';

// Small per-isolate cache of password_changed_at so we don't hit D1 on every
// authenticated request. TTL 30s.
const pwdCache = new Map();
const CACHE_TTL_MS = 30_000;

async function getPasswordChangedAt(db, userId) {
  const cached = pwdCache.get(userId);
  const now = Date.now();
  if (cached && now - cached.at < CACHE_TTL_MS) return cached.val;
  const row = await db.get('SELECT password_changed_at FROM users WHERE id = ?', userId);
  const val = row ? row.password_changed_at : null;
  pwdCache.set(userId, { val, at: now });
  return val;
}

export function invalidatePwdCache(userId) { pwdCache.delete(userId); }

// Returns a Hono middleware. Requires a valid Bearer JWT.
export function requireAuth() {
  return async (c, next) => {
    const authHeader = c.req.header('authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return c.json({ error: 'No token provided' }, 401);
    }
    const token = authHeader.slice(7);
    if (!token) return c.json({ error: 'No token provided' }, 401);

    let decoded;
    try {
      decoded = await verify(token, c.env.JWT_SECRET, 'HS256');
    } catch {
      return c.json({ error: 'Invalid or expired token' }, 401);
    }
    if (typeof decoded.userId !== 'number' || typeof decoded.iat !== 'number') {
      return c.json({ error: 'Invalid token payload' }, 401);
    }

    // Revoke tokens issued before the last password change.
    const db = c.get('db');
    const pwdChangedAt = await getPasswordChangedAt(db, decoded.userId);
    if (pwdChangedAt && decoded.iat < Math.floor(pwdChangedAt / 1000)) {
      return c.json({ error: 'Session expired — please sign in again' }, 401);
    }

    c.set('userId', decoded.userId);
    await next();
  };
}
