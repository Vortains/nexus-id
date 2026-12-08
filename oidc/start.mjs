/**
 * NEXUS-ID OpenID Connect Provider — process entry point.
 *
 *   npm run oidc        (loads .env via node --env-file)
 *
 * Listens on OIDC_PORT (default 4100); the issuer URL is OIDC_ISSUER
 * (default http://localhost:4100) and MUST match the URL clients and
 * browsers use, because it is baked into every issued token.
 *
 * Shares the NEXUS-ID database with the main application: sessions,
 * users, relationships, and consent records are the single source of
 * truth for both processes. V6 (ADR-0013): the client binding follows
 * the shared driver rule (lib/prisma-client.mjs) — PostgreSQL is the
 * primary runtime database, SQLite the dev/test adapter.
 *
 * V6 (ADR-0014): protocol state is persisted through the Prisma
 * adapter (oidc/prisma-adapter.mjs), so authorization flows, codes,
 * tokens, grants, and revocations survive a provider restart.
 *
 * V6 (Phase 4): signing keys are loaded through the KeyStore
 * abstraction (oidc/key-store.mjs, FileKeyStore implementation);
 * rotation is scripts/rotate-key.mjs.
 *
 * V5: the environment is validated before anything listens (fail-loud in
 * staging/production — see lib/env.mjs), the signing key must already
 * exist in strict profiles (it is provisioned, never silently
 * auto-generated), and SIGTERM/SIGINT shut the server down gracefully.
 */
import { existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createOidcServer } from "./provider.mjs";
import { createPrismaAdapter } from "./prisma-adapter.mjs";
import { FileKeyStore } from "./key-store.mjs";
import { createPrismaClient } from "../lib/prisma-client.mjs";
import { assertValid, pinProfile, validateProviderEnv, warningLines } from "../lib/env.mjs";

const issuer = process.env.OIDC_ISSUER ?? "http://localhost:4100";
const port = Number(process.env.OIDC_PORT ?? 4100);

const keysFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "keys", "jwks.json");
// Canonical profile resolution (ADR-0016, F-14): pin before validating.
const pin = pinProfile(process.env);
if (pin.errors.length > 0) {
  console.error(`[nexus-id-idp] canonical profile resolution failed:\n${pin.errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}
try {
  const result = validateProviderEnv(process.env, { signingKeyExists: existsSync(keysFile) });
  for (const line of warningLines(result, "nexus-id-idp")) console.warn(line);
  assertValid(result, "nexus-id-idp");
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const prisma = createPrismaClient();
const keyStore = new FileKeyStore(keysFile);
const jwks = keyStore.providerJwks();
const { server } = createOidcServer({
  issuer,
  prisma,
  jwks,
  adapterFactory: createPrismaAdapter(prisma),
});

server.listen(port, () => {
  console.log(`[nexus-id-idp] OpenID Connect Provider listening at ${issuer}`);
  console.log(`[nexus-id-idp] Discovery: ${issuer}/.well-known/openid-configuration · JWKS: ${issuer}/jwks`);
  console.log(`[nexus-id-idp] Signing keys: ${jwks.map((k) => k.kid).join(", ")} (active: ${keyStore.signingJwk().kid}) via FileKeyStore — production uses a KMS/HSM (NOT VERIFIED here).`);
  console.log("[nexus-id-idp] Protocol state: Prisma adapter (durable, shared database).");
});

// Graceful shutdown (V5): stop accepting connections, let in-flight
// requests finish, close the database pool, then exit 0. A second signal
// or a 5 s overrun forces exit so orchestrators are never wedged.
let shuttingDown = false;
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[nexus-id-idp] ${signal} received — shutting down gracefully`);
    const force = setTimeout(() => process.exit(1), 5000);
    force.unref();
    server.close(async () => {
      try { await prisma.$disconnect(); } catch { /* already closed */ }
      clearTimeout(force);
      process.exit(0);
    });
  });
}
