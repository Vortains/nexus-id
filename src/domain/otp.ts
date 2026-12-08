import { createHmac, randomInt, timingSafeEqual } from "crypto";

export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_REQUESTS_PER_WINDOW = 5;
export const OTP_REQUEST_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export function generateOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/**
 * V4 (F-10): the OTP secret. Codes are stored as HMAC-SHA-256 digests keyed
 * by a server-side secret from the environment (`OTP_HMAC_SECRET`), so a
 * database leak alone no longer lets an attacker brute-force 6-digit codes
 * offline (the V1–V3 construction was a fast, unsalted SHA-256). The
 * fallback below exists ONLY so the local demo runs without configuration;
 * it is publicly known, protects nothing, and must never be used outside
 * the demo. A warning is logged once when it is in effect.
 */
let otpSecretWarned = false;
export function otpHmacSecret(): string {
  const fromEnv = process.env.OTP_HMAC_SECRET;
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  if (!otpSecretWarned) {
    otpSecretWarned = true;
    console.warn(
      "[nexus-id] OTP_HMAC_SECRET is not set (or shorter than 16 chars): using the built-in DEV-ONLY fallback secret. " +
      "Set OTP_HMAC_SECRET in the environment for any non-demo deployment.",
    );
  }
  return "nexus-id-dev-only-otp-hmac-secret";
}

/**
 * HMAC-SHA-256 of `phone:code` under the server secret (F-10). The phone
 * stays in the message so a code issued for one number can never verify
 * against another. Only this digest is ever persisted or logged; the
 * plaintext code is demo-display only.
 */
export function hashOtp(code: string, phone: string): string {
  return hashOtpWithSecret(code, phone, otpHmacSecret());
}

/** The HMAC construction itself, with the secret made explicit (testable). */
export function hashOtpWithSecret(code: string, phone: string, secret: string): string {
  return createHmac("sha256", secret).update(`${phone}:${code}`).digest("hex");
}

/** Timing-safe comparison of two hex hashes. */
export function hashesEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export interface OtpChallengeState {
  codeHash: string;
  expiresAt: number;
  attempts: number;
  resendAvailableAt: number;
  createdAt: number;
}

export type OtpVerifyResult =
  | { ok: true }
  | { ok: false; error: "INVALID_CODE" | "EXPIRED" | "TOO_MANY_ATTEMPTS"; attemptsRemaining: number };

export function verifyOtp(challenge: OtpChallengeState, submittedCode: string, phone: string, now: number): OtpVerifyResult {
  if (now > challenge.expiresAt) return { ok: false, error: "EXPIRED", attemptsRemaining: 0 };
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, error: "TOO_MANY_ATTEMPTS", attemptsRemaining: 0 };
  const submittedHash = hashOtp(submittedCode, phone);
  if (!hashesEqual(submittedHash, challenge.codeHash)) {
    return { ok: false, error: "INVALID_CODE", attemptsRemaining: OTP_MAX_ATTEMPTS - challenge.attempts - 1 };
  }
  return { ok: true };
}

export type OtpRequestDecision =
  | { allowed: true }
  | { allowed: false; error: "COOLDOWN" | "RATE_LIMITED"; retryAfterSeconds: number };

/** Cooldown + basic per-phone rate limiting simulation for OTP requests. */
export function decideOtpRequest(args: {
  lastResendAvailableAt: number | null;
  recentRequestTimestamps: number[];
  now: number;
}): OtpRequestDecision {
  if (args.lastResendAvailableAt !== null && args.now < args.lastResendAvailableAt) {
    return { allowed: false, error: "COOLDOWN", retryAfterSeconds: Math.ceil((args.lastResendAvailableAt - args.now) / 1000) };
  }
  const inWindow = args.recentRequestTimestamps.filter((t) => args.now - t < OTP_REQUEST_WINDOW_MS);
  if (inWindow.length >= OTP_MAX_REQUESTS_PER_WINDOW) {
    const oldest = Math.min(...inWindow);
    return { allowed: false, error: "RATE_LIMITED", retryAfterSeconds: Math.ceil((oldest + OTP_REQUEST_WINDOW_MS - args.now) / 1000) };
  }
  return { allowed: true };
}

export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, "");
  if (/^\+62\d{8,13}$/.test(digits)) return digits;
  if (/^08\d{8,12}$/.test(digits)) return `+62${digits.slice(1)}`;
  if (/^62\d{8,13}$/.test(digits)) return `+${digits}`;
  return null;
}