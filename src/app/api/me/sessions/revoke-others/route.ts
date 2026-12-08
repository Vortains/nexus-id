import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { audit } from "@/server/services";
import { requireActor } from "@/server/session";

export const dynamic = "force-dynamic";

/**
 * Revoke all of the caller's OTHER active sessions (V3) — the standard
 * "sign out everywhere else" control. The current session survives so the
 * user is not signed out of the device they are using.
 */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const result = await prisma.session.updateMany({
      where: { userId: actor.userId, status: "ACTIVE", id: { not: actor.sessionId } },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    if (result.count > 0) {
      await audit("SESSION_REVOKED", {
        userId: actor.userId, actor: actor.role,
        detail: `${result.count} other active session(s) revoked by the account owner from the consumer portal.`,
      });
    }
    return ok({ revokedCount: result.count });
  } catch (err) {
    return problemResponse(err);
  }
}
