import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { serializeUser, userInclude } from "@/server/services";
import { requireAdmin } from "@/server/session";

export const dynamic = "force-dynamic";

/**
 * Admin account list (V2, F-03): requires an authenticated ADMIN session —
 * the V1 version was unauthenticated. Phone and email are masked server-side.
 */
export async function GET(req: Request) {
  try {
    await requireAdmin(req, "VIEW_ADMIN_DATA");
    const users = await prisma.user.findMany({ include: userInclude, orderBy: { createdAt: "asc" } });
    return ok({ users: users.map((u) => serializeUser(u, true)) });
  } catch (err) {
    return problemResponse(err);
  }
}
