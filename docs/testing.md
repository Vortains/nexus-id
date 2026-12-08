# Testing

## Strategy

Tests follow the architecture: the pure domain layer is unit-tested directly, the seams where domain, persistence, and adapters meet are integration-tested, and the full presenter demo is covered end-to-end in a real browser.

- **Vitest** — unit and integration tests (`npm test`).
- **Playwright** — end-to-end tests (`npm run test:e2e`), running against port **3100**.
- Supporting checks: `npm run typecheck` (TypeScript strict) and `npm run lint`.

## Unit tests — `tests/unit/`

| File | Covers |
|---|---|
| `entitlement.test.ts` | `deriveTier` (Tier 0 guest, Tier 1 registered, Tier 2 only with ACTIVE CBN_FIBER + `verifiedByServer`, SUSPENDED stays Tier 1) and `deriveEntitlements` (BASE, Tier 1 set, Tier 2 additions) |
| `consent.test.ts` | Consent transitions per purpose, version bumping, status changes, and stale-claims detection (`claimsAreStale`) |
| `sync.test.ts` | `decideProcessing`: duplicate detection for already-`PROCESSED` events and seen idempotency keys, success handling, failure → `PENDING` with backoff, and `DEAD_LETTER` after max attempts |
| `otp.test.ts` | OTP hashing (hash only, never plaintext), 5-minute expiry, 30-second resend cooldown, max 5 attempts, and the 5-requests-per-15-minutes rate limit |
| `policy-and-masking.test.ts` | Policy function (default deny, role behaviour for `GUEST` / `USER` / `ADMIN` / `SYSTEM`) and PII masking (`maskPhone` / `maskEmail`) |
| `hashchain.test.ts` *(V2)* | Audit/consent hash-chain functions: intact chain verifies; content tamper, deleted row (sequence gap), and forged `prevHash` link are each detected |

Because `src/domain` is framework-free pure TypeScript, these tests need no database, server, or network.

## Integration tests — `tests/integration/`

| File | Covers |
|---|---|
| `auth-adapter.integration.test.ts` | The `AuthProvider` seam: the mock WhatsApp OTP provider completing the request/verify lifecycle, and the Firebase adapter failing with a clear not-configured error when `FIREBASE_*` env vars are absent |
| `consent-revocation.integration.test.ts` | The consent revocation pipeline end to end at the service layer: `POST`-equivalent revoke → `ConsentRecord` updated with bumped version → `ConsentHistory` appended → outbox sync events emitted → session claims flagged stale |
| `security-v2.integration.test.ts` *(V2)* | Route-level security regression suite driving the real Next.js handlers with real sessions: unauthenticated admin access (401), forged `x-nexus-role` header (401/403), cross-account consent modification (403, record unchanged), expired + revoked session rejection (with EXPIRED transition), audit hash-chain tamper detection (edit → invalid at seq → restore → valid), simulator timeout/invalid-response behavior and recovery for OTP, CBN, and downstream delivery |

## End-to-end tests — `tests/e2e/`

`tests/e2e/demo-scenario.spec.ts` contains **3 tests** that drive the demo scenario in a browser: the guest → registration → tier progression journey, the consent grant/revoke journey, and the sync failure → dead-letter → replay journey (the same journeys scripted for presenters in [demo-script.md](demo-script.md)).

Prerequisite: the database must be set up first.

```bash
npm run db:setup
npm run test:e2e   # Playwright, port 3100
```

## Running everything

```bash
npm install
npm run db:setup
npm run typecheck
npm run lint
npm test            # Vitest unit + integration
npm run test:e2e    # Playwright, port 3100, requires db:setup
npm run build
```

## Results — Stage 6 QA run, 2026-12-08 (Asia/Jakarta)

Executed against the production build with the seeded SQLite database. Two
source fixes were needed before the run was clean (see git-less notes below);
no test assertions were changed.

| Step | Command | Result |
|---|---|---|
| Database setup | `npm run db:setup` | Passed after an environment workaround (below). Seed counts verified through Prisma Client: User 12, IdentityProvider 18, CustomerRelationship 4, ServiceEntitlement 60, ConsentRecord 27, ConsentHistory 27, Session 11, SyncEvent 7, DownstreamService 4, AuditLog 12 |
| Typecheck | `npm run typecheck` | Passed (`tsc --noEmit`, no errors) after 2 source fixes |
| Lint | `npm run lint` | Passed (ESLint, no errors or warnings) |
| Unit + integration | `npm test` | **7 test files passed, 60 tests passed, 0 failed** (unit: entitlement 12, consent 11, sync 11, OTP 11, policy-and-masking 10; integration: auth-adapter 4, consent-revocation 1) |
| Production build | `npm run build` | Passed. 7 pages (`/`, `/accounts`, `/architecture`, `/audit`, `/auth`, `/consent`, `/sync`) and 21 API routes compiled |
| API demo journey | Production server on port 3100, scripted `curl`/`fetch` walkthrough | Passed end to end (details below) |
| End-to-end | `npm run test:e2e` | **Passed (follow-up run, 2026-12-08).** Chromium was installed via the curl remedy (see below) after the standard installer failed again; **3 tests passed, 0 failed** against a freshly seeded database (demo journey 35.6 s, invalid OTP 2.0 s, overview 2.9 s). Details in the E2E follow-up section below |

### Source fixes made during QA

1. `src/app/api/accounts/[id]/link-cbn/route.ts` imported `identityOf` from
   `@/domain/entitlement`; the function is exported by `@/server/services`.
   Import corrected (typecheck error TS2305).
2. `src/server/auth.ts`: `FirebaseAuthAdapter.createSessionTokens` needed an
   explicit return type to satisfy the `AuthProvider` interface (TS2416).
   Annotation added; behaviour unchanged (it still throws when Firebase is
   not configured).

### API demo-journey verification (production server, port 3100)

All steps returned HTTP 200 unless noted:

- Guest session created (Tier 0, `identityStatus: ANONYMOUS`, session issued).
- `GET /api/dashboard` returned statistics computed from the database
  (12 accounts: 3 guest / 6 Tier 1 / 3 Tier 2, 8 WhatsApp-verified,
  19 active consents, 2 revoked, sync success rate 57.1%, 1 DLQ event).
- WhatsApp OTP: request returned a demo code with a `DEMO ONLY` notice and
  300-second expiry; a wrong code was rejected with **401 `OTP_INVALID_CODE`**;
  the correct demo code authenticated the user and derived **Tier 1**.
- Consent: granting Marketing Communication returned `GRANTED` (version 2),
  created 2 sync events, and correctly flagged the existing session's claims
  snapshot as stale. The dedicated revoke endpoint returned `REVOKED`
  (version 3) with 2 further sync events; a pending event then processed to
  `PROCESSED`.
- CBN linking with header `x-nexus-role: ADMIN` and ID `CBN-12345678`:
  simulated server-side verification returned active and the account derived
  **Tier 2** (dashboard Tier 2 count rose 3 → 4 afterwards).
- Policy gate evidence: calling the service-toggle and DLQ-replay endpoints
  *without* the admin role returned **403** (default-deny policy working).
- Failure / DLQ cycle (admin): `DICBN_MARKETING` marked unavailable; a new
  `CONSENT_REVOKED` event processed three times returned
  `RETRY_SCHEDULED` (attempt 1, retry in ~2 s), `RETRY_SCHEDULED`
  (attempt 2, retry in ~4 s, exponential backoff), then `DEAD_LETTER`
  (attempt 3, reason recorded). After restoring the service, DLQ replay with
  `processAfterReplay` returned `PROCESSED`.
- Audit log for the journey user contained 23 rows covering `SESSION_CREATED`,
  `AUTH_OTP_VERIFIED`, `CONSENT_UPDATED`, `CONSENT_REVOKED`,
  `ACCOUNT_LINKED`, `TIER_TRANSITION`, `SYNC_EVENT_CREATED`,
  `SYNC_EVENT_PROCESSED`, `SYNC_EVENT_FAILED`, `SYNC_EVENT_DLQ`, and
  `SYNC_EVENT_REPLAYED`. No OTP codes or raw PII appear in audit details.

### E2E follow-up run — 2026-12-08 (Asia/Jakarta)

With Chromium installed via the curl remedy described below, the full suite
was run with the Prisma engine environment variables set, against a database
reset with `npm run db:setup` (the documented prerequisite; the seed clears
all tables first):

| Test | Result |
|---|---|
| guest -> WhatsApp OTP -> Tier 1 -> consent -> CBN Tier 2 -> revoke -> sync -> audit | Passed (35.6 s) |
| invalid OTP is rejected with a clear error | Passed (2.0 s) |
| overview statistics load from the API | Passed (2.9 s) |
| **Total** | **3 passed, 0 failed (47.1 s)** |

Four fixes were needed before the suite passed. No assertion was weakened or
removed; the test fixes add real user interactions the flow always required
or scope a locator to the element the assertion is about, and the app fix
corrects behaviour that contradicted the code's own intent:

1. **Test (auth tabs):** the Authentication Portal defaults to the WhatsApp
   tab and renders only the selected method's panel, so
   `getByTestId("guest-continue")` never appeared. The test now clicks the
   "Continue as Guest" tab first, and clicks "Sign in with WhatsApp" before
   filling the phone number — the same steps a real user takes.
2. **App (consent default user):** the Consent Hub intended to default its
   user selector to the signed-in session user, but on a full page load it
   fell back to the first account in the list (the demo context restores the
   session user from localStorage only after the page's first effect ran, and
   child effects run before the provider's). `src/app/consent/page.tsx` now
   re-evaluates the default when the session user arrives and never overrides
   a manual selection.
3. **Test (audit locator):** the final assertion used
   `getByText("CONSENT REVOKED").first()`, which matched the audit page's
   hidden event-type filter `<option>` (identical text) instead of the audit
   table. It now scopes to `getByRole("cell", { name: "CONSENT REVOKED" })`.
4. **Test methodology:** intermediate runs against a database polluted by
   earlier journey runs (duplicate demo users, 21 pending events) produced a
   misleading failure at the sync step; the passing run above starts from
   the freshly seeded state, as the spec file's header requires.

After these fixes, `npm run typecheck`, `npm run lint`, and `npm test`
(7 files, 60 tests) were re-run and remain green, and the database was
re-seeded so the project is left in its pristine demo state.

### Environment notes (sandbox only)

- **Prisma engines:** in this sandbox the egress proxy resets Prisma's own
  Node-based engine download (`ECONNRESET` from `binaries.prisma.sh`), while
  the same files download fine with `curl`. Workaround used: download
  `libquery_engine.so.node.gz`, `schema-engine.gz`, and `query-engine.gz` for
  the pinned engines version with `curl`, place them in
  `node_modules/@prisma/engines/` with `debian-openssl-3.0.x` names, and run
  Prisma commands with `PRISMA_QUERY_ENGINE_LIBRARY`,
  `PRISMA_QUERY_ENGINE_BINARY`, `PRISMA_SCHEMA_ENGINE_BINARY`, and
  `PRISMA_CLI_QUERY_ENGINE_TYPE=library` set. On an unrestricted network
  `npm run db:setup` works as documented with no workaround.
- **Playwright browsers:** `npx playwright install chromium` fails in this
  sandbox the same way Prisma's downloader does: its Node-based download of
  Chrome for Testing 159.0.8154.6 (Playwright chromium v1255) times out /
  resets behind the egress proxy (`Download failure, code=1` in the Stage 6
  run; a 30 s request timeout to `storage.googleapis.com` on the retry).
  Remedy that worked (2026-12-08, with the user's approval to retry): read
  the exact archive URLs from `npx playwright install chromium --dry-run`,
  download `chrome-linux64.zip`, `chrome-headless-shell-linux64.zip`, and
  `ffmpeg-linux.zip` with `curl`, extract them into
  `~/.cache/ms-playwright/` as `chromium-1255/`,
  `chromium_headless_shell-1255/`, and `ffmpeg-1013/` (executable bits set,
  `INSTALLATION_COMPLETE` markers added). After that,
  `npx playwright install chromium` exits 0 without downloading and both
  binaries report `Google Chrome for Testing 159.0.8154.6`. On an
  unrestricted network the standard installer works as documented.

## Results — Prototype V2 run, 2026-12-08 (Asia/Jakarta)

Executed after the V2 security & simulator upgrade, against a freshly seeded database. **No V1 assertion was removed or weakened**; the E2E journey changed only where session-based authorization legitimately changes the flow (the registered user manages their *own* consent; admin steps happen after a real demo-switcher sign-in as the seeded ADMIN; consent revoke confirms via dialog) and gained assertions (session panel visible, `CHAIN INTACT` indicator, `SIMULATION ONLY` banner).

| Suite | Command | Result |
|---|---|---|
| Unit + integration (Vitest) | `npm test` | **9 files, 80/80 passed** (V1: 7 files, 60/60) — also passed on a second consecutive run without reseeding |
| E2E (Playwright, Chromium) | `npm run test:e2e` | **4/4 passed** (V1: 3/3; +1 V2 authorization test: signed-out admin console rejected → demo-switcher admin sign-in → console + simulator load) |
| Typecheck | `npm run typecheck` | clean |
| Lint | `npm run lint` | clean |
| Production build | `npm run build` | success — 8 static pages (incl. new `/simulator`), 29 API routes |

### V2 required-check map

| Required check | Covered by |
|---|---|
| (1) Unauthenticated admin access rejected | security-v2 integration (401 on accounts/audit/sync/simulator APIs) + E2E test 4 |
| (2) Forged admin role rejected | security-v2 integration: `x-nexus-role` header, no session → 401; header + USER session → 403 |
| (3) Cross-account consent modification rejected | security-v2 integration: 403 + record unchanged; owner/ADMIN succeed |
| (4) Expired session access rejected | security-v2 integration: 401 + row transitions to EXPIRED; revoked session → 401 |
| (5) Audit hash-chain tampering detected | hashchain unit tests + security-v2 integration (live chain: valid → edited → invalid at exact seq → restored → valid) |
| (6) Integration timeout and recovery | security-v2 integration: WhatsApp TIMEOUT → OTP 503 → recover → success; downstream TIMEOUT → retry-scheduled → recover → PROCESSED; CBN INVALID_RESPONSE fails closed |
| (7) Guest → Tier 1 → Tier 2 journey | E2E test 1 |
| (8) Consent revocation → downstream sync | security-v2 integration (revoke → processed events, central record REVOKED) + V1 consent-revocation integration suite |

**A real defect found by the new tests:** the F-06 tamper test failed on its first run because `AuditLog.userId`'s `onDelete: SetNull` foreign key silently rewrote audit rows when users were deleted, breaking the chain. Fixed by removing the relation — audit rows must survive account deletion unchanged (ADR-0008). The test was not adjusted to accommodate the bug; the schema was.

## Simulated vs genuinely integrated

**Genuinely tested:** domain rules, OTP lifecycle, policy and masking, the auth adapter contract, the consent-revocation pipeline, and the browser-level demo journeys — all against the real application and its seeded database.

**Simulated inside the tests:** the same externals as the application itself — WhatsApp delivery, Firebase, the CBN check, and downstream services. Tests assert NEXUS-ID's behaviour at those seams (for example, the Firebase adapter's not-configured error), not the behaviour of the real external systems, which are not connected.

## V3 results — consumer portal & ecosystem

Executed after the V3 consumer portal & ecosystem build, against a freshly seeded database. **No pre-existing assertion was removed or weakened.** The only changes to existing test files are timing accommodations for this sandbox (1.5 shared CPUs), each commented in place: two first-hit assertions in the demo journey got longer `expect` windows, the journey test budget was raised to 150 s (in a full-suite run its queue-drain step also drains events emitted by the other specs), `playwright.config.ts` sets a 15 s default `expect` timeout, and the V3 E2E run was executed against the production build (`next start`, via the config's `reuseExistingServer`) because the dev server's on-demand compilation made full-suite runs exceed per-test budgets. Vitest now runs with `fileParallelism: false` (`vitest.config.ts`): the integration files share one SQLite demo database, and parallel file execution produced single-writer lock contention that sequential execution — the way the suite was designed — does not.

| Suite | Command | Result |
|---|---|---|
| Unit + integration (Vitest) | `npm test` | **10 files, 97/97 passed** (V2: 9 files, 80/80; +16 consumer-portal integration tests, +1 hash-chain concurrency regression test) |
| E2E (Playwright, Chromium) | `npm run test:e2e` | **10/10 passed** (V2: 4/4; +6 consumer-portal tests) against the production build on a fresh seed, 40.5 s |
| Typecheck | `npm run typecheck` | clean |
| Lint | `npm run lint` | clean |
| Production build | `npm run build` | success — 15 pages (incl. `/my/*` ×6 and `/ecosystem`), 39 API routes (incl. 10 `/api/me/*`) |

### V3 coverage map

| Area | Covered by |
|---|---|
| `/api/me/*` scoping: consumer sees only own data; no userId parameter exists to abuse | consumer-portal integration (7 route-level tests) + E2E admin-access test |
| Profile: display-name-only updates; role/tier/verification submissions → 422 | consumer-portal integration + E2E registration/profile test |
| Duplicate identity linking (WhatsApp/email/CBN owned by another account) → 409 | consumer-portal integration + E2E linking test |
| Unlink invariants: guest sign-in method not unlinkable; last sign-in method protected; CBN unlink terminates the relationship and drops Tier 2 | consumer-portal integration |
| Portal consent grant/revoke through the central registry (+ history) | E2E privacy test |
| Portal session revocation: own session revocable, another account's session id → 404, revoke-others keeps current | consumer-portal integration + E2E security test |
| Guest → Tier 1 → CBN link → Tier 2 in portal + all three services → SUSPENDED → downgrade everywhere at read time | consumer-portal integration + E2E ecosystem test |
| Consumer session cannot load admin pages/APIs (403 / safe redirect) | E2E authorization test |
| Concurrent hash-chain appends cannot fork/gap the chain (V3 regression) | consumer-portal integration |

**Two real defects found by the V3 tests** (both fixed in the application, never by adjusting a test to accommodate them):

1. **Hash-chain sequence race** (present since V2): concurrent `audit()` appends could claim the same `seq` and leave a verification-visible gap. Fixed with `@unique` on both chains' `seq` plus retry-on-conflict appends (ADR-0009).
2. **SQLite lock timeouts (P1008)** under the portal's concurrent read/write mix surfaced as a 500 on consent revoke. Fixed with WAL mode + a 30 s busy timeout in `src/server/db.ts` (ADR-0009).

## V4 results — federation & integration readiness

New suites added in V4 (all counts from the final regression run are in
the run record below):

- `tests/unit/otp-hmac.test.ts` — HMAC OTP digests: correct code
  verifies, wrong code and wrong-key (tampered) digests never do, digest
  shape is key-dependent (F-10).
- `tests/unit/email-verification.test.ts` — token policy: TTL, cooldown,
  issuance window, hash comparison (F-07).
- `tests/integration/security-v4.integration.test.ts` — F-07 end to end:
  sign-in cannot complete without the token; replay, expired,
  superseded, and cross-account LINK tokens rejected; rate limits hold;
  **concurrent double-spend of one token yields exactly one success**;
  F-09 reference format/uniqueness; F-10 stored-digest correctness.
- `tests/integration/oidc.integration.test.ts` — the real provider
  in-process: discovery document (S256-only PKCE), JWKS, unregistered
  redirect URI refused, implicit flow refused for registered clients,
  unauthenticated detour to the auth portal, full code flow with manual
  RS256 verification of the ID token against JWKS (incl. tamper
  rejection), wrong PKCE verifier, state and nonce mismatch rejected
  via `openid-client`, expired access token → userinfo 401 (dedicated
  short-TTL instance with `clockTolerance: 0` — the library default of
  15 s would mask a 1 s TTL), refresh rotation + replay → grant family
  revoked, consent-aware userinfo on the same access token
  (grant → revoke → re-grant), and the server-side marketing gate
  (scope posted directly is still refused without central consent).
- `tests/integration/postgresql.integration.test.ts` — **env-gated**
  (`NEXUS_PG_TEST_URL`); skips cleanly in the default suite. Against
  PostgreSQL 16.16: 24 concurrent audit-chain appends, 12 concurrent
  consent changes, outbox idempotency under concurrent duplicates —
  3/3 passed (ADR-0011). Two real defects were found by these tests
  during development and fixed in the application: the consent POST
  handler originally trusted the rendered UI for the marketing gate,
  and declined scopes were not recorded as rejected on the grant,
  which re-prompted consent forever.
- `tests/e2e/federation.spec.ts` — multi-origin browser journey across
  :3100/:4100/:4101–4103 (see the V4 addendum in
  `competition/v4-addendum.md`). The spec starts the IdP and client
  processes itself when they are not already running.
- Existing Playwright specs were adapted to the F-07 two-step email
  flows (request → open simulated magic link); assertions unchanged.

### Final V4 regression run — 2026-12-08 (Asia/Jakarta)

Full regression after a fresh `npm run db:setup`, in order:

| Check | V3 baseline | V4 result |
|---|---|---|
| Typecheck (`tsc --noEmit`) | clean | **clean** |
| ESLint | clean | **clean** |
| Vitest (unit + integration) | 97/97, 10 files | **134 passed, 3 skipped, 15 files** (14 passed + 1 skipped file). The 3 skipped tests are the env-gated PostgreSQL suite; run separately with `NEXUS_PG_TEST_URL` set: **3/3 passed** against PostgreSQL 16.16 |
| Playwright (E2E) | 10/10 | **12/12 passed** (2.1 min) — the 10 pre-existing journeys (with F-07 two-step email adaptations, assertions unchanged) plus the 2 new federation journeys |
| Production build | success, 15 pages / 39 API routes | **success, 15 pages / 41 API routes** (+2 net: the email request/verify split) |

New V4 tests: 24 (Phase 1 security) + 13 (OIDC integration) + 3
(PostgreSQL, gated) + 2 (federation E2E) = 42. No existing assertion was
weakened or removed; the only existing-test changes are the documented
F-07 flow adaptations in `tests/e2e/consumer-portal.spec.ts`.

The database was re-seeded to the pristine demo state after the run
(13 users, simulator modes NORMAL, both hash chains valid).

### V4 continuation run — 2026-12-08 (gap closure & verification)

A continuation pass audited the V4 implementation against the detailed
continuation checklist. Two genuine gaps were found and closed:

1. **Revocation/introspection were not enabled.** `oidc-provider` v9
   disables `features.revocation` and `features.introspection` by
   default; the V4 configuration had not enabled them, so
   `/token/revocation` did not exist. Both are now enabled in
   `oidc/provider.mjs` (ADR-0010 addendum), and the live discovery
   document advertises both endpoints.
2. **Negative federation coverage was incomplete.** Added
   `tests/integration/oidc-negative.integration.test.ts` (9 tests):
   authorization-code replay; invalid audience (ID token fails
   `aud` validation for another client; a code issued to one client
   cannot be exchanged by another); RFC 7009 revocation (revoked
   access token → userinfo 401 + introspection `active:false`; revoked
   refresh token → `invalid_grant`); RP-initiated logout (full
   end-session → `prompt=none` fails with `login_required`); expired
   and revoked NEXUS-ID sessions detouring to the auth portal. One
   test-authoring correction during development: the end-session form
   must be submitted with `logout=yes` (the "Yes, sign me out" button's
   value) — submitting without it exercises the library's deliberate
   per-client sign-out path, which keeps the IdP session.

PostgreSQL gate expanded: `tests/integration/postgresql-rollback.integration.test.ts`
(3 tests, env-gated like the sibling suite) proves transaction
atomicity on PostgreSQL 16.16 — a transaction that throws after writes
leaves no partial rows; a unique-constraint failure mid-transaction
rolls back the transaction's earlier writes; a control transaction
commits both writes. The PG gate is now **6/6** (3 concurrency + 3
rollback). The broader application regression was **not** re-pointed at
PostgreSQL: every app suite binds the SQLite client through
`src/server/db.ts`, and switching that binding is an architecture
change, not a test run — ADR-0011's boundary stands (data model +
concurrency + transaction semantics verified on PG; full app
regression verified on SQLite).

| Check | V4 (first run) | V4 continuation |
|---|---|---|
| Typecheck | clean | **clean** |
| ESLint | clean | **clean** |
| Vitest | 134 passed, 3 skipped, 15 files | **143 passed, 6 skipped, 17 files** (+9 OIDC negative; the 6 skipped are the two env-gated PG suites) |
| PostgreSQL suites (env-gated, run separately) | 3/3 | **6/6** (3 concurrency + 3 rollback) |
| Playwright | 12/12 | **12/12 passed** (2.0 min) |
| Production build | success, 15 pages / 41 API routes | **success** (unchanged surface) |

Demo concurrency verified live: with the production build in place,
`npm run federation` plus the app start brought all five processes up
together (app :3100, IdP :4100, clients :4101–4103) and the screenshot
session (docs/screenshots-v4/10–13) drove one account through all
three clients, federated logout, and the PostgreSQL status capture.
Note: the app process must be (re)built after any Playwright dev-server
run — `next dev` and `next build` share `.next`, and a dev run leaves
`.next` without a production BUILD_ID, which `next start` refuses.
