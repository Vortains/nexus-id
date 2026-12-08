import { randomBytes } from "crypto";
import { prisma } from "./db";
import {
  decideOtpRequest, generateOtpCode, hashOtp, verifyOtp,
  OTP_RESEND_COOLDOWN_MS, OTP_TTL_MS,
} from "@/domain/otp";
import { simulateCall } from "./simulator";
import { demoSurfacesEnabled } from "./demo";

/**
 * Authentication provider abstraction (spec section 7).
 *
 * Intended production sequence:
 *   WhatsApp OTP provider (Mekari Qontak — SIMULATED here, not connected)
 *   -> NEXUS-ID backend verification
 *   -> Firebase Admin SDK custom token generation
 *   -> Firebase signInWithCustomToken()
 *   -> Firebase ID token
 *   -> Application session
 *
 * The Custom Token and the ID Token are different artifacts and are kept
 * conceptually separate in the UI and in the Session record (two refs).
 */
export interface AuthProvider {
  readonly name: string;
  readonly simulated: boolean;
  requestOtp(phone: string): Promise<
    | { ok: true; demoCode?: string; expiresInSeconds: number }
    | { ok: false; error: string; retryAfterSeconds?: number }
  >;
  verifyOtp(phone: string, code: string): Promise<
    | { ok: true; providerUserRef: string }
    | { ok: false; error: "INVALID_CODE" | "EXPIRED" | "TOO_MANY_ATTEMPTS" | "NO_CHALLENGE"; attemptsRemaining?: number }
  >;
  /** Step 3-5 of the sequence: mint a custom token, exchange it for an ID token. */
  createSessionTokens(providerUserRef: string): Promise<{ customTokenRef: string; idTokenRef: string }>;
}

export class MockWhatsAppOtpProvider implements AuthProvider {
  readonly name = "MockWhatsAppOtpProvider (Mekari Qontak simulated — NOT connected)";
  readonly simulated = true;

  async requestOtp(phone: string) {
    // Integration Simulator (V2 Phase 3): an injected fault mode makes the
    // simulated provider fail exactly like a real vendor fault would —
    // the request is rejected before any challenge is created.
    const sim = await simulateCall({
      integrationId: "WHATSAPP_OTP",
      operation: "REQUEST_OTP",
      requestSummary: `Request OTP delivery to a masked WhatsApp number (…${phone.slice(-3)}).`,
    });
    if (sim.outcome !== "SUCCESS") {
      return { ok: false as const, error: `SIMULATED_PROVIDER_${sim.outcome}`, retryAfterSeconds: undefined as number | undefined };
    }
    const now = Date.now();
    const recent = await prisma.otpChallenge.findMany({
      where: { phone, createdAt: { gte: new Date(now - 15 * 60 * 1000) } },
      orderBy: { createdAt: "desc" },
    });
    const latest = recent[0];
    const decision = decideOtpRequest({
      lastResendAvailableAt: latest && !latest.consumed ? latest.resendAvailableAt.getTime() : null,
      recentRequestTimestamps: recent.map((c) => c.createdAt.getTime()),
      now,
    });
    if (!decision.allowed) {
      return { ok: false as const, error: decision.error, retryAfterSeconds: decision.retryAfterSeconds };
    }
    const code = generateOtpCode();
    await prisma.otpChallenge.updateMany({ where: { phone, consumed: false }, data: { consumed: true } });
    await prisma.otpChallenge.create({
      data: {
        phone,
        codeHash: hashOtp(code, phone), // only the hash is stored; the code itself is never logged
        expiresAt: new Date(now + OTP_TTL_MS),
        resendAvailableAt: new Date(now + OTP_RESEND_COOLDOWN_MS),
      },
    });
    // Demo-only: the code is returned so the walkable demo can proceed without
    // a real WhatsApp provider. The UI labels it DEMO ONLY. Never do this in production.
    return { ok: true as const, demoCode: demoSurfacesEnabled() ? code : undefined, expiresInSeconds: OTP_TTL_MS / 1000 };
  }

  async verifyOtp(phone: string, code: string) {
    const challenge = await prisma.otpChallenge.findFirst({
      where: { phone, consumed: false },
      orderBy: { createdAt: "desc" },
    });
    if (!challenge) return { ok: false as const, error: "NO_CHALLENGE" as const };
    const result = verifyOtp(
      {
        codeHash: challenge.codeHash,
        expiresAt: challenge.expiresAt.getTime(),
        attempts: challenge.attempts,
        resendAvailableAt: challenge.resendAvailableAt.getTime(),
        createdAt: challenge.createdAt.getTime(),
      },
      code, phone, Date.now(),
    );
    if (!result.ok) {
      await prisma.otpChallenge.update({ where: { id: challenge.id }, data: { attempts: challenge.attempts + 1 } });
      return { ok: false as const, error: result.error, attemptsRemaining: result.attemptsRemaining };
    }
    await prisma.otpChallenge.update({ where: { id: challenge.id }, data: { consumed: true } });
    return { ok: true as const, providerUserRef: phone };
  }

  async createSessionTokens(providerUserRef: string) {
    // Mock adapter: returns demo references, not real tokens. The Firebase
    // adapter below is the production-shaped implementation of this step.
    // V4 (F-09): references are cryptographically random opaque values.
    // V1–V3 derived the suffix from a base64 encoding of the provider user
    // reference (the phone number), which leaked PII into a token-shaped
    // string and made references predictable. The providerUserRef is used
    // for nothing here now — references must carry no information at all.
    void providerUserRef;
    return {
      customTokenRef: `demo-custom-token:${randomBytes(16).toString("hex")}`,
      idTokenRef: `demo-id-token:${randomBytes(16).toString("hex")}`,
    };
  }
}

/**
 * Production-shaped Firebase adapter. Without credentials it refuses clearly
 * instead of pretending to be connected.
 */
export class FirebaseAuthAdapter implements AuthProvider {
  readonly name = "FirebaseAuthAdapter (Firebase Admin SDK)";
  readonly simulated = false;

  private configured(): boolean {
    return Boolean(process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY);
  }

  async requestOtp(): Promise<never> {
    throw new Error("FirebaseAuthAdapter does not send WhatsApp OTPs; OTP delivery stays with the WhatsApp provider. Use MockWhatsAppOtpProvider in the demo.");
  }

  async verifyOtp(): Promise<never> {
    throw new Error("FirebaseAuthAdapter verifies ID tokens (verifyIdToken with revocation check), not OTP codes. OTP verification happens in the NEXUS-ID backend before a custom token is minted.");
  }

  async createSessionTokens(providerUserRef: string): Promise<{ customTokenRef: string; idTokenRef: string }> {
    if (!this.configured()) {
      throw new Error(
        `Firebase is not configured for this environment, so no custom token was minted for ${providerUserRef}. ` +
        "Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY to enable the real sequence: " +
        "Admin SDK createCustomToken -> signInWithCustomToken -> ID token -> verifyIdToken(revocation check) -> application session.",
      );
    }
    // With credentials present, this is where firebase-admin would be called:
    //   const customToken = await admin.auth().createCustomToken(uid);
    //   // client exchanges it via signInWithCustomToken and returns the ID token
    //   const decoded = await admin.auth().verifyIdToken(idToken, true);
    throw new Error("Firebase credentials are present but the firebase-admin package is intentionally not bundled in the competition prototype.");
  }
}

export function getOtpProvider(): AuthProvider {
  return new MockWhatsAppOtpProvider();
}
