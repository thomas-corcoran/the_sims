import { FastifyInstance } from 'fastify';

export async function registerRoutes(app: FastifyInstance) {
  app.get('/v1/auth/session', async (req, reply) => {
    // TODO: resolve user from auth middleware
    return { user: null, plan: null, limits: null };
  });

  app.post('/v1/worlds', async (req, reply) => {
    // TODO: quota check -> insert world
    return reply.code(201).send({ id: 'w_x' });
  });

  app.get('/v1/worlds', async () => ({ items: [], nextCursor: null }));
  app.get('/v1/worlds/:worldId', async () => ({}));
  app.patch('/v1/worlds/:worldId', async () => ({}));
  app.delete('/v1/worlds/:worldId', async () => ({ ok: true }));

  app.post('/v1/worlds/:worldId/simulation/start', async () => ({ status: 'running' }));
  app.post('/v1/worlds/:worldId/simulation/stop', async () => ({ status: 'paused' }));
  app.post('/v1/worlds/:worldId/simulation/tick', async () => ({ tickQueued: true }));

  app.get('/v1/worlds/:worldId/events', async () => ({ items: [], nextCursor: null }));
  app.post('/v1/worlds/:worldId/llm/turn', async () => ({ accepted: true }));

  app.get('/v1/usage/me', async () => ({}));

  app.post('/v1/admin/controls/kill-switch', async () => ({ enabled: true }));
}
