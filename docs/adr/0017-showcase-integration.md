# ADR-0017 — Competition Experience showcase as a separate presentation-layer application

**Status:** Accepted · **Date:** 2026-12-08 · **Scope:** `showcase/` only.
This ADR does not modify ADR-0001..0016 and changes no core application
behavior. It was written after the Step-0 repository audit and **before**
any showcase implementation, as required by the task brief.

## Context

Engineering scope for NEXUS-ID was frozen after the Final Security Cleanup
(2026-12-08). The competition now needs a judge-facing experience that is a
real, interactive web application — not a deck, not a static page — while
the frozen core (authentication, OIDC, schemas, consent/entitlement logic,
security controls, tests) must remain byte-for-byte untouched in behavior.

### Audit findings that constrain the design

- The core app is a Next.js 14 App Router application (`src/app`) with 16
  page routes: `/`, `/auth`, `/accounts`, `/consent`, `/sync`, `/audit`,
  `/architecture`, `/ops`, `/simulator`, `/ecosystem`, `/my`,
  `/my/profile`, `/my/accounts`, `/my/privacy`, `/my/security`,
  `/my/membership`, plus 45 API routes (standard build: 62 routes total;
  production build: 60, demo routes excluded per ADR-0016).
- The runtime topology is five processes orchestrated by
  `scripts/run-all.mjs`: app `:3100`, OIDC provider `:4100`, clients
  diCBN `:4101`, DramaHits `:4102`, PasarGames.id `:4103`. Each process
  exposes a health endpoint suitable for server-side probing:
  app `GET /api/health`, provider `GET /health`, clients `GET /health`.
- The authoritative evidence source is
  `competition/final-evidence-package.md` (with
  `competition/final-cleanup-addendum.md`, `docs/final-technical-audit-v6.md`,
  `docs/security-review.md`, `docs/load-testing-report.md` as primary
  sources). Every figure the showcase displays must trace to one of these
  documents; the evidence package already resolves source disagreements
  (e.g. OTP write p95 = **63 ms**, from the primary load-test table).
- The core stack is Next.js 14.2.29 / React 18.3.1 / TypeScript 5.6 /
  Tailwind 3.4 / Vitest 2.1 / Playwright 1.48. Reusing these versions keeps
  the showcase consistent with repository conventions and lets it share the
  already-installed toolchain during development.

## Decision

1. **Separate application.** The Competition Experience is an independent
   Next.js 14 application in `showcase/` with its own `package.json`,
   `tsconfig.json`, Tailwind config, and build output, listening on port
   **3200**. It imports nothing from the core application's `src/`, `lib/`,
   `oidc/`, `clients/`, or `prisma/` directories. No core file is modified.
2. **Live integration by linking + server-side probing only.** The
   showcase never embeds, proxies, or re-implements core functionality.
   - *Access:* launch links (new tab) to real, verified core routes and to
     the three client applications and the provider discovery document.
   - *Status:* a showcase API route (`GET /api/status`) probes the five
     health endpoints **server-side** (avoiding browser CORS), with a short
     timeout, and returns a typed status payload. The UI renders
     up/down/unknown states; when services are down it shows the documented
     startup command (`node scripts/run-all.mjs`) instead of any simulated
     substitute.
   - No iframes of the core app: framing is not required for access and
     would blur the boundary between the presentation layer and the real
     product.
3. **Evidence rendered from a structured, typed data module.**
   `showcase/src/data/evidence.ts` exports typed interfaces
   (`SourcedMetric`, `SecurityFinding`, `LoadTestRow`, …) where every
   metric carries a `source: { document, section }` reference. Pages render
   from this module only; a Vitest data-integrity suite asserts the
   authoritative figures and that every entry has a source. If the evidence
   package changes, the data module is the single place to update.
4. **Interactivity is client-side and self-contained.** The architecture
   explorer, security control explorer, and guided demo wizard are React
   state machines over typed data modules (`data/architecture.ts`,
   `data/security.ts`, `data/demo.ts`). The guided demo never fakes a
   transaction: steps that need the live topology deep-link to the real
   routes and display live service status.
5. **Honesty constraints are structural.** The positioning string
   "Competition Demo Ready — Not Production Ready" and the limitations list
   (simulated vendor transports; KMS/HSM, Docker, npm audit, external
   anchor storage NOT VERIFIED; OIDC payload Accepted Risk; email transport
   NOT VERIFIED; `server.mjs` entrypoint requirement) live in the evidence
   data module and are rendered in the overview, security center, evidence
   center, and the dedicated limitations section.

## Alternatives considered

- **A route inside the core app** (e.g. `src/app/showcase`): rejected —
  it would modify the frozen core, couple the showcase release cycle to the
  audited application, and put presentation code inside the production
  build's route inventory (60/62 routes), invalidating verified figures.
- **A static export / screenshot gallery:** rejected by the brief — not an
  interactive application and cannot probe live services.
- **Reading the core database for "live" data:** rejected — it would couple
  the showcase to schema internals and risk exposing PII; health probing
  plus real links provide live truth without data access.
- **Parsing the Markdown evidence package at runtime:** rejected as the
  primary mechanism — brittle and unauditable. The typed data module quotes
  figures verbatim from the package, names the source per figure, and is
  guarded by tests.

## Consequences

- The showcase can be built, tested, and run without starting (or even
  seeding) the core topology; live sections degrade to clear "services
  down" states with startup instructions.
- Core regression figures remain valid: no core file changes, verified by
  re-running the core Vitest suite after the showcase build.
- The showcase has its own test suite (Vitest data-integrity + Playwright
  navigation/interaction tests) and its own screenshots under
  `showcase/screenshots/`.
