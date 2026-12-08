/**
 * Profile resolution probe (Final Security Cleanup, ADR-0016).
 *
 * A minimal entry point that performs EXACTLY the startup sequence
 * every real process performs — pin the canonical profile, then
 * validate — and prints the resolved profile. It exists so the
 * canonical-resolution contract (F-14) can be tested at process level
 * (tests/unit/env-canonical.test.ts) and so an operator can ask
 * "which profile would this environment resolve to?" without starting
 * a server:
 *
 *   APP_ENV=production node scripts/profile-probe.mjs
 *   → profile: production (pinned via NEXUS_PROFILE)   [exit 0]
 *
 * An invalid APP_ENV, an invalid pin, or a pin/APP_ENV conflict exits
 * 1 with the named error — the same failure every entry point hits.
 */
import { assertValid, pinProfile, validateAppEnv } from "../lib/env.mjs";

const pin = pinProfile(process.env);
if (pin.errors.length > 0) {
  console.error(`[profile-probe] canonical profile resolution failed:\n${pin.errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}
try {
  const result = assertValid(validateAppEnv(process.env), "profile-probe");
  console.log(`profile: ${result.profile} (pinned via NEXUS_PROFILE=${process.env.NEXUS_PROFILE})`);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
