/**
 * Production demo-surface isolation tests (V6, Phase 3 / ADR-0015).
 *
 * Every demo surface is exercised with APP_ENV=production AND
 * NEXUS_DEMO_MODE=true — the most dangerous combination, where the V2
 * flag-only gate would have ENABLED the demo switcher. The V6 gate
 * (src/server/demo.ts → lib/env.mjs isDemoAllowed) is profile-aware, so
 * under a strict profile:
 *   - the demo account directory and demo-login return 404,
 *   - no session is issued through the demo path (admin included),
 *   - activation attempts via query parameter or header change nothing,
 *   - the OTP service returns no demo code,
 *   - the email-verification service returns no demo token.
 * A control case then proves the same surfaces still work in the
 * development profile, so the competition demo is unaffected.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { MockWhatsAppOtpProvider } from "@/server/auth";
import { issueEmailVerificationToken } from "@/server/email-verification";
import { GET as demoAccountsGET } from "@/app/api/auth/demo-accounts/route";
import { POST as demoLoginPOST } from "@/app/api/auth/demo-login/route";

const savedEnv = { ...process.env };
let adminId = "";
let userId = "";

function jsonRequest(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

beforeAll(async () => {
  process.env.NEXUS_DEMO_MODE = "true";
  process.env.APP_ENV = "production";
  const admin = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  const user = await prisma.user.findFirst({ where: { role: "USER" } });
  adminId = admin!.id;
  userId = user!.id;
});

afterAll(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in savedEnv)) delete process.env[key];
  }
  Object.assign(process.env, savedEnv);
});

describe("demo surfaces under APP_ENV=production with NEXUS_DEMO_MODE=true (V6)", () => {
  it("the demo account directory is not served (404)", async () => {
    const res = await demoAccountsGET();
    expect(res.status).toBe(404);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("DEMO_MODE_OFF");
  });

  it("demo-login is refused for a normal user and for the ADMIN account — no session is issued", async () => {
    for (const target of [userId, adminId]) {
      const before = await prisma.session.count({ where: { userId: target, authMethod: "DEMO_SWITCHER" } });
      const res = await demoLoginPOST(jsonRequest("http://localhost/api/auth/demo-login", { userId: target }));
      expect(res.status).toBe(404);
      expect(res.headers.get("set-cookie")).toBeNull();
      const after = await prisma.session.count({ where: { userId: target, authMethod: "DEMO_SWITCHER" } });
      expect(after).toBe(before);
    }
  });

  it("demo activation attempts via query parameter or header change nothing", async () => {
    const viaQuery = await demoLoginPOST(
      jsonRequest("http://localhost/api/auth/demo-login?demo=true&demoMode=1", { userId: adminId }),
    );
    expect(viaQuery.status).toBe(404);
    const viaHeader = await demoLoginPOST(
      jsonRequest("http://localhost/api/auth/demo-login", { userId: adminId }, { "x-demo-mode": "true", "x-nexus-demo": "true" }),
    );
    expect(viaHeader.status).toBe(404);
  });

  it("the OTP service returns no demo code under a strict profile", async () => {
    const provider = new MockWhatsAppOtpProvider();
    const issued = await provider.requestOtp("+6281200000099");
    expect(issued.ok).toBe(true);
    if (issued.ok) expect(issued.demoCode).toBeUndefined();
  });

  it("the email verification service returns no demo token under a strict profile", async () => {
    const issued = await issueEmailVerificationToken({
      email: `isolation.${Date.now().toString(36)}@example.id`,
      purpose: "SIGNIN",
    });
    expect(issued.demoToken).toBeNull();
  });

  it("control: the same surfaces work in the development profile (competition demo unaffected)", async () => {
    process.env.APP_ENV = "development";
    try {
      const directory = await demoAccountsGET();
      expect(directory.status).toBe(200);

      const login = await demoLoginPOST(jsonRequest("http://localhost/api/auth/demo-login", { userId: adminId }));
      expect(login.status).toBe(200);
      expect(login.headers.get("set-cookie")).toContain("nexus-session=");

      const provider = new MockWhatsAppOtpProvider();
      const issued = await provider.requestOtp("+6281200000098");
      expect(issued.ok).toBe(true);
      if (issued.ok) expect(issued.demoCode).toMatch(/^\d{6}$/);
    } finally {
      process.env.APP_ENV = "production";
    }
  });
});
