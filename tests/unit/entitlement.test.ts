import { describe, expect, it } from "vitest";
import { assertTier2ActivationAllowed, deriveEntitlements, deriveTier } from "@/domain/entitlement";
import type { IdentitySnapshot, RelationshipSnapshot } from "@/domain/types";

const guest: IdentitySnapshot = { identityStatus: "ANONYMOUS", providers: ["GUEST_DEVICE"] };
const tier1: IdentitySnapshot = { identityStatus: "VERIFIED", providers: ["WHATSAPP"] };
const none: RelationshipSnapshot = { type: "NONE", status: "TERMINATED", verifiedByServer: false };
const activeVerified: RelationshipSnapshot = { type: "CBN_FIBER", status: "ACTIVE", verifiedByServer: true };

describe("deriveTier", () => {
  it("guest with only a device provider is Tier 0", () => {
    expect(deriveTier(guest, none)).toBe(0);
  });
  it("registered WhatsApp account is Tier 1", () => {
    expect(deriveTier(tier1, none)).toBe(1);
  });
  it("Tier 1 + active server-verified CBN relationship is Tier 2", () => {
    expect(deriveTier(tier1, activeVerified)).toBe(2);
  });
  it("active but NOT server-verified relationship stays Tier 1 (client claim rejected)", () => {
    expect(deriveTier(tier1, { type: "CBN_FIBER", status: "ACTIVE", verifiedByServer: false })).toBe(1);
  });
  it("suspended relationship drops the user back to Tier 1", () => {
    expect(deriveTier(tier1, { type: "CBN_FIBER", status: "SUSPENDED", verifiedByServer: true })).toBe(1);
  });
  it("a guest can never be Tier 2 even with a relationship record", () => {
    expect(deriveTier(guest, activeVerified)).toBe(0);
  });
});

describe("assertTier2ActivationAllowed", () => {
  it("allows activation when verified and active", () => {
    expect(assertTier2ActivationAllowed(tier1, activeVerified).ok).toBe(true);
  });
  it("rejects unverified client claims", () => {
    const r = assertTier2ActivationAllowed(tier1, { type: "CBN_FIBER", status: "ACTIVE", verifiedByServer: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("not been verified server-side");
  });
  it("rejects guests", () => {
    expect(assertTier2ActivationAllowed(guest, activeVerified).ok).toBe(false);
  });
});

describe("deriveEntitlements", () => {
  it("Tier 2 includes VIP, exclusive, SSO, and Speed Boost entitlements", () => {
    const codes = deriveEntitlements(tier1, activeVerified).map((e) => e.code);
    expect(codes).toContain("DRAMAHITS_VIP");
    expect(codes).toContain("PASARGAMES_EXCLUSIVE");
    expect(codes).toContain("CROSS_PLATFORM_SSO");
    expect(codes).toContain("SPEED_BOOST_50");
    expect(codes).toContain("WATCHLIST");
  });
  it("Tier 0 only has basic browsing", () => {
    const codes = deriveEntitlements(guest, none).map((e) => e.code);
    expect(codes).toEqual(["BASIC_BROWSING"]);
  });
  it("identity, relationship, and entitlement stay separate: Tier 1 has no CBN entitlements", () => {
    const codes = deriveEntitlements(tier1, none).map((e) => e.code);
    expect(codes).not.toContain("DRAMAHITS_VIP");
  });
});
