import { createHmac, randomBytes, timingSafeEqual } from "crypto";

/**
 * Email ownership verification tokens (V4, closes F-07).
 *
 * The V1–V3 "magic link" sign-in/link flows performed NO mailbox-ownership
 * proof: submitting an address was enough. The mechanics are now real even
 * though delivery stays simulated:
 *
 *  - A token is 256 bits of cryptographic randomness. Only its
 *    HMAC-SHA-256 digest (keyed by a server-side secret) is stored.
 *  - Tokens are single-use and expire after 15 minutes. Consumption is an
 *    atomic compare-and-set in the service layer, so a replayed or
 *    concurrently double-spent token succeeds exactly zero extra times.
 *  - Issuance is rate-limited per address (cooldown + window cap), and a
 *    fresh issuance supersedes (consumes) all earlier unconsumed tokens
 *    for the same address and purpose.
 *  - Verification compares digests in constant time.
 *
 * The raw token is never logged and never written to the audit trail. In
 * demo mode it is surfaced in the UI under a DEMO ONLY label — the exact
 * pattern the OTP flow uses — because no mailbox exists to deliver it to.
 */

export const EMAIL_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const EMAIL_TOKEN_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
export const EMAIL_TOKEN_MAX_PER_WINDOW = 5;
export const EMAIL_TOKEN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export type EmailTokenPurpose = "SIGNIN" | "LINK";

let secretWarned = false;
export function emailVerificationSecret(): string {
  const fromEnv = process.env.EMAIL_VERIFICATION_SECRET;
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  if (!secretWarned) {
    secretWarned = true;
    console.warn(
      "[nexus-id] EMAIL_VERIFICATION_SECRET is not set (or shorter than 16 chars): using the built-in DEV-ONLY fallback secret. " +
      "Set EMAIL_VERIFICATION_SECRET in the environment for any non-demo deployment.",
    );
  }
  return "nexus-id-dev-only-email-verification-secret";
}

/** 256-bit opaque token. This value is a credential: never log it. */
export function generateEmailToken(): string {
  return randomBytes(32).toString("hex");
}

/** Only this digest is ever persisted. */
export function hashEmailToken(token: string): string {
  return hashEmailTokenWithSecret(token, emailVerificationSecret());
}

/** The HMAC construction itself, with the secret made explicit (testable). */
export function hashEmailTokenWithSecret(token: string, secret: string): string {
  return createHmac("sha256", secret).update(token).digest("hex");
}

/** Timing-safe comparison of two hex digests. */
export function emailTokenHashesEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export type EmailTokenRequestDecision =
  | { allowed: true }
  | { allowed: false; error: "COOLDOWN" | "RATE_LIMITED"; retryAfterSeconds: number };

/** Cooldown + per-address issuance cap, mirroring the OTP request policy. */
export function decideEmailTokenRequest(args: {
  lastIssuedAt: number | null;
  recentIssuedTimestamps: number[];
  now: number;
}): EmailTokenRequestDecision {
  if (args.lastIssuedAt !== null && args.now < args.lastIssuedAt + EMAIL_TOKEN_RESEND_COOLDOWN_MS) {
    return {
      allowed: false, error: "COOLDOWN",
      retryAfterSeconds: Math.ceil((args.lastIssuedAt + EMAIL_TOKEN_RESEND_COOLDOWN_MS - args.now) / 1000),
    };
  }
  const inWindow = args.recentIssuedTimestamps.filter((t) => args.now - t < EMAIL_TOKEN_WINDOW_MS);
  if (inWindow.length >= EMAIL_TOKEN_MAX_PER_WINDOW) {
    const oldest = Math.min(...inWindow);
    return {
      allowed: false, error: "RATE_LIMITED",
      retryAfterSeconds: Math.ceil((oldest + EMAIL_TOKEN_WINDOW_MS - args.now) / 1000),
    };
  }
  return { allowed: true };
}
