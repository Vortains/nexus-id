# NEXUS-ID V4 — Changelog

Federated Identity & Integration-Ready Architecture. V4 was delivered
in two passes on 2026-12-08: the initial implementation, and a
continuation pass (gap closure & verification against the detailed
continuation checklist). This changelog covers both; items added by
the continuation are marked **[continuation]**.

## Features

- **OIDC Provider** (`oidc/provider.mjs`, `npm run oidc`, issuer
  `http://localhost:4100`) built on `oidc-provider` 9.16.1 — no
  hand-rolled protocol primitives (ADR-0010):
  - Authorization Code Flow only, PKCE required with S256 as the only
    advertised method; implicit flow refused for registered clients.
  - Discovery (`/.well-known/openid-configuration`), JWKS (RS256),
    authorization, token, userinfo (`/me`), end-session endpoints.
  - Exact redirect-URI matching; state + nonce validated by the
    relying-party library on every client.
  - Refresh tokens with rotation on every use and grant-family
    revocation on replay of a consumed token.
  - **[continuation]** RFC 7009 token revocation and RFC 7662
    introspection **enabled** (`features.revocation` /
    `features.introspection` in `oidc/provider.mjs`). Both default to
    disabled in oidc-provider v9 and were missing from the initial V4
    configuration — `/token/revocation` did not exist. Discovery now
    advertises both endpoints (verified live).
  - SSO bridge: the provider resolves the existing NEXUS-ID session
    cookie (host-only, no `Domain` attribute — it cannot be sent to
    untrusted hosts) through the same hash → Session rule as the app;
    unauthenticated users detour to the auth portal with an
    allowlisted `return_to` and the flow resumes.
  - Consent-aware claims: `findAccount.claims()` reads the central
    consent registry live on every issuance and userinfo call;
    marketing claims exist only while the central consent is GRANTED.
    ID tokens remain point-in-time snapshots (≤ 10 min) — documented
    limitation, ADR-0010.
- **Three independent OIDC clients** (`clients/dicbn` :4101,
  `clients/dramahits` :4102, `clients/pasargames` :4103) on
  `openid-client` 6.9.1: separate Node processes, own
  client_id/secret/callback, own local session cookie (HttpOnly,
  host-only), library-verified ID tokens (JWKS signature, issuer,
  audience, expiry, nonce). No client stores membership/entitlement
  state; tier and entitlements render from NEXUS-ID responses only.
  Secrets are env-held (`DICBN_CLIENT_SECRET` etc.) with clearly
  labeled DEV-ONLY fallbacks in `oidc/clients.config.mjs` — that file
  is server-side configuration for the provider and the Node client
  servers; no secret value appears in the Next.js frontend (`src/`,
  `public/` — scanned in the continuation audit).
- **Federated SSO**: one NEXUS-ID authentication serves all three
  clients; later clients complete their flows with only their
  per-client consent screen (Playwright navigation audit proves the
  auth portal is never revisited on SSO legs).
- **Integration contracts & deployment docs**:
  `docs/integration-contracts.md`, `docs/deployment.md` (topology,
  full environment-variable table, production checklist).

## Security closures

| Finding | Status after V4 | Evidence |
|---|---|---|
| F-01 … F-06, F-08 | Addressed in V2 (unchanged) | `docs/security-review.md` V2 addendum |
| F-07 Email ownership | **Addressed** | Single-use 256-bit verification tokens, HMAC digest only (`EMAIL_VERIFICATION_SECRET`), 15-min TTL, rate limits, superseding, account-bound LINK tokens, atomic single consumption; old one-step email route deleted. Delivery simulated (DEMO ONLY surface), mechanics real. |
| F-09 PII-derived references | **Addressed** | All token references replaced with CSPRNG opaque values; regression test asserts no decodable PII and pairwise uniqueness. |
| F-10 OTP hashing | **Addressed** | HMAC-SHA-256 keyed by `OTP_HMAC_SECRET` over `phone:code`, `crypto.timingSafeEqual` verification; wrong-key digests never verify (tamper test). |
| F-11 Revocation/introspection config **[continuation]** | **Addressed** | See Features above; register entry in `docs/security-review.md`. |

## Test growth

| Suite | V3 | V4 (initial) | V4 (continuation) |
|---|---|---|---|
| Vitest | 97/97, 10 files | 134 passed + 3 skipped, 15 files | **143 passed + 6 skipped, 17 files** |
| PostgreSQL (env-gated, separate run) | — | 3/3 | **6/6** (+3 transaction rollback tests) |
| Playwright | 10/10 | 12/12 | **12/12** |
| Typecheck / ESLint / build | clean / clean / success | clean / clean / success | **clean / clean / success** |

Continuation test additions (no existing test or assertion modified):
`tests/integration/oidc-negative.integration.test.ts` (9 tests —
authorization-code replay, invalid audience + cross-client code
binding, revocation at userinfo/introspection, full RP-initiated
logout → `prompt=none` returns `login_required`, expired/revoked
NEXUS-ID session detours) and
`tests/integration/postgresql-rollback.integration.test.ts` (3 tests —
throw-after-writes rollback, mid-transaction constraint-failure
rollback, atomic-commit control).

## PostgreSQL status

**VERIFIED — for the data model and its invariants** (ADR-0011):
PostgreSQL 16.16, migration `0001_init` applied from empty (15
tables), 24 concurrent hash-chain appends, 12 concurrent consent
changes, outbox idempotency under concurrent duplicates, and
**[continuation]** transaction rollback/atomicity — 6/6 tests pass.
**Not claimed:** the application runtime still defaults to SQLite;
the full application regression has not been run against PostgreSQL
(re-pointing the suites requires changing the shared client binding
in `src/server/db.ts` — an architecture change, deliberately not done
in a gap-closure pass).

## Screenshots (docs/screenshots-v4/)

01–09 from the initial V4 run (federated journey incl. consent
grant/revocation propagation). **[continuation]** added:
10 — diCBN signed in via SSO; 11 — the same NEXUS-ID identity in all
three clients (composite of three genuine captures from one browser
session, one account); 12 — diCBN landing after federated logout
(signed-out state); 13 — live PostgreSQL status (genuine `psql`
output: version + table list; no credentials or personal data).

## Known limitations (unchanged honesty)

- Vendor integrations remain simulated; email *delivery* is simulated
  (verification mechanics are real); the three clients are stand-ins
  for the real services (the OIDC protocol between them and NEXUS-ID
  is real).
- Provider protocol state is in-memory (single process; a restart
  ends federated sessions); signing keys and client secrets are
  demo-managed (env/file, labeled fallbacks); issuer is
  `http://localhost` without TLS.
- Webhook signature/replay protection is specified in
  `docs/integration-contracts.md` as a contract — designed, not
  implemented (no natural seam in the simulated codebase).
- The audit hash chain has no external anchor; the demo account
  switcher must not exist in production.
- **NEXUS-ID V4 is ready for the competition demo and is explicitly
  not production-ready.**
