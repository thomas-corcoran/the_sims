import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '@agentsims/db';
import { requireAuth } from './middleware/auth.js';
import { tickQueue } from './plugins/queues.js';

const worldCreateSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
});

const worldPatchSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  status: z.enum(['idle', 'running', 'paused', 'error']).optional(),
});

export async function registerRoutes(app: FastifyInstance) {
  app.get('/health', async () => ({ ok: true }));

  app.get('/v1/auth/session', { preHandler: requireAuth }, async (request) => {
    return {
      user: {
        id: request.user?.id,
        email: request.user?.email ?? null,
        role: request.user?.role ?? 'user',
      },
      plan: { code: 'free_beta' },
      limits: { dailyTurns: 200, dailyTokens: 300000, maxWorlds: 3 },
    };
  });

  app.post('/v1/worlds', { preHandler: requireAuth }, async (request, reply) => {
    const body = worldCreateSchema.parse(request.body);
    const world = await db.world.create({
      data: {
        ownerUserId: request.user!.id,
        name: body.name,
        description: body.description,
        state: {},
      },
    });

    return reply.code(201).send(world);
  });

  app.get('/v1/worlds', { preHandler: requireAuth }, async (request) => {
    const items = await db.world.findMany({
      where: { ownerUserId: request.user!.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { items, nextCursor: null };
  });

  app.get('/v1/worlds/:worldId', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ worldId: z.string().uuid() }).parse(request.params);
    const world = await db.world.findUnique({ where: { id: params.worldId } });
    if (!world || world.deletedAt) return reply.code(404).send({ error: { code: 'not_found', message: 'World not found' } });
    // TODO: Replace with policy-based ownership/org authorization checks.
    if (world.ownerUserId !== request.user!.id) return reply.code(403).send({ error: { code: 'forbidden', message: 'Forbidden' } });
    return world;
  });

  app.patch('/v1/worlds/:worldId', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ worldId: z.string().uuid() }).parse(request.params);
    const patch = worldPatchSchema.parse(request.body);
    const world = await db.world.findUnique({ where: { id: params.worldId } });
    if (!world || world.deletedAt) return reply.code(404).send({ error: { code: 'not_found', message: 'World not found' } });
    // TODO: Replace with policy-based ownership/org authorization checks.
    if (world.ownerUserId !== request.user!.id) return reply.code(403).send({ error: { code: 'forbidden', message: 'Forbidden' } });

    const updated = await db.world.update({ where: { id: params.worldId }, data: patch });
    return updated;
  });

  app.delete('/v1/worlds/:worldId', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ worldId: z.string().uuid() }).parse(request.params);
    const world = await db.world.findUnique({ where: { id: params.worldId } });
    if (!world || world.deletedAt) return reply.code(404).send({ error: { code: 'not_found', message: 'World not found' } });
    if (world.ownerUserId !== request.user!.id) return reply.code(403).send({ error: { code: 'forbidden', message: 'Forbidden' } });

    await db.world.update({ where: { id: params.worldId }, data: { deletedAt: new Date() } });
    return { ok: true };
  });

  app.post('/v1/worlds/:worldId/simulation/tick', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ worldId: z.string().uuid() }).parse(request.params);
    const world = await db.world.findUnique({ where: { id: params.worldId } });
    if (!world || world.deletedAt) return reply.code(404).send({ error: { code: 'not_found', message: 'World not found' } });
    if (world.ownerUserId !== request.user!.id) return reply.code(403).send({ error: { code: 'forbidden', message: 'Forbidden' } });

    await tickQueue.add('tick', { worldId: params.worldId, userId: request.user!.id });
    return reply.code(202).send({ worldId: params.worldId, tickQueued: true });
  });

  app.get('/v1/usage/me', { preHandler: requireAuth }, async (request) => {
    const rows = (await db.usageLedger.findMany({ where: { userId: request.user!.id } })) as Array<{
      metric: string;
      quantity: bigint;
    }>;
    const turnsUsed = rows.filter((r) => r.metric === 'turn').reduce((sum, r) => sum + Number(r.quantity), 0);
    const tokensUsed = rows
      .filter((r) => r.metric === 'llm_tokens_in' || r.metric === 'llm_tokens_out')
      .reduce((sum, r) => sum + Number(r.quantity), 0);

    return {
      turnsUsed,
      turnsLimit: 200,
      tokensUsed,
      tokensLimit: 300000,
      estimatedCostUsd: 0,
    };
  });
}
