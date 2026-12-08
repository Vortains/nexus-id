import { describe, expect, it, vi } from "vitest";
import { probeAll, probeService } from "@/lib/probe";
import { GET } from "@/app/api/status/route";

/**
 * Status-probe behavior: the /api/status route must return a well-formed
 * payload when services are down (the default state in CI/sandbox) and
 * when they are up (stubbed fetch).
 */

describe("probeService", () => {
  it("reports up on a 2xx health response", async () => {
    const fakeFetch = vi.fn(async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
    const r = await probeService("http://localhost:3100/api/health", fakeFetch);
    expect(r.status).toBe("up");
    expect(r.httpStatus).toBe(200);
    expect(typeof r.latencyMs).toBe("number");
  });

  it("reports down when the connection is refused", async () => {
    const fakeFetch = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    const r = await probeService("http://localhost:3100/api/health", fakeFetch);
    expect(r.status).toBe("down");
    expect(r.httpStatus).toBeNull();
  });

  it("reports down on a non-2xx health response", async () => {
    const fakeFetch = vi.fn(async () => new Response("err", { status: 503 })) as unknown as typeof fetch;
    const r = await probeService("http://localhost:3100/api/health", fakeFetch);
    expect(r.status).toBe("down");
    expect(r.httpStatus).toBe(503);
  });
});

describe("GET /api/status with services down", () => {
  it("returns a well-formed payload with all five services down", async () => {
    // Nothing listens on 3100/4100-4103 in the unit-test environment.
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.checkedAt).toBe("string");
    expect(body.services).toHaveLength(5);
    for (const s of body.services) {
      expect(["up", "down"]).toContain(s.status);
    }
    expect(body.services.map((s: { id: string }) => s.id)).toEqual([
      "app",
      "idp",
      "dicbn",
      "dramahits",
      "pasargames",
    ]);
  });
});

describe("probeAll shape", () => {
  it("always returns five entries even if every probe throws", async () => {
    const fakeFetch = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const result = await probeAll(fakeFetch);
    expect(result.services).toHaveLength(5);
    expect(result.services.every((s) => s.status === "down")).toBe(true);
  });
});
