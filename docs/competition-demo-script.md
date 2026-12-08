# NEXUS-ID — Competition Demo Script (validated 2026-12-08)

Presenter walkthrough for the evaluation panel. Every step below was executed and verified on 2026-12-08 — in a real browser (Playwright, 3/3 tests) and at API level (34/34 checks) against the production build. This script complements the narrative script in `docs/demo-script.md` with the exact validated flow and the talking points that match what the system actually does.

> **V2 update (2026-12-08, Prototype V2):** the flow below remains valid with one addition — admin steps (Account & Tiers, Sync processing/replay, Audit) now start by signing in as the seeded ADMIN (**Nadia Prameswari**) via the *demo account switcher* on the Authentication page, which issues a real server session (V2 removed the self-asserted role header, F-01). The journey was re-validated end to end after the upgrade: Playwright **4/4**, Vitest **80/80** — see `docs/testing.md` and `competition/v2-addendum.md`. Two new talking points: the session panel on `/auth` (live expiry, enforced server-side) and the hash-chain integrity card on `/audit` (tamper-evident log). Seed is now 13 users (the added account is the ADMIN).

## Before you start

> **The demo is a development-profile activity** (Final Security
> Cleanup, ADR-0016). The demo account switcher and on-screen demo
> codes exist only in the standard build under a non-strict profile
> (`APP_ENV=development`, `NEXUS_DEMO_MODE=true`). A production build
> (`npm run build:production`) does not contain the switcher or the
> demo sign-in routes at all — if the switcher is missing, you are
> looking at a production artifact or a strict profile, and that is
> the security boundary working as designed. Use the standard build
> (`npm run build`) or `npm run dev` below for the competition demo.

```bash
npm install
npm run db:setup   # pristine seed: 12 users, mixed tiers, one DLQ event
npm run dev        # http://localhost:3000  (or: npm run build && npm run start)
```

Point out the frame first: the **DEMO ENVIRONMENT** badge, and the shell footer — *"Vendor integrations are simulated in this demo."* Everything the panel is about to see runs on a real database and real server-side logic; only the external vendors are simulated, and each one is labeled where it appears.

## The journey (16 steps)

**Identity & registration**
1. **Overview (`/`)** — every figure is computed from the database. Change data anywhere and these numbers move; nothing is hardcoded.
2. **Authentication (`/auth`) → Continue as Guest** — a Tier 0 identity with a pseudonymous device ID. No personal data collected.
3. **Sign in with WhatsApp** — request an OTP. Note the amber banner: *DEMO ONLY — Mekari Qontak is not connected*; the code is shown because no real provider exists here. Codes are stored only as hashes.
4. **Enter a wrong code first** — rejected with a clear error (401). Then enter the demo code → **Tier 1**. Use the sequence panel on the right: WhatsApp provider → backend verification → Firebase **Custom Token** → `signInWithCustomToken()` → Firebase **ID Token** → application session. Custom Token ≠ ID Token; Firebase itself is an adapter stub here and says so ("Firebase status: NOT SET").

**Consent**
5. **Consent Hub (`/consent`)** — three independent purposes: SSO Authentication (essential), Profile Linking, Marketing Communication (both optional). Enable all three and **Save Changes**: central record versions bump, history rows are appended, sync events are emitted.
6. Select your new user in the dropdown if it isn't already — the hub defaults to the signed-in session user.

**Tier 2 via server-side verification**
7. **Account & Tiers (`/accounts`)** — the admin table shows masked phone/email for every account. Open your user.
8. **Link CBN account** with `CBN-12345678` (even final digit) — the *server* runs the simulated CBN subscription check; on success the account derives **Tier 2** and gains DramaHits VIP, PasarGames benefits, cross-platform SSO, and Speed Boost +50 Mbps.
9. **Failure case:** link `CBN-12345671` (odd final digit) on another account — server reports no active subscription; the account stays Tier 1. The browser can never declare Tier 2: try sending `verifiedByServer` in a request body and the API rejects it (422).
10. **Eligibility control:** as admin, set the CBN relationship to **SUSPENDED** — Tier 2 entitlements disappear immediately because tier is derived, not stored.

**Revocation & synchronization**
11. Back in the **Consent Hub**, click **Revoke** on Marketing Communication. The central record becomes REVOKED; watch the session-claims badge turn **STALE** — the session still *claims* GRANTED, but the central registry wins, and marketing processing is blocked.
12. **Synchronization (`/sync`)** — the revocation events are in the queue. **Process pending events** → PROCESSED; downstream mirrors update.
13. **Simulate an outage** on DramaHits, process the queue twice: events return to PENDING with growing backoff (~2 s, then ~4 s). Process a third time → the event lands in the **Dead-Letter Queue** with its failure reason.
14. **Restore the service**, inspect the DLQ event, and **Replay** it (admin action) → PROCESSED. Mention idempotency: delivering the same event twice changes nothing the second time.
15. **Scenario D** panel: with consent unverifiable, marketing fails *closed* while transactions continue under their own integrity controls — payments never fail open.

**Proof**
16. **Audit Logs (`/audit`)** — filter by your user: account creation, OTP verification, consent updates and revocation, CBN linking, tier transition, sync failures, DLQ, and replay — the whole journey, with no OTP codes or raw personal data in any row. Finish on **Architecture (`/architecture`)** for the diagrams and the plainly-worded *Simulated vs genuinely integrated* panel.

**Consumer & ecosystem (V3)**
17. **My NEXUS-ID (`/my`)** — sign in as the registered user and open the consumer portal: it serves only their own account (session-scoped `/api/me/*`, no userId parameter). Show Security & Sessions and revoke a session.
18. **Self-service CBN linking (`/my/accounts`)** — link an even-digit CBN ID as the customer; the server verifies it through the simulator and Tier 2 unlocks without any admin. Trying Dewi's `CBN-88001234` first shows duplicate-linking prevention.
19. **Ecosystem (`/ecosystem`)** — one identity bar, three services: diCBN ACTIVE + Speed Boost, DramaHits VIP + watchlist, PasarGames.id Game UID + Game Pass — all derived from the same central state at read time.
20. **The downgrade** — as ADMIN, suspend the CBN relationship on `/accounts`; back as the customer, refresh `/ecosystem`: VIP, Game Pass, and Speed Boost are gone and the portal reads Tier 1. One central change; no per-service state existed to update.

## If the panel asks "what is real here?"

Real: tier/entitlement derivation, the consent registry with versioning and immutable history, the OTP lifecycle (hashing, expiry, rate limits), the outbox with idempotency/backoff/DLQ/replay, policy gating, masking, validation, and the audit trail — all running against the seeded database.
Simulated, and labeled as such in the UI: WhatsApp delivery (Mekari Qontak), Firebase token exchange, the CBN subscription check (deterministic demo rule), email magic links, and downstream service delivery (mirror state with outage toggles).
