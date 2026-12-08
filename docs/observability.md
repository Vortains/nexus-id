# Observability (V5)

What the running system emits, where to read it, and the rules that keep
credentials out of it. Implemented in Phase 4; proven by
scripts/scan-logs.mjs and tests/integration/ops.integration.test.ts.

## Endpoints (app, port 3100)

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /api/health` | public | Liveness only: process is up. Never touches the DB, so an orchestrator can distinguish "dead" from "dependency down". |
| `GET /api/ready` | public | Readiness: DB connectivity (`SELECT`-level check via Prisma) + provider reachability. 200 only when the DB answers; provider status is reported but informational (the app serves non-federated traffic without it). 503 when the DB is unreachable — proven by scripts/failure-tests.mjs scenario `db-unreachable-readiness`. |
| `GET /api/metrics` | ADMIN session | JSON snapshot: per-route request/error counts and latency percentiles (in-process, since start), DB counts (sessions by status, sync pending/DLQ, users), both hash-chain verification results. JSON was chosen over Prometheus text for this prototype: the consumers are the ops dashboard and tests, and the shape maps 1:1 to them; the counters are named so a Prometheus exporter is a mechanical translation. |
| `GET /api/ops/status` | ADMIN session | Live probes of provider + 3 clients (`/health`, with latency), DB status, session/sync counts, chain status, integration-simulator modes, recent structured error records. Feeds the /ops page. |

Provider: `GET /health` (liveness) and `GET /ready` (runs a DB check,
since the provider shares the app's database for interaction/session
lookups). Clients: `GET /health` (liveness only — a client is healthy
even when the provider is down; it must not fail its own health check
for a dependency, or orchestrators would restart healthy processes).

## Operations dashboard

`/ops` in the admin console (ADMIN session required) renders
/api/ops/status + /api/metrics: service health for all five processes,
DB status, active/expired session counts, sync pending/DLQ, audit and
consent chain status with rows checked, HTTP counters with p50/p95/p99,
simulator modes, and the recent error records (status + problem code +
path + time — no payloads). Every value is probed or counted at request
time; there are no placeholder numbers. Screenshot:
docs/screenshots-v5/ops-dashboard.png.

## Structured logging

- App API routes: `src/middleware.ts` assigns/propagates
  `x-request-id` and `x-correlation-id` (an incoming correlation ID is
  honored, so a journey can be traced across the app; IDs are echoed on
  the response). Every API request emits one JSON access line
  (`event: "http.request"`) via `src/server/log.ts`.
- Responses flow through the shared seam in `src/server/http.ts`
  (`ok()` / `problemResponse()`), which records metrics and, for 5xx,
  emits `event: "http.error"` with a stable `errorCode` (the RFC 7807
  problem code, e.g. `AUTHENTICATION_REQUIRED`, `POLICY_DENIED`,
  `INTERNAL`) and `errorType`. 4xx errors are counted and kept as
  recent-error records (metrics), not log lines — the log stays
  signal-dense.
- Provider and clients log startup, readiness, and shutdown as JSON
  lines with their service name; the clients' framework is raw node
  http, so per-request access logs there were judged heroic-effort for
  demo value (the provider's own request logs come from oidc-provider's
  built-in events in a real deployment).

## Redaction rules (absolute)

Logs and metrics NEVER contain: passwords, plaintext OTP codes, email
verification tokens, client secrets, access/refresh/ID tokens, session
cookie values, private keys, or full phone numbers / unnecessary PII.

Enforcement is structural, in `src/server/log.ts`: any object key whose
name matches a credential pattern (`password`, `token`, `secret`,
`cookie`, `authorization`, `otp`, `code`, `key`, …) is replaced with
`[REDACTED]` at any depth before serialization, and error records carry
only allowlisted fields. Unit tests (tests/unit/logging.test.ts) pin
the redaction behavior; scripts/scan-logs.mjs proves it end-to-end: it
drives a real OTP journey (request → verify → authenticated reads) with
a fixed correlation ID, then scans the captured server log for the
actual OTP code, the issued session token, the HMAC secrets, the
client secrets, cookie dumps, and private-key markers.
Result on 2026-12-08: PASS — none present; 5 log lines carried the
journey's correlation ID.

## Known limits

- Metrics are in-process and reset on restart; there is no external
  TSDB, alerting, or log shipping in the prototype. The JSON shapes are
  the contract a real pipeline (OTel/Loki/Prometheus) would consume.
- The provider's protocol-level audit trail remains the app's AuditLog
  (hash-chained); oidc-provider's own adapter events are not yet
  forwarded into it.
