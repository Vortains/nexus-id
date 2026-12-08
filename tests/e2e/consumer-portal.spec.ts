import { expect, test, type Page } from "@playwright/test";

/**
 * Playwright E2E for the V3 consumer portal ("My NEXUS-ID") and the
 * DIGDAYA ecosystem experience. Requires the seeded demo database:
 *   npm run db:setup
 *
 * Everything here runs on REAL server sessions issued by the real sign-in
 * flows (V2 model): the portal only ever serves the signed-in account's
 * own data, tier is derived server-side, and the ecosystem views are
 * derived at read time — the suspension test proves the downgrade reaches
 * every service view without any per-service state being touched.
 *
 * V4 adaptation (F-07): email sign-in and portal email linking are now
 * two-step ownership-verification flows (request a single-use token, then
 * verify it) instead of the former one-step "email equals identity" call.
 * The steps below click through the simulated magic link exactly as a
 * user would; no assertion was weakened or removed.
 */

/** Two-step email sign-in through the API (F-07): request, then verify. */
async function signInByEmailViaApi(page: Page, email: string): Promise<void> {
  const reqRes = await page.request.post("/api/auth/email/request", { data: { email } });
  expect(reqRes.ok()).toBe(true);
  const { demoToken } = (await reqRes.json()) as { demoToken: string | null };
  expect(demoToken).toBeTruthy();
  const verifyRes = await page.request.post("/api/auth/email/verify", { data: { email, token: demoToken } });
  expect(verifyRes.ok()).toBe(true);
}

async function registerWithOtp(page: Page, displayName: string): Promise<string> {
  const stamp = Date.now().toString().slice(-6);
  const phone = `0815${stamp}3`;
  await page.goto("/auth");
  await page.getByRole("tab", { name: /Sign in with WhatsApp/i }).click();
  await page.getByLabel(/WhatsApp phone number/i).fill(phone);
  await page.getByLabel(/Display name/i).first().fill(displayName);
  await page.getByTestId("otp-request").click();
  const demoOtp = await page.getByTestId("demo-otp").textContent();
  const code = demoOtp?.replace(/\D/g, "").slice(-6) ?? "";
  expect(code).toHaveLength(6);
  await page.getByLabel(/Enter 6-digit OTP/i).fill(code);
  await page.getByTestId("otp-verify").click();
  // Longer timeout only here: first hit of the verify route in a
  // full-suite run can pay the dev server's cold-compile cost (the same
  // documented case as the demo journey's sync step).
  await expect(page.getByText(/WhatsApp OTP verified/i)).toBeVisible({ timeout: 20_000 });
  return phone;
}

test.describe("NEXUS-ID consumer portal (V3)", () => {
  test("consumer registration, portal overview, and profile management", async ({ page }) => {
    await registerWithOtp(page, "Portal User One");

    await page.goto("/my");
    await expect(page.getByRole("heading", { name: /Welcome back, Portal User One/i })).toBeVisible();
    await expect(page.getByText("Tier 1").first()).toBeVisible();

    await page.goto("/my/profile");
    await expect(page.getByRole("heading", { name: "My Profile" })).toBeVisible();
    await page.getByLabel(/Display name/i).fill("Portal User Renamed");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Profile saved/i)).toBeVisible();

    await page.goto("/my");
    await expect(page.getByRole("heading", { name: /Welcome back, Portal User Renamed/i })).toBeVisible();
  });

  test("account linking in the portal, with duplicate identity prevention", async ({ page }) => {
    await registerWithOtp(page, "Portal Linker");
    await page.goto("/my/accounts");
    await expect(page.getByRole("heading", { name: "Connected Accounts" })).toBeVisible();

    // Link an email — now gated by ownership verification (F-07): the
    // request issues a single-use token and the simulated magic link
    // completes the link. Transport is simulated; verification is real.
    const email = `portal.linker.${Date.now().toString().slice(-6)}@example.id`;
    await page.getByLabel(/Email address/i).fill(email);
    await page.getByRole("button", { name: "Link email" }).click();
    await page.getByTestId("email-open-link").click();
    await expect(page.getByText(/Linked email:/i)).toBeVisible();

    // A CBN ID already linked to a seeded account (Dewi) is refused.
    await page.getByLabel(/CBN customer ID/i).fill("CBN-88001234");
    await page.getByRole("button", { name: "Link CBN ID" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /already linked to another/i }).first()).toBeVisible();

    // The user's own CBN ID verifies server-side and unlocks Tier 2.
    await page.getByLabel(/CBN customer ID/i).fill("CBN-55555554");
    await page.getByRole("button", { name: "Link CBN ID" }).click();
    await expect(page.getByText(/Tier 2 unlocked/i).first()).toBeVisible();
  });

  test("consent grant and revocation in the portal privacy page", async ({ page }) => {
    await registerWithOtp(page, "Portal Consent User");
    await page.goto("/my/privacy");
    await expect(page.getByRole("heading", { name: "Privacy & Consent" })).toBeVisible();

    const marketing = page.getByRole("switch", { name: "Marketing Communication consent" });
    if ((await marketing.getAttribute("aria-checked")) !== "true") await marketing.click();
    await expect(page.getByText(/Marketing Communication granted/i)).toBeVisible();
    // The switch is controlled by server state: wait until the refetched
    // record shows GRANTED before toggling off, exactly as a user would
    // see it. (Clicking earlier would re-grant against the stale card.)
    await expect(marketing).toHaveAttribute("aria-checked", "true");

    // Revoking goes through the confirmation dialog and the dedicated
    // revocation endpoint; the central registry updates immediately.
    await marketing.click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Revoke consent" }).click();
    await expect(page.getByText(/Marketing Communication revoked/i)).toBeVisible();
    await expect(page.getByRole("cell", { name: /REVOKED/ }).first()).toBeVisible();
  });

  test("Tier 1 -> Tier 2 transition, cross-service recognition, and suspension downgrade", async ({ page }) => {
    await registerWithOtp(page, "Portal Ecosystem User");

    // Who am I? (needed later to switch sessions via the demo-login API)
    const meRes = await page.request.get("/api/me/overview");
    expect(meRes.ok()).toBe(true);
    const me = (await meRes.json()) as { user: { id: string } };
    const userId = me.user.id;

    // Link CBN in the portal -> Tier 2.
    await page.goto("/my/accounts");
    await page.getByLabel(/CBN customer ID/i).fill("CBN-66666664");
    await page.getByRole("button", { name: "Link CBN ID" }).click();
    await expect(page.getByText(/Tier 2 unlocked/i).first()).toBeVisible();

    await page.goto("/my/membership");
    await expect(page.getByText("Your current tier")).toBeVisible();
    // The consumer shell's identity chip mirrors the server-derived tier.
    await expect(page.locator("header").getByText("Tier 2", { exact: true })).toBeVisible();

    // All three ecosystem services recognize the same Tier 2 identity.
    await page.goto("/ecosystem");
    await expect(page.getByRole("heading", { name: "DIGDAYA Ecosystem" })).toBeVisible();
    await expect(page.getByText(/Same signed-in identity in every service/i)).toBeVisible();
    await expect(page.getByText(/DramaHits VIP — active/i)).toBeVisible();
    await expect(page.getByText(/Game Pass eligible/i)).toBeVisible();
    await expect(page.getByText(/Speed Boost ACTIVE/i)).toBeVisible();

    // An admin suspends the CBN relationship (demo-login issues a real
    // admin session in the shared cookie jar; then we switch back).
    const accountsRes = await page.request.get("/api/auth/demo-accounts");
    const { accounts } = (await accountsRes.json()) as { accounts: { id: string; role: string }[] };
    const admin = accounts.find((a) => a.role === "ADMIN");
    expect(admin).toBeTruthy();
    const loginRes = await page.request.post("/api/auth/demo-login", { data: { userId: admin!.id } });
    expect(loginRes.ok()).toBe(true);
    const suspendRes = await page.request.post(`/api/accounts/${userId}/eligibility`, { data: { status: "SUSPENDED" } });
    expect(suspendRes.ok()).toBe(true);
    const backRes = await page.request.post("/api/auth/demo-login", { data: { userId } });
    expect(backRes.ok()).toBe(true);

    // Every service view reflects the downgrade on the next read — nothing
    // was stored per service, so nothing had to be updated per service.
    await page.goto("/ecosystem");
    await expect(page.getByText(/VIP locked/i)).toBeVisible();
    await expect(page.getByText(/Not eligible for Game Pass/i)).toBeVisible();
    await expect(page.getByText(/Speed Boost inactive/i)).toBeVisible();
    await expect(page.getByText("SUSPENDED").first()).toBeVisible();

    await page.goto("/my/membership");
    await expect(page.getByText("Your current tier")).toBeVisible();
    await expect(page.locator("header").getByText("Tier 1", { exact: true })).toBeVisible();
  });

  test("session revocation in the portal security page", async ({ page }) => {
    const email = `portal.sessions.${Date.now().toString().slice(-6)}@example.id`;
    await page.goto("/auth");
    await page.getByRole("tab", { name: /Sign in with Email/i }).click();
    await page.getByLabel(/Email address/i).fill(email);
    await page.getByLabel(/Display name/i).first().fill("Portal Sessions User");
    // F-07 two-step sign-in: request the link, then open it (simulated
    // transport, real single-use token verification).
    await page.getByTestId("email-request").click();
    await page.getByTestId("email-open-link").click();
    await expect(page.getByTestId("session-panel")).toBeVisible();

    // A second sign-in (same account, API) creates a second active session.
    await signInByEmailViaApi(page, email);

    await page.goto("/my/security");
    await expect(page.getByRole("heading", { name: "Security & Sessions" })).toBeVisible();
    await expect(page.getByText("2 active sessions")).toBeVisible();

    // Revoke all other sessions; the current one survives.
    await page.getByRole("button", { name: "Revoke all other sessions" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Revoke all other sessions" }).click();
    await expect(page.getByText("1 active session")).toBeVisible();

    // A third session appears; revoking it individually marks it REVOKED.
    await signInByEmailViaApi(page, email);
    await page.goto("/my/security");
    await expect(page.getByText("2 active sessions")).toBeVisible();
    const otherRow = page.locator("tr", { hasText: "ACTIVE" }).filter({ hasNotText: "This device/session" });
    await otherRow.getByRole("button", { name: "Revoke" }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Revoke session" }).click();
    await expect(page.getByText("1 active session")).toBeVisible();
    await expect(page.getByText("REVOKED").first()).toBeVisible();
  });

  test("a consumer session cannot access administrator pages or APIs", async ({ page }) => {
    await registerWithOtp(page, "Portal Non Admin");

    // API level: the accounts list is ADMIN-gated and refuses a USER (403).
    const apiRes = await page.request.get("/api/accounts");
    expect(apiRes.status()).toBe(403);

    // Page level: the console surfaces the server's denial, not the data.
    await page.goto("/accounts");
    await expect(page.getByRole("alert").filter({ hasText: /not permitted/i }).first()).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });
});
