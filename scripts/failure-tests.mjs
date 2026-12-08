/**
 * V5 Phase 6 — reliability & failure-injection tests.
 *
 * Self-contained: starts and stops its own processes on the demo ports
 * (3101/3102 for throwaway app instances; 4100–4103 for the provider and
 * clients). PRECONDITION: nothing else is bound to those ports (stop
 * scripts/run-all.mjs / scripts/federation.mjs first).
 *
 * Every scenario prints `RESULT <name> PASS|FAIL|FINDING — <detail>`.
 * A FINDING is a real, observed bad behavior that is reported, not
 * hidden; the script exits non-zero only on FAIL.
 *
 *   node scripts/failure-tests.mjs
 */
import { spawn } from "child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const results = [];
const children = new Set();

function result(name, status, detail) {
  results.push({ name, status });
  console.log(`RESULT ${name} ${status} — ${detail}`);
}

function start(name, cmd, args, env = {}, opts = {}) {
  const child = spawn(cmd, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  });
  child.output = "";
  child.stdout.on("data", (d) => { child.output += d.toString(); });
  child.stderr.on("data", (d) => { child.output += d.toString(); });
  children.add(child);
  child.on("exit", () => children.delete(child));
  return child;
}

async function waitExit(child, timeoutMs) {
  if (child.exitCode !== null) return child.exitCode;
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), timeoutMs);
    child.on("exit", (code) => { clearTimeout(t); resolve(code); });
  });
}

async function waitFor(url, timeoutMs = 30000, wantStatus = 200) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status === wantStatus) return res;
    } catch { /* not up */ }
    if (Date.now() > deadline) return null;
    await new Promise((r) => setTimeout(r, 400));
  }
}

async function get(url) {
  try {
    const res = await fetch(url, { redirect: "manual" });
    return { status: res.status, location: res.headers.get("location") ?? "", body: await res.text() };
  } catch (err) {
    return { status: 0, location: "", body: String(err) };
  }
}

function kill(child, signal = "SIGTERM") {
  if (child && child.exitCode === null) child.kill(signal);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- 1. env
{
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, APP_ENV: "production", DATABASE_URL: "file:./dev.db" };
  const child = spawn("node", ["oidc/start.mjs"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const code = await waitExit(child, 10000);
  if (code === 1 && out.includes("environment validation failed")) {
    result("env-production-provider-fails", "PASS", "provider exits 1 at startup in production profile with no secrets; message names the missing variables");
  } else {
    result("env-production-provider-fails", "FAIL", `exit=${code}, output tail: ${out.slice(-200)}`);
  }
}

// ---------------------------------------------------------------- 2. env app
// Two entry points are probed:
//  (a) server.mjs — the supported production entry — MUST exit non-zero.
//  (b) bare `next start` — recorded for the register: Next.js logs the
//      instrumentation error and keeps serving (known framework
//      behavior); that is precisely why server.mjs exists.
{
  const child = start("app-prod", "node", ["server.mjs", "-p", "3102"], {
    APP_ENV: "production", NEXUS_DEMO_MODE: "false", OTP_HMAC_SECRET: "", EMAIL_VERIFICATION_SECRET: "",
  });
  const code = await waitExit(child, 15000);
  if (code !== null && code !== 0) {
    result("env-production-app-fails", "PASS", `server.mjs exits ${code} at startup when the production profile lacks valid secrets — no port is opened`);
  } else {
    result("env-production-app-fails", "FAIL", `server.mjs did not fail startup (exit=${code})`);
    kill(child, "SIGKILL");
  }
  await sleep(500);

  const bare = start("app-prod-bare", "npx", ["next", "start", "-p", "3102"], {
    APP_ENV: "production", NEXUS_DEMO_MODE: "false", OTP_HMAC_SECRET: "", EMAIL_VERIFICATION_SECRET: "",
  });
  const bareCode = await waitExit(bare, 20000);
  if (bareCode === null) {
    const health = await get("http://localhost:3102/api/health");
    result("next-start-instrumentation-note", "FINDING",
      `bare 'next start' keeps serving (health=${health.status}) despite the invalid production env: Next.js logs the instrumentation throw and continues. Documented — production deployments must use server.mjs (npm run start), which fails first.`);
  } else {
    result("next-start-instrumentation-note", "PASS", `bare 'next start' also exited (${bareCode})`);
  }
  kill(bare, "SIGKILL");
  await sleep(500);
}

// ------------------------------------------------- 3. client w/o provider
const dramahits = start("dramahits", "node", ["clients/dramahits/server.mjs"]);
{
  const up = await waitFor("http://localhost:4102/health", 15000);
  const landing = await get("http://localhost:4102/");
  const login = await get("http://localhost:4102/login");
  const aliveAfter = await get("http://localhost:4102/health");
  const graceful = landing.status === 200 && aliveAfter.status === 200 &&
    (login.status >= 400 || login.location.includes("error=")) &&
    /not running|failed|error/i.test(login.body + login.location);
  result("client-without-provider", graceful ? "PASS" : "FAIL",
    `landing=${landing.status}, login attempt status=${login.status} (error surfaced, no hang), process alive after=${aliveAfter.status === 200}`);
}

// ------------------------------------------------------- 4. provider recovery
const idp = start("idp", "node", ["--env-file=.env", "oidc/start.mjs"]);
{
  const ready = await waitFor("http://localhost:4100/ready", 30000);
  const login = await get("http://localhost:4102/login");
  const ok = Boolean(ready) && login.status === 303 && login.location.startsWith("http://localhost:4100/");
  result("provider-recovery-after-client-failure", ok ? "PASS" : "FAIL",
    `after the provider starts, the SAME client process completes discovery and redirects to the issuer (status=${login.status}) — the V5 discovery-cache fix; no client restart needed`);
}

// ------------------------------------------------------------ 5. isolation
const dicbn = start("dicbn", "node", ["clients/dicbn/server.mjs"]);
const pasargames = start("pasargames", "node", ["clients/pasargames/server.mjs"]);
{
  await waitFor("http://localhost:4101/health", 15000);
  await waitFor("http://localhost:4103/health", 15000);
  kill(pasargames, "SIGKILL");
  await sleep(700);
  const dh = await get("http://localhost:4102/health");
  const dc = await get("http://localhost:4101/health");
  const idpHealth = await get("http://localhost:4100/health");
  const pg = await get("http://localhost:4103/health");
  const ok = dh.status === 200 && dc.status === 200 && idpHealth.status === 200 && pg.status === 0;
  result("client-failure-isolation", ok ? "PASS" : "FAIL",
    `PasarGames killed (health=${pg.status === 0 ? "unreachable" : pg.status}); DramaHits=${dh.status}, diCBN=${dc.status}, IdP=${idpHealth.status} — no cascade`);
}

// ------------------------------------------------------ 6. graceful shutdown
{
  kill(dicbn, "SIGTERM");
  const code = await waitExit(dicbn, 6000);
  const after = await get("http://localhost:4101/health");
  result("graceful-shutdown-client", code === 0 && after.status === 0 ? "PASS" : "FAIL",
    `diCBN exited with code ${code} on SIGTERM and released port 4101`);
}

// ------------------------------------------------------- 7. invalid signing key
{
  kill(idp, "SIGTERM");
  await waitExit(idp, 6000);
  const keysFile = path.join(root, "oidc", "keys", "jwks.json");
  const backup = readFileSync(keysFile, "utf8");
  try {
    writeFileSync(keysFile, "{ this is not json");
    const bad1 = start("idp-badkey1", "node", ["--env-file=.env", "oidc/start.mjs"]);
    const code1 = await waitExit(bad1, 10000);
    writeFileSync(keysFile, JSON.stringify({ kty: "RSA", kid: "garbage" }));
    const bad2 = start("idp-badkey2", "node", ["--env-file=.env", "oidc/start.mjs"]);
    const code2 = await waitExit(bad2, 10000);
    let detail2 = `exit=${code2}`;
    if (code2 === null) {
      const disc = await get("http://localhost:4100/.well-known/openid-configuration");
      detail2 = `still running with a garbage JWK (discovery=${disc.status}) — failure deferred, not loud at startup`;
      kill(bad2, "SIGKILL");
    }
    const loud = code1 !== null && code1 !== 0;
    result("invalid-signing-key", loud ? "PASS" : "FINDING",
      `corrupt JSON key file → provider exits ${code1} before listening (loud). Garbage-but-valid-JSON JWK → ${detail2}`);
  } finally {
    writeFileSync(keysFile, backup);
  }
  const idp2 = start("idp", "node", ["--env-file=.env", "oidc/start.mjs"]);
  const ready = await waitFor("http://localhost:4100/ready", 30000);
  result("provider-restart-recovery", ready ? "PASS" : "FAIL",
    "provider restarted with the restored key; /ready answers 200 (provider state is durable since V6 (Prisma adapter, ADR-0014); this check asserts readiness only — state survival is proven by the OIDC durability suites)");
  children.add(idp2);
  // keep a handle for final cleanup
  var idpFinal = idp2;
}

// ------------------------------------------------- 8. DB unreachable readiness
{
  const child = start("app-nodb", "node", ["server.mjs", "-p", "3101"], {
    DATABASE_URL: "file:/nonexistent-v5-dir/db.sqlite",
  });
  const health = await waitFor("http://localhost:3101/api/health", 45000);
  const ready = await get("http://localhost:3101/api/ready");
  let readyBody = null;
  try { readyBody = JSON.parse(ready.body); } catch { /* not json */ }
  const ok = Boolean(health) && ready.status === 503 && readyBody?.checks?.database === "error";
  result("db-unreachable-readiness", ok ? "PASS" : "FAIL",
    `throwaway app instance with an unreachable DATABASE_URL: /api/health=${health ? 200 : "timeout"} (liveness independent), /api/ready=${ready.status} with database=error — the demo database was never touched`);
  kill(child, "SIGTERM");
  await waitExit(child, 8000);
  kill(child, "SIGKILL");
}

// ---------------------------------------------------------------- cleanup
for (const child of [...children]) kill(child, "SIGTERM");
await sleep(800);
for (const child of [...children]) kill(child, "SIGKILL");

const fails = results.filter((r) => r.status === "FAIL").length;
const findings = results.filter((r) => r.status === "FINDING").length;
console.log(`SUMMARY failure-tests: ${results.length - fails - findings} PASS, ${findings} FINDING, ${fails} FAIL`);
process.exit(fails > 0 ? 1 : 0);
