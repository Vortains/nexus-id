import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { audit, emitSyncEvents, identityOf, loadUser, relationshipOf, serializeUser, syncEntitlementRows } from "@/server/services";
import { requireActor } from "@/server/session";
import { deriveTier } from "@/domain/entitlement";
import { badRequest, notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({
  providerType: z.enum(["WHATSAPP", "EMAIL", "CBN_ID", "GUEST_DEVICE"]),
}).strict();

/**
 * Unlink one of the caller's OWN identity providers (V3).
 *
 * Invariants enforced server-side:
 *  - The guest device identity cannot be unlinked (it is the device anchor).
 *  - The LAST remaining sign-in method (WhatsApp or Email) cannot be
 *    unlinked — the account must always keep a way to sign in.
 *  - Unlinking CBN_ID also TERMINATES the CBN customer relationship, so the
 *    derived Tier 2 entitlements disappear everywhere at once (a dangling
 *    ACTIVE relationship must never keep a tier alive on its own).
 */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const { providerType } = await parseBody(req, Body);
    if (providerType === "GUEST_DEVICE") {
      throw badRequest("GUEST_DEVICE_UNLINKABLE", "The guest device identity anchors this device and cannot be unlinked.");
    }
    const before = await loadUser(actor.userId);
    if (!before) throw notFound("USER_NOT_FOUND", "User not found.");
    const provider = before.providers.find((p) => p.type === providerType);
    if (!provider) throw notFound("PROVIDER_NOT_LINKED", `No ${providerType} identity is linked to your account.`);
    if (providerType === "WHATSAPP" || providerType === "EMAIL") {
      const signInMethods = before.providers.filter((p) => p.type === "WHATSAPP" || p.type === "EMAIL");
      if (signInMethods.length <= 1) {
        throw badRequest("LAST_SIGNIN_METHOD",
          "This is your only sign-in method and cannot be unlinked. Link another method first so you can still access your account.");
      }
    }
    const tierBefore = deriveTier(identityOf(before), relationshipOf(before));
    await prisma.identityProvider.delete({ where: { id: provider.id } });
    if (providerType === "CBN_ID") {
      const rel = before.relationships[0];
      if (rel && rel.status !== "TERMINATED") {
        await prisma.customerRelationship.update({
          where: { id: rel.id },
          data: { status: "TERMINATED" },
        });
      }
    }
    if (providerType === "WHATSAPP" && before.phone === provider.externalId) {
      await prisma.user.update({ where: { id: actor.userId }, data: { phone: null } });
    }
    if (providerType === "EMAIL" && before.email === provider.externalId) {
      await prisma.user.update({ where: { id: actor.userId }, data: { email: null } });
    }
    await prisma.user.update({ where: { id: actor.userId }, data: { lastActivityAt: new Date() } });
    await syncEntitlementRows(actor.userId);
    await audit("ACCOUNT_UNLINKED", {
      userId: actor.userId, actor: actor.role,
      detail: `${providerType} identity unlinked by the account owner.${providerType === "CBN_ID" ? " The CBN customer relationship was terminated, so derived Tier 2 entitlements no longer apply." : ""}`,
    });
    const after = await loadUser(actor.userId);
    const tierAfter = after ? deriveTier(identityOf(after), relationshipOf(after)) : tierBefore;
    if (tierAfter !== tierBefore) {
      await audit("TIER_TRANSITION", { userId: actor.userId, detail: `Tier changed ${tierBefore} -> ${tierAfter} after ${providerType} unlink.` });
    }
    await emitSyncEvents({ userId: actor.userId, type: "PROFILE_LINKED", version: Date.now() % 100000, payload: { via: providerType, action: "UNLINK" } });
    return ok({ user: after ? serializeUser(after, false) : null, tier: tierAfter, unlinked: providerType });
  } catch (err) {
    return problemResponse(err);
  }
}
