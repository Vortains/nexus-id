import { describe, expect, it } from "vitest";
import {
  POSITIONING,
  buildInventory,
  headlineMetrics,
  limitations,
  loadTestRows,
  securityFindings,
  simulatedComponents,
  verificationAreas,
} from "@/data/evidence";
import { archComponents, archFlows } from "@/data/architecture";
import { securityControls } from "@/data/security";
import { demoSteps } from "@/data/demo";
import { launchCards, probedServices } from "@/data/services";

/**
 * Data-integrity suite: the showcase's displayed evidence must match the
 * authoritative figures in competition/final-evidence-package.md, and
 * every figure must carry a traceable source. If the evidence package
 * changes, these tests fail until this data module is updated.
 */

describe("authoritative headline figures", () => {
  const byId = Object.fromEntries(headlineMetrics.map((m) => [m.id, m]));

  it("matches the final evidence package exactly", () => {
    expect(byId["vitest-default"].value).toBe("205 passed · 9 skipped");
    expect(byId["vitest-pg"].value).toBe("214/214");
    expect(byId["playwright-sqlite"].value).toBe("13/13");
    expect(byId["playwright-pg"].value).toBe("13/13");
    expect(byId["build-production"].value).toBe("60 routes");
    expect(byId["build-standard"].value).toBe("62 routes");
  });

  it("every headline metric has a source document and section", () => {
    for (const m of headlineMetrics) {
      expect(m.source.document, m.id).toMatch(/\.md$/);
      expect(m.source.section.length, m.id).toBeGreaterThan(3);
    }
  });

  it("positioning never claims production readiness", () => {
    expect(POSITIONING).toBe("Competition Demo Ready — Not Production Ready");
  });
});

describe("security findings register", () => {
  it("F-01..F-14 are all Verified", () => {
    for (let n = 1; n <= 14; n++) {
      const id = `F-${String(n).padStart(2, "0")}`;
      const f = securityFindings.find((x) => x.id === id);
      expect(f, id).toBeDefined();
      expect(f?.status, id).toBe("Verified");
    }
  });

  it("F-15 is Addressed and the OIDC payload risk is Accepted", () => {
    expect(securityFindings.find((f) => f.id === "F-15")?.status).toBe("Addressed");
    expect(securityFindings.find((f) => f.id === "RISK-01")?.status).toBe("Accepted Risk");
  });

  it("no finding is Open and every finding has a source", () => {
    for (const f of securityFindings) {
      expect(f.status, f.id).not.toBe("Open");
      expect(f.source.document, f.id).toContain("security-review");
    }
  });
});

describe("load test figures (V6, PostgreSQL)", () => {
  it("OTP and consent writes use the evidence-package figures (63 ms, not 74 ms)", () => {
    const otp = loadTestRows.find((r) => r.scenario.startsWith("OTP"));
    const consent = loadTestRows.find((r) => r.scenario.startsWith("Consent write"));
    expect(otp?.sqliteP95Ms).toBe(3485);
    expect(otp?.pgP95Ms).toBe(63);
    expect(otp?.sqliteErrorRate).toBe("2.5%");
    expect(otp?.pgErrorRate).toBe("0%");
    expect(consent?.sqliteP95Ms).toBe(5032);
    expect(consent?.pgP95Ms).toBe(134);
    expect(consent?.pgErrorRate).toBe("0%");
  });

  it("every row is sourced from the load-testing report", () => {
    for (const r of loadTestRows) {
      expect(r.source.document).toBe("docs/load-testing-report.md");
    }
  });
});

describe("limitations are complete and honest", () => {
  it("includes every mandatory NOT VERIFIED item", () => {
    const titles = limitations.map((l) => l.title).join(" | ");
    expect(titles).toContain("Vendor integrations");
    expect(titles).toContain("KMS/HSM");
    expect(titles).toContain("Docker");
    expect(titles).toContain("npm audit");
    expect(titles).toContain("anchor storage");
    expect(titles).toContain("Email delivery");
    const notVerified = limitations.filter((l) => l.status === "NOT VERIFIED");
    expect(notVerified.length).toBeGreaterThanOrEqual(6);
  });

  it("includes the server.mjs operational requirement", () => {
    const entry = limitations.find((l) => l.id === "lim-entrypoint");
    expect(entry?.detail).toContain("server.mjs");
    expect(entry?.detail).toContain("next start");
  });

  it("every limitation and simulated component carries a source", () => {
    for (const l of limitations) expect(l.source.document).toMatch(/\.md$/);
    for (const c of simulatedComponents) expect(c.source.document).toMatch(/\.md$/);
    for (const a of verificationAreas) expect(a.source.document).toMatch(/\.md$/);
    for (const m of buildInventory) expect(m.source.document).toMatch(/\.md$/);
  });
});

describe("architecture model integrity", () => {
  it("every flow references existing components", () => {
    const ids = new Set(archComponents.map((c) => c.id));
    for (const f of archFlows) {
      expect(ids.has(f.from), f.id).toBe(true);
      expect(ids.has(f.to), f.id).toBe(true);
    }
  });

  it("covers all required components with responsibility and boundary", () => {
    const names = archComponents.map((c) => c.name).join(" | ");
    for (const required of ["OIDC Provider", "DramaHits", "PasarGames", "diCBN", "PostgreSQL", "Consent", "Audit"]) {
      expect(names).toContain(required);
    }
    for (const c of archComponents) {
      expect(c.responsibility.length, c.id).toBeGreaterThan(40);
      expect(c.boundary.length, c.id).toBeGreaterThan(40);
    }
  });

  it("marks the vendor transports as simulated and the provider as verified", () => {
    expect(archComponents.find((c) => c.id === "vendor-transports")?.kind).toBe("simulated");
    expect(archComponents.find((c) => c.id === "oidc-provider")?.kind).toBe("verified");
  });
});

describe("security controls, services, and demo data", () => {
  it("security controls each have purpose, mechanism, and evidence", () => {
    expect(securityControls.length).toBeGreaterThanOrEqual(10);
    for (const c of securityControls) {
      expect(c.purpose.length, c.id).toBeGreaterThan(20);
      expect(c.howItWorks.length, c.id).toBeGreaterThan(40);
      expect(c.evidence.length, c.id).toBeGreaterThan(10);
    }
  });

  it("probes exactly the five real services on their real ports", () => {
    expect(probedServices.map((s) => s.healthUrl)).toEqual([
      "http://localhost:3100/api/health",
      "http://localhost:4100/health",
      "http://localhost:4101/health",
      "http://localhost:4102/health",
      "http://localhost:4103/health",
    ]);
  });

  it("every launch link targets a route on its own service base", () => {
    const bases = Object.fromEntries(probedServices.map((s) => [s.id, s.baseUrl]));
    for (const card of launchCards) {
      expect(bases[card.service], card.id).toBeDefined();
      for (const link of card.links) {
        expect(link.path.startsWith("/"), `${card.id}:${link.path}`).toBe(true);
      }
    }
  });

  it("guided demo has 11 sequential steps and never fakes a flow", () => {
    expect(demoSteps).toHaveLength(11);
    demoSteps.forEach((s, i) => expect(s.id).toBe(i + 1));
    const text = demoSteps.map((s) => s.instructions.join(" ")).join(" ");
    expect(text).not.toMatch(/auto-?login|one-click sign/i);
  });
});
