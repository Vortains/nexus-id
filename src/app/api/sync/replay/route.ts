import { z } from "zod";
import { ok, parseBody, problemResponse } from "@/server/http";
import { processSyncEvent, replaySyncEvent } from "@/server/services";
import { requireAdmin } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({ eventId: z.string().min(1), processAfterReplay: z.boolean().optional() }).strict();

/** DLQ replay is an administrator action (V2: authenticated ADMIN session). */
export async function POST(req: Request) {
  try {
    await requireAdmin(req, "REPLAY_DLQ");
    const { eventId, processAfterReplay } = await parseBody(req, Body);
    const replayed = await replaySyncEvent(eventId);
    if (!replayed) throw notFound("EVENT_NOT_FOUND", "Sync event not found.");
    let processResult: unknown = null;
    if (processAfterReplay) {
      const r = await processSyncEvent(eventId);
      processResult = r ? { outcome: r.decision.outcome, status: r.event.status } : null;
    }
    return ok({ event: replayed, processResult });
  } catch (err) {
    return problemResponse(err);
  }
}
