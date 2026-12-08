# ADR-0012: Environment profiles with fail-fast startup validation

## Status

Accepted (V5, 2026-12-08).

## Context

Through V4, every process (app, OIDC provider, three clients) read its
secrets ad hoc, and the domain layer fell back to published DEV-ONLY
constants when a secret was unset — in ANY environment. A production
deployment that forgot `OTP_HMAC_SECRET` would have run silently on a
secret printed in the source code. There was also no distinction between
"development", "test", "staging", and "production" configuration, and
each OIDC client process had access to every client's secret via the
shared config module.

V5 Phase 1 (docs/V5-INFRASTRUCTURE-AUDIT.md) recorded this as finding
V5-H1 (High).

## Decision

1. **One canonical validator** — `lib/env.mjs` (plain ESM, importable by
   the Next.js app through `src/server/env.ts`, by the provider, and by
   all three clients) validates every process's environment at startup.
2. **Profiles** — `APP_ENV` selects `development | test | staging |
   production` (fallback: derived from `NODE_ENV`). Staging and
   production are *strict*.
3. **Strict profiles fail startup**: missing, too short (< 32 chars for
   HMAC secrets), or published DEV-ONLY values are errors;
   `NEXUS_DEMO_MODE=true` is an error; the provider additionally
   requires a provisioned signing key and (in production) an https
   issuer. Development/test keep the labeled DEV-ONLY fallbacks with
   startup warnings only, so the demo and the V1–V4 suites run
   unconfigured exactly as before.
4. **Enforcement point for the app is `server.mjs`**, not Next's
   instrumentation hook: the V5 failure tests proved `next start` logs
   an instrumentation throw and keeps serving (observed in run 1 of
   scripts/failure-tests.mjs; a later run exited — the behavior is not
   reliable enough to be a security boundary). `server.mjs` validates
   BEFORE opening a port and exits 1 on failure; `npm run start` now
   points at it. Instrumentation validation remains as defense in depth
   for the `next dev` path.
5. **Per-client secrets**: each client process validates and reads ONLY
   its own secret variable (`DICBN_CLIENT_SECRET`,
   `DRAMAHITS_CLIENT_SECRET`, `PASARGAMES_CLIENT_SECRET`) via
   `ownClientDef()` in `oidc/clients.config.mjs`. The provider still
   knows all three (it must verify them); the clients no longer do.

## Consequences

- A misconfigured staging/production deploy stops loudly at boot with a
  message naming the offending variables (values are never printed).
- Demo and test workflows are unchanged: no new mandatory environment
  in development/test profiles (verified: full V1–V4 suites green with
  no new env).
- `npm run start` semantics changed (custom server). Anything that
  spawned `next start` directly (run-all, federation scripts) was
  updated to spawn `server.mjs`; Playwright's webServer uses
  `npm run dev` and is unaffected.
- The DEV-ONLY fallback constants still exist in source for dev/test.
  They are public by construction and must never protect a real
  deployment — the strict profile is what enforces that, which is why
  setting `APP_ENV` correctly is a deployment requirement documented in
  docs/deployment.md.
