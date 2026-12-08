import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  reporter: "list",
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100", trace: "retain-on-failure" },
  // V3: the default 5 s expect timeout is too tight for first-hit POSTs
  // against the Next.js DEV server in this sandbox (1.5 shared CPUs;
  // routes compile on demand — an OTP verify or guest sign-in can take
  // >5 s cold while later identical calls take <1 s). Assertions are
  // unchanged; they simply get a realistic window. On a normal dev
  // machine everything resolves in well under a second.
  expect: { timeout: 15_000 },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev -- -p 3100",
    url: "http://localhost:3100",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
