# ADR-0013: PostgreSQL as the primary runtime database (V6)

- Status: Accepted (V6, 2026-12-08)
- Supersedes: the runtime-binding half of ADR-0011 (which kept the app
  on SQLite and verified PostgreSQL for the data model only). ADR-0011's
  schema-parity approach is retained and extended.

## Context

Through V5 the application bound the SQLite-generated Prisma client in
`src/server/db.ts`; a second client, generated from
`prisma/schema.postgresql.prisma` into `generated/pg-client`, existed
only for the PostgreSQL evaluation suites. V5's load test then measured
the consequence: SQLite's single-writer serialization is the write
ceiling (finding V5-M9 — OTP write p95 ≈ 3.5 s and consent write
p95 ≈ 5.0 s at concurrency 5, with write errors). V6 Phase 1 closes
that gap: PostgreSQL becomes the primary runtime database.

## Decision

One data model, two generated clients, one binding rule:

1. `prisma/schema.prisma` (SQLite) and
   `prisma/schema.postgresql.prisma` (PostgreSQL) continue to describe
   the **identical** model. They differ only in datasource provider,
   client output, and the `OidcPayload.payload` column type (`String`
   on SQLite — Prisma 5's SQLite connector has no `Json` type — versus
   `Json` on PostgreSQL; the OIDC adapter serializes payloads to JSON
   text identically for both, see ADR-0014).
2. The binding is chosen in exactly one place per process family:
   `src/server/db.ts` (Next.js app, TypeScript) and
   `lib/prisma-client.mjs` (plain-Node processes: OIDC provider, seed,
   ops scripts). Both implement the same rule:
   - `NEXUS_DB_DRIVER=postgresql|sqlite` wins when set;
   - otherwise the `DATABASE_URL` scheme decides (`postgres://` /
     `postgresql://` → PostgreSQL, anything else → SQLite).
3. Strict profiles (staging/production) **require** the PostgreSQL
   driver: `lib/env.mjs` startup validation fails the process when the
   resolved driver is not `postgresql`. There is no production-runtime
   dependence on SQLite; SQLite remains the development/test adapter.
4. The PostgreSQL client is loaded by Next.js as a webpack **external**
   (`next.config.mjs`), because Prisma's engine resolution is
   path-based and breaks under bundling — the same treatment
   `@prisma/client` itself receives.
5. `npm run build` generates BOTH clients, so a build is deployable on
   either binding without a code change.

## Consequences

- Every process in the topology (app, IdP, three clients via the app
  API, scripts) reads the same source when given the same environment;
  `scripts/run-all.mjs` propagates one `DATABASE_URL` to all children.
- Concurrency behaviour changes for the better: PostgreSQL MVCC plus
  row locks replace SQLite's single-writer file lock. The existing
  integrity mechanisms are unchanged and driver-agnostic: outbox
  idempotency keys, single-use token compare-and-set, and the
  hash-chain append's unique-`seq` retry (which now also covers PG
  serialization conflicts).
- Retry policy: no blind write retries were added. The only retries in
  the system remain the pre-existing, correctness-bearing ones
  (hash-chain seq conflict retry; sync-queue backoff). Connection
  acquisition is Prisma's pool; pool sizing is configurable through the
  standard `connection_limit` DATABASE_URL parameter (documented in
  docs/database-schema.md). PgBouncer is documented as the production
  pooling option; it is not deployed in this sandbox.
- Migration discipline: PostgreSQL migrations live in
  `prisma/migrations-postgresql/` (`0001_init`, `0002_oidc_payload`)
  and are applied to an empty database to reach the current schema;
  the SQLite schema is kept in sync via `prisma db push` in dev/test
  (`npm run db:setup`).

## Alternatives considered

- **One schema with provider swapped at generate time**: rejected —
  it makes the generated client depend on whichever schema was
  generated last, so a dev machine and a deployment could silently run
  different clients from the same tree. Two checked-in schemas with an
  explicit binding rule are auditable.
- **Dropping SQLite entirely**: rejected by the task constraints —
  SQLite remains valuable as the zero-setup dev/test adapter, and the
  full suite must keep passing on it.
