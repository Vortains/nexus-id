import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "child_process";
import path from "path";

/**
 * Playwright E2E for the V4 federation: three independent simulated OIDC
 * clients (diCBN :4101, DramaHits :4102, PasarGames.id :4103) sign users
 * in through the NEXUS-ID OpenID Connect Provider (:4100), which itself
 * authenticates through the NEXUS-ID auth portal (:3100).
 *
 * Journey proven here, in a real browser across four origins:
 *   1. Sign in at DramaHits — the browser is detoured to the NEXUS-ID
 *      auth portal ONCE (WhatsApp OTP), consents at the IdP, and lands
 *      back at DramaHits signed in, with tier/entitlements from NEXUS-ID.
 *   2. PasarGames and diCBN then complete their flows WITHOUT any
 *      credential entry (the shared NEXUS-ID session provides SSO);
 *      only their per-client consent screens appear.
 *   3. Marketing is consent-gated end to end: the IdP consent screen
 *      cannot grant the marketing scope while central consent is absent;
 *      after the user grants marketing centrally in the portal, a client
 *      flow can receive the claims — and revoking centrally removes them
 *      from the client's next userinfo read on the SAME access token.
 *
 * Requires: seeded DB (npm run db:setup). The IdP and client processes
 * are started by this spec when they are not already running.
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
    if (res.ok) return;
  } catch {
    /* not running — spawn below */
  }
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
    } catch {
      /* still starting */
    }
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

/** Register a fresh account at the NEXUS-ID auth portal via WhatsApp OTP. */
async function registerAtPortal(page: Page, displayName: string): Promise<void> {
  const stamp = Date.now().toString().slice(-6);
  const phone = `0816${stamp}4`;
  await page.getByRole("tab", { name: /Sign in with WhatsApp/i }).click();
  await page.getByLabel(/WhatsApp phone number/i).fill(phone);
  await page.getByLabel(/Display name/i).first().fill(displayName);
  await page.getByTestId("otp-request").click();
  const demoOtp = await page.getByTestId("demo-otp").textContent();
  const code = demoOtp?.replace(/\D/g, "").slice(-6) ?? "";
  expect(code).toHaveLength(6);
  await page.getByLabel(/Enter 6-digit OTP/i).fill(code);
  await page.getByTestId("otp-verify").click();
}

/** From a client landing page: sign in, approve IdP consent, land signed in. */
async function signInAtClient(page: Page, clientOrigin: string): Promise<void> {
  await page.goto(`${clientOrigin}/`);
  await expect(page.getByText("SIMULATED CLIENT APPLICATION").first()).toBeVisible();
  await page.getByTestId("signin").click();
  // Either the IdP consent screen (SSO) or, on the first ever sign-in,
  // the NEXUS-ID auth portal detour — the caller handles the detour.
  await page.waitForURL((url) => url.href.startsWith(IDP) || url.href.startsWith(APP), { timeout: 20_000 });
}

async function approveConsent(page: Page): Promise<void> {
  await expect(page.getByTestId("consent-approve")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("consent-approve").click();
}

async function expectSignedIn(page: Page, displayName: string): Promise<void> {
  await expect(page.getByText(new RegExp(`Signed in as ${displayName}`, "i"))).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("tier")).toContainText("Tier 1");
}

test.describe("NEXUS-ID federation (V4)", () => {
  test("sign in once at DramaHits, then SSO into PasarGames and diCBN without credentials", async ({ page }) => {
    // --- DramaHits: full detour through the NEXUS-ID auth portal. ---
    await signInAtClient(page, DRAMAHITS);
    await expect(page).toHaveURL(new RegExp(`${APP.replaceAll("/", "\\/")}\\/auth`));
    await registerAtPortal(page, "Federation User");
    // Authenticated at NEXUS-ID -> resumed at the IdP consent screen.
    await expect(page).toHaveURL(new RegExp(`${IDP.replaceAll("/", "\\/")}\\/interaction\\/`), { timeout: 20_000 });
    // Central marketing consent is NOT granted for this fresh account, so
    // the marketing scope cannot even be selected here (server-gated too).
    await expect(page.getByTestId("consent-scope-marketing")).toBeDisabled();
    await approveConsent(page);
    await expect(page).toHaveURL(new RegExp(`${DRAMAHITS.replaceAll("/", "\\/")}\\/`));
    await expectSignedIn(page, "Federation User");
    await expect(page.getByTestId("marketing-status")).toContainText("NO MARKETING CLAIMS");

    // --- PasarGames: SSO — no credential entry anywhere. ---
    const visited: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) visited.push(frame.url());
    });
    await signInAtClient(page, PASARGAMES);
    await approveConsent(page);
    await expectSignedIn(page, "Federation User");
    expect(visited.some((u) => u.startsWith(`${APP}/auth`))).toBe(false);

    // --- diCBN: SSO again. ---
    visited.length = 0;
    await signInAtClient(page, DICBN);
    await approveConsent(page);
    await expectSignedIn(page, "Federation User");
    expect(visited.some((u) => u.startsWith(`${APP}/auth`))).toBe(false);
  });

  test("central marketing consent grant and revocation propagate to a client", async ({ context }: { context: BrowserContext }) => {
    const clientPage = await context.newPage();
    const portalPage = await context.newPage();

    // Sign in at PasarGames (fresh account -> portal detour once).
    await signInAtClient(clientPage, PASARGAMES);
    await registerAtPortal(clientPage, "Consent Federation User");
    await approveConsent(clientPage);
    await expectSignedIn(clientPage, "Consent Federation User");
    await expect(clientPage.getByTestId("marketing-status")).toContainText("NO MARKETING CLAIMS");

    // Grant marketing centrally in My NEXUS-ID (same browser context =
    // same NEXUS-ID session cookie on the localhost domain).
    await portalPage.goto(`${APP}/my/privacy`);
    await expect(portalPage.getByRole("heading", { name: "Privacy & Consent" })).toBeVisible();
    const marketing = portalPage.getByRole("switch", { name: "Marketing Communication consent" });
    if ((await marketing.getAttribute("aria-checked")) !== "true") await marketing.click();
    await expect(portalPage.getByText(/Marketing Communication granted/i)).toBeVisible();
    await expect(marketing).toHaveAttribute("aria-checked", "true");

    // A fresh client flow can now take the marketing scope: sign out of
    // the client and back in; SSO means no credentials are re-entered,
    // and this time the consent screen offers marketing (enabled).
    // Sign-out is federated: the client sends the browser to the IdP's
    // RP-initiated logout, which asks for confirmation at NEXUS-ID
    // before returning to the client.
    await clientPage.goto(`${PASARGAMES}/`);
    await clientPage.getByRole("button", { name: "Sign out" }).click();
    await clientPage.getByRole("button", { name: "Yes, sign me out" }).click();
    await clientPage.waitForURL(new RegExp(`${PASARGAMES.replaceAll("/", "\\/")}\\/`), { timeout: 20_000 });
    await signInAtClient(clientPage, PASARGAMES);
    const marketingBox = clientPage.getByTestId("consent-scope-marketing");
    await expect(marketingBox).toBeEnabled({ timeout: 20_000 });
    await marketingBox.check();
    await approveConsent(clientPage);
    await expectSignedIn(clientPage, "Consent Federation User");
    await expect(clientPage.getByTestId("marketing-status")).toContainText("OPTED IN");

    // Revoke centrally; the client's next userinfo read (same access
    // token) no longer carries marketing claims — fail closed.
    await portalPage.goto(`${APP}/my/privacy`);
    await marketing.click();
    await portalPage.getByRole("alertdialog").getByRole("button", { name: "Revoke consent" }).click();
    await expect(portalPage.getByText(/Marketing Communication revoked/i)).toBeVisible();

    await clientPage.getByTestId("refresh-userinfo").click();
    await expect(clientPage.getByTestId("marketing-status")).toContainText("NO MARKETING CLAIMS", { timeout: 20_000 });
  });
});
