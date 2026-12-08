/**
 * Hash-chain external anchoring (V6, Phase 5).
 *
 * The AuditLog and ConsentHistory hash chains (F-06) are tamper-EVIDENT
 * locally, but an attacker with full database write access could rewrite
 * every row AND recompute every hash, producing a perfectly self-
 * consistent forged chain. Local verification cannot detect that. An
 * anchor closes the gap: a periodic checkpoint records each chain's
 * head (lastSeq + headHash), is signed with a dedicated checkpoint key
 * that never touches the database, and is appended to a checkpoint file
 * stored OUTSIDE the database (anchors/checkpoints.jsonl). Rewriting
 * history then also requires forging the checkpoint file and the
 * signing key — a different trust domain.
 *
 * Checkpoint format (one JSON object per line, append-only):
 *   { version, createdAt, chains: { audit: {lastSeq, headHash},
 *     consent: {lastSeq, headHash} }, prevCheckpointHash, keyId,
 *     signature }
 * `signature` is Ed25519 over the canonical JSON of the checkpoint
 * without the signature field. `prevCheckpointHash` is the SHA-256 of
 * the previous checkpoint's canonical body, chaining the checkpoints
 * themselves. The independent verifier is scripts/verify-anchor.mjs —
 * it deliberately does NOT import this module or src/domain/hashchain.ts.
 *
 * Production target (NOT VERIFIED here): the checkpoint file should be
 * shipped to immutable external storage (S3 Object Lock, a transparency
 * log, or a remote append-only service) at checkpoint time; the format
 * and verification procedure are storage-agnostic. See
 * docs/backup-recovery.md and docs/final-technical-audit-v6.md.
 */

import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from "crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

export const ANCHOR_KEY_ID = "nexus-anchor-ed25519-1";

function sha256Hex(input) {
  return createHash("sha256").update(input).digest("hex");
}

export function canonicalCheckpointBody(cp) {
  return JSON.stringify({
    version: cp.version,
    createdAt: cp.createdAt,
    chains: cp.chains,
    prevCheckpointHash: cp.prevCheckpointHash,
    keyId: cp.keyId,
  });
}

export function checkpointHash(cp) {
  return sha256Hex(canonicalCheckpointBody(cp));
}

export function ensureAnchorKeys(anchorsDir) {
  const keyFile = path.join(anchorsDir, "checkpoint-key.json");
  const pubFile = path.join(anchorsDir, "checkpoint-pubkey.json");
  if (existsSync(keyFile)) {
    return JSON.parse(readFileSync(keyFile, "utf8"));
  }
  mkdirSync(anchorsDir, { recursive: true });
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const record = {
    keyId: ANCHOR_KEY_ID,
    privateKeyJwk: privateKey.export({ format: "jwk" }),
    publicKeyJwk: publicKey.export({ format: "jwk" }),
  };
  // Private key material: 0600, lives outside the database, and must be
  // backed up separately (docs/backup-recovery.md). The public key is
  // exported alongside so an independent verifier never needs the
  // private key file.
  writeFileSync(keyFile, JSON.stringify(record, null, 2), { mode: 0o600 });
  writeFileSync(pubFile, JSON.stringify({ keyId: record.keyId, publicKeyJwk: record.publicKeyJwk }, null, 2));
  return record;
}

export function readCheckpoints(anchorsDir) {
  const file = path.join(anchorsDir, "checkpoints.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l));
}

export async function chainHead(prisma, model) {
  const last = await prisma[model].findFirst({
    orderBy: { seq: "desc" },
    select: { seq: true, entryHash: true },
  });
  return { lastSeq: last?.seq ?? 0, headHash: last?.entryHash ?? "GENESIS" };
}

/**
 * Produce and append a signed checkpoint for both chains.
 * Returns the checkpoint object (including its signature).
 */
export async function createCheckpoint(prisma, anchorsDir) {
  const keys = ensureAnchorKeys(anchorsDir);
  const [audit, consent] = await Promise.all([
    chainHead(prisma, "auditLog"),
    chainHead(prisma, "consentHistory"),
  ]);
  const existing = readCheckpoints(anchorsDir);
  const prev = existing[existing.length - 1];
  const body = {
    version: 1,
    createdAt: new Date().toISOString(),
    chains: { audit, consent },
    prevCheckpointHash: prev ? checkpointHash(prev) : "GENESIS",
    keyId: keys.keyId,
  };
  const privateKey = createPrivateKey({ key: keys.privateKeyJwk, format: "jwk" });
  const signature = cryptoSign(null, Buffer.from(canonicalCheckpointBody(body), "utf8"), privateKey).toString("base64url");
  const checkpoint = { ...body, signature };
  mkdirSync(anchorsDir, { recursive: true });
  appendFileSync(path.join(anchorsDir, "checkpoints.jsonl"), JSON.stringify(checkpoint) + "\n");
  return checkpoint;
}

export function verifyCheckpointSignature(cp, publicKeyJwk) {
  const publicKey = createPublicKey({ key: publicKeyJwk, format: "jwk" });
  const body = {
    version: cp.version,
    createdAt: cp.createdAt,
    chains: cp.chains,
    prevCheckpointHash: cp.prevCheckpointHash,
    keyId: cp.keyId,
  };
  return cryptoVerify(null, Buffer.from(canonicalCheckpointBody(body), "utf8"), publicKey, Buffer.from(cp.signature, "base64url"));
}
