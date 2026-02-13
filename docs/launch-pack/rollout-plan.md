# rollout-plan.md

Migration path from local single-user prototype -> hosted multi-user beta.

## Phase 0 — Foundation (3–5 days)

Deliver:
- API skeleton + auth middleware
- Postgres schema migrations
- Redis + BullMQ worker bootstrapped
- Basic world CRUD wired from frontend

Acceptance criteria:
- User can sign in and create/list/delete own worlds.
- No cross-user world access possible.
- CI passes for API + worker smoke tests.

## Phase 1 — Simulation service split (4–7 days)

Deliver:
- Move tick orchestration into worker jobs
- Persist events and memory entries
- Start/stop/tick endpoints functional
- Idempotency keys enforced

Acceptance criteria:
- Running world produces persisted event stream.
- Duplicate tick requests do not double-charge or double-execute.
- Worker retries are safe.

## Phase 2 — Quotas + metering + kill-switch (3–5 days)

Deliver:
- `usage_ledger` writes for turns/tokens
- free-beta limits enforcement
- admin controls for kill-switch + model routing
- cost dashboard endpoint

Acceptance criteria:
- User hitting limits gets deterministic errors.
- Global kill-switch blocks new LLM turns within <10s.
- Daily spend estimate visible to admin.

## Phase 3 — Private beta hardening (4–6 days)

Deliver:
- Anti-abuse rules (IP/user velocity)
- Sentry + structured logging
- Backup/restore checks
- Invite-only onboarding and support docs

Acceptance criteria:
- 20–50 test users can run concurrently with stable queue latency.
- No critical auth/authorization vulnerabilities in test checklist.
- Runbook exists for incidents and provider outages.

## Phase 4 — Public beta opening (optional)

Deliver:
- Gradual invite ramp
- Revised limits based on real spend
- Product analytics and retention dashboard

Acceptance criteria:
- Spend stays under cap for 7 consecutive days.
- Error rate <2% for critical APIs.

---

## Key risks and mitigations

1. **Runaway LLM cost**
   - Mitigation: hard cap + model downgrade + kill-switch.
2. **Queue backlog / latency spikes**
   - Mitigation: concurrency caps, backpressure, pause starts when depth high.
3. **Auth or data leakage bugs**
   - Mitigation: ownership checks in every read/write path + integration tests.
4. **Prompt abuse / scripted spam**
   - Mitigation: per-IP and per-user velocity rules + temporary suspensions.
5. **Over-scoping by tiny team**
   - Mitigation: defer billing, org complexity, and fancy analytics until post-beta.
