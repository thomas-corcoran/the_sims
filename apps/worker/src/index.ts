import { Queue, Worker } from 'bullmq';

const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const connection = { url: redisUrl };

export const tickQueue = new Queue('sim-tick', { connection });
export const turnQueue = new Queue('llm-turn', { connection });

new Worker(
  'sim-tick',
  async (job) => {
    const worldId = String(job.data.worldId ?? 'unknown');
    console.log(`[sim-tick] processing world=${worldId} job=${job.id}`);

    // TODO: Lock world, run deterministic simulation tick, and enqueue llm-turn jobs when needed.
    await turnQueue.add('llm-turn', {
      worldId,
      sourceTickJobId: job.id,
      reason: 'placeholder-enqueue',
    });
  },
  { connection, concurrency: Number(process.env.QUEUE_TICK_CONCURRENCY ?? 5) },
);

new Worker(
  'llm-turn',
  async (job) => {
    console.log(`[llm-turn] processing world=${job.data.worldId} job=${job.id}`);
    // TODO: Re-check quota and kill-switch before provider calls.
    // TODO: Call LLM provider and persist events/memory/usage ledger with idempotency keys.
  },
  { connection, concurrency: Number(process.env.QUEUE_TURN_CONCURRENCY ?? 10) },
);

console.log(`[worker] online redis=${redisUrl}`);
