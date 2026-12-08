# NEXUS-ID — Jury Q&A

> **SUPERSEDED — 2026-12-08.** This document answers from the V1 audit
> (60/60 tests, F-01/F-02/F-03/F-05/F-06 open) and is preserved here only as a
> historical record. The current evidence document is
> [`final-evidence-package.md`](final-evidence-package.md) — use that for the
> competition. Do not quote figures from below this notice.

Concise, technically accurate answers, prepared from the audited implementation
(`docs/final-technical-audit.md`, `docs/security-review.md`). Known limitations are
stated, not hidden — including in the answers where they reflect well on us least.

---

### Why does NEXUS-ID need to exist?

DramaHits, PasarGames.id, and diCBN each need to know who a user is, what they have
consented to, and what they are entitled to. Without a shared identity layer, each
service keeps its own accounts, its own consent state, and its own view of the
customer — so a user registers three times, revokes marketing consent in one place
and keeps receiving it from another, and a CBN fiber customer cannot be recognized
for the benefits their subscription should unlock across the ecosystem. NEXUS-ID is
the one system that owns identity, consent, account linking, and entitlements for
all three, so each of those facts is decided once, in one place, and propagated
everywhere.

### Why use a centralized identity source?

Because the failure mode of the alternative is desynchronization. If consent, tier,
and entitlements are decided independently per service, the services *will*
disagree — after a partial outage, a missed update, or a stale token — and there is
no way to say which copy is right. With a single source of truth, every other view
is a mirror that can be checked, replayed, and repaired against the center: the
Overview dashboard computes its numbers from the one database, consent decisions
read the one registry, and the outbox guarantees downstream mirrors converge to
the center's state. Centralization is what makes "the user's current consent" a
question with exactly one answer.

### How is consent revocation enforced?

Revocation is a first-class backend operation, not a UI toggle. `POST
/api/consent/revoke` runs the consent state machine: the central `ConsentRecord`
moves to REVOKED with a version bump, an append-only `ConsentHistory` row records
the transition, and outbox sync events are emitted to every downstream target.
Enforcement does not trust tokens: a session's claims are only a snapshot, the
system detects when a snapshot is stale, and processing-time checks — in
particular marketing — read the **central registry** and fail closed if consent is
not GRANTED there. We executed exactly this in the audit: after revocation, the
session snapshot still said GRANTED, was flagged stale, and marketing processing
returned `DISABLED_FAIL_CLOSED` (see `docs/consent-revocation-test.md`). One honest
gap: in the demo build the revocation endpoint does not yet authenticate the
caller (finding F-02, below) — the *pipeline* is verified; endpoint authorization
is production work.

### How does the system prevent synchronization duplication?

Two layers, both verified live. At **emission**, every sync event gets an
idempotency key — `sha256(type:user:target:purpose:version)` — stored under a
unique database constraint; emitting the same change twice produces one event. At
**processing**, the decision function (`decideProcessing`) checks the event's
status and key: an already-processed event returns `DUPLICATE` and is not
re-applied — in the audit, a second delivery left attempts unchanged and state
untouched. This is what makes retries and DLQ replays safe: they can be attempted
freely because applying an event twice is a no-op by construction.

### What happens when downstream services fail?

The change is never lost and never blocks the user. The event stays in the outbox
and is retried with exponential backoff (attempt 1 retries after ~2 s, attempt 2
after ~4 s — demo-scaled; production would use minutes). After 3 failed attempts
the event moves to the **dead-letter queue** with its failure reason preserved,
where an admin can inspect it and, once the service is restored, **replay** it —
replay is policy-gated and was verified to return 403 without an admin role. One
service's outage does not block others: events for healthy targets keep
processing. And while consent state cannot be verified, marketing processing
fails **closed**, while transaction flows continue under their own integrity
controls, which never fail open.

### How is Tier 2 eligibility verified?

Entirely server-side, and tier is **derived, never assigned**. Tier 2 requires
three facts simultaneously: a registered identity, a CBN fiber customer
relationship in ACTIVE state, and the relationship's `verifiedByServer` flag set.
That flag can only be set by the server-side subscription check inside an
admin-gated route — the client cannot supply it: a request body containing
`verifiedByServer` is rejected with 422 by the strict validation schema. An
inactive subscription leaves the account at Tier 1, and if a relationship is later
SUSPENDED, entitlements are recomputed and Tier 2 benefits disappear immediately.
In the demo, the subscription check itself is a clearly labeled simulation (a
deterministic rule standing in for the diCBN core API); the verification
*architecture* around it is the real thing.

### What is the difference between the demo and production?

Everything inside NEXUS-ID's boundary is real in both: the domain rules, consent
registry, outbox pipeline, policy, masking, validation, and audit trail run as
genuine code against a genuine database. The difference is everything outside the
boundary. In the demo, WhatsApp delivery is a mock provider (Mekari Qontak is not
connected), Firebase is an adapter stub that refuses when unconfigured, the CBN
subscription check is a deterministic rule, downstream services are database
mirrors with outage toggles, the actor's role is asserted by a demo header, and
the database is a local SQLite file. Production replaces each of those with the
real system behind the same seams — real provider credentials and webhooks,
Firebase Admin SDK token exchange and verification, the diCBN core API, real
consumer endpoints, authenticated sessions, and PostgreSQL — plus the security
closures listed in the next two answers.

### Why is the prototype not production-ready?

We state this ourselves, in writing, in `docs/implementation-limitations.md`:

1. **Vendor integrations are simulated** — no real WhatsApp, Firebase, or CBN
   system has ever been called.
2. **Actor identity is not authenticated (F-01, High):** the demo takes the
   caller's role from an `x-nexus-role` header that anyone can set.
3. **Authorization gaps at the endpoints (F-02/F-03/F-04):** consent mutations
   lack ownership checks, admin read endpoints are unauthenticated, and
   session-revocation ownership is asserted rather than verified.
4. **Session expiry is not enforced (F-05):** `expiresAt` is written but never
   checked; sessions end only by explicit revocation.
5. **Audit integrity is convention-only (F-06):** the audit and consent-history
   tables are mutable, with no hash chain or append-only enforcement.
6. Platform gaps: no security headers, no rate limiting beyond the OTP endpoints,
   demo-scaled backoff, and an untested SQLite→PostgreSQL port.

The internal logic is verified — 60/60 unit and integration tests, 3/3 browser
tests on consecutive runs, 34/34 live scenario checks — but verified *logic* on
top of simulated *identity assurance* is a prototype, not a production system.

### How would the team close F-01, F-02, F-03, F-05, and F-06?

In the priority order given in `docs/security-review.md`:

- **F-01 (High — header-asserted actor role):** introduce real authenticated
  sessions — in the production design, the Firebase ID token verified server-side
  with revocation checking (`verifyIdToken(..., true)`, already the documented
  adapter sequence) — resolve the actor's role from that verified session, and
  **delete the header code path entirely**. This is the keystone fix: F-02, F-03,
  and F-04 all need an authenticated actor to check against.
- **F-02 (Medium — consent endpoints without ownership checks):** bind every
  consent read/mutation to the authenticated actor — the account owner for their
  own consent, or an admin — enforcing object-level authorization (OWASP API #1,
  BOLA) on `POST /api/consent` and `POST /api/consent/revoke`.
- **F-03 (Medium — unauthenticated admin read endpoints):** enforce the already
  defined `VIEW_ADMIN_DATA` policy action on `GET /api/accounts`,
  `/api/accounts/[id]`, `/api/audit`, and `/api/sync`, so reads are gated exactly
  like the mutations already are.
- **F-05 (Medium — session expiry never enforced):** check `expiresAt` on every
  session use, transition stale sessions to the (already defined) `EXPIRED`
  status, audit the expiry, and pair it with the revocation check so revoked or
  expired sessions fail everywhere, not only at revalidation.
- **F-06 (Medium — audit/consent-history integrity by convention):** move
  `AuditLog` and `ConsentHistory` to append-only storage or add hash chaining
  (each row carrying a hash of its predecessor), and record the authenticated
  actor identity on every row instead of a free-string actor — making history
  tamper-evident rather than tamper-trusting.

None of these require redesigning the domain layer: the policy function, consent
registry, and audit call sites already exist — the closures attach authentication
and integrity guarantees to seams the prototype deliberately kept.
