/**
 * PostgreSQL transaction-semantics suite (V4 continuation, Phase 5) —
 * ENV-GATED, companion to tests/integration/postgresql.integration.test.ts.
 *
 * The sibling suite proves the concurrency properties (hash-chain
 * appends, consent versions, outbox idempotency). This file proves the
 * complementary transactional property the continuation brief asks for:
 * ERROR HANDLING AND ROLLBACK. A multi-write transaction that fails —
 * by an explicit throw or by a database constraint violation part-way
 * through — must leave NO partial rows behind: PostgreSQL transactions
 * are atomic, and the application's consent/audit/outbox writes rely on
 * exactly that when they compose several writes per operation.
 *
 * Same gating as the sibling suite: skipped unless NEXUS_PG_TEST_URL
 * points at a PostgreSQL database with the migration from
 * prisma/migrations-postgresql/ applied and the PG client generated.
 * This suite never wipes shared tables; it tags every row it creates
 * with a unique marker and removes only its own rows afterwards.
 */

import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../generated/pg-client";
import { GENESIS_HASH, auditEntryHash } from "../../src/domain/hashchain";

const PG_URL = process.env.NEXUS_PG_TEST_URL;
const pg = PG_URL ? new PrismaClient({ datasources: { db: { url: PG_URL } } }) : null;

const MARKER = `pg-rollback-${Date.now().toString(36)}`;

function isUniqueConflict(err: unknown): boolean {
  return (err as { code?: string })?.code === "P2002";
}

describe.skipIf(!PG_URL)("PostgreSQL transaction rollback (V4 continuation)", () => {
  afterAll(async () => {
    // Remove only this suite's own rows (children first where the schema
    // requires it); the sibling suite wipes the shared tables in its own
    // beforeAll when it runs, so leftovers would not leak between suites
    // either way.
    await pg!.syncEvent.deleteMany({ where: { idempotencyKey: { startsWith: MARKER } } });
    await pg!.auditLog.deleteMany({ where: { detail: { startsWith: MARKER } } });
    await pg!.user.deleteMany({ where: { displayName: { startsWith: MARKER } } });
    await pg!.$disconnect();
  });

  it("a transaction that throws after writes leaves no partial rows", async () => {
    const name = `${MARKER}-throw-user`;
    const detail = `${MARKER}-throw-audit`;

    await expect(
      pg!.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: { displayName: name, identityStatus: "VERIFIED", role: "USER" },
        });
        const last = await tx.auditLog.findFirst({
          orderBy: { seq: "desc" },
          select: { seq: true, entryHash: true },
        });
        const seq = (last?.seq ?? 0) + 1;
        const prevHash = last?.entryHash || GENESIS_HASH;
        const createdAt = new Date();
        const fields = {
          seq, eventType: "PG_ROLLBACK_PROBE", userId: user.id,
          actor: "PG_TEST", status: "SUCCESS", detail, createdAt,
        };
        await tx.auditLog.create({
          data: { ...fields, prevHash, entryHash: auditEntryHash(fields, prevHash) },
        });
        // Both writes are staged inside the transaction; now fail it.
        throw new Error("PG_ROLLBACK_FORCED_FAILURE");
      }),
    ).rejects.toThrow("PG_ROLLBACK_FORCED_FAILURE");

    // Atomicity: NEITHER the user nor the audit row may exist.
    expect(await pg!.user.findMany({ where: { displayName: name } })).toHaveLength(0);
    expect(await pg!.auditLog.findMany({ where: { detail } })).toHaveLength(0);
  }, 60_000);

  it("a unique-constraint failure mid-transaction rolls back the transaction's earlier writes", async () => {
    const name = `${MARKER}-conflict-user`;
    const key = `${MARKER}-conflict-key`;

    await expect(
      pg!.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: { displayName: name, identityStatus: "VERIFIED", role: "USER" },
        });
        await tx.syncEvent.create({
          data: {
            userId: user.id, targetService: "DRAMAHITS", type: "CONSENT_UPDATED",
            idempotencyKey: key, correlationId: MARKER,
          },
        });
        // Second insert with the SAME idempotency key violates the
        // unique constraint — the whole transaction must roll back,
        // including the user and the first sync event.
        await tx.syncEvent.create({
          data: {
            userId: user.id, targetService: "DRAMAHITS", type: "CONSENT_UPDATED",
            idempotencyKey: key, correlationId: MARKER,
          },
        });
      }),
    ).rejects.toSatisfy(isUniqueConflict);

    expect(await pg!.user.findMany({ where: { displayName: name } })).toHaveLength(0);
    expect(await pg!.syncEvent.findMany({ where: { idempotencyKey: key } })).toHaveLength(0);
  }, 60_000);

  it("control: the same writes COMMIT atomically when the transaction succeeds", async () => {
    const name = `${MARKER}-commit-user`;
    const key = `${MARKER}-commit-key`;

    const userId = await pg!.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { displayName: name, identityStatus: "VERIFIED", role: "USER" },
      });
      await tx.syncEvent.create({
        data: {
          userId: user.id, targetService: "PASARGAMES", type: "CONSENT_UPDATED",
          idempotencyKey: key, correlationId: MARKER,
        },
      });
      return user.id;
    });

    // Both rows exist and belong together — the rollback results above
    // are attributable to transaction failure, not to the writes failing.
    const user = await pg!.user.findUnique({ where: { id: userId } });
    expect(user?.displayName).toBe(name);
    const events = await pg!.syncEvent.findMany({ where: { idempotencyKey: key } });
    expect(events).toHaveLength(1);
    expect(events[0].userId).toBe(userId);
  }, 60_000);
});
