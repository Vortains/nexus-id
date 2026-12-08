/**
 * PasarGames.id — SIMULATED OIDC client application (V4 federation demo).
 * Independent process, own origin/port, own client credentials and local
 * session. All identity/membership facts come from NEXUS-ID over OIDC.
 * Run: npm run client:pasargames
 *
 * V5: environment validated at startup (this process reads ONLY
 * PASARGAMES_CLIENT_SECRET — see ownClientDef), graceful shutdown on
 * SIGTERM/SIGINT.
 */
import { ownClientDef } from "../../oidc/clients.config.mjs";
import { createClientApp } from "../common.mjs";
import { assertValid, pinProfile, validateClientEnv, warningLines } from "../../lib/env.mjs";

const def = ownClientDef("pasargames-app");
// Canonical profile resolution (ADR-0016, F-14): pin before validating.
const pin = pinProfile(process.env);
if (pin.errors.length > 0) {
  console.error(`[${def.client_id}] canonical profile resolution failed:\n${pin.errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}
try {
  const result = validateClientEnv(process.env, def.client_id);
  for (const line of warningLines(result, def.client_id)) console.warn(line);
  assertValid(result, def.client_id);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const server = createClientApp(def);
server.listen(def.port, () => {
  console.log(`[${def.appName}] simulated client listening at http://localhost:${def.port} (OIDC client_id: ${def.client_id})`);
});

let shuttingDown = false;
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[${def.appName}] ${signal} received — shutting down gracefully`);
    const force = setTimeout(() => process.exit(1), 5000);
    force.unref();
    server.close(() => { clearTimeout(force); process.exit(0); });
  });
}
