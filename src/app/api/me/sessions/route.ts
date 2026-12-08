import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { requireActor } from "@/server/session";

export const dynamic = "force-dynamic";

/** Short human summary of a user-agent string (display only). */
function summarizeUserAgent(ua: string | null): string {
  if (!ua) return "Unknown device";
  const os = /Android[^;)]*/.exec(ua)?.[0]
    ?? (/iPhone|iPad/.test(ua) ? "iOS device" : null)
    ?? (/Windows NT [^;)]*/.exec(ua)?.[0] ? "Windows PC" : null)
    ?? (/Macintosh/.test(ua) ? "Mac" : null)
    ?? (/Linux/.test(ua) ? "Linux" : null)
    ?? "Unknown platform";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

/**
 * The caller's OWN sessions (V3). Scoped by the session-resolved actor —
 * there is no way to list another account's sessions through this API.
 * Expired-but-still-ACTIVE rows are presented as expired (the transition to
 * EXPIRED is persisted by actor resolution on the next authenticated
 * request, per F-05).
 */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const sessions = await prisma.session.findMany({
      where: { userId: actor.userId },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    const now = Date.now();
    return ok({
      sessions: sessions.map((s) => ({
        id: s.id,
        status: s.status === "ACTIVE" && s.expiresAt.getTime() <= now ? "EXPIRED" : s.status,
        storedStatus: s.status,
        authMethod: s.authMethod,
        device: summarizeUserAgent(s.userAgent),
        userAgent: s.userAgent,
        isCurrent: s.id === actor.sessionId,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        expiresInSeconds: Math.max(0, Math.round((s.expiresAt.getTime() - now) / 1000)),
        revokedAt: s.revokedAt,
      })),
      currentSessionId: actor.sessionId,
    });
  } catch (err) {
    return problemResponse(err);
  }
}
