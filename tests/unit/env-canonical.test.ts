import { describe, expect, it } from "vitest";
import { execFileSync } from "child_process";
import path from "path";
// @ts-ignore — plain-JS shared module with a sibling .d.mts declaration
import { PROFILE_PIN_VAR, deriveProfile, isDemoAllowed, pinProfile, resolveProfile } from "../../lib/env.mjs";

/**
 * Canonical environment resolution (Final Security Cleanup, ADR-0016)
 * — the F-14 regression suite.
 *
 * F-14 was: one process could see two profiles, because the profile
 * was re-derived from a mutable process.env at different times
 * (server.mjs validated while NODE_ENV was unset → development; Next
 * then set NODE_ENV=production; the runtime demo gate resolved
 * production). The contract under test here:
 *  - the profile is resolved ONCE and pinned (NEXUS_PROFILE);
 *  - the pin is authoritative — later APP_ENV/NODE_ENV mutation in
 *    the same process changes nothing;
 *  - an invalid APP_ENV, an invalid pin, or a pin that disagrees with
 *    an explicit APP_ENV fails startup (process-level: exit 1);
 *  - a missing APP_ENV follows the documented NODE_ENV fallback, and
 *    the derived value is the one every consumer sees;
 *  - an orchestrator's pin passes to children consistently, and a
 *    disagreeing child environment is refused.
 */

const repoRoot = path.resolve(__dirname, "../..");
const probe = path.join(repoRoot, "scripts/profile-probe.mjs");
const strong = (ch: string) => ch.repeat(40);

function runProbe(env: Record<string, string>): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, [probe], {
      env: { PATH: process.env.PATH ?? "", ...env } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 30_000,
    });
    return { code: 0, out };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? -1, out: `${e.stdout ?? ""}\n${e.stderr ?? ""}` };
  }
}

const strictAppEnv = {
  DATABASE_URL: "postgresql://nexus:secret@db.internal:5432/nexusid",
  OTP_HMAC_SECRET: strong("a"),
  EMAIL_VERIFICATION_SECRET: strong("b"),
};

describe("canonical profile resolution — derivation (unit)", () => {
  it("APP_ENV absent: documented NODE_ENV fallback decides", () => {
    expect(pinProfile({}).profile).toBe("development");
    expect(pinProfile({ NODE_ENV: "production" }).profile).toBe("production");
    expect(pinProfile({ NODE_ENV: "test" }).profile).toBe("test");
    expect(pinProfile({ NODE_ENV: "development" }).profile).toBe("development");
  });

  it("each explicit APP_ENV resolves to itself and is pinned", () => {
    for (const p of ["development", "test", "staging", "production"]) {
      const env: Record<string, string> = { APP_ENV: p };
      const r = pinProfile(env);
      expect(r.errors).toEqual([]);
      expect(r.profile).toBe(p);
      expect(env[PROFILE_PIN_VAR]).toBe(p);
    }
  });

  it("an unknown APP_ENV is a resolution error, never a silent default", () => {
    const r = pinProfile({ APP_ENV: "prod" });
    expect(r.profile).toBeNull();
    expect(r.errors.join("\n")).toContain("APP_ENV");
    expect(deriveProfile({ APP_ENV: "prod" })).toBeNull();
  });

  it("an invalid pin is a resolution error", () => {
    const r = pinProfile({ [PROFILE_PIN_VAR]: "prod", APP_ENV: "development" });
    expect(r.profile).toBeNull();
    expect(r.errors.join("\n")).toContain("NEXUS_PROFILE");
    expect(resolveProfile({ [PROFILE_PIN_VAR]: "prod" })).toBeNull();
  });

  it("a pin that disagrees with an explicit APP_ENV is refused (two authorities)", () => {
    const r = pinProfile({ [PROFILE_PIN_VAR]: "production", APP_ENV: "development" });
    expect(r.profile).toBeNull();
    expect(r.errors.join("\n")).toMatch(/profile conflict/);
  });

  it("a pin that agrees with APP_ENV is accepted (orchestrator → child)", () => {
    const r = pinProfile({ [PROFILE_PIN_VAR]: "development", APP_ENV: "development" });
    expect(r.errors).toEqual([]);
    expect(r.profile).toBe("development");
  });
});

describe("canonical profile resolution — the pin is authoritative (unit)", () => {
  it("mutating APP_ENV/NODE_ENV after pinning changes nothing", () => {
    const env: Record<string, string | undefined> = { APP_ENV: "development", NEXUS_DEMO_MODE: "true" };
    expect(pinProfile(env).profile).toBe("development");
    // Simulate what Next.js does during startup, plus an operator error:
    env.NODE_ENV = "production";
    env.APP_ENV = "production";
    expect(resolveProfile(env)).toBe("development");
    expect(isDemoAllowed(env)).toBe(true); // the gate follows the pinned profile
  });

  it("a production pin cannot be diluted by later mutation", () => {
    const env: Record<string, string | undefined> = { APP_ENV: "production", NEXUS_DEMO_MODE: "true" };
    expect(pinProfile(env).profile).toBe("production");
    env.APP_ENV = "development";
    env.NODE_ENV = "development";
    expect(resolveProfile(env)).toBe("production");
    expect(isDemoAllowed(env)).toBe(false);
  });
});

describe("canonical profile resolution — process level (profile-probe entry point)", () => {
  it("APP_ENV absent resolves to development and starts", () => {
    const r = runProbe({});
    expect(r.code).toBe(0);
    expect(r.out).toContain("profile: development");
  });

  it("APP_ENV=development / test resolve and start", () => {
    expect(runProbe({ APP_ENV: "development" }).out).toContain("profile: development");
    const t = runProbe({ APP_ENV: "test" });
    expect(t.code).toBe(0);
    expect(t.out).toContain("profile: test");
  });

  it("APP_ENV=staging / production resolve and start with a complete strict configuration", () => {
    const s = runProbe({ APP_ENV: "staging", ...strictAppEnv });
    expect(s.code).toBe(0);
    expect(s.out).toContain("profile: staging");
    const p = runProbe({ APP_ENV: "production", ...strictAppEnv });
    expect(p.code).toBe(0);
    expect(p.out).toContain("profile: production");
  });

  it("an unknown APP_ENV fails startup (exit 1, named error)", () => {
    const r = runProbe({ APP_ENV: "prod" });
    expect(r.code).toBe(1);
    expect(r.out).toContain("APP_ENV");
  });

  it("orchestrator/child mismatch: a production pin with APP_ENV=development is refused", () => {
    const r = runProbe({ [PROFILE_PIN_VAR]: "production", APP_ENV: "development" });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/profile conflict/);
  });

  it("orchestrator/child agreement: pin + matching APP_ENV starts under the pinned profile", () => {
    const r = runProbe({ [PROFILE_PIN_VAR]: "development", APP_ENV: "development" });
    expect(r.code).toBe(0);
    expect(r.out).toContain("profile: development");
  });

  it("environment mutated after startup does not change the running process's profile", () => {
    const libUrl = new URL("../../lib/env.mjs", import.meta.url).href;
    const script = `
      import { pinProfile, resolveProfile, isDemoAllowed } from ${JSON.stringify(libUrl)};
      process.env.APP_ENV = "development";
      process.env.NEXUS_DEMO_MODE = "true";
      const pin = pinProfile(process.env);
      if (pin.errors.length) { console.error(pin.errors.join("\\n")); process.exit(1); }
      // Next.js startup mutation + a later operator/runtime change:
      process.env.NODE_ENV = "production";
      process.env.APP_ENV = "production";
      console.log("resolved=" + resolveProfile(process.env));
      console.log("demoAllowed=" + isDemoAllowed(process.env));
    `;
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      env: { PATH: process.env.PATH ?? "" } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 30_000,
    });
    expect(out).toContain("resolved=development");
    expect(out).toContain("demoAllowed=true");
  });
});
