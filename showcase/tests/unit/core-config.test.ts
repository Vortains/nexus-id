import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveCoreConfig } from "@/lib/core-config";
import { GET } from "@/app/api/status/route";

/**
 * Deployment-mode resolution: the public-deployment honesty contract.
 * A public deployment must never probe a meaningless address, never
 * claim a core service is running, and never point launch links at a
 * visitor's own localhost unless endpoints were configured deliberately.
 */

describe("resolveCoreConfig", () => {
  it("defaults to local mode with localhost bases", () => {
    const c = resolveCoreConfig({});
    expect(c.mode).toBe("local");
    expect(c.bases.app).toBe("http://localhost:3100");
    expect(c.bases.dramahits).toBe("http://localhost:4102");
    expect(c.services.find((s) => s.id === "app")?.healthUrl).toBe(
      "http://localhost:3100/api/health",
    );
    expect(c.services.find((s) => s.id === "idp")?.healthUrl).toBe(
      "http://localhost:4100/health",
    );
  });

  it("selects not-connected mode on a public (Vercel) deployment", () => {
    const c = resolveCoreConfig({ VERCEL: "1" });
    expect(c.mode).toBe("not-connected");
  });

  it("an explicit core override wins over public-deployment mode", () => {
    const c = resolveCoreConfig({
      VERCEL: "1",
      NEXUS_CORE_APP_URL: "https://core.example.test/",
      NEXUS_CORE_DRAMAHITS_URL: "https://drama.example.test",
    });
    expect(c.mode).toBe("local");
    expect(c.bases.app).toBe("https://core.example.test");
    expect(c.bases.dramahits).toBe("https://drama.example.test");
    // Unconfigured services keep their local defaults.
    expect(c.bases.idp).toBe("http://localhost:4100");
    expect(c.services.find((s) => s.id === "app")?.healthUrl).toBe(
      "https://core.example.test/api/health",
    );
  });
});

describe("GET /api/status in not-connected mode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports every service down with the mode stated, without probing", async () => {
    vi.stubEnv("VERCEL", "1");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.mode).toBe("not-connected");
    // Public payloads must not carry internal addresses; they point at
    // the interactive public demo instead.
    expect(body.bases).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("localhost");
    expect(body.demo).toEqual({ available: true, path: "/explore" });
    expect(body.services).toHaveLength(5);
    for (const s of body.services) {
      expect(s.status).toBe("down");
      expect(s.httpStatus).toBeNull();
      expect(s.latencyMs).toBeNull();
    }
  });
});
