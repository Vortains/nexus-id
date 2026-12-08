# NEXUS-ID — Security Review

**Date:** 2026-12-08 (Asia/Jakarta). Companion to `docs/final-technical-audit.md`; finding IDs (F-xx) match that document. Reviewed against the Vortains `cybersecurity-anti-fraud`, `auth-identity-authorization`, and `backend-engineering-integration` skills (OWASP API Security / ASVS patterns).

## Verdict in one paragraph

The prototype's *internal* security logic — policy gating, server-side tier derivation, consent fail-closed rules, OTP lifecycle, idempotent event processing, PII masking — is correctly implemented and was verified by live execution, including negative tests (403/401/422 responses). Its *identity assurance* layer is deliberately simulated: there is no authenticated session, so authorization decisions consume a self-asserted role header. That single fact (F-01) caps the security posture of the running demo regardless of how correct the downstream checks are, and it is why this system must not be described as production-ready.

## What was verified live (evidence)

| Control | Evidence (production build, 2026-12-08) |
|---|---|
| Admin actions denied without role | `link-cbn`, `verify-identity`, `eligibility`, service toggle with no role header → **403 `POLICY_DENIED`** |
| DLQ replay denied without admin | `POST /api/sync/replay` no role → **403**; with ADMIN after service restore → `PROCESSED` |
| Invalid OTP rejected | Wrong code → **401 `OTP_INVALID_CODE`**; attempts/expiry enforced in `src/domain/otp.ts` |
| Mass assignment blocked | Eligibility body `{status, verifiedByServer:true}` → **422 `VALIDATION_FAILED`** (Zod `.strict()` on all POST routes) |
| Tier 2 cannot be claimed client-side | Inactive CBN id → server check `active:false`, tier stays 1; `verifiedByServer` set only server-side |
| Marketing fails closed | After revocation, Scenario D evaluation → `DISABLED_FAIL_CLOSED` even though the session snapshot still said GRANTED |
| Payments never fail open | `evaluateTransactionAllowed` requires auth + payment verification + fraud + order integrity, independent of consent state |
| PII masked in admin surfaces | Account list shows `+62 ****-****-*111`; audit export for the journey user contains no OTP code and no raw phone |
| Secrets hygiene | `.env` holds only `DATABASE_URL` and `NEXUS_DEMO_MODE`; no Firebase keys present, adapter refuses accordingly; OTP stored hash-only, never logged |

## Findings by theme

### Authentication
- OTP lifecycle is the strongest component: CSPRNG 6-digit codes (`randomInt`), SHA-256 hash-only storage, `timingSafeEqual` comparison, 5 attempts, 5-minute TTL, 30 s resend cooldown, 5 requests/15 min per phone (`src/domain/otp.ts`, `src/server/auth.ts`).
- **F-10 (Low):** fast unsalted hash — switch to HMAC(server secret) in production.
- **F-07 (Medium):** email "magic link" sign-in performs no ownership proof yet issues a session and returns the unmasked record. Simulated and labeled; the real control (single-use expiring token delivered to the mailbox) does not exist yet.
- **F-09 (Low):** mock token refs are derived from a base64 phone prefix — token identifiers must be opaque.
- Firebase: the adapter boundary is correct (custom token ≠ ID token, `verifyIdToken(..., true)` documented), but Firebase itself is **not integrated**; no JWT is ever issued, verified, or stored by this prototype. Session state is a database row plus a client-side demo context (`localStorage` holds the serialized user profile, not a credential).

### Authorization
- **F-01 (High, by-design):** role is self-asserted via `x-nexus-role` header. All policy checks downstream of it are sound but rest on an unauthenticated input. Production requirement: resolve role from a verified session/JWT server-side; remove the header path entirely.
- **F-02 (Medium):** consent grant/revoke endpoints check nothing about the caller — BOLA-class gap (OWASP API #1). Bind mutations to the account owner or an admin.
- **F-03 (Medium):** admin read endpoints unauthenticated; `VIEW_ADMIN_DATA` policy action defined but unused.
- **F-04 (Medium):** session-revocation "ownership" is asserted (`isOwnResource: role === "USER"`), not verified.
- Positive: the policy function itself is default-deny, pure, unit-tested (10 policy/masking tests), and consistently consulted by every admin *mutation* route.

### Session management
- **F-05 (Medium):** `expiresAt` is written but never enforced; `EXPIRED` status is never assigned. Revocation works and is audited + propagated via outbox events.
- Claims snapshots are handled correctly as *non-authoritative*: staleness is detected against the central registry and revalidation copies truth into the snapshot — the ADR-0005 design holds in code and in live tests.

### Data protection
- Masking is server-side and default-on for admin serialization; guest IDs are pseudonymous hashes; sync payloads and audit details are PII-free by construction and by the live scan performed in this audit.
- **F-06 (Medium):** audit/consent-history integrity is convention-only (mutable tables, free-string actor, no hash chain). Non-repudiation is therefore not achievable in this build.

### Input handling & platform
- Zod strict schemas on every POST body; RFC 9457 problem responses; Prisma parameterized queries throughout (no string-concatenated SQL found).
- Informational gaps for production: no security headers (`next.config.mjs` empty — add CSP/HSTS/`X-Content-Type-Options`), no rate limiting beyond OTP endpoints, no CORS policy decisions to make (same-origin demo).

## Priority order for any future production hardening

1. Real authenticated sessions; role from verified token; delete the header actor model (closes F-01, enables closing F-02/F-03/F-04).
2. Enforce session expiry + revocation checks on every request (F-05).
3. Real vendor integrations behind the existing adapter seams (Firebase Admin SDK, Mekari Qontak, CBN core API).
4. Append-only/hash-chained audit storage with authenticated actor identity (F-06).
5. HMAC OTP hashing, opaque token refs, security headers, broader rate limiting (F-09/F-10, informationals).

---

## V2 addendum — 2026-12-08 (Prototype V2 upgrade)

The hardening order above was executed for items 1, 2, and 4. The original
V1 findings text is preserved unchanged for the audit record; their status
is now:

| ID | V2 status | How it was closed |
|---|---|---|
| F-01 (High) | **Addressed** | The `x-nexus-role` header path is deleted. Actors are resolved from server-issued sessions (opaque token, SHA-256 hash stored, HttpOnly cookie); role comes from the account record (`User.role`). See ADR-0007. A demo account switcher issues real sessions for seeded accounts (demo-mode only, audited). Regression tests: forged header with no session → 401; forged header on a USER session → still 403. |
| F-02 (Medium) | **Addressed** | Consent GET/POST/revoke enforce `requireOwnerOrAdmin`: owner or ADMIN only. Cross-account attempt → 403 and no state change (tested). |
| F-03 (Medium) | **Addressed** | `GET /api/accounts`, `/api/accounts/[id]` (owner-or-admin), `/api/audit`, `/api/sync` all require an authenticated ADMIN session; `VIEW_ADMIN_DATA` is now enforced. Unauthenticated → 401, non-admin → 403 (tested). |
| F-04 (Medium) | **Addressed** | Session revocation verifies ownership against the authenticated actor (`actor.userId === target`), not the asserted role. |
| F-05 (Medium) | **Addressed** | `resolveActor` enforces expiry on every authenticated request: expired ACTIVE sessions transition to EXPIRED (audited `SESSION_EXPIRED`) and are rejected with 401 (tested, including the DB state transition). |
| F-06 (Medium) | **Addressed** | `AuditLog` and `ConsentHistory` are hash-chained (`seq`/`prevHash`/`entryHash`, SHA-256) with no update/delete paths in app code; `GET /api/audit/integrity` + the Audit UI verify both chains. Tamper test: edit → detected at the exact row → restore → valid. See ADR-0008. |
| F-08 (Low) | **Addressed** | `sync/process` requires ADMIN (`PROCESS_SYNC`); `session/revalidate` requires owner-or-admin; `sync/simulate` requires an authenticated actor. |
| F-07, F-09, F-10 | **Still open** | Email magic link remains a labeled simulation without mailbox proof; mock token refs still derive from a base64 phone prefix in the mock adapter (session tokens themselves are now opaque random values); OTP hashing is still fast SHA-256 (attempt/TTL mitigations unchanged). These are demo-acceptable and documented in `docs/implementation-limitations.md`. |

One design correction emerged from the V2 tests themselves: `AuditLog.userId`
initially kept its V1 foreign key (`onDelete: SetNull`), which meant
deleting a user silently rewrote audit rows and broke the new hash chain.
The relation was removed — audit rows must survive account deletion
unchanged (ADR-0008).

**The verdict is unchanged in kind:** the *identity assurance* layer is now
real inside the prototype's own session model, but the vendor integrations
remain simulated and there is still no production identity provider,
transport security configuration, or external audit anchor. NEXUS-ID V2 is
a hardened competition prototype, **not a production system**.

## V3 addendum — consumer portal surface

V3 adds a second, consumer-facing surface on the **same** security model; nothing from the V2 verdict changes in kind.

- **New APIs** (`/api/me/*`, 10 routes) resolve the actor from the session via `requireActor` and scope every query to `actor.userId`. They accept **no userId parameter**, so there is no identifier for a client to tamper with. Route-level tests prove a consumer session receives only its own overview, profile, sessions, and ecosystem view.
- **Profile writes** use a strict Zod allowlist (display name only). Submissions carrying `role`, `tier`, or verification flags are rejected 422 — tier and verification remain server-derived, exactly as in the admin surface.
- **Session management** is owner-scoped: revoking another account's session id returns 404 (existence is not leaked), and "revoke others" never touches other accounts' sessions.
- **Linking** reuses the existing verification flows (OTP, simulated magic link, simulated CBN check) and the simulator's fault modes; an identity already linked to another account is rejected 409 on all three providers. Unlinking cannot remove a guest's only sign-in method or an account's last sign-in method, and unlinking CBN terminates the customer relationship (dropping Tier 2 at the next read).
- **Admin surface unchanged**: all V2 ADMIN gates stand; an E2E test proves a consumer session is rejected by admin pages and APIs.
- **One V2-era defect found and fixed during V3**: concurrent hash-chain appends could claim the same `seq` (see ADR-0009). `seq` is now unique on both chains and appends retry on conflict; tamper evidence is strictly stronger than in V2.
- **Still open**: F-07 (email magic link is a labeled simulation without mailbox proof — this now also covers portal email linking), F-09, F-10. Vendor integrations remain simulated. **Not production-ready.**

## V4 addendum — F-07, F-09, F-10 addressed; federation surface reviewed

V4 closes the three findings that remained open after V3. The V1–V3 text
above is preserved for the audit record; the current status is:

| ID | V4 status | How it was addressed |
|---|---|---|
| F-07 (Medium) | **Addressed** | Email sign-in and portal email linking are now gated by real ownership verification: single-use 256-bit tokens, only an HMAC-SHA-256 digest stored (`EMAIL_VERIFICATION_SECRET`), 15-minute TTL, issuance rate limits (30 s cooldown, 5 per 15 min), superseding on re-issue, expired tokens burned on presentation, atomic single-consumption (concurrent double-spend yields exactly one success — tested), LINK tokens bound to the owning account. Delivery remains **simulated** (demo token surfaced in a DEMO ONLY box, like the OTP pattern); the verification mechanics are real. The old one-step `/api/auth/email` route is deleted. Tests: `tests/unit/email-verification.test.ts`, `tests/integration/security-v4.integration.test.ts`, adapted Playwright flows. See `docs/integration-contracts.md` §3. |
| F-09 (Low) | **Addressed** | Every PII-derived token/reference was replaced with CSPRNG opaque values: the mock provider's custom/ID token references (`src/server/auth.ts`, formerly base64-of-phone), session-token references in `createSession` and the revalidate route (`crypto.randomBytes`), seed references, and the auth page's guest device seed (`crypto.getRandomValues`). The only remaining `Math.random` in the codebase is simulator latency jitter, which is not a token. A regression test asserts reference format (no decodable PII) and pairwise uniqueness. |
| F-10 (Low) | **Addressed** | OTP challenges now store HMAC-SHA-256(code) keyed by `OTP_HMAC_SECRET` over `phone:code` (`src/domain/otp.ts`), verified with `crypto.timingSafeEqual`. A clearly-labeled dev-only fallback secret exists for local demo runs; it logs a warning on first use and is documented as non-production in `.env.example` and `docs/deployment.md`. Attempt/TTL/cooldown mitigations are unchanged. A tamper test proves a digest computed under a different key never verifies. |

New surface reviewed in V4 — the OIDC federation (ADR-0010):

- **Provider**: `oidc-provider` (certified library) rather than hand-rolled
  protocol code; Authorization Code + PKCE S256 only for registered
  clients, exact redirect-URI matching, RS256/JWKS, 10-minute
  access/ID tokens, refresh rotation on every use with grant-family
  revocation on replay (all integration-tested, including wrong-verifier,
  state/nonce mismatch via `openid-client`, implicit-flow refusal, and
  unregistered redirect URIs).
- **SSO bridge**: the provider resolves the existing NEXUS-ID session
  cookie server-side (hash lookup, ACTIVE + unexpired) and never accepts
  asserted identity from the browser. The auth portal only honors
  `return_to` values whose origin is the configured OIDC issuer.
- **Consent gating is server-side**: the `marketing` scope cannot enter
  a grant unless the central consent is GRANTED at grant time — the
  consent POST handler re-checks the registry (a direct-POST bypass
  attempt is covered by test), and claims are recomputed live at
  userinfo, so revocation is effective on already-issued access tokens.
- **Client secrets** are held in environment variables with labeled
  dev-only fallbacks; clients are confidential (`client_secret_basic`).
- **Demo key management**: the RS256 signing key is a generated demo
  keypair in `oidc/keys/jwks.json` (0600, git-ignored). Production
  requires KMS/HSM-held keys with rotation — documented, not implemented.

**Verdict, unchanged in kind:** the prototype's identity, consent, and
now federation mechanics are real and tested; vendor integrations remain
simulated, the OIDC provider's protocol state is in-memory, signing keys
are demo-managed, and there is still no transport-security or production
secret-management story. **Not production-ready.**

## V4 continuation note — one configuration gap found and closed

The continuation audit (2026-12-08) found that **token revocation did
not exist in the running provider**: `oidc-provider` v9 ships
`features.revocation` (and `features.introspection`) disabled by
default, and the V4 configuration had not enabled them — despite the
V4 text above and ADR-0010 speaking of revocation/introspection as
available checks. No finding above changes status (F-01–F-10 are as
recorded), but the register gains this entry for accuracy:

| ID | Continuation status | Detail |
|---|---|---|
| F-11 (Low, configuration) | **Addressed** | RFC 7009 revocation + RFC 7662 introspection enabled in `oidc/provider.mjs`; discovery now advertises both endpoints. Regression coverage in `tests/integration/oidc-negative.integration.test.ts`: revoked access token → userinfo 401 and introspection `active:false`; revoked refresh token → `invalid_grant`; plus authorization-code replay, cross-client audience/code binding, full RP-initiated logout, and expired/revoked NEXUS-ID session detours. See ADR-0010 addendum and `docs/v4-changelog.md`. |

---

## V5 addendum — operational security (2026-12-08)

Scope: environment/secret management, deployment hardening, logging
hygiene, and a regression re-audit of F-01–F-11 against the running
code (not a copy of earlier claims). Full audit:
`docs/V5-INFRASTRUCTURE-AUDIT.md` (Critical 0, High 3, Medium 8,
Low 5 at Phase-1 baseline).

### V5 findings and their state

| ID | Severity | State | Evidence |
|---|---|---|---|
| V5-H1 secrets could silently fall back to published DEV-ONLY values in any environment | High | **Addressed** | `lib/env.mjs` profiles + strict fail-fast validation (ADR-0012); unit tests `tests/unit/env.test.ts` (10); failure tests prove provider AND app (via server.mjs) exit 1 in production profile without valid secrets |
| V5-H2 `NEXUS_DEMO_MODE=true` one env var away from production | High | **Addressed** | Strict profiles reject demo mode at startup (same tests) |
| V5-H3 no backup/DR capability | High | **Addressed** | scripts/backup-pg.sh, scripts/restore-pg.sh, scripts/backup-sqlite.mjs; restore proven into a separate DB with chain verification 3/3 (docs/backup-recovery.md) |
| V5-M9 (new, from load testing) SQLite write serialization: at 5 concurrent writers, OTP/consent writes show p95 ≈ 3.5–5 s and 2.5–6.7% connector-timeout 500s | Medium | **Open — documented ceiling** | docs/load-testing-report.md; all errors are Prisma SQLite timeouts on write paths; reads unaffected (0% errors). Mitigation is the ADR-0011 PostgreSQL path (concurrency suite 6/6); not tuned away silently |
| V5-M3 npm-wrapper signal swallowing (orchestrator SIGTERM didn't reach the Next server) | Medium | **Addressed** | run-all/federation now spawn `node server.mjs` directly; verified all five children exit 0 on orchestrator SIGTERM |
| Next.js instrumentation does not stop `next start` on validation throw | Medium | **Addressed by design change** | Enforcement moved to server.mjs (ADR-0012); bare `next start` behavior observed inconsistently across runs (served in run 1, exited in run 2) — documented, not relied upon |
| Dependency vulnerability status | — | **NOT VERIFIED** | `npm audit` is blocked by the sandbox egress policy (403 policy_denied from the registry audit endpoint, re-run in V5 with the same result). No claim is made either way |

### Log & output hygiene (Phase 4 proof)

scripts/scan-logs.mjs drove a real OTP journey against the running
topology and scanned the captured logs for the actual OTP code, the
issued session token, all HMAC/client secret values, cookie dumps, and
private-key markers: **none present (PASS)**; correlation IDs
propagate (5 lines carried the journey ID). Grep of the production
build output (`.next/`) for every `.env` secret value: no hits.
DEV-ONLY fallback strings exist only in the validator, the domain
fallbacks (dev/test only), the client config, and scanner/test code —
each labeled.

### F-01–F-11 regression re-audit (V5, verified against current code + suites)

| ID | Status | V5 evidence |
|---|---|---|
| F-01 header-asserted role | Addressed (unchanged) | `x-nexus-role` appears in `src/` only in two comments documenting its removal; session-based resolution in `src/server/session.ts`; security-v2 suite (15 tests) green |
| F-02 ownership checks | Addressed | Same suite + consumer-portal suite green; consent read requires owner-or-admin (also observed live in load-test run 1: 100% correct 404s without `userId`) |
| F-03 admin endpoint auth | Addressed | Suites green; new `/api/metrics` + `/api/ops/status` follow the same rule (401 unauthenticated, 403 non-admin, 200 admin — ops.integration.test.ts) |
| F-04 audit coverage | Addressed | Suites green; ops dashboard verifies chains live |
| F-05 session expiry enforced | Addressed | `src/server/session.ts` transitions ACTIVE→EXPIRED at `expiresAt`; suites green |
| F-06 hash chains | Addressed | Live verification in /ops (39 audit + 32 consent rows intact at capture) AND on restored PG data (24/24, 12/12) |
| F-07 email ownership verification | Addressed | V4 implementation unchanged; email-verification unit suite green |
| F-08 consent history chain | Addressed | As F-06 |
| F-09 CSPRNG opaque references | Addressed | `randomBytes` in `src/server/auth.ts`/`services.ts`; suites green |
| F-10 HMAC-SHA-256 OTP | Addressed | Unchanged; V5 adds key-length/profile enforcement around the same secret (ADR-0012) |
| F-11 revocation/introspection | Addressed | `features.revocation.enabled = true` (+ introspection) confirmed in `oidc/provider.mjs`; oidc-negative suite green; discovery live-checked during topology runs |

No V5 change weakened any F-01–F-11 control; two V5 changes (env
profiles, per-client secrets) reduce the blast radius around them.

---

## V6 addendum — final security audit (2026-12-08)

Status taxonomy (per the V6 brief): **Open** (known, unmitigated) ·
**Addressed** (code changed + evidence short of a full verification
test) · **Verified** (a relevant test passes) · **Not Verified**
(could not be executed in this sandbox) · **Accepted Risk**
(documented, consciously carried). "Verified" is used conservatively.

### F-01–F-11 re-audit (V6)

All eleven findings were re-audited against the V6 code and the V6
test evidence (full suites green on BOTH database bindings:
199/199 Vitest with the app on PostgreSQL, and the same suites green
on SQLite — see docs/v6-changelog.md).

| ID | V6 status | V6 evidence |
|---|---|---|
| F-01 header-asserted role | **Verified** | Header path remains deleted; security-v2 suite green on both bindings |
| F-02 consent ownership (BOLA) | **Verified** | security-v2 + consumer-portal suites green on both bindings |
| F-03 admin endpoint auth | **Verified** | ops suite (401/403/200 matrix) green; demo-isolation suite proves no demo path mints an admin session under a strict profile |
| F-04 session-revocation ownership | **Verified** | consumer-portal security E2E green |
| F-05 session expiry | **Verified** | security-v2 expiry tests green |
| F-06 hash-chain integrity | **Verified** | Chains verify on both bindings; V6 adds the external signed anchor + INDEPENDENT verifier — the full-recompute tamper test passes (anchor suite 3/3) |
| F-07 email ownership verification | **Verified** (mechanics) | security-v4 suite green. The delivery TRANSPORT remains simulated → the vendor integration itself is **Not Verified** (vendor table, docs/integration-contracts.md §10) |
| F-08 authenticated admin/sync endpoints | **Verified** | Suites green on both bindings |
| F-09 CSPRNG opaque references | **Verified** | Suites green; V6 adapter/key code audited — the only `Math.random` uses are simulator latency jitter and retry jitter (not identifiers) |
| F-10 HMAC-SHA-256 OTP | **Verified** | Suites green on both bindings |
| F-11 OIDC revocation/introspection | **Verified** | oidc-negative suite green; durability suite proves revocation survives a provider restart |

### V5 findings revisited

| ID | V6 status | Note |
|---|---|---|
| V5-M9 SQLite write serialization ceiling | **Verified (mitigated)** | PostgreSQL is now the primary runtime (ADR-0013). Same load test, PG topology: OTP write p95 3,485 ms → 74 ms, errors 2.5% → 0%; consent write p95 5,032 ms → 134 ms, errors 6.7% → 0% (docs/load-testing-report.md V6 section). SQLite remains a dev/test adapter with the ceiling documented |
| V5-H1/H2/H3 | **Verified** | Env profiles + demo gate (V6 Phase 3 extends H2 to a runtime, profile-aware gate with negative tests); backup/restore re-proven on the V6 schema (16 tables) |

### New V6 findings

| ID | Severity | Status | Detail |
|---|---|---|---|
| F-12 | Medium (reliability/integrity) | **Verified (fixed)** | Hash-chain append guard (unique seq + 10 retries, no backoff) was sufficient on SQLite but NOT on PostgreSQL: 20 parallel `audit()` appends exhausted retries and a P2002 escaped (found by the V6 Phase 1 PG-bound regression). Fix: per-chain in-process append serialization in `src/server/services.ts` (the app process is the only chain writer) + retry raised to 30 with jittered backoff as the cross-process net. The previously failing test passes on PG (199/199) and SQLite |
| F-13 | Medium | **Verified (fixed)** | Outbox emission race: `emitSyncEvents` check-then-insert was not atomic; concurrent consent toggles for the same user+purpose+version collided on `idempotencyKey` → HTTP 500 (1/60 requests in the V6 PG load test; app log shows the P2002). Fix: a P2002 on create is treated as the idempotent duplicate the check intended. Load re-run after the fix: consent-write errors 0% |
| F-14 | Low | **Verified (fixed — Final Security Cleanup, ADR-0016)** | Root cause: the profile was a pure function of a mutable `process.env`, re-derived independently by every caller; `server.mjs` validated before Next set `NODE_ENV=production`, later runtime derivations resolved production — two profiles in one process. Fix: canonical resolution — every entrypoint pins the profile once (`pinProfile()` → `NEXUS_PROFILE`) before framework code loads, `resolveProfile()` consults the pin first, post-startup APP_ENV/NODE_ENV mutation cannot change a running process, invalid APP_ENV/pin and pin↔APP_ENV conflicts fail startup, and orchestrators pass APP_ENV + pin explicitly to children. The session cookie Secure flag now follows the canonical profile instead of a raw NODE_ENV read. Evidence: tests/unit/env-canonical.test.ts (15 tests: derivation, pin authority, mutation-after-startup, process-level startup failure, orchestrator/child conflict) + live production-profile startup checks in the cleanup addendum below |
| F-15 | Low | **Addressed** | Anchor checkpoint logs are per-database; the default `anchors/` dir would mix chains if two databases were anchored into it (the verifier compares against the latest checkpoint). Both anchor CLIs now accept `--anchors-dir`; the delivered state keeps `anchors/` (SQLite) and `anchors-pg/` (PostgreSQL) separate, each verified |
| — | Info | **Accepted Risk** | The Prisma OIDC adapter stores provider payloads (including refresh-token material, as serialized by oidc-provider) in the primary database — inherent to the library's persistence design. Consequence: database read access ≈ token-store access. The database is already the system's trust boundary (sessions, consent); no additional exposure class is introduced. Payloads are never logged |

### V6 surface review (new code)

- **OIDC Prisma adapter**: composite-key upserts (no injection surface
  — Prisma parameterized throughout); expiry honored on read;
  `revokeByGrantId` is a scoped `deleteMany`. Covered by the
  durability suite incl. concurrent-adapter writes.
- **KeyStore**: private keys never leave the file except into provider
  memory; `/jwks` serves public components only (asserted in tests);
  log scan (incl. a grep for the actual private-key fragment across
  all V6 captured logs) PASS. Rotation/retirement semantics tested.
- **Demo gate**: single profile-aware predicate; negative suite
  attempts every demo surface from a production profile (flag on,
  query params, headers) — all rejected; seed guard refuses under
  strict profiles (verified live, exit 1).
- **PG binding**: driver selection is env-only; no user input reaches
  it. Strict profiles require PostgreSQL (unit-tested).
- **Anchor verifier**: standalone, imports no app chain code; Ed25519
  signature + linkage + head agreement all checked.

### Not Verified (V6)

- KMS/HSM signing — no KMS reachable; abstraction + documented path
  only (docs/key-management.md).
- Docker/container verification — no Docker binary in the sandbox;
  artifacts statically revised only.
- Dependency vulnerability scanning — `npm audit` still blocked by
  the egress policy (403 policy_denied; attempts recorded in
  docs/v6-changelog.md). `npm outdated` (registry metadata) WAS
  reachable: all direct dependencies are at their wanted versions;
  no deprecated top-level packages; no unused direct dependencies
  found by manual analysis.
- All vendor integrations (Qontak, Firebase, CBN, email delivery,
  downstream) — no credentials/sandbox access; contracts documented,
  transports simulated and labeled.

## Final Security Cleanup addendum — F-14 closed, demo code removed from production build (2026-12-08)

Scope: F-14 remediation + demo switcher removal only (ADR-0016). No
new features; no regression test deleted or weakened (one fixture
class of change only: none required in this pass — the +15 tests in
tests/unit/env-canonical.test.ts are all new).

### F-01–F-14 status after cleanup

| ID | Status | Basis in this pass |
|---|---|---|
| F-01 | Verified | security-v2 suite green on both DB bindings (forged role header rejected) |
| F-02 | Verified | consent ownership suites green (security-v2, consumer-portal) |
| F-03 | Verified | admin authorization suites green (security-v2, ops) |
| F-04 | Verified | session ownership suites green |
| F-05 | Verified | session expiry enforcement suites green |
| F-06 | Verified | hash-chain suites + anchor verifier (both DBs AT_CHECKPOINT) |
| F-07 | Verified (mechanics) | email-verification suites green; delivery transport remains simulated → vendor NOT VERIFIED (unchanged) |
| F-08 | Verified | sync/session endpoint authorization suites green |
| F-09 | Verified | opaque token reference suites green (security-v4) |
| F-10 | Verified | OTP HMAC suites green (otp-hmac, security-v4) |
| F-11 | Verified | OIDC revocation/introspection suites green (oidc-negative) |
| F-12 | Verified | chain-append serialization suites green on both bindings |
| F-13 | Verified | outbox idempotency suites green on both bindings |
| F-14 | **Verified** | canonical env resolution (ADR-0016): 15 new tests (derivation matrix, pin authority, mutation-after-startup at unit AND process level, invalid APP_ENV startup failure, orchestrator/child pin conflict) + live checks below |
| F-15 | Addressed | unchanged (per-database anchor logs, `--anchors-dir`) |
| OIDC payload storage | Accepted Risk | unchanged (see V6 addendum) |

### Live production-profile evidence (cleanup)

Against the `npm run build:production` artifact (60 routes, demo
routes absent from `.next/app-path-routes-manifest.json`):

- `APP_ENV=bogus node server.mjs` → exit 1, error names APP_ENV.
- `NEXUS_PROFILE=production` + `APP_ENV=development` → exit 1,
  "profile conflict" error (two authorities refused).
- `APP_ENV=production` + `NEXUS_DEMO_MODE=true` (valid secrets, PG)
  → exit 1 at validation; demo mode is forbidden in production.
- Valid production start (PG binding): `/api/health` 200;
  `GET /api/auth/demo-accounts` → 404; `POST /api/auth/demo-login`
  → 404, including with `?demo=true&demoMode=1` and an
  `x-demo-mode: true` header; served `/auth` HTML contains no
  switcher text and no demo-login references.
- Bundle greps over `.next`: `demo-login`, `demo-accounts`,
  `Demo account switcher`, `DEMO_SWITCHER`, "Sign in as this user
  (demo)" → 0 files. Real `.env` secret values → 0 files. OIDC
  private-key fragment and PEM markers → 0 files. Published DEV-ONLY
  comparison constants appear ONLY in server bundles (they are the
  validator's refusal list; 0 in client bundles). The auth page's
  demo OTP display block remains in the bundle — it renders only a
  server-supplied `demoCode`, which strict profiles never issue
  (gate verified by the demo-isolation suite).
- Failure injection re-run: 9 PASS / 1 FINDING / 0 FAIL. The FINDING
  is the pre-existing documented bare-`next start` instrumentation
  behavior (Next logs the throw and keeps serving); it did not
  reproduce in the V6 run and reproduced here — the enforced
  production entry `server.mjs` passes its equivalent check
  (exits 1, no port opened). Not a new finding; the mitigation
  (deploy via `npm run start`) is unchanged since V5.

### Demo surface inventory after cleanup

Demo-ONLY routes: `/api/auth/demo-accounts`, `/api/auth/demo-login`
— present in the standard build (runtime-gated), **absent** from the
production build. Demo-only UI: the account switcher and the
accounts-page sign-in-as button, extracted to
`src/components/demo-switcher.tsx` and replaced by null components
in the production build. Shared auth routes keep their demo-gated
fields (OTP `demoCode`, email `demoToken`) under the canonical
profile gate in every build. Demo seed remains guarded (strict
profiles refused unless `NEXUS_ALLOW_DEMO_SEED=true`).
