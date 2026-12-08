# NEXUS-ID — Technical Evidence Summary

> **SUPERSEDED — 2026-12-08.** This document carries V1 figures (60/60 Vitest,
> 3/3 Playwright, F-01 open) and is preserved here only as a historical record.
> The current evidence document is
> [`final-evidence-package.md`](final-evidence-package.md) — use that for the
> competition. Do not quote figures from below this notice.

**Prepared:** 2026-12-08 (Asia/Jakarta) · **Scope:** the competition prototype at
`~/workspace/nexus-id` · **Sources:** `docs/testing.md`,
`docs/final-technical-audit.md`, `docs/security-review.md`,
`docs/consent-revocation-test.md`, `docs/anti-desync-test.md`. Every figure below is
taken from those executed runs; nothing is estimated or extrapolated.

**One-line status:** competition-demo ready; **not production ready**. All vendor
integrations are simulated — see the separation of evidence types at the end of this
document.

## 1. Automated verification results (final audit regression, 2026-12-08)

| Check | Command | Result |
|---|---|---|
| TypeScript typecheck | `npm run typecheck` | **Passed** — `tsc --noEmit`, no errors |
| ESLint | `npm run lint` | **Passed** — no errors or warnings |
| Vitest (unit + integration) | `npm test` | **7 files, 60 passed, 0 failed** — unit: entitlement 12, consent 11, sync 11, OTP 11, policy-and-masking 10; integration: auth-adapter 4, consent-revocation 1 |
| Playwright E2E | `npm run test:e2e` | **3 passed, 0 failed — on two consecutive runs** (49.8 s and 53.3 s in the audit regression; an earlier run passed in 47.1 s). Tests: the full demo journey, invalid-OTP rejection, overview statistics loading from the API |
| Production build | `npm run build` | **Passed** — 7 pages (`/`, `/accounts`, `/architecture`, `/audit`, `/auth`, `/consent`, `/sync`) and 21 API routes compiled |
| Live API scenario suite (Rules 3/4/5/6) | Scripted `fetch` checks against the production build | **34/34 checks passed** |
| Database seed | `npm run db:setup` | Pristine seed verified through Prisma Client: User 12, IdentityProvider 18, CustomerRelationship 4, ServiceEntitlement 60, ConsentRecord 27, ConsentHistory 27, Session 11, SyncEvent 7, DownstreamService 4, AuditLog 12 |

Two source fixes were required during the original QA and one defect during the
audit (Consent Hub load race, F-13); **no test assertion was removed or weakened at
any point** — the E2E changes add real user interactions (explicit user selection,
clicking the correct auth tab) and scope one locator to the element it asserts on.

## 2. Rule 3 — Consent revocation and fail-closed behavior

Executed live against the production build; full record in
`docs/consent-revocation-test.md`. All steps passed:

1. Grant Marketing Communication → central record `GRANTED`, version **2**, 2 sync
   events emitted.
2. Session revalidated → claims snapshot holds `GRANTED`, `staleNow: false`.
3. Revoke via the dedicated endpoint → `REVOKED`, version **3**, 2 further events,
   `sessionStale: true`.
4. Central record read back independently: `MARKETING_COMMUNICATION = REVOKED v3`.
5. Two `CONSENT_REVOKED` outbox events exist (targets `DICBN_MARKETING`,
   `DRAMAHITS`), each with a unique idempotency key.
6. After processing, the Scenario D evaluation returns marketing processing
   **`DISABLED_FAIL_CLOSED`**; the independent transaction evaluation remains
   `allowed: true` on its own integrity controls (payments never fail open).
7. The session snapshot still says `GRANTED` and is flagged `stale: true` —
   enforcement follows the **central record**, not the stale claims (ADR-0005).
8. Append-only history shows `NOT_SET → GRANTED v2` and `GRANTED → REVOKED v3`; the
   audit log contains the `CONSENT_REVOKED` row.

The same pipeline is covered by `tests/integration/consent-revocation.integration.test.ts`
(Vitest, passing) and by the Playwright journey.

## 3. Rule 4 — Idempotency, retry, DLQ, replay authorization

Executed live; full record in `docs/anti-desync-test.md`. All scenarios passed:

- **Successful delivery:** event → `PROCESSED`, `processedAt` set, downstream mirror
  updated.
- **Duplicate delivery / idempotency:** processing the same event again returns
  `DUPLICATE` — attempts unchanged, no double-apply. Emission is also idempotent:
  `SyncEvent.idempotencyKey` is `@unique` and existing keys are skipped.
- **Temporary failure:** service marked unavailable → `RETRY_SCHEDULED`, attempt 1,
  next retry ≈ **+2 s**, error recorded.
- **Exponential backoff:** second failure → attempt 2, next retry ≈ **+4 s**
  (base 2 s × 2^(n−1) + deterministic jitter, `src/domain/backoff.ts`; demo-scaled).
- **Retry exhaustion → DLQ:** third failure → `DEAD_LETTER`, attempts 3, failure
  reason preserved in `lastError`; audit rows `SYNC_EVENT_FAILED` ×2 and
  `SYNC_EVENT_DLQ` written.
- **Replay authorization:** `POST /api/sync/replay` without an admin role →
  **403 `POLICY_DENIED`**. With ADMIN after service restoration → event reset to
  `PENDING` (attempts 0) and processed to `PROCESSED`; `SYNC_EVENT_REPLAYED`
  audited.
- **Failure isolation:** during the DramaHits outage, a sibling event for an
  available target still processed successfully.

Domain behavior is additionally unit-tested in `tests/unit/sync.test.ts` (11 tests).

## 4. Rule 5 — Tier 2 requires server-side CBN verification

Verified live (final audit, area 5; security review evidence table):

- `deriveTier` yields Tier 2 **only** with a registered provider + a `CBN_FIBER`
  relationship in `ACTIVE` state + `verifiedByServer === true`.
- `verifiedByServer` is set **only** by the server-side simulated subscription check
  (`simulatedCbnSubscriptionCheck`, `src/domain/cbn.ts`) inside the admin-gated
  link route; `assertTier2ActivationAllowed` re-checks before activation.
- Negative tests, all observed: USER role calling link-CBN → **403**; an
  odd-final-digit CBN ID (inactive subscription) → server check `active: false`,
  account stays Tier 1; a request body containing `verifiedByServer: true` →
  **422 `VALIDATION_FAILED`** (strict Zod schema — client-side mass assignment is
  blocked); admin actions without a role → **403 `POLICY_DENIED`**.
- A SUSPENDED relationship derives Tier 1 with all Tier 2 entitlements removed —
  entitlements are recomputed after every relevant change, never stored as a
  client-editable flag.

## 5. Rule 6 — Demo validation, PII masking, and data minimization

In the final audit, Rule 6 validated the competition demo itself: the 16-step
journey (Guest → WhatsApp OTP → Tier 1 → Consent → CBN Linking → Tier 2 → Consent
Revocation → Synchronization → Audit Log) executed in a real browser (Playwright
3/3) and at API level, and the UI's simulation labeling was inspected in the
product (DEMO ONLY banner on the OTP flow, the *"Simulated vs genuinely
integrated"* panel on the Architecture page, and the shell footer *"Vendor
integrations are simulated in this demo."*).

The data-protection evidence gathered in the same audit:

- **Server-side masking:** admin list/detail responses pass through
  `serializeUser(..., mask=true)` (`maskPhone` / `maskEmail` in
  `src/domain/masking.ts`); verified live — the account list shows
  `+62 ****-****-*111`, never a raw number.
- **Audit minimization:** the journey user's full audit export was scanned — it
  contains **no OTP codes, no tokens, and no raw PII**; sync payloads are likewise
  PII-free by construction.
- **OTP storage:** codes are stored only as hashes and never logged; guest
  identities are pseudonymous device hashes.
- **Boundary of this evidence (finding F-07):** the *simulated* email magic-link
  path performs no mailbox-ownership proof, yet returns the account's unmasked
  record and a session — acceptable only because it is a labeled simulation. The
  OTP-verified and CBN paths return the unmasked record to the account owner after
  proof of possession, which is the intended behavior.

## 6. Automated test evidence vs production integration evidence

This distinction matters, and the package does not blur it:

**What the evidence above actually proves (automated / local evidence):**
NEXUS-ID's *own* behavior — domain rules, the OTP lifecycle, policy gating, consent
transitions and revocation propagation, outbox idempotency/backoff/DLQ/replay, tier
derivation, masking, validation, and the browser-level demo journeys — running
against the real application code and its seeded database, in a local sandbox.

**Production integration evidence: there is none, and none is claimed.**

- No real WhatsApp message has ever been sent — Mekari Qontak is **not connected**;
  delivery is a mock provider behind the real `AuthProvider` contract.
- No Firebase token has ever been issued or verified — `FirebaseAuthAdapter` is a
  stub that **throws a clear not-configured error** without `FIREBASE_*` credentials;
  the integration test asserts exactly that refusal, not a real token exchange.
- No CBN core-system call has ever been made — subscription verification is a
  deterministic server-side rule (`CBN-` + 8 digits, even final digit = active).
- No downstream delivery has ever left this process — DramaHits, PasarGames.id, and
  diCBN are mirror rows in the same database with availability toggles.
- The database is a local SQLite file; the PostgreSQL port described in ADR-0002 is
  **untested**.

In short: the tests verify NEXUS-ID's behavior *at the seams* where production
integrations will attach. The seams are real, typed, and tested; the systems beyond
them are simulated, and every simulation is labeled in the UI and in this package.

## 7. Package smoke check (2026-12-08)

For this evidence package, the production server was started once more against the
freshly seeded database: `GET /` returned 200 and `GET /api/dashboard` returned the
pristine-seed statistics (12 accounts — 3 guest / 6 Tier 1 / 3 Tier 2; 19 active
consents; 2 revoked; sync success 57.1%; 1 DLQ event). The seven screenshots in
`competition/evidence/` were captured in that session. Afterwards the database was
verified unchanged (exact seed counts) and the server was stopped. **No application
code was modified for this package** — checksums of all files under `src/`,
`prisma/`, and `tests/` are identical before and after; the regression suite was
therefore not re-run.
