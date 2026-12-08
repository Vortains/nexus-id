import { expect, test } from "@playwright/test";

test.describe("NEXUS-ID Competition Experience", () => {
  test("overview renders with the honest positioning and navigation", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /One identity for the whole/ })).toBeVisible();
    await expect(page.getByText("Competition Demo Ready — Not Production Ready").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Architecture", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Evidence", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Guided Demo", exact: true })).toBeVisible();
    // The overview must never claim production readiness.
    await expect(page.getByText(/production-ready(?! — Not)/i)).toHaveCount(0);
  });

  test("every primary navigation target renders", async ({ page }) => {
    const targets: [string, RegExp][] = [
      ["/architecture", /One authority, three services/],
      ["/live", /The actual application/],
      ["/security", /Controls you can inspect/],
      ["/evidence", /Every number traceable/],
      ["/limitations", /What is not verified/],
      ["/guided", /Eleven steps, all of them real/],
    ];
    for (const [path, heading] of targets) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    }
  });

  test("architecture explorer selection changes the inspector and highlights flows", async ({ page }) => {
    await page.goto("/architecture");
    const inspector = page.getByTestId("arch-inspector");
    await expect(inspector.getByRole("heading", { name: "NEXUS-ID Core" })).toBeVisible();

    await page.getByTestId("arch-node-oidc-provider").click();
    await expect(inspector.getByRole("heading", { name: "OIDC Provider" })).toBeVisible();
    await expect(inspector.getByText(/Authorization Code Flow with PKCE S256/)).toBeVisible();

    await page.getByTestId("arch-node-vendor-transports").click();
    await expect(inspector.getByRole("heading", { name: /Vendor Transports/ })).toBeVisible();
    await expect(inspector.getByText("SIMULATED TRANSPORT", { exact: true })).toBeVisible();
  });

  test("security explorer selection changes the control detail", async ({ page }) => {
    await page.goto("/security");
    const inspector = page.getByTestId("control-inspector");
    await expect(inspector.getByRole("heading", { name: "Server-side session resolution" })).toBeVisible();
    await page.getByTestId("control-hash-chain").click();
    await expect(inspector.getByRole("heading", { name: "Hash-chained audit records" })).toBeVisible();
    await expect(inspector.getByText(/F-06 Verified/)).toBeVisible();
  });

  test("evidence center renders the authoritative figures with sources", async ({ page }) => {
    await page.goto("/evidence");
    await expect(page.getByText("205 passed · 9 skipped")).toBeVisible();
    await expect(page.getByText("214/214").first()).toBeVisible();
    await expect(page.getByText("60 routes").first()).toBeVisible();
    await expect(page.getByText("docs/v6-changelog.md").first()).toBeVisible();
    // Findings board: F-14 verified, F-15 addressed.
    await expect(page.getByText("Profile-derivation timing")).toBeVisible();
    // Load table: the resolved 63 ms figure.
    await expect(page.getByText("63 ms").first()).toBeVisible();
  });

  test("limitations page discloses the NOT VERIFIED items", async ({ page }) => {
    await page.goto("/limitations");
    await expect(page.getByText("KMS/HSM key custody")).toBeVisible();
    await expect(page.getByText("Docker runtime")).toBeVisible();
    await expect(page.getByRole("heading", { name: /npm audit/ })).toBeVisible();
    await expect(page.getByText("F-01 through F-14: Verified")).toBeVisible();
  });

  test("live page shows service status (down state gives startup instructions)", async ({ page }) => {
    await page.goto("/live");
    await expect(page.getByTestId("service-status-app")).toBeVisible();
    await expect(page.getByTestId("launch-card-admin-console")).toBeVisible();
    // Whether the topology happens to be up or down, the status strip must
    // resolve to a definite state (RUNNING / NOT RUNNING), never hang.
    await expect(
      page.getByTestId("service-status-app").getByText(/RUNNING|NOT RUNNING/),
    ).toBeVisible({ timeout: 20_000 });
  });

  test("status API returns a well-formed payload", async ({ request }) => {
    const res = await request.get("/api/status");
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(typeof body.checkedAt).toBe("string");
    expect(body.services).toHaveLength(5);
    for (const s of body.services) {
      expect(["up", "down"]).toContain(s.status);
      expect(["app", "idp", "dicbn", "dramahits", "pasargames"]).toContain(s.id);
    }
  });

  test("guided demo advances through steps and links the real app", async ({ page }) => {
    await page.goto("/guided");
    const panel = page.getByTestId("demo-panel");
    await expect(panel.getByText("Step 1 of 11")).toBeVisible();
    await expect(panel.getByRole("heading", { name: "The fragmentation problem" })).toBeVisible();

    await page.getByTestId("demo-next").click();
    await expect(panel.getByText("Step 2 of 11")).toBeVisible();
    await expect(panel.getByRole("heading", { name: "Open the architecture" })).toBeVisible();

    // Jump to the DramaHits step: it must link the real client and carry
    // manual instructions, not a fake login button.
    await page.getByTestId("demo-step-3").click();
    await expect(panel.getByText("Step 3 of 11")).toBeVisible();
    const dhLink = panel.getByRole("link", { name: /DramaHits client/ });
    await expect(dhLink).toHaveAttribute("href", "http://localhost:4102/");
    await expect(panel.getByText(/never sees a password/)).toBeVisible();
  });
});
