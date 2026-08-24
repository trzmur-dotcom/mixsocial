import { Hono } from 'hono';
import { sign } from 'hono/jwt';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { invalidatePwdCache } from '../middleware/auth.js';
import { verifyGoogleIdToken } from '../lib/googleAuth.js';

const auth = new Hono();

const USERNAME_RE = /^[\p{L}\p{N}_ ]{3,30}$/u;
const EMAIL_RE    = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const THIRTY_DAYS = 30 * 24 * 60 * 60;

function makeToken(userId, secret) {
  const now = Math.floor(Date.now() / 1000);
  return sign({ userId, iat: now, exp: now + THIRTY_DAYS }, secret, 'HS256');
}

auth.get('/health', (c) => c.json({ status: 'ok' }));

auth.get('/google/config', (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID || '';
  return c.json({ enabled: Boolean(clientId), clientId });
});

function cleanUsername(name, email) {
  const fallback = email.split('@')[0] || 'MixSocial User';
  const cleaned = (name || fallback).normalize('NFKC').replace(/[^\p{L}\p{N}_ ]/gu, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned.length >= 3 ? cleaned : 'MixSocial User').slice(0, 30);
}

async function uniqueUsername(db, name, email) {
  const base = cleanUsername(name, email);
  for (let i = 0; i < 100; i += 1) {
    const suffix = i ? `_${i + 1}` : '';
    const candidate = `${base.slice(0, 30 - suffix.length)}${suffix}`;
    if (!await db.get('SELECT id FROM users WHERE username = ?', candidate)) return candidate;
  }
  return `mixsocial_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

async function ensureGoogleAuthSchema(db) {
  const columns = await db.all('PRAGMA table_info(users)');
  if (!columns.some((column) => column.name === 'google_sub')) {
    try { await db.run('ALTER TABLE users ADD COLUMN google_sub TEXT DEFAULT NULL'); }
    catch (err) { if (!/duplicate column/i.test(err.message || '')) throw err; }
  }
  await db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub)');
}

auth.post('/google', async (c) => {
  if (!c.env.GOOGLE_CLIENT_ID) return c.json({ error: 'Google sign-in is not configured' }, 503);
  const db = c.get('db');
  try {
    const { credential } = await c.req.json().catch(() => ({}));
    const googleUser = await verifyGoogleIdToken(credential, c.env.GOOGLE_CLIENT_ID);
    await ensureGoogleAuthSchema(db);
    let user = await db.get(
      'SELECT id, username, email, avatar, bio, followers_count, following_count, google_sub FROM users WHERE google_sub = ?', googleUser.sub
    );
    if (!user) {
      user = await db.get(
        'SELECT id, username, email, avatar, bio, followers_count, following_count, google_sub FROM users WHERE email = ?', googleUser.email
      );
      if (user?.google_sub && user.google_sub !== googleUser.sub) return c.json({ error: 'This email is already linked to another Google account' }, 409);
      if (user) {
        await db.run(`
          UPDATE users SET google_sub = ?, avatar = CASE WHEN avatar IS NULL OR avatar = '' THEN ? ELSE avatar END WHERE id = ?
        `, googleUser.sub, googleUser.picture, user.id);
      } else {
        const username = await uniqueUsername(db, googleUser.name, googleUser.email);
        const unusablePassword = await hashPassword(crypto.randomUUID() + crypto.randomUUID());
        const result = await db.run(`
          INSERT INTO users (username, email, password_hash, avatar, google_sub) VALUES (?, ?, ?, ?, ?)
        `, username, googleUser.email, unusablePassword, googleUser.picture, googleUser.sub);
        user = { id: result.lastInsertRowid };
      }
    }

    const safeUser = await db.get(`
      SELECT id, username, email, avatar, bio, followers_count, following_count, is_demo, created_at FROM users WHERE id = ?
    `, user.id);
    const token = await makeToken(safeUser.id, c.env.JWT_SECRET);
    return c.json({ token, user: safeUser });
  } catch (err) {
    console.warn('[google-auth]', err.message);
    return c.json({ error: 'Google sign-in failed. Please try again.' }, 401);
  }
});

auth.post('/register', async (c) => {
  if (c.env.ENABLE_PASSWORD_AUTH !== 'true') {
    return c.json({ error: 'Password sign-in is no longer available. Continue with Google.' }, 410);
  }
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
  if (c.env.ENABLE_PASSWORD_AUTH !== 'true') {
    return c.json({ error: 'Password sign-in is no longer available. Continue with Google.' }, 410);
  }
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
  if (c.env.ENABLE_PASSWORD_AUTH !== 'true') {
    return c.json({ error: 'Password sign-in is no longer available. Continue with Google.' }, 410);
  }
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
  if (c.env.ENABLE_PASSWORD_AUTH !== 'true') {
    return c.json({ error: 'Password sign-in is no longer available. Continue with Google.' }, 410);
  }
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
