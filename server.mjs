/**
 * Production entry point for the NEXUS-ID app (V5).
 *
 *   npm run start -- -p 3100        (after npm run build)
 *
 * Why a custom server instead of bare `next start`: environment
 * validation must be able to STOP the process. The V5 failure tests
 * proved that throwing from Next's instrumentation register() only logs
 * the error — `next start` keeps serving with an invalid production
 * configuration. This entry point validates FIRST (lib/env.mjs): in
 * staging/production profiles any missing, short, or DEV-ONLY secret —
 * or NEXUS_DEMO_MODE=true — exits the process with code 1 before a port
 * is opened. In development/test it prints warnings and continues, so
 * the demo and the test suites are unaffected. `next dev` (used by the
 * Playwright webServer) does not pass through here; instrumentation.ts
 * still validates on that path as defense in depth.
 *
 * Graceful shutdown: SIGTERM/SIGINT stop the HTTP server, let in-flight
 * requests drain, and exit 0 (5 s force-exit guard).
 */
import { createServer } from "http";
import next from "next";
import { assertValid, pinProfile, validateAppEnv, warningLines } from "./lib/env.mjs";

try { process.loadEnvFile(".env"); } catch { /* no .env file — environment comes from the process env */ }

// Canonical profile resolution (ADR-0016, F-14): pin the profile
// BEFORE Next.js loads. Next sets NODE_ENV=production during startup;
// because the pin (NEXUS_PROFILE) is already in place and every
// consumer resolves through it, that mutation can no longer make
// startup validation and the runtime gates disagree about the profile.
const pin = pinProfile(process.env);
if (pin.errors.length > 0) {
  console.error(`[nexus-id-app] canonical profile resolution failed:\n${pin.errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}

const portArg = process.argv.indexOf("-p");
const port = Number(portArg >= 0 ? process.argv[portArg + 1] : process.env.PORT ?? 3100);

try {
  const result = validateAppEnv(process.env);
  for (const line of warningLines(result, "nexus-id-app")) console.warn(line);
  assertValid(result, "nexus-id-app");
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const app = next({ dev: false });
const handle = app.getRequestHandler();
await app.prepare();

const server = createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", service: "nexus-id-app", event: "http.unhandled", errorType: err?.name ?? "Unknown" }));
    if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
    res.end("Internal Server Error");
  });
});

server.listen(port, () => {
  console.log(`[nexus-id-app] listening on http://localhost:${port} (profile: ${pin.profile}, pinned)`);
});

let shuttingDown = false;
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[nexus-id-app] ${signal} received — shutting down gracefully`);
    const force = setTimeout(() => process.exit(1), 5000);
    force.unref();
    server.close(() => { clearTimeout(force); process.exit(0); });
  });
}
