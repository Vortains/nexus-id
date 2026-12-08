#!/usr/bin/env bash
# V5 Phase 5 — restore a pg_dump backup into a SEPARATE database.
#
#   NEXUS_PG_ADMIN_URL=postgresql://postgres@localhost:5433/postgres \
#   TARGET_DB=nexusid_restore_test scripts/restore-pg.sh backups/pg/nexusid_pg-<stamp>.sql
#
# Safety: the target database is created if missing and must be named
# explicitly; this script refuses to restore into a database whose name
# does not contain "restore" or "test" — restores are proven on a
# throwaway database, never over the source (see docs/backup-recovery.md).
set -euo pipefail

FILE="${1:-}"
ADMIN_URL="${NEXUS_PG_ADMIN_URL:-}"
TARGET_DB="${TARGET_DB:-}"
if [[ -z "$FILE" || -z "$ADMIN_URL" || -z "$TARGET_DB" ]]; then
  echo "usage: NEXUS_PG_ADMIN_URL=... TARGET_DB=nexusid_restore_test scripts/restore-pg.sh <dump.sql>" >&2
  exit 2
fi
if [[ "$TARGET_DB" != *restore* && "$TARGET_DB" != *test* ]]; then
  echo "restore-pg: refusing to restore into '$TARGET_DB' — target name must contain 'restore' or 'test'" >&2
  exit 2
fi
[[ -f "$FILE" ]] || { echo "restore-pg: dump file not found: $FILE" >&2; exit 2; }

BASE="${ADMIN_URL%/*}"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "SELECT 1 FROM pg_database WHERE datname = '$TARGET_DB'" | grep -q 1 \
  || psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$TARGET_DB\""

START=$(date +%s%N)
psql "$BASE/$TARGET_DB" -v ON_ERROR_STOP=1 -q -f "$FILE"
END=$(date +%s%N)
echo "restore-pg: restored $FILE into $TARGET_DB in $(( (END - START) / 1000000 )) ms"
psql "$BASE/$TARGET_DB" -Atc "SELECT count(*) FROM \"AuditLog\""
