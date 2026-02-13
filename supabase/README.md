# Supabase local notes

For this baseline, use **cloud Supabase Auth** with local API/worker.

## Why
Running full Supabase local stack is heavier than needed for initial beta scaffolding.

## Required values
Set these in `apps/api/.env`:

- `SUPABASE_URL`
- `SUPABASE_JWKS_URL` (`$SUPABASE_URL/auth/v1/.well-known/jwks.json`)
- `SUPABASE_JWT_ISSUER` (`$SUPABASE_URL/auth/v1`)
- `SUPABASE_JWT_AUDIENCE` (`authenticated`)

Optional fallback:
- `SUPABASE_JWT_SECRET` (for HS256 validation in dev)
