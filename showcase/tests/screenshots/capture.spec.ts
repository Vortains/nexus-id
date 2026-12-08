import { test } from "@playwright/test";
import path from "node:path";

const OUT = path.resolve(__dirname, "../../screenshots");

test.describe("showcase screenshots", () => {
  test("capture all sections", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: path.join(OUT, "01-overview.png"), fullPage: true });

    await page.goto("/architecture");
    await page.getByTestId("arch-node-oidc-provider").click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, "02-architecture-explorer.png"), fullPage: true });

    await page.goto("/live");
    // Wait for the status strip to resolve to a definite state.
    await page
      .getByTestId("service-status-app")
      .getByText(/RUNNING|NOT RUNNING/)
      .waitFor({ timeout: 20_000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, "03-live-product.png"), fullPage: true });

    await page.goto("/security");
    await page.getByTestId("control-hash-chain").click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, "04-security-center.png"), fullPage: true });

    await page.goto("/evidence");
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: path.join(OUT, "05-evidence-center.png"), fullPage: true });

    await page.goto("/limitations");
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: path.join(OUT, "06-limitations.png"), fullPage: true });

    await page.goto("/guided");
    await page.getByTestId("demo-step-3").click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, "07-guided-demo.png"), fullPage: true });
  });
});
