# NEXUS-ID — Final Technical Audit

**Date:** 2026-12-08 (Asia/Jakarta) · **Scope:** full prototype at `~/workspace/nexus-id` · **Type:** audit & finalization, not redevelopment. No working module was rewritten; the only code change is one targeted defect fix in the Consent Hub page (F-13) plus test-synchronization changes in the E2E spec. Project is not a git repository (`git status`: not a git repository), so before/after is documented textually here.

**Method:** Phase 1 inspection (structure, README + all docs + 6 ADRs, Prisma schema, auth/policy/consent/sync source, all tests) with findings recorded before any modification; Phase 2 classification against the 7 Vortains engineering skills; Phase 3 live execution of the Rule 3/4/5/6 scenarios against the production build (34 scripted API checks, all passed); Phase 4 these documents + Playwright screenshots; Phase 5 full regression (below).

## Severity summary

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 1 (by-design, documented demo limitation) |
| Medium | 6 |
| Low | 6 (1 fixed during this audit) |
| Informational | 4 |

## Area-by-area audit

### 1. Firebase Custom Token vs ID Token handling — SOUND (Informational)
`src/server/auth.ts` keeps the two artifacts conceptually and physically separate: the `AuthProvider.createSessionTokens()` contract returns `{ customTokenRef, idTokenRef }`, the `Session` model stores both refs separately (`prisma/schema.prisma`), and `/api/auth/otp/verify` returns them as distinct fields with an explanatory note. `FirebaseAuthAdapter` refuses clearly when `FIREBASE_*` env vars are absent and documents the production sequence including `verifyIdToken(idToken, true)` (revocation check). No real token material exists anywhere in the system.
- **F-09 (Low):** `MockWhatsAppOtpProvider.createSessionTokens` derives the demo refs from `base64url(providerUserRef)` — the first ~6 characters of the phone number are recoverable from the ref returned by `/api/auth/otp/verify` and stored on the Session row. Demo refs only, but refs should be opaque random values (the `createSession` path in `src/server/services.ts` already uses random refs). Production: never derive token identifiers from PII.

### 2. Session lifecycle & token revocation — PARTIAL
Revocation works: `/api/accounts/[id]/revoke-session` sets `status=REVOKED, revokedAt`, audits `SESSION_REVOKED`, and emits outbox events; revalidation (`/api/session/revalidate`) refreshes the claims snapshot from central consent truth.
- **F-05 (Medium):** Session expiry is never enforced. `createSession` (`src/server/services.ts`) writes `expiresAt = now + 12h`, but no code path ever compares it or assigns the `EXPIRED` status (the value exists only in `src/domain/types.ts` unions and schema comments). A session remains `ACTIVE` indefinitely until explicitly revoked. Acceptable for a walk-through demo; a real deployment must enforce expiry on every authenticated read.
- **F-08 (Low):** `POST /api/session/revalidate` and `POST /api/sync/process` perform no actor check; any caller can refresh any user's snapshot or trigger processing of the whole pending queue. No state can be forged through them (revalidation only copies central truth; processing only applies the decision function), so impact is limited to nuisance/DoS in demo terms.

### 3. Centralized identity & SSOT consistency — SOUND
One `User` aggregate with `IdentityProvider` rows per method; dashboard statistics are computed from the database (`/api/dashboard`), never hardcoded — re-verified live during this audit (counts moved exactly as scenario actions dictated). Consent truth lives in `ConsentRecord`; downstream state is a mirror updated only through outbox events.

### 4. Separation of identity / customer relationship / entitlements — SOUND
`identityStatus`, `CustomerRelationship`, and `ServiceEntitlement` are separate models; tier is *derived* by `deriveTier`/`deriveEntitlements` (`src/domain/entitlement.ts`) and stored entitlement rows are recomputed by `syncEntitlementRows` after every relevant change. Verified live: SUSPENDED relationship → derived Tier 1 with all Tier 2 entitlements removed.

### 5. Server-side authorization for Tier 2 — SOUND, with one High design limitation
`deriveTier` requires a registered provider + `CBN_FIBER` relationship `ACTIVE` + `verifiedByServer === true`; `verifiedByServer` is set only by the server-side `simulatedCbnSubscriptionCheck` (`src/domain/cbn.ts`) inside the admin-gated `link-cbn` route, and `assertTier2ActivationAllowed` re-checks before activation. Verified live: USER role → 403; odd-digit (inactive) CBN id → verification `active:false`, tier stays 1; a request body containing `verifiedByServer:true` is rejected with 422 by the strict Zod schema (mass-assignment blocked).
- **F-01 (High, by-design & documented):** The actor role itself comes from the `x-nexus-role` header (`actorFromRequest` in `src/server/http.ts`, `resolveActorRole` in `src/domain/policy.ts`). Any HTTP client can self-assert `ADMIN` and perform every admin action. This is the documented demo actor model (see `docs/implementation-limitations.md`); the policy *logic* (default-deny, per-action gating) is correct and was verified, but the role *source* is not authenticated. It is the single largest gap between this prototype and production and must be replaced by role resolution from a verified session before any real deployment. Not fixed in this audit: replacing the actor model is an auth-system change, i.e. redevelopment, and the demo UI depends on it.
- **F-03 (Medium):** Read endpoints for admin data — `GET /api/accounts`, `GET /api/accounts/[id]`, `GET /api/audit`, `GET /api/sync` — perform no role check at all. The policy action `VIEW_ADMIN_DATA` is defined in `src/domain/policy.ts` but never enforced anywhere. Data returned is masked (see area 10), which bounds the exposure in demo terms.
- **F-04 (Medium):** `revoke-session` passes `isOwnResource: role === "USER"` — ownership is asserted by construction, never verified against the target user, so any USER-role caller can revoke *any* user's sessions. The route also carries a redundant `&& role !== "ADMIN"` condition after the policy call (policy already allows ADMIN), which obscures the logic.

### 6. Granular consent persistence & revocation — SOUND, one Medium
Three independent purposes with a pure state machine (`transitionConsent`, `src/domain/consent.ts`), version bumping, append-only history inserts, explicit revocation endpoint, and outbox emission — all verified end-to-end live (see `docs/consent-revocation-test.md`: 34-check run, Rule 3 steps all passed). Re-applying the same state is an idempotent no-op (no version bump, no event).
- **F-02 (Medium):** `POST /api/consent` and `POST /api/consent/revoke` perform no actor or ownership check — any caller who knows a `userId` can grant or revoke that user's consent. Within the demo's header-actor model there is no authenticated session to check against, but consent mutation is exactly the class of operation the OWASP API guidance (cybersecurity skill) requires object-level authorization for. Must be bound to the authenticated account owner (or an admin) in production.

### 7. Consent synchronization & event idempotency — SOUND
`SyncEvent.idempotencyKey` is `@unique`; `emitSyncEvents` skips already-existing keys; `decideProcessing` returns `DUPLICATE` for already-`PROCESSED` events with no state change and no double-apply — verified live (second delivery: outcome `DUPLICATE`, attempts unchanged, status stays `PROCESSED`).
- **F-11 (Low):** For `ENTITLEMENT_UPDATED` and `SESSION_REVOKED` emissions the version input to the idempotency key is `Date.now() % 100000` (eligibility and revoke-session routes) — two distinct changes landing in the same bucket could collide and the second event would be silently suppressed. Consent events use the real record version and are unaffected.
- **F-12 (Low):** On successful processing, `DownstreamService.lastConsentState` is set to the constant `"IN_SYNC"` rather than the actual mirrored consent/entitlement state — the mirror proves *that* an event was applied, not *what* state it carried (the payload does carry it).

### 8. Retry & DLQ behavior — SOUND
Verified live (see `docs/anti-desync-test.md`): failure → `RETRY_SCHEDULED` attempt 1 with ~2 s backoff, attempt 2 with ~4 s (exponential, `src/domain/backoff.ts`), attempt 3 → `DEAD_LETTER` with `lastError` preserved; replay without admin → 403; replay by admin after service restoration → `PROCESSED`. `replayEvent` only resets `DEAD_LETTER` events. Demo-scaled base delay (2 s) is documented; production schedule is in `docs/anti-desync.md`.

### 9. Audit log integrity — PARTIAL
Coverage is excellent: the live journey produced rows for `ACCOUNT_CREATED`, `SESSION_CREATED`, `AUTH_OTP_VERIFIED`, `CONSENT_UPDATED`, `CONSENT_REVOKED`, `ACCOUNT_LINKED`, `TIER_TRANSITION`, `SYNC_EVENT_CREATED/PROCESSED/FAILED/DLQ/REPLAYED`, `SESSION_REVALIDATED`, `ADMIN_ACTION`. Details contain no OTP codes, tokens, or raw PII (verified by scanning the journey user's full audit export).
- **F-06 (Medium):** Integrity is convention-only. `AuditLog` and `ConsentHistory` are ordinary mutable tables — no hash chain, no database-level append-only enforcement, and the `actor` column is a free string supplied by the calling code path. Anyone with database write access could alter history undetectably. Fine for a competition demo; production needs append-only storage or hash chaining plus authenticated actor identity.

### 10. Personal data minimization & masking — SOUND, one Medium
Admin list/detail serialize through `serializeUser(..., mask=true)` (`maskPhone`/`maskEmail`, `src/domain/masking.ts`) — verified live (`+62 ****-****-*111`). Guest identities are pseudonymous device hashes. Sync payloads and audit details carry no PII. OTP codes are stored only as hashes and never logged.
- **F-07 (Medium):** Auth endpoints return `serializeUser(user, false)` — the full unmasked record — plus a live session. For OTP-verified and CBN sign-in that is the account owner's own data after proof of possession. The email path, however, is a *simulated* magic link with no proof of mailbox ownership at all (`src/app/api/auth/email/route.ts`): anyone who knows an email address receives that account's unmasked record and a session. Clearly labeled simulation; in production the magic link itself is the proof and must be single-use, expiring, and delivered out-of-band.
- **F-10 (Low):** OTP hashes are fast unsalted SHA-256 scoped by phone (`hashOtp`). Mitigations present: 5 attempts max, 5-minute TTL, single active challenge, timing-safe comparison (`timingSafeEqual`). Production should use an HMAC with a server secret.
- **Informational:** no security headers are configured (`next.config.mjs` is empty); no rate limiting outside the OTP endpoints; guest accounts are not merged into a later registered account created on the same device; `processSyncEvent` loads all `PROCESSED` idempotency keys per call (O(n), fine at demo scale).

### F-13 — defect found and fixed during this audit (Low, app) 
The Consent Hub could display — and let an operator toggle/save — the *wrong user's* consent records: concurrent `load()` calls for different users raced, and the slower response won regardless of the selected user (`src/app/consent/page.tsx`). This made the Playwright journey test fail deterministically in this environment (Save reported "No changes to save" because the draft belonged to another user). **Fix:** a sequence guard in `load()` (stale responses are dropped), clearing stale data while a load is in flight, and marking the user as "touched" on toggle so the session-user default never overrides an operator mid-edit. No assertion was weakened; the E2E spec additionally selects the demo user explicitly (a real user action) and allows a longer timeout on the queue-drain step only (dev-server cold compile). After the fix: E2E 3/3 on two consecutive runs. Full detail in `docs/testing.md` conventions and the regression table below.

## Fixes performed in this audit

| # | File | Change |
|---|---|---|
| 1 | `src/app/consent/page.tsx` | Load sequence guard + clear stale records on load + toggle marks selection as operator-touched (F-13) |
| 2 | `tests/e2e/demo-scenario.spec.ts` | Explicit demo-user selection in both Consent Hub steps; 20 s timeout on the queue-drain assertion only (content unchanged) |

No other source files were modified. No test assertion was removed or weakened; Vitest suites are untouched.

## Regression results (Phase 5, 2026-12-08, after fixes)

| Check | Result |
|---|---|
| TypeScript typecheck (`npm run typecheck`) | Passed, no errors |
| ESLint (`npm run lint`) | Passed, no errors or warnings |
| Vitest (`npm test`) | 7 files, **60 passed, 0 failed** |
| Playwright E2E (`npm run test:e2e`) | **3 passed, 0 failed** — twice consecutively (49.8 s and 53.3 s runs) |
| Production build (`npm run build`) | Passed, compiled successfully |
| Live scenario suite (Rules 3/4/5/6, production server) | **34/34 checks passed** (see the two test documents) |

## Readiness assessment

**Competition demo: READY.** All six modules work, the 16-step journey passes in a real browser and at API level, simulations are labeled in the UI, and the database is left re-seeded to the pristine demo state.

**Production: NOT READY — and not claimed.** Vendor integrations (WhatsApp/Mekari Qontak, Firebase, CBN core) are simulated, actor identity is header-asserted (F-01), consent/admin endpoints lack authenticated authorization (F-02/F-03), session expiry is unenforced (F-05), and audit integrity is convention-only (F-06). See `docs/implementation-limitations.md` for the full list and what each item requires to close.

Screenshots (captured during the audit scenario run; the database was re-seeded afterwards): [overview](screenshots/overview.png) · [auth](screenshots/auth.png) · [consent](screenshots/consent.png) · [accounts](screenshots/accounts.png) · [sync](screenshots/sync.png) · [audit](screenshots/audit.png) · [architecture](screenshots/architecture.png)
