import { NextResponse } from "next/server";
import { prisma } from "@/server/db";

export const dynamic = "force-dynamic";

const ISSUER = process.env.OIDC_ISSUER ?? "http://localhost:4100";

/**
 * Readiness probe (V5, Phase 4): the app may accept traffic only when
 * its database answers. The OIDC provider is reported for information —
 * the app serves its own surface without it (the provider depends on
 * the app's database, not the reverse), so provider state never gates
 * readiness; database failure does (503).
 */
export async function GET() {
  let database = "ok";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = "error";
  }
  let oidcProvider = "unknown";
  try {
    const res = await fetch(`${ISSUER}/health`, { signal: AbortSignal.timeout(1000) });
    oidcProvider = res.ok ? "ok" : "error";
  } catch {
    oidcProvider = "unreachable";
  }
  const ready = database === "ok";
  return NextResponse.json(
    {
      status: ready ? "ready" : "not_ready",
      service: "nexus-id-app",
      checks: { database, oidcProvider },
      timestamp: new Date().toISOString(),
    },
    { status: ready ? 200 : 503 },
  );
}
