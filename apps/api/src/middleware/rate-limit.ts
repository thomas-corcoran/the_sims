import type { FastifyReply, FastifyRequest } from 'fastify';

export async function rateLimitHook(_request: FastifyRequest, reply: FastifyReply): Promise<void> {
  // TODO: Back this with Redis sliding window counters.
  reply.header('X-RateLimit-Limit', process.env.RATE_LIMIT_RPM_USER ?? '60');
  reply.header('X-RateLimit-Remaining', '59');
  reply.header('X-RateLimit-Reset', String(Math.floor(Date.now() / 1000) + 60));
}
