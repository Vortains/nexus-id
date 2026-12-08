import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { audit, loadUser, serializeUser } from "@/server/services";
import { requireActor } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

/**
 * Consumer profile (V3). The PATCH schema is a strict allowlist: only
 * `displayName` may change. Any attempt to submit tier, role, verification
 * flags, or CBN status is rejected by Zod strict mode (422) — those facts
 * are server-owned and can never be assigned from the client.
 */
const PatchBody = z.object({
  displayName: z.string().trim().min(2, "Display name must be at least 2 characters").max(80),
}).strict();

export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const user = await loadUser(actor.userId);
    if (!user) throw notFound("USER_NOT_FOUND", "User not found.");
    return ok({ user: serializeUser(user, false) });
  } catch (err) {
    return problemResponse(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const actor = await requireActor(req);
    const body = await parseBody(req, PatchBody);
    const before = await prisma.user.findUnique({ where: { id: actor.userId }, select: { displayName: true } });
    if (!before) throw notFound("USER_NOT_FOUND", "User not found.");
    await prisma.user.update({
      where: { id: actor.userId },
      data: { displayName: body.displayName, lastActivityAt: new Date() },
    });
    await audit("PROFILE_UPDATED", {
      userId: actor.userId, actor: actor.role, status: "INFO",
      detail: `Profile display name changed from "${before.displayName}" to "${body.displayName}" by the account owner.`,
    });
    const user = await loadUser(actor.userId);
    return ok({ user: user ? serializeUser(user, false) : null });
  } catch (err) {
    return problemResponse(err);
  }
}
