#!/usr/bin/env node
/**
 * Produce a signed hash-chain checkpoint (V6, Phase 5).
 *
 *   node --env-file=.env scripts/anchor-checkpoint.mjs
 *
 * Reads the current AuditLog / ConsentHistory heads from the configured
 * database (SQLite or PostgreSQL, via lib/prisma-client.mjs), signs a
 * checkpoint with the dedicated anchor key (anchors/checkpoint-key.json,
 * generated on first use, 0600), and appends it to
 * anchors/checkpoints.jsonl. Verify with scripts/verify-anchor.mjs.
 * In production the checkpoint line should additionally be shipped to
 * immutable external storage at creation time (NOT VERIFIED here —
 * see docs/backup-recovery.md).
 */
import path from "path";
import { fileURLToPath } from "url";
import { createPrismaClient } from "../lib/prisma-client.mjs";
import { createCheckpoint } from "../lib/anchor.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const anchorsDir = path.resolve(root, args.includes("--anchors-dir") ? args[args.indexOf("--anchors-dir") + 1] : "anchors");
const prisma = createPrismaClient();
try {
  const cp = await createCheckpoint(prisma, anchorsDir);
  console.log(JSON.stringify({ ok: true, createdAt: cp.createdAt, chains: cp.chains, keyId: cp.keyId }, null, 2));
} finally {
  await prisma.$disconnect();
}
