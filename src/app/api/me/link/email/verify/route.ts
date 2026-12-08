import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { audit, emitSyncEvents, identityOf, loadUser, relationshipOf, serializeUser, syncEntitlementRows } from "@/server/services";
import { consumeEmailVerificationToken } from "@/server/email-verification";
import { requireActor } from "@/server/session";
import { deriveTier } from "@/domain/entitlement";
import { DomainError, notFound, problem } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({
  email: z.string().email().max(120),
  token: z.string().min(16).max(256),
}).strict();

/**
 * Step 2 of email linking (V4, F-07): consume the single-use token bound to
 * THIS account, then record the link as verified. The duplicate check runs
 * again here — the address may have been claimed by another account after
 * the token was issued. Only after both checks does any state change.
 */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const { email, token } = await parseBody(req, Body);
    await consumeEmailVerificationToken({ email, purpose: "LINK", token, userId: actor.userId });

    const existing = await prisma.identityProvider.findUnique({
      where: { type_externalId: { type: "EMAIL", externalId: email } },
    });
    if (existing && existing.userId !== actor.userId) {
      throw new DomainError(problem(409, "PROVIDER_ALREADY_LINKED", "Identity Already Linked",
        "This email address is already linked to another NEXUS-ID account. An identity can only be linked to one account."));
    }
    const before = await loadUser(actor.userId);
    if (!before) throw notFound("USER_NOT_FOUND", "User not found.");
    if (existing) {
      return ok({ user: serializeUser(before, false), tier: deriveTier(identityOf(before), relationshipOf(before)), alreadyLinked: true, simulated: true });
    }
    const tierBefore = deriveTier(identityOf(before), relationshipOf(before));
    await prisma.identityProvider.create({
      data: { userId: actor.userId, type: "EMAIL", externalId: email, verified: true },
    });
    await prisma.user.update({
      where: { id: actor.userId },
      data: {
        email,
        identityStatus: before.identityStatus === "ANONYMOUS" ? "REGISTERED" : before.identityStatus,
        lastActivityAt: new Date(),
      },
    });
    await syncEntitlementRows(actor.userId);
    await audit("ACCOUNT_LINKED", { userId: actor.userId, actor: actor.role, detail: "Email address linked after single-use verification token was consumed (delivery simulated)." });
    const after = await loadUser(actor.userId);
    const tierAfter = after ? deriveTier(identityOf(after), relationshipOf(after)) : tierBefore;
    if (tierAfter !== tierBefore) {
      await audit("TIER_TRANSITION", { userId: actor.userId, detail: `Tier changed ${tierBefore} -> ${tierAfter} after verified email linking.` });
    }
    await emitSyncEvents({ userId: actor.userId, type: "PROFILE_LINKED", version: Date.now() % 100000, payload: { via: "EMAIL", action: "LINK" } });
    return ok({ user: after ? serializeUser(after, false) : null, tier: tierAfter, alreadyLinked: false, simulated: true });
  } catch (err) {
    return problemResponse(err);
  }
}
