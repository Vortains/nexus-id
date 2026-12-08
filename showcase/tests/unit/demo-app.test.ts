import { describe, expect, it } from "vitest";
import {
  accessDecision,
  claimsFor,
  demoUsers,
  deriveTier,
  entitlementFor,
  initialConsents,
} from "@/data/demo-app";

const byId = (id: string) => {
  const u = demoUsers.find((x) => x.id === id);
  if (!u) throw new Error(`missing demo user ${id}`);
  return u;
};

describe("PUBLIC DEMO derivations", () => {
  it("derives tiers from identity + CBN relationship, never assignment", () => {
    expect(deriveTier(byId("demo-guest"))).toBe(0);
    expect(deriveTier(byId("demo-bima"))).toBe(1);
    expect(deriveTier(byId("demo-sari"))).toBe(2);
    // A SUSPENDED relationship must drop the derived tier to 1.
    expect(deriveTier(byId("demo-rani"))).toBe(1);
  });

  it("fails closed on marketing when consent is revoked or absent", () => {
    const sari = byId("demo-sari");
    const granted = accessDecision({
      user: sari,
      consents: initialConsents[sari.id],
      purpose: "MARKETING_COMMUNICATION",
    });
    expect(granted.allowed).toBe(true);

    const revoked = accessDecision({
      user: sari,
      consents: { ...initialConsents[sari.id], MARKETING_COMMUNICATION: false },
      purpose: "MARKETING_COMMUNICATION",
    });
    expect(revoked.allowed).toBe(false);
    expect(revoked.reason).toContain("fail-closed");
  });

  it("denies federation for guests and for revoked SSO consent", () => {
    const guest = byId("demo-guest");
    expect(
      accessDecision({ user: guest, consents: initialConsents[guest.id], purpose: "SSO_AUTHENTICATION" }).allowed,
    ).toBe(false);
    const bima = byId("demo-bima");
    expect(
      accessDecision({
        user: bima,
        consents: { ...initialConsents[bima.id], SSO_AUTHENTICATION: false },
        purpose: "SSO_AUTHENTICATION",
      }).allowed,
    ).toBe(false);
  });

  it("claims reflect live consent: marketing claim only when granted, profile only when linked", () => {
    const sari = byId("demo-sari");
    const withAll = claimsFor(sari, initialConsents[sari.id]);
    expect(withAll["nexus:marketing_opt_in"]).toBe(true);
    expect(withAll.name).toBe(sari.name);

    const bima = byId("demo-bima");
    const bimaClaims = claimsFor(bima, initialConsents[bima.id]);
    expect(bimaClaims["nexus:marketing_opt_in"]).toBeUndefined();
    expect(bimaClaims.name).toBeUndefined(); // profile linking not granted
    expect(bimaClaims["nexus:tier"]).toBe(1);
  });

  it("entitlements differ by tier for the same service", () => {
    expect(entitlementFor(2, "dramahits")).not.toBe(entitlementFor(1, "dramahits"));
    expect(entitlementFor(0, "pasargames")).toContain("checkout disabled");
  });
});
