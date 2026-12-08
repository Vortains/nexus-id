/**
 * KeyStore abstraction for the OIDC RS256 signing keys (V6, Phase 4).
 *
 * The provider signs ID tokens with RSA keys identified by `kid`.
 * Through V5 the key lived in a single-JWK file managed by ad-hoc code
 * in provider.mjs. V6 puts it behind an explicit interface so the
 * storage backend can change without touching the provider:
 *
 *   KeyStore
 *     load():           { keys: PrivateJwk[], activeKid }
 *     signingJwk():     the active private JWK (used to sign new tokens)
 *     allJwks():        every private JWK (provider verifies its own)
 *     publicJwks():     { keys: PublicJwk[] } — JWKS document; PUBLIC
 *                       components only (kty, kid, use, alg, n, e)
 *     rotate():         generate a new key, append it, make it active;
 *                       the previous key stays published so tokens it
 *                       signed keep verifying during the rollover window
 *     retire(kid):      remove a non-active key — callers must observe
 *                       the retirement policy below
 *
 * Retirement policy (documented in docs/key-management.md): a key may
 * be retired only after every token it could have signed has expired.
 * In this deployment the only JWTs are ID tokens (TTL 10 minutes);
 * access tokens are opaque. The safe wait is therefore ID-token TTL +
 * clock tolerance (15 s) after the key stopped signing — the rotate
 * CLI records `retiredAfter` guidance in the store metadata and
 * refuses to retire the ACTIVE key outright.
 *
 * Implementations in this repo: FileKeyStore (below). A KMS/HSM-backed
 * implementation (AWS KMS, GCP KMS, PKCS#11) would satisfy the same
 * interface; no KMS is reachable from this sandbox, so none is
 * implemented and KMS/HSM support is NOT VERIFIED (docs/key-management.md).
 *
 * On-disk format (v2): { "version": 2, "activeKid": "...", "keys": [jwk…] }.
 * The legacy v1 format (a bare JWK object, as written by V4/V5) is
 * migrated transparently on load.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { generateKeyPairSync, randomBytes } from "crypto";
import path from "path";

export const PUBLIC_JWK_FIELDS = ["kty", "kid", "use", "alg", "n", "e"];

export function toPublicJwk(jwk) {
  const out = {};
  for (const field of PUBLIC_JWK_FIELDS) {
    if (jwk[field] !== undefined) out[field] = jwk[field];
  }
  return out;
}

export function generateRsaSigningKey(kid) {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = privateKey.export({ format: "jwk" });
  jwk.kid = kid;
  jwk.use = "sig";
  jwk.alg = "RS256";
  return jwk;
}

export class FileKeyStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.state = null;
  }

  load() {
    if (this.state) return this.state;
    if (!existsSync(this.filePath)) {
      // First boot (development/demo only — strict profiles require a
      // provisioned key file; see lib/env.mjs): generate the demo key.
      const jwk = generateRsaSigningKey("nexus-id-demo-rs256-1");
      this.state = { version: 2, activeKid: jwk.kid, keys: [jwk] };
      this.persist();
      return this.state;
    }
    const parsed = JSON.parse(readFileSync(this.filePath, "utf8"));
    if (Array.isArray(parsed.keys)) {
      this.state = { version: 2, activeKid: parsed.activeKid ?? parsed.keys[0]?.kid, keys: parsed.keys };
    } else if (parsed.kty) {
      // Legacy v1: a single bare JWK.
      this.state = { version: 2, activeKid: parsed.kid, keys: [parsed] };
    } else {
      throw new Error(`FileKeyStore: unrecognized key file format at ${this.filePath}`);
    }
    if (!this.state.keys.some((k) => k.kid === this.state.activeKid)) {
      throw new Error(`FileKeyStore: activeKid ${this.state.activeKid} is not among the stored keys`);
    }
    return this.state;
  }

  persist() {
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), { mode: 0o600 });
  }

  signingJwk() {
    const { keys, activeKid } = this.load();
    return keys.find((k) => k.kid === activeKid);
  }

  allJwks() {
    return [...this.load().keys];
  }

  /**
   * The key array in PROVIDER order. oidc-provider selects its signing
   * key as the first JWKS entry matching alg/use (its KeyStore filter
   * preserves array order), so the ACTIVE key must come first for new
   * tokens to carry the active kid; the remaining keys follow so their
   * tokens keep verifying during the rollover window.
   */
  providerJwks() {
    const { keys, activeKid } = this.load();
    const active = keys.find((k) => k.kid === activeKid);
    return [active, ...keys.filter((k) => k.kid !== activeKid)];
  }

  publicJwks() {
    return { keys: this.load().keys.map(toPublicJwk) };
  }

  rotate(kid = `nexus-rs256-${new Date().toISOString().slice(0, 10)}-${randomBytes(4).toString("hex")}`) {
    const state = this.load();
    if (state.keys.some((k) => k.kid === kid)) {
      throw new Error(`FileKeyStore.rotate: kid ${kid} already exists`);
    }
    const jwk = generateRsaSigningKey(kid);
    state.keys.push(jwk);
    state.activeKid = kid;
    this.persist();
    return jwk;
  }

  retire(kid) {
    const state = this.load();
    if (kid === state.activeKid) {
      throw new Error("FileKeyStore.retire: refusing to retire the ACTIVE signing key");
    }
    const before = state.keys.length;
    state.keys = state.keys.filter((k) => k.kid !== kid);
    if (state.keys.length === before) {
      throw new Error(`FileKeyStore.retire: no key with kid ${kid}`);
    }
    this.persist();
  }
}
