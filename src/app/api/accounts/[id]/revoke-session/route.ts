import { prisma } from "@/server/db";
import { clearSessionCookie, ok, problemResponse } from "@/server/http";
import { audit, emitSyncEvents } from "@/server/services";
import { requireActor } from "@/server/session";
import { authorizeAdminAction } from "@/domain/policy";
import { forbidden, notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

/**
 * Revoke all active sessions of an account (V2, F-04 closed): ownership is
 * VERIFIED against the authenticated actor — a USER may revoke only their
 * own sessions; an ADMIN may revoke anyone's. The V1 code asserted ownership
 * from the caller's role alone.
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const actor = await requireActor(req);
    const isOwnResource = actor.userId === params.id;
    const decision = authorizeAdminAction({ role: actor.role, action: "REVOKE_SESSION", isOwnResource });
    if (!decision.allowed) throw forbidden("POLICY_DENIED", decision.reason);
    const user = await prisma.user.findUnique({ where: { id: params.id } });
    if (!user) throw notFound("USER_NOT_FOUND", "User not found.");
    const result = await prisma.session.updateMany({
      where: { userId: params.id, status: "ACTIVE" },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    await audit("SESSION_REVOKED", { userId: params.id, actor: actor.role, detail: `${result.count} active session(s) revoked.` });
    await emitSyncEvents({ userId: params.id, type: "SESSION_REVOKED", version: Date.now() % 100000 });
    const res = ok({ revoked: result.count });
    // If the caller revoked their own sessions, their cookie is now useless.
    if (isOwnResource) clearSessionCookie(res);
    return res;
  } catch (err) {
    return problemResponse(err);
  }
}
