# Backup & disaster recovery (V5)

Procedures and the measured evidence behind them. All timings below are
SINGLE-SAMPLE observations from the development sandbox (1.5 shared
CPUs) on 2026-12-08 — they are not RPO/RTO commitments and say nothing
about production scale.

## What must be backed up

| Asset | Where | Tool |
|---|---|---|
| PostgreSQL verification DB | `nexusid_pg` on :5433 | scripts/backup-pg.sh (pg_dump) |
| SQLite demo DB | `prisma/dev.db` | scripts/backup-sqlite.mjs |
| OIDC signing key | `oidc/keys/jwks.json` | encrypted file copy (docs/secrets-rotation.md) |
| Configuration | environment (`.env` shape in `.env.example`) | secret manager, never git |

## PostgreSQL backup & restore — PROVEN

```bash
export PATH=/usr/lib/postgresql/16/bin:$PATH
NEXUS_PG_URL=postgresql://postgres@localhost:5433/nexusid_pg scripts/backup-pg.sh
NEXUS_PG_ADMIN_URL=postgresql://postgres@localhost:5433/postgres \
  TARGET_DB=nexusid_restore_test scripts/restore-pg.sh backups/pg/nexusid_pg-<stamp>.sql
NEXUS_PG_RESTORE_URL=postgresql://postgres@localhost:5433/nexusid_restore_test \
  npx vitest run tests/integration/pg-restore-verify.integration.test.ts
```

- Retention: `backups/pg/` keeps the newest 7 dumps (BACKUP_KEEP
  overrides); older files are deleted by the backup script itself.
- The restore script REFUSES a target database whose name contains
  neither "restore" nor "test" — restores are proven on a throwaway
  database, never over the source.
- Measured (2026-12-08): dump of the suite-populated verification DB
  (24 audit rows, 12 consent-history rows, 2 users, full schema) =
  **31,889 bytes in 148 ms**; restore into `nexusid_restore_test` =
  **109 ms** (second restore 192 ms). The read-only verification suite
  then confirmed BOTH hash chains cryptographically valid over the
  restored rows (24/24 audit, 12/12 consent) — 3/3 tests passed.
- The full PG concurrency suite (6/6) also passes against this
  PostgreSQL 16.16 instance in V5, re-verified after reinstalling the
  sandbox's PostgreSQL (the sandbox had been reset; see
  docs/v5-changelog.md).

## SQLite backup & restore — PROVEN (backup + structural verify)

```bash
node scripts/backup-sqlite.mjs backup   # WAL checkpoint + copy → backups/sqlite/dev-<stamp>.db
node scripts/backup-sqlite.mjs verify backups/sqlite/<file>
```

Measured (2026-12-08): **413,696 bytes in 201 ms**; the copy opens with
a throwaway Prisma client and reports consistent counts (16 users /
39 audit / 32 consent-history rows at capture time, 0 audit rows
missing a chain hash). Restore procedure: stop the app, copy the
backup over `prisma/dev.db` (delete stale `dev.db-wal`/`dev.db-shm`),
start the app, open `/ops` — its chain verification is the
authoritative post-restore check. Retention mirrors PG: newest 7.

## Migration rollback strategy

- SQLite (demo runtime): migrations live in `prisma/migrations/`.
  Prisma has no automatic down-migrations; the strategy is
  forward-fix. For a catastrophic bad migration, restore
  `prisma/dev.db` from a pre-migration backup — take one explicitly
  with scripts/backup-sqlite.mjs BEFORE migrating; nothing takes it
  automatically.
- PostgreSQL: `prisma/migrations-postgresql/0001_init/migration.sql`
  is a single create-from-empty script. Rolling back 0001_init means
  dropping the created objects — acceptable only before real data
  exists; afterwards the rule is the same forward-fix discipline, with
  the pg_dump taken before the migration as the recovery point.
- The V4 rollback suite (tests/integration/postgresql-rollback
  .integration.test.ts) proves transactional rollback semantics of the
  domain writes on PG (a failed transaction leaves no partial chain
  rows); it passed 3/3 again in V5 as part of the 6/6 PG run.

## Recovery from service restart — PROVEN

scripts/failure-tests.mjs, scenario `provider-restart-recovery`:
provider killed and restarted mid-topology → `/ready` answers 200 and
new federated flows succeed (scenario
`provider-recovery-after-client-failure` proves a client that failed
discovery while the provider was down recovers WITHOUT a client
restart — the V5 discovery-cache fix in clients/common.mjs).
What does NOT survive a provider restart: in-flight authorization
codes, grants, and refresh-token families (oidc-provider state is
in-memory — a documented prototype limitation, unchanged from V4).
Users keep their app sessions (stored in the shared DB) and simply
re-run the client login.

## Recovery from database connection failure — PROVEN

- App: scripts/failure-tests.mjs scenario `db-unreachable-readiness`
  starts a throwaway instance with an unreachable DATABASE_URL:
  `/api/health` stays 200 (liveness), `/api/ready` returns 503 with
  `database: "error"`. The demo database was never touched.
- PostgreSQL stopped entirely: the app (SQLite runtime) is unaffected —
  observed 2026-12-08: PG stopped → `/api/ready` still 200 with
  `database: "ok"`. PG is a verification target (ADR-0011), not a
  runtime dependency; its absence degrades nothing in the demo, and
  the PG suites skip cleanly without NEXUS_PG_TEST_URL.

---

## V6 addendum — keys, anchors, and the OIDC payload table (2026-12-08)

### What else must be backed up (V6)

| Artifact | Location | Why |
|---|---|---|
| OIDC signing key store | `oidc/keys/jwks.json` | Without it, previously issued ID tokens fail verification after a restore and every client must re-authenticate. Restore it BEFORE starting the provider (docs/key-management.md) |
| Anchor checkpoints + keys | `anchors/` (SQLite DB), `anchors-pg/` (PostgreSQL DB) | The external integrity reference. Restoring a database backup WITHOUT its checkpoint log removes the ability to prove the restored chain is the anchored one |
| OIDC provider state | inside the database (`OidcPayload` table) | Covered by the normal database backup since V6 (ADR-0014) — a restored database restores in-flight flows, tokens, and revocations with it |

### Restore + anchor verification (the full DR check)

After any database restore, run the independent verifier against the
restored database before serving traffic:

```
node scripts/verify-anchor.mjs --anchors-dir anchors-pg   # PostgreSQL
npm run verify-anchor                                     # SQLite (anchors/)
```

Expected outcomes: exit 0 with `AT_CHECKPOINT` (restored exactly to
the checkpoint) or `AHEAD_OF_CHECKPOINT` (backup taken after the last
checkpoint — the checkpointed prefix must still match). A head
MISMATCH means the backup does not correspond to the anchored history:
do not serve it; investigate first. This procedure was executed in V6
for both databases (docs/screenshots-v6/hash-chain-verification*.txt).

### External immutable storage for checkpoints — NOT VERIFIED

The checkpoint mechanism is complete locally; the production step that
remains is moving `checkpoints.jsonl` (append-only) to storage the
database operator cannot rewrite: S3 Object Lock (compliance mode),
an equivalent WORM store, or a transparency-log submission, shipped
by a scheduled job after each `scripts/anchor-checkpoint.mjs` run.
No such storage is reachable from this sandbox, so this step is a
documented procedure, **NOT VERIFIED**. Until it is in place, the
anchor detects database-side rewriting only while the checkpoint file
itself survives — the residual risk is recorded in
docs/final-technical-audit-v6.md.
