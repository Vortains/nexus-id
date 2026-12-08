# ADR-0010: Federated identity — node-oidc-provider as a separate process, bridged to the NEXUS-ID session

## Status

Accepted (V4, 2026-12-08).

## Context

V1–V3 proved central identity, consent, and entitlements inside one
application. The ecosystem thesis, however, is that *independent*
applications authenticate through NEXUS-ID. That requires a real OpenID
Connect Provider: discovery, JWKS, authorization-code flow with PKCE,
verifiable ID tokens, userinfo, and refresh semantics that relying
parties can consume with standard libraries — not a home-grown
JWT-shaped approximation labeled "OIDC".

Two findings from the audit also had to close in the same release
(F-07 email ownership, F-09 PII-derived references, F-10 OTP hashing);
they are covered in `docs/security-review.md` and not repeated here
beyond noting they landed first, before the provider work.

## Decision

### Library: `oidc-provider` (node-oidc-provider) + `openid-client`

Alternatives considered:

1. **Hand-rolled OIDC on Next.js route handlers.** Rejected. OIDC's
   security lives in dozens of small validations (PKCE binding, exact
   redirect matching, grant bookkeeping, replay detection). Writing them
   by hand in a competition timeframe invites exactly the subtle flaws
   the audit process exists to catch, and the brief explicitly forbids
   a simplified JWT flow labeled OIDC.
2. **`oidc-provider` (panva/node-oidc-provider).** Chosen. It is the
   reference-grade, certified OpenID Connect provider implementation for
   Node.js, maintained by a specification author. PKCE is verifiable in
   its source as S256-only; refresh-token replay of a consumed token
   revokes the whole grant family (verified in the installed source and
   again in our integration tests).
3. **Hosted IdP (Auth0/Keycloak/etc.).** Rejected for the prototype:
   the provider must read NEXUS-ID's own user, relationship, consent,
   and session tables live (consent-aware claims, SSO bridge), and an
   external service cannot do that; it would also make the demo depend
   on network accounts outside the sandbox.

Clients use **`openid-client` v6** — the same author's relying-party
library — so ID-token verification (JWKS signature, issuer, audience,
expiry, nonce) is done by the library, not by hand, in every client.

### Topology: separate process, shared database, shared session cookie

- The provider runs as its own Node process from this repository
  (`oidc/start.mjs`, `npm run oidc`, issuer `http://localhost:4100`),
  sharing the **same Prisma database** as the main application. Users,
  relationships, consent records, and sessions have exactly one source
  of truth; the provider's `findAccount` reads them live.
- **SSO bridge**: browsers on `localhost` share cookies across ports, so
  the provider reads the existing `nexus-session` cookie and resolves it
  through the same rule as the app (SHA-256 token hash → ACTIVE,
  unexpired `Session` row, `oidc/provider.mjs: resolveNexusSession`).
  When no valid NEXUS-ID session exists, the login interaction redirects
  to the NEXUS-ID auth portal with an allowlisted `return_to`, and the
  flow resumes after authentication. The provider never sees passwords
  or OTPs and never issues NEXUS-ID sessions.
- The provider's own SSO session (30-minute TTL) is a second,
  independent layer; the NEXUS-ID session remains authoritative for
  "who is this person" on every new authorization request's login step.

### Protocol posture

- Authorization Code Flow **only** for registered clients: per-client
  `response_types: ["code"]`, `grant_types: ["authorization_code",
  "refresh_token"]`. Implicit requests are refused (tested). PKCE is
  **required** for every client and S256 is the only advertised method.
- Exact redirect-URI matching (library default; an unregistered URI is
  rejected with no redirect — tested).
- RS256 ID tokens signed with a demo RSA keypair generated on first run
  and persisted to `oidc/keys/jwks.json` (mode 0600, git-ignored).
  **Demo key management only**: production must hold keys in a KMS/HSM
  with rotation; the JWKS endpoint shape does not change.
- TTLs: authorization code 60 s, access token 10 min, ID token 10 min,
  refresh token 7 days, interaction 10 min, grant 7 days, IdP session
  30 min. The library's default 15 s clock tolerance applies (the
  expiry test zeroes it on a dedicated instance to observe the 401).
- Provider state (codes, grants, tokens, IdP sessions) uses the
  library's in-memory adapter. Acceptable for the demo topology (one
  provider process, restart = all federated sessions end); production
  requires a shared adapter (e.g. Redis/PostgreSQL) — the library
  supports it without protocol changes.

### Refresh tokens: implemented, rotation + replay detection

Refresh tokens are supported with `offline_access` (which itself
requires an explicit `prompt=consent` authorization request and a
separate consent checkbox). Rotation is set to **every use** (stricter
than the library default of rotating after 70 % of lifetime). Reuse of
a consumed refresh token revokes the entire grant family — the rotated
successor dies with it. All three properties are covered by integration
tests (`tests/integration/oidc.integration.test.ts`) and were verified
manually against the running provider before the tests were written.

### Consent-aware claims

Scopes split into essential (`openid profile email entitlements`) and
optional (`marketing`, `offline_access`), shown as such on the consent
screen. The `marketing` scope:

- can only be **offered** when the central Marketing Communication
  consent is GRANTED — the checkbox renders disabled otherwise, **and**
  the consent POST handler re-checks the central record server-side
  before the scope may enter a grant (a test posts the scope directly
  and is refused; the UI state alone is never trusted);
- produces claims (`marketing_opt_in`, `marketing_consent_version`)
  that `findAccount.claims()` computes **live** from the central
  registry on every token issuance and every userinfo call. Revoking
  centrally therefore removes the claims from userinfo on the *same*
  access token at the next read — the processing boundary the
  architecture promises (ADR-0005's rule, extended across the
  federation).

Honest freshness limits: **ID tokens are point-in-time snapshots** —
a client that only reads its ID token sees consent as of issuance until
it refreshes (≤ 10 min) or re-reads userinfo. Access tokens are opaque
and checked live at userinfo/introspection, but a client caching
userinfo responses caches staleness too. There is no push channel to
relying parties in this design; short lifetimes are the mitigation.

### Clients

Three independent simulated relying parties (`clients/dicbn`,
`clients/dramahits`, `clients/pasargames` on ports 4101–4103), each
with its own `client_id`/secret (env-held, dev fallbacks labeled),
its own local session cookie, and no shared state. A shared factory
(`clients/common.mjs`) removes triplicated plumbing only. Clients hold
tokens and the last userinfo response; they have **no membership state**
— tier and entitlements are rendered from NEXUS-ID responses, and the
pages say so. All three are labeled SIMULATED CLIENT APPLICATIONS.

## Addendum — V4 continuation (2026-12-08)

A gap-closure pass over this ADR's implementation found and fixed two
things, recorded here rather than rewriting the decision above:

1. **Revocation and introspection were not actually enabled.**
   `oidc-provider` v9 ships `features.revocation` and
   `features.introspection` **disabled by default**; the original V4
   configuration never turned them on, so `/token/revocation` did not
   exist even though the protocol posture above (and the freshness
   discussion) assumed token revocation was available. Both features
   are now enabled in `oidc/provider.mjs`. This was a configuration
   gap, not a design change: no protocol behavior above is altered,
   and the endpoints are covered by
   `tests/integration/oidc-negative.integration.test.ts` (revoked
   access token → userinfo 401 and introspection `active:false`;
   revoked refresh token → `invalid_grant`).
2. **Dependency versions, as installed and verified 2026-12-08:**
   `oidc-provider` **9.16.1**, `openid-client` **6.9.1** (both pinned
   by `package-lock.json`; `package.json` ranges are `^9.16.1` /
   `^6.9.1`), with `jose` 6.3.0 present as their shared transitive
   dependency. The negative-path suite additionally covers
   authorization-code replay, cross-client audience/code binding, and
   RP-initiated logout (full `logout=yes` end-session → `prompt=none`
   fails with `login_required`), plus expired/revoked NEXUS-ID sessions
   detouring to the portal.

## Consequences

- The demo can now show the ecosystem journey end to end in a browser:
  authenticate once at NEXUS-ID, then enter DramaHits, PasarGames.id,
  and diCBN without re-entering credentials (Playwright-verified,
  including a navigation audit proving the auth portal is never
  revisited on SSO legs).
- Two processes (app + provider) share one database; the documented
  startup sequence is `npm run federation` (or the individual scripts).
- The provider is demo-grade in exactly three named ways: in-memory
  protocol state, file-held demo signing keys, and `http://localhost`
  issuer. None of them is a protocol shortcut; all three are deployment
  properties to change, not code to rewrite.
