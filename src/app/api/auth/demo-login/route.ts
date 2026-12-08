import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse, withSessionCookie } from "@/server/http";
import { audit, createSession, loadUser, serializeUser } from "@/server/services";
import { DomainError, notFound, problem } from "@/domain/errors";
import { demoSurfacesEnabled } from "@/server/demo";

export const dynamic = "force-dynamic";

const Body = z.object({ userId: z.string().min(1) }).strict();

/**
 * DEMO ONLY sign-in for the account switcher (V2). Issues a genuine
 * server-side session for a seeded account (authMethod DEMO_SWITCHER) so the
 * presenter can exercise owner and admin paths with real authorization —
 * replacing the V1 self-asserted role header (F-01). Disabled unless
 * NEXUS_DEMO_MODE=true, and every use is audited. This is a demo
 * convenience, NOT an authentication mechanism: in production this endpoint
 * must not exist.
 */
export async function POST(req: Request) {
  try {
    if (!demoSurfacesEnabled()) {
      throw new DomainError(problem(404, "DEMO_MODE_OFF", "Not Found", "The demo account switcher is only available in demo mode."));
    }
    const { userId } = await parseBody(req, Body);
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) throw notFound("USER_NOT_FOUND", "User not found.");
    const { session, token } = await createSession(userId, "DEMO_SWITCHER", req.headers.get("user-agent"));
    await audit("AUTH_DEMO_LOGIN", {
      userId, actor: target.role === "ADMIN" ? "ADMIN" : "USER", status: "INFO",
      detail: `Demo account switcher signed in as ${target.displayName} (role ${target.role}). DEMO ONLY mechanism; a real server session was issued.`,
    });
    const user = await loadUser(userId);
    return withSessionCookie(ok({
      user: user ? serializeUser(user, false) : null,
      sessionId: session.id,
      demoOnly: true,
    }), token);
  } catch (err) {
    return problemResponse(err);
  }
}
