# V5 Infrastructure Audit — NEXUS-ID

**Date:** 2026-12-08 (Asia/Jakarta). **Scope:** deployment structure, environment
configuration, database, sessions, logging/error handling, dependencies,
build/runtime requirements, and simulated integrations of the V4 codebase
(app `:3100`, OIDC provider `:4100`, clients `:4101–4103`). This audit was
performed **before** any V5 code change. A static audit alone never justifies
a production-ready claim; severities below describe the gap between the
current state and an operable production deployment of this architecture.

## Summary

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 3 |
| Medium | 8 |
| Low | 5 |

## High

### V5-H1 — Nothing stops a production deployment from running on publicly known DEV-ONLY secrets
`src/domain/otp.ts` and `src/domain/email-verification.ts` fall back to
hard-coded, published-in-source HMAC secrets (`nexus-id-dev-only-otp-hmac-secret`,
`nexus-id-dev-only-email-verification-secret`) with only a console warning.
`oidc/provider.mjs` defaults the provider cookie signing keys to
`nexus-id-dev-cookie-key-1/2`, and `oidc/clients.config.mjs` ships dev-only
client secrets. No startup validation exists anywhere: a staging/production
deployment that forgets to set the environment silently runs on secrets any
reader of this repository knows. OTP digests and email-verification digests
would be forgeable. **This is the single largest operational security gap.**

### V5-H2 — Demo surfaces are one environment variable away from production
`NEXUS_DEMO_MODE=true` enables the demo account switcher (issues real
sessions for seeded accounts, including ADMIN), on-screen OTP codes, and
demo email tokens (`.env`, `docs/deployment.md`). Nothing refuses to start
when demo mode is combined with a production-like configuration. If the demo
build were deployed as-is with the demo flag on, account takeover would be
trivial.

### V5-H3 — No backup or disaster-recovery capability exists
There are no backup scripts, no restore procedure, no retention policy, and
no documented migration rollback strategy for either database (SQLite file
or PostgreSQL). The OIDC signing key (`oidc/keys/jwks.json`) has no backup
or rotation procedure. Loss of the sandbox/host would lose the demo dataset,
the audit chain, and the signing key (invalidating every federated session).

## Medium

### V5-M1 — No structured logging, no correlation/request IDs
Server code contains exactly one `console.error` (`src/server/http.ts`,
`problemResponse`); the provider and clients log only startup lines via
`console.log`. There is no request log, no correlation ID propagation
between app → provider → clients, and no error classification beyond the
RFC 9457 problem `code` in HTTP responses. Debugging a cross-process
federation failure means reading four terminals with no shared identifier.

### V5-M2 — No health, readiness, or metrics endpoints
No process exposes `/health`, `/ready`, or `/metrics`. The V2/V3 dashboard
computes *domain* statistics, but there is no liveness/readiness signal for
an orchestrator, no DB-connectivity probe, and no operational view of
service health across the five processes.

### V5-M3 — No graceful shutdown in the provider or client processes
`oidc/start.mjs` and `clients/*/server.mjs` call `server.listen(...)` and
install no SIGTERM/SIGINT handlers; in-flight authorization flows are cut
when the process is killed. The app relies on Next.js defaults. The
`scripts/federation.mjs` launcher forwards SIGTERM to children but does not
wait for them to exit.

### V5-M4 — Startup-order fragility in the demo topology
`scripts/federation.mjs` starts all five processes simultaneously and waits
for nothing. Two concrete fragilities: (a) a client whose first OIDC
discovery happens while the provider is down caches the *rejected*
discovery promise in `clients/common.mjs` (`configPromise ??= ...`) and can
never recover without a restart; (b) the provider accepts HTTP traffic
before its first database query succeeds (DB errors surface only at first
interaction). There is no readiness gating anywhere.

### V5-M5 — OIDC provider protocol state is in-memory, single-process
Documented since V4 (ADR-0010): grants, codes, and sessions live in the
provider process memory. A provider restart ends all federated sessions;
horizontal scaling is impossible. Acceptable for the demo; a hard blocker
for production availability claims.

### V5-M6 — Application runtime is SQLite; PostgreSQL is verified for the data model only
ADR-0011 boundary, unchanged: the PG migration applies cleanly and the
concurrency invariants hold on PostgreSQL 16, but the running app binds the
SQLite client (`src/server/db.ts`). A single-file database is not a
production data tier (no network access, no replication, single-writer).

### V5-M7 — `.env` is not covered by `.gitignore`
`.gitignore` ignores `.env*.local` but **not `.env` itself**, which in this
workspace contains real (demo) HMAC secrets. The project is not currently a
git repository, so nothing has leaked; the first `git init && git add .`
would commit the secrets. The signing-key directory `oidc/keys/` *is*
ignored correctly.

### V5-M8 — No dependency vulnerability scanning in the workflow
`npm audit` was attempted during this audit and **failed**: the sandbox
egress policy rejects the npm audit endpoint (`403 policy_denied` from
`registry.npmjs.org/-/npm/v1/security/audits/quick`). Dependency
vulnerability status is therefore **NOT VERIFIED** in this environment;
versions in use are pinned by `package-lock.json` (Next 14.2.29,
oidc-provider 9.16.1, openid-client 6.9.1, Prisma 5.22) but no advisory
cross-check could be executed.

## Low

### V5-L1 — No HTTP security headers
`next.config.mjs` is empty (noted since the V1 audit): no CSP, HSTS,
`X-Content-Type-Options`, or frame controls on the app. The provider and
clients serve their own HTML without headers as well.

### V5-L2 — Session cookie `secure` flag is conditional on a demo flag
`sessionCookieOptions` (`src/server/session.ts`) sets `secure` only when
`NODE_ENV=production` **and** `NEXUS_DEMO_MODE !== "true"`. Correct for the
demo, but the coupling means a mis-set demo flag silently downgrades cookie
transport security in production.

### V5-L3 — Rate limiting exists only inside auth domain logic
OTP issuance/verification limits are per-account in code; there is no
edge or per-IP limiting for the token, discovery, or verification
endpoints (deployment checklist item since V4, still open).

### V5-L4 — Restart behavior is undocumented
Nothing documents what survives a restart of each process (app: DB-backed
sessions survive; provider: nothing survives; clients: local sessions are
in-memory maps and are lost). Operators must read source to learn this.

### V5-L5 — Environment documentation is a table, not a contract
`docs/deployment.md` lists variables and demo fallbacks, but there are no
named environment profiles (development/test/staging/production), no
required-vs-optional distinction enforced anywhere, and `.env.example`
documents several V4 variables only as commented-out lines.

## What is sound (verified in this audit)

- All 41 API routes funnel through `ok()` / `problemResponse()`
  (`src/server/http.ts`) — a single seam for error shape (RFC 9457),
  which V5 uses for metrics/logging instrumentation.
- Sessions are DB-backed and survive app restarts; expiry/revocation are
  enforced per request (F-05). The provider resolves the same session
  store read-only; it holds no identity state of its own.
- Hash-chained, append-only audit/consent records with a verification
  endpoint (`/api/audit/integrity`) — a real operational signal to expose.
- Client secrets are read from environment variables with labeled
  fallbacks; the private signing key is file-only (0600, git-ignored),
  never served (JWKS publishes only public components) and never logged.
- PostgreSQL migration + concurrency suite exist and are env-gated
  honestly (skipped, never faked, when `NEXUS_PG_TEST_URL` is unset).

## Simulated integrations (unchanged from V4)

WhatsApp OTP delivery (mock provider), Firebase token exchange (adapter
stub, refuses without credentials), CBN subscription verification
(deterministic simulator), downstream delivery to diCBN / DramaHits /
PasarGames.id (in-database mirrors + the three simulated OIDC client
apps), and email delivery (demo token surface). The OIDC *protocol*
between provider and clients is real; the business integrations behind it
are not. See `docs/integration-contracts.md`.
