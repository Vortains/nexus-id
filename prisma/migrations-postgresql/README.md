# PostgreSQL migrations (V4 Phase 6)

The SQLite demo remains the default database. This directory holds the
PostgreSQL migration path for the identical data model:

- `prisma/schema.postgresql.prisma` — the same model with
  `provider = "postgresql"` and a separate client output
  (`generated/pg-client`).
- `0001_init/migration.sql` — produced by
  `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.postgresql.prisma --script`.

## Reproducing the verification (ADR-0011)

```bash
# 1. Have a PostgreSQL 16 instance and an empty database, e.g.:
#    psql -c 'CREATE DATABASE nexusid_pg;'
# 2. Apply the migration:
psql "$DATABASE_URL_PG" -v ON_ERROR_STOP=1 -f prisma/migrations-postgresql/0001_init/migration.sql
# 3. Generate the PostgreSQL client (separate output, SQLite client untouched):
DATABASE_URL="$DATABASE_URL_PG" npx prisma generate --schema prisma/schema.postgresql.prisma
# 4. Run the PostgreSQL concurrency suite (it skips itself without the env var):
NEXUS_PG_TEST_URL="$DATABASE_URL_PG" npx vitest run tests/integration/postgresql.integration.test.ts
```

Verified 2026-12-08 against PostgreSQL 16.16 in the development sandbox:
migration applied cleanly (15 tables) and all 3 concurrency tests passed
(24 concurrent hash-chain appends, 12 concurrent consent changes,
outbox idempotency under concurrent duplicate inserts).

Future model changes: edit `prisma/schema.prisma`, mirror the change in
`prisma/schema.postgresql.prisma`, then produce the next migration with
`prisma migrate diff --from-schema-datamodel <old> --to-schema-datamodel <new> --script`
(or adopt `prisma migrate dev` against PostgreSQL when the deployment
target switches providers for real).
