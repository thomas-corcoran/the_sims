# env-template.md

Use `.env` files per service (`frontend`, `api`, `worker`).

## Frontend (`apps/web/.env`)

```bash
VITE_API_BASE_URL=https://api.agentsims.example.com/v1
VITE_AUTH_PUBLISHABLE_KEY=pk_live_xxx
VITE_ENV=production
```

Notes:
- Frontend gets only public auth key + API URL.
- Never expose provider model keys via `VITE_*` variables.

## API (`apps/api/.env`)

```bash
NODE_ENV=production
PORT=3000
LOG_LEVEL=info

DATABASE_URL=postgresql://...
REDIS_URL=redis://...

AUTH_PROVIDER=clerk
CLERK_SECRET_KEY=sk_live_xxx
CLERK_JWT_ISSUER=https://clerk.example.com

LLM_PROVIDER=openai
OPENAI_API_KEY=sk-...
OPENAI_MODEL_DEFAULT=gpt-4.1-mini
OPENAI_MODEL_FALLBACK=gpt-4.1-nano

DAILY_BUDGET_USD=30
BUDGET_WARN_THRESHOLD=0.8
KILL_SWITCH_ENABLED=false
ADMIN_CONTROL_SECRET=change_me

RATE_LIMIT_RPM_USER=60
RATE_LIMIT_RPM_IP=120

SENTRY_DSN=https://...
ENCRYPTION_KEY_BASE64=...
```

## Worker (`apps/worker/.env`)

```bash
NODE_ENV=production
LOG_LEVEL=info

DATABASE_URL=postgresql://...
REDIS_URL=redis://...

LLM_PROVIDER=openai
OPENAI_API_KEY=sk-...
OPENAI_MODEL_DEFAULT=gpt-4.1-mini
OPENAI_MODEL_FALLBACK=gpt-4.1-nano

QUEUE_TICK_CONCURRENCY=5
QUEUE_TURN_CONCURRENCY=10
MAX_TOKENS_PER_TURN=220

KILL_SWITCH_ENABLED=false
DAILY_BUDGET_USD=30

SENTRY_DSN=https://...
ENCRYPTION_KEY_BASE64=...
```

## Shared operational vars

```bash
APP_ENV=dev|staging|prod
APP_REGION=us-west
REQUEST_TIMEOUT_MS=20000
IDEMPOTENCY_TTL_SECONDS=86400
```

## Secret handling rules

- Store secrets in host secret manager (Railway/Render/Vercel secrets), not git.
- Rotate provider keys every 60–90 days.
- Separate dev/staging/prod keys.
