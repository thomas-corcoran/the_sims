# backlog.md

Effort tags: **S (0.5–1d), M (1–3d), L (3–5d)**

## P0 (must-have for beta)

1. **Auth integration + user identity mapping** (M)
2. **Postgres schema + migrations for core tables** (M)
3. **World ownership authorization middleware** (S)
4. **World CRUD API + frontend wiring** (M)
5. **Worker queue setup (BullMQ) + tick processor** (M)
6. **Simulation start/stop/tick endpoints** (M)
7. **Event persistence + paginated event feed API** (M)
8. **LLM server-side proxy call path (no client keys)** (M)
9. **Usage ledger writes (turns/tokens/cost)** (M)
10. **Free beta quota checks (API + worker double-check)** (M)
11. **Admin kill-switch + env-controlled secret** (S)
12. **Basic observability (Sentry + request IDs + pino logs)** (S)

## P1 (high-value hardening)

1. IP/user velocity anti-abuse rules + cooldowns (M)
2. Idempotency framework for tick/turn endpoints (S)
3. Retry + dead-letter queue handling (S)
4. Cost dashboard endpoint + daily spend cron summary (S)
5. Automated cleanup jobs for retention policy (S)
6. Admin-only user suspension tooling (S)
7. Smoke/load test scripts for 20–50 user target (M)

## P2 (post-beta / optional)

1. Org + team collaboration model full support (M)
2. pgvector memory retrieval pipeline (L)
3. Multi-provider smart routing with quality scoring (M)
4. Real-time stream transport (SSE/WebSocket) for events (M)
5. Billing/paid plans and subscriptions automation (L)
6. Advanced analytics dashboard (DAU, retention cohorts) (M)

## Suggested implementation order (first 2 weeks)

Week 1: P0 items 1–8
Week 2: P0 items 9–12 + P1 items 1–3
