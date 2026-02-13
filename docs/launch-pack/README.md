# Agent Sims Launch Pack (Start Here)

This pack is a practical, opinionated blueprint to ship a **hosted multi-user beta** quickly and safely, where **the platform pays LLM costs** (Option B).

## Read in this order

1. [architecture.md](./architecture.md) — target system design, stack, deployment, security boundaries.
2. [data-model.md](./data-model.md) — Postgres schema proposal + indexes + retention rules.
3. [api-spec.md](./api-spec.md) — REST API contract for frontend, worker, and admin controls.
4. [quota-policy.md](./quota-policy.md) — free beta limits, abuse controls, cost circuit breakers.
5. [rollout-plan.md](./rollout-plan.md) — phased migration plan with acceptance criteria.
6. [backlog.md](./backlog.md) — prioritized execution list (P0/P1/P2 with rough effort).
7. [env-template.md](./env-template.md) — required environment variables for frontend/api/worker.

## Scope assumptions

- Existing gameplay/simulation logic remains intact.
- New hosting layer adds auth, persistence, scheduling, metering, and API boundaries.
- Team size: 1–2 engineers.
- Priority: **speed + cost safety + abuse resistance** over perfect architecture.

## Immediate first actions

- Implement P0 from `backlog.md`.
- Stand up Postgres + Redis + API skeleton.
- Integrate auth + world ownership + quota enforcement before opening beta invites.
