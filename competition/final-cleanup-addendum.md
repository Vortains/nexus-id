# NEXUS-ID — Final Security Cleanup Addendum

**Date:** 2026-12-08 (Asia/Jakarta) · **Status:** FINAL · **Not a V7.**
This addendum documents the Final Security Cleanup performed after V6. Scope was
deliberately narrow — close finding F-14 and remove the demo switcher
structurally from the production build — with no new features, no architecture
changes beyond ADR-0016, and no regression test deleted or weakened.
Primary sources: `docs/v6-changelog.md` (Final Security Cleanup addendum),
`docs/security-review.md` (Final Security Cleanup addendum),
`docs/adr/0016-canonical-environment-resolution-and-demo-exclusion.md`,
`docs/deployment.md` (§ production route inventory).

## 1. What was closed: F-14 (Low) → Verified

### Root cause

The profile was never resolved once. `resolveProfile()` in `lib/env.mjs` was a
pure function of a mutable `process.env`, re-derived independently by every
caller at whatever moment it ran — there was no single resolution event.
Concretely:

1. `server.mjs` validated the app environment **before** Next.js loaded. With
   `APP_ENV` and `NODE_ENV` unset, derivation yielded `development`.
2. During `app.prepare()`, **Next.js sets `NODE_ENV=production`** (it does this
   for any non-dev server when `NODE_ENV` is unset).
3. Every later runtime re-derivation — `demoSurfacesEnabled()`
   (`src/server/demo.ts`), the session cookie `Secure` flag
   (`src/server/session.ts`, which read `NODE_ENV` directly) — then resolved
   `production`. Startup validation and the runtime gates disagreed **inside
   one process**.

The disagreement happened to be fail-closed for the demo gate (demo turned
OFF), but the defect class — *two derivations, one process* — could invert for
any future consumer that reads the profile before a framework mutation and
another after it. It had to be removed, not patched with another fallback.
The other processes (OIDC provider, three clients) derived only at their own
startup and were self-consistent; the orchestrators passed `APP_ENV` to
children but nothing stopped a child re-deriving a different profile from a
mutated or inherited `NODE_ENV`.

### Fix — canonical resolution (ADR-0016)

One canonical resolution per process, implemented in `lib/env.mjs`:

- **Pin variable:** `NEXUS_PROFILE`. Every entrypoint calls
  `pinProfile(process.env)` before any framework code loads (app: after
  `.env` loading, before `next()` is constructed; also the app
  instrumentation hook, `oidc/start.mjs`, and the three client servers).
- **The pin is authoritative.** `resolveProfile()` consults `NEXUS_PROFILE`
  first; `APP_ENV`/`NODE_ENV` are derivation inputs only when no pin exists.
  Mutating `APP_ENV` or `NODE_ENV` after startup — including Next.js setting
  `NODE_ENV=production` — cannot change a running process's profile.
- **Invalid values fail startup.** An unknown `APP_ENV`, an invalid pin, or a
  pin that disagrees with an explicitly set `APP_ENV` is a named error; every
  entrypoint exits non-zero before listening. `NODE_ENV` is deliberately NOT
  cross-checked against the pin (it is a derivation hint only, and frameworks
  mutate it).
- **Orchestrators resolve once.** `scripts/run-all.mjs` and
  `scripts/federation.mjs` pin their own resolution and pass both `APP_ENV`
  and `NEXUS_PROFILE` explicitly to children; a child whose `APP_ENV`
  conflicts with the inherited pin refuses to start.
- The session cookie `Secure` flag now follows the canonical profile instead
  of a raw `NODE_ENV` read. (`src/server/db.ts` still reads `NODE_ENV` only
  for Prisma log verbosity and the dev global-client cache — build-mode
  ergonomics, not deployment profile — intentionally unchanged.)

### Evidence — 15 new tests, all new

New suite `tests/unit/env-canonical.test.ts` (**15 tests**, unit + process-level
via `scripts/profile-probe.mjs`): derivation matrix, pin authority,
mutation-after-startup at unit AND process level, invalid `APP_ENV` startup
failure, orchestrator/child pin conflict. No existing test was removed or
weakened in this pass.

Live production-profile checks (against the `npm run build:production`
artifact):

- `APP_ENV=bogus node server.mjs` → exit 1, error names `APP_ENV`.
- `NEXUS_PROFILE=production` + `APP_ENV=development` → exit 1, "profile
  conflict" error.
- `APP_ENV=production` + `NEXUS_DEMO_MODE=true` (valid secrets, PG) → exit 1
  at validation; demo mode is forbidden in production.

## 2. Demo switcher removed from the production build — structurally

V6 left the demo surfaces "present but runtime-gated" under strict profiles
(ADR-0015). The cleanup replaces that position for production deployments with
structural exclusion (ADR-0016):

- All demo-only UI was extracted to one module,
  `src/components/demo-switcher.tsx` (auth-page switcher + accounts "sign in
  as" button). Demo-only API routes remain
  `src/app/api/auth/demo-accounts` and `src/app/api/auth/demo-login`.
- `npm run build:production` (`scripts/build-production.mjs`) moves the two
  demo route directories out of the tree and swaps the switcher module for
  `demo-switcher.production.tsx` (null components, same prop shapes) for the
  duration of the build, then restores everything (including on
  failure/signal; a leftover stash is auto-restored on the next run).
- **Production route inventory: 60 routes; standard build: 62 routes.**
  Zero demo routes in the production manifest
  (`.next/app-path-routes-manifest.json`).
- **Bundle greps over `.next`: zero files** for `demo-login`,
  `demo-accounts`, `Demo account switcher`, `DEMO_SWITCHER`,
  "Sign in as this user (demo)", real `.env` secret values, the OIDC
  private-key fragment, and PEM markers. Published DEV-ONLY comparison
  constants appear ONLY in server bundles (they are the validator's refusal
  list; 0 in client bundles).
- **Live 404 probes:** `GET /api/auth/demo-accounts` → 404;
  `POST /api/auth/demo-login` → 404, including with `?demo=true&demoMode=1`
  and an `x-demo-mode: true` header; served `/auth` HTML contains no
  switcher text and no demo-login references. Valid production start (PG
  binding): `/api/health` 200.
- **What deliberately remains:** the demo OTP / demo email token *fields* of
  the real auth routes and their display blocks in the auth page. They are not
  separate routes and cannot be removed without removing the auth flows
  themselves; the server populates them only when the canonical-profile gate
  allows it, and strict profiles both fail startup with demo mode on and keep
  the gate closed at runtime. The runtime gate remains the second layer for
  every non-production build.
- **Demo unchanged where it belongs:** the development/competition demo is
  fully working under an explicit development profile — smoke-tested (switcher
  admin login, OTP consumer journey, federated SSO 2/2 against run-all).

## 3. Final regression figures (vs V6 baseline)

Source: `docs/v6-changelog.md` (Final Security Cleanup addendum).

| Check | V6 | After cleanup |
|---|---|---|
| Vitest, default env | 190 passed + 9 skipped (26 files) | **205 passed + 9 skipped (27 files)** — +15 new tests, none removed or weakened |
| Vitest, PostgreSQL modes | 199/199 | **214/214** (PG suites and app-on-PG) |
| Playwright, SQLite | 13/13 | **13/13** |
| Playwright, PostgreSQL | 12/12 (final-journey spec added after that run) | **13/13** |
| Typecheck / ESLint | Clean | **Clean** |
| Failure injection | 10/10 PASS | **9 PASS / 1 FINDING / 0 FAIL** — the FINDING is the pre-existing, documented bare-`next start` instrumentation behavior (it did not reproduce in the V6 run and reproduced again here; `server.mjs` remains the enforced production entry and its equivalent check passes) |

Final state at handover: both databases seeded, both hash chains anchored
(verifiers exit 0, `AT_CHECKPOINT`), standard production build in place, all
application servers stopped, PostgreSQL left running on :5433 (data dir
`/tmp/pgdata-nexus`). Note: the sandbox reset wiped PostgreSQL mid-cleanup;
16.16 was reinstalled from the local apt cache and the cluster re-initialized
on :5433 exactly as before (DBs recreated, migrations 0001+0002 applied,
`nexusid_pg` seeded, backup/restore cycle re-proven before the PG suites ran).

## 4. Engineering freeze

**Engineering scope is FROZEN after this cleanup, per the user's instruction.**
No V7 will be created; no new features will be added; no application code will
change. The next step is competition deliverables only — this evidence package
being the first. The remaining NOT VERIFIED items are all external-access
problems (real vendor integrations, KMS/HSM, Docker, npm audit, external
immutable anchor storage, PgBouncer), not work left undone in the codebase.

For real production, one further step is recorded and not yet taken: the demo
switcher must be **deleted** from the codebase, not merely gated/excluded
(`docs/security-review.md` cleanup addendum and §9 of the final evidence
package). Under strict profiles it is unreachable today; deletion is a
codebase-hygiene requirement for a production fork, not a demo blocker.
