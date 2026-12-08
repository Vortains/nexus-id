/**
 * PostgreSQL verification suite (V4, Phase 6) — ENV-GATED.
 *
 * This file is SKIPPED unless NEXUS_PG_TEST_URL points at a PostgreSQL
 * database that has the migration from prisma/migrations-postgresql/
 * applied and the PG client has been generated:
 *
 *   DATABASE_URL=postgresql://postgres@localhost:5433/nexusid_pg \
 *     npx prisma generate --schema prisma/schema.postgresql.prisma
 *   NEXUS_PG_TEST_URL=postgresql://postgres@localhost:5433/nexusid_pg \
 *     npx vitest run tests/integration/postgresql.integration.test.ts
 *
 * What it proves against a REAL PostgreSQL 16 instance (see ADR-0011):
 * the concurrency properties the architecture depends on — the same
 * properties the SQLite suite proves for the demo database — hold on
 * PostgreSQL with the identical data model:
 *   1. concurrent hash-chain appends (the services.audit algorithm:
 *      read-last → insert → retry on the unique-seq conflict) produce a
 *      complete, verifiable chain with no lost or reordered entries;
 *   2. concurrent consent changes with optimistic version checks append
 *      a verifiable ConsentHistory chain and never lose an update;
 *   3. outbox idempotency keys are enforced by the database itself:
 *      concurrent duplicate inserts yield exactly one row.
 *
 * The append loops mirror src/server/services.ts deliberately (that
 * module is bound to the application's SQLite client); the HASH
 * FUNCTIONS are the real ones from src/domain/hashchain.ts, so chain
 * validity here means the production algorithm verifies on PostgreSQL.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../generated/pg-client";
import {
  GENESIS_HASH,
  auditEntryHash,
  consentEntryHash,
  verifyChain,
} from "../../src/domain/hashchain";

const PG_URL = process.env.NEXUS_PG_TEST_URL;
const pg = PG_URL ? new PrismaClient({ datasources: { db: { url: PG_URL } } }) : null;

function isUniqueConflict(err: unknown): boolean {
  return (err as { code?: string })?.code === "P2002";
}

/** The services.audit append algorithm, run against the PG client. */
async function appendAudit(eventType: string, detail: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const last = await pg!.auditLog.findFirst({ orderBy: { seq: "desc" }, select: { seq: true, entryHash: true } });
    const seq = (last?.seq ?? 0) + 1;
    const prevHash = last?.entryHash || GENESIS_HASH;
    const createdAt = new Date();
    const fields = { seq, eventType, userId: null, actor: "PG_TEST", status: "SUCCESS", detail, createdAt };
    try {
      await pg!.auditLog.create({ data: { ...fields, prevHash, entryHash: auditEntryHash(fields, prevHash) } });
      return;
    } catch (err) {
      if (attempt < 49 && isUniqueConflict(err)) continue;
      throw err;
    }
  }
}

describe.skipIf(!PG_URL)("PostgreSQL portability (V4 Phase 6)", () => {
  beforeAll(async () => {
    await pg!.syncEvent.deleteMany({});
    await pg!.consentHistory.deleteMany({});
    await pg!.consentRecord.deleteMany({});
    await pg!.auditLog.deleteMany({});
    await pg!.user.deleteMany({});
  }, 60_000);

  afterAll(async () => {
    await pg!.$disconnect();
  });

  it("24 concurrent audit-chain appends produce a complete verifiable chain", async () => {
    await Promise.all(
      Array.from({ length: 24 }, (_, i) => appendAudit("PG_CONCURRENT_APPEND", `concurrent append ${i}`)),
    );
    const rows = await pg!.auditLog.findMany({ orderBy: { seq: "asc" } });
    expect(rows).toHaveLength(24);
    expect(rows.map((r) => r.seq)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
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
    expect(verification.checked).toBe(24);
  }, 120_000);

  it("12 concurrent consent changes keep versions exact and the history chain valid", async () => {
    const user = await pg!.user.create({
      data: { displayName: "PG Consent User", identityStatus: "VERIFIED", role: "USER" },
    });
    const record = await pg!.consentRecord.create({
      data: { userId: user.id, purpose: "MARKETING_COMMUNICATION", status: "NOT_SET", version: 1 },
    });

    async function changeOnce(n: number): Promise<void> {
      for (let attempt = 0; attempt < 60; attempt++) {
        try {
          await pg!.$transaction(async (tx) => {
            const current = await tx.consentRecord.findUnique({ where: { id: record.id } });
            if (!current) throw new Error("record vanished");
            const bumped = await tx.consentRecord.updateMany({
              where: { id: record.id, version: current.version },
              data: { status: n % 2 === 0 ? "GRANTED" : "REVOKED", version: current.version + 1 },
            });
            if (bumped.count === 0) throw new Error("VERSION_CONFLICT");
            const last = await tx.consentHistory.findFirst({ orderBy: { seq: "desc" }, select: { seq: true, entryHash: true } });
            const seq = (last?.seq ?? 0) + 1;
            const prevHash = last?.entryHash || GENESIS_HASH;
            const createdAt = new Date();
            const fields = {
              seq, consentRecordId: record.id, userId: user.id,
              purpose: "MARKETING_COMMUNICATION" as const,
              fromStatus: current.status, toStatus: n % 2 === 0 ? "GRANTED" : "REVOKED",
              version: current.version + 1, actor: "PG_TEST", createdAt,
            };
            await tx.consentHistory.create({
              data: { ...fields, prevHash, entryHash: consentEntryHash(fields, prevHash) },
            });
          });
          return;
        } catch (err) {
          if (isUniqueConflict(err) || (err as Error)?.message === "VERSION_CONFLICT") continue;
          throw err;
        }
      }
      throw new Error("consent change did not converge");
    }

    await Promise.all(Array.from({ length: 12 }, (_, i) => changeOnce(i)));

    const final = await pg!.consentRecord.findUnique({ where: { id: record.id } });
    expect(final?.version).toBe(13); // 1 + 12 applied changes, none lost
    const history = await pg!.consentHistory.findMany({ orderBy: { seq: "asc" } });
    expect(history).toHaveLength(12);
    expect(history.map((h) => h.version).sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    const verification = verifyChain(history, (row, prevHash) =>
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
  }, 120_000);

  it("outbox idempotency keys are enforced under concurrent duplicate inserts", async () => {
    const user = await pg!.user.create({
      data: { displayName: "PG Outbox User", identityStatus: "VERIFIED", role: "USER" },
    });
    const key = `pg-idem-${Date.now()}`;
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        pg!.syncEvent.create({
          data: {
            userId: user.id, targetService: "DRAMAHITS", type: "CONSENT_UPDATED",
            idempotencyKey: key, correlationId: "pg-test-correlation",
          },
        }),
      ),
    );
    const succeeded = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(succeeded).toHaveLength(1);
    expect(rejected).toHaveLength(9);
    for (const r of rejected) {
      expect(isUniqueConflict((r as PromiseRejectedResult).reason)).toBe(true);
    }
    const rows = await pg!.syncEvent.findMany({ where: { idempotencyKey: key } });
    expect(rows).toHaveLength(1);
    // The surviving event still flows through the normal lifecycle.
    const updated = await pg!.syncEvent.update({
      where: { id: rows[0].id },
      data: { status: "PROCESSED", processedAt: new Date() },
    });
    expect(updated.status).toBe("PROCESSED");
  }, 120_000);
});
