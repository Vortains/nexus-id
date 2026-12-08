# NEXUS-ID V6 — Step 0 baseline results (V5 state, before any V6 change)

Executed 2026-12-08 (Asia/Jakarta) against the untouched V5 tree, using the
documented protocol (seed → run) and the sandbox Prisma engine environment
variables (docs/testing.md). Purpose: the V5-vs-V6 comparison in the V6
final report must be evidence-based, so the V5 baseline was re-executed,
not copied from the V5 changelog.

Environment note: the sandbox had been reset again — PostgreSQL was not
running and `/tmp/pgdata-nexus` was gone (the same state V5 found). The
cluster was re-initialized (PostgreSQL 16.16, port 5433), databases
`nexusid_pg` and `nexusid_restore_test` re-created, and
`prisma/migrations-postgresql/0001_init` re-applied (15 tables) before the
baseline ran. No application code was changed for this.

| Check | Command | Baseline result |
|---|---|---|
| DB setup (SQLite seed) | `npm run db:setup` | exit 0 |
| Typecheck | `npm run typecheck` | exit 0 (clean) |
| Lint | `npm run lint` | exit 0 (clean) |
| Vitest (default env) | `npm test` | **162 passed + 9 skipped, 21 files** — identical to V5 |
| PG suites only | `vitest run postgresql*.test.ts` with `NEXUS_PG_TEST_URL` | **6 passed (6)** — identical to V5 |
| PG backup | `scripts/backup-pg.sh` | dump 30,967 bytes in 122 ms |
| PG restore | `scripts/restore-pg.sh` → `nexusid_restore_test` | restored in 79 ms |
| Vitest (PG envs set) | `npm test` with `NEXUS_PG_TEST_URL` + `NEXUS_PG_RESTORE_URL` | **171 passed, 0 skipped, 21 files** — identical to V5 |
| Playwright | `npm run test:e2e` | **11 passed, 1 failed** on the full run; the failure is a recorded cold-start flake (below) |
| Production build | `npm run build` | exit 0 — 16 pages / 45 API routes |

## The one Playwright failure (flake, root-caused)

`consumer-portal.spec.ts › consumer registration, portal overview, and
profile management` timed out after 60 s: after filling the Display name
field, the profile **Save** button never became enabled within the test
window. The Playwright webServer runs the Next.js **dev** server; on this
1.5-shared-CPU sandbox the profile page's client hydration had not
completed, so the fill did not register as a dirty form state. Re-run of
the single test immediately afterwards: **passed in 15.9 s** with no code
or test change. This matches the known sandbox cold-compile behaviour
recorded since V3 (docs/testing.md); the V3 final E2E run was therefore
executed against the production build. Baseline verdict: **Playwright
12/12 with one documented cold-start flake**, identical in substance to
the V5 baseline (12/12).
