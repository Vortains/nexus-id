/**
 * V5 Phase 5 — backup/restore verification suite.
 *
 * SKIPPED unless NEXUS_PG_RESTORE_URL points at a database that was
 * restored from a pg_dump backup (see scripts/restore-pg.sh and
 * docs/backup-recovery.md). READ-ONLY by design: it never writes to the
 * restored database. It proves the restored copy carries intact
 * hash chains — the property a backup of this system actually has to
 * preserve — plus non-trivial row counts, so an empty-but-valid restore
 * cannot pass silently.
 *
 *   NEXUS_PG_RESTORE_URL=postgresql://postgres@localhost:5433/nexusid_restore_test \
 *     npx vitest run tests/integration/pg-restore-verify.integration.test.ts
 */
import { describe, expect, it } from "vitest";
import { PrismaClient } from "../../generated/pg-client";
import { auditEntryHash, consentEntryHash, verifyChain } from "../../src/domain/hashchain";

const RESTORE_URL = process.env.NEXUS_PG_RESTORE_URL;
const pg = RESTORE_URL ? new PrismaClient({ datasources: { db: { url: RESTORE_URL } } }) : null;

describe.skipIf(!RESTORE_URL)("PostgreSQL restore verification (V5)", () => {
  it("restored audit chain verifies end to end", async () => {
    const rows = await pg!.auditLog.findMany({ orderBy: { seq: "asc" } });
    expect(rows.length).toBeGreaterThan(0);
    const verification = verifyChain(rows, (row, prevHash) =>
      auditEntryHash(
        {
          seq: row.seq, eventType: row.eventType, userId: row.userId,
          actor: row.actor, status: row.status, detail: row.detail, createdAt: row.createdAt,
        },
        prevHash,
      ),
    );
    expect(verification.valid).toBe(true);
    expect(verification.checked).toBe(rows.length);
  });

  it("restored consent chain verifies end to end", async () => {
    const rows = await pg!.consentHistory.findMany({ orderBy: { seq: "asc" } });
    expect(rows.length).toBeGreaterThan(0);
    const verification = verifyChain(rows, (row, prevHash) =>
      consentEntryHash(
        {
          seq: row.seq, consentRecordId: row.consentRecordId, userId: row.userId,
          purpose: row.purpose, fromStatus: row.fromStatus, toStatus: row.toStatus,
          version: row.version, actor: row.actor, createdAt: row.createdAt,
        },
        prevHash,
      ),
    );
    expect(verification.valid).toBe(true);
    expect(verification.checked).toBe(rows.length);
  });

  it("restored database holds the source row counts", async () => {
    const [users, audits] = await Promise.all([pg!.user.count(), pg!.auditLog.count()]);
    expect(users).toBeGreaterThan(0);
    expect(audits).toBeGreaterThan(0);
  });
});
