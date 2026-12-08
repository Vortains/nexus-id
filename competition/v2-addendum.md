# NEXUS-ID — Competition Evidence Addendum: Prototype V2 (2026-12-08)

**Why this file exists:** `competition/technical-evidence.md` describes the
V1 security posture, including audit finding F-01 (self-asserted role
header) as the top open issue. **Prototype V2 closed that finding and four
others**, so the V1 package now *understates* the system. This addendum
summarizes what changed; the V1 documents remain the record of the V1
state. Fresh screenshots of the updated application are in
`docs/screenshots-v2/` (9 images, including the new Integration Simulator
and the session panel).

## What V2 changed

| Area | Change |
|---|---|
| Authentication & authorization (F-01) | Role header deleted. Actors are resolved from server-issued sessions (opaque token, SHA-256 hash stored server-side, HttpOnly cookie); role comes from the account record. Demo admin access = signing in as the seeded ADMIN via a labeled demo account switcher that issues a real session (ADR-0007). |
| Consent ownership (F-02) | Consent read/update/revoke require the account owner or an ADMIN; cross-account attempts → 403. |
| Admin reads (F-03) | Accounts, audit, and sync APIs require an authenticated ADMIN session (401/403 otherwise); `VIEW_ADMIN_DATA` is enforced. |
| Session lifecycle (F-05) | Expiry enforced on every authenticated request; expired sessions transition to EXPIRED and are rejected. Auth Portal shows a live session panel with expiry countdown; sign-out revokes server-side. |
| Audit integrity (F-06) | `AuditLog` and `ConsentHistory` carry SHA-256 hash chains; an admin integrity check (API + Audit UI) detects and locates tampering (ADR-0008). |
| Integration Simulator (new) | `/simulator` controls all six simulated integrations (WhatsApp OTP, Firebase adapter, CBN verification, diCBN / DramaHits / PasarGames.id delivery) with NORMAL / TIMEOUT / UNAVAILABLE / INVALID_RESPONSE modes that genuinely change flow outcomes, a request/response inspection log, and correlation IDs linking consent changes → sync events → simulated calls. **Still simulation — no real vendor is connected.** |
| Observability | Overview now shows live session counts (active/expired/revoked), 24 h authentication & consent activity, tier transitions, retry events, integration health, and audit-chain status — all computed from application state. |

## Updated validation numbers (executed 2026-12-08)

| Check | V1 | V2 |
|---|---|---|
| Vitest (unit + integration) | 60/60 (7 files) | **80/80 (9 files)** — +5 hash-chain unit tests, +15 security/simulator integration tests; no V1 assertion removed or weakened |
| Playwright E2E | 3/3 | **4/4** — journey updated only where the new auth flow requires it (owner consent; admin steps after a real switcher sign-in; revoke confirmation), plus a new signed-out/admin authorization test |
| Typecheck / ESLint / production build | clean / clean / success | clean / clean / success (8 pages, 29 API routes) |

The new security tests cover exactly the V1 findings: unauthenticated
admin access, forged role header, cross-account consent modification,
expired session access, hash-chain tampering, and simulator
timeout → recovery. One real defect was found *by* the new tamper test —
an `onDelete: SetNull` foreign key silently rewrote audit rows when users
were deleted — and was fixed in the schema (ADR-0008), not in the test.

## What did NOT change

- All vendor integrations remain **simulated**; there is still no
  production integration evidence, and none is claimed.
- The verdict is unchanged: **competition-demo ready, explicitly NOT
  production-ready.** Remaining gaps (email magic-link proof, F-07;
  HMAC OTP hashing, F-10; external hash-chain anchor; production
  operations) are listed in `docs/implementation-limitations.md`.
