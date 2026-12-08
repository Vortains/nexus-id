# ADR-0016 — Canonical environment resolution & structural demo exclusion

Status: Accepted (Final Security Cleanup, after V6)
Supersedes: nothing. Extends ADR-0012 (environment profiles) and
ADR-0015 (demo isolation, key store, anchoring). Closes F-14.

## Context — the F-14 root cause

F-14 (Low, fail-closed) reported that one app process could validate
under one profile at startup and enforce another at runtime. The
root-cause audit traced every profile derivation in the system:

1. `lib/env.mjs resolveProfile(env)` was a **pure function of a
   mutable `process.env`**, re-derived independently by every caller
   at whatever moment it ran. There was no single resolution event.
2. `server.mjs` validated the app env **before** Next.js loaded. At
   that moment, with APP_ENV unset and NODE_ENV unset, derivation
   yielded `development`.
3. During `app.prepare()`, **Next.js sets `NODE_ENV=production`**
   (it does this for any non-dev server when NODE_ENV is unset).
4. Every later runtime re-derivation — `demoSurfacesEnabled()`
   (src/server/demo.ts), the session cookie `Secure` flag
   (src/server/session.ts read `NODE_ENV` directly) — then resolved
   `production`. Startup validation and the runtime gates disagreed
   inside one process.
5. The other processes (OIDC provider, three clients) derived at
   their own startup only, so they were self-consistent; the
   orchestrators (run-all, federation) passed APP_ENV to children but
   nothing stopped a child from re-deriving a different profile from
   a mutated or inherited NODE_ENV.

The disagreement happened to be fail-closed for the demo gate (demo
turned OFF), but the same mechanism could invert for any future
consumer that reads the profile before a framework mutation and
another after it. The defect class — *two derivations, one process* —
had to be removed, not patched with another fallback.

Paths by which one process could see two profiles, all closed by
this ADR:

| Path | Before | After |
|---|---|---|
| server.mjs validation vs runtime gates | validate pre-Next (development), gates post-Next (production) | pin set before Next loads; both read the pin |
| instrumentation.ts (next dev path) | validated without pinning | pins at the first startup hook |
| session cookie Secure flag | read raw NODE_ENV | reads the canonical profile |
| orchestrator → child | APP_ENV passed; child re-derived from its own env | orchestrator resolves once, passes APP_ENV **and** the pin; child refuses a conflicting APP_ENV |
| CLI scripts (seed, anchor, probe) | derived at call time | resolveProfile is pin-aware; entry scripts pin or validate the pin |

`src/server/db.ts` reads NODE_ENV only for Prisma log verbosity and
the dev global-client cache — build-mode ergonomics, not deployment
profile — and is intentionally unchanged.

## Decision

One canonical resolution per process, implemented in lib/env.mjs:

- **Pin variable:** `NEXUS_PROFILE`.
- **Entrypoints pin first.** server.mjs, oidc/start.mjs, the three
  client servers, and the app instrumentation hook call
  `pinProfile(process.env)` before any framework code runs (for the
  app: after `.env` loading, before `next()` is constructed).
- **The pin is authoritative.** `resolveProfile()` consults
  `NEXUS_PROFILE` first; APP_ENV/NODE_ENV are only derivation inputs
  when no pin exists. Mutating APP_ENV or NODE_ENV after startup —
  including Next.js setting NODE_ENV=production — cannot change the
  running process's profile.
- **Missing APP_ENV** keeps the documented fallback (NODE_ENV
  production → production, test → test, otherwise development) — but
  the derived value is pinned, so it is the value every consumer in
  the process uses. Production can never silently become development
  mid-process, nor the reverse.
- **Invalid values fail startup.** An unknown APP_ENV, an invalid
  pin, or a pin that disagrees with an explicitly set APP_ENV is a
  named error; every entrypoint exits non-zero before listening.
  NODE_ENV is deliberately NOT cross-checked against the pin: it is a
  derivation hint only, and frameworks mutate it.
- **Orchestrators resolve once.** scripts/run-all.mjs and
  scripts/federation.mjs pin their own resolution and pass both
  APP_ENV and NEXUS_PROFILE explicitly to children; a child whose
  APP_ENV conflicts with the inherited pin refuses to start.
- `scripts/profile-probe.mjs` exposes the exact entrypoint sequence
  (pin + validate) as a diagnostic and as the process-level test
  surface for this contract.

## Demo exclusion from the production build

The same cleanup removes the demo switcher from the production
artifact **structurally** (Phase 3), replacing the V6 position
("present but runtime-gated") for production deployments:

- All demo-only UI moved into one module,
  `src/components/demo-switcher.tsx` (auth-page switcher + accounts
  "sign in as" button). Demo-only API routes remain
  `src/app/api/auth/demo-accounts` and `demo-login`.
- `npm run build:production` (scripts/build-production.mjs) moves the
  two demo route directories out of the tree and swaps the switcher
  module for `demo-switcher.production.tsx` (null components, same
  prop shapes) for the duration of the build, then restores
  everything (including on failure/signal; a leftover stash is
  auto-restored on the next run). The production route inventory
  therefore contains no demo routes, and the production UI bundle
  contains no switcher code — verified by manifest inspection and
  bundle greps (see docs/deployment.md).
- What remains in the production artifact, deliberately: the demo
  OTP / demo email token **fields** of the real auth routes and their
  display blocks in the auth page. They are not separate routes and
  cannot be removed without removing the auth flows themselves; the
  server populates them only when the canonical-profile gate allows
  it, and strict profiles both fail startup with demo mode on and
  keep the gate closed at runtime. The runtime gate remains the
  second layer for every non-production build.
- Development and competition demo builds are unchanged: the standard
  `npm run build` includes the demo surface, gated as before.

## Consequences

- F-14 is closable as Verified: the disagreement mechanism no longer
  exists, and the contract is covered by unit + process-level tests
  (tests/unit/env-canonical.test.ts) plus live startup checks.
- Operators gain one new visible variable, NEXUS_PROFILE, which is
  set by entrypoints/orchestrators — it is not a new configuration
  knob to tune by hand; setting it inconsistently with APP_ENV is a
  startup error by design.
- Production deployments must use `npm run build:production` to get
  the demo-free artifact; the standard build remains the demo build.
