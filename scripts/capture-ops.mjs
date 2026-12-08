import { chromium } from "@playwright/test";
import { createPrismaClient } from "../lib/prisma-client.mjs";
const prisma = createPrismaClient();
const admin = await prisma.user.findFirst({ where: { role: "ADMIN" } });
const res = await fetch("http://localhost:3100/api/auth/demo-login", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: admin.id }),
});
if (!res.ok) throw new Error(`demo-login failed: ${res.status}`);
const cookieHeader = res.headers.get("set-cookie");
const token = cookieHeader.split(";")[0].split("=").slice(1).join("=");
const browser = await chromium.launch({ executablePath: process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux/chrome", args: ["--no-sandbox"] }).catch(() => chromium.launch());
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.addCookies([{ name: "nexus-session", value: token, domain: "localhost", path: "/" }]);
const page = await ctx.newPage();
await page.goto("http://localhost:3100/ops", { waitUntil: "networkidle" });
await page.getByText("Service health").waitFor({ timeout: 20000 });
await page.screenshot({ path: "docs/screenshots-v5/ops-dashboard.png", fullPage: true });
console.log("screenshot saved");
await browser.close();
await prisma.$disconnect();
