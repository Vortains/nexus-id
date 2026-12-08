import { createHash, createHmac } from "crypto";
import { describe, expect, it } from "vitest";
import { hashOtp, hashOtpWithSecret, verifyOtp, OTP_TTL_MS, type OtpChallengeState } from "@/domain/otp";

/**
 * V4 (F-10): OTP digests are HMAC-SHA-256 keyed by a server-side secret,
 * not the V1–V3 fast unsalted SHA-256(phone:code). These tests pin the
 * construction: an attacker with the database (and therefore the digests)
 * but without the secret cannot brute-force 6-digit codes offline, and a
 * tampered stored digest never verifies.
 *
 * The secret is passed explicitly (hashOtpWithSecret) so the construction
 * is verified deterministically; hashOtp itself resolves the secret from
 * the OTP_HMAC_SECRET environment variable (see otpHmacSecret).
 */

const PHONE = "+6281234567890";
const SECRET_A = "unit-test-secret-alpha-0123456789";
const SECRET_B = "unit-test-secret-bravo-0123456789";

describe("hashOtp (F-10 HMAC construction)", () => {
  it("is not the legacy unsalted SHA-256 of phone:code", () => {
    const legacy = createHash("sha256").update(`${PHONE}:123456`).digest("hex");
    expect(hashOtp("123456", PHONE)).not.toBe(legacy);
    expect(hashOtpWithSecret("123456", PHONE, SECRET_A)).not.toBe(legacy);
  });

  it("equals HMAC-SHA-256(phone:code) under the key", () => {
    const expected = createHmac("sha256", SECRET_A).update(`${PHONE}:123456`).digest("hex");
    expect(hashOtpWithSecret("123456", PHONE, SECRET_A)).toBe(expected);
  });

  it("changes when the server secret changes (digests are useless without it)", () => {
    expect(hashOtpWithSecret("123456", PHONE, SECRET_A)).not.toBe(hashOtpWithSecret("123456", PHONE, SECRET_B));
  });

  it("binds the code to the phone number", () => {
    expect(hashOtpWithSecret("123456", PHONE, SECRET_A)).not.toBe(hashOtpWithSecret("123456", "+6289999999999", SECRET_A));
  });
});

describe("verifyOtp against HMAC digests", () => {
  const challenge = (codeHash: string): OtpChallengeState => ({
    codeHash,
    expiresAt: 1_000 + OTP_TTL_MS,
    attempts: 0,
    resendAvailableAt: 1_000,
    createdAt: 1_000,
  });

  it("accepts the correct code under the active secret", () => {
    expect(verifyOtp(challenge(hashOtp("654321", PHONE)), "654321", PHONE, 2_000).ok).toBe(true);
  });

  it("rejects when the stored digest was tampered with (one hex char flipped)", () => {
    const good = hashOtp("654321", PHONE);
    const tampered = (good.startsWith("0") ? "1" : "0") + good.slice(1);
    const r = verifyOtp(challenge(tampered), "654321", PHONE, 2_000);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("INVALID_CODE");
  });

  it("rejects a digest computed under a different secret", () => {
    const foreign = hashOtpWithSecret("654321", PHONE, "attacker-controlled-secret-value");
    // verifyOtp hashes the submission under the ACTIVE secret; a digest
    // produced under any other key cannot match.
    const active = hashOtp("654321", PHONE);
    expect(foreign).not.toBe(active);
    const r = verifyOtp(challenge(foreign), "654321", PHONE, 2_000);
    expect(r.ok).toBe(false);
  });
});
