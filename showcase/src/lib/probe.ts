import {
  probedServices,
  type ProbedService,
  type ServiceStatusEntry,
  type StatusResponse,
} from "@/data/services";

/**
 * Server-side health probing for the five NEXUS-ID processes.
 * Runs only in the showcase server process — browsers never call the
 * core services directly, so no CORS surface is created.
 */

const PROBE_TIMEOUT_MS = 1500;

export async function probeService(
  healthUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ status: "up" | "down"; httpStatus: number | null; latencyMs: number | null }> {
  const started = Date.now();
  try {
    const res = await fetchFn(healthUrl, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return {
      status: res.ok ? "up" : "down",
      httpStatus: res.status,
      latencyMs: Date.now() - started,
    };
  } catch {
    return { status: "down", httpStatus: null, latencyMs: null };
  }
}

export async function probeAll(
  fetchFn: typeof fetch = fetch,
  targets: ProbedService[] = probedServices,
): Promise<StatusResponse> {
  const services: ServiceStatusEntry[] = await Promise.all(
    targets.map(async (s) => {
      const r = await probeService(s.healthUrl, fetchFn);
      return { id: s.id, status: r.status, httpStatus: r.httpStatus, latencyMs: r.latencyMs };
    }),
  );
  return { checkedAt: new Date().toISOString(), services };
}
