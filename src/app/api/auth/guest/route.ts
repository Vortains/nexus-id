import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse, withSessionCookie } from "@/server/http";
import { audit, createSession, loadUser, serializeUser } from "@/server/services";
import { guestDeviceId } from "@/domain/masking";

export const dynamic = "force-dynamic";

const Body = z.object({ deviceSeed: z.string().min(4).max(128) }).strict();

export async function POST(req: Request) {
  try {
    const { deviceSeed } = await parseBody(req, Body);
    const deviceId = guestDeviceId(deviceSeed);
    let provider = await prisma.identityProvider.findUnique({
      where: { type_externalId: { type: "GUEST_DEVICE", externalId: deviceId } },
    });
    let userId: string;
    if (provider) {
      userId = provider.userId;
    } else {
      const user = await prisma.user.create({
        data: { displayName: "Guest User", identityStatus: "ANONYMOUS" },
      });
      provider = await prisma.identityProvider.create({
        data: { userId: user.id, type: "GUEST_DEVICE", externalId: deviceId, verified: false },
      });
      userId = user.id;
      await prisma.serviceEntitlement.create({
        data: { userId, code: "BASIC_BROWSING", label: "Basic access to ecosystem services", service: "ECOSYSTEM", grantedBy: "GUEST_ACCESS" },
      });
      await audit("ACCOUNT_CREATED", { userId, detail: "Guest account created with pseudonymous device identifier." });
    }
    const { session, token } = await createSession(userId, "GUEST", req.headers.get("user-agent"));
    await audit("AUTH_GUEST", { userId, detail: "Guest session started (Tier 0)." });
    const user = await loadUser(userId);
    return withSessionCookie(ok({ user: user ? serializeUser(user, false) : null, sessionId: session.id, tier: 0 }), token);
  } catch (err) {
    return problemResponse(err);
  }
}
