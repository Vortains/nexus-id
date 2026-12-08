import { describe, expect, it } from "vitest";
import { redactValue } from "@/server/log";
import { metricsSnapshot, percentile, recordRequest, routeTemplate } from "@/server/metrics";

/**
 * V5 Phase 4 regression tests: the log redaction scrubber and the
 * metrics store. The redaction property is a security invariant — a
 * credential-shaped field must never survive into a log line, at any
 * nesting depth — while classification fields (errorCode) must survive,
 * because they are the operable signal.
 */
describe("log redaction (V5)", () => {
  it("redacts credential-shaped keys at any depth", () => {
    const out = redactValue({
      event: "auth.otp",
      otp: "123456",
      nested: { sessionToken: "abc", client_secret: "x", authorization: "Bearer y" },
      list: [{ password: "p" }, { note: "fine" }],
    }) as Record<string, unknown>;
    const text = JSON.stringify(out);
    expect(text).not.toContain("123456");
    expect(text).not.toContain("Bearer y");
    expect(text).toContain("[redacted]");
    expect(text).toContain("fine");
    expect(text).toContain("auth.otp");
  });

  it("keeps classification fields intact", () => {
    const out = redactValue({ errorCode: "OTP_INVALID_CODE", statusCode: 401 }) as Record<string, unknown>;
    expect(out.errorCode).toBe("OTP_INVALID_CODE");
    expect(out.statusCode).toBe(401);
  });
});

describe("metrics store (V5)", () => {
  it("normalizes record ids in route templates", () => {
    expect(routeTemplate("/api/accounts/c1234567890abcdef1234")).toBe("/api/accounts/:id");
    expect(routeTemplate("/api/dashboard")).toBe("/api/dashboard");
  });

  it("counts requests and errors and computes percentiles", () => {
    recordRequest("/api/health", 200, 5);
    recordRequest("/api/health", 200, 15);
    recordRequest("/api/health", 500, 25, "INTERNAL");
    const snap = metricsSnapshot();
    const health = snap.routes["/api/health"] as { count: number; errors: number };
    expect(health.count).toBeGreaterThanOrEqual(3);
    expect(health.errors).toBeGreaterThanOrEqual(1);
    expect(snap.recentErrors.some((e) => e.code === "INTERNAL")).toBe(true);
    expect(percentile([10, 20, 30, 40], 50)).toBe(20);
    expect(percentile([], 95)).toBe(0);
  });
});
