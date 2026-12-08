import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { createSession } from "@/server/services";
import { GET as healthGET } from "@/app/api/health/route";
import { GET as readyGET } from "@/app/api/ready/route";
import { GET as metricsGET } from "@/app/api/metrics/route";
import { GET as opsStatusGET } from "@/app/api/ops/status/route";

/**
 * V5 Phase 4 regression tests for the operational surface:
 *  - /api/health is a public liveness probe;
 *  - /api/ready gates on the database (200 while the demo DB answers);
 *  - /api/metrics and /api/ops/status are admin data (F-03 posture):
 *    401 unauthenticated, 403 for a non-admin session, 200 for ADMIN,
 *    and their payloads are live state (session/sync counts that match
 *    direct database counts taken in the same test).
 */

let adminToken = "";
let userToken = "";

function req(url: string, token?: string): Request {
  const headers: Record<string, string> = {};
  if (token) headers.cookie = `nexus-session=${token}`;
  return new Request(url, { headers });
}

beforeAll(async () => {
  const admin = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  const user = await prisma.user.findFirst({ where: { role: "USER" } });
  if (!admin || !user) throw new Error("Seeded ADMIN/USER accounts are required (npm run db:setup)");
  adminToken = (await createSession(admin.id, "TEST")).token;
  userToken = (await createSession(user.id, "TEST")).token;
});

describe("operational endpoints (V5)", () => {
  it("health is public and reports liveness", async () => {
    const res = await healthGET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.service).toBe("nexus-id-app");
  });

  it("ready reports ready while the database answers", async () => {
    const res = await readyGET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ready");
    expect(body.checks.database).toBe("ok");
  });

  it("metrics rejects unauthenticated and non-admin callers", async () => {
    expect((await metricsGET(req("http://localhost/api/metrics"))).status).toBe(401);
    expect((await metricsGET(req("http://localhost/api/metrics", userToken))).status).toBe(403);
  });

  it("metrics for an admin contains live database-derived state", async () => {
    const res = await metricsGET(req("http://localhost/api/metrics", adminToken));
    expect(res.status).toBe(200);
    const body = await res.json();
    const activeInDb = await prisma.session.count({ where: { status: "ACTIVE", expiresAt: { gt: new Date() } } });
    expect(body.sessions.active).toBe(activeInDb);
    expect(body.syncQueue).toHaveProperty("deadLetter");
    expect(body.http.totals.requests).toBeGreaterThanOrEqual(0);
    // No credential-shaped material anywhere in the payload.
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/nexus-session=|OTP_HMAC_SECRET|client_secret/i);
  });

  it("ops status aggregates service probes and chain verification for admins only", async () => {
    expect((await opsStatusGET(req("http://localhost/api/ops/status"))).status).toBe(401);
    expect((await opsStatusGET(req("http://localhost/api/ops/status", userToken))).status).toBe(403);
    const res = await opsStatusGET(req("http://localhost/api/ops/status", adminToken));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.services.map((s: { key: string }) => s.key)).toEqual(
      expect.arrayContaining(["app", "idp", "dicbn", "dramahits", "pasargames"]),
    );
    expect(body.auditIntegrity.auditChainValid).toBe(true);
    expect(body.auditIntegrity.consentChainValid).toBe(true);
  });
});
