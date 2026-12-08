import { describe, expect, it } from "vitest";
// @ts-ignore — plain-JS shared module with a sibling .d.mts declaration
import { DEV_ONLY_VALUES, validateAppEnv, validateClientEnv, validateProviderEnv } from "../../lib/env.mjs";

/**
 * V5 Phase 2 regression tests for the structured environment contract
 * (lib/env.mjs). The security property under test: in staging/production
 * profiles there is NO path to a running process on missing, short, or
 * published DEV-ONLY secrets — while development/test keep the labeled
 * fallbacks so the demo and the V1–V4 suites run unconfigured.
 */

const strong = (ch: string) => ch.repeat(40);

function prodAppEnv(overrides: Record<string, string> = {}) {
  return {
    APP_ENV: "production",
    // V6 (ADR-0013): a complete production configuration binds
    // PostgreSQL — the primary runtime database. A file: URL in a
    // strict profile is now itself a validation error (covered in
    // tests/unit/v6-platform.test.ts).
    DATABASE_URL: "postgresql://nexus:secret@db.internal:5432/nexusid",
    OTP_HMAC_SECRET: strong("a"),
    EMAIL_VERIFICATION_SECRET: strong("b"),
    ...overrides,
  };
}

describe("environment validation (V5)", () => {
  it("accepts a complete production app configuration", () => {
    const r = validateAppEnv(prodAppEnv());
    expect(r.errors).toEqual([]);
    expect(r.profile).toBe("production");
  });

  it("rejects an incomplete production configuration, naming every missing secret", () => {
    const r = validateAppEnv({ APP_ENV: "production", DATABASE_URL: "file:./prod.db" });
    expect(r.errors.join("\n")).toContain("OTP_HMAC_SECRET");
    expect(r.errors.join("\n")).toContain("EMAIL_VERIFICATION_SECRET");
  });

  it("rejects the published DEV-ONLY fallback values in production", () => {
    const r = validateAppEnv(prodAppEnv({
      OTP_HMAC_SECRET: DEV_ONLY_VALUES.OTP_HMAC_SECRET,
      EMAIL_VERIFICATION_SECRET: DEV_ONLY_VALUES.EMAIL_VERIFICATION_SECRET,
    }));
    expect(r.errors.length).toBeGreaterThanOrEqual(2);
    expect(r.errors.join("\n")).toMatch(/DEV-ONLY/);
  });

  it("rejects too-short secrets in production", () => {
    const r = validateAppEnv(prodAppEnv({ OTP_HMAC_SECRET: "short" }));
    expect(r.errors.join("\n")).toContain("OTP_HMAC_SECRET");
  });

  it("forbids NEXUS_DEMO_MODE in staging and production", () => {
    expect(validateAppEnv(prodAppEnv({ NEXUS_DEMO_MODE: "true" })).errors.join("\n")).toContain("NEXUS_DEMO_MODE");
    const staging = validateAppEnv({ ...prodAppEnv(), APP_ENV: "staging", NEXUS_DEMO_MODE: "true" });
    expect(staging.errors.join("\n")).toContain("NEXUS_DEMO_MODE");
  });

  it("development with nothing set is warnings-only (demo keeps working)", () => {
    const r = validateAppEnv({ APP_ENV: "development" });
    expect(r.errors).toEqual([]);
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it("test profile behaves like development for fallbacks", () => {
    const r = validateAppEnv({ NODE_ENV: "test" });
    expect(r.profile).toBe("test");
    expect(r.errors).toEqual([]);
  });

  it("rejects an invalid APP_ENV value outright", () => {
    const r = validateAppEnv({ APP_ENV: "prod" });
    expect(r.errors.join("\n")).toContain("APP_ENV");
  });

  it("provider: production requires cookie keys, all client secrets, https issuer, and a provisioned signing key", () => {
    const missing = validateProviderEnv({ APP_ENV: "production", DATABASE_URL: "postgresql://x" }, { signingKeyExists: false });
    const text = missing.errors.join("\n");
    expect(text).toContain("OIDC_COOKIE_KEYS");
    expect(text).toContain("DICBN_CLIENT_SECRET");
    expect(text).toContain("DRAMAHITS_CLIENT_SECRET");
    expect(text).toContain("PASARGAMES_CLIENT_SECRET");
    expect(text).toContain("signing key");

    const okEnv = validateProviderEnv({
      APP_ENV: "production",
      DATABASE_URL: "postgresql://x",
      OIDC_COOKIE_KEYS: `${strong("k")},${strong("l")}`,
      DICBN_CLIENT_SECRET: strong("c"),
      DRAMAHITS_CLIENT_SECRET: strong("d"),
      PASARGAMES_CLIENT_SECRET: strong("e"),
      OIDC_ISSUER: "https://id.example.com",
    }, { signingKeyExists: true });
    expect(okEnv.errors).toEqual([]);

    const httpIssuer = validateProviderEnv({
      APP_ENV: "production", DATABASE_URL: "postgresql://x",
      OIDC_COOKIE_KEYS: `${strong("k")},${strong("l")}`,
      DICBN_CLIENT_SECRET: strong("c"), DRAMAHITS_CLIENT_SECRET: strong("d"), PASARGAMES_CLIENT_SECRET: strong("e"),
      OIDC_ISSUER: "http://id.example.com",
    }, { signingKeyExists: true });
    expect(httpIssuer.errors.join("\n")).toContain("OIDC_ISSUER");
  });

  it("client separation: diCBN's process requires only DICBN_CLIENT_SECRET", () => {
    const onlyOthers = validateClientEnv({
      APP_ENV: "production",
      DRAMAHITS_CLIENT_SECRET: strong("d"),
      PASARGAMES_CLIENT_SECRET: strong("e"),
    }, "dicbn-app");
    expect(onlyOthers.errors.join("\n")).toContain("DICBN_CLIENT_SECRET");

    const own = validateClientEnv({ APP_ENV: "production", DICBN_CLIENT_SECRET: strong("c") }, "dicbn-app");
    expect(own.errors).toEqual([]);

    const devFallback = validateClientEnv({ APP_ENV: "production", DICBN_CLIENT_SECRET: DEV_ONLY_VALUES.DICBN_CLIENT_SECRET }, "dicbn-app");
    expect(devFallback.errors.join("\n")).toContain("DEV-ONLY");
  });
});
