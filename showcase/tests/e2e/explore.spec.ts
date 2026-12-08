import { expect, test } from "@playwright/test";

test.describe("Explore the Application — public interactive demo", () => {
  test("demo loads with the honesty banner and all ten modules", async ({ page }) => {
    await page.goto("/explore");
    await expect(page.getByTestId("demo-banner")).toContainText("PUBLIC DEMO");
    for (const id of ["admin", "portal", "consent", "ecosystem", "audit", "simulator", "oidc", "dicbn", "dramahits", "pasargames"]) {
      await expect(page.getByTestId(`module-tab-${id}`)).toBeVisible();
    }
  });

  test("consent hub fan-out delivers, and DLQ replay works under vendor failure", async ({ page }) => {
    await page.goto("/explore");
    await page.getByTestId("module-tab-simulator").click();
    await page.getByTestId("sim-mode-UNAVAILABLE").click();
    await page.getByTestId("module-tab-consent").click();
    await expect(page.getByTestId("sync-empty")).toBeVisible();
    await page.getByTestId("hub-toggle-MARKETING_COMMUNICATION").click();
    const events = page.getByTestId("sync-events");
    await expect(events).toContainText("DLQ");
    await page.getByTestId("dlq-replay").click();
    await expect(events).not.toContainText("DLQ");
  });

  test("scenario D: changing the CBN relationship re-derives the tier across modules", async ({ page }) => {
    await page.goto("/explore");
    // Default account Sari starts ACTIVE (Tier 2). Suspend it.
    await page.getByTestId("module-tab-portal").click();
    await page.getByRole("button", { name: "Membership & Benefits" }).click();
    await page.getByTestId("cbn-set-SUSPENDED").click();
    await expect(page.getByTestId("cbn-control")).toContainText("derived tier: 1");
    await page.getByTestId("module-tab-ecosystem").click();
    await expect(page.getByTestId("eco-dramahits")).toContainText("Tier 1");
    await expect(page.getByTestId("eco-dramahits")).not.toContainText("Premium bundle");
  });

  test("integration simulator: CBN verification applies only on simulated success", async ({ page }) => {
    await page.goto("/explore");
    // Switch to Bima (Tier 1, no CBN relationship).
    await page.getByLabel("Sample account:").selectOption("demo-bima");
    await page.getByTestId("module-tab-simulator").click();
    await page.getByTestId("sim-mode-TIMEOUT").click();
    await page.getByTestId("sim-run-cbn").click();
    await expect(page.getByTestId("sim-result")).toContainText("Timed out");
    await page.getByTestId("module-tab-portal").click();
    await page.getByRole("button", { name: "Membership & Benefits" }).click();
    await expect(page.getByTestId("cbn-control")).toContainText("derived tier: 1");
    // Now under NORMAL the same call succeeds and the tier rises.
    await page.getByTestId("module-tab-simulator").click();
    await page.getByTestId("sim-mode-NORMAL").click();
    await page.getByTestId("sim-run-cbn").click();
    await expect(page.getByTestId("sim-result")).toContainText("Succeeded");
    await page.getByTestId("module-tab-portal").click();
    await page.getByRole("button", { name: "Membership & Benefits" }).click();
    await expect(page.getByTestId("cbn-control")).toContainText("derived tier: 2");
  });

  test("scenario 3+4: revoking marketing consent flips the access decision to DENY", async ({ page }) => {
    await page.goto("/explore");
    await page.getByTestId("module-tab-portal").click();
    await page.getByRole("button", { name: "Privacy & Consent" }).click();
    const decision = page.getByTestId("decision-result");
    // Default sample account (Sari) has marketing granted; decision panel
    // defaults to the marketing capability.
    await expect(decision).toContainText("ALLOW");
    await page.getByTestId("consent-toggle-MARKETING_COMMUNICATION").click();
    await expect(decision).toContainText("DENY");
    await page.getByTestId("consent-toggle-MARKETING_COMMUNICATION").click();
    await expect(decision).toContainText("ALLOW");
  });

  test("scenario 5: SSO sign-in in one client is recognized by another client", async ({ page }) => {
    await page.goto("/explore");
    await page.getByTestId("module-tab-dramahits").click();
    await page.getByTestId("client-signin-dramahits").click();
    await expect(page.getByTestId("client-dramahits")).toContainText("Signed in as");
    await page.getByTestId("module-tab-pasargames").click();
    await expect(page.getByTestId("client-pasargames")).toContainText("session recognized from DramaHits");
  });

  test("scenario 7: OIDC flow reaches synthetic token claims", async ({ page }) => {
    await page.goto("/explore");
    await page.getByTestId("module-tab-oidc").click();
    await page.getByRole("button", { name: /Send authorization request/ }).click();
    await expect(page.getByTestId("oidc-step-consent")).toBeVisible();
    await page.getByRole("button", { name: /Approve \(DEMO\)/ }).click();
    await expect(page.getByTestId("oidc-step-code")).toContainText("SYNTHETIC");
    await page.getByRole("button", { name: /Exchange code for tokens/ }).click();
    await expect(page.getByTestId("oidc-step-tokens")).toContainText("nexus:tier");
  });

  test("scenario 6: a consent change appends a record to the demo audit log", async ({ page }) => {
    await page.goto("/explore");
    await page.getByTestId("module-tab-audit").click();
    const rows = page.getByTestId("audit-table").locator("tbody tr");
    const before = await rows.count();
    await page.getByTestId("module-tab-portal").click();
    await page.getByRole("button", { name: "Privacy & Consent" }).click();
    await page.getByTestId("consent-toggle-PROFILE_LINKING").click();
    await page.getByTestId("module-tab-audit").click();
    await expect(rows).toHaveCount(before + 1);
  });

  test("mobile navigation reaches the demo", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await page
      .getByRole("navigation", { name: "Primary mobile" })
      .getByRole("link", { name: "Explore the Application" })
      .click();
    await expect(page.getByTestId("demo-banner")).toBeVisible();
  });
});
