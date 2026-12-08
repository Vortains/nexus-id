import { expect, test, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "child_process";
import path from "path";

/**
 * FINAL end-to-end journey (V6, Phase 9) — the 16-step acceptance
 * scenario, browser-shaped steps executed here in one continuous
 * session:
 *
 *   1  DramaHits start                9  entitlements updated
 *   2  NEXUS-ID login (portal OTP)   10  all three services read the
 *   3  callback to DramaHits             same decision
 *   4  PasarGames SSO                11  session revoked
 *   5  diCBN SSO                     12  authenticated access rejected
 *   6  consent update (portal)       13  provider restarted ─┐
 *   7  audit history records it      14  persistent state ───┤ proven by
 *   8  relationship change → Tier 2     consistent           │ the OIDC
 *                                      15  audit chain        │ durability
 *                                          verified           │ suite +
 *                                      16  DB restored &      │ V6 process
 *                                          re-verified     ─┘ reliability
 *                                                                 runs
 * Steps 13–16 are not browser-shaped; they are covered by
 * tests/integration/oidc-durability.integration.test.ts (provider
 * instance restart), the V6 reliability runs (real process restart,
 * backup → restore → anchor verification), and step 15's in-app half
 * IS executed here (the admin Audit page's chain verification).
 */

const APP = "http://localhost:3100";
const IDP = "http://localhost:4100";
const DICBN = "http://localhost:4101";
const DRAMAHITS = "http://localhost:4102";
const PASARGAMES = "http://localhost:4103";

const spawned: ChildProcess[] = [];

async function ensureServer(url: string, args: string[]): Promise<void> {
  try {
    const res = await fetch(url);
    if (res.ok) {
      // Stability probe: a sibling spec's afterAll may have just sent
      // SIGTERM to the process answering now — it would pass this check
      // and then die mid-journey (observed twice: chrome-error on the
      // IdP interaction redirect, then a dead IdP at the first client
      // sign-in). Every server in this repo force-exits within 5 s of
      // SIGTERM (start.mjs/server.mjs guards), so a server still
      // answering after 7 s is genuinely running, not mid-shutdown.
      // Otherwise fall through and spawn our own.
      await new Promise((r) => setTimeout(r, 7000));
      const again = await fetch(url).catch(() => null);
      if (again?.ok) return;
    }
  } catch { /* not running — spawn below */ }
  const child = spawn("node", args, {
    cwd: path.resolve(__dirname, "..", ".."),
    stdio: "ignore",
    env: process.env,
  });
  spawned.push(child);
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* still starting */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server at ${url} did not come up`);
}

test.beforeAll(async () => {
  await ensureServer(`${IDP}/.well-known/openid-configuration`, ["--env-file=.env", "oidc/start.mjs"]);
  await ensureServer(`${DICBN}/`, ["clients/dicbn/server.mjs"]);
  await ensureServer(`${DRAMAHITS}/`, ["clients/dramahits/server.mjs"]);
  await ensureServer(`${PASARGAMES}/`, ["clients/pasargames/server.mjs"]);
});

test.afterAll(() => {
  for (const child of spawned) child.kill("SIGTERM");
});

async function signInAtClient(page: Page, clientOrigin: string): Promise<void> {
  await page.goto(`${clientOrigin}/`);
  await expect(page.getByText("SIMULATED CLIENT APPLICATION").first()).toBeVisible();
  await page.getByTestId("signin").click();
  await page.waitForURL((url) => url.href.startsWith(IDP) || url.href.startsWith(APP), { timeout: 20_000 });
}

async function approveConsent(page: Page): Promise<void> {
  await expect(page.getByTestId("consent-approve")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("consent-approve").click();
}

async function expectSignedIn(page: Page, displayName: string, tier: string): Promise<void> {
  await expect(page.getByText(new RegExp(`Signed in as ${displayName}`, "i"))).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("tier")).toContainText(tier);
}

test.describe("NEXUS-ID final journey (V6)", () => {
  test("the 16-step acceptance scenario (browser steps 1–12 + audit chain check)", async ({ page }) => {
    test.setTimeout(420_000);
    const NAME = "Final Journey User";

    // Steps 1–3: DramaHits → NEXUS-ID login → callback.
    await signInAtClient(page, DRAMAHITS);
    await expect(page).toHaveURL(new RegExp(`${APP.replaceAll("/", "\\/")}\\/auth`));
    const stamp = Date.now().toString().slice(-6);
    await page.getByRole("tab", { name: /Sign in with WhatsApp/i }).click();
    await page.getByLabel(/WhatsApp phone number/i).fill(`0817${stamp}5`);
    await page.getByLabel(/Display name/i).first().fill(NAME);
    await page.getByTestId("otp-request").click();
    const demoOtp = await page.getByTestId("demo-otp").textContent();
    const code = demoOtp?.replace(/\D/g, "").slice(-6) ?? "";
    expect(code).toHaveLength(6);
    await page.getByLabel(/Enter 6-digit OTP/i).fill(code);
    await page.getByTestId("otp-verify").click();
    await expect(page).toHaveURL(new RegExp(`${IDP.replaceAll("/", "\\/")}\\/interaction\\/`), { timeout: 20_000 });
    await approveConsent(page);
    await expectSignedIn(page, NAME, "Tier 1");

    // Steps 4–5: SSO into PasarGames and diCBN with no credential entry.
    const visited: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) visited.push(frame.url());
    });
    for (const origin of [PASARGAMES, DICBN]) {
      visited.length = 0;
      await signInAtClient(page, origin);
      await approveConsent(page);
      await expectSignedIn(page, NAME, "Tier 1");
      expect(visited.some((u) => u.startsWith(`${APP}/auth`))).toBe(false);
    }

    // Step 6: consent update in the consumer portal (grant marketing).
    await page.goto(`${APP}/my/privacy`);
    await expect(page.getByRole("heading", { name: "Privacy & Consent" })).toBeVisible();
    const marketing = page.getByRole("switch", { name: "Marketing Communication consent" });
    if ((await marketing.getAttribute("aria-checked")) !== "true") await marketing.click();
    await expect(page.getByText(/Marketing Communication granted/i)).toBeVisible();
    await expect(marketing).toHaveAttribute("aria-checked", "true");

    // Who am I? (for the admin round-trip below)
    const meRes = await page.request.get(`${APP}/api/me/overview`);
    expect(meRes.ok()).toBe(true);
    const me = (await meRes.json()) as { user: { id: string } };
    const userId = me.user.id;

    // Step 7 (+15 in-app): the admin audit log records the consent
    // update, and the hash chain verifies intact.
    const accountsRes = await page.request.get(`${APP}/api/auth/demo-accounts`);
    const { accounts } = (await accountsRes.json()) as { accounts: { id: string; role: string }[] };
    const admin = accounts.find((a) => a.role === "ADMIN");
    expect(admin).toBeTruthy();
    expect((await page.request.post(`${APP}/api/auth/demo-login`, { data: { userId: admin!.id } })).ok()).toBe(true);
    await page.goto(`${APP}/audit`);
    await expect(page.getByText("CONSENT_UPDATED").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Verify integrity" }).click();
    await expect(page.getByText("CHAIN INTACT")).toBeVisible({ timeout: 30_000 });
    // Switch back to the journey user.
    expect((await page.request.post(`${APP}/api/auth/demo-login`, { data: { userId } })).ok()).toBe(true);

    // Step 8: relationship change — link a verified CBN identity → Tier 2.
    // (A CBN ID unique to this spec: CBN-66666664 is the consumer-portal
    // spec's fixture, and duplicate-identity prevention — correctly —
    // refuses to link the same CBN ID to two accounts in one suite run.)
    await page.goto(`${APP}/my/accounts`);
    await page.getByLabel(/CBN customer ID/i).fill("CBN-77777776");
    await page.getByRole("button", { name: "Link CBN ID" }).click();
    await expect(page.getByText(/Tier 2 unlocked/i).first()).toBeVisible();

    // Step 9: entitlements updated centrally (ecosystem view).
    await page.goto(`${APP}/ecosystem`);
    await expect(page.getByText(/DramaHits VIP — active/i)).toBeVisible();
    await expect(page.getByText(/Game Pass eligible/i)).toBeVisible();
    await expect(page.getByText(/Speed Boost ACTIVE/i)).toBeVisible();

    // Step 10: all three services read the same decision — a fresh SSO
    // flow at each client now reports Tier 2 (claims are derived
    // centrally at issuance; no per-service state was updated).
    for (const origin of [DRAMAHITS, PASARGAMES, DICBN]) {
      await page.goto(`${origin}/`);
      const signOut = page.getByRole("button", { name: "Sign out" });
      if (await signOut.isVisible().catch(() => false)) {
        await signOut.click();
        const confirm = page.getByRole("button", { name: "Yes, sign me out" });
        if (await confirm.isVisible().catch(() => false)) await confirm.click();
        await page.waitForURL(new RegExp(`${origin.replaceAll("/", "\\/")}\\/`), { timeout: 20_000 });
      }
      await signInAtClient(page, origin);
      await approveConsent(page);
      await expectSignedIn(page, NAME, "Tier 2");
    }

    // Steps 11–12: revoke the NEXUS-ID session (sign-out revokes the
    // session server-side) → authenticated access is rejected.
    const logoutRes = await page.request.post(`${APP}/api/auth/signout`);
    expect(logoutRes.ok()).toBe(true);
    const rejected = await page.request.get(`${APP}/api/me/overview`);
    expect(rejected.status()).toBe(401);
    // The portal itself no longer renders the signed-in overview.
    await page.goto(`${APP}/my`);
    await expect(page.getByText(/Sign in|Welcome back|Choose how to continue/i).first()).toBeVisible({ timeout: 20_000 });
  });
});
