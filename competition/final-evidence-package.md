# NEXUS-ID — Final Competition Evidence Package

**Date:** 2026-12-08 (Asia/Jakarta) · **Status:** FINAL — this document supersedes
`competition/technical-evidence.md`, `competition/architecture-explanation.md`, and
`competition/jury-qa.md`, whose figures are from the V1 prototype and are preserved
only as a historical record (each now carries a supersession notice at the top).
The version addenda (`competition/v2-addendum.md`, `v3-addendum.md`, `v4-addendum.md`,
`v6-addendum.md`, `competition/final-cleanup-addendum.md`) remain as the
version-by-version record; this document is the single consolidated jury-facing
summary of the finished system.

**Scope and ground rules.** NEXUS-ID is a competition prototype for the DIGDAYA
NEXUS Business Case Competition. Engineering scope is **FROZEN** after the Final
Security Cleanup (2026-12-08): no V7, no new features, no application code changes
were made for this package. Every figure below is quoted exactly from an executed
run recorded in a source document on disk; nothing is estimated, rounded, or
extrapolated. Where a source disagrees with another source, the disagreement is
flagged rather than silently resolved (see §9, note on the OTP p95 figure).
Anything that could not be executed in the sandbox is labeled **NOT VERIFIED**,
never claimed.

**Primary sources:** `docs/final-technical-audit-v6.md` (V6 audit),
`docs/v6-changelog.md` (V6 phase record + Final Security Cleanup addendum),
`docs/security-review.md` (finding register F-01–F-15 + cleanup addendum),
`docs/load-testing-report.md` (V5/V6 load tests), `docs/deployment.md`
(topology and profiles), `docs/competition-demo-script.md` (validated demo flow),
`docs/adr/0013`–`0016` (architecture decisions).

---

## 1. Executive summary

NEXUS-ID is a centralized identity management prototype: one identity, one consent
registry, and one derived entitlement model shared by three services — diCBN,
DramaHits, and PasarGames.id — with federated sign-on via a standards-aligned
OpenID Connect provider. It is built as a modular monolith (Next.js 14 App Router,
React 18, TypeScript strict, Prisma 5) with PostgreSQL as the primary runtime
database.

### Current verified figures (post–Final Security Cleanup, 2026-12-08)

| Check | Result | Source |
|---|---|---|
| Vitest, default env | **205 passed + 9 skipped, 27 files** | `docs/v6-changelog.md` (cleanup addendum) |
| Vitest, PostgreSQL modes | **214/214** (PG suites and app-on-PG) | `docs/v6-changelog.md` (cleanup addendum) |
| Playwright E2E, SQLite binding | **13/13** | `docs/v6-changelog.md` (cleanup addendum) |
| Playwright E2E, PostgreSQL binding | **13/13** | `docs/v6-changelog.md` (cleanup addendum) |
| TypeScript typecheck | Clean | `docs/v6-changelog.md` (cleanup addendum) |
| ESLint | Clean | `docs/v6-changelog.md` (cleanup addendum) |
| Production build (standard) | Clean — **16 pages / 45 API routes** | `docs/final-technical-audit-v6.md`; `docs/v6-baseline-results.md` |
| Production build (`build:production`) | Clean — **60 routes** (standard build: **62**; demo routes excluded) | `docs/v6-changelog.md` (cleanup addendum); `docs/security-review.md` (cleanup addendum) |
| Failure injection (V6) | **10/10 PASS** | `docs/final-technical-audit-v6.md` |
| Failure injection (cleanup re-run) | **9 PASS / 1 FINDING / 0 FAIL** — the FINDING is the pre-existing, documented bare-`next start` instrumentation behavior; the enforced entry `server.mjs` passes its equivalent check | `docs/security-review.md` (cleanup addendum) |
| Security findings | **F-01–F-14 Verified; F-15 Addressed**; OIDC payload storage **Accepted Risk** | `docs/security-review.md` (cleanup addendum) |
| Load test (write paths) | OTP write p95 **3,485 ms → 63 ms**, errors **2.5% → 0%**; consent write p95 **5,032 ms → 134 ms**, errors **6.7% → 0%** | `docs/load-testing-report.md` (V6 section) |

**Verdict, stated plainly: competition-demo ready — YES. Production-ready — NO.**
The remaining blockers are enumerated in §8 and are all external-access problems
(real vendor integrations, KMS/HSM key custody, Docker verification, npm audit,
external immutable anchor storage, PgBouncer), not untested application logic.

---

## 2. What the system is — and what it is not

**It is:**

- A working prototype that runs real code against a real database: domain rules
  (entitlement, consent, OTP, sync, policy, CBN), a consent registry with
  versioning and append-only history, an outbox with idempotency / exponential
  backoff / dead-letter queue / admin replay, policy gating, server-side PII
  masking, strict Zod validation, and a hash-chained audit trail — all executed
  and tested (see §6).
- A real OIDC identity provider (Authorization Code Flow + PKCE S256 only,
  RS256/JWKS/discovery, refresh-token rotation with family revocation on replay,
  RFC 7009 revocation and RFC 7662 introspection enabled) with three independent
  simulated client applications demonstrating genuine cross-client SSO.
- A consumer portal (`/my`) and an ecosystem page (`/ecosystem`) where
  entitlements are derived centrally at read time — there is no per-service
  entitlement state to drift.

**It is not:**

- A production system. Vendor integrations are **simulated and labeled** in the
  UI and in this package (see §3 and §9). No real WhatsApp message, Firebase
  token, CBN core-system call, or downstream delivery has ever occurred.
- A rebuild of DramaHits, PasarGames.id, or diCBN. Those services appear as
  simulated clients/mirrors that consume NEXUS-ID identity, consent, and
  entitlements.
- A claim about capacity beyond the sandbox. Load numbers were measured on a
  1.5-shared-CPU sandbox with all five processes on one host; they show the
  *shape* of the results (which paths serialize, where the ceiling was), not
  production throughput (`docs/load-testing-report.md` header).

---

## 3. Architecture in brief

- **Modular monolith** (ADR-0001): Next.js 14 App Router; `src/app` (pages and
  API routes) delegates to `src/server` (orchestration, adapters, Prisma) and
  `src/domain` (framework-free rules, unit-tested without a server or database).
- **PostgreSQL is the primary runtime database** (ADR-0013). The binding is
  env-driven (`NEXUS_DB_DRIVER` / `DATABASE_URL` scheme); SQLite is demoted to a
  dev/test adapter. Strict profiles require PostgreSQL. PostgreSQL 16.16 was
  verified for the data model, concurrency (6/6: 3 concurrency + 3
  transaction-rollback tests), and the full application regression
  (Vitest 199/199 on the PG binding in V6; 214/214 in the cleanup PG modes —
  see §6).
- **Durable OIDC provider state** (ADR-0014): provider state (codes, grants,
  refresh families, revocations) is persisted via a Prisma adapter
  (`OidcPayload` model, migration `0002_oidc_payload`) instead of in-memory
  state. Durability suite 4/4; process-level SIGKILL/restart run 5/5
  (`docs/v6-changelog.md`).
- **Canonical environment resolution** (ADR-0016, Final Security Cleanup):
  every entrypoint pins the profile once at startup into `NEXUS_PROFILE`
  (`pinProfile()` in `lib/env.mjs`) before framework code loads; the pin is
  authoritative, so post-startup environment mutation — including Next.js
  setting `NODE_ENV=production` during `app.prepare()` — cannot change a running
  process's profile. Invalid `APP_ENV`/pin values and pin↔`APP_ENV` conflicts
  fail startup in all five processes. See `competition/final-cleanup-addendum.md`.
- **Hash-chain anchoring:** `AuditLog` and `ConsentHistory` are hash-chained
  (SHA-256, `seq`/`prevHash`/`entryHash`) and additionally anchored to
  Ed25519-signed checkpoints stored outside the database, verified by an
  independent verifier that reimplements both hash walks and imports no app
  chain code. The decisive test — rewrite history *and* recompute the whole
  chain so the app's own check passes — is still caught by the external
  verifier (anchor suite 3/3; both databases anchored, verifiers exit 0,
  `AT_CHECKPOINT` — `docs/v6-changelog.md`).
- **Key management:** `KeyStore` abstraction with a rotation CLI; rotation
  tested end to end (pre-rotation tokens verify post-rotation; retiring the old
  key ends its tokens; JWKS serves public components only). KMS/HSM custody is
  **NOT VERIFIED** (abstraction + documented path only).
- **Demo isolation:** under strict profiles the demo surfaces are runtime-gated
  (V6, ADR-0015), and the production build excludes them structurally
  (cleanup, ADR-0016): `npm run build:production` removes the demo API routes
  and swaps the switcher module for null components — 60 routes vs 62 in the
  standard build, bundle greps zero, live 404 probes even with demo query
  parameters/headers. The development/competition demo is unchanged under an
  explicit development profile.

**Simulated components (labeled SIMULATED wherever they appear):**

| Component | Simulation | Real seam behind it |
|---|---|---|
| WhatsApp OTP delivery (Mekari Qontak) | Mock provider; demo code shown under a DEMO ONLY banner | `AuthProvider` contract; OTP lifecycle is real (CSPRNG 6-digit codes, HMAC-SHA-256 storage, 5 attempts, 5-min TTL, 30 s cooldown, 5 requests/15 min) |
| Firebase Auth | Adapter stub that refuses with a not-configured error without `FIREBASE_*` credentials | Documented Custom Token → ID Token sequence; tokens kept as separate references |
| CBN subscription check | Deterministic server-side rule (`CBN-` + 8 digits; even final digit = active) | Server-side-only check inside an admin-gated route; tier derived, never client-assigned |
| Email delivery | Simulated transport; verification *mechanics* are real (256-bit single-use tokens, HMAC digest stored, 15-min TTL, atomic consumption) | `docs/integration-contracts.md` §3 |
| Downstream services (DramaHits, PasarGames.id, diCBN) | Mirror rows in the same database with availability toggles | Outbox delivery pipeline (idempotency, backoff, DLQ, replay) |
| OIDC clients (ports 4101–4103) | Simulated client applications | Real `openid-client` 6.9.1 flows against the real provider (`oidc-provider` 9.16.1) |

---

## 4. Security findings register — F-01 to F-15

Status taxonomy (`docs/security-review.md`): **Verified** = a relevant test
passes; **Addressed** = code changed + evidence short of a full verification
test; **Accepted Risk** = documented, consciously carried; **Not Verified** =
could not be executed in this sandbox. Full detail, including the V2–V6
addenda, is in `docs/security-review.md`.

| ID | Severity | Status | Closure (evidence) |
|---|---|---|---|
| F-01 header-asserted role (`x-nexus-role`) | High | **Verified** | Header path deleted (V2, ADR-0007); actors resolved from server-issued sessions; forged-header tests green on both bindings |
| F-02 consent ownership (BOLA) | Medium | **Verified** | `requireOwnerOrAdmin` on consent read/mutations; cross-account attempt → 403, no state change |
| F-03 admin endpoint auth | Medium | **Verified** | Admin reads require authenticated ADMIN session (401/403/200 matrix in ops suite); demo-isolation suite proves no demo path mints an admin session under a strict profile |
| F-04 session-revocation ownership | Medium | **Verified** | Revocation verifies ownership against the authenticated actor |
| F-05 session expiry | Medium | **Verified** | `resolveActor` enforces expiry on every authenticated request; expired sessions transition to EXPIRED (audited) and are rejected 401 |
| F-06 hash-chain integrity | Medium | **Verified** | Hash-chained `AuditLog`/`ConsentHistory` (ADR-0008) + V6 external Ed25519 anchor + independent verifier |
| F-07 email ownership verification | Medium | **Verified (mechanics)** | Single-use 256-bit tokens, HMAC digest stored, 15-min TTL, atomic consumption. Delivery transport remains simulated → vendor NOT VERIFIED |
| F-08 authenticated admin/sync endpoints | Low | **Verified** | `sync/process` requires ADMIN; `session/revalidate` requires owner-or-admin |
| F-09 CSPRNG opaque token references | Low | **Verified** | All PII-derived references replaced with CSPRNG opaque values; only remaining `Math.random` uses are simulator/retry jitter |
| F-10 HMAC-SHA-256 OTP hashing | Low | **Verified** | OTP challenges store HMAC-SHA-256(code) keyed by `OTP_HMAC_SECRET`, verified with `timingSafeEqual` |
| F-11 OIDC revocation/introspection | Low | **Verified** | RFC 7009 revocation + RFC 7662 introspection enabled (V4 continuation; `oidc-provider` v9 ships them off by default); discovery advertises both; oidc-negative suite green; revocation survives provider restart |
| F-12 hash-chain append retry exhaustion on PG | Medium | **Verified (fixed)** | Per-chain in-process append serialization + 30 jittered retries; previously failing test passes on PG |
| F-13 outbox idempotency race → HTTP 500 | Medium | **Verified (fixed)** | Unique-constraint hit treated as the intended duplicate no-op; load re-run after fix: consent-write errors 0% |
| F-14 profile-derivation timing | Low | **Verified (fixed — Final Security Cleanup)** | Canonical resolution, ADR-0016; 15 new tests; live startup-failure checks. See `competition/final-cleanup-addendum.md` |
| F-15 anchor logs per-database | Low | **Addressed** | Anchor CLIs accept `--anchors-dir`; delivered state keeps `anchors/` (SQLite) and `anchors-pg/` (PostgreSQL) separate, each verified |
| OIDC payload storage in main DB | Info | **Accepted Risk** | Prisma adapter stores provider payloads (incl. refresh-token material, as serialized by oidc-provider) in the primary database — inherent to the library's persistence design; database is already the trust boundary; payloads never logged |

No finding is Open. The V1 audit's High finding (F-01) was closed in V2 by
replacing the header-asserted actor model with session-based actor resolution —
not by re-labeling it.

---

## 5. Federated SSO journey (what the jury can watch)

The OIDC provider runs at issuer `http://localhost:4100` (discovery at
`/.well-known/openid-configuration`); the three simulated clients run on
ports 4101 (diCBN), 4102 (DramaHits), 4103 (PasarGames.id). SSO works because
the session cookie is scoped to the `localhost` host and cookies are not
port-bound, so the provider on its own port reads the same session created
when the user logged in via a client.

The 16-step final journey (`tests/e2e/final-journey.spec.ts`, Playwright
13/13) runs in one continuous browser session: DramaHits → portal login →
callback → PasarGames SSO → diCBN SSO → consent update → audit record +
in-app chain verification → CBN link → Tier 2 → entitlements → all three
clients read Tier 2 → session revoked → access rejected 401. Provider
restart/state-consistency steps are covered by the durability suite and the
process-level reliability run; the anchor half by the anchor verifier; the
restore half by the backup/restore evidence (`docs/v6-changelog.md` Phase 9).

Negative federation coverage (9 tests, `tests/integration/oidc-negative.integration.test.ts`):
authorization-code replay, invalid audience / cross-client code binding
(PasarGames credentials reject DramaHits codes and tokens; a cross-client
exchange attempt does not burn the rightful owner's code), token revocation
(revoked access token → userinfo 401, introspection `active:false`; revoked
refresh token → `invalid_grant`), full RP-initiated logout, expired/revoked
IdP session detours. The OIDC integration suite is 22 tests against the real
provider (discovery, JWKS, redirect-URI, implicit-flow rejection, PKCE, state,
nonce, manual signature verification + tampering, expired tokens).

Consent gating is server-side: the `marketing` scope cannot enter a grant
unless central consent is GRANTED at grant time (the consent POST handler
re-checks the registry — a direct-POST bypass was found by tests and fixed in
V4), and claims are recomputed live at userinfo, so revocation is effective on
already-issued access tokens.

Screenshot: `../docs/screenshots-v6/federated-sso-dramahits.png`

---

## 6. Test evidence

All figures below are the final post-cleanup regression figures from
`docs/v6-changelog.md` (Final Security Cleanup addendum). No test assertion
was removed or weakened at any point in V1–V6 or the cleanup; the cleanup
added 15 new tests and removed none.

| Suite | Result |
|---|---|
| Vitest, default env | **205 passed + 9 skipped, 27 files** (V6: 190 + 9, 26 files; +15 new env-canonical tests) |
| Vitest, PostgreSQL modes | **214/214** (PG suites + app-on-PostgreSQL) |
| Playwright, SQLite binding | **13/13** |
| Playwright, PostgreSQL binding | **13/13** (V6 PG run was 12/12, before the final-journey spec existed) |
| Typecheck / ESLint | Clean |
| Production build | Clean — 16 pages / 45 API routes (standard); 60 routes (production build, demo routes excluded) |
| Failure injection | V6: 10/10 PASS. Cleanup re-run: 9 PASS / 1 FINDING / 0 FAIL (pre-existing bare-`next start` behavior; `server.mjs` entry passes) |
| PostgreSQL suites | 6/6 (3 concurrency + 3 transaction-rollback) on PostgreSQL 16.16 |
| OIDC durability | 4/4 (instance restart); process SIGKILL/restart 5/5 |
| Demo isolation (negative) | 6/6 under production profile (flag on, query/header attempts) |
| Anchor verification | 3/3 incl. full-recompute tamper detection; both databases anchored, verifiers exit 0 (`AT_CHECKPOINT`) |
| Key rotation | Full flow green (pre-rotation tokens verify post-rotation; retire ends them; JWKS public-only) |

**What was NOT re-run on PostgreSQL in full:** nothing material remains
unrun — V6 made the full regression runnable on the PG binding (Vitest
199/199, Playwright 12/12 at that point; 214/214 and 13/13 after the
cleanup). The earlier V4 limitation (app suites bound to the SQLite client)
was closed by ADR-0013.

**Seed state at handover:** both databases seeded (SQLite demo DB and
PostgreSQL `nexusid_pg`; 13 accounts incl. the seeded ADMIN Nadia
Prameswari), both hash chains valid and anchored, production build in place,
application servers stopped, PostgreSQL left running on :5433 (sandbox
infrastructure, data dir `/tmp/pgdata-nexus`) — `docs/v6-changelog.md`.

---

## 7. Performance comparison — V5 (SQLite) vs V6 (PostgreSQL)

Same script (`scripts/load-test.mjs`), same scenarios, request counts, and
concurrency, re-run on the V6 PostgreSQL-primary topology; run 2 reported
after the F-13 fix. Source: `docs/load-testing-report.md` (V6 section).

| Scenario | V5 SQLite p95 | V6 PG p95 | V5 errors | V6 errors | V5 rps | V6 rps |
|---|---|---|---|---|---|---|
| OTP request (write) | 3,485 ms | **63 ms** | 2.5% | **0%** | 5.6 | **130.1** |
| Consent write toggle | 5,032 ms | **134 ms** | 6.7% | **0%** | 4.7 | **61.5** |
| OIDC discovery | 28 ms | 49 ms | 0% | 0% | 1,393.9 | 1,250.3 |
| OIDC JWKS | 6 ms | 5 ms | 0% | 0% | 2,648.3 | 2,892.2 |
| App health | 75 ms | 73 ms | 0% | 0% | 276.1 | 266.6 |
| Session validation | 79 ms | 90 ms | 0% | 0% | 193.5 | 168.8 |
| Ecosystem entitlements | 70 ms | 95 ms | 0% | 0% | 235.9 | 152.6 |
| Consent read | 96 ms | 76 ms | 0% | 0% | 187.7 | 194.2 |
| Admin dashboard | 309 ms | 392 ms | 0% | 0% | 36.7 | 34.5 |

**Finding V5-M9 (SQLite single-writer ceiling) is closed by measurement:**
OTP writes ~55× faster at p95 with ~23× the throughput, consent writes
~38× faster with ~13× the throughput, both error rates zero. Reads are
within sandbox noise or slightly slower (a network round-trip per query
replaces an in-process file read); the admin dashboard remains the most
expensive read in both versions and is query-bound, not storage-bound.
Reliability on the same topology: provider SIGKILL/restart 5/5; database
restart recovered (readiness 503 → 200, no process restarts); pool
exhaustion at `connection_limit=2` with 24 heavy concurrent requests → all
200; graceful shutdown, all children exit 0.

> **Source discrepancy flagged, not hidden:** `docs/security-review.md`
> (V6 addendum, V5-M9 row) states the OTP p95 as "3,485 ms → 74 ms", while
> the load-test table in `docs/load-testing-report.md`, the V6 audit
> (`docs/final-technical-audit-v6.md`), and the V6 changelog all state
> **63 ms**. This package uses **63 ms**, the figure in the primary
> measurement table and in two of the three citing documents.

---

## 8. Competition demo readiness

**Ready.** The full demo journey is documented step by step in
`docs/competition-demo-script.md` (20 steps: identity & registration,
consent, Tier 2 via server-side verification, revocation & synchronization,
proof, plus the V3 consumer-portal and ecosystem beats). How to run it:

```bash
npm install
npm run db:setup        # pristine seed: 13 users (incl. ADMIN Nadia Prameswari)
npm run dev             # http://localhost:3000 — or: npm run build && npm run start
node scripts/run-all.mjs   # full topology: app :3100, OIDC provider :4100,
                           # clients diCBN :4101, DramaHits :4102, PasarGames :4103
```

- **The demo is a development-profile activity** (ADR-0016): the demo account
  switcher and on-screen demo codes exist only in the standard build under a
  non-strict profile (`APP_ENV=development`, `NEXUS_DEMO_MODE=true`). If the
  switcher is missing, you are looking at a production artifact or a strict
  profile — that is the security boundary working as designed.
- **Demo admin:** sign in as the seeded ADMIN **Nadia Prameswari** via the
  demo account switcher on `/auth`; it issues a real server session (no role
  header exists anymore). Admin surfaces (`/accounts`, sync processing/replay,
  `/audit`) require that session; consent steps work as the journey user
  themselves.
- **Demo journey highlights:** wrong OTP rejected 401 before the correct code
  grants Tier 1; CBN link `CBN-12345678` (even final digit) derives Tier 2
  while `CBN-12345671` (odd) stays Tier 1; suspending the CBN relationship
  removes Tier 2 entitlements immediately everywhere, including
  `/ecosystem`; revoking Marketing Communication turns the session-claims
  badge STALE and blocks marketing (`DISABLED_FAIL_CLOSED`) while
  transactions continue under their own integrity controls; the DLQ/replay
  cycle and Scenario D are demonstrable live.
- **V6 screenshots** (current, in `../docs/screenshots-v6/`):
  `federated-sso-dramahits.png`, `consumer-portal-overview.png`,
  `ecosystem.png`, `ops-dashboard.png`, `security-hash-chain-status.png`,
  plus text evidence `hash-chain-verification.txt`,
  `hash-chain-verification-postgresql.txt`, `postgresql-state.txt`,
  `recovery-test.txt`. (The V1 screenshots in `competition/evidence/` show
  mid-scenario V1 data and are superseded; they are retained as a historical
  record only.)

---

## 9. Production readiness assessment — NOT READY

The system is **explicitly not production-ready**. The blockers, in order:

1. **Real vendor integrations do not exist.** WhatsApp OTP (Mekari Qontak),
   Firebase Auth, CBN core API, email delivery, and downstream services are
   simulated. Production contracts are documented to production depth
   (`docs/integration-contracts.md` §10), but no vendor has been connected and
   no credential exists. Webhook signature/replay protection exists only as a
   designed contract, not implemented code.
2. **KMS/HSM key custody is NOT VERIFIED.** Signing keys are demo-managed
   files; the `KeyStore` abstraction and rotation procedure exist, but no KMS
   or HSM was reachable in the sandbox.
3. **Docker/container deployment is NOT VERIFIED.** No Docker binary exists in
   the sandbox; the Dockerfile and compose file were statically revised and
   YAML-parse validated only — no container was built or run.
4. **Dependency vulnerability scanning is NOT VERIFIED.** `npm audit` is
   blocked by the sandbox egress policy (403 `policy_denied`, re-attempted in
   V5 and V6). What was checked instead: lockfile v3 with integrity hashes on
   653/654 packages, `npm outdated` showing every direct dependency at its
   wanted version, no deprecated top-level packages, no unused direct
   dependencies found by manual analysis.
5. **External immutable anchor storage is NOT VERIFIED.** Checkpoints live in
   local `anchors/` / `anchors-pg/` directories; the external target and
   procedure are documented in `docs/backup-recovery.md`.
6. **PgBouncer is NOT VERIFIED.**
7. **Demo surfaces must be deleted, not merely gated, for real production.**
   The production build structurally excludes them (ADR-0016), but the demo
   switcher still exists in the codebase; under strict profiles it is
   unreachable, and the demo OTP/email `demoCode`/`demoToken` fields remain in
   shared auth routes as profile-gated fields.

Beyond the blockers: the pitch decks (`pitch-deck.pptx`, `pitch-deck-v2.pptx`)
were verified only in LibreOffice, not in genuine Microsoft PowerPoint; the
V1/V2 decks carry outdated figures and are superseded by this package for
evidence purposes (deck files themselves were not modified in this package).

---

## 10. Verified vs NOT VERIFIED

| Area | Status |
|---|---|
| Application behavior (domain rules, consent, OTP lifecycle, outbox, policy, masking, validation, audit) | **Verified** — 205 + 9 Vitest, 13/13 Playwright on both bindings |
| Federated OIDC (provider, clients, SSO, revocation, negative cases) | **Verified** — 22-test OIDC suite + 9 negative tests + durability 4/4 |
| PostgreSQL primary runtime (data model, concurrency, full regression) | **Verified** — 214/214 PG modes; PG 16.16 |
| Hash-chain anchoring + independent verifier | **Verified** — anchor suite 3/3; both DBs `AT_CHECKPOINT` |
| Key rotation | **Verified** — rotation suite green |
| Backup/restore | **Verified** — restore proven into a separate DB with chain verification (V5; re-proven on the V6 16-table schema) |
| Failure injection / reliability | **Verified** — 10/10 (V6); 9 PASS / 1 documented FINDING / 0 FAIL (cleanup) |
| Environment profiles / fail-fast startup | **Verified** — incl. 15 env-canonical tests + live startup-failure checks |
| Demo isolation from production | **Verified** — runtime gate + structural build exclusion, negative suite + live 404 probes |
| Real vendor integrations (Qontak, Firebase, CBN, email delivery, downstream) | **NOT VERIFIED** — simulated, labeled |
| KMS/HSM | **NOT VERIFIED** |
| Docker | **NOT VERIFIED** |
| npm audit vulnerability scan | **NOT VERIFIED** (egress 403 `policy_denied`) |
| External immutable anchor storage | **NOT VERIFIED** |
| PgBouncer | **NOT VERIFIED** |
| Genuine Microsoft PowerPoint rendering of the pitch decks | **NOT VERIFIED** |

---

## 11. Known limitations (stated, not hidden)

- Vendor integrations are simulated (see §3); webhook signature/replay
  protection is a designed contract only.
- The OIDC provider's signing keys are demo-managed files (0600,
  git-ignored); production requires KMS/HSM-held keys with rotation.
- Demo OTP/email fields (`demoCode`/`demoToken`) remain in shared auth routes
  as profile-gated fields; the auth page's demo OTP display block remains in
  the bundle but renders only a server-supplied `demoCode`, which strict
  profiles never issue.
- Load numbers are sandbox measurements (1.5 shared CPUs, one host), not
  production capacity claims.
- The admin dashboard is the most expensive read (p95 392 ms on PG); it
  aggregates counts and chain verification per request — fine for a demo admin
  console, a production deployment would cache or paginate it.
- Full authorization-code token-exchange load was never measured (each exchange
  needs a browser-driven login); discovery + JWKS — the hot read paths of every
  federated login — were loaded instead.
- The bare-`next start` instrumentation behavior (Next logs a validation throw
  and may keep serving) is a known, documented quirk; the enforced production
  entry is `server.mjs` (`npm run start`).

---

## 12. Document map

| Document | Role |
|---|---|
| This file | Consolidated final evidence — **current** |
| `competition/final-cleanup-addendum.md` | Final Security Cleanup (F-14, demo exclusion, freeze) |
| `competition/v6-addendum.md` | V6 changes in jury terms |
| `competition/v4-addendum.md`, `v3-addendum.md`, `v2-addendum.md` | Version addenda |
| `competition/technical-evidence.md`, `architecture-explanation.md`, `jury-qa.md` | V1 originals — **superseded, historical record only** |
| `competition/pitch-deck.pptx`, `pitch-deck-v2.pptx` | Decks — V1/V2 figures, **outdated for evidence**; not modified by this package |
| `docs/final-technical-audit-v6.md` | V6 final audit |
| `docs/security-review.md` | Finding register F-01–F-15 + cleanup addendum |
| `docs/v6-changelog.md` | V6 phase record + cleanup addendum (final figures) |
| `docs/load-testing-report.md` | V5/V6 load tests |
| `docs/competition-demo-script.md` | Validated 20-step demo script |
| `docs/deployment.md` | Topology, profiles, run-all |
| `docs/integration-contracts.md` | Per-vendor production contracts (§10) |
| `docs/adr/0013`–`0016` | PG primary, OIDC durability, demo isolation/anchoring, canonical env |

*End of package. Engineering scope frozen 2026-12-08 after the Final Security
Cleanup. No application code was changed for this package.*
