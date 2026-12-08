import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { applyConsentChange, processSyncEvent, sessionStaleness } from "@/server/services";
import { requireOwnerOrAdmin } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({
  userId: z.string().min(1),
  purpose: z.enum(["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"]),
  processImmediately: z.boolean().optional(),
}).strict();

/**
 * Revocation is an explicit backend operation, distinct from a generic update:
 * it writes the central record, appends immutable history, emits outbox sync
 * events, and (optionally, for the demo) processes them immediately so the
 * downstream state change is visible.
 */
export async function POST(req: Request) {
  try {
    const body = await parseBody(req, Body);
    // V2 (F-02): revocation is owner-or-admin only, verified server-side.
    const actor = await requireOwnerOrAdmin(req, body.userId);
    const user = await prisma.user.findUnique({ where: { id: body.userId } });
    if (!user) throw notFound("USER_NOT_FOUND", "User not found.");
    const result = await applyConsentChange({
      userId: body.userId, purpose: body.purpose, action: "REVOKE", actor: actor.role,
    });
    let processed: unknown[] = [];
    if (body.processImmediately && result.changed) {
      const pending = await prisma.syncEvent.findMany({
        where: { userId: body.userId, status: "PENDING", type: "CONSENT_REVOKED" },
        orderBy: { createdAt: "asc" },
      });
      for (const ev of pending) {
        const r = await processSyncEvent(ev.id);
        if (r) processed.push({ eventId: ev.id, targetService: ev.targetService, outcome: r.decision.outcome });
      }
    }
    const staleness = await sessionStaleness(body.userId);
    return ok({
      changed: result.changed,
      status: result.record.status,
      version: result.record.version,
      eventsCreated: "eventsCreated" in result ? result.eventsCreated : 0,
      processed,
      sessionStale: staleness.stale,
      note: "Central consent record is the source of truth. Existing session claims are snapshots and are now stale until revalidated.",
    });
  } catch (err) {
    return problemResponse(err);
  }
}
