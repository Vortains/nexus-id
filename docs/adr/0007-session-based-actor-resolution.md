# ADR-0007: Actor resolution from server-side sessions (replaces the role header)

## Status

Accepted (V2, 2026-12-08). Supersedes the demo actor model described in the
V1 audit (`docs/final-technical-audit.md`, finding F-01).

## Context

In V1, API routes derived the caller's role from a self-asserted
`x-nexus-role` request header (`actorFromRequest` in `src/server/http.ts`).
The policy logic downstream was correct, but the role *source* was
unauthenticated: any HTTP client could claim ADMIN. The audit classified
this as the single largest gap between the prototype and production
(F-01, High), and it blocked closing F-02 (consent ownership), F-03
(unauthenticated admin reads), F-04 (asserted session-revocation
ownership), and F-05 (session expiry never enforced), because none of them
can be enforced without knowing *who* is calling.

The competition demo still needs to exercise admin paths interactively, so
the replacement must keep the walkthrough usable without reintroducing a
role assertion.

## Decision

**Resolve the actor exclusively from a server-issued session**
(`src/server/session.ts`):

- Every real sign-in flow (guest, WhatsApp OTP, email magic link, CBN ID)
  creates a `Session` row and returns an opaque 256-bit token whose
  **SHA-256 hash only** is stored (`Session.tokenHash`). The raw token
  travels in an HttpOnly, SameSite=Lax cookie (`nexus-session`); API
  clients may present it as a Bearer token instead.
- `resolveActor` looks the session up by token hash on **every**
  authenticated request, rejects REVOKED sessions, and enforces expiry
  (F-05): an ACTIVE session past `expiresAt` is transitioned to EXPIRED,
  audited, and rejected.
- The actor's role is read from the **account record** (`User.role`,
  USER | ADMIN) of the session's owner. Authentication (who) stays strictly
  separate from authorization (what): routes pass the resolved actor to
  the unchanged policy function (`authorizeAdminAction`) or to explicit
  ownership checks (`requireOwnerOrAdmin`).
- The `x-nexus-role` header path is **deleted**. A forged header is now
  simply ignored input (covered by regression tests).
- Admin reads enforce the previously unused `VIEW_ADMIN_DATA` policy
  action (F-03); consent mutations enforce ownership (F-02);
  session revocation verifies ownership against the actor (F-04).
- **Demo account switcher:** seeded accounts (including one ADMIN) are
  listed by `GET /api/auth/demo-accounts`, and `POST /api/auth/demo-login`
  issues a *real* session for the chosen account. Both endpoints exist
  only while `NEXUS_DEMO_MODE=true` and every use is audited
  (`AUTH_DEMO_LOGIN`). The switcher never asserts a role — it is a demo
  sign-in mechanism, and it must not exist in a production deployment.

## Consequences

**Positive**

- F-01, F-02, F-03, F-04, F-05, and F-08 are closed with regression tests
  (`tests/integration/security-v2.integration.test.ts`, plus a browser
  test for the signed-out admin console).
- Authorization decisions now rest on an authenticated identity; the
  policy function and domain boundaries did not change.
- Sessions have a real lifecycle: issuance, expiry, sign-out (revokes the
  current session), and per-account revocation all behave server-side.

**Negative / trade-offs**

- The demo presenter must sign in (one click in the switcher) before
  admin pages load; unauthenticated visits to Accounts/Sync/Audit now
  show an authorization error instead of data.
- The demo-login endpoint is itself a demo-only risk surface: it is
  gated by `NEXUS_DEMO_MODE`, audited, and documented here and in
  `docs/implementation-limitations.md` as forbidden in production.
- Session lookup adds one indexed query per authenticated request;
  acceptable at demo scale, and the same shape a production session store
  would take.
