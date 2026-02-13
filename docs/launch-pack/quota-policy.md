# quota-policy.md

Policy goal: give users enough room to have fun while preventing runaway LLM spend.

## Free beta limits (recommended)

Per **user/day** (UTC reset):
- `200` LLM turns/day
- `300,000` total tokens/day
- `3` worlds max
- `1` concurrently running simulation
- `60` API requests/minute/user

Per **IP/day**:
- `500` turn attempts/day (shared cap)
- `120` requests/minute burst cap

Per **world**:
- max `1` tick every `2s`
- max `25` sims active in beta

## Enforcement rules

1. Pre-check at API ingress (fast fail).
2. Re-check in worker before provider call (race-safe).
3. Write usage to `usage_ledger` with idempotency keys.
4. If limit exceeded:
   - return `429` for rate limits
   - return `403 quota_exceeded` for plan caps
5. No paid overage during beta (hard stop only).

## Overage behavior

- Daily caps: deny new LLM turns; allow read-only world/event access.
- Simulation start denied when user has exhausted turns/tokens.
- Manual single tick allowed only if under quota.
- Notify user with precise reset time and current usage.

## Anti-abuse controls

- IP + user combined throttles.
- Velocity checks:
  - >20 turn requests in 60s -> temporary 10 min cooldown.
  - >5 account creations per IP per hour -> block/signup challenge.
- Device fingerprint hash (non-PII) for anomaly scoring.
- Automatic suspension triggers:
  - repeated 429/403 bypass attempts,
  - scripted event spam patterns.
- Admin review queue for flagged accounts.

## Cost control playbook (Option B platform pays)

## Daily hard cap
- Global budget cap, e.g. **$30/day** at beta start.
- When 80% reached: switch all traffic to cheapest model tier.
- When 100% reached: open global kill-switch for LLM turns.

## Model routing policy
- Default: low-cost model for routine sim dialogue.
- Escalate to higher-quality model only for:
  - critical narrative moments,
  - retries after low-confidence output.
- Enforce max output tokens per turn (e.g., 220).

## Breaker behavior
- Trigger breaker if:
  - provider errors >20% over 5 min,
  - queue latency >60s,
  - spend velocity projects >150% daily budget.
- Breaker actions:
  - pause new simulation starts,
  - allow manual ticks only,
  - degrade response verbosity,
  - alert admin.

## Operational alerts

- Alerts on: spend/hour spikes, queue depth, high 429 rates, kill-switch activation.
- Daily report: active users, turns, total tokens, cost/user, blocked abuse events.
