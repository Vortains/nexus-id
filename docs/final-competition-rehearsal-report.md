# NEXUS-ID — Final Competition Rehearsal & Release Validation Report

**Date:** 2026-12-08 (Asia/Jakarta) · **Type:** VERIFICATION-ONLY rehearsal under an
absolute change freeze. No application source code, test, schema, evidence
document, or screenshot was modified, created, deleted, or overwritten during
this rehearsal. The only file created is this report.
**Method:** documented startup instructions only (`node scripts/run-all.mjs`;
showcase `npm run start` from its existing build), HTTP probes, and headless
Chromium checks whose scripts and outputs were kept in `/tmp`, outside the
repository.

Classification legend (used strictly, never blended): **PASS** = executed in
this rehearsal and succeeded · **FAIL** = executed and failed · **NOT RUN** =
not executed in this rehearsal · **BLOCKED** = could not be executed because of
an environment condition · **PREVIOUSLY VERIFIED** = not re-executed here; the
recorded result of an earlier executed run is cited with its source document.

---

## 1. Executive verdict

**READY WITH DOCUMENTED LIMITATIONS**

The complete competition demonstration was started from the state found,
operated end to end through the full 17-step judge sequence against the real
running system, and shut down safely, with every rehearsed item passing. The
one material limitation is environmental, not applicative: the sandbox had
been reset since the previous handover, so **PostgreSQL was not running on
:5433 and its data directory no longer existed** when the rehearsal began.
Under the change freeze, re-creating the cluster (initdb + migrations + seed)
is prohibited, so the rehearsal ran on the documented default demo binding
(SQLite `dev.db` via the repository `.env`, the same binding the evidence
package documents for `run-all` demo use), and every PostgreSQL-specific
check is classified NOT RUN / BLOCKED with its previously verified result
cited. The application itself required no repair and received none.

**Production readiness: NOT PRODUCTION READY** (unchanged; a successful
competition rehearsal does not establish production readiness — see §10/§11).

## 2. Pre-flight inventory

Documents read before starting anything: `competition/final-evidence-package.md`,
`competition/final-cleanup-addendum.md`, `docs/adr/0017-showcase-integration.md`,
`showcase/README.md`, `docs/showcase-testing-report.md`.

| Item | State found |
|---|---|
| Running processes | **None.** No node/next/postgres processes; no listener on 3100, 3200, 4100–4103, or 5433 |
| PostgreSQL on :5433 | **NOT AVAILABLE — environment finding F-R1.** `pg_isready`: no response; no postgres process; data dir `/tmp/pgdata-nexus` absent. PostgreSQL 16 binaries exist (`/usr/bin/psql`, `/usr/lib/postgresql/16`). The sandbox was reset between the previous handover and this rehearsal (the same failure mode recorded in V5 and in the Final Security Cleanup). Per the freeze, the cluster was **not** re-created |
| Core build | Present: `.next/BUILD_ID` timestamped 2026-12-08 10:03 UTC (the standard build left in place at cleanup handover) |
| Showcase build | Present: `showcase/.next/BUILD_ID` timestamped 2026-12-08 11:01 UTC |
| Repository file state | Newest files were the showcase deliverables and this morning's runtime artifacts (`prisma/dev.db*`, `anchors/checkpoints.jsonl`); nothing unexpected or half-written |
| SQLite demo DB (read-only inspection) | 13 users (the seeded set, incl. the seeded ADMIN), 15 sessions, 17 audit rows (max seq 17), 30 consent records, 30 consent-history rows, 0 OIDC payloads |
| PostgreSQL DB state | **BLOCKED** — cannot be inspected; cluster absent (F-R1) |
| Port conflicts | None. No unexpected process had to be worked around; nothing was killed |

## 3. Startup results

Documented instructions followed exactly; no alternative procedures invented.

**Core topology** — `node scripts/run-all.mjs` from the repository root:

- The orchestrator pinned the profile once — log line: `profile development
  (pinned, passed explicitly to all children)` — the ADR-0016 canonical
  resolution working as designed.
- Startup order: orchestrator → app (`node server.mjs -p 3100`), IdP
  (`oidc/start.mjs`), and the three client servers spawned in parallel;
  readiness probed per process; log sequence `app: READY`, `idp: READY`,
  `dicbn: READY`, `dramahits: READY`, `pasargames: READY`, then
  `Topology READY`.
- **Time to full readiness: ≈ 6 seconds** from launch; the first health sweep
  already returned 5/5 HTTP 200.
- Warnings (expected, documented behavior of the development profile): each
  client and the IdP warned that its `*_CLIENT_SECRET` / `OIDC_COOKIE_KEYS`
  is unset and the labeled DEV-ONLY fallback is in use. No errors.
- The IdP log confirmed: FileKeyStore with the demo RS256 key active, and
  `Protocol state: Prisma adapter (durable, shared database)`.

**Showcase** — `npm run start` in `showcase/` (existing production build; no
install, no rebuild): Next.js 14.2.29 ready in **2 s** on :3200.

**Health verification (actual responses, cross-checked two ways):**
`GET http://localhost:3200/api/status` returned all five services `up`
(HTTP 200, latencies 18–37 ms), and direct calls to `3100/api/health`,
`4100/health`, `4101/health`, `4102/health`, `4103/health` each returned 200.
**Phase result: PASS.**

## 4. Live showcase validation

Executed against `http://localhost:3200` with the topology running (HTTP
probes + headless Chromium; probe scripts kept in `/tmp`).

| # | Item | Result |
|---|---|---|
| 1 | Executive Overview loads | **PASS** — HTTP 200; positioning string "Competition Demo Ready — Not Production Ready" rendered; no unqualified production-ready claim found on the page |
| 2 | Architecture Explorer renders 9 components + 9 flows | **PASS** — all 9 component buttons present (DramaHits, PasarGames, diCBN, OIDC Provider, NEXUS-ID Core, Consent / Entitlements, Audit / Ops, Vendor transports, PostgreSQL); 9 flows confirmed in `showcase/src/data/architecture.ts` and exercised via selection |
| 3 | Selecting components updates the inspector | **PASS** — selecting OIDC Provider changed the inspector content (Authorization Code / PKCE detail) |
| 4 | Flow highlighting works | **PASS** — selected component carries `aria-pressed=true` and selection styling; neighbors highlighted per the explorer's flow model |
| 5 | Verified vs simulated distinguishable | **PASS** — verified components labeled "Implemented · verified"; simulated ones "Simulated transport · labeled" with a SIMULATED marker, incl. in the Vendor Transports inspector |
| 6 | Live Product reports actual health | **PASS** — status strip resolved to RUNNING; `/api/status` output matched direct health calls to all five services exactly |
| 7 | All 21 launch targets return expected responses | **PASS** — 21/21 HTTP 200 (16 app pages, IdP discovery + JWKS, 3 client roots) |
| 8 | Security Center displays 12 controls | **PASS** — 12/12 controls rendered; selecting "Hash-chained audit records" updated the detail panel |
| 9 | Evidence Center displays authoritative metrics | **PASS** — 205 (+9), 214/214, 13/13, 60 and 62 routes all rendered, with source documents cited on the page |
| 10 | F-01–F-14 Verified | **PASS** — finding board shows F-14 with Verified status (spot-checked; full board rendered from the sourced data module) |
| 11 | F-15 Addressed | **PASS** |
| 12 | Limitations & Accepted Risks visible | **PASS** — limitations page renders KMS/HSM, Docker, npm audit, NOT VERIFIED items and the Accepted Risk entry |
| 13 | Guided Demo contains 11 steps | **PASS** — step rail shows steps 1–11 with the brief's titles in order; "Mark done & continue" advances (step 1 → 2 heading change observed); step-rail navigation works; step 3 deep-links to the real DramaHits client (`http://localhost:4102/`) and shows live RUNNING status |
| 14 | Mobile navigation works | **PASS** — at 390×844 the menu button (`aria-label "Toggle navigation"`) flips `aria-expanded` false→true and all 7 section links become visible |
| 15 | No console errors / broken navigation | **PASS** — zero console or page errors collected across all seven showcase pages, in both topology-up and topology-down states |

*Probe transparency:* the first pass of items 2, 13, and 14 reported failures
that were defects of the rehearsal probe itself (it matched full component
names where the diagram uses short display labels, expected a "Step X of 11"
caption the UI does not use, and looked up the mobile button by the wrong
accessible name). Each was re-probed with corrected selectors against the
unchanged application and passed, as recorded above. The application was not
modified in any way.

**Static release validation (Phase 1) — all PASS unless noted:** core
production build artifacts exist; official entrypoint is `server.mjs`
(`package.json` start script: `node server.mjs`); production profile
requirements documented (`docs/deployment.md`, ADR-0012/0016); demo routes
present only in the standard build in place (62 routes in
`.next/app-path-routes-manifest.json`, demo routes runtime-gated) — the
production build's structural exclusion (60 routes) is **PREVIOUSLY VERIFIED**
(`competition/final-cleanup-addendum.md` §2: route inventory, zero-hit bundle
greps, live 404 probes); limitations accurately documented
(`competition/final-evidence-package.md` §9–§11). Showcase: build artifacts
exist with all 7 pages + `/api/status`; every evidence source referenced in
`showcase/src/data/evidence.ts` resolves to an existing document (6/6);
21 launch links across 10 cards in `services.ts`; 5 health probes configured;
12 security controls in `security.ts`; 11 guided steps in `demo.ts`.

## 5. End-to-end judge rehearsal

Executed against the real running system in one continuous browser session.
Authentication used the documented development-profile demo mechanisms (the
on-page DEMO ONLY OTP banner for registration, exactly as
`docs/competition-demo-script.md` and the E2E specs do; the demo code was
consumed in-page and is not recorded here). A fresh rehearsal account
("Rehearsal Judge User") was registered through the real OTP flow so that all
13 seeded accounts remained untouched; consent changes used the documented
reversible scenario and were restored (re-granted) at the end of the step.

| Step | Expected | Actual | Result | Time | Evidence reference |
|---|---|---|---|---|---|
| 1. Open Competition Experience | Showcase loads | `http://localhost:3200/` HTTP 200 | PASS | ~0.8 s | §4 item 1 |
| 2. Fragmentation problem (Overview) | Problem statement presented | Rendered on the overview | PASS | <0.1 s | `showcase/screenshots/01-overview.png` |
| 3. Explore architecture | Interactive explorer | Component selection updated the inspector (PostgreSQL probe) | PASS | ~1.1 s | `showcase/screenshots/02-architecture-explorer.png` |
| 4. Launch DramaHits | Client loads | :4102 loads, labeled SIMULATED CLIENT APPLICATION | PASS | ~0.1 s | `docs/screenshots-v6/federated-sso-dramahits.png` |
| 5. Complete the OIDC flow | Portal detour → OTP → IdP consent → signed in | Detour to `/auth`; OTP registration issued a real session; IdP interaction showed the marketing scope **disabled** (central consent absent — server-side gating live); consent approved; signed in at DramaHits, **Tier 1**; client marketing status "NO MARKETING CLAIMS" (fail-closed text) | PASS | ~3.8 s | `docs/screenshots-v6/federated-sso-dramahits.png` |
| 6. Open PasarGames + diCBN | SSO sign-in at both | Both signed in Tier 1 after only their per-client IdP consent screens | PASS | (with step 7) | `docs/screenshots-v6/federated-sso-dramahits.png` |
| 7. Verify SSO behavior | No credential re-entry | Navigation trace for both clients contains **no** `/auth` detour | PASS | ~1.6 s | — |
| 8. Open My NEXUS-ID | Portal renders for the session | Overview renders for the rehearsal user | PASS | ~0.1 s | `docs/screenshots-v6/consumer-portal-overview.png` |
| 9. Profile & membership | Identity + derived tier shown | Profile shows the account; membership shows derived **Tier 1** | PASS | ~0.4 s | `docs/screenshots-v6/consumer-portal-overview.png` |
| 10. Revoke marketing consent | Central revocation, after proving grant propagation | Grant in portal → fresh PasarGames flow could take the marketing scope → client showed **OPTED IN** → central revocation confirmed in portal ("Marketing Communication revoked") | PASS | ~3.6 s | — |
| 11. Verify consent state & propagation | Revocation effective on live tokens | The client's **same access token**, on its next userinfo refresh, returned **NO MARKETING CLAIMS** (fail-closed). Consent then re-granted to restore the scenario state | PASS | ~0.6 s | — |
| 12. Inspect audit records | Consent events recorded; chain valid | As the seeded ADMIN (demo switcher session): `/audit` shows `CONSENT_UPDATED` events from steps 10–11; in-app verification reports **CHAIN INTACT** | PASS | ~0.8 s | `docs/screenshots-v6/security-hash-chain-status.png` |
| 13. Centralized entitlements | One central decision everywhere | CBN link (`CBN-` + 8 digits, server-side verified) derived **Tier 2**; `/ecosystem` shows "DramaHits VIP — active (Tier 2 entitlement)", Game Pass eligibility, "+50 Mbps Speed Boost ACTIVE"; a fresh DramaHits flow then read **Tier 2** from central claims with no per-service state change | PASS (see note) | ~2.4 s + ~1.7 s re-probe | `docs/screenshots-v6/ecosystem.png` |
| 14. Session revocation & denied access | Revoked session is rejected | `POST /api/auth/signout` 200; `GET /api/me/overview` afterwards **401**; portal no longer renders the signed-in overview | PASS | ~0.3 s | — |
| 15. Operations Dashboard | Live ops state for admin | `/ops` renders live operations state under the admin session; admin session signed out afterwards | PASS | ~0.5 s | `docs/screenshots-v6/ops-dashboard.png` |
| 16. Return to Evidence Center | Authoritative metrics | `/evidence` re-opened; 214/214 and companion figures rendered | PASS | ~0.7 s | `showcase/screenshots/05-evidence-center.png` |
| 17. Production limitations | Accurate disclosure | `/limitations` states the NOT VERIFIED items and the Not Production Ready positioning | PASS | ~0.6 s | `showcase/screenshots/06-limitations.png` |

*Step 13 note:* the first probe of the ecosystem page read the page text
before client rendering completed and used one inexact text pattern, and
reported the entitlement sub-check as failed. A corrected re-probe (proper
render waits) found all three entitlements present, quoted above, and the
account's derived tier confirmed as Tier 2. Probe defect, not an application
defect; the application was not modified.

**Phase result: 17/17 PASS** (16 on first execution; step 13 on the corrected
re-probe documented above).

## 6. Failure and fallback validation

Performed after Phase 4 by gracefully stopping **only** the run-all topology
started in Phase 2 (SIGTERM to the orchestrator; all five children logged
graceful shutdown and exited 0; all five ports released). PostgreSQL was not
touched (it was not running — F-R1). The showcase was left running for these
checks:

| Check | Result |
|---|---|
| `/api/status` with topology down | **PASS** — well-formed payload; all five services `"status": "down"`, `httpStatus: null` — no fabricated status |
| Live page state | **PASS** — shows **NOT RUNNING** with the documented startup instruction (`node scripts/run-all.mjs`); no residual RUNNING claim |
| Showcase usable as evidence/architecture viewer | **PASS** — all 7 pages HTTP 200; architecture explorer renders and responds; zero console errors in the down state |
| No crash on failed health checks | **PASS** — probe timeouts are handled; pages remain interactive |

**Phase result: PASS.**

## 7. Regression test results

Categories kept strictly separate. A suite was re-run only where safe
execution under the freeze was established.

| Suite | Classification | Result / basis |
|---|---|---|
| Showcase Vitest | **PASS** (executed in this rehearsal) | **23/23 passed**, 2 files — `npm run test` in `showcase/` (evidence data integrity 18 + probe behavior 5). Self-contained; mocks fetch; mutates no application state |
| Showcase Playwright | **PASS** (executed in this rehearsal) | **9/9 passed** — `playwright test` with output redirected to `/tmp` (verified: no `test-results/` or other files created in the repo); reuses the running showcase via its documented `reuseExistingServer` config; run in the topology-down state the suite is designed for |
| Core Vitest, default env | **NOT RUN** · **PREVIOUSLY VERIFIED** | Not re-run: the suites write to the demo database and historically expect a freshly seeded state (seed-then-run protocol); re-seeding is prohibited by the freeze, and the rehearsal's own Phase-4 demo activity had already legitimately altered row counts. Recorded result: **205 passed + 9 skipped, 27 files** — `competition/final-evidence-package.md` §6, from `docs/v6-changelog.md` (Final Security Cleanup addendum) |
| Core Vitest, PostgreSQL modes | **NOT RUN** · **BLOCKED** (environment) · **PREVIOUSLY VERIFIED** | PostgreSQL cluster absent (F-R1); suites are also state-mutating. Recorded result: **214/214** — same sources as above |
| Core Playwright, SQLite binding | **NOT RUN** · **PREVIOUSLY VERIFIED** | Not re-run: the specs start/stop their own servers, register users, and consume one-time fixtures (specific CBN IDs) in the demo database; without a re-seed (prohibited) a re-run would mutate state and collide with already-consumed fixtures. Recorded result: **13/13** — `competition/final-evidence-package.md` §6 |
| Core Playwright, PostgreSQL binding | **NOT RUN** · **BLOCKED** (environment) · **PREVIOUSLY VERIFIED** | PostgreSQL absent (F-R1). Recorded result: **13/13** — same source |

No test was weakened, altered, or deleted. No old result is presented as
newly executed anywhere in this report.

## 8. Screenshot inventory

No new screenshots were captured (freeze). The rehearsal references the
existing, previously captured sets:

- **Showcase** — `showcase/screenshots/`: `01-overview.png`,
  `02-architecture-explorer.png`, `03-live-product.png` (captured with the
  real topology RUNNING), `04-security-center.png`, `05-evidence-center.png`,
  `06-limitations.png`, `07-guided-demo.png`.
- **Core V6** — `docs/screenshots-v6/`: `federated-sso-dramahits.png`,
  `consumer-portal-overview.png`, `ecosystem.png`, `ops-dashboard.png`,
  `security-hash-chain-status.png`, plus text evidence
  `hash-chain-verification.txt`, `hash-chain-verification-postgresql.txt`,
  `postgresql-state.txt`, `recovery-test.txt`.
- Per-step references for the judge rehearsal are given in the §5 table.

## 9. Startup and shutdown instructions (as documented, as executed)

**Startup (executed in Phase 2):**

```bash
# Core topology — from the repository root
node scripts/run-all.mjs
#   app :3100 · IdP :4100 · diCBN :4101 · DramaHits :4102 · PasarGames :4103
#   (default .env binding: SQLite demo DB; PostgreSQL binding by DATABASE_URL)

# Showcase — from showcase/, using its existing build
npm run start        # http://localhost:3200
```

**Shutdown (executed in Phases 5 and 7):** SIGTERM to the run-all
orchestrator (it stops all five children gracefully; each exited 0 and
released its port), then SIGTERM to the showcase server. PostgreSQL was not
started or stopped by this rehearsal.

**Final state after the rehearsal:** all application ports
(3100, 3200, 4100–4103) released and confirmed unresponsive; no node
processes remain; PostgreSQL remains **not running** — exactly as found at
pre-flight (F-R1), not a state this rehearsal created or could repair under
the freeze.

## 10. Known issues and unresolved blockers

- **F-R1 (environment, the only rehearsal finding):** the sandbox was reset
  after the previous handover; PostgreSQL — intentionally left running on
  :5433 at handover — was absent, including its data directory
  `/tmp/pgdata-nexus`. Consequences for this rehearsal only: the PG database
  state could not be inspected, the PG-bound regression suites could not be
  re-run, and the demonstration ran on the documented default SQLite demo
  binding. The application's PostgreSQL behavior itself is PREVIOUSLY
  VERIFIED (214/214; `competition/final-evidence-package.md` §6, §10).
  Restoring the PG topology requires re-initializing the cluster, applying
  migrations, and seeding — all prohibited by this task's freeze and **not
  attempted**. This is the third recorded occurrence of this sandbox reset
  pattern (after V5 and the Final Security Cleanup).
- **Pre-existing documented items (unchanged, not rehearsal findings):**
  vendor integrations simulated; KMS/HSM, Docker, npm audit, external
  immutable anchor storage, PgBouncer NOT VERIFIED; OIDC payload storage
  Accepted Risk; F-15 Addressed; the bare-`next start` instrumentation
  finding (production must start via `server.mjs`); demo switcher still
  present in the codebase (structurally excluded from the production build,
  unreachable under strict profiles) and recorded as must-be-deleted for a
  real production fork.
- No application defect was found by the rehearsal. The three initial probe
  failures (§4) and one (§5, step 13) were defects of the rehearsal's own
  check scripts and are documented as such.

## 11. Final competition readiness assessment

**READY WITH DOCUMENTED LIMITATIONS.**

From the state actually found in this environment, the complete competition
demonstration — showcase, core topology, federated OIDC sign-in across three
independent clients, central consent grant/revocation with live propagation,
centralized Tier 2 entitlements, audit-chain verification, session revocation
with denied access, and the operations dashboard — started cleanly, ran end
to end (17/17 judge steps), degraded honestly when the topology was stopped,
and shut down cleanly. The showcase's own suites re-ran green (23/23, 9/9).
The limitations are: (a) this rehearsal executed on the SQLite demo binding
because the sandbox reset had removed PostgreSQL (F-R1) — the PostgreSQL
binding's evidence stands as previously verified, not re-verified here; and
(b) the standing NOT VERIFIED list (§10), which is unchanged and disclosed in
the product itself.

**Production readiness remains NOT PRODUCTION READY.** Nothing in this
rehearsal changes that assessment: vendor integrations are still simulated,
KMS/HSM and Docker are still unverified, and no dependency vulnerability scan
has ever been executable in this sandbox.

## 12. Confirmation of the freeze

**No application source code was modified.** Verified by a filesystem sweep
for files changed during the rehearsal window (excluding `node_modules/` and
`.next/` build directories): the **only** changed files are
`prisma/dev.db` and its SQLite WAL companions (`dev.db-wal`, `dev.db-shm`) —
the running system's own database, changed solely by the documented demo
operations of Phase 4. Database state comparison (read-only, before → after)
confirms append-only demonstration use, not a reset or modification of seeded
data: users 13 → 14 (exactly the one rehearsal account registered through the
documented OTP flow; all 13 seeded accounts intact), sessions 15 → 20,
audit rows 17 → 50 with `seq` monotonic (chain verified CHAIN INTACT in-app
during the rehearsal), consent records 30 → 33 and history 30 → 33 (the new
account's records plus the grant/revoke/re-grant scenario), OIDC payloads
0 → 21 (durable provider state written by the real federation flows). No
seed, migration, key rotation, anchor regeneration, dependency change,
formatter, or code fix was executed. No process that existed before the
rehearsal was killed (none existed); only processes started by the rehearsal
were stopped. This report contains no session tokens, OTP codes, private
keys, secrets, or personal data beyond what the published evidence package
itself contains.
