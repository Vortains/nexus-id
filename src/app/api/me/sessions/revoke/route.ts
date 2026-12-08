import { z } from "zod";
import { prisma } from "@/server/db";
import { clearSessionCookie, ok, parseBody, problemResponse } from "@/server/http";
import { audit } from "@/server/services";
import { requireActor } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({ sessionId: z.string().min(1) }).strict();

/**
 * Revoke ONE of the caller's own sessions (V3). The session is looked up
 * scoped to the actor's account: a session id belonging to another account
 * is indistinguishable from a nonexistent one (404), so session ids cannot
 * be probed across accounts.
 */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const { sessionId } = await parseBody(req, Body);
    const session = await prisma.session.findFirst({ where: { id: sessionId, userId: actor.userId } });
    if (!session) throw notFound("SESSION_NOT_FOUND", "That session does not exist on your account.");
    if (session.status === "ACTIVE") {
      await prisma.session.update({
        where: { id: session.id },
        data: { status: "REVOKED", revokedAt: new Date() },
      });
      await audit("SESSION_REVOKED", {
        userId: actor.userId, actor: actor.role,
        detail: `Session ${session.id} (via ${session.authMethod}) revoked by the account owner from the consumer portal.`,
      });
    }
    const res = ok({ revoked: session.id, wasCurrent: session.id === actor.sessionId });
    if (session.id === actor.sessionId) clearSessionCookie(res);
    return res;
  } catch (err) {
    return problemResponse(err);
  }
}
