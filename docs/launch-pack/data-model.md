# data-model.md

Postgres-first schema proposal for hosted beta.

## Conventions

- PKs: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- Timestamps: `created_at`, `updated_at` (`timestamptz`)
- Soft delete where useful: `deleted_at timestamptz null`
- JSON payloads: `jsonb` for flexible simulation/event metadata

---

## Tables

## users
- `id uuid pk`
- `auth_provider text not null` (e.g., clerk)
- `auth_subject text not null unique` (provider user id)
- `email citext unique`
- `display_name text`
- `role text not null default 'user'` (`user|admin`)
- `status text not null default 'active'` (`active|suspended`)
- `last_login_at timestamptz`
- timestamps

Indexes:
- `unique(auth_provider, auth_subject)`
- `index(status)`

## organizations (optional)
- `id uuid pk`
- `name text not null`
- `slug text not null unique`
- `owner_user_id uuid references users(id)`
- timestamps

## organization_members (join)
- `organization_id uuid references organizations(id)`
- `user_id uuid references users(id)`
- `member_role text not null default 'member'`
- timestamps
- PK `(organization_id, user_id)`

## plans
- `id uuid pk`
- `code text unique` (`free_beta`, `pro`)
- `name text`
- `daily_turn_limit int`
- `daily_token_limit int`
- `max_worlds int`
- `max_concurrent_simulations int`
- `max_requests_per_minute int`
- `is_active boolean default true`
- timestamps

## subscriptions (optional)
- `id uuid pk`
- `user_id uuid references users(id)`
- `organization_id uuid references organizations(id)`
- `plan_id uuid references plans(id)`
- `status text not null` (`active|canceled|past_due`)
- `starts_at timestamptz`
- `ends_at timestamptz`
- timestamps

Indexes:
- `index(user_id, status)`
- partial unique for active sub: `unique(user_id) where status='active'`

## worlds
- `id uuid pk`
- `owner_user_id uuid not null references users(id)`
- `organization_id uuid null references organizations(id)`
- `name text not null`
- `description text`
- `state jsonb not null default '{}'::jsonb` (serialized world state)
- `status text not null default 'idle'` (`idle|running|paused|error`)
- `last_tick_at timestamptz`
- `sim_count int not null default 0`
- timestamps, `deleted_at`

Indexes:
- `index(owner_user_id, created_at desc)`
- `index(status)`

## sims
- `id uuid pk`
- `world_id uuid not null references worlds(id) on delete cascade`
- `name text not null`
- `persona jsonb not null default '{}'::jsonb`
- `stats jsonb not null default '{}'::jsonb`
- `current_goal text`
- `is_active boolean default true`
- timestamps

Indexes:
- `index(world_id)`
- `index(world_id, is_active)`

## relationships
- `id uuid pk`
- `world_id uuid not null references worlds(id) on delete cascade`
- `sim_a_id uuid not null references sims(id) on delete cascade`
- `sim_b_id uuid not null references sims(id) on delete cascade`
- `affinity_score int not null default 0`
- `trust_score int not null default 0`
- `metadata jsonb not null default '{}'::jsonb`
- timestamps

Constraints/indexes:
- `check(sim_a_id <> sim_b_id)`
- `unique(world_id, sim_a_id, sim_b_id)` (store ordered pair)
- `index(world_id)`

## memory_entries
- `id uuid pk`
- `world_id uuid not null references worlds(id) on delete cascade`
- `sim_id uuid not null references sims(id) on delete cascade`
- `kind text not null` (`short_term|long_term|episodic`)
- `content text not null`
- `importance smallint not null default 1`
- `embedding vector null` (optional future)
- `source_event_id uuid null`
- timestamps

Indexes:
- `index(sim_id, created_at desc)`
- `index(world_id, kind)`
- optional: pgvector ivfflat on embedding when enabled

## events
- `id uuid pk`
- `world_id uuid not null references worlds(id) on delete cascade`
- `tick_number bigint not null`
- `event_type text not null` (`action|dialogue|system|error`)
- `actor_sim_id uuid null references sims(id)`
- `target_sim_id uuid null references sims(id)`
- `payload jsonb not null`
- `visibility text not null default 'owner'` (`owner|org|public`)
- `created_at timestamptz not null default now()`

Indexes:
- `index(world_id, tick_number desc)`
- `index(world_id, created_at desc)`
- `index(event_type, created_at desc)`

## usage_ledger
- `id uuid pk`
- `user_id uuid not null references users(id)`
- `world_id uuid null references worlds(id)`
- `request_id text not null` (idempotency)
- `metric text not null` (`llm_tokens_in|llm_tokens_out|turn|api_call|compute_ms`)
- `quantity bigint not null`
- `provider text null`
- `model text null`
- `unit_cost_micros bigint null`
- `total_cost_micros bigint null`
- `occurred_at timestamptz not null default now()`
- `meta jsonb not null default '{}'::jsonb`

Indexes:
- `unique(request_id, metric)`
- `index(user_id, occurred_at desc)`
- `index(occurred_at desc)`

## api_keys (optional; encrypted)
- `id uuid pk`
- `owner_user_id uuid not null references users(id)`
- `label text not null`
- `key_prefix text not null` (for display/search)
- `ciphertext bytea not null` (AES-GCM encrypted secret)
- `kms_key_id text not null`
- `last_used_at timestamptz`
- `revoked_at timestamptz`
- timestamps

Indexes:
- `index(owner_user_id)`
- `index(revoked_at)`

## rate_limits
- `id uuid pk`
- `scope text not null` (`ip|user|world`)
- `scope_id text not null`
- `window_start timestamptz not null`
- `window_seconds int not null`
- `request_count int not null default 0`
- `token_count bigint not null default 0`
- timestamps

Indexes:
- `unique(scope, scope_id, window_start, window_seconds)`
- `index(window_start)`

---

## Retention policies (beta)

- `events`: keep 30 days hot; archive or compact summaries after 30 days.
- `memory_entries`: keep long-term forever (or until world delete); short-term prune after 14 days.
- `usage_ledger`: keep raw rows 90 days; aggregate daily rollups retained 1 year.
- `rate_limits`: keep 7 days only.
- soft-deleted worlds: hard delete after 30 days.

Implement using nightly cron/worker cleanup jobs plus partitioning for `events` and `usage_ledger` if volume grows.
