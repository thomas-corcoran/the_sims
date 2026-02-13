# Local setup (baseline)

This sets up local **frontend + API + worker + Postgres + Redis** with Supabase Auth validation.

## 1) Install dependencies

From repo root:

```bash
npm install
```

## 2) Configure env files

```bash
cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/worker/.env.example apps/worker/.env
```

Fill in Supabase values in `apps/api/.env` (cloud project is fine for local).

## 3) Start local infra

```bash
npm run infra:up
```

## 4) Generate Prisma client and run migration

```bash
npm run db:generate
npm run db:migrate -- --name init
```

If you prefer to inspect schema manually first, run only `db:generate` and create migrations later.

## 5) Run API + worker

In two terminals:

```bash
npm run dev:api
npm run dev:worker
```

Frontend remains unchanged:

```bash
npm run dev
```

## 6) Verify health

```bash
curl http://localhost:3000/health
# {"ok":true}
```

Authenticated route sanity check (replace token):

```bash
curl -H "Authorization: Bearer <supabase_access_token>" http://localhost:3000/v1/auth/session
```

## Troubleshooting

- **Prisma fails with DATABASE_URL missing**
  - Set `DATABASE_URL` in `apps/api/.env` and/or shell before running db scripts.

- **Token validation fails (401)**
  - Confirm `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, and audience match your project.
  - For local-only testing, set `SUPABASE_JWT_SECRET` if using HS256 tokens.

- **Worker connects but no jobs processed**
  - Check `REDIS_URL` in both api and worker env files.
  - Trigger a tick with `POST /v1/worlds/:worldId/simulation/tick`.

- **Port conflicts (5432/6379/3000)**
  - Stop existing services or remap ports in `docker-compose.local.yml`.
