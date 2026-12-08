import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { audit, createSession, processSyncEvent, verifyAuditChain } from "@/server/services";
import { hashSessionToken } from "@/server/session";
import { getSimulationMode, setSimulationMode } from "@/server/simulator";
import { MockWhatsAppOtpProvider } from "@/server/auth";
import { GET as accountsGET } from "@/app/api/accounts/route";
import { GET as sessionGET } from "@/app/api/session/route";
import { POST as consentPOST } from "@/app/api/consent/route";
import { POST as consentRevokePOST } from "@/app/api/consent/revoke/route";
import { POST as linkCbnPOST } from "@/app/api/accounts/[id]/link-cbn/route";

/**
 * V2 security regression suite (Phase 6 of the V2 upgrade). These tests call
 * the REAL route handlers with REAL server-side sessions against the demo
 * database (run `npm run db:setup` first). They cover the audit findings
 * closed in V2:
 *   1. unauthenticated admin access          (F-03)
 *   2. forged admin role header              (F-01)
 *   3. cross-account consent modification    (F-02)
 *   4. expired session access                (F-05)
 *   5. audit hash-chain tampering            (F-06)
 *   6. integration timeout and recovery      (Phase 3 simulator)
 *   8. consent revocation -> downstream sync (route level)
 * (7, the full browser journey, lives in tests/e2e/demo-scenario.spec.ts.)
 */

const stamp = Date.now().toString(36);
let adminId = "";
let userAId = "";
let userBId = "";
let adminToken = "";
let userAToken = "";

function req(url: string, opts: { method?: string; token?: string; headers?: Record<string, string>; body?: unknown } = {}): Request {
  const headers: Record<string, string> = { "content-type": "application/json", ...(opts.headers ?? {}) };
  if (opts.token) headers.cookie = `nexus-session=${opts.token}`;
  return new Request(url, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

async function makeUser(name: string, role: "USER" | "ADMIN") {
  const user = await prisma.user.create({
    data: {
      displayName: name, identityStatus: "VERIFIED", role,
      email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}.${stamp}@v2test.demo`,
    },
  });
  await prisma.identityProvider.create({ data: { userId: user.id, type: "EMAIL", externalId: user.email!, verified: true } });
  for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
    await prisma.consentRecord.create({ data: { userId: user.id, purpose, status: "NOT_SET", version: 1 } });
  }
  const { session, token } = await createSession(user.id, "EMAIL");
  void session;
  return { id: user.id, token };
}

beforeAll(async () => {
  const admin = await makeUser("V2 Test Admin", "ADMIN");
  adminId = admin.id; adminToken = admin.token;
  const a = await makeUser("V2 Test UserA", "USER");
  userAId = a.id; userAToken = a.token;
  const b = await makeUser("V2 Test UserB", "USER");
  userBId = b.id;
});

afterAll(async () => {
  // Reset every simulator mode the suite touched, then remove fixtures.
  // (User deletion cascades providers, consents, sessions, entitlements.)
  for (const id of ["WHATSAPP_OTP", "FIREBASE_AUTH", "CBN_VERIFICATION", "DICBN", "DRAMAHITS", "PASARGAMES"] as const) {
    if ((await getSimulationMode(id)) !== "NORMAL") await setSimulationMode(id, "NORMAL", "SYSTEM");
  }
  await prisma.syncEvent.deleteMany({ where: { userId: { in: [userAId, userBId, adminId] } } });
  await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId, adminId] } } });
  await prisma.otpChallenge.deleteMany({ where: { phone: "+628990000001" } });
});

describe("F-03: admin read endpoints require an authenticated ADMIN session", () => {
  it("rejects unauthenticated access with 401", async () => {
    const res = await accountsGET(req("http://test/api/accounts"));
    expect(res.status).toBe(401);
  });
  it("rejects an authenticated non-admin with 403", async () => {
    const res = await accountsGET(req("http://test/api/accounts", { token: userAToken }));
    expect(res.status).toBe(403);
  });
  it("allows an authenticated admin", async () => {
    const res = await accountsGET(req("http://test/api/accounts", { token: adminToken }));
    expect(res.status).toBe(200);
  });
});

describe("F-01: forged client role assertions are ignored", () => {
  it("x-nexus-role: ADMIN header without a session is rejected (401)", async () => {
    const res = await accountsGET(req("http://test/api/accounts", { headers: { "x-nexus-role": "ADMIN" } }));
    expect(res.status).toBe(401);
  });
  it("x-nexus-role: ADMIN header on a USER session does not elevate it (403)", async () => {
    const res = await accountsGET(req("http://test/api/accounts", { token: userAToken, headers: { "x-nexus-role": "ADMIN" } }));
    expect(res.status).toBe(403);
  });
});

describe("F-02: consent mutations enforce ownership", () => {
  it("a user cannot modify another account's consent (403) and nothing changes", async () => {
    const res = await consentPOST(req("http://test/api/consent", {
      method: "POST", token: userAToken,
      body: { userId: userBId, purpose: "MARKETING_COMMUNICATION", granted: true },
    }));
    expect(res.status).toBe(403);
    const record = await prisma.consentRecord.findUnique({
      where: { userId_purpose: { userId: userBId, purpose: "MARKETING_COMMUNICATION" } },
    });
    expect(record?.status).toBe("NOT_SET");
  });
  it("an unauthenticated consent mutation is rejected (401)", async () => {
    const res = await consentPOST(req("http://test/api/consent", {
      method: "POST",
      body: { userId: userAId, purpose: "MARKETING_COMMUNICATION", granted: true },
    }));
    expect(res.status).toBe(401);
  });
  it("the owner can update their own consent (200)", async () => {
    const res = await consentPOST(req("http://test/api/consent", {
      method: "POST", token: userAToken,
      body: { userId: userAId, purpose: "PROFILE_LINKING", granted: true },
    }));
    expect(res.status).toBe(200);
  });
});

describe("consent revocation propagates to downstream sync (route level)", () => {
  it("grant -> revoke emits events and processing applies them", async () => {
    const grant = await consentPOST(req("http://test/api/consent", {
      method: "POST", token: userAToken,
      body: { userId: userAId, purpose: "MARKETING_COMMUNICATION", granted: true },
    }));
    expect(grant.status).toBe(200);
    const revoke = await consentRevokePOST(req("http://test/api/consent/revoke", {
      method: "POST", token: userAToken,
      body: { userId: userAId, purpose: "MARKETING_COMMUNICATION", processImmediately: true },
    }));
    expect(revoke.status).toBe(200);
    const payload = (await revoke.json()) as { status: string; processed: { outcome: string }[] };
    expect(payload.status).toBe("REVOKED");
    expect(payload.processed.length).toBeGreaterThan(0);
    expect(payload.processed.every((p) => p.outcome === "PROCESSED")).toBe(true);
    const record = await prisma.consentRecord.findUnique({
      where: { userId_purpose: { userId: userAId, purpose: "MARKETING_COMMUNICATION" } },
    });
    expect(record?.status).toBe("REVOKED");
  });
});

describe("F-05: expired sessions are rejected and transitioned to EXPIRED", () => {
  it("an expired session token gets 401 and the row becomes EXPIRED", async () => {
    const rawToken = `expired-token-${stamp}`;
    const session = await prisma.session.create({
      data: {
        userId: userAId, authMethod: "EMAIL", status: "ACTIVE",
        tokenHash: hashSessionToken(rawToken),
        claimsSnapshot: "{}", expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const res = await sessionGET(req("http://test/api/session", { token: rawToken }));
    expect(res.status).toBe(401);
    const after = await prisma.session.findUnique({ where: { id: session.id } });
    expect(after?.status).toBe("EXPIRED");
  });
  it("a revoked session token gets 401", async () => {
    const { session } = await createSession(userBId, "EMAIL");
    await prisma.session.update({ where: { id: session.id }, data: { status: "REVOKED", revokedAt: new Date() } });
    // The raw token is not recoverable from the row (hash only) — assert via a
    // fresh session whose token we hold, revoked after issuance:
    const { session: s2, token: t2 } = await createSession(userBId, "EMAIL");
    await prisma.session.update({ where: { id: s2.id }, data: { status: "REVOKED", revokedAt: new Date() } });
    const res = await sessionGET(req("http://test/api/session", { token: t2 }));
    expect(res.status).toBe(401);
  });
});

describe("F-06: audit hash chain detects tampering", () => {
  it("chain is valid after normal writes, invalid after a row is edited, valid again after restore", async () => {
    await audit("ADMIN_ACTION", { userId: userAId, actor: "ADMIN", detail: `chain-probe-${stamp}` });
    const before = await verifyAuditChain();
    expect(before.valid).toBe(true);

    const row = await prisma.auditLog.findFirst({ where: { detail: `chain-probe-${stamp}` } });
    expect(row).not.toBeNull();
    await prisma.auditLog.update({ where: { id: row!.id }, data: { detail: "tampered detail" } });
    const tampered = await verifyAuditChain();
    expect(tampered.valid).toBe(false);
    expect(tampered.brokenAtId).toBe(row!.id);

    await prisma.auditLog.update({ where: { id: row!.id }, data: { detail: `chain-probe-${stamp}` } });
    const restored = await verifyAuditChain();
    expect(restored.valid).toBe(true);
  });
});

describe("Phase 3 simulator: fault modes change real flow outcomes, recovery restores them", () => {
  it("WhatsApp OTP provider TIMEOUT fails the OTP request; NORMAL recovers it", async () => {
    const provider = new MockWhatsAppOtpProvider();
    await setSimulationMode("WHATSAPP_OTP", "TIMEOUT", "ADMIN");
    const failed = await provider.requestOtp("+628990000001");
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error).toContain("SIMULATED_PROVIDER_TIMEOUT");

    await setSimulationMode("WHATSAPP_OTP", "NORMAL", "ADMIN");
    const recovered = await provider.requestOtp("+628990000001");
    expect(recovered.ok).toBe(true);
  });

  it("downstream UNAVAILABLE blocks delivery; recovery lets the same event process", async () => {
    const event = await prisma.syncEvent.create({
      data: {
        idempotencyKey: `v2test-${stamp}`, type: "CONSENT_UPDATED", userId: userAId,
        targetService: "DRAMAHITS", correlationId: `corr-v2test-${stamp}`,
        payload: JSON.stringify({ purpose: "PROFILE_LINKING", version: 2 }),
        status: "PENDING", maxAttempts: 3,
      },
    });
    await setSimulationMode("DRAMAHITS", "UNAVAILABLE", "ADMIN");
    const blocked = await processSyncEvent(event.id);
    expect(blocked?.decision.outcome).toBe("RETRY_SCHEDULED");

    await setSimulationMode("DRAMAHITS", "NORMAL", "ADMIN");
    const delivered = await processSyncEvent(event.id);
    expect(delivered?.decision.outcome).toBe("PROCESSED");

    const calls = await prisma.simulationCallLog.findMany({ where: { correlationId: `corr-v2test-${stamp}` } });
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls.some((c) => c.outcome === "UNAVAILABLE")).toBe(true);
    expect(calls.some((c) => c.outcome === "SUCCESS")).toBe(true);
  });

  it("CBN INVALID_RESPONSE fails closed: even a valid-format id is NOT verified", async () => {
    await setSimulationMode("CBN_VERIFICATION", "INVALID_RESPONSE", "ADMIN");
    const res = await linkCbnPOST(
      req("http://test/api/accounts/x/link-cbn", { method: "POST", token: adminToken, body: { cbnId: "CBN-99000002" } }),
      { params: { id: userBId } },
    );
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { verification: { active: boolean }; tier: number };
    expect(payload.verification.active).toBe(false);
    expect(payload.tier).toBe(1);
    await setSimulationMode("CBN_VERIFICATION", "NORMAL", "ADMIN");
    const rel = await prisma.customerRelationship.findFirst({ where: { userId: userBId } });
    expect(rel?.verifiedByServer).toBe(false);
  });
});
