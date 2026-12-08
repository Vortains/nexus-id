import { assertValid, pinProfile, validateAppEnv, warningLines } from "../../lib/env.mjs";

/**
 * App-side startup environment validation (V5, Phase 2). Called once from
 * src/instrumentation.ts when the Next.js server starts. In
 * staging/production profiles a missing, short, or DEV-ONLY secret is a
 * hard failure — the server refuses to start rather than silently running
 * on published fallback secrets (audit finding V5-H1). In
 * development/test the same problems are warnings, so the demo and the
 * V1–V4 suites run with no mandatory environment.
 */
export function assertAppEnvAtStartup(): void {
  // Canonical profile resolution (ADR-0016, F-14): on the server.mjs
  // path the profile is already pinned before Next loads and this is
  // a consistency no-op; on the `next dev` path (which bypasses
  // server.mjs) this pins it here, at the first startup hook, so the
  // rest of this process resolves the same profile validation sees.
  const pin = pinProfile(process.env);
  if (pin.errors.length > 0) {
    throw new Error(
      `[nexus-id-app] canonical profile resolution failed:\n${pin.errors.map((e) => `  - ${e}`).join("\n")}`,
    );
  }
  const result = validateAppEnv(process.env);
  for (const line of warningLines(result, "nexus-id-app")) {
    console.warn(JSON.stringify({ ts: new Date().toISOString(), level: "warn", service: "nexus-id-app", event: "env.warning", message: line }));
  }
  assertValid(result, "nexus-id-app");
}
