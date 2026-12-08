/**
 * Production build (Final Security Cleanup, Phase 3 / ADR-0016).
 *
 *   npm run build:production
 *
 * Builds the SAME application for a production deployment with the
 * demo surface STRUCTURALLY EXCLUDED from the artifact:
 *
 *   1. The demo-only API routes (src/app/api/auth/demo-accounts,
 *      src/app/api/auth/demo-login) are moved out of the source tree
 *      for the duration of the build — they are never compiled, so
 *      they do not exist in the production route inventory at all.
 *   2. src/components/demo-switcher.tsx is replaced by
 *      demo-switcher.production.tsx (null components with the same
 *      prop shapes) — the production UI bundle contains no switcher
 *      code, no demo-login fetch, and no demo strings.
 *
 * Everything is restored afterwards (including on failure or signal),
 * so the working tree is never left in the swapped state; a leftover
 * stash from a killed run is restored automatically at startup.
 *
 * This is build-time exclusion, not UI hiding and not only a runtime
 * gate: the runtime profile gate (src/server/demo.ts) remains as the
 * second layer for non-production builds. The demo OTP / email demo
 * token fields are NOT separate routes — they are fields of the real
 * auth routes that the server only populates when the profile gate
 * allows it, and production startup validation forbids demo mode.
 *
 * After building, this script verifies the artifact: the route
 * inventory (.next/app-path-routes-manifest.json) must contain no
 * demo routes. Run the bundle greps documented in
 * docs/deployment.md for the remaining inspection evidence.
 */
import { spawn } from "child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, copyFileSync, rmSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const stashDir = path.join(root, ".demo-stash");
const DEMO_ROUTES = [
  "src/app/api/auth/demo-accounts",
  "src/app/api/auth/demo-login",
];
const SWITCHER = "src/components/demo-switcher.tsx";
const SWITCHER_STUB = "src/components/demo-switcher.production.tsx";

function stashPath(rel) {
  return path.join(stashDir, rel);
}

function restore() {
  if (!existsSync(stashDir)) return;
  for (const rel of DEMO_ROUTES) {
    const from = stashPath(rel);
    if (existsSync(from)) {
      rmSync(path.join(root, rel), { recursive: true, force: true });
      mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      renameSync(from, path.join(root, rel));
    }
  }
  const stashedSwitcher = stashPath(SWITCHER);
  if (existsSync(stashedSwitcher)) {
    copyFileSync(stashedSwitcher, path.join(root, SWITCHER));
  }
  rmSync(stashDir, { recursive: true, force: true });
  console.log("[build:production] demo sources restored");
}

function stash() {
  mkdirSync(stashDir, { recursive: true });
  for (const rel of DEMO_ROUTES) {
    const dest = stashPath(rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    renameSync(path.join(root, rel), dest);
  }
  const swDest = stashPath(SWITCHER);
  mkdirSync(path.dirname(swDest), { recursive: true });
  copyFileSync(path.join(root, SWITCHER), swDest);
  copyFileSync(path.join(root, SWITCHER_STUB), path.join(root, SWITCHER));
  console.log("[build:production] demo routes + switcher UI excluded from this build");
}

// Recover from a previous interrupted run before doing anything else.
if (existsSync(stashDir)) {
  console.warn("[build:production] leftover .demo-stash found — restoring first");
  restore();
}

let restored = false;
const restoreOnce = () => { if (!restored) { restored = true; restore(); } };
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { restoreOnce(); process.exit(130); });

stash();
const env = { ...process.env, APP_ENV: "production", NEXUS_PROFILE: "production", NEXUS_PRODUCTION_BUILD: "1" };
const child = spawn("npm", ["run", "build"], { cwd: root, env, stdio: "inherit" });
const code = await new Promise((resolve) => child.on("exit", resolve));
restoreOnce();

if (code !== 0) {
  console.error(`[build:production] build failed (exit ${code})`);
  process.exit(code ?? 1);
}

// Verify the artifact: no demo routes in the production route inventory.
const manifestPath = path.join(root, ".next", "app-path-routes-manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const routes = Object.values(manifest);
const demoRoutes = routes.filter((r) => String(r).includes("demo-login") || String(r).includes("demo-accounts"));
console.log(`[build:production] route inventory: ${routes.length} routes`);
if (demoRoutes.length > 0) {
  console.error(`[build:production] FAIL: demo routes present in production build: ${demoRoutes.join(", ")}`);
  process.exit(1);
}
console.log("[build:production] verified: no demo routes in the production route inventory");
