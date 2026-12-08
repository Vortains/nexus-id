import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse, withSessionCookie } from "@/server/http";
import { audit, createSession, loadUser, serializeUser, syncEntitlementRows } from "@/server/services";
import { consumeEmailVerificationToken } from "@/server/email-verification";

export const dynamic = "force-dynamic";

const Body = z.object({
  email: z.string().email().max(120),
  token: z.string().min(16).max(256),
  displayName: z.string().min(2).max(80).optional(),
}).strict();

/**
 * Step 2 of email sign-in (V4, F-07): verify mailbox ownership by consuming
 * the single-use token, THEN create/load the account and issue a session.
 * Before V4 this endpoint did not exist — the address alone was treated as
 * proof, which was finding F-07. A replayed, expired, or wrong token is
 * rejected before any account or session state is touched.
 */
export async function POST(req: Request) {
  try {
    const body = await parseBody(req, Body);
    await consumeEmailVerificationToken({ email: body.email, purpose: "SIGNIN", token: body.token });

    let providerRow = await prisma.identityProvider.findUnique({
      where: { type_externalId: { type: "EMAIL", externalId: body.email } },
    });
    let userId: string;
    if (providerRow) {
      userId = providerRow.userId;
      if (!providerRow.verified) {
        // The mailbox proof now exists; record the provider as verified.
        await prisma.identityProvider.update({ where: { id: providerRow.id }, data: { verified: true } });
      }
    } else {
      const user = await prisma.user.create({
        data: { displayName: body.displayName ?? body.email.split("@")[0], email: body.email, identityStatus: "REGISTERED" },
      });
      providerRow = await prisma.identityProvider.create({
        data: { userId: user.id, type: "EMAIL", externalId: body.email, verified: true },
      });
      userId = user.id;
      for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
        await prisma.consentRecord.create({ data: { userId, purpose, status: "NOT_SET", version: 1 } });
      }
      await audit("ACCOUNT_CREATED", { userId, detail: "Tier 1 public account created via email registration after single-use token verification (delivery simulated)." });
    }
    await prisma.user.update({ where: { id: userId }, data: { lastActivityAt: new Date() } });
    await syncEntitlementRows(userId);
    const { session, token } = await createSession(userId, "EMAIL", req.headers.get("user-agent"));
    await audit("AUTH_EMAIL", { userId, detail: "Email sign-in completed after single-use verification token was consumed (delivery simulated)." });
    const user = await loadUser(userId);
    return withSessionCookie(ok({ user: user ? serializeUser(user, false) : null, sessionId: session.id, simulated: true }), token);
  } catch (err) {
    return problemResponse(err);
  }
}
