/**
 * Hash-chain external anchor tests (V6, Phase 5).
 *
 * The anchor mechanism (lib/anchor.mjs) signs checkpoints of both chain
 * heads with a dedicated Ed25519 key and appends them OUTSIDE the
 * database (anchors/checkpoints.jsonl). The independent verifier
 * (scripts/verify-anchor.mjs) deliberately does NOT reuse the app's
 * chain code — it reimplements the hash walk — and checks chain
 * consistency AND agreement with the latest signed checkpoint.
 *
 * The decisive test is the third one: an attacker with database write
 * access rewrites history and recomputes the ENTIRE chain so local
 * verification passes — the verifier must still fail, because the
 * rewritten head no longer matches the signed checkpoint. That is the
 * exact attack class local hash chains cannot detect on their own.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "child_process";
import { existsSync, readFileSync, writeFileSync } from "fs";
import path from "path";
// @ts-ignore — plain-JS module, no declaration file
import { createCheckpoint } from "../../lib/anchor.mjs";
import { prisma } from "../../src/server/db";
import { auditEntryHash, verifyChain, GENESIS_HASH } from "../../src/domain/hashchain";

const ROOT = path.resolve(__dirname, "../..");
const CHECKPOINTS = path.join(ROOT, "anchors", "checkpoints.jsonl");
let savedCheckpoints: string | null = null;

function runVerifier(): { code: number; report: Record<string, unknown> | null; raw: string } {
  try {
    const raw = execFileSync("node", [path.join(ROOT, "scripts", "verify-anchor.mjs")], {
      cwd: ROOT,
      env: { ...process.env },
      encoding: "utf8",
      timeout: 120_000,
    });
    return { code: 0, report: JSON.parse(raw), raw };
  } catch (err) {
    const e = err as { status?: number; stdout?: string };
    const raw = e.stdout ?? "";
    let report: Record<string, unknown> | null = null;
    try { report = JSON.parse(raw); } catch { /* verifier printed no JSON */ }
    return { code: e.status ?? 1, report, raw };
  }
}

beforeAll(async () => {
  savedCheckpoints = existsSync(CHECKPOINTS) ? readFileSync(CHECKPOINTS, "utf8") : null;
  // Start from a clean checkpoint log for determinism inside this suite.
  writeFileSync(CHECKPOINTS, "");
});

afterAll(async () => {
  // Restore the pre-suite checkpoint log and re-seed so later suites and
  // the final demo state see the pristine demo database. The re-seed
  // goes through the shared client factory (lib/prisma-client.mjs via
  // prisma/seed.mjs), so it resets whichever database the suite ran
  // against — SQLite or PostgreSQL (V6, ADR-0013).
  if (savedCheckpoints === null) writeFileSync(CHECKPOINTS, "");
  else writeFileSync(CHECKPOINTS, savedCheckpoints);
  execFileSync("node", ["prisma/seed.mjs"], { cwd: ROOT, env: { ...process.env }, stdio: "pipe", timeout: 180_000 });
});

describe("hash-chain external anchor (V6)", () => {
  it("a signed checkpoint is produced and the independent verifier passes on the untampered chain", async () => {
    const checkpoint = await createCheckpoint(prisma, path.join(ROOT, "anchors"));
    expect(checkpoint.signature).toBeTruthy();
    expect(checkpoint.chains.audit.lastSeq).toBeGreaterThan(0);
    expect(checkpoint.chains.consent.lastSeq).toBeGreaterThan(0);

    const { code, report } = runVerifier();
    expect(code).toBe(0);
    expect(report?.ok).toBe(true);
    const checks = report?.checks as { headAgreement: { state: string } };
    expect(checks.headAgreement.state).toMatch(/AT_CHECKPOINT|AHEAD_OF_CHECKPOINT/);
  }, 120_000);

  it("checkpoints form their own hash-linked sequence", async () => {
    const second = await createCheckpoint(prisma, path.join(ROOT, "anchors"));
    const lines = readFileSync(CHECKPOINTS, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const last = lines[lines.length - 1];
    expect(last.prevCheckpointHash).not.toBe("GENESIS");
    expect(second.prevCheckpointHash).toMatch(/^[0-9a-f]{64}$/);
    expect(last.prevCheckpointHash).toBe(second.prevCheckpointHash);
  }, 60_000);

  it("full-chain recomputation after history rewrite is detected against the checkpoint", async () => {
    // Attack: change a historical audit row's detail, then recompute
    // prevHash/entryHash for the whole chain so the LOCAL verification
    // (the app's own verifyChain) passes again.
    const rows = await prisma.auditLog.findMany({ orderBy: { seq: "asc" } });
    expect(rows.length).toBeGreaterThan(3);
    const victim = rows[1];
    await prisma.auditLog.update({ where: { id: victim.id }, data: { detail: "FORGED: this event never happened" } });

    let prev: string = GENESIS_HASH;
    const all = await prisma.auditLog.findMany({ orderBy: { seq: "asc" } });
    for (const row of all) {
      const entryHash = auditEntryHash(
        {
          seq: row.seq,
          eventType: row.eventType,
          userId: row.userId,
          actor: row.actor,
          status: row.status,
          detail: row.detail,
          createdAt: row.createdAt,
        },
        prev,
      );
      await prisma.auditLog.update({ where: { id: row.id }, data: { prevHash: prev, entryHash } });
      prev = entryHash;
    }

    // Local verification is fooled — that is precisely the limitation
    // the external anchor exists to close.
    const chained = await prisma.auditLog.findMany({ orderBy: { seq: "asc" } });
    const local = verifyChain(chained, (row, prevHash) =>
      auditEntryHash(
        { seq: row.seq, eventType: row.eventType, userId: row.userId, actor: row.actor, status: row.status, detail: row.detail, createdAt: row.createdAt },
        prevHash,
      ),
    );
    expect(local.valid).toBe(true);

    // The independent verifier compares against the signed checkpoint:
    // the head hash moved, so verification MUST fail.
    const { code, report } = runVerifier();
    expect(code).toBe(1);
    expect(report?.ok).toBe(false);
    const checks = report?.checks as {
      auditChain: { valid: boolean };
      headAgreement: { valid: boolean; reason?: string };
    };
    // The recomputed chain is internally consistent…
    expect(checks.auditChain.valid).toBe(true);
    // …but its head no longer matches the signed checkpoint.
    expect(checks.headAgreement.valid).toBe(false);
    expect(checks.headAgreement.reason ?? "").toMatch(/checkpoint/);
  }, 180_000);
});
