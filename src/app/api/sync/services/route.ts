import { z } from "zod";
import { prisma } from "@/server/db";
import { ok, parseBody, problemResponse } from "@/server/http";
import { audit } from "@/server/services";
import { requireAdmin } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({
  serviceId: z.enum(["DRAMAHITS", "PASARGAMES", "DICBN_MARKETING", "DICBN_TRANSACTIONS"]),
  available: z.boolean(),
}).strict();

/** Toggle downstream service availability (Scenario B/C/D simulation control). */
export async function POST(req: Request) {
  try {
    await requireAdmin(req, "TOGGLE_SERVICE");
    const { serviceId, available } = await parseBody(req, Body);
    const service = await prisma.downstreamService.findUnique({ where: { id: serviceId } });
    if (!service) throw notFound("SERVICE_NOT_FOUND", "Downstream service not found.");
    const updated = await prisma.downstreamService.update({ where: { id: serviceId }, data: { available } });
    await audit("SERVICE_TOGGLED", {
      actor: "ADMIN", status: "INFO",
      detail: `${service.label} marked ${available ? "AVAILABLE" : "UNAVAILABLE"} (simulation control).`,
    });
    return ok({ service: updated });
  } catch (err) {
    return problemResponse(err);
  }
}
