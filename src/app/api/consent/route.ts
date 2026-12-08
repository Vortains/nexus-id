import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { applyConsentChange, sessionStaleness } from "@/server/services";
import { requireOwnerOrAdmin } from "@/server/session";
import { isEssential } from "@/domain/consent";
import { CONSENT_PURPOSES } from "@/domain/types";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

const PURPOSES_META: Record<string, { purpose: string; description: string }> = {
  SSO_AUTHENTICATION: { purpose: "SSO Authentication", description: "Use one NEXUS-ID identity to sign in across DramaHits, PasarGames.id, and diCBN. Essential for the account to function." },
  PROFILE_LINKING: { purpose: "Profile Linking", description: "Link watchlists, game UIDs, and preferences across ecosystem services under one profile. Optional." },
  MARKETING_COMMUNICATION: { purpose: "Marketing Communication", description: "Receive offers and campaign messages from ecosystem services. Optional and never required for transactions." },
};

export async function GET(req: Request) {
  try {
    const userId = new URL(req.url).searchParams.get("userId");
    if (!userId) throw notFound("USER_REQUIRED", "userId query parameter is required.");
    // V2 (F-02): consent records are readable only by the owner or an ADMIN.
    await requireOwnerOrAdmin(req, userId);
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw notFound("USER_NOT_FOUND", "User not found.");
    const records = await prisma.consentRecord.findMany({ where: { userId } });
    const history = await prisma.consentHistory.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 30 });
    const staleness = await sessionStaleness(userId);
    const consents = CONSENT_PURPOSES.map((purpose) => {
      const rec = records.find((r) => r.purpose === purpose);
      return {
        purpose,
        title: PURPOSES_META[purpose].purpose,
        description: PURPOSES_META[purpose].description,
        essential: isEssential(purpose),
        status: rec?.status ?? "NOT_SET",
        version: rec?.version ?? 1,
        updatedAt: rec?.updatedAt ?? null,
        history: history.filter((h) => h.purpose === purpose),
      };
    });
    return ok({
      userId,
      consents,
      history,
      sessionClaims: staleness.session
        ? { sessionId: staleness.session.id, snapshot: staleness.snapshot, central: staleness.central, stale: staleness.stale }
        : null,
    });
  } catch (err) {
    return problemResponse(err);
  }
}

const UpdateBody = z.object({
  userId: z.string().min(1),
  purpose: z.enum(["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"]),
  granted: z.boolean(),
}).strict();

export async function POST(req: Request) {
  try {
    const body = await parseBody(req, UpdateBody);
    // V2 (F-02): object-level authorization — the authenticated actor must
    // own the target account or be an ADMIN. Cross-account attempts get 403.
    const actor = await requireOwnerOrAdmin(req, body.userId);
    const user = await prisma.user.findUnique({ where: { id: body.userId } });
    if (!user) throw notFound("USER_NOT_FOUND", "User not found.");
    const result = await applyConsentChange({
      userId: body.userId, purpose: body.purpose,
      action: body.granted ? "GRANT" : "REVOKE", actor: actor.role,
    });
    const staleness = await sessionStaleness(body.userId);
    return ok({
      changed: result.changed,
      status: result.record.status,
      version: result.record.version,
      eventsCreated: "eventsCreated" in result ? result.eventsCreated : 0,
      sessionStale: staleness.stale,
    });
  } catch (err) {
    return problemResponse(err);
  }
}
