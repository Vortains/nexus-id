/**
 * Captures the V4 federation screenshots in docs/screenshots-v4/ by
 * driving a real browser through the actual federated journey against
 * the running demo topology (starting any missing process first).
 *
 *   node scripts/capture-v4-screenshots.mjs
 *
 * Requires a seeded database (npm run db:setup). Creates one fresh demo
 * account via the WhatsApp OTP flow, exactly like a user would.
 */
import { chromium } from "@playwright/test";
import { spawn } from "child_process";
import { mkdirSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "docs", "screenshots-v4");
mkdirSync(outDir, { recursive: true });

const spawned = [];
async function ensure(url, command, args) {
  try {
    const res = await fetch(url);
    if (res.ok) return;
  } catch { /* start it */ }
  const child = spawn(command, args, { cwd: root, stdio: "ignore", env: process.env });
  spawned.push(child);
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server at ${url} did not come up`);
}

const APP = "http://localhost:3100";
const IDP = "http://localhost:4100";
const DRAMAHITS = "http://localhost:4102";
const PASARGAMES = "http://localhost:4103";

await ensure(`${APP}/auth`, "npm", ["run", "dev", "--", "-p", "3100"]);
await ensure(`${IDP}/.well-known/openid-configuration`, "node", ["--env-file=.env", "oidc/start.mjs"]);
await ensure(`${DRAMAHITS}/`, "node", ["clients/dramahits/server.mjs"]);
await ensure(`${PASARGAMES}/`, "node", ["clients/pasargames/server.mjs"]);

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, name), fullPage: true });
  console.log("captured", name);
};
const stamp = Date.now().toString().slice(-6);
const phone = `0817${stamp}5`;

// 1 — DramaHits landing (simulated client).
await page.goto(`${DRAMAHITS}/`);
await page.getByTestId("signin").waitFor();
await shot("01-dramahits-landing.png");

// 2 — The sign-in detour lands on the NEXUS-ID auth portal.
await page.getByTestId("signin").click();
await page.waitForURL((u) => u.href.startsWith(`${APP}/auth`), { timeout: 30_000 });
await page.getByRole("tab", { name: /Sign in with WhatsApp/i }).click();
await page.getByLabel(/WhatsApp phone number/i).fill(phone);
await page.getByLabel(/Display name/i).first().fill("Screenshot Journey User");
await page.getByTestId("otp-request").click();
await page.getByTestId("demo-otp").waitFor();
await shot("02-nexus-auth-portal-detour.png");
const code = (await page.getByTestId("demo-otp").textContent())?.replace(/\D/g, "").slice(-6) ?? "";
await page.getByLabel(/Enter 6-digit OTP/i).fill(code);
await page.getByTestId("otp-verify").click();

// 3 — IdP consent screen (marketing unavailable: central consent absent).
await page.getByTestId("consent-approve").waitFor({ timeout: 30_000 });
await shot("03-idp-consent-dramahits.png");
await page.getByTestId("consent-approve").click();

// 4 — DramaHits signed in via NEXUS-ID.
await page.getByTestId("tier").waitFor({ timeout: 30_000 });
await shot("04-dramahits-signed-in.png");

// 5 — PasarGames via SSO (no credential entry; consent only).
await page.goto(`${PASARGAMES}/`);
await page.getByTestId("signin").click();
await page.getByTestId("consent-approve").waitFor({ timeout: 30_000 });
await page.getByTestId("consent-approve").click();
await page.getByTestId("tier").waitFor({ timeout: 30_000 });
await shot("05-pasargames-sso-signed-in.png");

// 6 — Grant marketing centrally in the portal.
const portal = await context.newPage();
await portal.goto(`${APP}/my/privacy`);
await portal.getByRole("heading", { name: "Privacy & Consent" }).waitFor();
const marketing = portal.getByRole("switch", { name: "Marketing Communication consent" });
if ((await marketing.getAttribute("aria-checked")) !== "true") await marketing.click();
await portal.getByText(/Marketing Communication granted/i).waitFor();
await portal.screenshot({ path: path.join(outDir, "06-portal-marketing-granted.png"), fullPage: true });
console.log("captured 06-portal-marketing-granted.png");

// 7 — Fresh PasarGames flow: marketing scope now offered; claims arrive.
await page.goto(`${PASARGAMES}/`);
await page.getByRole("button", { name: "Sign out" }).click();
await page.getByRole("button", { name: "Yes, sign me out" }).click();
await page.getByTestId("signin").waitFor({ timeout: 30_000 });
await page.getByTestId("signin").click();
await page.getByTestId("consent-scope-marketing").waitFor({ timeout: 30_000 });
await page.getByTestId("consent-scope-marketing").check();
await page.screenshot({ path: path.join(outDir, "07-idp-consent-marketing-available.png"), fullPage: true });
console.log("captured 07-idp-consent-marketing-available.png");
await page.getByTestId("consent-approve").click();
await page.getByTestId("marketing-status").waitFor({ timeout: 30_000 });
await page.getByText(/OPTED IN/).waitFor();
await shot("08-pasargames-marketing-opted-in.png");

// 9 — Revoke centrally; the client's next userinfo read loses the claims.
await portal.goto(`${APP}/my/privacy`);
await marketing.click();
await portal.getByRole("alertdialog").getByRole("button", { name: "Revoke consent" }).click();
await portal.getByText(/Marketing Communication revoked/i).waitFor();
await page.getByTestId("refresh-userinfo").click();
await page.getByText(/NO MARKETING CLAIMS/).waitFor({ timeout: 30_000 });
await shot("09-pasargames-after-revocation.png");

await browser.close();
for (const child of spawned) child.kill("SIGTERM");
console.log("done");
