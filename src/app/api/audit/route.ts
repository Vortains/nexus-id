import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { loadUser, serializeUser } from "@/server/services";
import { requireAdmin } from "@/server/session";

export const dynamic = "force-dynamic";

/**
 * Audit log with filters: type, userId, status, date (YYYY-MM-DD, local day),
 * and free-text `q` over event type/detail (V2). Details never contain OTP
 * codes or raw PII. V2 (F-03): requires an authenticated ADMIN session.
 */
export async function GET(req: Request) {
  try {
    await requireAdmin(req, "VIEW_ADMIN_DATA");
    const params = new URL(req.url).searchParams;
    const type = params.get("type");
    const userId = params.get("userId");
    const status = params.get("status");
    const date = params.get("date");
    const q = params.get("q");
    const where: Record<string, unknown> = {};
    if (type) where.eventType = type;
    if (userId) where.userId = userId;
    if (status) where.status = status;
    if (q) where.OR = [{ detail: { contains: q } }, { eventType: { contains: q.toUpperCase().replace(/ /g, "_") } }];
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const start = new Date(`${date}T00:00:00`);
      const end = new Date(`${date}T23:59:59.999`);
      where.createdAt = { gte: start, lte: end };
    }
    const logs = await prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: 200 });
    const names = new Map<string, string>();
    const rows = [];
    for (const log of logs) {
      let userDisplayName: string | null = null;
      if (log.userId) {
        if (!names.has(log.userId)) {
          const u = await loadUser(log.userId);
          names.set(log.userId, u ? serializeUser(u).displayName : "Unknown");
        }
        userDisplayName = names.get(log.userId) ?? null;
      }
      rows.push({ ...log, userDisplayName });
    }
    const types = await prisma.auditLog.findMany({ distinct: ["eventType"], select: { eventType: true } });
    return ok({ logs: rows, eventTypes: types.map((t) => t.eventType).sort() });
  } catch (err) {
    return problemResponse(err);
  }
}
