import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { audit, emitSyncEvents, loadUser, serializeUser, syncEntitlementRows } from "@/server/services";
import { requireAdmin } from "@/server/session";
import { badRequest, notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "TERMINATED"]),
}).strict();

/**
 * Admin-controlled eligibility change. Note: changing status here does NOT
 * fabricate verification — verifiedByServer is only set by the server-side
 * subscription check in link-cbn. A SUSPENDED/TERMINATED relationship drops
 * the derived tier back to 1 automatically.
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdmin(req, "CHANGE_ELIGIBILITY");
    const { status } = await parseBody(req, Body);
    const user = await loadUser(params.id);
    if (!user) throw notFound("USER_NOT_FOUND", "User not found.");
    const rel = user.relationships[0];
    if (!rel) throw badRequest("NO_RELATIONSHIP", "This user has no CBN customer relationship to change.");
    await prisma.customerRelationship.update({ where: { id: rel.id }, data: { status } });
    await syncEntitlementRows(params.id);
    await audit("ADMIN_ACTION", { userId: params.id, actor: "ADMIN", detail: `CBN eligibility changed to ${status} by administrator (demo action).` });
    await emitSyncEvents({ userId: params.id, type: "ENTITLEMENT_UPDATED", version: Date.now() % 100000, payload: { eligibility: status } });
    const updated = await loadUser(params.id);
    return ok({ user: updated ? serializeUser(updated) : null });
  } catch (err) {
    return problemResponse(err);
  }
}
