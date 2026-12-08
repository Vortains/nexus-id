import { z } from "zod";
import { ok, parseBody, problemResponse } from "@/server/http";
import { performCbnLink, serializeUser } from "@/server/services";
import { requireAdmin } from "@/server/session";

export const dynamic = "force-dynamic";

const Body = z.object({ cbnId: z.string().min(4).max(40) }).strict();

/**
 * Admin-console CBN linking. The verification itself lives in
 * `performCbnLink` (src/server/services.ts), shared with the consumer
 * portal's self-service flow since V3 — the simulated server-side check,
 * duplicate protection, and fail-closed simulator behavior are identical.
 * This route only adds the ADMIN authorization gate (F-01/F-03).
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdmin(req, "LINK_CBN");
    const { cbnId } = await parseBody(req, Body);
    const result = await performCbnLink({ userId: params.id, cbnId, actor: "ADMIN" });
    return ok({ user: serializeUser(result.user), verification: result.verification, tier: result.tier });
  } catch (err) {
    return problemResponse(err);
  }
}
