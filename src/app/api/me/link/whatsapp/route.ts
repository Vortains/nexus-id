import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { getOtpProvider } from "@/server/auth";
import { audit, emitSyncEvents, identityOf, loadUser, relationshipOf, serializeUser, syncEntitlementRows } from "@/server/services";
import { requireActor } from "@/server/session";
import { deriveTier } from "@/domain/entitlement";
import { normalizePhone } from "@/domain/otp";
import { badRequest, DomainError, notFound, problem, unauthorized } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({
  phone: z.string().min(9).max(20),
  code: z.string().regex(/^\d{6}$/, "OTP code must be 6 digits"),
}).strict();

/**
 * Link a WhatsApp number to the SIGNED-IN account (V3). The OTP challenge
 * is requested through the existing POST /api/auth/otp/request; this route
 * verifies the code and attaches the provider to the actor's account —
 * unlike /api/auth/otp/verify, it never switches identity. A number already
 * linked to a DIFFERENT account is rejected (duplicate identity linking
 * prevention); the other account is never merged or taken over.
 */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const body = await parseBody(req, Body);
    const phone = normalizePhone(body.phone);
    if (!phone) throw badRequest("INVALID_PHONE", "Enter a valid Indonesian phone number.");
    const existing = await prisma.identityProvider.findUnique({
      where: { type_externalId: { type: "WHATSAPP", externalId: phone } },
    });
    if (existing && existing.userId !== actor.userId) {
      throw new DomainError(problem(409, "PROVIDER_ALREADY_LINKED", "Identity Already Linked",
        "This WhatsApp number is already linked to another NEXUS-ID account. An identity can only be linked to one account."));
    }
    const provider = getOtpProvider();
    const verified = await provider.verifyOtp(phone, body.code);
    if (!verified.ok) {
      await audit("AUTH_OTP_FAILED", { userId: actor.userId, status: "FAILURE", detail: `WhatsApp link verification failed: ${verified.error}.` });
      throw unauthorized("OTP_" + verified.error, "The code could not be verified. Request a new code and try again.");
    }
    const before = await loadUser(actor.userId);
    if (!before) throw notFound("USER_NOT_FOUND", "User not found.");
    const tierBefore = deriveTier(identityOf(before), relationshipOf(before));
    if (existing) {
      await prisma.identityProvider.update({ where: { id: existing.id }, data: { verified: true } });
    } else {
      await prisma.identityProvider.create({
        data: { userId: actor.userId, type: "WHATSAPP", externalId: phone, verified: true },
      });
    }
    await prisma.user.update({
      where: { id: actor.userId },
      data: { phone, identityStatus: "VERIFIED", lastActivityAt: new Date() },
    });
    await syncEntitlementRows(actor.userId);
    await audit("ACCOUNT_LINKED", { userId: actor.userId, actor: actor.role, detail: "WhatsApp number linked to the account after OTP verification (simulated provider)." });
    const after = await loadUser(actor.userId);
    const tierAfter = after ? deriveTier(identityOf(after), relationshipOf(after)) : tierBefore;
    if (tierAfter !== tierBefore) {
      await audit("TIER_TRANSITION", { userId: actor.userId, detail: `Tier changed ${tierBefore} -> ${tierAfter} after WhatsApp linking.` });
    }
    await emitSyncEvents({ userId: actor.userId, type: "PROFILE_LINKED", version: Date.now() % 100000, payload: { via: "WHATSAPP", action: "LINK" } });
    return ok({ user: after ? serializeUser(after, false) : null, tier: tierAfter, alreadyLinked: Boolean(existing) });
  } catch (err) {
    return problemResponse(err);
  }
}
