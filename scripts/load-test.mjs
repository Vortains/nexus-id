/**
 * V5 Phase 7 — modest, reproducible load test against the SANDBOX
 * topology (scripts/run-all.mjs must be running).
 *
 *   node scripts/load-test.mjs
 *
 * Bounds (deliberately small — the sandbox has 1.5 shared CPUs):
 * ≤10 concurrent requests per scenario, ~1,600 requests total. These
 * numbers describe THIS sandbox only; docs/load-testing-report.md
 * states explicitly that they do not indicate production capacity.
 *
 * Scenarios: app health, OIDC discovery, OIDC JWKS, OTP request
 * (write path: challenge + HMAC + audit), session validation
 * (/api/me/overview), consent read, consent write (toggle, appends to
 * the hash-chained history), ecosystem entitlement lookup, admin
 * dashboard API. The full authorization-code token exchange is NOT
 * loaded (it needs a browser-driven login per code); discovery + JWKS
 * are its hot read paths and are loaded instead — stated in the report.
 */
const APP = process.env.NEXUS_APP_ORIGIN ?? "http://localhost:3100";
const IDP = process.env.OIDC_ISSUER ?? "http://localhost:4100";

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

async function runScenario(name, { requests, concurrency, makeRequest }) {
  const latencies = [];
  let errors = 0;
  let next = 0;
  const started = performance.now();
  async function worker() {
    while (next < requests) {
      const i = next++;
      const t0 = performance.now();
      try {
        const status = await makeRequest(i);
        if (status >= 400) errors += 1;
      } catch {
        errors += 1;
      }
      latencies.push(performance.now() - t0);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  const seconds = (performance.now() - started) / 1000;
  latencies.sort((a, b) => a - b);
  const row = {
    name, requests, concurrency,
    throughput: Number((requests / seconds).toFixed(1)),
    p50: Math.round(percentile(latencies, 50)),
    p95: Math.round(percentile(latencies, 95)),
    p99: Math.round(percentile(latencies, 99)),
    errorRate: Number(((errors / requests) * 100).toFixed(1)),
  };
  console.log(`LOAD ${name} req=${requests} c=${concurrency} rps=${row.throughput} p50=${row.p50}ms p95=${row.p95}ms p99=${row.p99}ms errors=${row.errorRate}%`);
  return row;
}

async function statusOf(url, opts = {}) {
  const res = await fetch(url, opts);
  await res.arrayBuffer(); // drain
  return res.status;
}

// ---- setup: one user session (OTP) and one admin session (demo-login)
const phone = `0813${String(Date.now()).slice(-8)}`;
const otpRes = await fetch(`${APP}/api/auth/otp/request`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone }),
});
const otpJson = await otpRes.json();
if (!otpJson.demoCode) throw new Error("load-test setup: no demo code (app not in demo mode?)");
const verifyRes = await fetch(`${APP}/api/auth/otp/verify`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ phone, code: otpJson.demoCode }),
});
if (!verifyRes.ok) throw new Error("load-test setup: OTP verify failed");
const userCookie = verifyRes.headers.get("set-cookie").split(";")[0];

const overviewRes = await fetch(`${APP}/api/me/overview`, { headers: { cookie: userCookie } });
const overview = await overviewRes.json();
const userId = overview?.user?.id ?? overview?.account?.id;
if (!userId) throw new Error("load-test setup: could not resolve the test user's id from /api/me/overview");

const adminListRes = await fetch(`${APP}/api/auth/demo-accounts`);
const adminList = await adminListRes.json();
const admin = (adminList.accounts ?? adminList).find((a) => a.role === "ADMIN");
const adminLogin = await fetch(`${APP}/api/auth/demo-login`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: admin.id }),
});
if (!adminLogin.ok) throw new Error("load-test setup: demo-login failed");
const adminCookie = adminLogin.headers.get("set-cookie").split(";")[0];

const discovery = await (await fetch(`${IDP}/.well-known/openid-configuration`)).json();
const jwksUri = discovery.jwks_uri;

const rows = [];
rows.push(await runScenario("app-health", { requests: 300, concurrency: 10, makeRequest: () => statusOf(`${APP}/api/health`) }));
rows.push(await runScenario("oidc-discovery", { requests: 300, concurrency: 10, makeRequest: () => statusOf(`${IDP}/.well-known/openid-configuration`) }));
rows.push(await runScenario("oidc-jwks", { requests: 300, concurrency: 10, makeRequest: () => statusOf(jwksUri) }));
rows.push(await runScenario("otp-request", {
  requests: 120, concurrency: 5,
  makeRequest: (i) => statusOf(`${APP}/api/auth/otp/request`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone: `0857${String(10000000 + i)}` }),
  }),
}));
rows.push(await runScenario("session-validation", { requests: 300, concurrency: 10, makeRequest: () => statusOf(`${APP}/api/me/overview`, { headers: { cookie: userCookie } }) }));
// GET /api/consent requires ?userId= by design (F-02 owner-or-admin read).
rows.push(await runScenario("consent-read", { requests: 200, concurrency: 10, makeRequest: () => statusOf(`${APP}/api/consent?userId=${userId}`, { headers: { cookie: adminCookie } }) }));
rows.push(await runScenario("consent-write-toggle", {
  requests: 60, concurrency: 5,
  makeRequest: (i) => statusOf(`${APP}/api/consent`, {
    method: "POST", headers: { "content-type": "application/json", cookie: userCookie },
    body: JSON.stringify({ userId, purpose: "MARKETING_COMMUNICATION", granted: i % 2 === 0 }),
  }),
}));
rows.push(await runScenario("ecosystem-entitlements", { requests: 200, concurrency: 10, makeRequest: () => statusOf(`${APP}/api/me/ecosystem`, { headers: { cookie: userCookie } }) }));
rows.push(await runScenario("admin-dashboard", { requests: 200, concurrency: 10, makeRequest: () => statusOf(`${APP}/api/dashboard`, { headers: { cookie: adminCookie } }) }));

console.log("LOAD-RESULTS-JSON " + JSON.stringify(rows));
