// MixSocial — Cloudflare Worker entry point.
// Serves the JSON API under /api/* (Hono) and the built React app for everything
// else (static assets binding, SPA fallback).
import { Hono } from 'hono';
import { makeDb } from './db.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import storyRoutes from './routes/stories.js';
import notifRoutes from './routes/notifications.js';

const api = new Hono();

// Per-request: attach the D1-wrapped db to the context.
api.use('*', async (c, next) => {
  c.set('db', makeDb(c.env.DB));
  await next();
});

// Security headers on every API response.
api.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
});

api.get('/health', (c) => c.json({ status: 'ok' }));
api.route('/auth', authRoutes);
api.route('/users', userRoutes);
api.route('/stories', storyRoutes);
api.route('/notifications', notifRoutes);

api.notFound((c) => c.json({ error: 'Not found' }, 404));
api.onError((err, c) => {
  console.error('[API ERROR]', err?.message);
  return c.json({ error: 'Internal server error' }, 500);
});

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Only /api/* reaches the Worker (run_worker_first in wrangler.toml).
    // Static assets + SPA fallback are handled by the assets binding directly.
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const stripped = url.pathname.replace(/^\/api/, '') || '/';
      const newUrl = new URL(request.url);
      newUrl.pathname = stripped;
      const apiReq = new Request(newUrl.toString(), request);
      return api.fetch(apiReq, env, ctx);
    }

    // Safety net if a non-API request somehow reaches the Worker.
    return env.ASSETS.fetch(request);
  },
};
