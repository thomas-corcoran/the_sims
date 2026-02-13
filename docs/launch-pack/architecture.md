# architecture.md

## 1) System architecture (beta target)

```text
Browser (Vite + Phaser UI)
  -> API (Node/Fastify)
      -> Postgres (source of truth)
      -> Redis (queue + cache + rate-limit counters)
      -> Worker (BullMQ jobs: sim ticks + LLM turns)
      -> LLM provider(s) via server-side proxy only
```

### Responsibilities

- **Frontend (existing Vite app + thin shell):**
  - Auth session bootstrap (cookie/session check).
  - World management UI, simulation controls, event feed rendering.
  - Never calls LLM provider directly.

- **API service (stateless):**
  - Auth/session validation.
  - Authorization (world ownership/org membership).
  - CRUD for worlds/sims/relationships.
  - Simulation control endpoints (start/stop/tick).
  - Enqueue worker jobs.
  - Quota checks + usage accounting writes.

- **Worker service:**
  - Runs simulation tick jobs and turn generation jobs.
  - Calls LLM provider via server-side SDK.
  - Writes events + memory entries + usage ledger.
  - Retries with bounded backoff and idempotency keys.

- **Postgres:**
  - Durable app data (users/worlds/sims/events/usage).

- **Redis:**
  - BullMQ queue backend.
  - Rate-limit sliding window counters.
  - Short-lived lock keys for concurrency guards.

## 2) Recommended stack (opinionated for 1–2 engineers)

- **Frontend:** existing Vite + TypeScript + Phaser (keep).
- **API:** Node 22 + Fastify + Zod + Prisma (or Drizzle). Prefer **Prisma** for speed.
- **Queue/Worker:** BullMQ + ioredis.
- **DB:** Postgres 16 (Neon/Supabase/Render managed Postgres).
- **Auth:** Clerk OR Supabase Auth. For fastest setup with SSR-like session cookies, pick **Clerk**.
- **Infra hosting:**
  - API + Worker: Railway or Render (simple deploys, private networking).
  - Frontend static hosting: Vercel/Netlify/Cloudflare Pages.
- **Observability:** Sentry (errors), structured logs (pino), basic metrics (queue depth, token spend/day).

### Why this stack

- Minimal ops for small team.
- Clear split between request path and async simulation execution.
- Easy to add provider routing and budget circuit breakers.
- Keeps existing game client mostly unchanged.

## 3) Deployment topology

## Environments

- **dev:** local Docker compose (postgres + redis), local API/worker/frontend.
- **staging:** shared env with seeded test accounts and strict lower budgets.
- **prod-beta:** real users, strict daily spend caps and kill-switch.

## Network layout

- Public: frontend, API ingress.
- Private: Postgres, Redis, worker internals.
- API allowed outbound to LLM providers; frontend is not.

## Runtime topology

- `frontend` (static assets + app shell)
- `api` (2 instances for availability)
- `worker` (1–2 instances, autoscale on queue depth)
- `postgres` managed
- `redis` managed

## 4) Security boundaries (non-negotiable)

1. **No provider API keys in browser.**
2. Browser only talks to your API domain.
3. LLM calls happen only in API/worker with server-side env keys.
4. Auth via secure HTTP-only session cookies/JWT verification server-side.
5. Row-level authorization checks in API for every world/sim access.
6. Admin kill-switch endpoint protected by admin role + separate secret.
7. Encrypt sensitive secrets at rest (API keys table) with KMS-managed key.
8. Log redaction for prompts, secrets, tokens.

## 5) Core request flows

### Create world
`client -> POST /v1/worlds -> db insert -> response`

### Run simulation tick
`client -> POST /v1/worlds/:id/simulation/start`
`api checks quota + lock -> enqueue tick job`
`worker executes tick -> may enqueue llm_turn jobs -> writes events + usage`

### LLM turn
`worker -> provider route policy (cheap/default/premium fallback)`
`worker writes usage_ledger + event outcome`

## 6) Minimal code scaffolding to add

- `apps/api/` (Fastify routes, auth middleware, quota service)
- `apps/worker/` (BullMQ processors)
- `packages/db/` (Prisma schema + migrations)
- `packages/shared/` (types/zod schemas)
- `infra/docker-compose.dev.yml` (postgres, redis)

Keep gameplay code in existing `src/` untouched; integrate via APIs and worker adapters.
