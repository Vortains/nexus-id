import { describe, expect, it } from "vitest";
import { FirebaseAuthAdapter, MockWhatsAppOtpProvider } from "@/server/auth";

/**
 * Integration tests for the authentication adapters.
 * The Firebase adapter must refuse clearly when credentials are absent —
 * it must never pretend a real integration exists.
 */
describe("FirebaseAuthAdapter (not configured)", () => {
  it("createSessionTokens rejects with a clear not-configured error", async () => {
    const adapter = new FirebaseAuthAdapter();
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    await expect(adapter.createSessionTokens("+6281234567890")).rejects.toThrow(/not configured/i);
  });
  it("does not accept OTP codes (OTP verification stays in the NEXUS-ID backend)", async () => {
    const adapter = new FirebaseAuthAdapter();
    await expect(adapter.verifyOtp()).rejects.toThrow(/not OTP codes/i);
  });
  it("is labelled as not simulated (it is the production-shaped adapter)", () => {
    expect(new FirebaseAuthAdapter().simulated).toBe(false);
  });
});

describe("MockWhatsAppOtpProvider token sequence", () => {
  it("mints distinct custom-token and ID-token references (kept conceptually separate)", async () => {
    const provider = new MockWhatsAppOtpProvider();
    expect(provider.simulated).toBe(true);
    const tokens = await provider.createSessionTokens("+6281234567890");
    expect(tokens.customTokenRef).toContain("custom-token");
    expect(tokens.idTokenRef).toContain("id-token");
    expect(tokens.customTokenRef).not.toBe(tokens.idTokenRef);
  });
});
