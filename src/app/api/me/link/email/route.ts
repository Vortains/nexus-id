import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { loadUser, serializeUser } from "@/server/services";
import { issueEmailVerificationToken } from "@/server/email-verification";
import { requireActor } from "@/server/session";
import { deriveTier } from "@/domain/entitlement";
import { badRequest, DomainError, notFound, problem } from "@/domain/errors";
import { identityOf, relationshipOf } from "@/server/services";

export const dynamic = "force-dynamic";

const Body = z.object({ email: z.string().email().max(120) }).strict();

/**
 * Step 1 of linking an email address to the SIGNED-IN account (V4, F-07):
 * validate the request and issue a single-use verification token bound to
 * this account. Delivery is SIMULATED (no real email is sent); the link
 * itself only happens in the verify step, after the token is consumed —
 * before V4 the address was linked immediately with no ownership proof.
 * An address already linked to a different account is rejected here (409)
 * and again at verification time.
 */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const { email } = await parseBody(req, Body);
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
    const ownEmail = before.providers.find((p) => p.type === "EMAIL");
    if (ownEmail) {
      throw badRequest("EMAIL_ALREADY_LINKED", "A different email address is already linked to your account. Unlink it before linking a new one.");
    }
    const issued = await issueEmailVerificationToken({
      email, purpose: "LINK", userId: actor.userId, actor: actor.role,
    });
    return ok({
      tokenIssued: true,
      alreadyLinked: false,
      simulated: true,
      expiresInSeconds: issued.expiresInSeconds,
      demoToken: issued.demoToken,
      message: "Verification link issued (delivery simulated). Open it within 15 minutes to complete the link; the link is single-use.",
    });
  } catch (err) {
    return problemResponse(err);
  }
}
