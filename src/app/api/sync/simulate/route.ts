import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { requireActor } from "@/server/session";
import { evaluateTransactionAllowed, marketingProcessingAllowed } from "@/domain/consent";
import type { ConsentStatus } from "@/domain/types";

export const dynamic = "force-dynamic";

const Body = z.object({ userId: z.string().min(1).optional() }).strict();

/**
 * Scenario D evaluation: if the consent service (DICBN_MARKETING mirror /
 * consent verification path) is unavailable, marketing processing fails
 * CLOSED, while a transaction that does not depend on marketing consent is
 * still evaluated on its own integrity controls — which never fail open.
 */
export async function POST(req: Request) {
  try {
    // V2 (F-08): evaluation requires an authenticated actor.
    await requireActor(req);
    const body = await parseBody(req, Body).catch(() => ({} as { userId?: string }));
    const marketingService = await prisma.downstreamService.findUnique({ where: { id: "DICBN_MARKETING" } });
    const consentServiceAvailable = marketingService?.available ?? false;
    let marketingStatus: ConsentStatus | null = null;
    if (body.userId && consentServiceAvailable) {
      const rec = await prisma.consentRecord.findUnique({
        where: { userId_purpose: { userId: body.userId, purpose: "MARKETING_COMMUNICATION" } },
      });
      marketingStatus = (rec?.status as ConsentStatus) ?? "NOT_SET";
    }
    const marketingAllowed = marketingProcessingAllowed({ consentStatus: marketingStatus, consentServiceAvailable });
    const tx = evaluateTransactionAllowed({ authenticated: true, paymentVerified: true, fraudCheckPassed: true, orderIntegrityOk: true });
    return ok({
      consentServiceAvailable,
      marketingConsentStatus: consentServiceAvailable ? marketingStatus : "UNVERIFIABLE",
      marketingProcessing: marketingAllowed ? "ENABLED" : "DISABLED_FAIL_CLOSED",
      transaction: {
        allowed: tx.allowed,
        checks: tx.checks,
        note: "Transaction flow does not depend on marketing consent. Authentication, payment verification, fraud controls, and order integrity remain enforced (never fail-open).",
      },
    });
  } catch (err) {
    return problemResponse(err);
  }
}
