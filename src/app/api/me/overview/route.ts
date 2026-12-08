import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { loadUser, nextTierRequirements, serializeUser } from "@/server/services";
import { requireActor } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

const NOTIFICATION_TYPES = [
  "SESSION_CREATED", "SESSION_REVOKED", "SESSION_EXPIRED", "AUTH_OTP_FAILED",
  "CONSENT_UPDATED", "CONSENT_REVOKED", "ACCOUNT_LINKED", "ACCOUNT_UNLINKED", "TIER_TRANSITION",
];

/**
 * Consumer portal overview (V3). Everything is scoped to the authenticated
 * actor's OWN account: the actor is resolved from the server session and
 * there is deliberately no userId parameter — a consumer can never address
 * another account through this API.
 */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const user = await loadUser(actor.userId);
    if (!user) throw notFound("USER_NOT_FOUND", "User not found.");
    const [activity, sessions] = await Promise.all([
      prisma.auditLog.findMany({
        where: { userId: actor.userId },
        orderBy: { createdAt: "desc" },
        take: 40,
        select: { id: true, eventType: true, status: true, detail: true, createdAt: true, actor: true },
      }),
      prisma.session.findMany({
        where: { userId: actor.userId },
        select: { status: true },
      }),
    ]);
    return ok({
      user: serializeUser(user, false),
      tier: nextTierRequirements(user),
      activity: activity.slice(0, 12),
      notifications: activity
        .filter((a) => NOTIFICATION_TYPES.includes(a.eventType))
        .slice(0, 6)
        .map((a) => ({ id: a.id, eventType: a.eventType, status: a.status, detail: a.detail, createdAt: a.createdAt })),
      sessionsSummary: {
        active: sessions.filter((s) => s.status === "ACTIVE").length,
        expired: sessions.filter((s) => s.status === "EXPIRED").length,
        revoked: sessions.filter((s) => s.status === "REVOKED").length,
      },
    });
  } catch (err) {
    return problemResponse(err);
  }
}
