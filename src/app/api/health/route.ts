import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Liveness probe (V5, Phase 4): the process is up and answering. No
 * dependency checks here by design — that is /api/ready's job, so an
 * orchestrator can distinguish "dead" from "alive but degraded".
 */
export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "nexus-id-app",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}
