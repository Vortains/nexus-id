import { expect, test } from "@playwright/test";

test.describe("Explore the Application — public interactive demo", () => {
  test("demo loads with the honesty banner and all six modules", async ({ page }) => {
    await page.goto("/explore");
    await expect(page.getByTestId("demo-banner")).toContainText("PUBLIC DEMO");
    for (const id of ["admin", "portal", "oidc", "dicbn", "dramahits", "pasargames"]) {
      await expect(page.getByTestId(`module-tab-${id}`)).toBeVisible();
    }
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
    await page.getByTestId("module-tab-admin").click();
    const rows = page.getByTestId("audit-table").locator("tbody tr");
    const before = await rows.count();
    await page.getByTestId("module-tab-portal").click();
    await page.getByRole("button", { name: "Privacy & Consent" }).click();
    await page.getByTestId("consent-toggle-PROFILE_LINKING").click();
    await page.getByTestId("module-tab-admin").click();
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
