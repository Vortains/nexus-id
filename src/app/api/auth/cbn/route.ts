import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse, withSessionCookie } from "@/server/http";
import { audit, createSession, loadUser, serializeUser } from "@/server/services";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({ cbnId: z.string().min(4).max(40) }).strict();

/**
 * Continue with CBN ID: only succeeds when a server-verified ACTIVE CBN
 * relationship exists for that customer id. The client cannot create one here.
 */
export async function POST(req: Request) {
  try {
    const { cbnId } = await parseBody(req, Body);
    const providerRow = await prisma.identityProvider.findUnique({
      where: { type_externalId: { type: "CBN_ID", externalId: cbnId } },
    });
    if (!providerRow) throw notFound("CBN_ID_NOT_FOUND", "No NEXUS-ID account is linked to this CBN ID. Link it from Account & Tiers first.");
    const rel = await prisma.customerRelationship.findFirst({ where: { userId: providerRow.userId, type: "CBN_FIBER" } });
    if (!rel || rel.status !== "ACTIVE" || !rel.verifiedByServer) {
      throw notFound("CBN_NOT_ACTIVE", "This CBN ID does not have a server-verified active subscription.");
    }
    const { session, token } = await createSession(providerRow.userId, "CBN_ID", req.headers.get("user-agent"));
    await audit("AUTH_CBN", { userId: providerRow.userId, detail: "Signed in with CBN ID (verified active subscription)." });
    const user = await loadUser(providerRow.userId);
    return withSessionCookie(ok({ user: user ? serializeUser(user, false) : null, sessionId: session.id }), token);
  } catch (err) {
    return problemResponse(err);
  }
}
