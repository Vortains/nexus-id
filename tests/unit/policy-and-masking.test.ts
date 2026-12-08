import { describe, expect, it } from "vitest";
import { authorizeAdminAction } from "@/domain/policy";
import { maskEmail, maskPhone } from "@/domain/masking";
import { simulatedCbnSubscriptionCheck } from "@/domain/cbn";

describe("authorizeAdminAction (default deny)", () => {
  it("allows admins", () => {
    expect(authorizeAdminAction({ role: "ADMIN", action: "REPLAY_DLQ" }).allowed).toBe(true);
  });
  it("denies guests for admin actions (unauthorized administrative action)", () => {
    expect(authorizeAdminAction({ role: "GUEST", action: "CHANGE_ELIGIBILITY" }).allowed).toBe(false);
  });
  it("denies regular users for tier-changing actions", () => {
    expect(authorizeAdminAction({ role: "USER", action: "LINK_CBN" }).allowed).toBe(false);
  });
  it("allows a user to revoke only their own session", () => {
    expect(authorizeAdminAction({ role: "USER", action: "REVOKE_SESSION", isOwnResource: true }).allowed).toBe(true);
    expect(authorizeAdminAction({ role: "USER", action: "REVOKE_SESSION", isOwnResource: false }).allowed).toBe(false);
  });
});

describe("PII masking", () => {
  it("masks phone numbers", () => {
    const m = maskPhone("+6281234567810");
    expect(m).not.toContain("345678");
    expect(m).toContain("810");
  });
  it("masks emails", () => {
    const m = maskEmail("sari.wulandari@example.id");
    expect(m).not.toContain("wulandari");
    expect(m).toContain("@example.id");
  });
  it("leaves pseudonymous guest ids readable (not PII)", () => {
    expect(maskPhone("dev-9f31ac02")).toBe("dev-9f31ac02");
  });
});

describe("simulatedCbnSubscriptionCheck", () => {
  it("confirms active subscription for an even check digit", () => {
    expect(simulatedCbnSubscriptionCheck("CBN-88001234").active).toBe(true);
  });
  it("reports no active subscription for an odd check digit", () => {
    expect(simulatedCbnSubscriptionCheck("CBN-88001235").active).toBe(false);
  });
  it("rejects malformed ids", () => {
    expect(simulatedCbnSubscriptionCheck("CBN-123").active).toBe(false);
  });
});
