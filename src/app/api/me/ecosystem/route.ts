import { ok, problemResponse } from "@/server/http";
import { buildEcosystemView, loadUser } from "@/server/services";
import { requireActor } from "@/server/session";
import { notFound } from "@/domain/errors";

export const dynamic = "force-dynamic";

/**
 * Ecosystem view for the signed-in consumer (V3). One payload drives the
 * diCBN, DramaHits, and PasarGames.id experiences; every membership fact
 * in it is derived centrally at read time from the actor's identity +
 * customer relationship (see buildEcosystemView). No service keeps its own
 * membership state, so all three views agree — including immediately after
 * a CBN suspension removes Tier 2.
 */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const user = await loadUser(actor.userId);
    if (!user) throw notFound("USER_NOT_FOUND", "User not found.");
    return ok(await buildEcosystemView(user));
  } catch (err) {
    return problemResponse(err);
  }
}
