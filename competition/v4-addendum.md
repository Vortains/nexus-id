# NEXUS-ID V4 Addendum — Federated Identity & Integration-Ready Architecture

*Companion to the V1–V3 competition materials. Engineering facts only;
every number below is from the final V4 regression run of 2026-12-08.*

## What V4 added

1. **The last three audit findings are closed.**
   - **F-07 (email ownership):** email sign-in and portal email linking
     now require a single-use verification token (HMAC digest stored,
     15-minute TTL, rate-limited issuance, atomic single consumption —
     concurrent double-spend yields exactly one success, proven by
     test). Only the delivery transport remains simulated, labeled
     DEMO ONLY like the OTP pattern.
   - **F-09 (opaque references):** all token/reference generation is
     CSPRNG; nothing is derived from phone numbers or other PII.
   - **F-10 (OTP hashing):** OTP challenges store HMAC-SHA-256 digests
     keyed by a server secret, compared in constant time.
2. **NEXUS-ID is now a real OpenID Connect Provider** (ADR-0010):
   `oidc-provider` (certified library) in its own process on `:4100`,
   sharing the same database and the same session cookie as the app.
   Authorization Code Flow + PKCE S256 only, exact redirect URIs,
   RS256 ID tokens with a JWKS endpoint, discovery document,
   10-minute access/ID tokens, refresh tokens that rotate on every use
   — replaying a consumed token revokes the whole grant family
   (integration-tested).
3. **Three independent simulated clients** — diCBN (`:4101`),
   DramaHits (`:4102`), PasarGames.id (`:4103`) — each a real relying
   party (`openid-client`) with its own credentials and local session,
   holding **no membership state**: tier and entitlements arrive only
   in NEXUS-ID's tokens/userinfo. Signing in once at DramaHits carries
   the user into PasarGames and diCBN with no further credential entry
   (Playwright-verified, including a navigation audit of the SSO legs).
4. **Consent crosses the federation boundary live.** The `marketing`
   scope cannot enter a grant unless the central Marketing
   Communication consent is GRANTED (enforced server-side at grant
   time, not just in the UI), and userinfo recomputes claims from the
   central registry on every call: revoking in the portal removes the
   claims from an already-issued access token at the next read.
   Screenshots: `docs/screenshots-v4/` (9 frames of the real journey).
5. **Integration contracts documented** (`docs/integration-contracts.md`):
   auth provider, CBN verification, downstream outbox delivery,
   correlation IDs and structured logs, retry/idempotency/DLQ — plus a
   webhook authentication + replay-protection contract that is honestly
   marked *designed, not implemented* (no natural seam exists yet).
6. **PostgreSQL: verified, not just promised** (ADR-0011). The
   identical data model was migrated to a real PostgreSQL 16.16
   (migration SQL in `prisma/migrations-postgresql/`) and the
   architecture's concurrency properties were proven there: 24
   concurrent hash-chain appends, 12 concurrent consent changes, and
   outbox idempotency under concurrent duplicates — 3/3. The demo
   runtime remains SQLite; ADR-0011 states precisely what is and is
   not claimed.

## Verification (final run, 2026-12-08)

| Check | Before V4 | After V4 |
|---|---|---|
| Vitest | 97/97 (10 files) | **134 passed + 3 skipped** (15 files); the 3 skipped are the PostgreSQL suite, run separately: **3/3 passed** |
| Vitest (V4 continuation, 2026-12-08) | 134 passed + 3 skipped (15 files) | **143 passed + 6 skipped** (17 files); PostgreSQL suites run separately: **6/6 passed** (concurrency + new rollback/transaction suite). Continuation also enabled RFC 7009 revocation + RFC 7662 introspection on the provider (they were off by library default) — see `docs/v4-changelog.md` |
| Playwright | 10/10 | **12/12** |
| Typecheck / ESLint | clean | clean |
| Production build | 15 pages, 39 API routes | 15 pages, **41 API routes** |

Two real defects were found by the new tests during development and
fixed in the application (never in the tests): the IdP consent handler
initially trusted its own rendered UI for the marketing gate, and
declined scopes were not recorded as rejected on the grant, which made
consent re-prompt forever.

## What remains simulated / not production-ready

- Vendor integrations (WhatsApp, Firebase, diCBN core, downstream
  delivery) are still simulated; email *delivery* is simulated (the
  verification mechanics are real).
- The three client applications are stand-ins for the real services;
  the OIDC protocol between them and NEXUS-ID is genuinely implemented.
- OIDC provider protocol state is in-memory (single process); signing
  keys are demo-managed files; the full application regression has not
  been re-run with the app itself on PostgreSQL.
- The audit hash chain still has no external anchor, and the demo
  account switcher must not exist in production (unchanged V2 notes).

**Verdict: READY for the competition demo, including the federated
journey. Not production-ready** — see `docs/deployment.md` for the
production checklist.
