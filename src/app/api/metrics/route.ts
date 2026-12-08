import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { metricsSnapshot } from "@/server/metrics";
import { requireAdmin } from "@/server/session";

export const dynamic = "force-dynamic";

/**
 * Operational metrics (V5, Phase 4), JSON format. Combines the
 * in-process request/latency/error counters (src/server/metrics.ts)
 * with live database-derived operational state: session counts, sync
 * queue pending/retry/DLQ, and downstream service status. Admin-only
 * (F-03 posture: operational detail is admin data). No credential or
 * PII values exist in any field by construction.
 */
export async function GET(req: Request) {
  try {
    await requireAdmin(req, "VIEW_ADMIN_DATA");
    const now = new Date();
    const [sessionsActive, sessionsExpired, sessionsRevoked, syncPending, syncRetry, syncDlq, syncProcessed, downstream] =
      await Promise.all([
        prisma.session.count({ where: { status: "ACTIVE", expiresAt: { gt: now } } }),
        prisma.session.count({ where: { status: "EXPIRED" } }),
        prisma.session.count({ where: { status: "REVOKED" } }),
        prisma.syncEvent.count({ where: { status: { in: ["PENDING", "PROCESSING"] } } }),
        prisma.syncEvent.count({ where: { status: "PENDING", attempts: { gt: 0 } } }),
        prisma.syncEvent.count({ where: { status: "DEAD_LETTER" } }),
        prisma.syncEvent.count({ where: { status: "PROCESSED" } }),
        prisma.downstreamService.findMany({ select: { id: true, label: true, available: true } }),
      ]);
    return ok({
      service: "nexus-id-app",
      process: {
        uptimeSeconds: Math.round(process.uptime()),
        memoryMb: Math.round(process.memoryUsage().rss / 1048576),
        node: process.version,
      },
      http: metricsSnapshot(),
      database: { provider: "sqlite (demo) — see ADR-0011 for the PostgreSQL boundary", status: "ok" },
      sessions: { active: sessionsActive, expired: sessionsExpired, revoked: sessionsRevoked },
      syncQueue: { pending: syncPending, retrying: syncRetry, deadLetter: syncDlq, processed: syncProcessed },
      downstreamServices: downstream,
      timestamp: now.toISOString(),
    });
  } catch (err) {
    return problemResponse(err);
  }
}
