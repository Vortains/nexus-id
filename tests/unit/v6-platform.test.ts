import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, statSync } from "fs";
import { tmpdir } from "os";
import path from "path";
// @ts-ignore — plain-JS shared modules with sibling declarations where needed
import { isDemoAllowed, validateAppEnv, validateProviderEnv } from "../../lib/env.mjs";
// @ts-ignore — plain-JS module, no declaration file
import { FileKeyStore, generateRsaSigningKey, toPublicJwk } from "../../oidc/key-store.mjs";
import { demoSurfacesEnabled } from "../../src/server/demo";
import { resolveDbDriver } from "../../src/server/db";

/**
 * V6 platform rules:
 *  - Phase 1 (ADR-0013): strict profiles REQUIRE the PostgreSQL driver.
 *  - Phase 3 (ADR-0015): demo surfaces exist only when demo mode is on
 *    AND the profile is non-strict — one central gate, profile-aware.
 *  - Phase 4: the KeyStore keeps retired-window keys published, refuses
 *    to retire the active key, and never exposes private material
 *    through its public view.
 */

const strong = (ch: string) => ch.repeat(40);
const savedEnv = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in savedEnv)) delete process.env[key];
  }
  Object.assign(process.env, savedEnv);
});

describe("PostgreSQL is required in strict profiles (V6 Phase 1)", () => {
  const base = {
    APP_ENV: "production",
    OTP_HMAC_SECRET: strong("a"),
    EMAIL_VERIFICATION_SECRET: strong("b"),
  };

  it("rejects a SQLite file DATABASE_URL in production", () => {
    const r = validateAppEnv({ ...base, DATABASE_URL: "file:./prod.db" });
    expect(r.errors.join("\n")).toMatch(/postgresql/i);
  });

  it("rejects an explicit NEXUS_DB_DRIVER=sqlite override in production", () => {
    const r = validateAppEnv({ ...base, DATABASE_URL: "postgresql://h:5432/db", NEXUS_DB_DRIVER: "sqlite" });
    expect(r.errors.join("\n")).toMatch(/sqlite/);
  });

  it("accepts a postgresql:// DATABASE_URL in production", () => {
    const r = validateAppEnv({ ...base, DATABASE_URL: "postgresql://h:5432/db" });
    expect(r.errors).toEqual([]);
  });

  it("applies the same rule to the OIDC provider env", () => {
    const r = validateProviderEnv(
      {
        APP_ENV: "production",
        DATABASE_URL: "file:./prod.db",
        OIDC_ISSUER: "https://idp.example.id",
        OIDC_COOKIE_KEYS: strong("c"),
        DICBN_CLIENT_SECRET: strong("d"),
        DRAMAHITS_CLIENT_SECRET: strong("e"),
        PASARGAMES_CLIENT_SECRET: strong("f"),
      },
      { signingKeyExists: true },
    );
    expect(r.errors.join("\n")).toMatch(/postgresql/i);
  });

  it("driver resolution: explicit override wins, else the URL scheme decides", () => {
    expect(resolveDbDriver({ NEXUS_DB_DRIVER: "sqlite", DATABASE_URL: "postgresql://h/db" } as unknown as NodeJS.ProcessEnv)).toBe("sqlite");
    expect(resolveDbDriver({ DATABASE_URL: "postgresql://h/db" } as unknown as NodeJS.ProcessEnv)).toBe("postgresql");
    expect(resolveDbDriver({ DATABASE_URL: "postgres://h/db" } as unknown as NodeJS.ProcessEnv)).toBe("postgresql");
    expect(resolveDbDriver({ DATABASE_URL: "file:./dev.db" } as unknown as NodeJS.ProcessEnv)).toBe("sqlite");
  });
});

describe("demo surface gate (V6 Phase 3)", () => {
  it("allows demo surfaces only in non-strict profiles with the flag on", () => {
    expect(isDemoAllowed({ APP_ENV: "development", NEXUS_DEMO_MODE: "true" })).toBe(true);
    expect(isDemoAllowed({ APP_ENV: "test", NEXUS_DEMO_MODE: "true" })).toBe(true);
    expect(isDemoAllowed({ NODE_ENV: "test", NEXUS_DEMO_MODE: "true" })).toBe(true);
  });

  it("denies demo surfaces in strict profiles even with the flag on", () => {
    expect(isDemoAllowed({ APP_ENV: "production", NEXUS_DEMO_MODE: "true" })).toBe(false);
    expect(isDemoAllowed({ APP_ENV: "staging", NEXUS_DEMO_MODE: "true" })).toBe(false);
  });

  it("denies demo surfaces when the flag is off or absent", () => {
    expect(isDemoAllowed({ APP_ENV: "development", NEXUS_DEMO_MODE: "false" })).toBe(false);
    expect(isDemoAllowed({ APP_ENV: "development" })).toBe(false);
  });

  it("the app-side gate follows the same rule via process.env", () => {
    process.env.APP_ENV = "production";
    process.env.NEXUS_DEMO_MODE = "true";
    expect(demoSurfacesEnabled()).toBe(false);
    process.env.APP_ENV = "development";
    expect(demoSurfacesEnabled()).toBe(true);
    delete process.env.APP_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    expect(demoSurfacesEnabled()).toBe(true);
  });
});

describe("FileKeyStore (V6 Phase 4)", () => {
  function tmpStore() {
    const dir = mkdtempSync(path.join(tmpdir(), "nexus-keys-"));
    return { dir, file: path.join(dir, "jwks.json") };
  }

  it("generates a first key on an empty store and persists it 0600", () => {
    const { file } = tmpStore();
    const store = new FileKeyStore(file);
    const jwk = store.signingJwk();
    expect(jwk.kid).toBeTruthy();
    expect(statSync(file).mode & 0o777).toBe(0o600);
    // A second store instance loads the SAME key (no silent regeneration).
    expect(new FileKeyStore(file).signingJwk().kid).toBe(jwk.kid);
  });

  it("migrates the legacy V4 bare-JWK file format transparently", () => {
    const { file } = tmpStore();
    const legacy = generateRsaSigningKey("legacy-kid-1");
    writeFileSync(file, JSON.stringify(legacy));
    const store = new FileKeyStore(file);
    expect(store.signingJwk().kid).toBe("legacy-kid-1");
    expect(store.allJwks()).toHaveLength(1);
  });

  it("rotation keeps the previous key published and switches the signing kid", () => {
    const { file } = tmpStore();
    const store = new FileKeyStore(file);
    const first = store.signingJwk();
    const second = store.rotate();
    expect(second.kid).not.toBe(first.kid);
    expect(store.signingJwk().kid).toBe(second.kid);
    const kids = store.allJwks().map((k: { kid: string }) => k.kid);
    expect(kids).toContain(first.kid);
    expect(kids).toContain(second.kid);
    // Persisted: a fresh instance sees the same rollover state.
    expect(new FileKeyStore(file).allJwks()).toHaveLength(2);
  });

  it("retire removes a non-active key and refuses to retire the active one", () => {
    const { file } = tmpStore();
    const store = new FileKeyStore(file);
    const first = store.signingJwk();
    const second = store.rotate();
    expect(() => store.retire(second.kid)).toThrow(/ACTIVE/);
    store.retire(first.kid);
    expect(store.allJwks().map((k: { kid: string }) => k.kid)).toEqual([second.kid]);
    expect(() => store.retire("no-such-kid")).toThrow(/no key with kid/);
  });

  it("the public JWKS view contains no private key material", () => {
    const { file } = tmpStore();
    const store = new FileKeyStore(file);
    store.rotate();
    const publics = store.publicJwks().keys;
    expect(publics.length).toBeGreaterThanOrEqual(2);
    for (const pub of publics) {
      expect(Object.keys(pub).sort()).toEqual(["alg", "e", "kid", "kty", "n", "use"]);
      expect(JSON.stringify(pub)).not.toMatch(/"d"|"p"|"q"|"dp"|"dq"|"qi"/);
    }
    const pub = toPublicJwk(store.signingJwk()) as Record<string, unknown>;
    expect(pub.d).toBeUndefined();
    // The store file itself holds private keys (file provider) — the
    // public view is the boundary, and it is clean.
    expect(readFileSync(file, "utf8")).toContain("\"d\"");
  });
});
