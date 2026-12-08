#!/usr/bin/env bash
# V5 Phase 5 — PostgreSQL backup for the NEXUS-ID verification database.
#
#   NEXUS_PG_URL=postgresql://postgres@localhost:5433/nexusid_pg scripts/backup-pg.sh
#
# Writes a timestamped plain-SQL dump to backups/pg/ and applies the
# retention policy: keep the newest $KEEP dumps (default 7), delete the
# rest. The dump contains the full schema + data (including the
# hash-chained audit/consent tables), so a restore reproduces a
# verifiable chain. Never run against a database you have not confirmed
# is the demo/verification instance.
set -euo pipefail

URL="${NEXUS_PG_URL:-${DATABASE_URL_PG:-}}"
if [[ -z "$URL" ]]; then
  echo "backup-pg: NEXUS_PG_URL (or DATABASE_URL_PG) is not set" >&2
  exit 2
fi
KEEP="${BACKUP_KEEP:-7}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="$ROOT/backups/pg"
mkdir -p "$DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$DIR/nexusid_pg-$STAMP.sql"

START=$(date +%s%N)
pg_dump "$URL" --no-owner --no-privileges --file "$OUT"
END=$(date +%s%N)
SIZE=$(stat -c%s "$OUT")
echo "backup-pg: wrote $OUT ($SIZE bytes) in $(( (END - START) / 1000000 )) ms"

# Retention: newest $KEEP dumps survive.
ls -1t "$DIR"/nexusid_pg-*.sql | tail -n +$((KEEP + 1)) | while read -r old; do
  echo "backup-pg: retention — removing $old"
  rm -f "$old"
done
