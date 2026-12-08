import { z } from "zod";
import { ok, parseBody, problemResponse } from "@/server/http";
import { performCbnLink, serializeUser } from "@/server/services";
import { requireActor } from "@/server/session";

export const dynamic = "force-dynamic";

const Body = z.object({ cbnId: z.string().min(4).max(40) }).strict();

/**
 * Consumer self-service CBN linking (V3). The actor is the session owner
 * and the target account is ALWAYS the actor's own — there is no userId in
 * the request. Verification is the shared server-side `performCbnLink`
 * (simulated CBN core through the Integration Simulator, fail closed), the
 * same implementation the admin console uses.
 */
export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const { cbnId } = await parseBody(req, Body);
    const result = await performCbnLink({ userId: actor.userId, cbnId, actor: actor.role });
    return ok({ user: serializeUser(result.user, false), verification: result.verification, tier: result.tier });
  } catch (err) {
    return problemResponse(err);
  }
}
