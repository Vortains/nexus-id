# ADR-0009: Consumer portal ("My NEXUS-ID") and the ecosystem experience

## Status

Accepted (V3, 2026-12-08).

## Context

V1/V2 built only the administrator console. The competition demo also
needs the two experiences the console administers:

1. The **consumer-facing** experience — a signed-in person managing their
   own profile, linked identities, consent, sessions, and membership.
2. The **ecosystem-facing** experience — diCBN, DramaHits, and
   PasarGames.id each "recognizing" the same person, so the value of a
   central identity can be shown rather than described.

The risk to avoid is the classic prototype shortcut: storing a separate
membership/VIP flag per service. That would contradict the product thesis
(one identity, one consent registry, derived entitlements) and would
desynchronize the moment an eligibility change happens — precisely the
failure mode NEXUS-ID exists to prevent.

## Decision

### Three zones, one design system, one session

- The app now has three zones on the existing navy/white design system:
  the **admin console** (dark sidebar, unchanged), the **consumer portal**
  under `/my/*` (light top-bar chrome), and the **ecosystem** page under
  `/ecosystem`. The root `Shell` component branches on the pathname and
  renders `ConsumerShell` for the two consumer zones; all zones share the
  same `DemoProvider`, the same HttpOnly session cookie, and the same
  server-side actor resolution (ADR-0007). There is no second auth system.

### Consumer APIs are session-scoped (`/api/me/*`)

- New routes under `src/app/api/me/` (overview, profile, sessions,
  link/whatsapp, link/email, link/cbn, unlink, ecosystem) resolve the
  actor with `requireActor` and scope **every** query to `actor.userId`.
  There is deliberately **no userId parameter** on any of them, so a
  consumer cannot address another account at all — the class of bug
  behind F-02 is unrepresentable on this surface, not just checked.
- Profile mutation is a strict Zod allowlist (`displayName` only). Tier,
  role, verification flags, and CBN status are server-owned; submitting
  them is a 422. Tier is never assigned anywhere in the UI: the
  Membership page renders the server-derived tier and the requirements
  computed from the account's actual state (`nextTierRequirements`).
- Session management is per-session: consumers list their own sessions
  (with device summary and expiry), revoke one, or revoke all others.
  A session id belonging to another account returns 404, so ids cannot
  be probed across accounts.

### Linking is one implementation with two authorized callers

- The CBN link + server-side verification logic was extracted from the
  admin route into `performCbnLink` (`src/server/services.ts`). The admin
  route keeps its ADMIN gate; the consumer route (`/api/me/link/cbn`)
  targets only the actor's own account. Both run the identical simulated
  verification, duplicate check, fail-closed simulator behavior, audit,
  and entitlement sync — behavior cannot drift between consoles.
- WhatsApp/email linking reuse the existing OTP and simulated magic-link
  machinery. Duplicate prevention uses the existing
  `@@unique([type, externalId])` on `IdentityProvider`: an identity
  already linked to a different account is rejected (409); accounts are
  never silently merged or taken over.
- Unlink invariants: the guest device identity cannot be unlinked; the
  last remaining sign-in method cannot be unlinked; unlinking CBN_ID
  also terminates the customer relationship, so Tier 2 cannot survive on
  a dangling ACTIVE relationship.

### Ecosystem views are derived at read time, never stored per service

- `buildEcosystemView` (`src/server/services.ts`) computes the diCBN,
  DramaHits, and PasarGames.id views from the same inputs the admin
  console uses: `deriveTier` / `deriveEntitlements` over the identity
  snapshot and the customer relationship. `GET /api/me/ecosystem`
  returns one payload; the page renders three branded panels from it.
- Consequence (the Phase 3 scenario): when an admin sets the CBN
  relationship to SUSPENDED, the very next read shows Tier 1 in the
  portal, VIP inactive in DramaHits, Game Pass ineligible in
  PasarGames.id, and Speed Boost off in diCBN — with no per-service
  writes, because there is no per-service state to update. Stored
  `ServiceEntitlement` rows are still reconciled by `syncEntitlementRows`
  for the console, but the ecosystem never reads them as truth.

### Schema additions

1. `Session.userAgent` (nullable): captured at issuance from the
   request's User-Agent header, used only to render the device summary
   in Security & Sessions. Display metadata, never an auth input.
2. `WatchlistItem` (`userId`, `title`, `service`, `createdAt`): the
   DramaHits watchlist is **user content**, not membership state, so it
   gets a minimal content table in the existing schema style. Access to
   it is still gated at read time by the derived `WATCHLIST`
   entitlement: a Tier 0 read returns no items. PasarGames purchase
   history needed no table — it is explicitly simulated display data,
   generated deterministically from the account id and labeled SIMULATED
   wherever shown.
3. `AuditLog.seq` and `ConsentHistory.seq` are now `@unique` — a fix
   for a real defect the V3 E2E suite exposed (present since V2, but
   only triggered under the portal's parallel request pattern): two
   appends racing (a page POST and the shell's session-revalidation
   write) could both read the same chain head and insert the same
   `seq`, leaving a gap that chain verification correctly reported.
   With the unique constraint, the losing append gets a P2002 and
   `audit()` / the consent-history append retry against the new head.
   A Vitest regression test appends 12 rows concurrently and requires
   a valid chain with 12 distinct seqs.

### SQLite runtime tuning (no schema change)

`src/server/db.ts` now applies `PRAGMA journal_mode = WAL` and
`PRAGMA busy_timeout = 30000` once per process (best-effort). Under
the portal's concurrent read/write mix, SQLite's default rollback
journal made queued operations time out (Prisma P1008 — observed as a
500 on consent revoke while a queue drain ran). WAL lets readers
proceed during writes; the busy timeout makes writers wait for the
lock instead of failing. This is demo-scale tuning, recorded here
because it changes runtime behaviour; a production deployment would
move to a client-server database.

## Consequences

**Positive**

- The full competition story is now walkable in the product: register →
  link CBN → Tier 2 recognized by three services → suspension →
  downgrade everywhere, all through real state transitions.
- The consumer surface adds no new authorization model: one session, one
  policy layer, plus scoping by construction on `/api/me/*`.
- Cross-service consistency is a property of the read path, so it cannot
  be broken by a missed event or a forgotten per-service update.

**Negative / trade-offs**

- Read-time derivation costs a few extra queries per ecosystem read;
  irrelevant at demo scale, and the outbox/sync machinery remains the
  propagation story for real downstream systems in production.
- The demo account switcher can sign in as any seeded account, which
  makes the portal easy to present but remains a DEMO ONLY mechanism
  (ADR-0007): it must not exist in production.
- Watchlist is create-by-seed only in V3 (no add/remove UI); it exists
  to demonstrate entitlement-gated content, not to be a product feature.
