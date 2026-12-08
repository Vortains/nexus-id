import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { ZodError, type ZodSchema } from "zod";
import { DomainError, problem } from "@/domain/errors";
import { SESSION_COOKIE, sessionCookieOptions } from "./session";
import { recordRequest } from "./metrics";
import { logEvent } from "./log";

/**
 * V5 observability seam: every API route answers through `ok()` or
 * `problemResponse()`, so request counting, latency, and structured error
 * logging live here exactly once. The middleware (src/middleware.ts) has
 * already stamped x-nexus-start / x-nexus-path onto the request headers.
 * Outside a request context (unit tests calling handlers directly) the
 * headers are absent and recording is skipped silently.
 */
function observe(status: number, errorCode?: string): void {
  try {
    const h = headers();
    const start = Number(h.get("x-nexus-start") ?? 0);
    const path = h.get("x-nexus-path") ?? "unknown";
    if (!start) return;
    recordRequest(path, status, Math.max(0, Date.now() - start), errorCode);
  } catch {
    /* no request context — nothing to record */
  }
}

/** Parse and validate a JSON body with Zod (allowlist validation; unknown fields are stripped by default schemas). */
export async function parseBody<T>(req: Request, schema: ZodSchema<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new DomainError(problem(400, "INVALID_JSON", "Bad Request", "Request body must be valid JSON."));
  }
  return schema.parse(raw);
}

/**
 * V2: there is deliberately NO actor-from-header helper anymore (F-01).
 * Actor resolution lives in src/server/session.ts (`resolveActor`,
 * `requireActor`, `requireAdmin`, `requireOwnerOrAdmin`) and is based solely
 * on the server-issued session token. Any `x-nexus-role` header a client
 * sends is ignored by every route.
 */

/** Attach the session cookie carrying the raw token (only its hash is stored). */
export function withSessionCookie<T>(res: NextResponse, token: string): NextResponse {
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}

export function clearSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
  return res;
}

export function problemResponse(err: unknown): NextResponse {
  if (err instanceof DomainError) {
    observe(err.prob.status, err.prob.code);
    if (err.prob.status >= 500) {
      logEvent("error", "http.error", { status: err.prob.status, errorCode: err.prob.code, errorType: "DomainError" });
    }
    return NextResponse.json(err.prob, { status: err.prob.status });
  }
  if (err instanceof ZodError) {
    observe(422, "VALIDATION_FAILED");
    const detail = err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
    const prob = problem(422, "VALIDATION_FAILED", "Validation Failed", detail);
    return NextResponse.json(prob, { status: 422 });
  }
  observe(500, "INTERNAL");
  logEvent("error", "http.error", {
    status: 500,
    errorCode: "INTERNAL",
    errorType: err instanceof Error ? err.name : "Unknown",
    // The message is logged for operability; it is an Error message from
    // our own code paths, and logEvent redacts credential-shaped fields.
    message: err instanceof Error ? err.message : "unknown error",
  });
  const prob = problem(500, "INTERNAL", "Internal Server Error", "An unexpected error occurred.");
  return NextResponse.json(prob, { status: 500 });
}

export function ok<T>(data: T, status = 200): NextResponse {
  observe(status);
  return NextResponse.json(data, { status });
}
