# NEXUS-ID V5 changelog — Production Infrastructure & Operational Readiness (2026-12-08)

V5 changed NO product features and NO locked architecture decisions
(ADR-0001..0011 stand; one new ADR, 0012, records the env-profile
decision). Everything below is operational infrastructure around the
V1–V4 system, verified by execution in the sandbox.

## Phase 1 — Infrastructure audit
- `docs/V5-INFRASTRUCTURE-AUDIT.md`: Critical 0, High 3, Medium 8,
  Low 5, each with file/config evidence. `npm audit` could not run —
  the sandbox egress proxy returns 403 policy_denied for the registry
  audit endpoint (recorded verbatim; still true at Phase 8 re-run).

## Phase 2 — Environment & secrets
- `lib/env.mjs` (+ types): canonical validator; profiles
  development/test/staging/production via `APP_ENV`; strict profiles
  fail startup (missing/short/DEV-ONLY secrets, demo mode on, missing
  signing key, non-https issuer in production); dev/test unchanged.
- `server.mjs`: production entry point (`npm run start`) that
  validates BEFORE listening and shuts down gracefully — created after
  the failure tests proved Next instrumentation cannot stop
  `next start` reliably.
- Provider (`oidc/start.mjs`) and all clients validate at startup;
  per-client secrets separated (`ownClientDef()` — a client process
  reads only its own secret variable).
- `.env.example` rewritten (every variable documented, placeholders
  only); `.env` added to `.gitignore` (was only `.env*.local`).
- `docs/secrets-rotation.md`; ADR-0012.
- Tests: `tests/unit/env.test.ts` (10).

## Phase 3 — Deployment architecture
- `scripts/run-all.mjs`: starts all five processes, gates on real
  readiness probes (90 s budget), graceful group shutdown. Proof:
  topology READY, Playwright federation spec 2/2 against it, later
  full Playwright 12/12.
- Clients tolerate a missing provider: rejected discovery promises are
  no longer cached forever (`clients/common.mjs`) — a client started
  before the provider recovers without a restart (failure-test proof).
- Graceful shutdown handlers in provider and all clients.
- `Dockerfile` + `docker-compose.yml` provided as artifacts.
  **Docker NOT VERIFIED** — no Docker binary exists in the sandbox;
  compose was only parse-validated.

## Phase 4 — Observability
- Structured JSON logging (`src/server/log.ts`) with structural
  credential redaction; correlation/request ID propagation in
  `src/middleware.ts`; metrics store (`src/server/metrics.ts`) fed by
  the shared response seam in `src/server/http.ts`.
- New endpoints: `/api/health`, `/api/ready`, `/api/metrics` (admin),
  `/api/ops/status` (admin); provider `/health` + `/ready`; client
  `/health`.
- `/ops` admin page rendering only live probed/counted state
  (screenshot: docs/screenshots-v5/ops-dashboard.png).
- `scripts/scan-logs.mjs`: real OTP journey → log scan for the actual
  secrets/code/token → PASS, none present.
- Tests: `tests/unit/logging.test.ts` (4), `tests/integration/ops.integration.test.ts` (5).

## Phase 5 — Backup & recovery
- PostgreSQL was MISSING at V5 start (sandbox reset since V4);
  reinstalled PostgreSQL 16.16 via apt (Azure mirror), cluster
  re-initialized at /tmp/pgdata-nexus :5433, migration re-applied.
- scripts/backup-pg.sh (31,889-byte dump in 148 ms), scripts/restore-pg.sh
  (restore into `nexusid_restore_test` in 109 ms; refuses non-test
  targets), read-only restore verification suite
  (`tests/integration/pg-restore-verify.integration.test.ts`, 3/3:
  both chains valid over restored rows).
- scripts/backup-sqlite.mjs (413,696-byte copy in 201 ms, structural
  verify). `docs/backup-recovery.md` incl. migration rollback strategy.

## Phase 6 — Reliability & failure testing
- `scripts/failure-tests.mjs`: 10 scenarios, **10 PASS** (final run):
  production-env startup failure (provider + app), client without
  provider (graceful error surface, process survives), provider
  recovery without client restart, client failure isolation, graceful
  shutdown (exit 0 + port released), invalid signing key (corrupt JSON
  AND garbage JWK both exit 1 before listening), provider restart
  recovery, DB-unreachable readiness (503, demo DB untouched).
- PostgreSQL stopped → app readiness stays 200 (SQLite runtime has no
  PG dependency), observed live.

## Phase 7 — Load testing
- `scripts/load-test.mjs`, two runs, ~1,980 requests each.
  Reads: 0% errors everywhere (discovery 1,394 req/s, JWKS 2,648 req/s
  peaks on this sandbox). Writes: SQLite ceiling measured — OTP
  request p95 3.5 s / 2.5% errors, consent write p95 5.0 s / 6.7%
  errors at concurrency 5, all errors Prisma SQLite timeouts.
  `docs/load-testing-report.md` (sandbox numbers ≠ production capacity).

## Phase 8 — Regression (all executed 2026-12-08)
- Typecheck clean, ESLint clean, production build: **16 pages /
  45 API routes** (V4: 15/41; +/ops, +4 ops endpoints).
- Vitest: **162 passed + 9 skipped (21 files)** default;
  **171/171** with `NEXUS_PG_TEST_URL` + `NEXUS_PG_RESTORE_URL`
  (PG suites 6/6 re-verified on the reinstalled PostgreSQL).
- Playwright: **12/12**.
- Failure tests 10/10 PASS; log scan PASS; build-output secret grep:
  no hits; `npm audit`: NOT VERIFIED (403 policy, above).
- Note: one repeat-run of the Vitest suite WITHOUT re-seeding failed
  one pre-existing V3 assertion (an exact row-count expectation in
  `consumer-portal.integration.test.ts` that assumes a freshly seeded
  DB). With the documented protocol (seed → run) the suite is green;
  recorded as a test-isolation note, not a product defect.

## Phase 9 — Documentation
- This changelog; ADR-0012; docs/deployment.md V5 addendum (profiles,
  run-all, health contract, Docker status); docs/secrets-rotation.md;
  docs/observability.md; docs/backup-recovery.md;
  docs/load-testing-report.md; docs/security-review.md V5 addendum
  (F-01–F-11 re-audit with fresh evidence); README ops section.

## Final state
Database re-seeded pristine; all servers stopped; PostgreSQL 16.16
left RUNNING on :5433 with `nexusid_pg` + `nexusid_restore_test`
(the sandbox had removed it; V5 reinstalled it — state differs from
"as found" and is recorded here deliberately).
