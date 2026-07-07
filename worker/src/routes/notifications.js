import { Hono } from 'hono';
import { requireAuth } from '../middleware/auth.js';

const notifications = new Hono();

notifications.get('/', requireAuth(), async (c) => {
  const db = c.get('db');
  try {
    const page = Math.max(1, parseInt(c.req.query('page')) || 1);
    const limit = 30;
    const offset = (page - 1) * limit;
    const rows = await db.all(`
      SELECT n.id, n.type, n.story_id, n.story_name, n.read, n.created_at,
             u.id as actor_id, u.username as actor_username, u.avatar as actor_avatar
      FROM notifications n JOIN users u ON n.actor_id = u.id
      WHERE n.user_id = ?
      ORDER BY n.created_at DESC LIMIT ? OFFSET ?`, c.get('userId'), limit, offset);
    return c.json(rows);
  } catch { return c.json({ error: 'Failed to fetch notifications' }, 500); }
});

notifications.get('/unread-count', requireAuth(), async (c) => {
  const db = c.get('db');
  try {
    const row = await db.get('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND read = 0', c.get('userId'));
    return c.json({ count: row.count });
  } catch { return c.json({ error: 'Failed to fetch unread count' }, 500); }
});

notifications.put('/read', requireAuth(), async (c) => {
  const db = c.get('db'); const uid = c.get('userId');
  try {
    await db.batch([
      { sql: 'UPDATE notifications SET read = 1 WHERE user_id = ?', args: [uid] },
      { sql: `DELETE FROM notifications WHERE user_id = ? AND id NOT IN (
                SELECT id FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 200)`, args: [uid, uid] },
    ]);
    return c.json({ success: true });
  } catch { return c.json({ error: 'Failed to mark notifications as read' }, 500); }
});

export default notifications;
