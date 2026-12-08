import { NextResponse, type NextRequest } from "next/server";

/**
 * API observability middleware (V5, Phase 4).
 *
 * For every /api/* request: mint (or propagate) `x-request-id` and
 * `x-correlation-id`, stamp the start time and concrete path into request
 * headers the route handlers can read, mirror the IDs onto the response,
 * and emit one structured JSON access-log line. Duration and outcome are
 * recorded by the metrics seam in src/server/http.ts, which sees the
 * final status. IDs are random UUIDs — safe to log and to return.
 */
export function middleware(req: NextRequest) {
  const requestId = req.headers.get("x-request-id") ?? crypto.randomUUID();
  const correlationId = req.headers.get("x-correlation-id") ?? requestId;
  const headers = new Headers(req.headers);
  headers.set("x-request-id", requestId);
  headers.set("x-correlation-id", correlationId);
  headers.set("x-nexus-start", String(Date.now()));
  headers.set("x-nexus-path", req.nextUrl.pathname);
  console.log(JSON.stringify({
    ts: new Date().toISOString(),
    level: "info",
    service: "nexus-id-app",
    event: "http.request",
    requestId,
    correlationId,
    method: req.method,
    path: req.nextUrl.pathname,
  }));
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("x-request-id", requestId);
  res.headers.set("x-correlation-id", correlationId);
  return res;
}

export const config = { matcher: ["/api/:path*"] };
