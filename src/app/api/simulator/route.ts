import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { requireAdmin } from "@/server/session";
import { INTEGRATION_LABELS } from "@/server/simulator";
import { SIMULATED_INTEGRATIONS } from "@/domain/types";

export const dynamic = "force-dynamic";

/**
 * Integration Simulator state (V2 Phase 3): the six simulated integrations,
 * their current failure-injection modes, downstream availability, and the
 * recent simulation call log for request/response inspection. Admin-only —
 * the simulator is an operator control surface.
 */
export async function GET(req: Request) {
  try {
    await requireAdmin(req, "MANAGE_SIMULATOR");
    const [configs, calls, services] = await Promise.all([
      prisma.integrationConfig.findMany(),
      prisma.simulationCallLog.findMany({ orderBy: { createdAt: "desc" }, take: 60 }),
      prisma.downstreamService.findMany({ orderBy: { id: "asc" } }),
    ]);
    const byId = new Map(configs.map((c) => [c.id, c]));
    const integrations = SIMULATED_INTEGRATIONS.map((id) => {
      const cfg = byId.get(id);
      const lastCall = calls.find((c) => c.integrationId === id) ?? null;
      return {
        id,
        label: INTEGRATION_LABELS[id],
        mode: cfg?.mode ?? "NORMAL",
        updatedAt: cfg?.updatedAt ?? null,
        lastOutcome: lastCall?.outcome ?? null,
        lastCallAt: lastCall?.createdAt ?? null,
      };
    });
    return ok({ integrations, calls, services, simulated: true });
  } catch (err) {
    return problemResponse(err);
  }
}
