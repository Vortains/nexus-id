import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { audit, loadUser, serializeUser, syncEntitlementRows } from "@/server/services";
import { requireAdmin } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

/** Simulated identity verification, gated by an authenticated ADMIN session (V2). */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdmin(req, "VERIFY_IDENTITY");
    const user = await loadUser(params.id);
    if (!user) throw notFound("USER_NOT_FOUND", "User not found.");
    await prisma.user.update({ where: { id: params.id }, data: { identityStatus: "VERIFIED", lastActivityAt: new Date() } });
    await prisma.identityProvider.updateMany({ where: { userId: params.id }, data: { verified: true } });
    await syncEntitlementRows(params.id);
    await audit("IDENTITY_VERIFIED", { userId: params.id, actor: "ADMIN", detail: "Identity verified (simulation)." });
    const updated = await loadUser(params.id);
    return ok({ user: updated ? serializeUser(updated) : null });
  } catch (err) {
    return problemResponse(err);
  }
}
