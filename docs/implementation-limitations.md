# NEXUS-ID — Implementation Limitations

**Date:** 2026-12-08. The honest boundary of this prototype, consolidated from the final technical audit (`docs/final-technical-audit.md`) and security review (`docs/security-review.md`). Finding IDs match those documents.

**Bottom line:** NEXUS-ID is **competition-demo ready** and **not production ready**. Nothing in this list is hidden in the product: simulations are labeled in the UI, and this document exists so judges and future developers can see exactly where the demo ends and production work would begin.

**V2 update (2026-12-08):** Prototype V2 closed F-01–F-06 and F-08 (section B). The internal session/authorization model is now real — server-issued sessions, ownership checks, enforced expiry, hash-chained audit logs — while section A is unchanged: **every vendor integration is still simulated** (now centrally controllable from the Integration Simulator), so the production verdict stands.

**V3 update (2026-12-08):** Prototype V3 adds the consumer portal (`/my/*`) and the ecosystem experience (`/ecosystem`) on the same session and derivation core (ADR-0009). New honest boundaries specific to V3:

- The three ecosystem "services" are **panels in this prototype, not the real DramaHits / PasarGames.id / diCBN products**. They render centrally derived state from `/api/me/ecosystem`; no real service consumes NEXUS-ID yet. SSO between them is demonstrated as identity continuity within one session, not a real cross-domain SSO protocol (no OIDC/SAML federation).
- PasarGames **purchase history is simulated display data**, generated deterministically from the account id and labeled SIMULATED in the UI. No payment or store system is connected.
- The DramaHits **watchlist is seed-populated content** with no add/remove UI in V3; it demonstrates entitlement-gated content, not a finished product feature.
- The **demo account switcher** remains the way presenters sign in as seeded consumers/admin (DEMO ONLY, `NEXUS_DEMO_MODE`-gated, audited). Real consumers would use only the OTP/email/CBN flows.
- Email linking in the portal inherits **F-07**: the magic link is simulated, so a linked email is "verified" by the simulation, not by mailbox proof.

## A. Simulated vendor integrations (by design)

| Integration | What exists | What production requires |
|---|---|---|
| WhatsApp OTP via Mekari Qontak | `MockWhatsAppOtpProvider` implementing the real `AuthProvider` contract; demo code displayed under a DEMO ONLY banner when `NEXUS_DEMO_MODE=true` | Real Qontak API credentials, webhook handling, delivery status, and **never** returning the code to the client |
| Firebase Auth | `FirebaseAuthAdapter` stub with the correct sequence documented; refuses clearly when unconfigured; mock adapter returns labeled demo token *references* | `firebase-admin` integration: `createCustomToken`, client `signInWithCustomToken()`, `verifyIdToken(idToken, true)` with revocation check, session cookies |
| CBN subscription check | Deterministic server-side rule (`CBN-` + 8 digits, even final digit = active) in `src/domain/cbn.ts` | Real diCBN core-system API with authenticated server-to-server calls |
| Email sign-in | Account created/loaded directly; "magic link" is simulated (F-07) | Single-use, expiring magic-link tokens delivered to the mailbox |
| Downstream services (DramaHits, PasarGames.id, diCBN) | `DownstreamService` mirror rows + availability toggles; delivery = applying an event to the mirror | Real consumer endpoints/queues per service with their own idempotent handlers |

## B. Security & authorization gaps

### Addressed in Prototype V2 (2026-12-08)

| ID | Was | V2 resolution |
|---|---|---|
| F-01 (High) | Self-asserted `x-nexus-role` header | **Closed.** Header path deleted; actor resolved from server-issued session (hashed opaque token, HttpOnly cookie); role from the account record. Demo account switcher issues real sessions (demo-mode only). ADR-0007 |
| F-02 (Medium) | Consent endpoints without caller authorization | **Closed.** Owner-or-admin enforced on consent read/update/revoke; cross-account → 403 |
| F-03 (Medium) | Admin read endpoints unauthenticated | **Closed.** ADMIN session required; `VIEW_ADMIN_DATA` enforced (401 unauthenticated / 403 non-admin) |
| F-04 (Medium) | Session-revocation ownership asserted | **Closed.** Ownership verified against the authenticated actor |
| F-05 (Medium) | Session expiry never enforced | **Closed.** Expiry enforced on every authenticated request; sessions transition to EXPIRED and are audited |
| F-06 (Medium) | Audit integrity convention-only | **Closed.** SHA-256 hash chains on `AuditLog` + `ConsentHistory`, append-only by construction, admin integrity verification (API + UI). ADR-0008. Tamper-EVIDENCE, not tamper-proofing: no external anchor yet |
| F-08 (Low) | `sync/process`, `session/revalidate` unauthenticated | **Closed.** ADMIN / owner-or-admin / authenticated-actor requirements respectively |

### Addressed in Prototype V4 (2026-12-08)

| ID | Limitation (historical) | How V4 addressed it |
|---|---|---|
| F-07 (Medium) | Email sign-in/linking performed no mailbox-ownership proof | Real single-use verification tokens (HMAC digest stored, 15-min TTL, rate-limited, atomic single consumption, account-bound for linking). Only the *delivery transport* remains simulated (DEMO ONLY token surface, like OTP). See `docs/security-review.md` V4 addendum |
| F-09 (Low) | Mock token references derived from a base64 phone prefix | All token/reference generation is CSPRNG opaque now; the only remaining `Math.random` is simulator latency jitter |
| F-10 (Low) | OTP hash was fast unsalted SHA-256 | HMAC-SHA-256 keyed by `OTP_HMAC_SECRET`, constant-time compare; dev-only fallback secret logs a warning and is documented as non-production |

### Still open (must close before any real deployment)

| ID | Limitation | Closure path |
|---|---|---|
| — (new in V4) | OIDC provider protocol state (codes, grants, tokens, IdP sessions) uses the library's in-memory adapter: one provider process, restart ends federated sessions | Shared adapter (Redis/PostgreSQL) before any multi-process deployment (ADR-0010) |
| — (new in V4) | OIDC signing key is a demo keypair in `oidc/keys/jwks.json`; client secrets and HMAC secrets have labeled dev fallbacks | KMS/HSM key management with rotation; real secret store (see `docs/deployment.md`) |
| — (new in V4) | ID tokens are point-in-time snapshots: consent revoked centrally is visible at userinfo immediately, but a client reading only its ID token sees stale claims for up to the 10-minute token lifetime | Short lifetimes (done); a relying-party push/back-channel is out of scope for OIDC core flows |
| — (new in V4) | Email verification *delivery* is simulated; no real mailbox receives anything | Real mailer behind the existing issuance function (`docs/integration-contracts.md` §3) |
| — (new in V2) | Demo account switcher (`/api/auth/demo-login`) signs in as any seeded account without a password — by design for presenters, gated by `NEXUS_DEMO_MODE=true` and audited | Must not exist in production; it is not an authentication mechanism |
| — (new in V2) | Hash chain has no external anchor; a full-database rewrite could recompute it | Anchor the head hash in WORM/external storage |
| — (new in V2) | Session cookie is not `Secure` in demo mode (http://localhost); simulator modes are global per integration | HTTPS + Secure cookies in production; per-tenant chaos controls are out of scope |

## C. Functional & design limitations

| ID | Limitation |
|---|---|
| F-11 (Low) | Idempotency-key version for eligibility/session-revoked events is `Date.now() % 100000`; same-bucket collisions could suppress a legitimate event. Consent events use real record versions and are unaffected |
| F-12 (Low) | Downstream mirror records `lastConsentState: "IN_SYNC"` (a constant) instead of the actual mirrored state |
| — | Backoff is demo-scaled (2 s base, max 3 attempts); production schedule is in `docs/anti-desync.md` |
| — | SQLite file database for the demo. The PostgreSQL port is now **verified at the data-model level** (identical schema, migration applied to PostgreSQL 16, concurrency suite green — ADR-0011), but the full application regression has not been re-run with the app itself pointed at PostgreSQL, so the runtime default remains SQLite |
| — | Guest accounts are not merged into a registered account later created on the same device |
| — | No security headers configured; no rate limiting outside OTP endpoints; `processSyncEvent` scans all PROCESSED keys per call (fine at demo scale) |
| — | Hand-built shadcn-style UI primitives instead of the shadcn CLI output (ADR-0006). In V2 the `localStorage` profile is a display hint only — it holds no credential and is validated against the server session (`/api/session`) on every page load; the cookie session is the only credential |

## D. Environment limitations (sandbox only, not product defects)

- In this sandbox, Prisma engine and Playwright Chromium downloads are reset by the egress proxy; both were fetched with `curl` and installed locally (documented in `docs/testing.md`). On an unrestricted network all standard commands work as documented.
- The project is not under git version control in this workspace; change history for the audit is recorded in `docs/final-technical-audit.md` and `docs/testing.md`.
