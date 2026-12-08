import { z } from "zod";
import { ok, parseBody, problemResponse } from "@/server/http";
import { requireAdmin } from "@/server/session";
import { getSimulationMode, setSimulationMode } from "@/server/simulator";

export const dynamic = "force-dynamic";

const Body = z.object({
  integrationId: z.enum(["WHATSAPP_OTP", "FIREBASE_AUTH", "CBN_VERIFICATION", "DICBN", "DRAMAHITS", "PASARGAMES"]),
  mode: z.enum(["NORMAL", "TIMEOUT", "UNAVAILABLE", "INVALID_RESPONSE"]),
}).strict();

/**
 * Set a simulated integration's fault mode (V2 Phase 3). Setting NORMAL
 * after a fault mode is the recovery action and is audited as such. This
 * only changes how the in-repo mock adapters behave — no real vendor exists
 * behind any of these integrations.
 */
export async function POST(req: Request) {
  try {
    const actor = await requireAdmin(req, "MANAGE_SIMULATOR");
    const { integrationId, mode } = await parseBody(req, Body);
    await setSimulationMode(integrationId, mode, actor.role);
    return ok({ integrationId, mode: await getSimulationMode(integrationId), simulated: true });
  } catch (err) {
    return problemResponse(err);
  }
}
