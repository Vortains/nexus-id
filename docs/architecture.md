# Architecture

## Overview

NEXUS-ID is a **modular monolith** built on Next.js 14 (App Router). A single deployable contains the UI, the API routes, the domain logic, and the data access layer, with strict internal boundaries so the domain can be tested — and later extracted — without the framework.

See [ADR-0001](adr/0001-modular-monolith-nextjs.md) for the decision and its rationale.

## Layers

```text
┌─────────────────────────────────────────────────────────────┐
│ src/app — Pages and API routes (Next.js App Router)         │
│   /, /auth, /consent, /accounts, /sync, /audit,             │
│   /architecture, /api/*                                     │
├─────────────────────────────────────────────────────────────┤
│ src/server — Infrastructure-facing server code              │
│   db.ts (Prisma singleton), services.ts (orchestration,     │
│   sync target mapping), auth.ts (AuthProvider), http.ts     │
├─────────────────────────────────────────────────────────────┤
│ src/domain — Framework-free pure TypeScript                 │
│   types, entitlement, consent, otp, sync, policy, cbn,      │
│   masking, errors                                           │
├─────────────────────────────────────────────────────────────┤
│ prisma/schema.prisma — Prisma 5 + SQLite file database      │
└─────────────────────────────────────────────────────────────┘
```

### `src/domain` — pure, framework-free

No Next.js, React, or Prisma imports. This is where the rules live:

- `types.ts` — status string unions used across the system.
- `entitlement.ts` — `deriveTier` and `deriveEntitlements`.
- `consent.ts` — consent transitions, versioning rules, `claimsAreStale`.
- `otp.ts` — OTP hashing, expiry, cooldown, and attempt logic.
- `sync.ts` — `decideProcessing`, idempotency, backoff, dead-letter decisions.
- `policy.ts` — OPA-style policy function, default deny.
- `cbn.ts` — simulated server-side CBN verification.
- `masking.ts` — `maskPhone` / `maskEmail` for PII in admin views and logs.
- `errors.ts` — RFC 9457 problem payloads.

Because the domain is pure, it is unit-tested directly with Vitest, without a database or a running server.

### `src/server` — orchestration and adapters

- `db.ts` — a Prisma client singleton.
- `services.ts` — service functions that combine domain rules with persistence, including the mapping from sync event types to downstream targets.
- `auth.ts` — the `AuthProvider` interface and its implementations (mock WhatsApp OTP provider, Firebase adapter stub).
- `http.ts` — shared HTTP helpers for API routes, including problem responses.

### `src/app` — presentation and API surface

Pages: `/` (overview), `/auth`, `/consent`, `/accounts`, `/sync`, `/audit`, `/architecture` (Mermaid diagrams rendered client-side) — plus, since V3, the consumer portal (`/my`, `/my/profile`, `/my/accounts`, `/my/privacy`, `/my/security`, `/my/membership`) and the ecosystem page (`/ecosystem`). See the V3 section below and [ADR-0009](adr/0009-consumer-portal-and-ecosystem.md).

API routes under `/api`:

- `dashboard`
- `auth/guest`, `auth/otp/request`, `auth/otp/verify`, `auth/email`, `auth/cbn`
- `consent` (GET/POST), `consent/revoke`
- accounts list/detail, `accounts/[id]/verify-identity`, `link-cbn`, `eligibility`, `revoke-session`
- `session/revalidate`
- `sync` (GET), `sync/process`, `sync/replay`, `sync/services`, `sync/simulate`
- `audit`

Every API body is validated with a **strict Zod schema** (allowlist validation — unknown fields are rejected). Errors are returned as **RFC 9457** problem payloads from `src/domain/errors.ts`.

### UI

Tailwind CSS 3 with semantic navy/accent design tokens. UI primitives in `src/components/ui` are hand-built in the shadcn style — button, card, input, select, switch (with `role=switch`), badge, and shared states — rather than imported from a component library. See [ADR-0006](adr/0006-handbuilt-shadcn-style-ui-primitives.md).

## Cross-cutting concerns

### Policy

`src/domain/policy.ts` is an OPA-style policy function: **default deny**, with roles `GUEST` / `USER` / `ADMIN` / `SYSTEM`. Admin actions are policy-gated. *(V1 note, superseded in V2: the actor role originally arrived via a self-asserted `x-nexus-role` header — audit finding F-01.)* **Since V2 the actor is resolved from the server-issued session** (`src/server/session.ts`, ADR-0007): the role comes from the account record of the session owner, client-supplied role headers are ignored, and admin demo access happens by signing in as a seeded ADMIN account through the demo account switcher.

### Security

- Zod strict allowlist validation on every API body.
- RFC 9457 error responses that do not leak internals.
- Server-side PII masking (`maskPhone` / `maskEmail`) in admin APIs and logs.
- No OTP codes, tokens, or raw PII in audit log details.
- OTP codes are never logged; only their SHA-256 hash (with phone salt) is stored.
- Custom Token and ID Token references are kept separate on the `Session` record (see [authentication-flow.md](authentication-flow.md)).

### Data

Prisma 5 over a SQLite file database for the demo. Statuses are string unions in `src/domain/types.ts`, enforced by the domain layer and Zod — Prisma enums are deliberately not used, keeping the schema portable to PostgreSQL. See [database-schema.md](database-schema.md) and [ADR-0002](adr/0002-prisma-sqlite-demo-database.md).

## Request flow (example: consent revocation)

```text
Browser → POST /api/consent/revoke
        → Zod strict validation
        → policy check
        → domain consent transition (version bump)
        → ConsentRecord updated + ConsentHistory appended (same intent)
        → outbox SyncEvents written (idempotency keys)
        → session claims snapshots become stale (claimsAreStale)
        → AuditLog entry (no PII)
        → sync processing delivers events to downstream mirrors
```

The same outbox pattern applies to consent grants, tier changes, profile linking, entitlement updates, and session revocation. See [anti-desync.md](anti-desync.md).

## V3: consumer portal and ecosystem zones

V3 adds two consumer-facing zones on the same monolith, session, and design system (ADR-0009):

- **My NEXUS-ID portal** (`/my/*`) — the signed-in person's own overview, profile, connected accounts, privacy & consent, security & sessions, and membership pages. Its chrome is `ConsumerShell` (light top bar); the root `Shell` branches on the pathname.
- **Ecosystem** (`/ecosystem`) — one page presenting diCBN, DramaHits, and PasarGames.id panels, all fed by a single payload.

```mermaid
flowchart TB
    subgraph Zones["Three zones — one session, one design system"]
        ADMIN["Admin console<br/>/ /auth /consent /accounts<br/>/sync /simulator /audit"]
        PORTAL["Consumer portal<br/>/my/*"]
        ECO["Ecosystem<br/>/ecosystem"]
    end
    subgraph APIs["API surface"]
        ADMINAPI["Admin APIs<br/>/api/accounts /api/audit /api/sync<br/>(requireAdmin, default deny)"]
        MEAPI["Consumer APIs<br/>/api/me/* (requireActor,<br/>scoped to actor — no userId param)"]
        CONSENTAPI["Consent registry<br/>/api/consent (owner-or-admin)"]
    end
    subgraph Core["Shared core"]
        SESSION["Session actor resolution<br/>src/server/session.ts"]
        DERIVE["deriveTier / deriveEntitlements<br/>src/domain/entitlement.ts"]
        SERVICES["src/server/services.ts<br/>performCbnLink · buildEcosystemView<br/>applyConsentChange · outbox · audit chain"]
        DB[("Prisma + SQLite<br/>User · IdentityProvider · CustomerRelationship<br/>ConsentRecord · Session · SyncEvent · WatchlistItem")]
    end
    ADMIN --> ADMINAPI
    PORTAL --> MEAPI
    PORTAL --> CONSENTAPI
    ECO --> MEAPI
    ADMINAPI --> SESSION
    MEAPI --> SESSION
    CONSENTAPI --> SESSION
    ADMINAPI --> SERVICES
    MEAPI --> SERVICES
    SERVICES --> DERIVE
    SERVICES --> DB
    DERIVE --> DB
```

The consistency rule that makes the ecosystem honest: **membership state is never stored per service**. `buildEcosystemView` derives each service's view at read time from the identity snapshot and the customer relationship, so an eligibility change (ACTIVE → SUSPENDED) appears in the portal, diCBN, DramaHits, and PasarGames.id on the next read, with no per-service writes. The `WatchlistItem` table is user *content* (gated by the derived `WATCHLIST` entitlement), not membership state.

## Simulated vs genuinely integrated

**Genuinely integrated:** the layered architecture itself, domain rules, Prisma/SQLite persistence, Zod validation, policy, masking, audit, and the outbox pipeline all run for real inside this one application.

**Simulated:** everything outside the monolith boundary — WhatsApp delivery (Mekari Qontak), Firebase Auth, the diCBN subscription check, and the downstream services DramaHits, PasarGames.id, and diCBN. Those are represented by adapters, a deterministic domain rule, and `DownstreamService` mirror state respectively, so the internal architecture can be judged without external dependencies.

## V4: federation — NEXUS-ID as an OpenID Connect Provider

V4 adds a second process and three relying parties (ADR-0010). The
monolith above is unchanged; the provider shares its database and its
session cookie, so identity, consent, and entitlement still have exactly
one source of truth.

```mermaid
flowchart TB
    BROWSER["Browser"]
    subgraph Clients["Simulated client applications (openid-client)"]
        DICBN["diCBN client<br/>:4101 · dicbn-app"]
        DRAMA["DramaHits client<br/>:4102 · dramahits-app"]
        PASAR["PasarGames client<br/>:4103 · pasargames-app"]
    end
    subgraph IdP["NEXUS-ID OpenID Connect Provider — oidc/ (:4100)"]
        OIDC["oidc-provider<br/>discovery · /auth · /token · /me · /jwks"]
        BRIDGE["SSO bridge<br/>resolveNexusSession:<br/>nexus-session cookie → Session row"]
        CLAIMS["findAccount.claims()<br/>live consent + entitlement reads"]
    end
    subgraph App["NEXUS-ID application (:3100)"]
        AUTH["Auth portal /auth<br/>(OTP · email verification · CBN)"]
        CORE["Domain + services<br/>consent registry · deriveTier/Entitlements"]
    end
    DB[("Prisma database (SQLite demo;<br/>PostgreSQL verified — ADR-0011)<br/>User · ConsentRecord · Session · …")]

    BROWSER --> Clients
    Clients -->|"Authorization Code + PKCE S256<br/>state · nonce"| OIDC
    OIDC -->|"no NEXUS session → 303 return_to"| AUTH
    BRIDGE --> DB
    CLAIMS --> DB
    OIDC --> BRIDGE
    OIDC --> CLAIMS
    AUTH --> CORE
    CORE --> DB
    Clients -->|"userinfo (Bearer)"| OIDC
```

Federation rules that keep the V1–V3 invariants intact across origins:

- **Clients hold no membership state.** Tier, entitlements, and marketing
  status arrive inside ID-token claims (point-in-time) and userinfo
  responses (live). A client cannot grant itself anything; its local
  session only stores tokens and the last userinfo payload.
- **Consent crosses the boundary live.** `findAccount.claims()` reads the
  central consent registry on every issuance and every userinfo call, so
  a revocation in the portal or console removes marketing claims from
  already-issued access tokens at the next read. ID tokens remain
  point-in-time snapshots (10-minute lifetime) — the documented
  freshness boundary (ADR-0010).
- **The marketing scope is gated server-side at grant time**, not merely
  in the consent UI: no GRANTED central consent → the scope cannot enter
  a grant, whatever the client or the form submission asks for.
- **Refresh tokens rotate on every use**; replaying a consumed token
  revokes the grant family (library behavior, integration-tested).

## Operations topology (V5)

The runtime topology is unchanged from V4 — five processes: app
(:3100), OIDC provider (:4100), and the three simulated clients
(:4101–4103) — with an operational layer added around it (ADR-0012):

- **Startup**: every process validates its environment profile
  (`lib/env.mjs`); the app enforces strict profiles in `server.mjs`
  before listening. `scripts/run-all.mjs` orchestrates the topology
  with readiness gating and graceful group shutdown.
- **Health surface**: app `/api/health` + `/api/ready`, provider
  `/health` + `/ready`, client `/health`; admin-only `/api/metrics`
  and `/api/ops/status` feed the `/ops` console page.
- **Data**: the app and provider share the SQLite demo database (WAL);
  PostgreSQL remains the verified migration target (ADR-0011) — its
  concurrency and restore-verification suites run against a separate
  instance and are not in the runtime path.
- Details: docs/deployment.md (V5 addendum), docs/observability.md,
  docs/backup-recovery.md.

## Production platform (V6)

V6 closes the V1–V6 roadmap's platform gaps without changing the
layered architecture above:

- **Database binding** (ADR-0013): `src/server/db.ts` and
  `lib/prisma-client.mjs` are the two binding points for one rule —
  PostgreSQL is the primary runtime, SQLite the dev/test adapter,
  strict profiles require PostgreSQL. The domain and server layers are
  driver-agnostic; the F-12/F-13 concurrency fixes live in
  `src/server/services.ts` (per-chain append serialization; outbox
  idempotency race tolerance).
- **OIDC state** (ADR-0014): the provider's adapter seam
  (`oidc/prisma-adapter.mjs`) persists all protocol state into the
  same database (`OidcPayload`), making the IdP horizontally
  shareable and restart-safe. The protocol implementation remains the
  oidc-provider library's.
- **Trust boundaries** (ADR-0015): demo surfaces sit behind one
  profile-aware gate (`src/server/demo.ts`); signing keys behind the
  KeyStore interface (`oidc/key-store.mjs`); hash-chain integrity
  behind signed external checkpoints with an independent verifier
  (`lib/anchor.mjs`, `scripts/verify-anchor.mjs`) that shares no code
  with the app's chain implementation.
