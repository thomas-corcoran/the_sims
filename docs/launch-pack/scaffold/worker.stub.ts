import { Queue, Worker } from 'bullmq';

const connection = { url: process.env.REDIS_URL };

export const tickQueue = new Queue('sim-tick', { connection });
export const turnQueue = new Queue('llm-turn', { connection });

new Worker(
  'sim-tick',
  async (job) => {
    // TODO: lock world, run deterministic tick logic
    // TODO: enqueue llm-turn jobs as needed
  },
  { connection, concurrency: Number(process.env.QUEUE_TICK_CONCURRENCY ?? 5) }
);

new Worker(
  'llm-turn',
  async (job) => {
    // TODO: re-check quota + kill-switch
    // TODO: call provider
    // TODO: persist events/memory/usage_ledger with idempotency
  },
  { connection, concurrency: Number(process.env.QUEUE_TURN_CONCURRENCY ?? 10) }
);
