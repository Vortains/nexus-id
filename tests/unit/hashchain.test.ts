import { describe, expect, it } from "vitest";
import { auditEntryHash, verifyChain, GENESIS_HASH, type AuditChainFields } from "@/domain/hashchain";

/**
 * Unit tests for the V2 audit hash chain (F-06): pure functions, no DB.
 * The DB-backed behaviour (audit() appends chained rows; the integrity
 * endpoint detects tampering) is covered in
 * tests/integration/security-v2.integration.test.ts.
 */
function buildRows(details: string[]) {
  const rows: (AuditChainFields & { id: string; prevHash: string; entryHash: string })[] = [];
  let prev = GENESIS_HASH;
  details.forEach((detail, i) => {
    const fields: AuditChainFields = {
      seq: i + 1, eventType: "TEST_EVENT", userId: null, actor: "SYSTEM",
      status: "SUCCESS", detail, createdAt: new Date(1700000000000 + i * 1000),
    };
    const entryHash = auditEntryHash(fields, prev);
    rows.push({ ...fields, id: `row-${i + 1}`, prevHash: prev, entryHash });
    prev = entryHash;
  });
  return rows;
}

const compute = (row: (typeof rows)[number], prev: string) => auditEntryHash(row, prev);
let rows = buildRows(["alpha", "beta", "gamma"]);

describe("audit hash chain (F-06)", () => {
  it("verifies an intact chain", () => {
    const result = verifyChain(rows, compute);
    expect(result.valid).toBe(true);
    expect(result.checked).toBe(3);
  });

  it("detects a modified row (tamper evidence)", () => {
    const tampered = rows.map((r) => ({ ...r }));
    tampered[1] = { ...tampered[1], detail: "beta — edited after the fact" };
    const result = verifyChain(tampered, compute);
    expect(result.valid).toBe(false);
    expect(result.brokenAtId).toBe("row-2");
    expect(result.reason).toMatch(/hash mismatch/i);
  });

  it("detects a deleted row via the sequence gap", () => {
    const deleted = [rows[0], rows[2]];
    const result = verifyChain(deleted, compute);
    expect(result.valid).toBe(false);
    expect(result.brokenAtId).toBe("row-3");
  });

  it("detects a forged prevHash link", () => {
    const forged = rows.map((r) => ({ ...r }));
    forged[2] = { ...forged[2], prevHash: "deadbeef" };
    const result = verifyChain(forged, compute);
    expect(result.valid).toBe(false);
    expect(result.brokenAtId).toBe("row-3");
    expect(result.reason).toMatch(/broken link/i);
  });

  it("an empty chain is trivially valid", () => {
    expect(verifyChain([], compute).valid).toBe(true);
    rows = buildRows(["alpha", "beta", "gamma"]); // keep shared fixture pristine
  });
});
