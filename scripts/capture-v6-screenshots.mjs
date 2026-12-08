/**
 * Captures the V6 screenshots in docs/screenshots-v6/ against the
 * running demo topology (start scripts/run-all.mjs first, seeded DB).
 *
 *   node scripts/capture-v6-screenshots.mjs
 *
 * Shots: federated SSO (DramaHits signed in), consumer portal overview,
 * ecosystem view, ops dashboard (admin), and the Audit page's hash-chain
 * integrity status. Non-browser evidence (PostgreSQL state, anchor
 * verification, backup/restore) is saved alongside as text by the V6
 * runbook — a terminal's output is evidence, not a screenshot.
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createPrismaClient } from "../lib/prisma-client.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "docs", "screenshots-v6");
mkdirSync(outDir, { recursive: true });

const APP = "http://localhost:3100";
const DRAMAHITS = "http://localhost:4102";

const prisma = createPrismaClient();
const admin = await prisma.user.findFirst({ where: { role: "ADMIN" } });
await prisma.$disconnect();
if (!admin) throw new Error("seeded admin not found — run npm run db:setup first");

async function demoLogin(userId) {
  const res = await fetch(`${APP}/api/auth/demo-login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ userId }),
  });
  if (!res.ok) throw new Error(`demo-login failed: ${res.status}`);
  const cookie = res.headers.get("set-cookie");
  const value = cookie.split(";")[0].split("=").slice(1).join("=");
  return { name: "nexus-session", value, domain: "localhost", path: "/" };
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, name), fullPage: true });
  console.log("captured", name);
};

// 1 — Federated SSO: fresh account via the portal detour, signed in at DramaHits.
const stamp = Date.now().toString().slice(-6);
await page.goto(`${DRAMAHITS}/`);
await page.getByTestId("signin").click();
await page.waitForURL((u) => u.href.startsWith(`${APP}/auth`), { timeout: 30_000 });
await page.getByRole("tab", { name: /Sign in with WhatsApp/i }).click();
await page.getByLabel(/WhatsApp phone number/i).fill(`0818${stamp}6`);
await page.getByLabel(/Display name/i).first().fill("V6 Screenshot User");
await page.getByTestId("otp-request").click();
const code = (await page.getByTestId("demo-otp").textContent())?.replace(/\D/g, "").slice(-6) ?? "";
await page.getByLabel(/Enter 6-digit OTP/i).fill(code);
await page.getByTestId("otp-verify").click();
await page.getByTestId("consent-approve").waitFor({ timeout: 30_000 });
await page.getByTestId("consent-approve").click();
await page.getByTestId("tier").waitFor({ timeout: 30_000 });
await shot("federated-sso-dramahits.png");

// 2 — Consumer portal overview (same session).
await page.goto(`${APP}/my`);
await page.getByText(/Welcome back/i).waitFor({ timeout: 30_000 });
await shot("consumer-portal-overview.png");

// 3 — Ecosystem view.
await page.goto(`${APP}/ecosystem`);
await page.getByRole("heading", { name: "DIGDAYA Ecosystem" }).waitFor({ timeout: 30_000 });
await shot("ecosystem.png");

// 4 — Ops dashboard (admin session).
await context.addCookies([await demoLogin(admin.id)]);
await page.goto(`${APP}/ops`);
await page.getByText(/Operations/i).first().waitFor({ timeout: 30_000 });
await shot("ops-dashboard.png");

// 5 — Audit page: run the chain verification and capture CHAIN INTACT.
await page.goto(`${APP}/audit`);
await page.getByRole("button", { name: "Verify integrity" }).click();
await page.getByText("CHAIN INTACT").waitFor({ timeout: 30_000 });
await shot("security-hash-chain-status.png");

await browser.close();
console.log("done");
