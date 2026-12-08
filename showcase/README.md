# NEXUS-ID Competition Experience

An independent, interactive web application for competition judges to
explore, understand, and evaluate the NEXUS-ID system. It is a
**presentation layer only**: a separate Next.js application that links to
and live-probes the real NEXUS-ID prototype. It contains no copy of the
core application, imports none of its internals, and modifies none of its
files. The architecture decision is recorded in
[`docs/adr/0017-showcase-integration.md`](../docs/adr/0017-showcase-integration.md).

**Positioning: Competition Demo Ready — Not Production Ready.**

## What it contains

| Route | Section |
|---|---|
| `/` | A — Executive Overview: the fragmentation problem, why centralized identity & consent matter, the three services, differentiators, verified readiness snapshot |
| `/architecture` | B — Interactive Architecture Explorer: click any of 9 components to inspect its responsibility, trust boundary, and data flows; simulated transports are marked |
| `/live` | C — Live Product Experience: server-side health status of all five core processes + launch links to the real application routes |
| `/security` | D — Security & Trust Center: 12 inspectable controls (session resolution, PKCE, hash chains, signed checkpoints, KeyStore, canonical env profiles, demo exclusion, …) with evidence references, plus limits & accepted risks |
| `/evidence` | E — Evidence & Verification Center: test results, the F-01–F-15 finding board, verification areas, the SQLite→PostgreSQL load comparison, and the production build inventory — every figure with its source document |
| `/limitations` | F — Technical Limitations: everything NOT VERIFIED, stated plainly |
| `/guided` | G — Guided Demo Mode: an 11-step walkthrough that deep-links into the real application and checks live service status per step; it never simulates a login or transaction |
| `/api/status` | Server-side probe of the five core health endpoints (avoids browser CORS) |

All displayed metrics come from one typed data module,
`src/data/evidence.ts`, where every entry carries a
`{ document, section }` source reference to the authoritative evidence
package (`competition/final-evidence-package.md`). A Vitest
data-integrity suite fails if the figures drift from the package.

## Run it

Prerequisites: Node 20+ (the repo uses Node 24). The showcase has its own
dependencies — nothing is shared with or installed into the core app.

```bash
cd showcase
npm install
npm run build
npm run start        # http://localhost:3200
# or, for development:
npm run dev          # http://localhost:3200
```

## Run it alongside the core topology (for Live / Guided sections)

The showcase works on its own; the Live Product and Guided Demo sections
become fully live when the real NEXUS-ID topology is running:

```bash
# from the repository root (~/workspace/nexus-id)
node scripts/run-all.mjs
#   app        http://localhost:3100   (health: /api/health)
#   OIDC IdP   http://localhost:4100   (health: /health)
#   diCBN      http://localhost:4101   (health: /health)
#   DramaHits  http://localhost:4102   (health: /health)
#   PasarGames http://localhost:4103   (health: /health)
```

When the topology is down, the showcase says so and shows this startup
command — it never substitutes a mockup. The demo inside the core app is
a development-profile activity (`APP_ENV=development`,
`NEXUS_DEMO_MODE=true`): sign in via the demo account switcher on the
app's `/auth` page; it issues a real server session.

## Tests

```bash
npm run typecheck    # TypeScript strict
npm run lint         # ESLint (next/core-web-vitals)
npm run test         # Vitest: evidence data integrity + status probe + deployment mode (27 tests)
npm run build        # production build
npm run test:e2e     # Playwright: navigation, explorer/security interaction,
                     # evidence rendering, live status, guided demo (9 tests)
npm run screenshots  # Playwright: captures screenshots/ (7 pages)
```

See [`docs/showcase-testing-report.md`](../docs/showcase-testing-report.md)
for the executed results.

## Public deployment (Vercel)

The showcase deploys standalone (Vercel project `nexus-id-showcase`,
root directory `showcase`). A public deployment is **not connected** to a
core: the NEXUS-ID core runs on the local competition topology and is not
exposed publicly. The showcase detects this itself (`VERCEL=1` with no
core endpoints configured) and switches to `not-connected` mode:

- `/api/status` reports every core service down with `mode:
  "not-connected"` — nothing is probed at a meaningless address and no
  service is ever claimed to be running.
- The Live Product page shows a NOT CONNECTED banner and disables the
  launch links instead of pointing them at a visitor's own localhost.
- The Guided Demo disables core links the same way; it never simulates
  a step.

To link a publicly reachable core deliberately, set any of the plain-URL
server-side variables `NEXUS_CORE_APP_URL`, `NEXUS_CORE_IDP_URL`,
`NEXUS_CORE_DICBN_URL`, `NEXUS_CORE_DRAMAHITS_URL`,
`NEXUS_CORE_PASARGAMES_URL` (no secrets; unset services keep their local
defaults). Resolution lives in `src/lib/core-config.ts`.

## Boundaries

- No secrets, tokens, or PII exist anywhere in this application; it reads
  no database and holds no credentials.
- The core engineering scope is frozen: if a showcase feature ever seems
  to require a core change, that is a blocker to report, not a change to
  make.
