import { NextResponse } from "next/server";
import { probeAll } from "@/lib/probe";

export const dynamic = "force-dynamic";

/**
 * GET /api/status — server-side health probe of the five core processes.
 * Always returns a well-formed payload, including when every service is
 * down (each entry is then status "down" with null httpStatus/latency).
 */
export async function GET() {
  const result = await probeAll();
  return NextResponse.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}
