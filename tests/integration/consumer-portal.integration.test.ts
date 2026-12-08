import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { audit, createSession, verifyAuditChain } from "@/server/services";
import { GET as overviewGET } from "@/app/api/me/overview/route";
import { GET as profileGET, PATCH as profilePATCH } from "@/app/api/me/profile/route";
import { GET as sessionsGET } from "@/app/api/me/sessions/route";
import { POST as revokeSessionPOST } from "@/app/api/me/sessions/revoke/route";
import { POST as revokeOthersPOST } from "@/app/api/me/sessions/revoke-others/route";
import { POST as linkEmailPOST } from "@/app/api/me/link/email/route";
import { POST as linkCbnPOST } from "@/app/api/me/link/cbn/route";
import { POST as unlinkPOST } from "@/app/api/me/unlink/route";
import { GET as ecosystemGET } from "@/app/api/me/ecosystem/route";
import { POST as eligibilityPOST } from "@/app/api/accounts/[id]/eligibility/route";

/**
 * V3 consumer portal suite. Drives the REAL /api/me/* route handlers with
 * REAL server sessions against the demo database (run `npm run db:setup`
 * first). Proves the Phase 5 invariants for the new surface:
 *  - every /api/me response is scoped to the session actor's own account;
 *  - a consumer cannot elevate via profile fields (tier/role are rejected);
 *  - session revocation cannot reach another account's sessions;
 *  - duplicate identity linking is prevented across accounts;
 *  - self-service CBN linking runs the same server-side verification;
 *  - the ecosystem view derives from central state: a CBN suspension
 *    removes Tier 2 entitlements from ALL service views at read time.
 */

const stamp = Date.now().toString(36);
let userAId = "";
let userBId = "";
let adminId = "";
let tokenA = "";
let tokenB = "";
let adminToken = "";

function req(url: string, opts: { method?: string; token?: string; body?: unknown } = {}): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.token) headers.cookie = `nexus-session=${opts.token}`;
  return new Request(url, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

async function makeUser(name: string, role: "USER" | "ADMIN", withWhatsapp = false) {
  const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}.${stamp}@v3test.demo`;
  const user = await prisma.user.create({
    data: { displayName: name, identityStatus: "VERIFIED", role, email },
  });
  await prisma.identityProvider.create({ data: { userId: user.id, type: "EMAIL", externalId: email, verified: true } });
  if (withWhatsapp) {
    const phone = `+62877${stamp.replace(/\D/g, "").slice(-6)}1`.slice(0, 15);
    await prisma.user.update({ where: { id: user.id }, data: { phone } });
    await prisma.identityProvider.create({ data: { userId: user.id, type: "WHATSAPP", externalId: phone, verified: true } });
  }
  for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
    await prisma.consentRecord.create({ data: { userId: user.id, purpose, status: "NOT_SET", version: 1 } });
  }
  const { token } = await createSession(user.id, "EMAIL");
  return { id: user.id, token, email };
}

beforeAll(async () => {
  const a = await makeUser("V3 Test UserA", "USER", true);
  userAId = a.id; tokenA = a.token;
  const b = await makeUser("V3 Test UserB", "USER");
  userBId = b.id; tokenB = b.token;
  const admin = await makeUser("V3 Test Admin", "ADMIN");
  adminId = admin.id; adminToken = admin.token;
});

afterAll(async () => {
  await prisma.syncEvent.deleteMany({ where: { userId: { in: [userAId, userBId, adminId] } } });
  await prisma.watchlistItem.deleteMany({ where: { userId: { in: [userAId, userBId, adminId] } } });
  await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId, adminId] } } });
});

describe("hash-chain appends under concurrency (V3 regression)", () => {
  it("parallel audit() appends never fork or gap the chain (unique seq + retry)", async () => {
    // Regression test for a defect the V3 E2E suite exposed: a page POST
    // racing a session-revalidation write produced two rows claiming the
    // same seq and a verification failure ("gap at seq 84 (expected 85)").
    await Promise.all(
      Array.from({ length: 12 }, (_, i) => audit("CONCURRENT_APPEND_PROBE", { actor: "SYSTEM", detail: `probe ${i}` })),
    );
    const check = await verifyAuditChain();
    expect(check.valid).toBe(true);
    const rows = await prisma.auditLog.findMany({ where: { eventType: "CONCURRENT_APPEND_PROBE" } });
    expect(rows).toHaveLength(12);
    expect(new Set(rows.map((r) => r.seq)).size).toBe(12);
  });
});

describe("/api/me scoping: a consumer only ever sees their own account", () => {
  it("overview requires a session (401)", async () => {
    const res = await overviewGET(req("http://test/api/me/overview"));
    expect(res.status).toBe(401);
  });
  it("overview returns the actor's own data, never another account's", async () => {
    const resA = await overviewGET(req("http://test/api/me/overview", { token: tokenA }));
    expect(resA.status).toBe(200);
    const bodyA = (await resA.json()) as { user: { id: string; displayName: string } };
    expect(bodyA.user.id).toBe(userAId);
    const resB = await overviewGET(req("http://test/api/me/overview", { token: tokenB }));
    const bodyB = (await resB.json()) as { user: { id: string } };
    expect(bodyB.user.id).toBe(userBId);
    expect(bodyB.user.id).not.toBe(bodyA.user.id);
  });
  it("sessions list contains only the actor's sessions", async () => {
    const res = await sessionsGET(req("http://test/api/me/sessions", { token: tokenA }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { sessions: { id: string }[]; currentSessionId: string };
    expect(body.sessions.length).toBeGreaterThan(0);
    const own = await prisma.session.findMany({ where: { userId: userAId }, select: { id: true } });
    const ownIds = new Set(own.map((s) => s.id));
    expect(body.sessions.every((s) => ownIds.has(s.id))).toBe(true);
  });
  it("revoking another account's session id is a 404 and changes nothing", async () => {
    const foreign = await prisma.session.findFirst({ where: { userId: userBId, status: "ACTIVE" } });
    expect(foreign).not.toBeNull();
    const res = await revokeSessionPOST(req("http://test/api/me/sessions/revoke", {
      method: "POST", token: tokenA, body: { sessionId: foreign!.id },
    }));
    expect(res.status).toBe(404);
    const after = await prisma.session.findUnique({ where: { id: foreign!.id } });
    expect(after?.status).toBe("ACTIVE");
  });
  it("revoke-others revokes the actor's other sessions but keeps the current one", async () => {
    const extra = await createSession(userAId, "EMAIL");
    const res = await revokeOthersPOST(req("http://test/api/me/sessions/revoke-others", { method: "POST", token: tokenA }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { revokedCount: number };
    expect(body.revokedCount).toBeGreaterThanOrEqual(1);
    const extraAfter = await prisma.session.findUnique({ where: { id: extra.session.id } });
    expect(extraAfter?.status).toBe("REVOKED");
    const stillValid = await sessionsGET(req("http://test/api/me/sessions", { token: tokenA }));
    expect(stillValid.status).toBe(200);
  });
});

describe("profile updates: display name only, server-owned fields rejected", () => {
  it("PATCH displayName succeeds and persists", async () => {
    const res = await profilePATCH(req("http://test/api/me/profile", {
      method: "PATCH", token: tokenA, body: { displayName: "V3 UserA Renamed" },
    }));
    expect(res.status).toBe(200);
    const check = await profileGET(req("http://test/api/me/profile", { token: tokenA }));
    const body = (await check.json()) as { user: { displayName: string } };
    expect(body.user.displayName).toBe("V3 UserA Renamed");
  });
  it("PATCH attempting to set role/tier is rejected (422) and the role is unchanged", async () => {
    const res = await profilePATCH(req("http://test/api/me/profile", {
      method: "PATCH", token: tokenA, body: { displayName: "V3 UserA Renamed", role: "ADMIN" },
    }));
    expect(res.status).toBe(422);
    const res2 = await profilePATCH(req("http://test/api/me/profile", {
      method: "PATCH", token: tokenA, body: { displayName: "V3 UserA Renamed", tier: 2 },
    }));
    expect(res2.status).toBe(422);
    const user = await prisma.user.findUnique({ where: { id: userAId } });
    expect(user?.role).toBe("USER");
  });
  it("PATCH with a too-short display name is rejected (422)", async () => {
    const res = await profilePATCH(req("http://test/api/me/profile", {
      method: "PATCH", token: tokenA, body: { displayName: "x" },
    }));
    expect(res.status).toBe(422);
  });
});

describe("connected accounts: duplicate prevention and unlink invariants", () => {
  it("linking an email already owned by another account is rejected (409)", async () => {
    const b = await prisma.user.findUnique({ where: { id: userBId } });
    const res = await linkEmailPOST(req("http://test/api/me/link/email", {
      method: "POST", token: tokenA, body: { email: b!.email! },
    }));
    expect(res.status).toBe(409);
  });
  it("the last sign-in method cannot be unlinked (400)", async () => {
    // UserB has only an EMAIL provider.
    const res = await unlinkPOST(req("http://test/api/me/unlink", {
      method: "POST", token: tokenB, body: { providerType: "EMAIL" },
    }));
    expect(res.status).toBe(400);
    const still = await prisma.identityProvider.findFirst({ where: { userId: userBId, type: "EMAIL" } });
    expect(still).not.toBeNull();
  });
  it("unlinking one of two sign-in methods succeeds and drops nothing else", async () => {
    // UserA has EMAIL + WHATSAPP; unlink WhatsApp.
    const res = await unlinkPOST(req("http://test/api/me/unlink", {
      method: "POST", token: tokenA, body: { providerType: "WHATSAPP" },
    }));
    expect(res.status).toBe(200);
    const gone = await prisma.identityProvider.findFirst({ where: { userId: userAId, type: "WHATSAPP" } });
    expect(gone).toBeNull();
    const kept = await prisma.identityProvider.findFirst({ where: { userId: userAId, type: "EMAIL" } });
    expect(kept).not.toBeNull();
  });
  it("unlinking a provider that is not linked is a 404", async () => {
    const res = await unlinkPOST(req("http://test/api/me/unlink", {
      method: "POST", token: tokenB, body: { providerType: "CBN_ID" },
    }));
    expect(res.status).toBe(404);
  });
});

describe("cross-service consistency: Tier 2 derivation and suspension downgrade", () => {
  it("self-service CBN link verifies server-side and the ecosystem view shows Tier 2 everywhere", async () => {
    const res = await linkCbnPOST(req("http://test/api/me/link/cbn", {
      method: "POST", token: tokenB, body: { cbnId: "CBN-31415926" }, // even final digit -> ACTIVE in the simulated core
    }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { verification: { active: boolean }; tier: number };
    expect(body.verification.active).toBe(true);
    expect(body.tier).toBe(2);

    const eco = await ecosystemGET(req("http://test/api/me/ecosystem", { token: tokenB }));
    expect(eco.status).toBe(200);
    const view = (await eco.json()) as {
      tier: number;
      dicbn: { customerStatus: string; speedBoostActive: boolean };
      dramahits: { vipActive: boolean };
      pasargames: { gamePassEligible: boolean; gameUid: string | null };
    };
    expect(view.tier).toBe(2);
    expect(view.dicbn.customerStatus).toBe("ACTIVE");
    expect(view.dicbn.speedBoostActive).toBe(true);
    expect(view.dramahits.vipActive).toBe(true);
    expect(view.pasargames.gamePassEligible).toBe(true);
    expect(view.pasargames.gameUid).toMatch(/^PG-\d+$/);
  });

  it("a CBN id already linked to another account cannot be linked again (400)", async () => {
    const res = await linkCbnPOST(req("http://test/api/me/link/cbn", {
      method: "POST", token: tokenA, body: { cbnId: "CBN-31415926" },
    }));
    expect(res.status).toBe(400);
  });

  it("after an admin suspends the CBN relationship, every service view drops Tier 2 at read time", async () => {
    const suspend = await eligibilityPOST(
      req("http://test/api/accounts/x/eligibility", { method: "POST", token: adminToken, body: { status: "SUSPENDED" } }),
      { params: { id: userBId } },
    );
    expect(suspend.status).toBe(200);

    const eco = await ecosystemGET(req("http://test/api/me/ecosystem", { token: tokenB }));
    const view = (await eco.json()) as {
      tier: number;
      dicbn: { customerStatus: string; speedBoostActive: boolean };
      dramahits: { vipActive: boolean; watchlistEnabled: boolean };
      pasargames: { gamePassEligible: boolean; exclusiveBenefitsActive: boolean };
      entitlements: { code: string }[];
    };
    expect(view.tier).toBe(1);
    expect(view.dicbn.customerStatus).toBe("SUSPENDED");
    expect(view.dicbn.speedBoostActive).toBe(false);
    expect(view.dramahits.vipActive).toBe(false);
    expect(view.dramahits.watchlistEnabled).toBe(true); // Tier 1 entitlement survives
    expect(view.pasargames.gamePassEligible).toBe(false);
    expect(view.entitlements.some((e) => e.code === "DRAMAHITS_VIP")).toBe(false);
    expect(view.entitlements.some((e) => e.code === "WATCHLIST")).toBe(true);
  });

  it("unlinking CBN terminates the relationship and removes Tier 2", async () => {
    // Restore ACTIVE first, then unlink as the owner.
    const restore = await eligibilityPOST(
      req("http://test/api/accounts/x/eligibility", { method: "POST", token: adminToken, body: { status: "ACTIVE" } }),
      { params: { id: userBId } },
    );
    expect(restore.status).toBe(200);
    const res = await unlinkPOST(req("http://test/api/me/unlink", {
      method: "POST", token: tokenB, body: { providerType: "CBN_ID" },
    }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { tier: number };
    expect(body.tier).toBe(1);
    const rel = await prisma.customerRelationship.findFirst({ where: { userId: userBId } });
    expect(rel?.status).toBe("TERMINATED");
  });
});
