import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { loadUser, serializeUser, sessionStaleness } from "@/server/services";
import { requireActor } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

/**
 * Current-session endpoint (V2). The actor is resolved from the session
 * token only; the response describes the caller's OWN session, including
 * its expiry, so the Auth Portal can render a live session panel.
 */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const session = await prisma.session.findUnique({ where: { id: actor.sessionId } });
    if (!session) throw notFound("SESSION_NOT_FOUND", "Session not found.");
    const user = await loadUser(actor.userId);
    const staleness = await sessionStaleness(actor.userId);
    return ok({
      actor: { userId: actor.userId, role: actor.role },
      user: user ? serializeUser(user, false) : null,
      session: {
        id: session.id,
        status: session.status,
        authMethod: session.authMethod,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        expiresInSeconds: Math.max(0, Math.round((session.expiresAt.getTime() - Date.now()) / 1000)),
        claimsStale: staleness.stale,
      },
    });
  } catch (err) {
    return problemResponse(err);
  }
}
