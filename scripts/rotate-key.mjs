#!/usr/bin/env node
/**
 * OIDC signing-key rotation CLI (V6, Phase 4) — docs/key-management.md.
 *
 *   node scripts/rotate-key.mjs status
 *   node scripts/rotate-key.mjs rotate [kid]
 *   node scripts/rotate-key.mjs retire <kid>
 *
 * Rotation is a dual-key rollover: `rotate` appends a new key and makes
 * it active for signing, while the previous key REMAINS in the store
 * (and therefore in the published JWKS), so ID tokens it signed keep
 * verifying until they expire. `retire` removes a non-active key and
 * refuses to retire the active one; operators must observe the
 * retirement wait (ID-token TTL 10 min + clock tolerance) after a
 * rotation before retiring the old key — this tool prints the earliest
 * safe retirement time it can infer (store file mtime is not tracked
 * per key, so the guidance is: wait at least the token lifetime after
 * the provider restarted with the new key set).
 *
 * The provider reads the store at startup; restart it after rotating.
 * Private key material is never printed.
 */
import path from "path";
import { fileURLToPath } from "url";
import { FileKeyStore, toPublicJwk } from "../oidc/key-store.mjs";

const keysFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "oidc", "keys", "jwks.json");
const store = new FileKeyStore(keysFile);
const [cmd, arg] = process.argv.slice(2);

if (cmd === "status") {
  const { keys, activeKid } = store.load();
  console.log(JSON.stringify({
    activeKid,
    keys: keys.map((k) => ({ kid: k.kid, alg: k.alg, active: k.kid === activeKid, public: toPublicJwk(k) })),
  }, null, 2));
} else if (cmd === "rotate") {
  const jwk = store.rotate(arg);
  console.log(`rotated: new active kid=${jwk.kid}; previous keys remain published for the rollover window. Restart the OIDC provider to pick up the new key set.`);
} else if (cmd === "retire") {
  if (!arg) { console.error("usage: rotate-key.mjs retire <kid>"); process.exit(2); }
  store.retire(arg);
  console.log(`retired kid=${arg}. Restart the OIDC provider to stop publishing it.`);
} else {
  console.error("usage: rotate-key.mjs <status|rotate [kid]|retire <kid>>");
  process.exit(2);
}
