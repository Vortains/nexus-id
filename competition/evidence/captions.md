# Evidence Screenshots — Captions

**Provenance.** All seven screenshots in this directory were captured on **2026-12-08**
for this competition package, from the real running application: the production build
(`npm run start`, port 3200) backed by the freshly seeded demo database
(`npm run db:setup` — 12 users), driven with the Playwright Chromium browser at a
1440×900 viewport. They are unedited captures of the actual UI; no screenshot was
staged, mocked, or composited. Page views are read-only — after capture, the database
was verified to still hold the exact pristine seed counts (User 12, ConsentRecord 27,
SyncEvent 7, AuditLog 12, …).

Earlier captures from the final audit run remain in `docs/screenshots/`. They show the
same pages against a **mid-scenario** database (14 accounts, 44 audit rows, 30.4% sync
success), because they were taken while the audit scenarios were executing; the audit
document discloses this. This package uses fresh captures so that every number visible
in the screenshots matches the pristine demo seed a presenter starts from.

---

## 01 — Overview Dashboard — `01-overview-dashboard.png`

- **What is visible:** The Identity Overview page: stat cards for total registered
  accounts (12), guest accounts (3), Tier 1 accounts (6), Tier 2 CBN subscribers (3),
  verified WhatsApp providers (8), active consent records (19), revoked consent
  records (2), sync success rate (57.1%), failed sync events (2) and pending sync
  events (1); account-distribution bars; a synchronization-health panel showing the
  four downstream mirrors as AVAILABLE / IN_SYNC; and the system activity timeline.
  The sidebar carries the DEMO ENVIRONMENT badge and the footer *"Vendor integrations
  are simulated in this demo."*
- **Requirement demonstrated:** Dashboard statistics are **computed from the shared
  NEXUS-ID database, never hardcoded** — every figure on the page comes from
  `/api/dashboard` over the seeded data, and the same figures were returned by the
  API during this capture session.
- **Simulated or genuine:** The statistics, distribution, and timeline are **genuinely
  integrated** (real queries over the real database). The four "downstream services"
  in the health panel are **simulated** — they are mirror rows inside the same
  database, not the real DramaHits, PasarGames.id, or diCBN systems.

## 02 — Authentication Portal — `02-authentication-portal.png`

- **What is visible:** Four sign-in paths into one identity — Continue as Guest
  (Tier 0), Sign in with WhatsApp (Tier 1, "Simulated OTP via Mekari Qontak (not
  connected)"), Sign in with Email (Tier 1, "Simulated magic link"), Continue with
  CBN ID (Tier 2, "Requires a server-verified active subscription"). An amber banner
  states *"DEMO ONLY: Mekari Qontak is not connected…"* above the WhatsApp phone
  form. On the right, the six-step authentication sequence panel (WhatsApp OTP
  provider → NEXUS-ID backend verification → Firebase Admin SDK custom token →
  `signInWithCustomToken()` → Firebase ID token → application session), and the
  footer *"Firebase status: NOT SET — not configured in this environment."*
- **Requirement demonstrated:** Multiple authentication methods converging on one
  identity; the Custom Token vs ID Token separation made explicit in the product;
  simulated vendor integrations labeled where they appear, not hidden.
- **Simulated or genuine:** WhatsApp OTP **delivery is simulated** (mock provider;
  Mekari Qontak is not connected), email sign-in is a **simulated** magic link, and
  Firebase is **not integrated** (adapter stub that refuses when unconfigured).
  **Genuine:** the OTP lifecycle behind the form (hash-only storage, expiry, attempt
  and rate limits, timing-safe comparison) and the real session rows each path
  creates in the database.

## 03 — Consent Hub — `03-consent-hub.png`

- **What is visible:** The Granular Consent Hub for a Tier 2 user, with three
  independent purpose cards — SSO Authentication (ESSENTIAL), Profile Linking
  (OPTIONAL), Marketing Communication (OPTIONAL) — each showing status GRANTED,
  record version (v2), a toggle, a Revoke button, a consent-history link, and the
  last transition (`NOT_SET → GRANTED · v2 · by USER`). The header shows the
  session-claims badge "IN SYNC", and a demonstration-scenario panel below walks
  through the marketing-revocation flow.
- **Requirement demonstrated:** Granular, per-purpose consent held in **one central
  registry** — versioned records, append-only history, an explicit revocation
  operation, and session claims treated as snapshots that can go stale (ADR-0005).
- **Simulated or genuine:** **Genuinely integrated.** The consent registry,
  versioning, history, revocation endpoint, and the outbox events each change emits
  all run for real inside the application. No external vendor is involved in this
  view. (Known gap, documented as finding F-02: in this demo build the consent
  endpoints do not yet check caller ownership — see `docs/security-review.md`.)

## 04 — Account and Tier Management — `04-account-tier-management.png`

- **What is visible:** The three tier explanation cards (Tier 0 Guest, Tier 1 Public
  Account, Tier 2 CBN Fiber Customer) and the user-management table: user ID, display
  name, **server-masked** phone (`+62 ****-****-*667`) and email (`pu***@example.id`),
  identity status (VERIFIED), derived tier badge, CBN customer status with a
  "server-verified" note, and per-purpose consent summary. One row shows a SUSPENDED
  CBN relationship with the account at Tier 1 despite being server-verified — tier
  follows the relationship state.
- **Requirement demonstrated:** The three-tier model with **identity status,
  customer relationship, and service entitlements kept as separate concepts**; Tier 2
  exists only when a server-verified CBN relationship is ACTIVE; **PII masking in
  admin surfaces** is applied server-side before data reaches the browser.
- **Simulated or genuine:** Tier derivation and masking are **genuinely integrated**
  (pure domain logic, unit-tested, executed server-side on every request). The CBN
  subscription check behind the "server-verified" note is **simulated** — a
  deterministic server-side rule in `src/domain/cbn.ts`, not a call to the real
  diCBN core system.

## 05 — Sync Engine and Retry/DLQ — `05-sync-engine-retry-dlq.png`

- **What is visible:** The Anti-Desync Control Center: SSOT health HEALTHY, success
  rate 57.1%, 1 pending event, 4 processed events, 1 failed / 1 DLQ event, 10 total
  retry attempts; the four downstream services with "Simulate outage" toggles; and
  the scenario runner — Scenario A (normal synchronization), B (temporary failure,
  ~2.3 s then ~4.3 s backoff), C (permanent failure → DLQ after 3 attempts), and D
  (consent unavailable → marketing fails closed, transactions never fail open).
- **Requirement demonstrated:** Outbox-based synchronization with **idempotency
  keys, exponential backoff, a dead-letter queue with admin replay**, and
  fail-closed consent handling — operated against the real event queue (ADR-0004).
- **Simulated or genuine:** The outbox processor, duplicate detection, backoff
  schedule, DLQ transfer, and policy-gated replay are **genuinely integrated** and
  were executed end-to-end in the audit (`docs/anti-desync-test.md`). The downstream
  services are **simulated** mirrors in the same database, and outages are toggles —
  no real network delivery to DramaHits, PasarGames.id, or diCBN takes place.

## 06 — Audit Log — `06-audit-log.png`

- **What is visible:** The Audit Logs page with filters for event type, user,
  status, and date, listing the 12 seeded records: SESSION_REVALIDATED,
  SYNC_EVENT_PROCESSED, CONSENT_REVOKED, ADMIN_ACTION, AUTH_OTP_FAILED (*"Invalid
  OTP attempt rejected (no code logged)"*), TIER_TRANSITION, ACCOUNT_LINKED,
  CONSENT_UPDATED, ACCOUNT_CREATED. No row contains an OTP code, a token, or a raw
  phone number or email.
- **Requirement demonstrated:** A complete audit trail across authentication,
  consent, tier, synchronization, and administrative events, written with **data
  minimization** — details carry event facts, never credentials or raw PII.
- **Simulated or genuine:** **Genuinely integrated** — rows are written by the real
  code paths and were verified by scanning a full journey's audit export in the
  final audit. Honest caveat (finding F-06): integrity is **convention-only** in
  this build — the table is mutable and has no hash chain, so tamper-evidence is a
  documented production gap, not a property this screenshot proves.

## 07 — Architecture View — `07-architecture-view.png`

- **What is visible:** The in-product Architecture page rendering its Mermaid
  diagrams. The high-level flowchart shows User → NEXUS-ID Portal (Next.js) →
  API Routes (Zod validated) → Domain Layer → SQLite via Prisma (SSOT) → Sync
  Outbox → the four downstream mirrors, with side branches labeled *"WhatsApp OTP
  Provider — SIMULATED Mekari Qontak"*, *"Firebase Auth Adapter — not configured"*,
  and *"CBN Subscription Check — SIMULATED server-side"*. Below it, the
  authentication sequence diagram begins.
- **Requirement demonstrated:** Architectural transparency — the running product
  itself explains the modular-monolith design and **explicitly identifies the
  simulated integrations** in its own diagrams (ADR-0001…0006 are linked from this
  page's documentation).
- **Simulated or genuine:** The page and diagrams are **genuinely integrated**
  (rendered by the app from its own Mermaid definitions); the labels accurately
  reflect implementation status — the domain layer, database, and outbox are real,
  while the three vendor branches are simulated exactly as labeled.
