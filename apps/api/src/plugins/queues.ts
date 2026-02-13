import { Queue } from 'bullmq';

const connection = { url: process.env.REDIS_URL ?? 'redis://localhost:6379' };

export const tickQueue = new Queue('sim-tick', { connection });
export const llmTurnQueue = new Queue('llm-turn', { connection });
