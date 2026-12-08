# NEXUS-ID V6 — Changelog: Final Integration, Reliability & Production Gap Closure

Date: 2026-12-08 (Asia/Jakarta). Baseline: V5 (docs/v5-changelog.md).
Step 0 baseline was re-executed before any change —
docs/v6-baseline-results.md (162+9 Vitest default, 171/171 PG-env,
Playwright 12/12 with one documented cold-start flake, build clean).
Note: the sandbox had reset PostgreSQL again; the cluster was
re-initialized exactly as in V5 (PG 16.16, :5433, `/tmp/pgdata-nexus`).

## Phase 1 — PostgreSQL as primary runtime database (ADR-0013)

- `src/server/db.ts` rewritten: env-driven binding (NEXUS_DB_DRIVER
  override, else DATABASE_URL scheme) choosing the PG client
  (`generated/pg-client`) or the SQLite client; SQLite pragmas only
  under the sqlite driver. `lib/prisma-client.mjs` is the identical
  rule for plain-Node processes; seed, provider, and ops scripts were
  switched to it.
- Strict profiles now REQUIRE the postgresql driver (lib/env.mjs
  startup validation, unit-tested for app + provider).
- `next.config.mjs`: the PG client is a webpack external (Prisma
  engine resolution is path-based). `npm run build` generates both
  clients.
- PG database seeded with the same seed (13 accounts, chains 12/30).
- **Proof**: full regression with the app bound to PostgreSQL —
  Vitest **199/199 (26 files)**, Playwright **12/12**. Two composition
  issues found and resolved on the way: (a) the V4 PG suites wipe
  their database by design, so they now run against a dedicated
  `nexusid_pg_test` database (via the existing separate
  NEXUS_PG_TEST_URL) instead of the app's `nexusid_pg`; (b) finding
  F-12 (below).
- No suite was scoped down: every V1–V5 suite runs on the PG binding.

## Phase 2 — OIDC state durability (ADR-0014)

- New `OidcPayload` model in both schemas + PG migration
  `0002_oidc_payload`; `oidc/prisma-adapter.mjs` implements the
  library's adapter contract (composite-key upserts, grantId/userCode/
  uid indexes, expiresAt honored + lazily pruned, payloads serialized
  identically on both drivers). Wired in `oidc/start.mjs`; in-process
  tests keep the memory adapter when no factory is passed.
- New suite `oidc-durability.integration.test.ts` (4 tests): flow
  begun → provider instance replaced → flow completes; code still
  single-use; refresh rotation + pre-restart replay family revocation
  across restart; revocation effective across restart; two adapter
  instances sharing one database (concurrent upserts consistent).
- Process-level proof in Phase 10 (SIGKILL + restart, 5/5).

## Phase 3 — Demo surface isolation (ADR-0015)

- One profile-aware gate: `lib/env.mjs isDemoAllowed` →
  `src/server/demo.ts demoSurfacesEnabled()`, consulted by the
  demo-accounts/demo-login routes (404), the OTP `demoCode`, and the
  email `demoToken`. No query-param/header activation exists or was
  added; enforcement is server-side.
- Seed guard: refuses under strict profiles unless
  `NEXUS_ALLOW_DEMO_SEED=true` (verified live: exit 1).
- New suite `demo-isolation.integration.test.ts` (6 tests): every
  demo surface attempted under APP_ENV=production with the flag ON —
  all rejected, no admin session issued — plus query/header attempts,
  plus a development-profile control case proving the demo still
  works. The Integration Simulator's admin-gated controls are
  unchanged (product feature); its demo-token aspects follow the gate.

## Phase 4 — Key management (docs/key-management.md)

- `oidc/key-store.mjs`: KeyStore interface + FileKeyStore (v2 format,
  0600, legacy bare-JWK migration). `oidc/start.mjs` loads keys only
  through it. Rotation CLI: `scripts/rotate-key.mjs`.
- Implementation note (recorded in ADR-0015): oidc-provider signs
  with the FIRST JWKS entry matching alg/use, so `providerJwks()`
  returns the active key first — that ordering is the active-key
  selection mechanism.
- New suite `key-rotation.integration.test.ts` (1 test, full flow):
  pre-rotation token verifies post-rotation; post-rotation tokens
  carry the new kid; after retire + restart the old key's tokens fail
  and the new key's verify; JWKS contains no private material.
  Retirement policy: ID-token TTL 10 min + 15 s tolerance → wait
  ≥ 15 min (access tokens are opaque and do not extend the window).
- KMS/HSM: **NOT VERIFIED** — abstraction + documented path only; no
  fake KMS written.

## Phase 5 — Hash-chain external anchor

- `lib/anchor.mjs` + `scripts/anchor-checkpoint.mjs`: Ed25519-signed,
  hash-linked checkpoints in `anchors/` (SQLite) and `anchors-pg/`
  (PostgreSQL), outside the anchored databases; dedicated anchor key,
  separate from OIDC keys.
- `scripts/verify-anchor.mjs`: INDEPENDENT verifier (reimplements
  both hash walks; imports no app chain code) checking chain
  consistency, every checkpoint signature + linkage, and head
  agreement.
- New suite `anchor.integration.test.ts` (3 tests) incl. the decisive
  one: rewrite history + recompute the whole chain (the app's own
  verification passes) → the independent verifier still fails on head
  agreement. Final state: both databases anchored, verifiers exit 0
  (evidence in docs/screenshots-v6/).
- External immutable storage: **NOT VERIFIED** — target + procedure
  documented in docs/backup-recovery.md.

## Phase 6 — Vendor integration readiness

- docs/integration-contracts.md §10: per-vendor production contracts
  (Qontak/WhatsApp OTP, Firebase Auth, CBN identity/subscription,
  email delivery, downstream services) — contract, auth, timeouts,
  retry, idempotency, error mapping, rate limits, observability,
  fail-closed fallbacks. No fake endpoints built; every vendor
  **NOT VERIFIED**; simulator remains labeled SIMULATED.

## Phase 7 — Docker

- Sandbox re-checked: no docker/podman binary, no socket. Dockerfile
  + docker-compose.yml statically revised (PG binding for app/IdP,
  depends_on with health conditions, non-root USER, build generates
  both clients) and YAML-parse validated. **NOT VERIFIED** — no
  container was built or run.

## Phase 8 — Dependency security audit

- `npm audit` and `npm audit --json` retried: still **403
  policy_denied** from the sandbox egress proxy (same as V5; attempts
  recorded). Vulnerability scanning: **NOT VERIFIED**.
- What WAS possible: lockfile v3, 653/654 packages carry integrity
  hashes (the exception is the workspace root entry);
  `npm outdated` (registry metadata reachable): every direct
  dependency is at its wanted version — newer majors exist (Next 16,
  React 19, Prisma 7, Tailwind 4, Vitest 5, ESLint 10, TS 7) and were
  NOT adopted (no major swaps without compatibility testing); no
  deprecated top-level packages; manual unused-dependency analysis
  found none (config-consumed tools — @types/*, postcss, tailwind,
  eslint-config-next — are used via config files).

## Phase 9 — Comprehensive E2E

- New `tests/e2e/final-journey.spec.ts`: the 16-step scenario —
  browser steps 1–12 executed in one continuous session (DramaHits →
  portal login → callback → PasarGames SSO → diCBN SSO → consent
  update → audit record + in-app chain verification → CBN link →
  Tier 2 → entitlements → all three clients read Tier 2 → session
  revoked → access rejected 401). Steps 13–14 (provider restart,
  state consistency) are covered by the durability suite + the
  process-level reliability run; step 15's external half by the
  anchor verifier; step 16 (restore + re-verify) by the V6
  backup/restore + verifier evidence.
- Failure scenarios: DB unavailable, provider unavailable, client
  unavailable, invalid signature, token replay, expired token,
  consent race, concurrent writes, invalid configuration, missing
  secret, key rotation — covered by the V5 failure-injection suite
  (re-run: 10/10 PASS on clean ports), the OIDC negative suites, the
  PG concurrency suites, the env unit tests, and the V6 suites above;
  nothing was re-implemented where an existing suite already proves
  the scenario.
- Two full-suite-only failures were traced and fixed (the spec passed
  standalone from the start): (a) cross-spec interference — a sibling
  spec's IdP mid-shutdown answering the startup probe, then dying
  mid-journey; the final-journey `ensureServer` now requires the
  server to still answer after 7 s (beyond every server's 5 s
  force-exit guard) before reusing it; (b) a shared-fixture collision
  — the journey originally linked CBN-66666664, the consumer-portal
  spec's fixture, and duplicate-identity prevention correctly refused
  the second link; the journey now uses its own CBN ID. Final full
  suite: **Playwright 13/13**.

## Phase 10 — Performance & reliability

- Load test re-run with identical parameters on the PG topology
  (docs/load-testing-report.md V6 section): OTP write p95
  3,485 → 63 ms (errors 2.5% → 0%), consent write p95 5,032 → 134 ms
  (errors 6.7% → 0%); reads within noise. **V5-M9 closed by
  measurement.**
- Reliability: provider SIGKILL/restart durability 5/5; database
  restart (readiness 503 → recovered 200 on app and IdP without
  process restarts); pool exhaustion (connection_limit=2, 24 heavy
  concurrent requests → all 200, queued internally); graceful
  shutdown (all children exit 0); failure-injection 10/10.
- Log scan re-run (V6 topology): PASS; the actual OIDC private-key
  fragment is absent from every captured V6 log.

## Phase 11 — Security audit

docs/security-review.md V6 addendum: F-01–F-11 all **Verified**
against V6 evidence; V5-M9 Verified (mitigated); new findings F-12
(chain-append retry insufficient on PG — fixed, Verified), F-13
(outbox idempotency race → 500 — fixed, Verified), F-14 (profile
derivation timing — Open, documented, fail-closed), F-15 (anchor log
per-database separation — Addressed); OIDC payload storage noted as
Accepted Risk (database = trust boundary).

## Phase 12 — Documentation & final state

- New: ADR-0013/0014/0015, docs/key-management.md,
  docs/final-technical-audit-v6.md, docs/v6-baseline-results.md,
  competition/v6-addendum.md. Updated: README, architecture,
  deployment, database-schema, backup-recovery, integration
  contracts, load-testing report, security review.
- Screenshots/evidence: docs/screenshots-v6/ (federated SSO, consumer
  portal, ecosystem, ops dashboard, hash-chain status + text evidence
  for PostgreSQL state, anchor verification on both databases, and
  the recovery test).
- Final regression (SQLite binding): typecheck clean, lint clean,
  Vitest 190 passed + 9 skipped (default env) / 199/199 (PG env set),
  Playwright 13/13, production build clean. On the PostgreSQL
  binding: Vitest 199/199, Playwright 12/12 (the final-journey spec
  was added after that run; it passes on SQLite and is
  binding-agnostic browser flow).
- Final state: SQLite DB seeded (demo default), PostgreSQL
  `nexusid_pg` seeded, both chains valid and anchored, production
  build in place, all servers stopped. PostgreSQL itself is left
  RUNNING on :5433 (data dir /tmp/pgdata-nexus) — it is sandbox
  infrastructure the next session needs; stopping it would also
  destroy its data dir's usefulness across the session boundary.

## Final Security Cleanup addendum (2026-12-08) — F-14 remediation & demo code removal

Not a V7: no new features, no architecture changes beyond ADR-0016.

- **F-14 → Verified** (ADR-0016): canonical environment resolution.
  The profile is pinned once per process at startup
  (`pinProfile()` → `NEXUS_PROFILE` in lib/env.mjs) before framework
  code loads; `resolveProfile()` is pin-first, so post-startup
  APP_ENV/NODE_ENV mutation (including Next.js setting
  NODE_ENV=production) cannot change a running process. Invalid
  APP_ENV/pin and pin↔APP_ENV conflicts fail startup in all five
  processes; run-all/federation resolve once and pass APP_ENV + pin
  explicitly to children. The session cookie Secure flag follows the
  canonical profile. New suite tests/unit/env-canonical.test.ts
  (15 tests, unit + process-level via scripts/profile-probe.mjs).
- **Demo switcher removed from the production build**: demo UI was
  extracted to src/components/demo-switcher.tsx; the new
  `npm run build:production` (scripts/build-production.mjs) excludes
  the demo API routes and swaps in null switcher components for the
  build, then restores sources. Production route inventory: 60 routes
  (standard build: 62), zero demo routes; bundle greps find no
  demo-login/demo-accounts references, no switcher strings, no real
  secrets, no private key material. Live production-profile checks:
  demo endpoints 404 even with demo query params/headers; startup
  refuses invalid APP_ENV (exit 1), pin conflicts (exit 1), and
  production + NEXUS_DEMO_MODE=true (exit 1). Dev/competition demo
  unchanged and smoke-tested (switcher admin login, OTP consumer
  journey, federated SSO 2/2 against run-all).
- **Regression vs V6 baseline**: Vitest default 205 passed + 9
  skipped (27 files; V6: 190 + 9, +15 new tests, none removed or
  weakened); Vitest PG modes 214/214 (PG suites and app-on-PG);
  Playwright 13/13 SQLite and 13/13 PostgreSQL (V6 PG run was 12/12
  before the final-journey spec existed); typecheck and ESLint
  clean; failure injection 9 PASS / 1 FINDING / 0 FAIL — the FINDING
  is the pre-existing, documented bare-`next start` instrumentation
  behavior (it did not reproduce in the V6 run and reproduced again
  here; `server.mjs` remains the enforced production entry and its
  equivalent check passes).
- **Environment note**: the sandbox reset wiped PostgreSQL again
  mid-cleanup; 16.16 was reinstalled from the local apt cache and the
  cluster re-initialized on :5433 exactly as before (DBs recreated,
  migrations 0001+0002 applied, nexusid_pg seeded, backup/restore
  cycle re-proven before the PG suites ran).
- Final state: both databases seeded, both hash chains anchored
  (verifiers exit 0, AT_CHECKPOINT), standard production build in
  place, all app servers stopped, PostgreSQL left RUNNING on :5433
  (data dir /tmp/pgdata-nexus). Engineering scope is frozen after
  this cleanup.
