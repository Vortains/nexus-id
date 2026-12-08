import { randomBytes } from "crypto";
import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { audit, sessionStaleness } from "@/server/services";
import { requireOwnerOrAdmin } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({ userId: z.string().min(1) }).strict();

/**
 * Session revalidation / token refresh simulation: the active session's claim
 * snapshot is replaced with the CURRENT central consent state. This is how a
 * stale-claims session is brought back in sync without treating the JWT as
 * the source of truth.
 */
export async function POST(req: Request) {
  try {
    const { userId } = await parseBody(req, Body);
    // V2 (F-08): revalidation requires the owner or an ADMIN.
    await requireOwnerOrAdmin(req, userId);
    const staleness = await sessionStaleness(userId);
    if (!staleness.session) throw notFound("NO_ACTIVE_SESSION", "This user has no active session to revalidate.");
    await prisma.session.update({
      where: { id: staleness.session.id },
      data: { claimsSnapshot: JSON.stringify(staleness.central), idTokenRef: `demo-id-token-refreshed-${randomBytes(12).toString("hex")}` },
    });
    await audit("SESSION_REVALIDATED", { userId, detail: "Session claims refreshed from central consent records after consent change." });
    const after = await sessionStaleness(userId);
    return ok({ sessionId: staleness.session.id, wasStale: staleness.stale, staleNow: after.stale, snapshot: after.snapshot, central: after.central });
  } catch (err) {
    return problemResponse(err);
  }
}
