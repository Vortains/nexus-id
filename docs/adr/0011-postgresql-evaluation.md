# ADR-0011: PostgreSQL evaluation — verified as a migration target, SQLite stays the demo default

## Status

Accepted (V4, 2026-12-08).

## Context

ADR-0002 chose Prisma + SQLite for the demo database: zero-setup,
file-backed, and sufficient for a single-process competition prototype.
The known costs are writer serialization (the app already runs WAL mode
with a 30 s busy timeout, added in V3 after lock timeouts under
concurrency) and the absence of a network-accessible store for a future
multi-process deployment — notably, V4's OIDC provider is a second
process that today shares the SQLite file.

V4 was asked to evaluate PostgreSQL *honestly*: produce the migration
path, and claim support only for what actually ran.

## What was done

1. **Environment**: the sandbox initially had no PostgreSQL, no Docker.
   `apt-get install postgresql` eventually succeeded (the first attempt
   died on a short-circuited `&&` chain after a partial `apt-get
   update`; the Azure mirror then served the packages). PostgreSQL
   **16.16** was initialized in `/tmp/pgdata-nexus` on port 5433 —
   deliberately outside the project tree; the artifacts below are what
   persists.
2. **Schema path**: `prisma/schema.postgresql.prisma` is the SQLite
   schema with exactly two changes (provider → `postgresql`, client
   output → `generated/pg-client`). The data model is byte-identical
   otherwise — one model, two providers.
3. **Migration**: `prisma/migrations-postgresql/0001_init/migration.sql`
   generated with `prisma migrate diff --from-empty`, applied cleanly
   to a fresh database (15 tables).
4. **Concurrency verification**: `tests/integration/postgresql.integration.test.ts`
   (env-gated on `NEXUS_PG_TEST_URL`, skipped in the default suite) ran
   against the live instance using the generated PG client and the
   **production hash functions** from `src/domain/hashchain.ts`:
   - 24 concurrent audit-chain appends (the `services.audit` algorithm:
     read-last → insert → retry on unique-seq conflict) → complete
     chain, `verifyChain` valid, seqs exactly 1–24;
   - 12 concurrent consent changes with optimistic version checks →
     final version exactly 13 (no lost updates), ConsentHistory chain
     valid, versions 2–13 each present once;
   - 10 concurrent outbox inserts with one idempotency key → exactly 1
     row, 9 unique-constraint rejections, lifecycle transition works.
   **Result: 3/3 passed** (run 2026-12-08, ~0.6 s of test time).
   Procedure: `prisma/migrations-postgresql/README.md`.

## Decision

- **PostgreSQL is a VERIFIED migration target** for this data model:
  schema, migration SQL, client generation, and the architecture's
  three concurrency-critical properties are proven on PostgreSQL 16.
- **The demo keeps running on SQLite.** Switching the runtime is a
  configuration change (`DATABASE_URL` + the PG schema's client), not a
  code change, but it is *not* flipped here: the full application
  regression (121+ Vitest tests, all Playwright) runs against SQLite,
  and re-pointing the whole app at PostgreSQL deserves its own
  regression pass before anyone claims the *application* — as opposed
  to the data model and its concurrency invariants — is
  PostgreSQL-verified. This ADR claims the former, not the latter.
- PostgreSQL also removes the V3-era SQLite caveat for the two-process
  topology: with a network store, the app and the OIDC provider no
  longer share a file lock domain. That is the recommended first
  production step (see `docs/deployment.md`).

## Addendum — V4 continuation (2026-12-08)

The continuation pass re-ran the gate against the same PostgreSQL
16.16 instance (restarted on port 5433 from `/tmp/pgdata-nexus`) and
**expanded** it without widening the claim:

- `tests/integration/postgresql-rollback.integration.test.ts` adds
  transaction semantics: a transaction that throws after writes leaves
  no partial rows; a unique-constraint failure mid-transaction rolls
  back that transaction's earlier writes; a control transaction
  commits atomically. The gate is now **6/6** (3 concurrency + 3
  rollback/transaction tests).
- The feasibility of running the *broader* regression on PostgreSQL
  was assessed concretely: every application suite binds the SQLite
  client via `src/server/db.ts` (`@prisma/client`), while the PG
  client is a separate generated package (`generated/pg-client`).
  Re-pointing the suites means changing that shared binding — an
  architecture change to a working module, with its own regression
  risk — so it was **not** done in a gap-closure pass. What is
  verified on PostgreSQL remains exactly: the data model, the
  migration, the concurrency invariants, and transaction atomicity.
  The full application regression (Vitest 143 + Playwright 12) is
  verified on SQLite only. This ADR's decision is unchanged.

## Consequences

- The migration artifacts are in the repo and reproducible; the
  verification suite re-runs in seconds whenever a PostgreSQL instance
  is available and skips cleanly when one is not (the default suite
  reports it as skipped, never as passed).
- Nothing about the SQLite demo changed: schema, seed, and scripts are
  untouched, and the PG client lives in its own output directory.
- Remaining PostgreSQL work for a real deployment: run the FULL
  application regression against PG, adopt `prisma migrate deploy` in
  the release pipeline, and move the OIDC provider's protocol state to
  a shared adapter (ADR-0010) — none of which is simulated or claimed
  here.
