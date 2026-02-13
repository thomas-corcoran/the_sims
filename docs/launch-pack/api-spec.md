# api-spec.md

Base URL: `/v1`
Auth: session cookie (Clerk/Supabase) validated server-side.
Content type: `application/json`.

## Error model (all endpoints)

```json
{
  "error": {
    "code": "quota_exceeded",
    "message": "Daily turn limit reached",
    "details": {"limit": 200, "used": 200},
    "requestId": "req_abc123"
  }
}
```

Common codes: `unauthorized`, `forbidden`, `not_found`, `validation_failed`, `conflict`, `rate_limited`, `quota_exceeded`, `budget_circuit_open`, `internal_error`.

---

## 1) Auth/session integration

### `GET /auth/session`
Returns current user + plan + resolved limits.

Response 200:
```json
{
  "user": {"id": "u_1", "email": "a@b.com", "role": "user"},
  "plan": {"code": "free_beta"},
  "limits": {"dailyTurns": 200, "dailyTokens": 300000, "maxWorlds": 3}
}
```

---

## 2) Worlds CRUD

### `POST /worlds`
Request:
```json
{"name":"Sunset Valley","description":"Test world"}
```
Response 201:
```json
{"id":"w_1","name":"Sunset Valley","status":"idle","createdAt":"..."}
```

### `GET /worlds`
Response 200: `{"items":[...],"nextCursor":null}`

### `GET /worlds/:worldId`
### `PATCH /worlds/:worldId`
### `DELETE /worlds/:worldId` (soft delete)

---

## 3) Simulation controls

### `POST /worlds/:worldId/simulation/start`
Enqueues recurring tick job (or marks running).

Response 202:
```json
{"worldId":"w_1","status":"running","jobId":"job_123"}
```

### `POST /worlds/:worldId/simulation/stop`
Response 200:
```json
{"worldId":"w_1","status":"paused"}
```

### `POST /worlds/:worldId/simulation/tick`
Single explicit tick.

Request:
```json
{"idempotencyKey":"tick-2026-02-12T17:00:00Z"}
```
Response 202:
```json
{"worldId":"w_1","tickQueued":true}
```

---

## 4) Event feed

### `GET /worlds/:worldId/events?cursor=...&limit=50`
Response 200:
```json
{
  "items": [
    {"id":"e_1","tickNumber":42,"eventType":"dialogue","payload":{"text":"..."},"createdAt":"..."}
  ],
  "nextCursor":"evt_41"
}
```

---

## 5) LLM turn proxy (server-side only)

### `POST /worlds/:worldId/llm/turn`
Used by simulation orchestration; can be called by frontend only for manual triggers if authorized.

Request:
```json
{
  "simId":"s_1",
  "promptContext":{"goal":"Make friends"},
  "idempotencyKey":"turn-abc"
}
```

Response 202:
```json
{"accepted":true,"requestId":"req_123"}
```

Notes:
- API enforces quota and rate limits before queueing.
- Actual provider call executes in worker.

---

## 6) Usage + limits

### `GET /usage/me?window=today`
Response:
```json
{
  "turnsUsed": 48,
  "turnsLimit": 200,
  "tokensUsed": 72000,
  "tokensLimit": 300000,
  "estimatedCostUsd": 1.42
}
```

### `GET /usage/worlds/:worldId`
Per-world metering summary.

---

## 7) Admin kill-switch and controls

### `POST /admin/controls/kill-switch`
Body:
```json
{"enabled":true,"reason":"Budget cap hit"}
```
Response 200: `{"enabled":true}`

### `POST /admin/controls/model-routing`
Adjust default model tier / fallback.

### `GET /admin/health/costs`
Returns spend today, burn rate, queue depth.

Security:
- Admin role required.
- Also require `X-Admin-Secret` header from server-side dashboard only.

---

## 8) Rate limiting headers

API responses include:
- `X-RateLimit-Limit`
- `X-RateLimit-Remaining`
- `X-RateLimit-Reset`

When throttled: HTTP 429 + `retry_after_seconds` in error details.
