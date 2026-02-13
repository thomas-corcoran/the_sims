import { PrismaClient } from '@prisma/client';

declare global {
  // eslint-disable-next-line no-var
  var __agentsimsPrisma: PrismaClient | undefined;
}

export const db = globalThis.__agentsimsPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalThis.__agentsimsPrisma = db;
}
