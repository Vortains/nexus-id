import { NextResponse } from "next/server";
import { probeAll } from "@/lib/probe";
import { resolveCoreConfig } from "@/lib/core-config";
import type { ServiceStatusEntry, StatusResponse } from "@/data/services";

export const dynamic = "force-dynamic";

/**
 * GET /api/status — server-side health probe of the five core processes.
 * Always returns a well-formed payload, including when every service is
 * down (each entry is then status "down" with null httpStatus/latency).
 *
 * On a public deployment with no core configured (mode "not-connected"),
 * nothing is probed: the core runs on the local competition topology and
 * is not publicly exposed, so every service is reported down with the
 * mode stated explicitly — never as a fabricated health result.
 */
export async function GET() {
  const config = resolveCoreConfig();

  if (config.mode === "not-connected") {
    const services: ServiceStatusEntry[] = config.services.map((s) => ({
      id: s.id,
      status: "down",
      httpStatus: null,
      latencyMs: null,
    }));
    // Public payloads carry no internal addresses: the local base URLs
    // are a property of the competition topology, not of this deployment.
    // Instead the payload points at the interactive public demo.
    const body: StatusResponse & { demo: { available: boolean; path: string } } = {
      checkedAt: new Date().toISOString(),
      services,
      mode: config.mode,
      demo: { available: true, path: "/explore" },
    };
    return NextResponse.json(body, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const result = await probeAll(fetch, config.services);
  const body: StatusResponse = {
    ...result,
    mode: config.mode,
    bases: config.bases,
  };
  return NextResponse.json(body, {
    headers: { "Cache-Control": "no-store" },
  });
}
