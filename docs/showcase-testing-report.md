# NEXUS-ID Competition Experience — Testing Report

**Date:** 2026-12-08 · **Scope:** `showcase/` only (see ADR-0017). All
results below were executed in this sandbox on the day; nothing is
carried over from earlier phases without being re-run.

## Showcase verification

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` (showcase) | **Clean** (tsc strict, no errors) |
| Lint | `npm run lint` (showcase) | **Clean** (ESLint `next/core-web-vitals`; config sets `root: true` so it never cascades into the core repo's ESLint config) |
| Production build | `npm run build` (showcase) | **Clean** — 7 pages (`/`, `/architecture`, `/live`, `/security`, `/evidence`, `/limitations`, `/guided`) + 1 dynamic route (`/api/status`) |
| Vitest (unit/data) | `npm run test` | **23/23 passed**, 2 files (`evidence.test.ts` 18, `probe.test.ts` 5) |
| Playwright (E2E) | `npm run test:e2e` | **9/9 passed** (services-down state; the live-page test asserts the status strip resolves to a definite RUNNING/NOT RUNNING state) |
| Screenshots | `npm run screenshots` | **1/1 passed** — 7 full-page captures in `showcase/screenshots/`, taken while the real core topology was RUNNING |

### What the showcase tests actually assert

- **Data integrity (Vitest):** displayed figures equal the authoritative
  figures in `competition/final-evidence-package.md` (205 + 9; 214/214;
  13/13 ×2; 60 vs 62 routes); F-01–F-14 all `Verified`, F-15 `Addressed`,
  OIDC-payload `Accepted Risk`, no finding `Open`; load-test OTP p95 is
  **63 ms** (the evidence package's resolution of the 63 vs 74 ms source
  discrepancy); every metric/finding/limitation carries a `.md` source
  reference; the limitations list contains every mandatory NOT VERIFIED
  item; architecture flows reference existing components; probed services
  are exactly the five real health URLs; the guided demo has 11 sequential
  steps.
- **Probe behavior (Vitest):** `probeService` reports up on 2xx, down on
  connection refusal and on 503; the real `GET /api/status` handler
  returns a well-formed payload with all five services down; `probeAll`
  always returns five entries even when every probe throws.
- **Browser behavior (Playwright):** overview renders with the
  positioning string and never an unqualified "production-ready" claim;
  all six section routes render their headings; architecture explorer
  selection changes the inspector (Core → OIDC Provider → Vendor
  Transports incl. the SIMULATED badge); security explorer selection
  changes the control detail; evidence center renders the authoritative
  figures with source documents; limitations disclose KMS/HSM, Docker,
  and npm audit items; the status API returns the well-formed payload;
  the guided demo advances steps and its DramaHits link points at the
  real client (`http://localhost:4102/`).

## Live integration verification (executed)

The full core topology was started with the documented command
(`node scripts/run-all.mjs`, reporting Topology READY) while the built
showcase was running:

- `GET http://localhost:3200/api/status` returned all five services
  `"status": "up"` with HTTP 200 and measured latencies (24–47 ms).
- **All 21 launch-link targets returned HTTP 200**: app `/`, `/auth`,
  `/accounts`, `/consent`, `/sync`, `/audit`, `/architecture`, `/ops`,
  `/simulator`, `/ecosystem`, `/my`, `/my/profile`, `/my/accounts`,
  `/my/privacy`, `/my/security`, `/my/membership`; provider
  `/.well-known/openid-configuration` and `/jwks`; clients `:4101/`,
  `:4102/`, `:4103/`.
- The Live Product screenshot (`03-live-product.png`) was captured in
  this state and shows RUNNING for all five services and all ten launch
  cards.
- Both the topology and the showcase server were stopped afterwards;
  PostgreSQL on :5433 was left running, exactly as at handover.

## Core regression — proof the frozen core is untouched

Run after the showcase was built, with the Prisma engine environment
variables from `docs/testing.md`:

| Suite | Result | Baseline |
|---|---|---|
| Core Vitest, default env (`npm run test` in repo root) | **205 passed + 9 skipped, 27 files** | 205 passed + 9 skipped — **identical** |

No core file was created, modified, or deleted by this task. The
complete change set is: everything under `showcase/`,
`docs/adr/0017-showcase-integration.md`, and this report
(`docs/showcase-testing-report.md`). Nothing under the core `src/`,
`prisma/`, `oidc/`, `clients/`, `lib/`, or `scripts/` was touched, and
the core `README.md` was not modified.

## Notes & deviations

- The showcase pins `@playwright/test` **1.65.2** — the version actually
  installed in the core repository (its `package.json` range `^1.48.2`
  resolves there) — because the sandbox browser cache contains the
  matching Chromium build (chromium-1255); 1.48.2 would require a browser
  download the sandbox proxy blocks. All other versions match the core
  stack exactly (Next 14.2.29, React 18.3.1, TypeScript 5.6.2,
  Tailwind 3.4.14, Vitest 2.1.3).
- Three Playwright failures during development were strict-mode
  selector collisions in the new test code (ambiguous link/text
  matches); they were fixed by making selectors exact. No application
  code changed for any test failure, and no assertion was weakened.
- `npm install` for the showcase succeeded from the public registry
  (431 packages); the deprecation warnings shown (glob, eslint 8, and a
  Next 14.2.29 advisory notice) are inherited from matching the core
  stack's versions deliberately, for consistency with the frozen
  repository. Dependency vulnerability scanning remains NOT VERIFIED for
  the same egress-policy reason recorded in the evidence package.
