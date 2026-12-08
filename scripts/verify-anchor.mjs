#!/usr/bin/env node
/**
 * INDEPENDENT hash-chain + anchor verifier (V6, Phase 5).
 *
 *   node scripts/verify-anchor.mjs [--anchors-dir anchors]
 *
 * Independence is the point of this script: it does NOT import
 * src/domain/hashchain.ts, src/server/*, or lib/anchor.mjs. The hash
 * walk below is re-implemented from the documented canonical format
 * (docs/database-schema.md) so a defect — or a compromise — in the
 * application's own verification code cannot mask tampering. Data
 * access uses the generated Prisma clients directly (that is I/O, not
 * verification logic).
 *
 * Checks, in order:
 *   1. AuditLog chain: seq continuity from 1, prevHash linkage, and
 *      every entryHash recomputed from row content.
 *   2. ConsentHistory chain: same walk, its own canonical format.
 *   3. Every checkpoint in anchors/checkpoints.jsonl: Ed25519 signature
 *      valid against anchors/checkpoint-pubkey.json, and the
 *      prevCheckpointHash linkage between consecutive checkpoints.
 *   4. Head agreement: the database chains' current heads (lastSeq +
 *      headHash) equal the LATEST checkpoint's recorded heads. A fully
 *      rewritten + recomputed database chain fails HERE even though
 *      checks 1–2 pass — that is the attack the anchor exists to catch.
 *
 * Exit code 0 = all checks pass; 1 = any failure. A JSON report is
 * printed to stdout. If the chains have grown beyond the latest
 * checkpoint (new rows appended after it was taken), that is reported
 * as a warning state `AHEAD_OF_CHECKPOINT`, not a failure — anchoring
 * is periodic; run scripts/anchor-checkpoint.mjs to refresh.
 */

import { createHash, createPublicKey, verify as cryptoVerify } from "crypto";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const anchorsDir = path.resolve(root, args.includes("--anchors-dir") ? args[args.indexOf("--anchors-dir") + 1] : "anchors");

// --- data access (generated clients only) --------------------------------
const url = process.env.DATABASE_URL ?? "";
let prisma;
if (url.startsWith("postgres")) {
  const { PrismaClient } = await import("../generated/pg-client/index.js");
  prisma = new PrismaClient();
} else {
  const { PrismaClient } = await import("@prisma/client");
  prisma = new PrismaClient();
}

// --- independent hash walk (re-implemented canonical formats) ------------
const sha256Hex = (s) => createHash("sha256").update(s).digest("hex");
const iso = (d) => (d instanceof Date ? d : new Date(d)).toISOString();

function auditHash(row, prevHash) {
  const canonical = JSON.stringify([row.seq, row.eventType, row.userId ?? "", row.actor, row.status, row.detail, iso(row.createdAt)]);
  return sha256Hex(`${prevHash}|${canonical}`);
}

function consentHash(row, prevHash) {
  const canonical = JSON.stringify([row.seq, row.consentRecordId, row.userId, row.purpose, row.fromStatus, row.toStatus, row.version, row.actor, iso(row.createdAt)]);
  return sha256Hex(`${prevHash}|${canonical}`);
}

function walkChain(rows, hashFn) {
  let prev = "GENESIS";
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.seq !== i + 1) return { valid: false, checked: i, reason: `seq gap/reorder at seq ${row.seq} (expected ${i + 1})` };
    if (row.prevHash !== prev) return { valid: false, checked: i, reason: `broken prevHash link at seq ${row.seq}` };
    if (hashFn(row, prev) !== row.entryHash) return { valid: false, checked: i, reason: `entryHash mismatch at seq ${row.seq}` };
    prev = row.entryHash;
  }
  return { valid: true, checked: rows.length, head: { lastSeq: rows.length ? rows[rows.length - 1].seq : 0, headHash: prev } };
}

function canonicalCheckpointBody(cp) {
  return JSON.stringify({
    version: cp.version,
    createdAt: cp.createdAt,
    chains: cp.chains,
    prevCheckpointHash: cp.prevCheckpointHash,
    keyId: cp.keyId,
  });
}

// --- run -------------------------------------------------------------------
const report = { ok: true, checks: {} };
function fail(name, reason) {
  report.ok = false;
  report.checks[name] = { valid: false, reason };
}

const [auditRows, consentRows] = await Promise.all([
  prisma.auditLog.findMany({ orderBy: { seq: "asc" } }),
  prisma.consentHistory.findMany({ orderBy: { seq: "asc" } }),
]);

const auditWalk = walkChain(auditRows, auditHash);
report.checks.auditChain = auditWalk.valid
  ? { valid: true, checked: auditWalk.checked, head: auditWalk.head }
  : (fail("auditChain", auditWalk.reason), { valid: false, reason: auditWalk.reason });

const consentWalk = walkChain(consentRows, consentHash);
report.checks.consentChain = consentWalk.valid
  ? { valid: true, checked: consentWalk.checked, head: consentWalk.head }
  : (fail("consentChain", consentWalk.reason), { valid: false, reason: consentWalk.reason });

const cpFile = path.join(anchorsDir, "checkpoints.jsonl");
const pubFile = path.join(anchorsDir, "checkpoint-pubkey.json");
if (!existsSync(cpFile) || !existsSync(pubFile)) {
  fail("checkpoints", `checkpoint file or public key missing under ${anchorsDir} — run scripts/anchor-checkpoint.mjs first`);
} else {
  const { publicKeyJwk, keyId } = JSON.parse(readFileSync(pubFile, "utf8"));
  const publicKey = createPublicKey({ key: publicKeyJwk, format: "jwk" });
  const checkpoints = readFileSync(cpFile, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  let prevHash = "GENESIS";
  let cpError = null;
  for (const [i, cp] of checkpoints.entries()) {
    if (cp.keyId !== keyId) { cpError = `checkpoint ${i}: keyId ${cp.keyId} != ${keyId}`; break; }
    if (cp.prevCheckpointHash !== prevHash) { cpError = `checkpoint ${i}: prevCheckpointHash linkage broken`; break; }
    const ok = cryptoVerify(null, Buffer.from(canonicalCheckpointBody(cp), "utf8"), publicKey, Buffer.from(cp.signature, "base64url"));
    if (!ok) { cpError = `checkpoint ${i}: signature invalid`; break; }
    prevHash = sha256Hex(canonicalCheckpointBody(cp));
  }
  if (cpError) {
    fail("checkpoints", cpError);
  } else {
    report.checks.checkpoints = { valid: true, count: checkpoints.length };
    const latest = checkpoints[checkpoints.length - 1];
    if (latest) {
      const agree = (walk, recorded) =>
        walk.valid && walk.head.lastSeq === recorded.lastSeq && walk.head.headHash === recorded.headHash;
      const ahead = (walk, recorded) => walk.valid && walk.head.lastSeq > recorded.lastSeq;
      if (agree(auditWalk, latest.chains.audit) && agree(consentWalk, latest.chains.consent)) {
        report.checks.headAgreement = { valid: true, state: "AT_CHECKPOINT", checkpointCreatedAt: latest.createdAt };
      } else if (ahead(auditWalk, latest.chains.audit) || ahead(consentWalk, latest.chains.consent)) {
        // Chains grew since the checkpoint: heads cannot disagree on the
        // PREFIX — the checkpoint's recorded head must appear in the
        // current chain at its seq. Verify prefix agreement instead.
        const prefixOk = (rows, recorded) => {
          const row = rows[recorded.lastSeq - 1];
          return recorded.lastSeq === 0 ? recorded.headHash === "GENESIS" : row && row.entryHash === recorded.headHash;
        };
        if (prefixOk(auditRows, latest.chains.audit) && prefixOk(consentRows, latest.chains.consent)) {
          report.checks.headAgreement = { valid: true, state: "AHEAD_OF_CHECKPOINT", checkpointCreatedAt: latest.createdAt };
        } else {
          fail("headAgreement", "chain prefix at the checkpoint's seq does not match the checkpoint head — history was rewritten");
        }
      } else {
        fail("headAgreement", "database chain heads do not match the latest signed checkpoint — history may have been rewritten and recomputed");
      }
    }
  }
}

await prisma.$disconnect();
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
