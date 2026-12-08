/**
 * Demo launcher: starts the full V4 federation topology in one terminal —
 * the main NEXUS-ID app (production build on :3100), the OIDC provider
 * (:4100), and the three simulated clients (:4101–:4103). Ctrl-C stops all.
 *
 * Prereqs: `npm run build` and `npm run db:setup` have been run, and the
 * Prisma engine env vars are set in this shell (see docs/testing.md).
 */
import { spawn } from "child_process";
import { pinProfile } from "../lib/env.mjs";

// Canonical profile resolution (ADR-0016, F-14): resolve ONCE here and
// pass APP_ENV + the NEXUS_PROFILE pin explicitly to every child.
const resolvedEnv = { ...process.env, APP_ENV: process.env.APP_ENV ?? "development" };
const pin = pinProfile(resolvedEnv);
if (pin.errors.length > 0) {
  console.error(`[federation] canonical profile resolution failed:\n${pin.errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}
const baseEnv = { ...resolvedEnv, APP_ENV: pin.profile, NEXUS_PROFILE: pin.profile };

const procs = [];
function start(name, command, args, env = {}) {
  // V5: the demo runs the production BUILD under the development
  // environment PROFILE (labeled DEV-ONLY secret fallbacks stay legal);
  // APP_ENV is explicit here instead of being inherited by accident.
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], env: { ...baseEnv, ...env } });
  const tag = `[${name}]`;
  child.stdout.on("data", (d) => process.stdout.write(d.toString().split("\n").filter(Boolean).map((l) => `${tag} ${l}\n`).join("")));
  child.stderr.on("data", (d) => process.stderr.write(d.toString().split("\n").filter(Boolean).map((l) => `${tag} ${l}\n`).join("")));
  child.on("exit", (code) => console.log(`${tag} exited (${code})`));
  procs.push(child);
  return child;
}

// Direct node spawn of the V5 production entry point (not `npm run
// start`): the npm wrapper does not reliably forward SIGTERM (V5 finding).
start("app", "node", ["server.mjs", "-p", "3100"]);
start("idp", "npm", ["run", "oidc"]);
start("dicbn", "npm", ["run", "client:dicbn"]);
start("dramahits", "npm", ["run", "client:dramahits"]);
start("pasargames", "npm", ["run", "client:pasargames"]);

console.log("[federation] Starting: app http://localhost:3100 · IdP http://localhost:4100 · clients http://localhost:4101-4103");
const stop = () => { for (const p of procs) p.kill("SIGTERM"); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
