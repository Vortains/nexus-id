import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { loadUser, serializeUser, sessionStaleness } from "@/server/services";
import { requireOwnerOrAdmin } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

/** Account detail (V2, F-03): the account owner or an ADMIN may read it. */
export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    await requireOwnerOrAdmin(req, params.id);
    const user = await loadUser(params.id);
    if (!user) throw notFound("USER_NOT_FOUND", "User not found.");
    const staleness = await sessionStaleness(params.id);
    const history = await prisma.consentHistory.findMany({ where: { userId: params.id }, orderBy: { createdAt: "desc" }, take: 20 });
    const sessions = await prisma.session.findMany({ where: { userId: params.id }, orderBy: { createdAt: "desc" }, take: 10 });
    return ok({
      user: serializeUser(user, true),
      consentHistory: history,
      sessions: sessions.map((s) => ({ id: s.id, status: s.status, authMethod: s.authMethod, createdAt: s.createdAt, expiresAt: s.expiresAt, claimsSnapshot: JSON.parse(s.claimsSnapshot) })),
      sessionStale: staleness.stale,
    });
  } catch (err) {
    return problemResponse(err);
  }
}
