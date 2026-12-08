/**
 * V5 deployment runner: starts the full NEXUS-ID topology as five
 * independent processes and gates "ready" on real health/readiness
 * probes instead of fragile startup ordering.
 *
 *   node scripts/run-all.mjs           (prereqs: npm run build && npm run db:setup)
 *
 * Processes: app :3100 (Next production build), OIDC provider :4100,
 * diCBN :4101, DramaHits :4102, PasarGames.id :4103.
 *
 * Readiness model (audit V5-M4): children may start in any order. The
 * provider answers /ready only when the shared database answers; the
 * clients tolerate a not-yet-up provider (discovery is retried on the
 * next sign-in attempt, never cached as a failure); this runner polls
 * each process's probe and reports the topology READY only when all
 * five answer. Ctrl-C / SIGTERM stops children gracefully (SIGTERM,
 * wait, then SIGKILL after 8 s) and exits with their status.
 *
 * The demo runs the production BUILD under the development PROFILE:
 * APP_ENV defaults to "development" here so the labeled DEV-ONLY secret
 * fallbacks remain legal (see lib/env.mjs). Set APP_ENV=staging or
 * production (with real secrets) to run the same topology hardened —
 * startup validation then fails loudly on any missing/weak secret.
 */
import { spawn } from "child_process";
import { pinProfile } from "../lib/env.mjs";

// Canonical profile resolution (ADR-0016, F-14): the orchestrator
// resolves the profile ONCE and passes it to every child explicitly
// as both APP_ENV and the NEXUS_PROFILE pin, so no child can derive a
// different profile than its parent. A conflicting inherited pin or
// an invalid APP_ENV stops the whole topology here, before any child
// starts. (APP_ENV still defaults to "development" for the demo: the
// production BUILD under the development PROFILE.)
const resolvedEnv = { ...process.env, APP_ENV: process.env.APP_ENV ?? "development" };
const pin = pinProfile(resolvedEnv);
if (pin.errors.length > 0) {
  console.error(`[run-all] canonical profile resolution failed:\n${pin.errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}
const childEnv = { ...resolvedEnv, APP_ENV: pin.profile, NEXUS_PROFILE: pin.profile };

const SERVICES = [
  // The app is spawned as a direct node process running server.mjs (the
  // V5 production entry point: env validation + graceful shutdown), NOT
  // via `npm run start` — during the V5 failure tests, SIGTERM sent to
  // the npm wrapper did not reliably reach the Next server process.
  { name: "app", cmd: "node", args: ["server.mjs", "-p", "3100"], probe: "http://localhost:3100/api/ready" },
  { name: "idp", cmd: "node", args: ["--env-file=.env", "oidc/start.mjs"], probe: "http://localhost:4100/ready" },
  { name: "dicbn", cmd: "node", args: ["clients/dicbn/server.mjs"], probe: "http://localhost:4101/health" },
  { name: "dramahits", cmd: "node", args: ["clients/dramahits/server.mjs"], probe: "http://localhost:4102/health" },
  { name: "pasargames", cmd: "node", args: ["clients/pasargames/server.mjs"], probe: "http://localhost:4103/health" },
];

const procs = new Map();
let stopping = false;

function start(svc) {
  const child = spawn(svc.cmd, svc.args, { stdio: ["ignore", "pipe", "pipe"], env: childEnv });
  const tag = `[${svc.name}]`;
  child.stdout.on("data", (d) => process.stdout.write(d.toString().split("\n").filter(Boolean).map((l) => `${tag} ${l}\n`).join("")));
  child.stderr.on("data", (d) => process.stderr.write(d.toString().split("\n").filter(Boolean).map((l) => `${tag} ${l}\n`).join("")));
  child.on("exit", (code) => {
    console.log(`${tag} exited (${code})`);
    if (!stopping && code !== 0) {
      console.error(`${tag} died unexpectedly — stopping the topology`);
      void shutdown(1);
    }
  });
  procs.set(svc.name, child);
}

async function waitReady(svc, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const res = await fetch(svc.probe);
      if (res.ok) return true;
    } catch { /* not up yet */ }
    if (Date.now() > deadline) return false;
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function shutdown(exitCode) {
  if (stopping) return;
  stopping = true;
  for (const child of procs.values()) child.kill("SIGTERM");
  const deadline = Date.now() + 8000;
  for (const child of procs.values()) {
    while (child.exitCode === null && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (child.exitCode === null) child.kill("SIGKILL");
  }
  process.exit(exitCode);
}

process.on("SIGINT", () => void shutdown(0));
process.on("SIGTERM", () => void shutdown(0));

for (const svc of SERVICES) start(svc);
console.log(`[run-all] profile ${pin.profile} (pinned, passed explicitly to all children) — starting 5 processes, probing readiness…`);
const results = await Promise.all(SERVICES.map(async (svc) => [svc.name, await waitReady(svc)]));
for (const [name, ok] of results) console.log(`[run-all] ${name}: ${ok ? "READY" : "NOT READY (timeout)"}`);
if (results.every(([, ok]) => ok)) {
  console.log("[run-all] Topology READY: app http://localhost:3100 · IdP http://localhost:4100 · clients http://localhost:4101-4103 · ops dashboard http://localhost:3100/ops");
} else {
  console.error("[run-all] Topology did not become ready — see per-service logs above");
  await shutdown(1);
}
