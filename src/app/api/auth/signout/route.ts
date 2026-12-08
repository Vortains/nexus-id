import { prisma } from "@/server/db";
import { clearSessionCookie, ok, problemResponse } from "@/server/http";
import { audit } from "@/server/services";
import { requireActor } from "@/server/session";

export const dynamic = "force-dynamic";

/**
 * Sign out (V2): revokes the caller's own current session server-side and
 * clears the cookie. A revoked session token can never be used again —
 * actor resolution rejects REVOKED sessions on every request.
 */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    await prisma.session.update({
      where: { id: actor.sessionId },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    await audit("AUTH_SIGNOUT", { userId: actor.userId, actor: actor.role, detail: "User signed out; current session revoked server-side." });
    await audit("SESSION_REVOKED", { userId: actor.userId, actor: actor.role, detail: "1 active session(s) revoked (sign-out)." });
    return clearSessionCookie(ok({ signedOut: true }));
  } catch (err) {
    return problemResponse(err);
  }
}
