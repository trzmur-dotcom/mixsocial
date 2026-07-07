import { Hono } from 'hono';
import { requireAuth } from '../middleware/auth.js';
import { validateImageBytes, bytesToDataUrl } from '../lib/images.js';

const users = new Hono();

const AVATAR_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const USERNAME_RE = /^[\p{L}\p{N}_ ]{3,30}$/u;
const MAX_AVATAR_BYTES = 700_000; // ~700KB raw → fits D1 row after base64

const parseStory = (s) => ({
  ...s,
  alcohol_types: JSON.parse(s.alcohol_types),
  ingredients:   JSON.parse(s.ingredients),
  instructions:  JSON.parse(s.instructions),
});

// ── Current user ──
users.get('/me', requireAuth(), async (c) => {
  const db = c.get('db');
  try {
    const u = await db.get('SELECT id, username, email, avatar, bio, followers_count, following_count, created_at FROM users WHERE id = ?', c.get('userId'));
    return c.json(u);
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Bar ──
users.get('/me/bar', requireAuth(), async (c) => {
  const db = c.get('db');
  try {
    const bar = await db.all('SELECT alcohol_type FROM user_bar WHERE user_id = ?', c.get('userId'));
    return c.json(bar.map(b => b.alcohol_type));
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

users.put('/me/bar', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const { alcohol_types } = await c.req.json().catch(() => ({}));
  if (!Array.isArray(alcohol_types) || alcohol_types.length > 50 ||
      !alcohol_types.every(t => typeof t === 'string' && t.length >= 1 && t.length <= 100))
    return c.json({ error: 'Invalid alcohol_types array' }, 400);
  try {
    const writes = [{ sql: 'DELETE FROM user_bar WHERE user_id = ?', args: [uid] }];
    alcohol_types.forEach(t => writes.push({ sql: 'INSERT OR IGNORE INTO user_bar (user_id, alcohol_type) VALUES (?, ?)', args: [uid, t] }));
    await db.batch(writes);
    return c.json({ success: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Preferences ──
users.get('/me/preferences', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  try {
    const saves = await db.all('SELECT s.alcohol_types FROM saved_recipes sr JOIN stories s ON sr.story_id = s.id WHERE sr.user_id = ?', uid);
    const views = await db.all('SELECT s.alcohol_types FROM story_views sv JOIN stories s ON sv.story_id = s.id WHERE sv.user_id = ?', uid);
    const scores = {};
    saves.forEach(r => JSON.parse(r.alcohol_types).forEach(t => scores[t] = (scores[t]||0)+3.5));
    views.forEach(r => JSON.parse(r.alcohol_types).forEach(t => scores[t] = (scores[t]||0)+0.5));
    const sorted = Object.entries(scores).sort((a,b)=>b[1]-a[1]).map(([key,score])=>({ key, score }));
    return c.json(sorted);
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── My recipe book ──
users.get('/me/recipes', requireAuth(), async (c) => {
  const db = c.get('db');
  try {
    const rows = await db.all(`
      SELECT s.*, u.username, u.avatar, sr.rating, sr.saved_at
      FROM saved_recipes sr JOIN stories s ON sr.story_id = s.id JOIN users u ON s.user_id = u.id
      WHERE sr.user_id = ? ORDER BY sr.saved_at DESC`, c.get('userId'));
    return c.json(rows.map(parseStory));
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Someone else's recipe book (accepted followers only) ──
users.get('/:id/recipes', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const targetId = parseInt(c.req.param('id'));
  if (!Number.isInteger(targetId) || targetId <= 0) return c.json({ error: 'Invalid user ID' }, 400);
  if (targetId !== uid) {
    const ok = await db.get("SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ? AND status='accepted'", uid, targetId);
    if (!ok) return c.json({ error: 'Follow this user to see their recipe book' }, 403);
  }
  try {
    const rows = await db.all(`
      SELECT s.*, u.username, u.avatar, sr.rating, sr.saved_at
      FROM saved_recipes sr JOIN stories s ON sr.story_id = s.id JOIN users u ON s.user_id = u.id
      WHERE sr.user_id = ? ORDER BY sr.saved_at DESC`, targetId);
    return c.json(rows.map(parseStory));
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Bar-filtered recipes ──
users.get('/me/bar/recipes', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  try {
    const barTypes = (await db.all('SELECT alcohol_type FROM user_bar WHERE user_id = ?', uid)).map(b => b.alcohol_type);
    if (barTypes.length === 0) return c.json([]);
    const rows = await db.all(`
      SELECT s.*, u.username, u.avatar, sr.rating, sr.saved_at
      FROM saved_recipes sr JOIN stories s ON sr.story_id = s.id JOIN users u ON s.user_id = u.id
      WHERE sr.user_id = ?`, uid);
    const filtered = rows.filter(r => JSON.parse(r.alcohol_types).some(t => barTypes.includes(t)));
    return c.json(filtered.map(parseStory));
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Search users ──
users.get('/search', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const q = c.req.query('q');
  if (!q || typeof q !== 'string') return c.json([]);
  const clean = q.trim().slice(0, 30);
  if (clean.length < 1) return c.json([]);
  const escaped = clean.replace(/[%_\\]/g, '\\$&');
  try {
    const rows = await db.all(`
      SELECT u.id, u.username, u.avatar, u.bio, u.followers_count, u.following_count,
        CASE WHEN f.status='accepted' THEN 1 ELSE 0 END as is_following,
        CASE WHEN f.status='pending'  THEN 1 ELSE 0 END as follow_pending
      FROM users u
      LEFT JOIN follows f ON f.follower_id = ? AND f.following_id = u.id
      WHERE u.username LIKE ? ESCAPE '\\' AND u.id != ?
      ORDER BY u.followers_count DESC LIMIT 20`,
      uid, `%${escaped}%`, uid);
    return c.json(rows);
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Follow requests targeting me ──
users.get('/me/follow-requests', requireAuth(), async (c) => {
  const db = c.get('db');
  try {
    const rows = await db.all(`
      SELECT u.id, u.username, u.avatar, u.bio, f.created_at
      FROM follows f JOIN users u ON f.follower_id = u.id
      WHERE f.following_id = ? AND f.status='pending'
      ORDER BY f.created_at DESC LIMIT 100`, c.get('userId'));
    return c.json(rows);
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Public profile ──
users.get('/:id', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const targetId = parseInt(c.req.param('id'));
  if (!Number.isInteger(targetId) || targetId <= 0) return c.json({ error: 'Invalid user ID' }, 400);
  try {
    const u = await db.get('SELECT id, username, avatar, bio, followers_count, following_count, created_at FROM users WHERE id = ?', targetId);
    if (!u) return c.json({ error: 'User not found' }, 404);
    const fr = await db.get('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?', uid, targetId);
    const status = fr ? fr.status : 'none';
    const sc = await db.get('SELECT COUNT(*) as c FROM stories WHERE user_id = ?', targetId);
    return c.json({ ...u, stories_count: sc.c, follow_status: status, is_following: status === 'accepted', follow_pending: status === 'pending' });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Follow (request) ──
users.post('/:id/follow', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const targetId = parseInt(c.req.param('id'));
  if (!Number.isInteger(targetId) || targetId <= 0) return c.json({ error: 'Invalid user ID' }, 400);
  if (targetId === uid) return c.json({ error: 'Cannot follow yourself' }, 400);
  try {
    const existing = await db.get('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?', uid, targetId);
    if (existing) return c.json({ success: true, status: existing.status });
    const target = await db.get('SELECT COALESCE(is_demo,0) as is_demo FROM users WHERE id = ?', targetId);
    if (!target) return c.json({ error: 'User not found' }, 404);
    const initial = target.is_demo ? 'accepted' : 'pending';
    const writes = [{ sql: 'INSERT OR IGNORE INTO follows (follower_id, following_id, status) VALUES (?, ?, ?)', args: [uid, targetId, initial] }];
    if (initial === 'accepted') {
      writes.push({ sql: 'UPDATE users SET followers_count = followers_count + 1 WHERE id = ?', args: [targetId] });
      writes.push({ sql: 'UPDATE users SET following_count = following_count + 1 WHERE id = ?', args: [uid] });
    }
    writes.push({ sql: 'INSERT OR IGNORE INTO notifications (user_id, actor_id, type) VALUES (?, ?, ?)', args: [targetId, uid, initial === 'accepted' ? 'follow' : 'follow_request'] });
    await db.batch(writes);
    return c.json({ success: true, status: initial });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Accept incoming request ──
users.post('/:id/follow/accept', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const followerId = parseInt(c.req.param('id'));
  if (!Number.isInteger(followerId) || followerId <= 0) return c.json({ error: 'Invalid user ID' }, 400);
  try {
    const row = await db.get('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?', followerId, uid);
    if (!row) return c.json({ error: 'No pending request' }, 404);
    if (row.status === 'accepted') return c.json({ success: true, accepted: false });
    await db.batch([
      { sql: "UPDATE follows SET status='accepted' WHERE follower_id = ? AND following_id = ?", args: [followerId, uid] },
      { sql: 'UPDATE users SET followers_count = followers_count + 1 WHERE id = ?', args: [uid] },
      { sql: 'UPDATE users SET following_count = following_count + 1 WHERE id = ?', args: [followerId] },
      { sql: 'INSERT OR IGNORE INTO notifications (user_id, actor_id, type) VALUES (?, ?, ?)', args: [followerId, uid, 'follow_accepted'] },
      { sql: "DELETE FROM notifications WHERE user_id = ? AND actor_id = ? AND type='follow_request'", args: [uid, followerId] },
    ]);
    return c.json({ success: true, accepted: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Reject incoming request ──
users.post('/:id/follow/reject', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const followerId = parseInt(c.req.param('id'));
  if (!Number.isInteger(followerId) || followerId <= 0) return c.json({ error: 'Invalid user ID' }, 400);
  try {
    await db.batch([
      { sql: "DELETE FROM follows WHERE follower_id = ? AND following_id = ? AND status='pending'", args: [followerId, uid] },
      { sql: "DELETE FROM notifications WHERE user_id = ? AND actor_id = ? AND type='follow_request'", args: [uid, followerId] },
    ]);
    return c.json({ success: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Unfollow / cancel ──
users.delete('/:id/follow', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const targetId = parseInt(c.req.param('id'));
  if (!Number.isInteger(targetId) || targetId <= 0) return c.json({ error: 'Invalid user ID' }, 400);
  try {
    const row = await db.get('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?', uid, targetId);
    if (row) {
      const writes = [{ sql: 'DELETE FROM follows WHERE follower_id = ? AND following_id = ?', args: [uid, targetId] }];
      if (row.status === 'accepted') {
        writes.push({ sql: 'UPDATE users SET followers_count = MAX(0, followers_count - 1) WHERE id = ?', args: [targetId] });
        writes.push({ sql: 'UPDATE users SET following_count = MAX(0, following_count - 1) WHERE id = ?', args: [uid] });
      }
      writes.push({ sql: "DELETE FROM notifications WHERE user_id = ? AND actor_id = ? AND type IN ('follow','follow_request','follow_accepted')", args: [targetId, uid] });
      writes.push({ sql: "DELETE FROM notifications WHERE user_id = ? AND actor_id = ? AND type IN ('follow','follow_request','follow_accepted')", args: [uid, targetId] });
      await db.batch(writes);
    }
    return c.json({ success: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Custom alcohols ──
users.get('/me/custom-alcohols', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  try {
    const custom = await db.all('SELECT * FROM user_custom_alcohols WHERE user_id = ? ORDER BY created_at ASC', uid);
    const hidden = (await db.all('SELECT alcohol_key FROM user_hidden_alcohols WHERE user_id = ?', uid)).map(r => r.alcohol_key);
    return c.json({ custom, hidden });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

users.post('/me/custom-alcohols', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const { label, emoji, color } = await c.req.json().catch(() => ({}));
  if (!label || !String(label).trim() || String(label).trim().length > 50) return c.json({ error: 'Label required (max 50 chars)' }, 400);
  if (emoji && (typeof emoji !== 'string' || emoji.length > 8)) return c.json({ error: 'Invalid emoji' }, 400);
  if (color && !HEX_COLOR_RE.test(color)) return c.json({ error: 'Color must be a valid hex code (#rrggbb)' }, 400);
  try {
    const cnt = await db.get('SELECT COUNT(*) as c FROM user_custom_alcohols WHERE user_id = ?', uid);
    if (cnt.c >= 20) return c.json({ error: 'Maximum 20 custom alcohols allowed' }, 400);
    const key = `custom_${uid}_${crypto.randomUUID().slice(0, 12)}`;
    await db.run('INSERT INTO user_custom_alcohols (user_id, key, label, emoji, color) VALUES (?, ?, ?, ?, ?)', uid, key, String(label).trim(), emoji || '🍸', color || '#8b5cf6');
    return c.json({ key, label: String(label).trim(), emoji: emoji || '🍸', color: color || '#8b5cf6' });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

users.delete('/me/custom-alcohols/:key', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const key = c.req.param('key');
  if (!key || key.length > 100) return c.json({ error: 'Invalid key' }, 400);
  try {
    const isCustom = await db.get('SELECT 1 FROM user_custom_alcohols WHERE user_id = ? AND key = ?', uid, key);
    if (isCustom) await db.run('DELETE FROM user_custom_alcohols WHERE user_id = ? AND key = ?', uid, key);
    else await db.run('INSERT OR IGNORE INTO user_hidden_alcohols (user_id, alcohol_key) VALUES (?, ?)', uid, key);
    return c.json({ success: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Avatar upload ──
users.put('/me/avatar', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const body = await c.req.parseBody();
  const file = body.avatar;
  if (!file || typeof file !== 'object' || !file.arrayBuffer) return c.json({ error: 'No file uploaded' }, 400);
  if (!AVATAR_MIME.includes(file.type)) return c.json({ error: 'Only JPEG, PNG or WebP images are allowed' }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > MAX_AVATAR_BYTES) return c.json({ error: 'Avatar too large. Please use a photo under ~700 KB.' }, 400);
  if (!validateImageBytes(bytes, file.type)) return c.json({ error: 'Invalid image file. Only real JPEG, PNG or WebP files are accepted.' }, 400);
  try {
    const avatarUrl = bytesToDataUrl(bytes, file.type);
    await db.run('UPDATE users SET avatar = ? WHERE id = ?', avatarUrl, uid);
    return c.json({ avatar: avatarUrl });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Update profile ──
users.put('/me/profile', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const { bio, username } = await c.req.json().catch(() => ({}));
  if (username !== undefined) {
    if (typeof username !== 'string' || !USERNAME_RE.test(username)) return c.json({ error: 'Username must be 3–30 characters' }, 400);
  }
  if (bio !== undefined) {
    if (typeof bio !== 'string' || bio.length > 500) return c.json({ error: 'Bio must be a string (max 500 chars)' }, 400);
  }
  try {
    const current = await db.get('SELECT username, bio FROM users WHERE id = ?', uid);
    if (!current) return c.json({ error: 'User not found' }, 404);
    const newUsername = username !== undefined ? username.trim() : current.username;
    const newBio = bio !== undefined ? bio.trim() : (current.bio || '');
    if (!newUsername) return c.json({ error: 'Username cannot be empty' }, 400);
    await db.run('UPDATE users SET bio = ?, username = ? WHERE id = ?', newBio, newUsername, uid);
    const u = await db.get('SELECT id, username, email, avatar, bio, followers_count, following_count FROM users WHERE id = ?', uid);
    return c.json(u);
  } catch (err) {
    if (err.message && err.message.includes('UNIQUE')) return c.json({ error: 'Username already taken' }, 400);
    return c.json({ error: 'Request failed' }, 500);
  }
});

export default users;
