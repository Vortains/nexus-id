import { createHash } from "crypto";

/**
 * Append-only hash chaining for audit-grade tables (V2, closes F-06).
 *
 * Every row stores:
 *  - `seq`      — a monotonically increasing sequence number (chain order),
 *  - `prevHash` — the `entryHash` of the previous row ("GENESIS" for the first),
 *  - `entryHash`— SHA-256 over prevHash + a canonical rendering of the row's
 *                 own content.
 *
 * Any later edit, deletion (of a non-tail row), or reordering breaks the
 * chain and is detected by `verifyChain`. This is tamper-EVIDENCE, not
 * tamper-proofing: an attacker with full database write access could rewrite
 * the whole chain, which is why production would anchor the head hash in an
 * external system. It raises the bar from "undetectable edit" to "must
 * rewrite everything, consistently, including the anchor".
 */

export const GENESIS_HASH = "GENESIS";

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export interface AuditChainFields {
  seq: number;
  eventType: string;
  userId: string | null;
  actor: string;
  status: string;
  detail: string;
  createdAt: Date | string;
}

export function auditEntryHash(fields: AuditChainFields, prevHash: string): string {
  const created = fields.createdAt instanceof Date ? fields.createdAt.toISOString() : new Date(fields.createdAt).toISOString();
  const canonical = JSON.stringify([
    fields.seq, fields.eventType, fields.userId ?? "", fields.actor, fields.status, fields.detail, created,
  ]);
  return sha256Hex(`${prevHash}|${canonical}`);
}

export interface ConsentChainFields {
  seq: number;
  consentRecordId: string;
  userId: string;
  purpose: string;
  fromStatus: string;
  toStatus: string;
  version: number;
  actor: string;
  createdAt: Date | string;
}

export function consentEntryHash(fields: ConsentChainFields, prevHash: string): string {
  const created = fields.createdAt instanceof Date ? fields.createdAt.toISOString() : new Date(fields.createdAt).toISOString();
  const canonical = JSON.stringify([
    fields.seq, fields.consentRecordId, fields.userId, fields.purpose,
    fields.fromStatus, fields.toStatus, fields.version, fields.actor, created,
  ]);
  return sha256Hex(`${prevHash}|${canonical}`);
}

export interface ChainedRow {
  id: string;
  seq: number;
  prevHash: string;
  entryHash: string;
}

export interface ChainVerification {
  valid: boolean;
  checked: number;
  /** Id of the first row whose hash or linkage does not check out. */
  brokenAtId: string | null;
  reason: string | null;
}

/**
 * Verify a chain given rows in insertion order and a function computing the
 * expected hash for a row. Rows must be supplied sorted by `seq` ascending.
 */
export function verifyChain<T extends ChainedRow>(
  rows: T[],
  computeHash: (row: T, prevHash: string) => string,
): ChainVerification {
  let prev = GENESIS_HASH;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.seq !== i + 1) {
      return { valid: false, checked: i, brokenAtId: row.id, reason: `Sequence gap or reordering at seq ${row.seq} (expected ${i + 1}). A row may have been deleted or inserted.` };
    }
    if (row.prevHash !== prev) {
      return { valid: false, checked: i, brokenAtId: row.id, reason: `Broken link at seq ${row.seq}: prevHash does not match the previous row's hash.` };
    }
    const expected = computeHash(row, prev);
    if (expected !== row.entryHash) {
      return { valid: false, checked: i, brokenAtId: row.id, reason: `Content hash mismatch at seq ${row.seq}: the row's stored content no longer matches its hash. The row was modified after it was written.` };
    }
    prev = row.entryHash;
  }
  return { valid: true, checked: rows.length, brokenAtId: null, reason: null };
}
