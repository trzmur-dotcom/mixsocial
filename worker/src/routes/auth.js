import { Hono } from 'hono';
import { sign } from 'hono/jwt';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { invalidatePwdCache } from '../middleware/auth.js';

const auth = new Hono();

const USERNAME_RE = /^[\p{L}\p{N}_ ]{3,30}$/u;
const EMAIL_RE    = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const THIRTY_DAYS = 30 * 24 * 60 * 60;

function makeToken(userId, secret) {
  const now = Math.floor(Date.now() / 1000);
  return sign({ userId, iat: now, exp: now + THIRTY_DAYS }, secret, 'HS256');
}

auth.get('/health', (c) => c.json({ status: 'ok' }));

auth.post('/register', async (c) => {
  const db = c.get('db');
  const { username, email, password } = await c.req.json().catch(() => ({}));

  if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string')
    return c.json({ error: 'All fields must be strings' }, 400);
  if (!username || !email || !password)
    return c.json({ error: 'All fields required' }, 400);
  if (!USERNAME_RE.test(username)) {
    const t = username.trim();
    if (t.length < 3 || t.length > 30) return c.json({ error: 'Username must be 3–30 characters' }, 400);
    if (/[@.]/.test(t)) return c.json({ error: 'Username cannot contain @ or dots — that looks like an email. Use letters/numbers only.' }, 400);
    return c.json({ error: 'Username may only contain letters, numbers, spaces or underscore' }, 400);
  }
  if (!EMAIL_RE.test(email) || email.length > 254)
    return c.json({ error: 'Invalid email address' }, 400);
  if (password.length < 8 || password.length > 128)
    return c.json({ error: 'Password must be 8–128 characters' }, 400);

  try {
    const hash = await hashPassword(password);
    const res = await db.run(
      'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)',
      username.trim(), email.toLowerCase().trim(), hash
    );
    const user = await db.get(
      'SELECT id, username, email, avatar, bio, followers_count, following_count FROM users WHERE id = ?',
      res.lastInsertRowid
    );
    const token = await makeToken(user.id, c.env.JWT_SECRET);
    return c.json({ token, user }, 201);
  } catch (err) {
    if (err.message && err.message.includes('UNIQUE'))
      return c.json({ error: 'Username or email already taken' }, 400);
    return c.json({ error: 'Registration failed' }, 500);
  }
});

auth.post('/login', async (c) => {
  const db = c.get('db');
  const { email, password } = await c.req.json().catch(() => ({}));

  if (typeof email !== 'string' || typeof password !== 'string')
    return c.json({ error: 'Email and password must be strings' }, 400);
  if (!email || !password)
    return c.json({ error: 'Email and password required' }, 400);
  if (email.length > 254 || password.length > 128)
    return c.json({ error: 'Invalid email or password' }, 401);

  try {
    const user = await db.get(
      'SELECT id, username, email, avatar, bio, followers_count, following_count, is_demo, created_at, password_hash FROM users WHERE email = ?',
      email.toLowerCase().trim()
    );
    const valid = user ? await verifyPassword(password, user.password_hash) : false;
    if (!user || !valid) return c.json({ error: 'Invalid email or password' }, 401);

    const token = await makeToken(user.id, c.env.JWT_SECRET);
    const { password_hash, ...safe } = user;
    return c.json({ token, user: safe });
  } catch {
    return c.json({ error: 'Login failed' }, 500);
  }
});

const RESET_TTL_MS = 30 * 60 * 1000;

auth.post('/forgot-password', async (c) => {
  const db = c.get('db');
  const { email } = await c.req.json().catch(() => ({}));
  if (typeof email !== 'string' || email.length > 254 || !EMAIL_RE.test(email))
    return c.json({ error: 'Invalid email address' }, 400);
  try {
    const user = await db.get('SELECT id FROM users WHERE email = ?', email.toLowerCase().trim());
    // Constant-shape response — never leak whether the email exists.
    const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
    if (user) {
      const expiresAt = Date.now() + RESET_TTL_MS;
      await db.run('DELETE FROM password_reset_tokens WHERE user_id = ?', user.id);
      await db.run('INSERT INTO password_reset_tokens (token, user_id, expires_at) VALUES (?, ?, ?)', token, user.id, expiresAt);
      await db.run('DELETE FROM password_reset_tokens WHERE expires_at < ?', Date.now());
    }
    return c.json({ ok: true, token, expiresInMinutes: 30 });
  } catch {
    return c.json({ error: 'Request failed' }, 500);
  }
});

auth.post('/reset-password', async (c) => {
  const db = c.get('db');
  const { token, password } = await c.req.json().catch(() => ({}));
  if (typeof token !== 'string' || token.length < 32 || token.length > 128)
    return c.json({ error: 'Invalid reset link' }, 400);
  if (typeof password !== 'string' || password.length < 8 || password.length > 128)
    return c.json({ error: 'Password must be 8–128 characters' }, 400);
  try {
    const row = await db.get('SELECT user_id, expires_at FROM password_reset_tokens WHERE token = ?', token);
    if (!row) return c.json({ error: 'Reset link is invalid or has been used' }, 400);
    if (row.expires_at < Date.now()) {
      await db.run('DELETE FROM password_reset_tokens WHERE token = ?', token);
      return c.json({ error: 'Reset link has expired. Please request a new one.' }, 400);
    }
    const hash = await hashPassword(password);
    const now = Date.now();
    await db.batch([
      { sql: 'UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?', args: [hash, now, row.user_id] },
      { sql: 'DELETE FROM password_reset_tokens WHERE token = ?', args: [token] },
    ]);
    invalidatePwdCache(row.user_id);
    return c.json({ ok: true });
  } catch {
    return c.json({ error: 'Request failed' }, 500);
  }
});

export default auth;
