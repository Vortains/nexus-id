import { describe, expect, it } from "vitest";
import {
  claimsAreStale, evaluateTransactionAllowed, isEssential, marketingProcessingAllowed, transitionConsent,
} from "@/domain/consent";

describe("transitionConsent", () => {
  it("grant from NOT_SET emits a sync event and stales sessions", () => {
    const t = transitionConsent({ purpose: "MARKETING_COMMUNICATION", status: "NOT_SET", version: 1 }, "GRANT");
    expect(t.to).toBe("GRANTED");
    expect(t.emitSyncEvent).toBe(true);
    expect(t.sessionsBecomeStale).toBe(true);
    expect(t.syncEventType).toBe("CONSENT_UPDATED");
  });
  it("revoke from GRANTED emits CONSENT_REVOKED", () => {
    const t = transitionConsent({ purpose: "MARKETING_COMMUNICATION", status: "GRANTED", version: 2 }, "REVOKE");
    expect(t.to).toBe("REVOKED");
    expect(t.syncEventType).toBe("CONSENT_REVOKED");
    expect(t.emitSyncEvent).toBe(true);
  });
  it("re-applying the same state is an idempotent no-op", () => {
    const t = transitionConsent({ purpose: "MARKETING_COMMUNICATION", status: "REVOKED", version: 3 }, "REVOKE");
    expect(t.emitSyncEvent).toBe(false);
    expect(t.sessionsBecomeStale).toBe(false);
  });
});

describe("essential vs optional purposes", () => {
  it("SSO is essential, marketing is not", () => {
    expect(isEssential("SSO_AUTHENTICATION")).toBe(true);
    expect(isEssential("MARKETING_COMMUNICATION")).toBe(false);
    expect(isEssential("PROFILE_LINKING")).toBe(false);
  });
});

describe("Scenario D: marketing fail-closed, payments never fail-open", () => {
  it("marketing is disabled when consent cannot be verified (service unavailable)", () => {
    expect(marketingProcessingAllowed({ consentStatus: null, consentServiceAvailable: false })).toBe(false);
  });
  it("marketing is disabled when consent is revoked even if the service is up", () => {
    expect(marketingProcessingAllowed({ consentStatus: "REVOKED", consentServiceAvailable: true })).toBe(false);
  });
  it("marketing is enabled only when granted and verifiable", () => {
    expect(marketingProcessingAllowed({ consentStatus: "GRANTED", consentServiceAvailable: true })).toBe(true);
  });
  it("a transaction with all integrity controls passing is allowed regardless of marketing state", () => {
    const r = evaluateTransactionAllowed({ authenticated: true, paymentVerified: true, fraudCheckPassed: true, orderIntegrityOk: true });
    expect(r.allowed).toBe(true);
    expect(r.checks.fraudControlsEnforced).toBe(true);
  });
  it("a transaction failing fraud control is blocked (never fail-open)", () => {
    const r = evaluateTransactionAllowed({ authenticated: true, paymentVerified: true, fraudCheckPassed: false, orderIntegrityOk: true });
    expect(r.allowed).toBe(false);
  });
});

describe("claimsAreStale", () => {
  it("detects a snapshot that no longer matches central truth", () => {
    expect(claimsAreStale(
      { MARKETING_COMMUNICATION: "GRANTED" },
      { MARKETING_COMMUNICATION: "REVOKED" },
    )).toBe(true);
  });
  it("returns false when snapshot matches central truth", () => {
    expect(claimsAreStale(
      { MARKETING_COMMUNICATION: "GRANTED", SSO_AUTHENTICATION: "GRANTED" },
      { MARKETING_COMMUNICATION: "GRANTED", SSO_AUTHENTICATION: "GRANTED" },
    )).toBe(false);
  });
});
