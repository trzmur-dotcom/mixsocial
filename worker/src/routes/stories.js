import { Hono } from 'hono';
import { requireAuth } from '../middleware/auth.js';
import { validateImageBytes, bytesToDataUrl } from '../lib/images.js';

const stories = new Hono();

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const VALID_DIFFICULTY = ['easy', 'medium', 'hard'];
const MAX_IMAGE_BYTES = 1_400_000; // ~1.4MB raw → fits D1's 2MB row limit as base64

const parseStory = (s) => ({
  ...s,
  alcohol_types: JSON.parse(s.alcohol_types),
  ingredients:   JSON.parse(s.ingredients),
  instructions:  JSON.parse(s.instructions),
});

// ── Stories bar: active stories (last 48h) from me + accepted-follows ──
stories.get('/grouped', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  try {
    const rows = await db.all(`
      SELECT s.*, u.username, u.avatar, COALESCE(u.is_demo,0) as is_demo,
        CASE WHEN sv.user_id IS NOT NULL THEN 1 ELSE 0 END as viewed
      FROM stories s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN story_views sv ON sv.story_id = s.id AND sv.user_id = ?
      WHERE s.deleted_at IS NULL
        AND s.created_at > datetime('now','-2 days')
        AND s.expires_at > datetime('now')
        AND ( s.user_id = ?
              OR s.user_id IN (SELECT following_id FROM follows WHERE follower_id = ? AND status='accepted') )
      ORDER BY s.created_at DESC
    `, uid, uid, uid);

    const grouped = {};
    rows.forEach(s => {
      if (!grouped[s.user_id]) grouped[s.user_id] = {
        user_id: s.user_id, username: s.username, avatar: s.avatar,
        is_demo: !!s.is_demo, stories: [], has_unviewed: false,
      };
      grouped[s.user_id].stories.push(parseStory(s));
      if (!s.viewed) grouped[s.user_id].has_unviewed = true;
    });
    const list = Object.values(grouped).sort((a, b) => {
      if (a.user_id === uid) return -1;
      if (b.user_id === uid) return 1;
      if (a.has_unviewed !== b.has_unviewed) return a.has_unviewed ? -1 : 1;
      if (a.is_demo !== b.is_demo) return a.is_demo ? 1 : -1;
      return 0;
    });
    return c.json(list);
  } catch (e) { return c.json({ error: 'Failed to load stories' }, 500); }
});

// ── Home feed: me + accepted-follows only ──
stories.get('/feed', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  try {
    const rows = await db.all(`
      SELECT s.*, u.username, u.avatar,
        CASE WHEN sv.user_id IS NOT NULL THEN 1 ELSE 0 END as viewed,
        CASE WHEN sr.user_id IS NOT NULL THEN 1 ELSE 0 END as saved,
        CASE WHEN sl.user_id IS NOT NULL THEN 1 ELSE 0 END as liked,
        sr.rating
      FROM stories s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN story_views   sv ON sv.story_id = s.id AND sv.user_id = ?
      LEFT JOIN saved_recipes sr ON sr.story_id = s.id AND sr.user_id = ?
      LEFT JOIN story_likes   sl ON sl.story_id = s.id AND sl.user_id = ?
      WHERE s.deleted_at IS NULL AND s.expires_at > datetime('now')
        AND ( s.user_id = ?
              OR s.user_id IN (SELECT following_id FROM follows WHERE follower_id = ? AND status='accepted') )
      ORDER BY s.created_at DESC
      LIMIT 50
    `, uid, uid, uid, uid, uid);
    return c.json(rows.map(parseStory));
  } catch { return c.json({ error: 'Failed to load feed' }, 500); }
});

// ── Explore: everyone. Optional ?filter=type, paginated. ──
stories.get('/explore', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  try {
    const offset = Math.max(0, parseInt(c.req.query('offset')) || 0);
    const limit = Math.min(60, Math.max(1, parseInt(c.req.query('limit')) || 30));
    const filter = (c.req.query('filter') || '').trim().slice(0, 30);

    if (filter) {
      const rows = await db.all(`
        SELECT s.*, u.username, u.avatar,
          CASE WHEN sr.user_id IS NOT NULL THEN 1 ELSE 0 END as saved, sr.rating
        FROM stories s
        JOIN users u ON s.user_id = u.id
        LEFT JOIN saved_recipes sr ON sr.story_id = s.id AND sr.user_id = ?
        WHERE s.deleted_at IS NULL AND s.expires_at > datetime('now')
          AND s.alcohol_types LIKE ?
        ORDER BY COALESCE(u.is_demo,0) ASC, s.saves_count DESC, s.created_at DESC
        LIMIT ? OFFSET ?
      `, uid, `%"${filter}"%`, limit, offset);
      return c.json(rows.map(parseStory));
    }

    const saves = await db.all('SELECT s.alcohol_types FROM saved_recipes sr JOIN stories s ON sr.story_id = s.id WHERE sr.user_id = ?', uid);
    const views = await db.all('SELECT s.alcohol_types FROM story_views sv JOIN stories s ON sv.story_id = s.id WHERE sv.user_id = ?', uid);
    const scores = {};
    saves.forEach(r => JSON.parse(r.alcohol_types).forEach(t => scores[t] = (scores[t]||0)+3.5));
    views.forEach(r => JSON.parse(r.alcohol_types).forEach(t => scores[t] = (scores[t]||0)+0.5));
    const topTypes = Object.entries(scores).sort((a,b)=>b[1]-a[1]).slice(0,3).map(e=>e[0]);

    const pool = (await db.all(`
      SELECT s.*, u.username, u.avatar, COALESCE(u.is_demo,0) as is_demo,
        CASE WHEN sr.user_id IS NOT NULL THEN 1 ELSE 0 END as saved, sr.rating
      FROM stories s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN saved_recipes sr ON sr.story_id = s.id AND sr.user_id = ?
      WHERE s.deleted_at IS NULL AND s.expires_at > datetime('now')
      ORDER BY COALESCE(u.is_demo,0) ASC, (s.id * 2654435761 + ?) % 100000, s.id
    `, uid, uid)).map(parseStory);

    if (!topTypes.length) return c.json(pool.slice(offset, offset + limit));
    const preferred = pool.filter(s => s.alcohol_types.some(t => topTypes.includes(t)));
    const discovery = pool.filter(s => !s.alcohol_types.some(t => topTypes.includes(t)));
    const result = []; let pi = 0, di = 0;
    while (pi < preferred.length || di < discovery.length) {
      for (let i = 0; i < 3 && pi < preferred.length; i++) result.push({ ...preferred[pi++], _pref: true });
      if (di < discovery.length) result.push({ ...discovery[di++], _discover: true });
    }
    return c.json(result.slice(offset, offset + limit));
  } catch { return c.json({ error: 'Failed to load explore' }, 500); }
});

// ── Create story ──
stories.post('/', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const body = await c.req.parseBody();
  const { cocktail_name, description, alcohol_types, ingredients, instructions, food_pairing, difficulty, prep_time } = body;

  if (!cocktail_name || !String(cocktail_name).trim()) return c.json({ error: 'Cocktail name required' }, 400);
  if (String(cocktail_name).length > 200) return c.json({ error: 'Cocktail name too long (max 200)' }, 400);
  if (description && String(description).length > 2000) return c.json({ error: 'Description too long (max 2000)' }, 400);
  if (food_pairing && String(food_pairing).length > 500) return c.json({ error: 'Food pairing too long (max 500)' }, 400);

  const validDiff = VALID_DIFFICULTY.includes(difficulty) ? difficulty : 'medium';
  const prepTime = Math.min(Math.max(parseInt(prep_time) || 5, 1), 180);

  let pt, pi, pin;
  try {
    pt = typeof alcohol_types === 'string' ? JSON.parse(alcohol_types) : alcohol_types;
    pi = typeof ingredients === 'string' ? JSON.parse(ingredients) : ingredients;
    pin = typeof instructions === 'string' ? JSON.parse(instructions) : instructions;
    if (!Array.isArray(pt) || pt.length === 0 || pt.length > 10) throw 0;
    if (!Array.isArray(pi) || pi.length === 0 || pi.length > 50) throw 0;
    if (!Array.isArray(pin) || pin.length === 0 || pin.length > 30) throw 0;
    if (!pt.every(t => typeof t === 'string' && t.length >= 1 && t.length <= 50)) throw 0;
    if (!pi.every(x => x && typeof x === 'object' && !Array.isArray(x)
      && typeof x.name === 'string' && x.name.trim().length >= 1 && x.name.length <= 200
      && typeof x.amount === 'string' && x.amount.trim().length >= 1 && x.amount.length <= 50
      && typeof x.unit === 'string' && x.unit.length <= 50)) throw 0;
    if (!pin.every(s => typeof s === 'string' && s.trim().length >= 1 && s.length <= 1000)) throw 0;
  } catch { return c.json({ error: 'Invalid recipe fields' }, 400); }

  // Image (optional)
  let imageUrl = null;
  const file = body.image;
  if (file && typeof file === 'object' && file.arrayBuffer) {
    if (!ALLOWED_MIME.includes(file.type)) return c.json({ error: 'Only JPEG, PNG, WebP and GIF images are allowed' }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES)
      return c.json({ error: 'Image too large. Please use a photo under ~1.4 MB (the app compresses automatically).' }, 400);
    if (!validateImageBytes(bytes, file.type))
      return c.json({ error: 'Invalid image file. Only real JPEG, PNG, WebP or GIF files are accepted.' }, 400);
    imageUrl = bytesToDataUrl(bytes, file.type);
  }

  try {
    const res = await db.run(`
      INSERT INTO stories (user_id, image_url, cocktail_name, description, alcohol_types, ingredients, instructions, food_pairing, difficulty, prep_time)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      uid, imageUrl, String(cocktail_name).trim(), (description ? String(description).trim() : ''),
      JSON.stringify(pt), JSON.stringify(pi), JSON.stringify(pin),
      (food_pairing ? String(food_pairing).trim() : ''), validDiff, prepTime
    );
    const story = await db.get('SELECT s.*, u.username, u.avatar FROM stories s JOIN users u ON s.user_id = u.id WHERE s.id = ?', res.lastInsertRowid);
    return c.json(parseStory(story));
  } catch { return c.json({ error: 'Failed to create story' }, 500); }
});

// ── Like ──
stories.post('/:id/like', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const storyId = parseInt(c.req.param('id'));
  if (!Number.isInteger(storyId) || storyId <= 0) return c.json({ error: 'Invalid story ID' }, 400);
  try {
    const story = await db.get("SELECT id, user_id, cocktail_name FROM stories WHERE id = ? AND expires_at > datetime('now')", storyId);
    if (!story) return c.json({ error: 'Story not found' }, 404);
    const already = await db.get('SELECT 1 FROM story_likes WHERE user_id = ? AND story_id = ?', uid, storyId);
    if (!already) {
      const writes = [
        { sql: 'INSERT OR IGNORE INTO story_likes (user_id, story_id) VALUES (?, ?)', args: [uid, storyId] },
        { sql: 'UPDATE stories SET likes_count = likes_count + 1 WHERE id = ?', args: [storyId] },
      ];
      if (story.user_id !== uid)
        writes.push({ sql: 'INSERT OR IGNORE INTO notifications (user_id, actor_id, type, story_id, story_name) VALUES (?,?,?,?,?)', args: [story.user_id, uid, 'like', storyId, story.cocktail_name] });
      await db.batch(writes);
    }
    return c.json({ success: true, liked: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

stories.delete('/:id/like', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const storyId = parseInt(c.req.param('id'));
  if (!Number.isInteger(storyId) || storyId <= 0) return c.json({ error: 'Invalid story ID' }, 400);
  try {
    const existing = await db.get('SELECT 1 FROM story_likes WHERE user_id = ? AND story_id = ?', uid, storyId);
    if (existing) {
      await db.batch([
        { sql: 'DELETE FROM story_likes WHERE user_id = ? AND story_id = ?', args: [uid, storyId] },
        { sql: 'UPDATE stories SET likes_count = MAX(0, likes_count - 1) WHERE id = ?', args: [storyId] },
      ]);
    }
    return c.json({ success: true, liked: false });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Viewers (owner only) ──
stories.get('/:id/viewers', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const storyId = parseInt(c.req.param('id'));
  if (!Number.isInteger(storyId) || storyId <= 0) return c.json({ error: 'Invalid story ID' }, 400);
  try {
    const story = await db.get('SELECT user_id FROM stories WHERE id = ?', storyId);
    if (!story) return c.json({ error: 'Story not found' }, 404);
    if (story.user_id !== uid) return c.json({ error: 'Not authorized' }, 403);
    const viewers = await db.all(`
      SELECT u.id, u.username, u.avatar, u.bio, sv.viewed_at
      FROM story_views sv JOIN users u ON sv.user_id = u.id
      WHERE sv.story_id = ? AND sv.user_id != ?
      ORDER BY sv.viewed_at DESC LIMIT 500`, storyId, uid);
    return c.json(viewers);
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Mark viewed ──
stories.post('/:id/view', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const storyId = parseInt(c.req.param('id'));
  if (!Number.isInteger(storyId) || storyId <= 0) return c.json({ error: 'Invalid story ID' }, 400);
  try {
    const story = await db.get("SELECT id, user_id FROM stories WHERE id = ? AND expires_at > datetime('now')", storyId);
    if (!story) return c.json({ error: 'Story not found or expired' }, 404);
    if (story.user_id === uid) return c.json({ success: true });
    const already = await db.get('SELECT 1 FROM story_views WHERE user_id = ? AND story_id = ?', uid, storyId);
    if (!already) {
      await db.batch([
        { sql: 'INSERT OR IGNORE INTO story_views (user_id, story_id) VALUES (?, ?)', args: [uid, storyId] },
        { sql: 'UPDATE stories SET views_count = views_count + 1 WHERE id = ?', args: [storyId] },
      ]);
    }
    return c.json({ success: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Save ──
stories.post('/:id/save', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const storyId = parseInt(c.req.param('id'));
  if (!Number.isInteger(storyId) || storyId <= 0) return c.json({ error: 'Invalid story ID' }, 400);
  const { rating } = await c.req.json().catch(() => ({}));
  if (rating !== undefined && rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 10))
    return c.json({ error: 'Rating must be integer 1–10' }, 400);
  try {
    const story = await db.get("SELECT id, user_id, cocktail_name FROM stories WHERE id = ? AND expires_at > datetime('now')", storyId);
    if (!story) return c.json({ error: 'Story not found' }, 404);
    const existing = await db.get('SELECT 1 FROM saved_recipes WHERE user_id = ? AND story_id = ?', uid, storyId);
    if (!existing) {
      const writes = [
        { sql: 'INSERT OR IGNORE INTO saved_recipes (user_id, story_id, rating) VALUES (?, ?, ?)', args: [uid, storyId, rating || null] },
        { sql: 'UPDATE stories SET saves_count = saves_count + 1 WHERE id = ?', args: [storyId] },
      ];
      if (story.user_id !== uid)
        writes.push({ sql: 'INSERT OR IGNORE INTO notifications (user_id, actor_id, type, story_id, story_name) VALUES (?,?,?,?,?)', args: [story.user_id, uid, 'save', storyId, story.cocktail_name] });
      const followers = await db.all('SELECT follower_id FROM follows WHERE following_id = ? AND status = \'accepted\' LIMIT 50', uid);
      followers.forEach(f => {
        if (f.follower_id !== story.user_id)
          writes.push({ sql: 'INSERT OR IGNORE INTO notifications (user_id, actor_id, type, story_id, story_name) VALUES (?,?,?,?,?)', args: [f.follower_id, uid, 'friend_save', storyId, story.cocktail_name] });
      });
      await db.batch(writes);
    } else {
      await db.run('UPDATE saved_recipes SET rating = ? WHERE user_id = ? AND story_id = ?', rating || null, uid, storyId);
    }
    return c.json({ success: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

stories.delete('/:id/save', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const storyId = parseInt(c.req.param('id'));
  if (!Number.isInteger(storyId) || storyId <= 0) return c.json({ error: 'Invalid story ID' }, 400);
  try {
    const existing = await db.get('SELECT 1 FROM saved_recipes WHERE user_id = ? AND story_id = ?', uid, storyId);
    if (existing) {
      await db.batch([
        { sql: 'DELETE FROM saved_recipes WHERE user_id = ? AND story_id = ?', args: [uid, storyId] },
        { sql: 'UPDATE stories SET saves_count = MAX(0, saves_count - 1) WHERE id = ?', args: [storyId] },
      ]);
    }
    return c.json({ success: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

stories.patch('/:id/rating', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const storyId = parseInt(c.req.param('id'));
  const { rating } = await c.req.json().catch(() => ({}));
  if (!Number.isInteger(storyId) || storyId <= 0) return c.json({ error: 'Invalid story ID' }, 400);
  if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 10))
    return c.json({ error: 'Rating must be integer 1–10' }, 400);
  try {
    await db.run('UPDATE saved_recipes SET rating = ? WHERE user_id = ? AND story_id = ?', rating, uid, storyId);
    return c.json({ success: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Soft-delete own story ──
stories.delete('/:id', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const storyId = parseInt(c.req.param('id'));
  if (!Number.isInteger(storyId) || storyId <= 0) return c.json({ error: 'Invalid story ID' }, 400);
  try {
    const story = await db.get('SELECT id, user_id, deleted_at FROM stories WHERE id = ?', storyId);
    if (!story) return c.json({ error: 'Story not found' }, 404);
    if (story.user_id !== uid) return c.json({ error: 'Not authorized' }, 403);
    if (story.deleted_at) return c.json({ success: true });
    await db.batch([
      { sql: "UPDATE stories SET deleted_at = datetime('now') WHERE id = ?", args: [storyId] },
      { sql: 'DELETE FROM notifications WHERE story_id = ?', args: [storyId] },
    ]);
    return c.json({ success: true });
  } catch { return c.json({ error: 'Request failed' }, 500); }
});

// ── Search ──
stories.get('/search', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  const q = c.req.query('q');
  if (!q || typeof q !== 'string') return c.json([]);
  const clean = q.trim().slice(0, 50);
  if (!clean) return c.json([]);
  const offset = Math.max(0, parseInt(c.req.query('offset')) || 0);
  const limit = Math.min(60, Math.max(1, parseInt(c.req.query('limit')) || 30));
  const escaped = clean.replace(/[%_\\]/g, '\\$&');
  try {
    const rows = await db.all(`
      SELECT s.*, u.username, u.avatar,
        CASE WHEN sr.user_id IS NOT NULL THEN 1 ELSE 0 END as saved, sr.rating
      FROM stories s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN saved_recipes sr ON sr.story_id = s.id AND sr.user_id = ?
      WHERE s.deleted_at IS NULL AND s.expires_at > datetime('now')
        AND (s.cocktail_name LIKE ? ESCAPE '\\' OR s.description LIKE ? ESCAPE '\\' OR s.alcohol_types LIKE ? ESCAPE '\\')
      ORDER BY s.saves_count DESC
      LIMIT ? OFFSET ?`,
      uid, `%${escaped}%`, `%${escaped}%`, `%${escaped}%`, limit, offset);
    return c.json(rows.map(parseStory));
  } catch { return c.json({ error: 'Search failed' }, 500); }
});

export default stories;
