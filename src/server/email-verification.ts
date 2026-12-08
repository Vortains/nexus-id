import { prisma } from "./db";
import { audit } from "./services";
import {
  decideEmailTokenRequest, emailTokenHashesEqual, generateEmailToken, hashEmailToken,
  EMAIL_TOKEN_TTL_MS, EMAIL_TOKEN_WINDOW_MS, type EmailTokenPurpose,
} from "@/domain/email-verification";
import { tooManyRequests, unauthorized } from "@/domain/errors";
import { demoSurfacesEnabled } from "./demo";

/**
 * Email verification token service (V4, F-07).
 *
 * Delivery is SIMULATED: no email leaves this system. In demo mode the raw
 * token is returned to the caller so the UI can present it under a DEMO
 * ONLY label (the same pattern as the OTP demo code). The verification
 * mechanics — single use, expiry, supersession, rate limits, atomic
 * consumption — are real and are what a production mailbox delivery would
 * plug into unchanged.
 *
 * The raw token and its digest are never written to logs or audit details.
 */

export async function issueEmailVerificationToken(args: {
  email: string;
  purpose: EmailTokenPurpose;
  userId?: string | null;
  actor?: string;
}): Promise<{ expiresInSeconds: number; demoToken: string | null }> {
  const now = Date.now();
  const recent = await prisma.emailVerificationToken.findMany({
    where: { email: args.email, purpose: args.purpose, createdAt: { gte: new Date(now - EMAIL_TOKEN_WINDOW_MS) } },
    orderBy: { createdAt: "desc" },
  });
  // The resend cooldown guards an OUTSTANDING token (same rule as OTP): once
  // a token has been consumed by a successful verification, signing in again
  // is a fresh request, not a resend. The window cap counts every issuance.
  const outstanding = recent.find((t) => t.consumedAt === null);
  const decision = decideEmailTokenRequest({
    lastIssuedAt: outstanding?.createdAt.getTime() ?? null,
    recentIssuedTimestamps: recent.map((t) => t.createdAt.getTime()),
    now,
  });
  if (!decision.allowed) {
    throw tooManyRequests(
      decision.error === "COOLDOWN" ? "EMAIL_TOKEN_COOLDOWN" : "EMAIL_TOKEN_RATE_LIMITED",
      `Please wait ${decision.retryAfterSeconds} seconds before requesting another verification link for this address.`,
    );
  }
  // A fresh issuance supersedes every earlier unconsumed token for the same
  // address + purpose (+ account, for LINK): at most one live token exists.
  await prisma.emailVerificationToken.updateMany({
    where: { email: args.email, purpose: args.purpose, userId: args.userId ?? undefined, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  const token = generateEmailToken();
  await prisma.emailVerificationToken.create({
    data: {
      email: args.email,
      purpose: args.purpose,
      userId: args.userId ?? null,
      tokenHash: hashEmailToken(token),
      expiresAt: new Date(now + EMAIL_TOKEN_TTL_MS),
    },
  });
  await audit(args.purpose === "SIGNIN" ? "AUTH_EMAIL_TOKEN_ISSUED" : "EMAIL_LINK_TOKEN_ISSUED", {
    userId: args.userId ?? null,
    actor: args.actor ?? "USER",
    status: "INFO",
    detail: `Single-use email verification token issued for purpose ${args.purpose} (delivery simulated; token not recorded).`,
  });
  return {
    expiresInSeconds: EMAIL_TOKEN_TTL_MS / 1000,
    // Demo-only surfacing, exactly like the OTP demo code: without it the
    // walkable demo could not proceed, since no mailbox exists. The UI
    // labels it DEMO ONLY. Never return the token outside demo mode.
    demoToken: demoSurfacesEnabled() ? token : null,
  };
}

/**
 * Verify and consume a token. Consumption is an atomic compare-and-set
 * (`updateMany` guarded on `consumedAt: null`): if two requests race with
 * the same token, exactly one observes count = 1. A replay after success
 * finds no unconsumed row and is rejected.
 */
export async function consumeEmailVerificationToken(args: {
  email: string;
  purpose: EmailTokenPurpose;
  token: string;
  userId?: string | null;
}): Promise<void> {
  const invalid = () => unauthorized("EMAIL_TOKEN_INVALID", "This verification link is invalid or has already been used. Request a new one.");
  const row = await prisma.emailVerificationToken.findFirst({
    where: {
      email: args.email, purpose: args.purpose, consumedAt: null,
      ...(args.userId !== undefined ? { userId: args.userId } : {}),
    },
    orderBy: { createdAt: "desc" },
  });
  if (!row) throw invalid();
  if (row.expiresAt.getTime() <= Date.now()) {
    // Burn the expired token so it can never be revived, then reject.
    await prisma.emailVerificationToken.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    throw unauthorized("EMAIL_TOKEN_EXPIRED", "This verification link has expired. Request a new one.");
  }
  if (!emailTokenHashesEqual(hashEmailToken(args.token), row.tokenHash)) throw invalid();
  const consumed = await prisma.emailVerificationToken.updateMany({
    where: { id: row.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  if (consumed.count !== 1) throw invalid(); // lost a concurrent race / replay
  // LINK tokens are bound to the issuing account: the lookup above filters
  // on userId, so a token issued for account A is invisible (and therefore
  // unverifiable) in account B's verify call.
}
