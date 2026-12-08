# NEXUS-ID

A centralized identity management prototype for the DIGDAYA NEXUS ecosystem — auth, consent, account linking, and entitlements across **DramaHits**, **PasarGames.id**, and **diCBN**.

Built for a Business Case Competition. This is a **competition prototype, not a production deployment**. It does not build DramaHits, PasarGames.id, or diCBN themselves; it builds the shared identity layer that would sit between them.

## What it demonstrates

| Section | Route | What it shows |
|---|---|---|
| Identity Overview Dashboard | `/` | Users, tiers, entitlements, and sync health at a glance |
| Authentication Portal | `/auth` | Guest access, WhatsApp OTP, email, and CBN sign-in flows |
| Granular Consent Hub | `/consent` | Per-purpose consent, versioning, history, and revocation |
| Three-Tier Account Management | `/accounts` | Tier 0 / 1 / 2 accounts, identity verification, session control |
| Anti-Desync Control Center | `/sync` | Outbox sync events, retries, backoff, dead-letter queue, replay |
| Integration Simulator *(V2)* | `/simulator` | Fault-injection control center for the six simulated vendor integrations, with a call-inspection log and correlation IDs |
| Architecture & Audit Log | `/architecture`, `/audit` | Client-rendered Mermaid diagrams and the append-only, hash-chained audit trail |
| My NEXUS-ID Portal *(V3)* | `/my` | The consumer's own overview, profile, connected accounts, privacy & consent, security & sessions, and membership — served by session-scoped `/api/me/*` |
| DIGDAYA Ecosystem *(V3)* | `/ecosystem` | diCBN, DramaHits, and PasarGames.id experiences driven by one centrally derived entitlement state — no per-service membership copies |
| Federated Identity *(V4)* | IdP on `:4100`, clients on `:4101–4103` | NEXUS-ID as a real OpenID Connect Provider (Authorization Code + PKCE, JWKS, refresh rotation/replay detection) with three independent simulated client applications and SSO across them; email ownership verification (F-07), opaque token references (F-09), HMAC OTP digests (F-10) |

## Stack

- **Next.js 14** (App Router), **React 18**, **TypeScript** (strict)
- **Tailwind CSS 3** with semantic navy/accent design tokens; hand-built shadcn-style UI primitives in `src/components/ui` (button, card, input, select, switch with `role=switch`, badge, states)
- **Prisma 5 + SQLite** file database
- **Zod** validation on every API body (strict schemas)
- **Vitest** (unit + integration), **Playwright** (end-to-end)
- **Mermaid**, rendered client-side on `/architecture`

## Getting started

```bash
npm install
npm run db:setup   # prisma generate + db push + seed
npm run dev        # http://localhost:3000
```

`npm run db:setup` creates the SQLite file database and seeds it with realistic Indonesian demo data: 13 users (3 guests, Tier 1 and Tier 2 mixes, including one SUSPENDED CBN relationship that derives Tier 1, and one ADMIN account for the demo switcher), consents and history, sessions, 7 sync events in mixed states including one `DEAD_LETTER`, 12 audit rows, 4 downstream services, and the six Integration Simulator configs in NORMAL mode. Audit and consent-history seed rows are written already hash-chained (V2).

> Sandbox note: if `prisma generate` fails with `ECONNRESET` while downloading engine binaries (seen behind restrictive egress proxies), see the environment notes in [docs/testing.md](docs/testing.md) for a verified workaround. On an unrestricted network the commands above work as-is. Playwright's Chromium download is subject to the same restriction; the Stage 6 QA results, including what was verified at API level instead, are also recorded in [docs/testing.md](docs/testing.md).

### Other scripts

```bash
npm run build       # production build
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint
npm test            # Vitest unit + integration
npm run test:e2e    # Playwright (port 3100, requires npm run db:setup first)
npm run oidc        # the OIDC Provider on :4100 (V4)
npm run client:dicbn / client:dramahits / client:pasargames   # simulated clients on :4101–4103 (V4)
npm run federation  # everything at once: app :3100 + IdP :4100 + clients :4101–4103
                    # (requires a prior `npm run build` and `npm run db:setup`)
```

### Operations (V5)

```bash
npm run run-all        # all five processes with readiness gating + graceful group shutdown
npm run failure-tests  # scripted failure injection (provider down, bad key, DB down, SIGTERM…)
npm run load-test      # modest sandbox load test (topology must be running)
npm run backup:pg      # pg_dump with retention (needs NEXUS_PG_URL)
npm run backup:sqlite  # WAL-checkpointed copy of the demo DB
```

Environment profiles (`APP_ENV=development|test|staging|production`)
gate secret validation: staging/production fail startup without real
secrets and with demo mode on (ADR-0012). The admin console has an
**Operations** page (`/ops`) with live service health, chain status,
sync queue, and error records — see
[docs/observability.md](docs/observability.md),
[docs/deployment.md](docs/deployment.md) (V5 addendum),
[docs/backup-recovery.md](docs/backup-recovery.md),
[docs/secrets-rotation.md](docs/secrets-rotation.md), and
[docs/load-testing-report.md](docs/load-testing-report.md).

## Demo walkthrough (summary)

> **V2 authorization:** since the security upgrade, admin surfaces require a real session. The presenter signs in as the seeded ADMIN (**Nadia Prameswari**) via the clearly labeled *demo account switcher* on `/auth` — it issues a real server session; there is no role header anymore. A signed-in user manages **their own** consent; admins may manage any account.

1. Start as a guest — Tier 0.
2. Register with WhatsApp OTP — Tier 1. The session panel on `/auth` shows the live session and its expiry.
3. In the Consent Hub (signed in as that user), enable the three purposes separately.
4. Sign in as the ADMIN via the demo switcher, open the account on `/accounts`, and link a CBN account with an even-final-digit id (e.g. `CBN-88001236`) — server verification derives Tier 2 and unlocks Tier 2 entitlements.
5. Revoke marketing consent (confirmation dialog) — a sync event appears.
6. On `/sync`, toggle a DramaHits outage, watch retry/backoff, see the event reach the dead-letter queue after 3 attempts, restore the service, and replay the event.
7. On `/simulator`, set the WhatsApp provider to TIMEOUT and request an OTP to watch the flow fail like a real outage; set it back to NORMAL to recover. Every simulated call is in the inspection log.
8. Finish on `/audit` for the full audit trail — and run the hash-chain integrity check at the top of the page.

The full 16-step presenter script, with talking points and the odd-digit failure case, is in [docs/demo-script.md](docs/demo-script.md).

### V3 consumer & ecosystem journey

1. Register with WhatsApp OTP on `/auth`, then open **My NEXUS-ID** (`/my`) — the portal shows only your own account: tier, providers, entitlements, security notifications, and recent activity.
2. On `/my/accounts`, link an email, then link your CBN ID (`CBN-…` with an even final digit). The server verifies the subscription through the simulator and you become **Tier 2** — no admin involved.
3. Open `/ecosystem`: diCBN recognizes your ACTIVE fiber relationship and Speed Boost, DramaHits shows VIP active and your watchlist, PasarGames.id shows your Game UID and Game Pass eligibility — all from the same identity, with a pinned identity bar proving it is one session.
4. In **Membership & Benefits** (`/my/membership`), see the derived tier and exactly which requirements unlocked it. Tier cannot be edited anywhere.
5. As ADMIN (demo switcher), set that account's CBN eligibility to **SUSPENDED** on `/accounts`, switch back, and refresh `/ecosystem`: VIP, Game Pass, and Speed Boost are all gone and the portal is back to Tier 1 — because entitlements are derived at read time, not copied per service.
6. Finish on `/my/security` (revoke a session) and `/my/privacy` (revoke marketing consent; the central registry updates and sync events are emitted, exactly as in the admin Consent Hub).

### V4 federated journey

Start the federation (`npm run federation`, or the four processes individually — see [docs/deployment.md](docs/deployment.md)):

1. Open the **DramaHits client** (http://localhost:4102) and choose **Sign in with NEXUS-ID**. The browser detours to the NEXUS-ID auth portal (authenticate once, e.g. WhatsApp OTP), then to the IdP consent screen on `:4100` — essential scopes are fixed; *marketing* and *offline access* are optional, and marketing is **unavailable** until you grant it centrally.
2. Back at DramaHits you are signed in: identity, Tier, and entitlements all come from NEXUS-ID tokens/userinfo. The client holds no membership state of its own.
3. Open **PasarGames.id** (http://localhost:4103) and sign in — no credentials are asked again (the shared NEXUS-ID session provides SSO); only its consent screen appears. Same for **diCBN** (http://localhost:4101).
4. In **My NEXUS-ID → Privacy & Consent**, grant Marketing Communication. Sign out of PasarGames (the IdP asks for logout confirmation) and back in: the consent screen now offers the marketing scope, and the client shows **OPTED IN**.
5. Revoke marketing in the portal, then press **Refresh from NEXUS-ID (userinfo)** in the client: the marketing claims are gone on the *same* access token — revocation is effective at the processing boundary.
6. Email sign-in on `/auth` is now a two-step ownership verification (request → open the simulated magic link); the same gate protects email linking in the portal (F-07).

## Project layout

```text
src/domain/   Framework-free pure TypeScript: types, entitlement, consent,
              otp, sync, policy, cbn, masking, hashchain, errors (RFC 9457)
src/server/   db.ts (Prisma singleton), services.ts, auth.ts, http.ts,
              session.ts (V2 actor resolution), simulator.ts (V2)
src/app/      Pages (/, /auth, /consent, /accounts, /sync, /simulator,
              /audit, /architecture, /my/* consumer portal, /ecosystem)
              and API routes under /api (incl. session-scoped /api/me/*)
src/components/ui/  Hand-built shadcn-style UI primitives
prisma/       schema.prisma and seed.mjs; schema.postgresql.prisma +
              migrations-postgresql/ (V4 PostgreSQL path, ADR-0011)
oidc/         (V4) the OpenID Connect Provider: provider.mjs (oidc-provider
              config, interactions, consent-aware claims), start.mjs,
              clients.config.mjs, keys/ (demo signing key, git-ignored)
clients/      (V4) three independent simulated OIDC relying parties
              (dicbn :4101, dramahits :4102, pasargames :4103) on a
              shared factory (common.mjs); each has its own credentials
              and local session, and no membership state
tests/        unit, integration (incl. OIDC + env-gated PostgreSQL), e2e
docs/         Architecture, flows, schema, testing, demo script,
              integration contracts, deployment, ADRs
```

API routes under `/api`: `dashboard`, `auth/guest`, `auth/otp/request`, `auth/otp/verify`, `auth/email/request` + `auth/email/verify` (V4 two-step ownership verification, replacing the one-step V1–V3 `auth/email`), `auth/cbn`, `auth/signout`, `auth/demo-accounts`, `auth/demo-login` (demo-mode only), `session`, `consent` (GET/POST), `consent/revoke`, accounts list/detail, `accounts/[id]/verify-identity`, `link-cbn`, `eligibility`, `revoke-session`, `session/revalidate`, `sync` (GET), `sync/process`, `sync/replay`, `sync/services`, `sync/simulate`, `simulator`, `simulator/mode`, `simulator/test-call`, `audit`, `audit/integrity`, and (V3) the consumer surface `me/overview`, `me/profile`, `me/sessions`, `me/sessions/revoke`, `me/sessions/revoke-others`, `me/link/whatsapp`, `me/link/email` + `me/link/email/verify` (V4), `me/link/cbn`, `me/unlink`, `me/ecosystem` — every `/api/me/*` route resolves the actor from the session and scopes all data to that account (there is no userId parameter). Since V2, protected routes resolve the actor from the session cookie (or Bearer token) — see [ADR-0007](docs/adr/0007-session-based-actor-resolution.md) and [ADR-0009](docs/adr/0009-consumer-portal-and-ecosystem.md). The V4 federation endpoints live on the provider process (`:4100`): `/.well-known/openid-configuration`, `/auth`, `/token`, `/me`, `/jwks`, `/interaction/*`, `/session/end` — see [ADR-0010](docs/adr/0010-oidc-federation-oidc-provider.md).

## Key design ideas

- **Tier is derived, never stored as truth.** `deriveTier` in `src/domain/entitlement.ts` computes tier from identity providers plus the `CustomerRelationship`. Tier 2 requires a Tier 1 identity, a `CBN_FIBER` relationship that is `ACTIVE`, and `verifiedByServer = true`. The client can never set `verifiedByServer`.
- **Consent lives in a central registry, not in a JWT.** `ConsentRecord` is the single source of truth; session claims are only a snapshot that can go stale and be revalidated.
- **Sync is an outbox.** Consent, tier, and session changes emit idempotent `SyncEvent`s with retry, exponential backoff, a dead-letter queue, and policy-gated replay.
- **Fail closed where it matters.** Marketing processing is blocked when consent cannot be confirmed; authentication, payment verification, fraud checks, and order integrity are never fail-open.

## Documentation

- [Architecture](docs/architecture.md)
- [Authentication flow](docs/authentication-flow.md)
- [Consent management](docs/consent-management.md)
- [Tier management](docs/tier-management.md)
- [Anti-desync](docs/anti-desync.md)
- [Database schema](docs/database-schema.md)
- [Testing](docs/testing.md)
- [Demo script](docs/demo-script.md)
- [Integration contracts](docs/integration-contracts.md) *(V4)*
- [Deployment](docs/deployment.md) *(V4, V5 addendum: profiles, run-all, health contract, Docker status)*
- [Observability](docs/observability.md) *(V5)* · [Backup & recovery](docs/backup-recovery.md) *(V5)* · [Secrets rotation](docs/secrets-rotation.md) *(V5)* · [Load testing](docs/load-testing-report.md) *(V5)* · [V5 infrastructure audit](docs/V5-INFRASTRUCTURE-AUDIT.md)
- Architecture Decision Records: [docs/adr/](docs/adr/) — latest: [ADR-0011 PostgreSQL evaluation](docs/adr/0011-postgresql-evaluation.md), [ADR-0012 Environment profiles & fail-fast startup](docs/adr/0012-environment-profiles-and-fail-fast-startup.md)

## Simulated vs genuinely integrated

This distinction matters for judging the prototype honestly.

**Genuinely implemented in this codebase:** tier and entitlement derivation, consent registry with versioning and append-only, hash-chained history, OTP challenge lifecycle (hashing, expiry, rate limits, attempt limits), outbox sync with idempotency, backoff, dead-letter and replay, policy checks, PII masking, Zod validation, RFC 9457 errors, audit logging with hash-chain integrity verification, the seeded SQLite database — and, since V2, **session-based authentication and authorization** (server-issued sessions, ownership checks, enforced expiry) plus the Integration Simulator's fault injection at the vendor seams.

**Simulated:** WhatsApp OTP delivery (Mekari Qontak is simulated, not connected — in demo mode the code is shown in a DEMO ONLY banner), Firebase Auth (a production-shaped adapter stub that errors clearly when `FIREBASE_*` env vars are absent), email magic-link *delivery* (the transport is simulated; since V4 the ownership-verification mechanics — single-use HMAC-digested tokens, expiry, rate limits — are genuinely implemented), the server-side CBN subscription check (deterministic demo rule, not a real diCBN API call), and downstream services DramaHits / PasarGames / diCBN (represented by `DownstreamService` mirror state, not real integrations). Since V4 the **OIDC federation itself is genuinely implemented** (certified `oidc-provider` library, real PKCE/JWKS/refresh semantics, three real relying-party clients) — what is simulated is the three client *applications* (stand-ins for the real services), not the protocol.

See each document in `docs/` for the simulated-vs-integrated note relevant to that area.

## V6 — final integration & production gap closure

V6 (the final phase of the V1–V6 roadmap) makes PostgreSQL the
primary runtime database (SQLite remains the dev/test adapter),
persists all OIDC provider state in the database (provider restarts
no longer lose flows or tokens), isolates every demo surface from
production profiles at runtime, adds a KeyStore abstraction with a
tested key-rotation procedure, anchors the audit/consent hash chains
to signed external checkpoints with an independent verifier, and
re-validates everything: full regression green on BOTH database
bindings, the 16-step final journey, a same-parameters load test
(write p95 improved ~55× on PostgreSQL; V5-M9 closed), and a final
security audit (F-01–F-11 Verified; two new defects found and fixed).
Still NOT production-ready: vendor integrations remain simulated,
KMS/HSM and Docker are NOT VERIFIED in this sandbox. See
`docs/final-technical-audit-v6.md` and `docs/v6-changelog.md`.

## Final Security Cleanup (post-V6)

The last engineering pass before the scope freeze closed the one
remaining finding and hardened the production artifact:

- **F-14 Verified** (ADR-0016): the environment profile is resolved
  **once** per process at startup and pinned (`NEXUS_PROFILE`);
  startup validation and every runtime gate read the same pinned
  value, and later `APP_ENV`/`NODE_ENV` changes cannot alter a
  running process. Invalid or conflicting profile configuration
  fails startup in all five processes.
- **Demo switcher removed from the production build**:
  `npm run build:production` produces an artifact with no demo
  sign-in routes (60 routes vs 62) and no switcher UI code, verified
  by route inventory and bundle inspection. The competition demo
  uses the standard build under the development profile, unchanged.
- Full regression re-run green on both database bindings (see
  `docs/v6-changelog.md`, Final Security Cleanup addendum).
  Engineering scope is frozen after this cleanup.
