/**
 * Structured environment validation (V5, Phase 2) — the single contract
 * shared by the Next.js app, the OIDC provider, and the three clients.
 *
 * Profiles: development | test | staging | production, selected by
 * APP_ENV (falling back to NODE_ENV). The demo topology runs the
 * production *build* under the development *profile* — build mode and
 * deployment profile are different things, and the demo scripts say so
 * explicitly (scripts/federation.mjs, scripts/run-all.mjs set
 * APP_ENV=development).
 *
 * Rules:
 *  - development / test: DEV-ONLY fallbacks (the ones already in the
 *    domain code) remain available so the demo and the V1–V4 suites run
 *    with no mandatory environment. Problems are warnings.
 *  - staging / production (strict): NO fallbacks. Required secrets must
 *    be present, long enough, and must not equal any published DEV-ONLY
 *    value; demo mode must be off; the OIDC issuer must be HTTPS in
 *    production. Any violation is a hard error and the caller exits
 *    before listening — a misconfigured deployment fails loudly at
 *    startup instead of silently running on known secrets (audit V5-H1).
 *
 * Nothing in this module logs secret values; errors name variables only.
 *
 * Final Security Cleanup (ADR-0016) — CANONICAL PROFILE RESOLUTION,
 * closing F-14. Before this change, resolveProfile() was a pure
 * function of a MUTABLE process.env, re-derived independently by every
 * caller at whatever moment it happened to run. That made one process
 * able to see two profiles: server.mjs validated the app while
 * NODE_ENV was still unset (→ development), then Next.js set
 * NODE_ENV=production during startup, and every later runtime
 * re-derivation (demo gate, cookie flags) resolved production. The fix
 * is a single canonical resolution:
 *
 *  1. Every process entry point calls pinProfile(process.env) FIRST,
 *     before any framework code loads.
 *  2. pinProfile derives the profile once (APP_ENV, falling back to
 *     NODE_ENV) and pins it into process.env.NEXUS_PROFILE.
 *  3. resolveProfile() consults the pin FIRST: while a pin is present
 *     it is the only authority — later mutations of APP_ENV or
 *     NODE_ENV (including Next.js setting NODE_ENV=production) cannot
 *     change the running process's profile.
 *  4. A pin that disagrees with an explicitly set APP_ENV is a
 *     startup error (two authorities configured one process), as is an
 *     invalid APP_ENV or an invalid pin. Missing APP_ENV keeps the
 *     documented fallback: NODE_ENV production → production, test →
 *     test, anything else → development — and whatever is derived is
 *     what BOTH startup validation and every runtime gate use, because
 *     both read the same pinned value.
 *
 * Orchestrators (scripts/run-all.mjs, scripts/federation.mjs) resolve
 * once and pass BOTH APP_ENV and NEXUS_PROFILE to children, so a child
 * can never derive a different profile from its parent.
 */

export const PROFILES = ["development", "test", "staging", "production"];

/** Published DEV-ONLY fallback values that must never protect a real deployment. */
export const DEV_ONLY_VALUES = {
  OTP_HMAC_SECRET: "nexus-id-dev-only-otp-hmac-secret",
  EMAIL_VERIFICATION_SECRET: "nexus-id-dev-only-email-verification-secret",
  OIDC_COOKIE_KEYS: "nexus-id-dev-cookie-key-1,nexus-id-dev-cookie-key-2",
  DICBN_CLIENT_SECRET: "dev-only-dicbn-secret-change-me",
  DRAMAHITS_CLIENT_SECRET: "dev-only-dramahits-secret-change-me",
  PASARGAMES_CLIENT_SECRET: "dev-only-pasargames-secret-change-me",
};

export const CLIENT_SECRET_ENV = {
  "dicbn-app": "DICBN_CLIENT_SECRET",
  "dramahits-app": "DRAMAHITS_CLIENT_SECRET",
  "pasargames-app": "PASARGAMES_CLIENT_SECRET",
};

/**
 * The environment variable that carries the pinned (canonical) profile.
 * Set exactly once per process by pinProfile() at the entry point —
 * before any framework loads — and never rewritten afterwards.
 */
export const PROFILE_PIN_VAR = "NEXUS_PROFILE";

/**
 * Derive a profile from APP_ENV / NODE_ENV alone (no pin consulted).
 * Returns null when APP_ENV holds an unrecognized value.
 */
export function deriveProfile(env) {
  const raw = env.APP_ENV ?? (env.NODE_ENV === "production" ? "production" : env.NODE_ENV === "test" ? "test" : "development");
  return PROFILES.includes(raw) ? raw : null; // null → caller reports invalid APP_ENV
}

/**
 * The canonical profile for an environment. A pin (NEXUS_PROFILE),
 * when present, is authoritative and wins over APP_ENV and NODE_ENV —
 * this is what makes a running process immune to later environment
 * mutation (F-14). Without a pin, the profile is derived.
 */
export function resolveProfile(env) {
  const pin = env[PROFILE_PIN_VAR];
  if (pin !== undefined && pin !== "") {
    return PROFILES.includes(pin) ? pin : null; // invalid pin → null → validation error
  }
  return deriveProfile(env);
}

/**
 * Resolve the profile ONCE for a process and pin it (ADR-0016).
 * Entrypoints call this before anything else and exit non-zero when
 * the returned errors are non-empty:
 *  - pin already present (set by an orchestrator/parent): it must be a
 *    valid profile AND agree with APP_ENV when APP_ENV is also set —
 *    a disagreement is two authorities configuring one process;
 *  - no pin: derive from APP_ENV/NODE_ENV (invalid APP_ENV is an
 *    error) and write the result into env[NEXUS_PROFILE].
 * NODE_ENV is deliberately NOT cross-checked against the pin: it is a
 * fallback hint for derivation only, and frameworks mutate it.
 */
export function pinProfile(env) {
  const errors = [];
  const pin = env[PROFILE_PIN_VAR];
  if (pin !== undefined && pin !== "") {
    if (!PROFILES.includes(pin)) {
      errors.push(`${PROFILE_PIN_VAR} has an invalid value ("${pin}"); expected one of: ${PROFILES.join(", ")}`);
      return { profile: null, errors };
    }
    if (env.APP_ENV !== undefined && env.APP_ENV !== pin) {
      errors.push(
        `profile conflict: ${PROFILE_PIN_VAR}=${pin} (pinned by the parent process/orchestrator) disagrees with APP_ENV=${env.APP_ENV}; ` +
        "refusing to start with two different profiles in one process (F-14)",
      );
      return { profile: null, errors };
    }
    return { profile: pin, errors };
  }
  const profile = deriveProfile(env);
  if (profile === null) {
    errors.push(`APP_ENV has an invalid value ("${env.APP_ENV ?? ""}"); expected one of: ${PROFILES.join(", ")}`);
    return { profile: null, errors };
  }
  env[PROFILE_PIN_VAR] = profile;
  return { profile, errors };
}

export function isStrict(profile) {
  return profile === "staging" || profile === "production";
}

function baseResult(env) {
  const profile = resolveProfile(env);
  const errors = [];
  const warnings = [];
  if (profile === null) {
    const pin = env[PROFILE_PIN_VAR];
    if (pin !== undefined && pin !== "") {
      errors.push(`${PROFILE_PIN_VAR} has an invalid value ("${pin}"); expected one of: ${PROFILES.join(", ")}`);
    } else {
      errors.push(`APP_ENV has an invalid value ("${env.APP_ENV ?? env.NODE_ENV ?? ""}"); expected one of: ${PROFILES.join(", ")}`);
    }
  }
  return { profile: profile ?? "development", errors, warnings };
}

function checkSecret(result, env, name, { strictMin = 32 } = {}) {
  const { profile, errors, warnings } = result;
  const value = env[name];
  const strict = isStrict(profile);
  if (value === undefined || value === "") {
    if (strict) errors.push(`${name} is required in ${profile} and has no fallback`);
    else warnings.push(`${name} is unset; the DEV-ONLY fallback will be used (development/test only)`);
    return;
  }
  if (DEV_ONLY_VALUES[name] !== undefined && value === DEV_ONLY_VALUES[name]) {
    if (strict) errors.push(`${name} is set to the published DEV-ONLY fallback value; refusing to start in ${profile}`);
    else warnings.push(`${name} equals the DEV-ONLY fallback value (acceptable only in development/test)`);
    return;
  }
  if (strict && value.length < strictMin) {
    errors.push(`${name} is too short for ${profile} (minimum ${strictMin} characters)`);
  } else if (value.length < 16) {
    warnings.push(`${name} is shorter than 16 characters and will be treated as unset by the domain code`);
  }
}

function checkDatabaseUrl(result, env) {
  if (!env.DATABASE_URL) {
    if (isStrict(result.profile)) result.errors.push("DATABASE_URL is required in " + result.profile);
    else result.warnings.push("DATABASE_URL is unset; Prisma defaults will apply (development/test only)");
    return;
  }
  // V6 (Phase 1, ADR-0013): PostgreSQL is the primary runtime database.
  // A strict profile must resolve to the postgresql driver (explicit
  // NEXUS_DB_DRIVER, or a postgres:// DATABASE_URL) — running staging or
  // production on the SQLite demo file is a startup error, not a
  // fallback. SQLite stays available for development/test only.
  if (isStrict(result.profile)) {
    const explicit = env.NEXUS_DB_DRIVER;
    const url = env.DATABASE_URL;
    const driver = explicit === "postgresql" || explicit === "sqlite"
      ? explicit
      : url.startsWith("postgres") ? "postgresql" : "sqlite";
    if (driver !== "postgresql") {
      result.errors.push(
        `the database driver resolves to "${driver}" in ${result.profile}; PostgreSQL is required as the primary runtime database (set a postgresql:// DATABASE_URL or NEXUS_DB_DRIVER=postgresql)`,
      );
    }
  }
}

/**
 * V6 (Phase 3): the single rule every demo surface consults. Demo
 * functionality (account switcher, on-screen demo tokens) exists ONLY
 * when the operator explicitly enabled demo mode AND the profile is a
 * non-strict one. A stray NEXUS_DEMO_MODE=true can therefore never
 * activate demo surfaces under staging/production, even if startup
 * validation were bypassed. The profile it reads is the canonical one
 * (ADR-0016): in a real process the entry point pinned it at startup,
 * so this gate and startup validation can never disagree (F-14).
 */
export function isDemoAllowed(env) {
  const profile = resolveProfile(env);
  return profile !== null && !isStrict(profile) && env.NEXUS_DEMO_MODE === "true";
}

function checkDemoMode(result, env) {
  if (env.NEXUS_DEMO_MODE === "true" && isStrict(result.profile)) {
    result.errors.push("NEXUS_DEMO_MODE=true is forbidden in staging/production (it enables the demo account switcher and on-screen demo tokens)");
  }
}

function checkIssuer(result, env) {
  const issuer = env.OIDC_ISSUER;
  if (!issuer) return;
  let url;
  try { url = new URL(issuer); } catch {
    result.errors.push(`OIDC_ISSUER is not a valid URL`);
    return;
  }
  if (result.profile === "production" && url.protocol !== "https:") {
    result.errors.push("OIDC_ISSUER must use https:// in production (tokens are baked with this issuer)");
  } else if (isStrict(result.profile) && url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    result.warnings.push("OIDC_ISSUER is not https:// in staging; acceptable only for a local staging rig");
  }
}

/** App (Next.js) requirements: database + the two HMAC secrets. */
export function validateAppEnv(env) {
  const result = baseResult(env);
  checkDatabaseUrl(result, env);
  checkSecret(result, env, "OTP_HMAC_SECRET");
  checkSecret(result, env, "EMAIL_VERIFICATION_SECRET");
  checkDemoMode(result, env);
  return result;
}

/** OIDC provider requirements: database, cookie keys, all client secrets, issuer. */
export function validateProviderEnv(env, { signingKeyExists } = {}) {
  const result = baseResult(env);
  checkDatabaseUrl(result, env);
  // Cookie keys are a comma-separated list; validate as one value plus per-key length.
  checkSecret(result, env, "OIDC_COOKIE_KEYS");
  const keys = (env.OIDC_COOKIE_KEYS ?? "").split(",").map((k) => k.trim()).filter(Boolean);
  if (isStrict(result.profile) && keys.length > 0 && keys.some((k) => k.length < 16)) {
    result.errors.push("Every OIDC_COOKIE_KEYS entry must be at least 16 characters in " + result.profile);
  }
  for (const name of Object.values(CLIENT_SECRET_ENV)) checkSecret(result, env, name);
  checkIssuer(result, env);
  if (signingKeyExists === false && isStrict(result.profile)) {
    result.errors.push("OIDC signing key (oidc/keys/jwks.json) does not exist; in staging/production it must be provisioned, not auto-generated");
  }
  return result;
}

/** One client process: only ITS OWN secret is required — never the others'. */
export function validateClientEnv(env, clientId) {
  const result = baseResult(env);
  const name = CLIENT_SECRET_ENV[clientId];
  if (!name) {
    result.errors.push(`Unknown OIDC client id "${clientId}"`);
    return result;
  }
  checkSecret(result, env, name);
  checkIssuer(result, env);
  return result;
}

/**
 * Throw an Error listing every problem (variable names only, never
 * values). Callers at process entry points catch, print, and exit(1)
 * before listening.
 */
export function assertValid(result, service) {
  if (result.errors.length > 0) {
    throw new Error(
      `[${service}] environment validation failed (profile: ${result.profile}):\n` +
      result.errors.map((e) => `  - ${e}`).join("\n"),
    );
  }
  return result;
}

/** Warnings as printable lines (values are never included). */
export function warningLines(result, service) {
  return result.warnings.map((w) => `[${service}] env warning (profile: ${result.profile}): ${w}`);
}
