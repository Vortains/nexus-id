import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { requireAdmin } from "@/server/session";

export const dynamic = "force-dynamic";

/** Sync/DLQ operator view (V2, F-03): authenticated ADMIN session required. */
export async function GET(req: Request) {
  try {
    await requireAdmin(req, "VIEW_ADMIN_DATA");
    const [events, services] = await Promise.all([
      prisma.syncEvent.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
      prisma.downstreamService.findMany({ orderBy: { id: "asc" } }),
    ]);
    const counts = {
      pending: events.filter((e) => e.status === "PENDING" || e.status === "PROCESSING").length,
      processed: await prisma.syncEvent.count({ where: { status: "PROCESSED" } }),
      failed: await prisma.syncEvent.count({ where: { status: "FAILED" } }),
      deadLetter: await prisma.syncEvent.count({ where: { status: "DEAD_LETTER" } }),
      totalAttempts: events.reduce((sum, e) => sum + e.attempts, 0),
    };
    const total = await prisma.syncEvent.count();
    const health = {
      ssotStatus: "HEALTHY",
      successRate: total === 0 ? 100 : Math.round((counts.processed / total) * 1000) / 10,
      ...counts,
      total,
    };
    return ok({
      health,
      services,
      events: events.map((e) => ({ ...e, payload: safeParse(e.payload) })),
      dlq: events.filter((e) => e.status === "DEAD_LETTER").map((e) => ({ ...e, payload: safeParse(e.payload) })),
    });
  } catch (err) {
    return problemResponse(err);
  }
}

function safeParse(s: string): unknown {
  try { return JSON.parse(s); } catch { return {}; }
}
