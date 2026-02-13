# Starter Scaffolding (non-invasive)

These are reference stubs to accelerate implementation without touching existing gameplay files.

- `api-routes.stub.ts` — Fastify route skeleton for required endpoints.
- `worker.stub.ts` — BullMQ processor skeleton for tick + LLM jobs.
- `prisma-schema.stub.prisma` — starter Prisma models aligned to `data-model.md`.

Copy into real app directories when ready:
- `apps/api/src/...`
- `apps/worker/src/...`
- `packages/db/prisma/schema.prisma`
