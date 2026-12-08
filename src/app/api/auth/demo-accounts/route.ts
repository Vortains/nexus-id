import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { serializeUser, userInclude } from "@/server/services";
import { DomainError, problem } from "@/domain/errors";
import { demoSurfacesEnabled } from "@/server/demo";

export const dynamic = "force-dynamic";

/**
 * DEMO ONLY account switcher directory (V2). Lists the seeded demo accounts
 * the presenter may sign in as. Exists only while NEXUS_DEMO_MODE=true.
 * Signing in still goes through POST /api/auth/demo-login, which issues a
 * REAL server-side session for the chosen account — the switcher never
 * asserts a role; the role comes from the account record.
 */
export async function GET() {
  try {
    if (!demoSurfacesEnabled()) {
      throw new DomainError(problem(404, "DEMO_MODE_OFF", "Not Found", "The demo account switcher is only available in demo mode."));
    }
    const users = await prisma.user.findMany({ include: userInclude, orderBy: { createdAt: "asc" } });
    return ok({
      demoMode: true,
      accounts: users.map((u) => {
        const s = serializeUser(u, true);
        return { id: s.id, displayName: s.displayName, role: s.role, tier: s.tier, identityStatus: s.identityStatus };
      }),
    });
  } catch (err) {
    return problemResponse(err);
  }
}
