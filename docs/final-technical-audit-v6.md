# NEXUS-ID — Final Technical Audit (V6)

Date: 2026-12-08. Scope: the complete V1–V6 system after the V6
final-integration phase. Method: Step-0 baseline re-execution, full
regressions on both database bindings, process-level reliability runs,
a same-parameters load test, and a code-level security re-audit.
Companion documents: docs/v6-changelog.md (phase-by-phase record),
docs/security-review.md (finding register incl. the V6 addendum),
docs/v6-baseline-results.md (pre-change baseline).

## Verdict

**Competition-demo ready: YES. Production-ready: NO** — and the gap
is now precisely enumerated rather than general: vendor integrations
remain simulated (no credentials exist), KMS/HSM key custody and
Docker deployment are NOT VERIFIED in this sandbox, and one Low
finding (F-14) remains open by documentation. Everything that could
be executed in this environment was executed and is evidenced below.

## What V6 changed (and the evidence)

| Area | Change | Evidence |
|---|---|---|
| Primary database | PostgreSQL is the runtime binding (env-driven, ADR-0013); SQLite demoted to dev/test adapter; strict profiles require PG | Full regression on PG: Vitest 199/199, Playwright 12/12; strict-profile unit tests |
| OIDC durability | All provider state persisted via the Prisma adapter (ADR-0014) | Durability suite 4/4 (instance restart); process SIGKILL/restart run 5/5 |
| Demo isolation | Profile-aware runtime gate on every demo surface + seed guard (ADR-0015) | Negative suite 6/6 under production profile (flag on, query/header attempts); control case in development |
| Key management | KeyStore abstraction, rotation CLI + procedure | Rotation suite: pre-rotation tokens verify post-rotation; retire ends them; JWKS public-only; log scan PASS |
| Hash-chain anchor | Signed Ed25519 checkpoints outside the DB + independent verifier | Anchor suite 3/3 incl. full-recompute tamper detection; both DBs anchored, verifiers exit 0 |
| Performance | V5-M9 (SQLite write ceiling) closed | Same load test: OTP write p95 3,485→63 ms, consent write 5,032→134 ms, write errors → 0% |
| Reliability | Restart/pool/shutdown behavior proven | DB restart recovery (503 → 200, no process restarts); pool_limit=2 stress all-200; graceful shutdown exit 0 ×5; failure-injection 10/10 |
| Security | F-01–F-11 re-audited; 2 new defects fixed (F-12, F-13) | Register: all F-01–F-11 Verified; F-12/F-13 Verified (fixed) |

## Defects found by V6 (all fixed except F-14)

- **F-12** — hash-chain seq-retry (10 attempts, no backoff) exhausted
  under PostgreSQL parallel appends; fixed with per-chain in-process
  serialization + jittered retry (30 attempts).
- **F-13** — outbox idempotency check-then-insert race → HTTP 500 on
  concurrent consent toggles (1/60 in load testing); fixed by treating
  the unique-constraint hit as the intended duplicate no-op.
- **F-14** (Low, Open, documented) — profile derivation timing in
  server.mjs vs Next's NODE_ENV assignment; fails closed (demo
  surfaces off), operators must set APP_ENV explicitly.
- **F-15** (Low, Addressed) — anchor logs are per-database;
  `--anchors-dir` added, delivered logs separated.

## Test totals (final)

| Suite | V5 | V6 |
|---|---|---|
| Vitest, default env | 162 passed + 9 skipped | **190 passed + 9 skipped** (26 files) |
| Vitest, PG env set (app on SQLite) | 171/171 | **199/199** |
| Vitest, app bound to PostgreSQL | not runnable (app was SQLite-only) | **199/199** |
| Playwright | 12/12 | **13/13** (SQLite) · 12/12 (PostgreSQL binding, pre-final-journey spec) |
| Failure injection | 10/10 | **10/10** |
| Typecheck / lint / build | clean | clean (16 pages / 45 API routes) |

## NOT VERIFIED (explicit)

Vendor integrations (Qontak, Firebase, CBN, email delivery,
downstream) · KMS/HSM · Docker · npm audit vulnerability scanning
(egress policy blocks the audit endpoint; attempts recorded) ·
external immutable anchor storage · PgBouncer · genuine Microsoft
PowerPoint rendering of the pitch decks (unchanged from V2 note).

## Final state

SQLite demo DB seeded; PostgreSQL `nexusid_pg` seeded; both hash
chains valid and anchored (verifiers AT_CHECKPOINT); production build
in place; all application servers stopped; PostgreSQL left running
on :5433 (sandbox infrastructure, data dir /tmp/pgdata-nexus).
