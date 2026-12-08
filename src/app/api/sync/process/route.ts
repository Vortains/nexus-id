import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { processSyncEvent } from "@/server/services";
import { requireAdmin } from "@/server/session";

export const dynamic = "force-dynamic";

const Body = z.object({ eventId: z.string().min(1).optional() }).strict();

/** Process one event, or all currently-pending events when no eventId is given. V2 (F-08): operator action — authenticated ADMIN required. */
export async function POST(req: Request) {
  try {
    await requireAdmin(req, "PROCESS_SYNC");
    const body = await parseBody(req, Body).catch(() => ({} as { eventId?: string }));
    if (body.eventId) {
      const result = await processSyncEvent(body.eventId);
      return ok({ results: result ? [{ eventId: body.eventId, outcome: result.decision.outcome, event: result.event }] : [] });
    }
    const pending = await prisma.syncEvent.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 50 });
    const results = [];
    for (const ev of pending) {
      const r = await processSyncEvent(ev.id);
      if (r) results.push({ eventId: ev.id, targetService: ev.targetService, outcome: r.decision.outcome });
    }
    return ok({ results });
  } catch (err) {
    return problemResponse(err);
  }
}
