import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse, withSessionCookie } from "@/server/http";
import { getOtpProvider } from "@/server/auth";
import { audit, createSession, emitSyncEvents, loadUser, serializeUser, syncEntitlementRows } from "@/server/services";
import { simulateCall } from "@/server/simulator";
import { normalizePhone } from "@/domain/otp";
import { badRequest, unauthorized } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({
  phone: z.string().min(9).max(20),
  code: z.string().regex(/^\d{6}$/, "OTP code must be 6 digits"),
  displayName: z.string().min(2).max(80).optional(),
}).strict();

export async function POST(req: Request) {
  try {
    const body = await parseBody(req, Body);
    const phone = normalizePhone(body.phone);
    if (!phone) throw badRequest("INVALID_PHONE", "Enter a valid Indonesian phone number.");
    const provider = getOtpProvider();
    const verified = await provider.verifyOtp(phone, body.code);
    if (!verified.ok) {
      await audit("AUTH_OTP_FAILED", { status: "FAILURE", detail: `OTP verification failed: ${verified.error}.` });
      const messages: Record<string, string> = {
        INVALID_CODE: "The code you entered is incorrect.",
        EXPIRED: "This code has expired. Request a new code.",
        TOO_MANY_ATTEMPTS: "Too many incorrect attempts. Request a new code.",
        NO_CHALLENGE: "No active OTP challenge for this number. Request a code first.",
      };
      throw unauthorized("OTP_" + verified.error, messages[verified.error]);
    }

    // Sequence steps 3-5 (mock adapter): custom token ref -> ID token ref -> session.
    const tokens = await provider.createSessionTokens(verified.providerUserRef);

    let providerRow = await prisma.identityProvider.findUnique({
      where: { type_externalId: { type: "WHATSAPP", externalId: phone } },
    });
    let userId: string;
    let created = false;
    if (providerRow) {
      userId = providerRow.userId;
      await prisma.identityProvider.update({ where: { id: providerRow.id }, data: { verified: true } });
    } else {
      const user = await prisma.user.create({
        data: {
          displayName: body.displayName ?? "WhatsApp User",
          phone, identityStatus: "VERIFIED",
        },
      });
      providerRow = await prisma.identityProvider.create({
        data: { userId: user.id, type: "WHATSAPP", externalId: phone, verified: true },
      });
      userId = user.id;
      created = true;
      for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
        await prisma.consentRecord.create({ data: { userId, purpose, status: "NOT_SET", version: 1 } });
      }
      await audit("ACCOUNT_CREATED", { userId, detail: "Tier 1 public account created via WhatsApp registration." });
      await audit("TIER_TRANSITION", { userId, detail: "Tier changed 0 -> 1 after WhatsApp verification." });
    }
    await prisma.user.update({ where: { id: userId }, data: { lastActivityAt: new Date(), identityStatus: "VERIFIED" } });
    await syncEntitlementRows(userId);
    const { session, token } = await createSession(userId, "WHATSAPP_OTP", req.headers.get("user-agent"));
    await prisma.session.update({
      where: { id: session.id },
      data: { customTokenRef: tokens.customTokenRef, idTokenRef: tokens.idTokenRef },
    });
    // Firebase adapter step, through the Integration Simulator (V2): the
    // adapter is simulated, so an injected fault degrades the token-exchange
    // step to labeled demo references instead of failing the sign-in — the
    // degradation is reported in the response and the audit trail, never hidden.
    const firebaseSim = await simulateCall({
      integrationId: "FIREBASE_AUTH",
      operation: "EXCHANGE_CUSTOM_TOKEN",
      requestSummary: "Exchange the mock custom token for an ID token (simulated Firebase adapter).",
    });
    await audit("AUTH_OTP_VERIFIED", { userId, detail: `WhatsApp OTP verified; custom token exchanged for ID token; application session created.${firebaseSim.outcome !== "SUCCESS" ? ` Firebase adapter simulation outcome: ${firebaseSim.outcome} — demo token references used.` : ""}` });
    if (created) await emitSyncEvents({ userId, type: "PROFILE_LINKED", version: 1, payload: { via: "WHATSAPP" } });
    const user = await loadUser(userId);
    return withSessionCookie(ok({
      user: user ? serializeUser(user, false) : null,
      sessionId: session.id,
      firebaseSimulation: firebaseSim.outcome,
      sequence: {
        customTokenRef: tokens.customTokenRef,
        idTokenRef: tokens.idTokenRef,
        note: "Custom Token and ID Token are separate artifacts. The mock adapter returns demo references, not real tokens.",
      },
    }), token);
  } catch (err) {
    return problemResponse(err);
  }
}
