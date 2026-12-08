import { ok, problemResponse } from "@/server/http";
import { audit, verifyAuditChain, verifyConsentChain } from "@/server/services";
import { requireAdmin } from "@/server/session";

export const dynamic = "force-dynamic";

/**
 * Hash-chain integrity verification (V2, F-06). Admin-only. Recomputes every
 * AuditLog and ConsentHistory hash from the stored content and compares it
 * with the stored chain: any post-hoc edit, deletion, or reordering is
 * detected and located. The check itself is audited (the audit row is
 * appended AFTER verification, so it never verifies itself).
 */
export async function GET(req: Request) {
  try {
    const actor = await requireAdmin(req, "VIEW_ADMIN_DATA");
    const auditChain = await verifyAuditChain();
    const consentChain = await verifyConsentChain();
    const valid = auditChain.valid && consentChain.valid;
    await audit("AUDIT_INTEGRITY_VERIFIED", {
      actor: actor.role, status: valid ? "SUCCESS" : "FAILURE",
      detail: valid
        ? `Hash-chain integrity verified: ${auditChain.checked} audit rows and ${consentChain.checked} consent-history rows intact.`
        : `Hash-chain integrity FAILURE: audit chain ${auditChain.valid ? "ok" : `broken (${auditChain.reason})`}; consent chain ${consentChain.valid ? "ok" : `broken (${consentChain.reason})`}.`,
    });
    return ok({ valid, auditChain, consentChain, verifiedAt: new Date().toISOString() });
  } catch (err) {
    return problemResponse(err);
  }
}
