# Deployment — NEXUS-ID (demo topology)

NEXUS-ID is a competition prototype. This document describes how the demo
topology runs and what a production deployment must change. Nothing here
makes the system production-ready; vendor integrations remain simulated
(see `docs/integration-contracts.md`).

## Processes and ports

| Process | Command | Port | Notes |
|---|---|---|---|
| NEXUS-ID app (Next.js) | `npm run dev -- -p 3100` or `npm run build && npm run start -- -p 3100` | 3100 | Admin console, consumer portal, ecosystem page, all `/api/*` |
| OIDC Provider | `npm run oidc` | 4100 | Issuer `http://localhost:4100`; discovery at `/.well-known/openid-configuration` |
| diCBN client (simulated) | `npm run client:dicbn` | 4101 | SIMULATED CLIENT APPLICATION |
| DramaHits client (simulated) | `npm run client:dramahits` | 4102 | SIMULATED CLIENT APPLICATION |
| PasarGames client (simulated) | `npm run client:pasargames` | 4103 | SIMULATED CLIENT APPLICATION |

Start everything at once with `npm run federation` (requires a prior
`npm run build` and `npm run db:setup`). The demo relies on `localhost`
cookie semantics: cookies are shared across ports on the same host,
which is what lets the OIDC provider read the NEXUS-ID session cookie.
A production deployment puts the issuer on its own subdomain of the same
registrable domain (or uses an explicit SSO handoff) — the session
bridge code does not change, only cookie scope configuration does.

## Environment variables

Copy `.env.example` to `.env`. Demo fallbacks exist so a fresh clone
runs; every value marked DEMO must be replaced outside local demos.

| Variable | Used by | Purpose |
|---|---|---|
| `DATABASE_URL` | app, provider, seed | Prisma datasource. Demo: `file:./dev.db` (SQLite). PostgreSQL path: see below. |
| `NEXUS_DEMO_MODE` | app | `true` enables demo-only surfaces: OTP code display, email demo tokens, the demo account switcher. **Must be off/unset in production.** |
| `OTP_HMAC_SECRET` | app | HMAC key for OTP challenge digests (F-10). V5: strict profiles (staging/production) require ≥32 chars and reject the DEV-ONLY fallback at startup; dev/test warn. See the V5 section below and ADR-0012. |
| `EMAIL_VERIFICATION_SECRET` | app | HMAC key for email verification token digests (F-07). Same V5 validation rules as `OTP_HMAC_SECRET`. |
| `APP_ENV` | all processes | V5 profile selector: `development \| test \| staging \| production`. Staging/production are strict (fail-fast validation, no fallbacks, demo mode forbidden). Unset → derived from `NODE_ENV`. |
| `OIDC_ISSUER` | provider, clients | Public issuer URL. Baked into every issued token; must match the URL browsers and clients use. Default `http://localhost:4100`. |
| `NEXT_PUBLIC_OIDC_ISSUER` | app | The auth portal's `return_to` allowlist origin for the OIDC detour. Must equal `OIDC_ISSUER`. |
| `NEXUS_APP_ORIGIN` | provider | Where unauthenticated users are sent to authenticate. Default `http://localhost:3100`. |
| `OIDC_PORT` | provider | Listen port (default 4100). Keep consistent with `OIDC_ISSUER`. |
| `OIDC_COOKIE_KEYS` | provider | Comma-separated signing keys for provider cookies. Demo defaults in code; set real random values outside demos. |
| `DICBN_CLIENT_SECRET` / `DRAMAHITS_CLIENT_SECRET` / `PASARGAMES_CLIENT_SECRET` | provider, clients | Confidential client secrets. Dev-only fallbacks are labeled in `oidc/clients.config.mjs`. |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | app | Firebase adapter (ADR-0003). Unset in the demo; the adapter refuses clearly without them. |
| `DATABASE_URL_PG` | migration tooling | PostgreSQL connection string used when applying `prisma/migrations-postgresql/` (see that directory's README). Not used by the running app, which defaults to SQLite. |
| `NEXUS_PG_TEST_URL` | tests only | Gates the PostgreSQL suites (`tests/integration/postgresql*.test.ts`). Unset → those suites skip cleanly and are reported as skipped, never as passed. |

Secrets are read from the environment only. They are never logged,
never written to the database, and never embedded in tokens, audit
details, or screenshots. The demo signing key for the OIDC provider
lives in `oidc/keys/jwks.json` (file mode 0600, git-ignored) — **demo
key management only**; production uses a KMS/HSM with key rotation and
publishes the same JWKS shape.

Sandbox note (this development environment only): Prisma commands need
the engine env vars described in `docs/testing.md`; hosted environments
with normal binary downloads do not.

## Database options

- **PostgreSQL (primary runtime, V6 / ADR-0013)**: set
  `DATABASE_URL=postgresql://…` (or `NEXUS_DB_DRIVER=postgresql`) and
  every process binds the PostgreSQL client generated into
  `generated/pg-client` from `prisma/schema.postgresql.prisma`;
  migrations live in `prisma/migrations-postgresql/` (`0001_init`,
  `0002_oidc_payload`). Seed with the same seed as SQLite:
  `DATABASE_URL=postgresql://… node prisma/seed.mjs`. The full app
  regression (Vitest + Playwright) passes on this binding.
  Staging/production profiles REFUSE to start on any other driver
  (lib/env.mjs). Pool size: Prisma's per-process pool, tunable via the
  `connection_limit` DATABASE_URL parameter; PgBouncer is the
  documented production pooling layer (not deployed in the sandbox).
- **SQLite (development/test adapter)**: `npm run db:setup` creates
  and seeds `prisma/dev.db`. WAL mode + 30 s busy timeout are enabled
  in `src/server/db.ts` (V3). Back up by copying the file while
  stopped. Known ceiling (V5-M9): single-writer serialization makes
  write p95 multi-second under concurrency — acceptable for dev/test,
  the reason it is no longer the primary runtime.

## Production checklist (not done here)

1. Replace every simulated integration (contracts doc §1) with real
   vendor connections; remove demo surfaces (`NEXUS_DEMO_MODE` off,
   demo account switcher and demo token displays gone).
2. Real secret management for all values above; rotate the OIDC signing
   keys into a KMS/HSM.
3. HTTPS everywhere; issuer on a production domain; secure cookie
   attributes reviewed for the cross-subdomain topology.
4. OIDC provider protocol state on a shared adapter (Redis/PostgreSQL)
   and more than one provider process behind a load balancer.
5. PostgreSQL (or another network store) as the application database,
   with `prisma migrate deploy` in the release pipeline and the full
   regression re-run against it.
6. External anchor for the audit hash-chain head (tamper evidence
   currently has no external anchor — V2 limitation, still open).
7. Rate limiting and abuse controls at the edge for the auth, token,
   and verification endpoints beyond the per-account limits in code.

---

# V5 addendum — operational deployment guide (2026-12-08)

## Environment profiles & fail-fast startup (ADR-0012)

All five processes validate their environment at startup through one
canonical module (`lib/env.mjs`; the app wraps it in
`src/server/env.ts`):

- `APP_ENV=development|test` — DEV-ONLY fallbacks allowed, warnings
  printed. This is how the demo and the test suites run.
- `APP_ENV=staging|production` — **strict**: missing/short/DEV-ONLY
  secrets, `NEXUS_DEMO_MODE=true`, a missing OIDC signing-key file
  (provider), or a non-https issuer (production) each abort startup
  with exit code 1 and a message naming the variables (never values).
- The app's enforcement point is `server.mjs` (`npm run start`):
  validation runs BEFORE the port opens. Bare `next start` does NOT
  enforce this reliably — Next.js logs an instrumentation error and
  may keep serving (observed in the V5 failure tests) — so production
  must start the app via `npm run start` / `node server.mjs`.
- Each OIDC client process reads ONLY its own secret variable
  (`DICBN_CLIENT_SECRET` etc.). The provider holds all three.

`.env.example` documents every variable. `.env` is git-ignored.

## Running the whole topology

```bash
npm run db:setup        # seed the demo database
npm run build           # production build
node scripts/run-all.mjs
```

`run-all` starts app (:3100, via server.mjs), provider (:4100), and
the three clients (:4101–4103), polls each service's readiness probe
(app `/api/ready`, provider `/ready`, clients `/health`) for up to
90 s, and reports the topology READY only when all five answer.
SIGTERM to run-all stops every child gracefully (verified: all
children exit 0, ports released). Note the demo posture: run-all
serves the production BUILD under the development PROFILE — a real
staging/production run sets `APP_ENV` accordingly and supplies real
secrets, and the same commands then enforce them.

Startup order no longer matters for correctness: clients retry
OIDC discovery and, since V5, a failed discovery is not cached — a
client started before the provider recovers on its own when the
provider appears (proven in scripts/failure-tests.mjs). The
orchestrator's readiness gating remains the primary mechanism; client
tolerance is the safety net.

## Health, readiness, shutdown contract

| Process | Liveness | Readiness | SIGTERM behavior |
|---|---|---|---|
| App | `GET /api/health` | `GET /api/ready` (503 iff DB unreachable; provider informational) | server.mjs closes HTTP, drains, exit 0 |
| Provider | `GET /health` | `GET /ready` (DB check) | closes server + provider, exit 0 |
| Clients | `GET /health` | n/a (no DB) | closes server, exit 0 |

Restart behavior: app and clients are stateless across restarts
(sessions live in the DB). The provider's protocol state (codes,
grants, refresh families) is in-memory — a provider restart ends
in-flight federated flows; users re-login. See
docs/implementation-limitations.md.

## Docker

`Dockerfile` and `docker-compose.yml` are provided as artifacts
(compose defines app, provider, three clients, and PostgreSQL with
healthchecks and depends_on conditions). **Docker deployment is NOT
VERIFIED**: the sandbox has no Docker binary, so the images were never
built or run; the compose file was validated only by parsing it.
The verified topology is the process-based runner above.

## Backup, rotation, observability

- Backup/restore: docs/backup-recovery.md (pg_dump + SQLite scripts,
  restore proven against a separate database with chain verification).
- Secret rotation: docs/secrets-rotation.md (incl. RS256 dual-key
  rollover via JWKS).
- Logs/metrics/dashboard: docs/observability.md (`/ops` page,
  `/api/metrics`, correlation IDs, redaction proof).
- Load characteristics: docs/load-testing-report.md (sandbox-only
  numbers; SQLite write ceiling measured).

---

# V6 addendum — what changed operationally (2026-12-08)

- **Database**: PostgreSQL is the primary runtime (ADR-0013, above).
  `scripts/run-all.mjs` propagates one `DATABASE_URL` to all five
  processes; the demo default remains the seeded SQLite file when no
  PG URL is set.
- **OIDC provider state** is durable (ADR-0014): provider restarts no
  longer invalidate flows or tokens. The provider requires database
  access at startup and reports it on `/ready`.
- **Demo surfaces** are profile-gated at runtime (ADR-0015): under
  `APP_ENV=staging|production` the demo switcher endpoints return 404
  and no demo codes/tokens are surfaced, even if `NEXUS_DEMO_MODE=true`
  is set (startup validation also refuses that combination). The seed
  script refuses strict profiles unless `NEXUS_ALLOW_DEMO_SEED=true`
  is set deliberately.
- **Key rotation** is an operator procedure: `npm run rotate-key --
  status|rotate|retire` (docs/key-management.md). Restart the provider
  after rotating; wait ≥ 15 min before retiring the old key.
- **Hash-chain checkpoints**: `npm run anchor` (SQLite) or
  `node scripts/anchor-checkpoint.mjs --anchors-dir anchors-pg` (PG);
  verify with `scripts/verify-anchor.mjs`. Schedule checkpointing
  alongside backups (docs/backup-recovery.md V6 addendum).
- **Docker**: Dockerfile/docker-compose.yml were statically revised
  for V6 (PostgreSQL binding, dependency ordering, non-root user) but
  remain **NOT VERIFIED** — no Docker binary exists in the authoring
  sandbox; no container has ever run this topology.

# Final Security Cleanup addendum — canonical env resolution & production build (2026-12-08, ADR-0016)

## Canonical profile resolution (F-14, Verified)

Every process resolves its profile **once, at startup**, and pins it:

- Entrypoints (app `server.mjs`, OIDC provider, the three clients, and
  the app instrumentation hook on the `next dev` path) call
  `pinProfile(process.env)` from `lib/env.mjs` **before** any
  framework code loads. The resolved profile is written to
  `NEXUS_PROFILE`.
- `resolveProfile()` consults the pin first. After startup, changes
  to `APP_ENV` or `NODE_ENV` — including Next.js setting
  `NODE_ENV=production` — **cannot** change the running process's
  profile. Startup validation and every runtime gate (demo gate,
  cookie `Secure` flag, DB-driver strictness) read the same value.
- **Missing `APP_ENV`**: documented fallback — `NODE_ENV=production`
  → production, `NODE_ENV=test` → test, otherwise development — and
  the derived value is pinned, so it is consistent process-wide.
- **Invalid `APP_ENV`**, an invalid `NEXUS_PROFILE`, or a pin that
  disagrees with an explicitly set `APP_ENV`: startup fails with a
  named error and a non-zero exit, in all five processes.
- **Orchestrators** (`scripts/run-all.mjs`, `scripts/federation.mjs`)
  resolve once and pass both `APP_ENV` and `NEXUS_PROFILE` explicitly
  to children; a child with a conflicting `APP_ENV` refuses to start.
- Diagnostic: `npm run profile-probe` runs the exact entrypoint
  sequence (pin + validate) and prints the resolved profile.

`NEXUS_PROFILE` is set by entrypoints/orchestrators, not a hand-tuned
knob: setting it inconsistently with `APP_ENV` is a startup error by
design.

## Production build without the demo surface

```bash
npm run build:production   # scripts/build-production.mjs
```

This builds with the demo surface **structurally excluded**:

- `src/app/api/auth/demo-accounts` and `src/app/api/auth/demo-login`
  are moved out of the tree for the build — the production route
  inventory (60 routes) contains neither (standard build: 62).
- `src/components/demo-switcher.tsx` is swapped for
  `demo-switcher.production.tsx` (null components) — the production UI
  bundle contains no switcher code, no demo-login client calls, and
  no switcher strings (bundle greps in the cleanup evidence below).
- Sources are always restored afterwards (failure/signal-safe).

Verified live against the production artifact (2026-12-08): the app
starts under `APP_ENV=production` on PostgreSQL; `GET
/api/auth/demo-accounts` and `POST /api/auth/demo-login` return 404 —
including with `?demo=true` query parameters and `x-demo-mode`
headers — and the served `/auth` HTML contains no switcher text.
What remains in the artifact by design: the demo OTP / demo email
token **fields** of the real auth routes (the server only populates
them when the profile gate allows it, and strict profiles refuse to
start with demo mode on), and the validator's published DEV-ONLY
comparison values inside **server** bundles only (they exist so
strict profiles can refuse them; zero occurrences in client bundles,
and no real secret or private key material anywhere in `.next`).

The standard `npm run build` remains the development/competition
build: demo surface present, profile-gated as since V6. Production
deployments must use `npm run build:production` **and** start via
`npm run start` (server.mjs) — bare `next start` does not enforce
startup validation (documented since V5).
