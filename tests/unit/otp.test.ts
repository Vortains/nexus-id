import { describe, expect, it } from "vitest";
import {
  decideOtpRequest, hashOtp, normalizePhone, verifyOtp,
  OTP_MAX_ATTEMPTS, OTP_RESEND_COOLDOWN_MS, OTP_TTL_MS, type OtpChallengeState,
} from "@/domain/otp";

const PHONE = "+6281234567890";
const challenge = (code: string, over: Partial<OtpChallengeState> = {}): OtpChallengeState => ({
  codeHash: hashOtp(code, PHONE),
  expiresAt: 1_000 + OTP_TTL_MS,
  attempts: 0,
  resendAvailableAt: 1_000 + OTP_RESEND_COOLDOWN_MS,
  createdAt: 1_000,
  ...over,
});

describe("verifyOtp", () => {
  it("accepts the correct code", () => {
    expect(verifyOtp(challenge("123456"), "123456", PHONE, 2_000).ok).toBe(true);
  });
  it("rejects an invalid code and reports attempts remaining", () => {
    const r = verifyOtp(challenge("123456"), "000000", PHONE, 2_000);
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.error).toBe("INVALID_CODE"); expect(r.attemptsRemaining).toBe(OTP_MAX_ATTEMPTS - 1); }
  });
  it("rejects an expired code even when correct", () => {
    const r = verifyOtp(challenge("123456"), "123456", PHONE, 1_000 + OTP_TTL_MS + 1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("EXPIRED");
  });
  it("rejects after too many attempts", () => {
    const r = verifyOtp(challenge("123456", { attempts: OTP_MAX_ATTEMPTS }), "123456", PHONE, 2_000);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("TOO_MANY_ATTEMPTS");
  });
  it("hashes differ per phone so a code cannot be replayed across numbers", () => {
    expect(hashOtp("123456", PHONE)).not.toBe(hashOtp("123456", "+6289999999999"));
  });
});

describe("decideOtpRequest (cooldown + rate limit)", () => {
  it("allows a first request", () => {
    expect(decideOtpRequest({ lastResendAvailableAt: null, recentRequestTimestamps: [], now: 10_000 }).allowed).toBe(true);
  });
  it("blocks during the resend cooldown", () => {
    const r = decideOtpRequest({ lastResendAvailableAt: 40_000, recentRequestTimestamps: [10_000], now: 20_000 });
    expect(r.allowed).toBe(false);
    if (!r.allowed) { expect(r.error).toBe("COOLDOWN"); expect(r.retryAfterSeconds).toBe(20); }
  });
  it("rate limits after 5 requests in the window", () => {
    const stamps = [0, 60_000, 120_000, 180_000, 240_000];
    const r = decideOtpRequest({ lastResendAvailableAt: null, recentRequestTimestamps: stamps, now: 300_000 });
    expect(r.allowed).toBe(false);
    if (!r.allowed) expect(r.error).toBe("RATE_LIMITED");
  });
});

describe("normalizePhone", () => {
  it("converts local Indonesian format to +62", () => {
    expect(normalizePhone("0812 3456 7890")).toBe("+6281234567890");
  });
  it("accepts +62 format", () => {
    expect(normalizePhone("+6281234567890")).toBe("+6281234567890");
  });
  it("rejects garbage", () => {
    expect(normalizePhone("12345")).toBeNull();
  });
});
