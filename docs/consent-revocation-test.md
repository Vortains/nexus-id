# Consent Revocation Test — Executed Evidence

**Date:** 2026-12-08 (Asia/Jakarta) · **Target:** production build (`next start`, port 3200) against a freshly seeded database · **Method:** scripted API calls (fetch), asserting on server responses and central database state via the API — never on frontend state alone. Part of a 34-check audit run; **all Rule 3 steps passed**. The same pipeline is also covered by `tests/integration/consent-revocation.integration.test.ts` (Vitest, passing) and by the Playwright journey.

## Test subject

A new account registered during the run via the simulated WhatsApp OTP flow (phone `+6281200001111`, display name "Audit User"), which issued an authenticated session with a claims snapshot taken from the central consent records.

## Steps executed and observed results

| # | Step (spec Rule 3) | Request | Observed result |
|---|---|---|---|
| 1 | Enable marketing consent | `POST /api/consent {purpose: MARKETING_COMMUNICATION, granted: true}` | `GRANTED`, version **2**, `eventsCreated: 2` |
| 2 | Create authenticated session holding the grant | Session issued at OTP verify; claims refreshed via `POST /api/session/revalidate` | Snapshot `MARKETING_COMMUNICATION: GRANTED`, `staleNow: false` |
| 3 | Revoke marketing consent | `POST /api/consent/revoke {purpose: MARKETING_COMMUNICATION}` | `REVOKED`, version **3**, `eventsCreated: 2`, `sessionStale: true` |
| 4 | Central record updated | `GET /api/consent?userId=…` | Central record `MARKETING_COMMUNICATION = REVOKED v3` |
| 5 | Synchronization event generated | Revocation response + `GET /api/sync` | 2 `CONSENT_REVOKED` events created (targets `DICBN_MARKETING`, `DRAMAHITS`), each with a unique idempotency key |
| 6 | Downstream marketing blocked | Process the `DICBN_MARKETING` event (`POST /api/sync/process`) → `PROCESSED`; then Scenario D evaluation `POST /api/sync/simulate {userId}` | `marketingProcessing: DISABLED_FAIL_CLOSED`, `marketingConsentStatus: REVOKED`; independent transaction evaluation still `allowed: true` on its own integrity controls |
| 7 | Stale token claims cannot override latest consent | `GET /api/consent?userId=…` session-claims block + the step-6 evaluation | Session snapshot still says `GRANTED` while central truth is `REVOKED`; the snapshot is flagged `stale: true`, and marketing processing follows the **central** record (blocked), not the stale snapshot |
| 8 | Audit history records the change | `GET /api/consent?userId=…` history + `GET /api/audit?userId=…&type=CONSENT_REVOKED` | Immutable history rows `NOT_SET → GRANTED v2` and `GRANTED → REVOKED v3`; audit log contains a `CONSENT_REVOKED` row for the user |

## Conclusion

Revocation propagates exactly as designed: central record first, immutable history appended, outbox events emitted, downstream marketing blocked, stale session claims detected and overridden by central truth, and a complete audit trail written. The session can be brought back in sync explicitly via revalidation (snapshot re-copied from the central records), which is the documented token-refresh simulation — the JWT/claims layer is never treated as the source of truth (ADR-0005).

**Caveat (from the security review, F-02):** the revocation endpoint itself performs no caller authorization check in this demo build; the *pipeline* is verified, the *endpoint authentication* is a documented production gap.
