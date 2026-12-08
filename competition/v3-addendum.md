# NEXUS-ID V3 Addendum — Consumer Portal & Ecosystem Experience

*Companion to the V2 addendum. V3 is an application build only; the pitch decks are unchanged.*

## What V3 adds

**My NEXUS-ID consumer portal** (`/my`, light consumer shell, distinct from the admin console):

| Page | What it does |
|---|---|
| Overview | Profile summary, derived tier, linked providers, entitlements, own recent activity and security notifications from real audit/session records |
| My Profile | Display-name editing (strict allowlist — role/tier/verification can never be submitted); masked verified contacts; CBN identity; account status |
| Connected Accounts | WhatsApp / Email / CBN ID link & unlink through the real OTP, magic-link, and CBN verification flows; duplicates across accounts rejected; last-sign-in-method and guest invariants enforced |
| Privacy & Consent | The same central consent registry the admin Consent Hub shows — three purposes, plain-language consequences, version + full hash-chained history, revocation with confirmation |
| Security & Sessions | Own sessions with device summary (user agent), expiry countdown, revoke one / revoke all others |
| Membership & Benefits | Tier 0/1/2 explainer with the user's derived tier highlighted and next-tier requirements computed from their actual state |

**DIGDAYA Ecosystem page** (`/ecosystem`): diCBN, DramaHits, and PasarGames.id panels under a pinned identity-continuity bar — one session, one identity, SIMULATED SERVICE labels throughout. DramaHits shows the entitlement-gated watchlist and VIP state; PasarGames.id shows the derived game UID, Game Pass eligibility, and a clearly labeled simulated purchase history.

## The consistency story (the V3 proof point)

Entitlements are **derived centrally at read time** (`deriveTier` / `deriveEntitlements` via `buildEcosystemView`); there is no per-service membership state anywhere. The end-to-end scenario is covered by integration and Playwright tests: guest → OTP → Tier 1 → link CBN (server-verified ACTIVE via the simulator) → Tier 2 appears in the portal, diCBN, DramaHits (VIP), and PasarGames.id → admin sets the relationship SUSPENDED → **every view drops to Tier 1 on the next read**, with no per-service writes. Screenshots: `docs/screenshots-v3/07-ecosystem-tier2.png` vs `08-ecosystem-suspended.png`.

## Security posture

All V2 invariants preserved (opaque session tokens, HttpOnly cookies, DB-backed actor resolution, default-deny authorization, consent ownership, session expiry, hash-chained audit). The new `/api/me/*` APIs (10 routes) take no userId parameter — scoping is by construction. Tests prove a consumer cannot read or modify another account's portal data and cannot reach admin pages or APIs.

V3 testing also found and fixed a real V2-era defect: concurrent audit appends could claim the same chain sequence and leave a gap. Both chains' `seq` is now unique with retry-on-conflict appends (ADR-0009).

## Validation (2026-12-08, fresh seed)

| Check | V2 | V3 |
|---|---|---|
| Vitest | 80/80 (9 files) | **97/97 (10 files)** |
| Playwright | 4/4 | **10/10** |
| Typecheck / ESLint | clean | clean |
| Production build | 8 pages, 29 API routes | **15 pages, 39 API routes** |

## Honest boundaries

The ecosystem panels are in-prototype renderings of the three services, not the real diCBN / DramaHits / PasarGames.id products, and there is no real cross-domain SSO protocol (no OIDC/SAML) — continuity is the shared NEXUS-ID session inside one application. Vendor integrations (WhatsApp OTP, email magic link, CBN verification, downstream delivery) remain simulated; PasarGames purchase history is simulated and labeled; the DramaHits watchlist is seeded demo content. F-07, F-09, F-10 remain open. **NEXUS-ID V3 is a competition prototype and is not production-ready.**
