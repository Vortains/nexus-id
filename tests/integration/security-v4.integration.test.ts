import { createHash } from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { createSession } from "@/server/services";
import { MockWhatsAppOtpProvider } from "@/server/auth";
import { hashEmailToken } from "@/domain/email-verification";
import { hashOtp } from "@/domain/otp";
import { POST as emailRequestPOST } from "@/app/api/auth/email/request/route";
import { POST as emailVerifyPOST } from "@/app/api/auth/email/verify/route";
import { POST as linkEmailPOST } from "@/app/api/me/link/email/route";
import { POST as linkEmailVerifyPOST } from "@/app/api/me/link/email/verify/route";

/**
 * V4 security regression suite — closes F-07, F-09, F-10.
 *
 *   F-07  email ownership verification: single-use tokens gate BOTH email
 *         sign-in and portal email linking. Wrong / expired / superseded /
 *         replayed tokens are rejected; issuance is rate-limited; a token
 *         consumed concurrently succeeds exactly once; LINK tokens are
 *         bound to the issuing account.
 *   F-09  mock adapter token references are cryptographically random and
 *         carry no PII-derived material.
 *   F-10  OTP challenges store HMAC-SHA-256 digests; a tampered stored
 *         digest never verifies.
 *
 * Calls the REAL route handlers against the demo database
 * (run `npm run db:setup` first).
 */

const stamp = Date.now().toString(36);
const email = (tag: string) => `v4.${tag}.${stamp}@example.id`;

function req(url: string, opts: { token?: string; body?: unknown } = {}): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.token) headers.cookie = `nexus-session=${opts.token}`;
  return new Request(url, {
    method: "POST",
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

async function requestSigninToken(addr: string): Promise<string> {
  const res = await emailRequestPOST(req("http://test/api/auth/email/request", { body: { email: addr } }));
  expect(res.status).toBe(200);
  const body = (await res.json()) as { demoToken: string | null };
  expect(body.demoToken).toBeTruthy();
  return body.demoToken!;
}

let linkUserId = "";
let linkUserToken = "";
let otherUserId = "";
let otherUserToken = "";

beforeAll(async () => {
  process.env.NEXUS_DEMO_MODE = "true"; // demo-token surfacing, as in the running demo
  // Link fixture: a WhatsApp-only account (no EMAIL provider yet), so the
  // two-step link flow can run end to end.
  const linkUser = await prisma.user.create({
    data: { displayName: "V4 Link User", identityStatus: "VERIFIED", role: "USER", phone: "+628990000556", email: null },
  });
  await prisma.identityProvider.create({ data: { userId: linkUser.id, type: "WHATSAPP", externalId: "+628990000556", verified: true } });
  for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
    await prisma.consentRecord.create({ data: { userId: linkUser.id, purpose, status: "NOT_SET", version: 1 } });
  }
  const linkSession = await createSession(linkUser.id, "WHATSAPP_OTP");
  linkUserId = linkUser.id; linkUserToken = linkSession.token;

  // Other fixture: an unrelated account used for the token-binding test.
  const other = await prisma.user.create({
    data: { displayName: "V4 Other User", identityStatus: "VERIFIED", role: "USER", email: email("fixture-other") },
  });
  await prisma.identityProvider.create({ data: { userId: other.id, type: "EMAIL", externalId: other.email!, verified: true } });
  for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
    await prisma.consentRecord.create({ data: { userId: other.id, purpose, status: "NOT_SET", version: 1 } });
  }
  const otherSession = await createSession(other.id, "EMAIL");
  otherUserId = other.id; otherUserToken = otherSession.token;
});

afterAll(async () => {
  await prisma.emailVerificationToken.deleteMany({ where: { email: { contains: stamp } } });
  await prisma.user.deleteMany({ where: { email: { contains: stamp } } });
  await prisma.user.deleteMany({ where: { phone: { in: ["+628990000556", "+628990000557"] } } });
  await prisma.otpChallenge.deleteMany({ where: { phone: "+628990000777" } });
});

describe("F-07: email sign-in is gated by single-use token verification", () => {
  it("issues no session at request time; verify with the token signs in and creates a verified provider", async () => {
    const addr = email("signin");
    const res = await emailRequestPOST(req("http://test/api/auth/email/request", { body: { email: addr } }));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull(); // no session yet
    const { demoToken } = (await res.json()) as { demoToken: string };
    expect(await prisma.user.findUnique({ where: { email: addr } })).toBeNull(); // no account yet

    const wrong = await emailVerifyPOST(req("http://test/api/auth/email/verify", {
      body: { email: addr, token: "f".repeat(64), displayName: "V4 Signin" },
    }));
    expect(wrong.status).toBe(401);

    const ok = await emailVerifyPOST(req("http://test/api/auth/email/verify", {
      body: { email: addr, token: demoToken, displayName: "V4 Signin" },
    }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toContain("nexus-session=");
    const user = await prisma.user.findUnique({ where: { email: addr }, include: { providers: true } });
    expect(user).not.toBeNull();
    expect(user!.providers.find((p) => p.type === "EMAIL")?.verified).toBe(true);
  });

  it("rejects replay of a consumed token", async () => {
    const addr = email("replay");
    const token = await requestSigninToken(addr);
    const first = await emailVerifyPOST(req("http://test/api/auth/email/verify", { body: { email: addr, token } }));
    expect(first.status).toBe(200);
    const second = await emailVerifyPOST(req("http://test/api/auth/email/verify", { body: { email: addr, token } }));
    expect(second.status).toBe(401);
    const body = (await second.json()) as { code: string };
    expect(body.code).toBe("EMAIL_TOKEN_INVALID");
  });

  it("rejects an expired token", async () => {
    const addr = email("expired");
    const raw = "e".repeat(64);
    await prisma.emailVerificationToken.create({
      data: {
        email: addr, purpose: "SIGNIN", tokenHash: hashEmailToken(raw),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const res = await emailVerifyPOST(req("http://test/api/auth/email/verify", { body: { email: addr, token: raw } }));
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("EMAIL_TOKEN_EXPIRED");
    expect(await prisma.user.findUnique({ where: { email: addr } })).toBeNull();
  });

  it("a new issuance supersedes the previous token", async () => {
    const addr = email("supersede");
    const first = await requestSigninToken(addr);
    // Age the outstanding token past the resend cooldown, then re-issue.
    await prisma.emailVerificationToken.updateMany({
      where: { email: addr, consumedAt: null },
      data: { createdAt: new Date(Date.now() - 31_000) },
    });
    const second = await requestSigninToken(addr);
    expect(second).not.toBe(first);
    const stale = await emailVerifyPOST(req("http://test/api/auth/email/verify", { body: { email: addr, token: first } }));
    expect(stale.status).toBe(401);
    const fresh = await emailVerifyPOST(req("http://test/api/auth/email/verify", { body: { email: addr, token: second } }));
    expect(fresh.status).toBe(200);
  });

  it("rate-limits issuance: cooldown for an outstanding token, window cap overall", async () => {
    const addr = email("cooldown");
    await requestSigninToken(addr);
    const again = await emailRequestPOST(req("http://test/api/auth/email/request", { body: { email: addr } }));
    expect(again.status).toBe(429);
    expect(((await again.json()) as { code: string }).code).toBe("EMAIL_TOKEN_COOLDOWN");

    const capped = email("ratelimit");
    const now = Date.now();
    for (let i = 0; i < 5; i++) {
      await prisma.emailVerificationToken.create({
        data: {
          email: capped, purpose: "SIGNIN", tokenHash: hashEmailToken(`seed-${i}`),
          createdAt: new Date(now - (i + 1) * 120_000), expiresAt: new Date(now + 60_000),
          consumedAt: new Date(now - i * 120_000),
        },
      });
    }
    const res = await emailRequestPOST(req("http://test/api/auth/email/request", { body: { email: capped } }));
    expect(res.status).toBe(429);
    expect(((await res.json()) as { code: string }).code).toBe("EMAIL_TOKEN_RATE_LIMITED");
  });

  it("concurrent double-spend of one token succeeds exactly once", async () => {
    const addr = email("race");
    const token = await requestSigninToken(addr);
    const [r1, r2] = await Promise.all([
      emailVerifyPOST(req("http://test/api/auth/email/verify", { body: { email: addr, token, displayName: "V4 Race" } })),
      emailVerifyPOST(req("http://test/api/auth/email/verify", { body: { email: addr, token, displayName: "V4 Race" } })),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 401]);
    const users = await prisma.user.findMany({ where: { email: addr } });
    expect(users).toHaveLength(1);
    const sessions = await prisma.session.count({ where: { userId: users[0].id } });
    expect(sessions).toBe(1);
  });
});

describe("F-07: portal email linking is gated by an account-bound token", () => {
  it("link completes only after token consumption; replay is rejected", async () => {
    const addr = email("linktarget");
    const res = await linkEmailPOST(req("http://test/api/me/link/email", { token: linkUserToken, body: { email: addr } }));
    expect(res.status).toBe(200);
    const { demoToken } = (await res.json()) as { demoToken: string };
    expect(demoToken).toBeTruthy();
    // Not linked yet — the request alone must not link anything.
    expect(await prisma.identityProvider.findFirst({ where: { userId: linkUserId, type: "EMAIL", externalId: addr } })).toBeNull();

    const wrong = await linkEmailVerifyPOST(req("http://test/api/me/link/email/verify", {
      token: linkUserToken, body: { email: addr, token: "a".repeat(64) },
    }));
    expect(wrong.status).toBe(401);
    expect(await prisma.identityProvider.findFirst({ where: { userId: linkUserId, type: "EMAIL", externalId: addr } })).toBeNull();

    const ok = await linkEmailVerifyPOST(req("http://test/api/me/link/email/verify", {
      token: linkUserToken, body: { email: addr, token: demoToken },
    }));
    expect(ok.status).toBe(200);
    const provider = await prisma.identityProvider.findFirst({ where: { userId: linkUserId, type: "EMAIL", externalId: addr } });
    expect(provider?.verified).toBe(true);

    const replay = await linkEmailVerifyPOST(req("http://test/api/me/link/email/verify", {
      token: linkUserToken, body: { email: addr, token: demoToken },
    }));
    expect(replay.status).toBe(401);
  });

  it("a LINK token issued to one account cannot be consumed by another", async () => {
    // Fresh WhatsApp-only account issues the token (the shared link fixture
    // already owns an email provider after the previous test).
    const fresh = await prisma.user.create({
      data: { displayName: "V4 Bind User", identityStatus: "VERIFIED", role: "USER", phone: "+628990000557", email: null },
    });
    await prisma.identityProvider.create({ data: { userId: fresh.id, type: "WHATSAPP", externalId: "+628990000557", verified: true } });
    for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
      await prisma.consentRecord.create({ data: { userId: fresh.id, purpose, status: "NOT_SET", version: 1 } });
    }
    const { token: freshToken } = await createSession(fresh.id, "WHATSAPP_OTP");
    const addr = email("bound");
    const res = await linkEmailPOST(req("http://test/api/me/link/email", { token: freshToken, body: { email: addr } }));
    expect(res.status).toBe(200);
    const { demoToken } = (await res.json()) as { demoToken: string };
    const foreign = await linkEmailVerifyPOST(req("http://test/api/me/link/email/verify", {
      token: otherUserToken, body: { email: addr, token: demoToken },
    }));
    expect(foreign.status).toBe(401);
    // And the token is still unconsumed for its rightful owner.
    const row = await prisma.emailVerificationToken.findFirst({
      where: { email: addr, purpose: "LINK" }, orderBy: { createdAt: "desc" },
    });
    expect(row?.consumedAt).toBeNull();
    expect(row?.userId).toBe(fresh.id);
    void otherUserId;
  });
});

describe("F-09: mock adapter token references are opaque and PII-free", () => {
  it("references are random hex, unique per call, and contain no phone-derived material", async () => {
    const provider = new MockWhatsAppOtpProvider();
    const phone = "+6281234567890";
    const legacySuffix = Buffer.from(phone).toString("base64url").slice(0, 8);
    const a = await provider.createSessionTokens(phone);
    const b = await provider.createSessionTokens(phone);
    for (const ref of [a.customTokenRef, a.idTokenRef, b.customTokenRef, b.idTokenRef]) {
      expect(ref).toMatch(/^demo-(custom|id)-token:[0-9a-f]{32}$/);
      expect(ref).not.toContain(legacySuffix);
    }
    expect(new Set([a.customTokenRef, a.idTokenRef, b.customTokenRef, b.idTokenRef]).size).toBe(4);
  });
});

describe("F-10: OTP verification against HMAC digests", () => {
  it("stores an HMAC digest (not the legacy SHA-256) and rejects verification after the stored digest is tampered", async () => {
    const provider = new MockWhatsAppOtpProvider();
    const phone = "+628990000777";
    const issued = await provider.requestOtp(phone);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    const code = issued.demoCode!;
    expect(code).toBeTruthy();
    const challenge = await prisma.otpChallenge.findFirst({ where: { phone, consumed: false } });
    expect(challenge).not.toBeNull();
    expect(challenge!.codeHash).toBe(hashOtp(code, phone));
    expect(challenge!.codeHash).not.toBe(createHash("sha256").update(`${phone}:${code}`).digest("hex"));

    // Tamper: flip one hex character of the stored digest.
    const flipped = (challenge!.codeHash.startsWith("0") ? "1" : "0") + challenge!.codeHash.slice(1);
    await prisma.otpChallenge.update({ where: { id: challenge!.id }, data: { codeHash: flipped } });
    const res = await provider.verifyOtp(phone, code);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe("INVALID_CODE");
  });
});
