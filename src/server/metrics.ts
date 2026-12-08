/**
 * In-process operational metrics (V5, Phase 4).
 *
 * Counters are fed from the single response seam every API route uses
 * (`ok()` / `problemResponse()` in src/server/http.ts), so coverage is
 * "every route that answers through the shared helpers" — in this
 * codebase that is all 41 V1–V4 routes plus the V5 ones. The store lives
 * on globalThis so the Next.js dev server and route bundles share one
 * instance per process. Metrics reset on process restart; that is
 * documented, acceptable behavior for this prototype's ops surface (a
 * production system would export to a real metrics backend).
 *
 * No field in this module can hold a credential or PII: keys are route
 * templates (path segments that look like record ids are normalized to
 * ":id"), values are counts, durations, and problem codes.
 */

export interface RouteStat {
  count: number;
  errors: number;
  totalMs: number;
  maxMs: number;
  samples: number[]; // ring buffer of recent durations for percentiles
}

export interface ErrorRecord {
  ts: string;
  route: string;
  code: string;
  status: number;
}

interface MetricsStore {
  startedAt: number;
  totalRequests: number;
  totalErrors: number;
  routes: Map<string, RouteStat>;
  recentErrors: ErrorRecord[];
}

const SAMPLE_CAP = 500;
const ERROR_CAP = 50;

const globalForMetrics = globalThis as unknown as { nexusMetrics?: MetricsStore };

function store(): MetricsStore {
  globalForMetrics.nexusMetrics ??= {
    startedAt: Date.now(),
    totalRequests: 0,
    totalErrors: 0,
    routes: new Map(),
    recentErrors: [],
  };
  return globalForMetrics.nexusMetrics;
}

/** Normalize a concrete path to a route template (ids → ":id"). */
export function routeTemplate(path: string): string {
  return path
    .split("/")
    .map((seg) => (/^[a-zA-Z0-9_-]{16,}$/.test(seg) && /\d/.test(seg) ? ":id" : seg))
    .join("/");
}

export function recordRequest(route: string, status: number, durationMs: number, errorCode?: string): void {
  const s = store();
  const key = routeTemplate(route);
  let stat = s.routes.get(key);
  if (!stat) {
    stat = { count: 0, errors: 0, totalMs: 0, maxMs: 0, samples: [] };
    s.routes.set(key, stat);
  }
  stat.count += 1;
  stat.totalMs += durationMs;
  stat.maxMs = Math.max(stat.maxMs, durationMs);
  stat.samples.push(durationMs);
  if (stat.samples.length > SAMPLE_CAP) stat.samples.shift();
  s.totalRequests += 1;
  if (status >= 400) {
    stat.errors += 1;
    s.totalErrors += 1;
    s.recentErrors.unshift({ ts: new Date().toISOString(), route: key, code: errorCode ?? `HTTP_${status}`, status });
    if (s.recentErrors.length > ERROR_CAP) s.recentErrors.pop();
  }
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, idx)] * 10) / 10;
}

export function metricsSnapshot() {
  const s = store();
  const routes: Record<string, unknown> = {};
  const allSamples: number[] = [];
  for (const [route, stat] of Array.from(s.routes.entries())) {
    const sorted = [...stat.samples].sort((a, b) => a - b);
    allSamples.push(...stat.samples);
    routes[route] = {
      count: stat.count,
      errors: stat.errors,
      avgMs: Math.round((stat.totalMs / Math.max(1, stat.count)) * 10) / 10,
      maxMs: Math.round(stat.maxMs * 10) / 10,
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
    };
  }
  const allSorted = allSamples.sort((a, b) => a - b);
  return {
    startedAt: new Date(s.startedAt).toISOString(),
    uptimeSeconds: Math.round((Date.now() - s.startedAt) / 1000),
    totals: { requests: s.totalRequests, errors: s.totalErrors },
    latencyMs: { p50: percentile(allSorted, 50), p95: percentile(allSorted, 95), p99: percentile(allSorted, 99) },
    routes,
    recentErrors: s.recentErrors,
  };
}
