import { createHmac } from "crypto";
import { describe, expect, it } from "vitest";
import {
  decideEmailTokenRequest, generateEmailToken, hashEmailToken, hashEmailTokenWithSecret,
  EMAIL_TOKEN_MAX_PER_WINDOW, EMAIL_TOKEN_RESEND_COOLDOWN_MS, EMAIL_TOKEN_WINDOW_MS,
} from "@/domain/email-verification";

/**
 * V4 (F-07) domain rules for email verification tokens: opaque generation,
 * HMAC digests, and the issuance rate-limit policy. Route-level behaviour
 * (single use, replay, expiry, binding, concurrency) is covered by
 * tests/integration/security-v4.integration.test.ts. The secret is passed
 * explicitly (hashEmailTokenWithSecret) so the construction is verified
 * deterministically; hashEmailToken resolves it from the
 * EMAIL_VERIFICATION_SECRET environment variable.
 */

const TEST_SECRET = "<redacted>";

describe("generateEmailToken / hashEmailToken", () => {
  it("generates 256-bit hex tokens that differ per call", () => {
    const a = generateEmailToken();
    const b = generateEmailToken();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(b).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });

  it("stores only an HMAC-SHA-256 digest keyed by the server secret", () => {
    const token = generateEmailToken();
    const expected = createHmac("sha256", TEST_SECRET).update(token).digest("hex");
    expect(hashEmailTokenWithSecret(token, TEST_SECRET)).toBe(expected);
    expect(hashEmailToken(token)).not.toContain(token);
    expect(hashEmailTokenWithSecret(token, TEST_SECRET)).not.toBe(hashEmailTokenWithSecret(token, "another-secret-key-0123456789"));
  });
});

describe("decideEmailTokenRequest (cooldown + window cap)", () => {
  const now = 10_000_000;

  it("allows a first request", () => {
    expect(decideEmailTokenRequest({ lastIssuedAt: null, recentIssuedTimestamps: [], now }).allowed).toBe(true);
  });

  it("blocks a resend during the cooldown and reports the wait", () => {
    const r = decideEmailTokenRequest({ lastIssuedAt: now - 10_000, recentIssuedTimestamps: [now - 10_000], now });
    expect(r.allowed).toBe(false);
    if (!r.allowed) {
      expect(r.error).toBe("COOLDOWN");
      expect(r.retryAfterSeconds).toBe(Math.ceil((EMAIL_TOKEN_RESEND_COOLDOWN_MS - 10_000) / 1000));
    }
  });

  it("allows a resend after the cooldown", () => {
    const issued = now - EMAIL_TOKEN_RESEND_COOLDOWN_MS - 1;
    expect(decideEmailTokenRequest({ lastIssuedAt: issued, recentIssuedTimestamps: [issued], now }).allowed).toBe(true);
  });

  it("rate-limits after the window cap is reached", () => {
    const stamps = Array.from({ length: EMAIL_TOKEN_MAX_PER_WINDOW }, (_, i) => now - (i + 1) * 60_000);
    const r = decideEmailTokenRequest({ lastIssuedAt: null, recentIssuedTimestamps: stamps, now });
    expect(r.allowed).toBe(false);
    if (!r.allowed) expect(r.error).toBe("RATE_LIMITED");
  });

  it("ignores issuances older than the window", () => {
    const stamps = Array.from({ length: EMAIL_TOKEN_MAX_PER_WINDOW }, (_, i) => now - EMAIL_TOKEN_WINDOW_MS - (i + 1) * 60_000);
    expect(decideEmailTokenRequest({ lastIssuedAt: null, recentIssuedTimestamps: stamps, now }).allowed).toBe(true);
  });
});
