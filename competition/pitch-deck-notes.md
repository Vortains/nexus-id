# NEXUS-ID — Pitch Deck Speaker Notes

**Companion to `competition/pitch-deck.pptx`** (9 slides, 16:9). Each slide's notes
below are also embedded in the PPTX notes slides. Timing assumes a ~8–10 minute pitch
plus Q&A. Ground rule for the presenter, matching the deck itself: **never claim
production readiness, never present a simulated integration as real, and quote no
business figures** — none exist.

---

## Slide 1 — NEXUS-ID (Title)

**Say (~40 s):** Welcome. NEXUS-ID is a working prototype of a centralized identity
layer for the DIGDAYA NEXUS ecosystem — DramaHits, PasarGames.id, and diCBN. One
sentence to remember: identity, consent, and entitlements are decided once, in one
place, and propagated everywhere. Be upfront from the first slide: this is a
competition prototype, vendor integrations are simulated and labeled as such in the
product, and everything inside NEXUS-ID's own boundary — domain rules, consent
registry, sync pipeline — runs for real and is test-verified.

**Transition → Slide 2:** "First, why does this need to exist at all? Look at the
ecosystem as a user experiences it today."

## Slide 2 — The Problem

**Say (~50 s):** Each of the three services runs its own accounts, its own consent
state, and its own view of the customer. The consequences are everyday ones: a person
registers three times; a marketing revocation given to one service is ignored by
another; and a paying CBN fiber customer is a stranger to DramaHits and
PasarGames.id. We deliberately quote no market statistics here — the problem is
structural and visible inside the ecosystem itself.

**Transition → Slide 3:** "These are symptoms. The next slide is about why they are
guaranteed to keep happening."

## Slide 3 — Root Cause

**Say (~50 s):** Three structural causes. One: identity was copied into every product
instead of being owned centrally, so no copy is authoritative. Two: consent is decided
per service — and even frozen into token claims that keep asserting "GRANTED" until
expiry, after the user has revoked. Three: there is no reliable propagation
mechanism, so drift is silent and there is no repair path. With per-service copies,
disagreement is not an edge case; it is the default outcome.

**Transition → Slide 4:** "So the fix is not another integration between silos. It is
one system that owns these facts."

## Slide 4 — Proposed Solution

**Say (~60 s):** Three pillars. First, one identity with many linked sign-in methods —
guest, WhatsApp, email, CBN ID all attach to the same User. Second, a central consent
registry: consent truth never lives in a token, so revocation takes effect everywhere,
immediately. Third, entitlements are derived, not assigned. Stress the bottom of the
slide: identity status, customer relationship, and service entitlement are three
different facts, and tier is computed from them — which is why suspending a CBN
relationship removes Tier 2 benefits instantly, with no flag for anyone to edit.

**Transition → Slide 5:** "Here is how that is actually built — this is the real
implementation, not a target architecture."

## Slide 5 — System Architecture

**Say (~60 s):** Walk left to right: portal, API routes with strict validation, a
framework-free domain layer, and one database as the single source of truth. State
changes write outbox events in the same path; delivery to downstream mirrors is a
separate, repeatable step with idempotency keys, exponential backoff, and a
dead-letter queue. Then point at the amber tags before being asked: WhatsApp delivery,
Firebase, the CBN check, and the downstream services are simulated — they sit behind
real, typed seams (the `AuthProvider` interface, the server-side CBN check) that
production integrations will attach to.

**Transition → Slide 6:** "Architecture is abstract until you watch one person move
through it. Here is the journey."

## Slide 6 — User Journey

**Say (~60 s):** Narrate one person's story. A guest becomes a verified Tier 1 account
through WhatsApp OTP (delivery simulated, OTP lifecycle real). Linking a CBN ID
triggers a server-side subscription check — only then does Tier 2 exist, with
DramaHits VIP and Speed Boost +50 Mbps. Then the moment that matters most: the user
revokes marketing consent. The session still claims GRANTED, the UI flags it STALE,
and the central registry wins — marketing processing is blocked. The revocation
propagates through the outbox, and the audit log records the whole journey. All four
screenshots are unedited captures of the running prototype.

**Transition → Slide 7:** "A good story is not evidence. Here is what we actually
verified, and — just as important — what we did not."

## Slide 7 — Technical Validation

**Say (~55 s):** Present the numbers plainly, then state their boundary before the jury
asks. 60/60 unit and integration tests, 3/3 Playwright browser tests on two
consecutive runs, 34/34 live API scenario checks, clean typecheck, lint, and
production build. Three behaviors prove the design: consent fails closed against
central truth (`DISABLED_FAIL_CLOSED` while a snapshot still said GRANTED); duplicate
sync delivery is a no-op and replay is admin-gated; Tier 2 cannot be forged from the
client (a submitted `verifiedByServer` is rejected with 422). Then the amber box:
this is automated evidence about NEXUS-ID's own behavior — **no production integration
evidence exists, and we claim none.**

**Transition → Slide 8:** "If the design holds in production, what should the business
expect? Carefully worded — the next slide is hypotheses, not results."

## Slide 8 — Expected Business Impact

**Say (~50 s):** Be disciplined: these are expected outcomes, not measured results. We
claim no revenue, conversion, or retention numbers, because a prototype has no
production traffic. What we can defend is the mechanism behind each hypothesis: one
registration removes repeated sign-up; central consent makes one revocation effective
everywhere; derived entitlements let a CBN subscription be recognized on every
platform; and the sync control center turns silent drift into a visible, repairable
queue. A pilot is where these hypotheses get measured.

**Transition → Slide 9:** "Finally: what stands between this prototype and production?
We will name it ourselves."

## Slide 9 — Implementation Roadmap

**Say (~60 s):** Phase 1 is done and verified. Phase 2 is security hardening with named
findings: F-01 is the keystone — real authenticated sessions replace the demo's
self-asserted `x-nexus-role` header; F-02 adds consent ownership checks, F-03
authenticated admin reads, F-05 enforced session expiry, F-06 a hash-chained
append-only audit log. None of these requires redesigning the domain layer — the
seams already exist. Phase 3 swaps the simulated vendors for the real systems behind
the same adapters, plus PostgreSQL. Phase 4 rolls out in stages, starting with a
pilot that measures the Slide 8 hypotheses. **Closing line:** "Demo-ready today;
production after Phases 2 and 3. We would rather show you the gap than hide it."

---

## Likely jury questions

Condensed from `competition/jury-qa.md` — answer in this spirit: short, factual,
limitations stated before they are discovered.

**Why does NEXUS-ID need to exist?**
Each service currently owns its own accounts, consent state, and customer view — so
users register three times, revocations are honored inconsistently, and a CBN
customer's benefits cannot follow them. NEXUS-ID owns identity, consent, linking, and
entitlements once, for all three.

**Why a centralized identity source?**
Because the alternative's failure mode is desynchronization. With one source of
truth, every other view is a mirror that can be checked, replayed, and repaired
against the center — "the user's current consent" becomes a question with exactly one
answer.

**How is consent revocation enforced?**
Revocation is a first-class backend operation: the central `ConsentRecord` moves to
REVOKED with a version bump, an append-only history row is written, and outbox events
propagate to every downstream. Enforcement never trusts tokens — session claims are
snapshots, staleness is detected, and processing-time checks read the central registry
and fail closed. Verified live: after revocation, marketing returned
`DISABLED_FAIL_CLOSED` while the session snapshot still said GRANTED. Honest gap: in
the demo build the consent endpoints do not yet authenticate the caller (F-02).

**How do you prevent synchronization duplication?**
Two layers, both verified live. At emission, each event's idempotency key
(`sha256(type:user:target:purpose:version)`) sits under a unique constraint. At
processing, an already-processed event returns `DUPLICATE` and is not re-applied —
retries and DLQ replays are safe by construction.

**What happens when downstream services fail?**
The change is never lost and never blocks the user: the event retries with
exponential backoff (demo-scaled ~2 s, then ~4 s), and after 3 attempts moves to the
dead-letter queue with its failure reason, where an admin can replay it after
restoration — replay is policy-gated (403 without admin, verified). One service's
outage does not block others, and marketing fails closed while consent is
unverifiable; transaction controls never fail open.

**How is Tier 2 eligibility verified?**
Entirely server-side, and tier is derived, never assigned. Tier 2 requires a
registered identity + an ACTIVE CBN_FIBER relationship + `verifiedByServer`, a flag
only the server-side subscription check inside an admin-gated route can set. A client
submitting the flag is rejected (422); an inactive subscription stays Tier 1; a
SUSPENDED relationship loses Tier 2 entitlements immediately. In the demo the check
itself is a labeled simulation (deterministic rule standing in for the diCBN core
API); the verification architecture around it is real.

**What is the difference between the demo and production?**
Everything inside NEXUS-ID's boundary is real in both — domain rules, consent
registry, outbox, policy, masking, audit. The difference is outside the boundary: in
the demo, WhatsApp delivery is a mock provider (Mekari Qontak not connected), Firebase
is an adapter stub that refuses when unconfigured, the CBN check is a deterministic
rule, downstreams are database mirrors, the actor role is a demo header, and the
database is SQLite. Production replaces each behind the same seams, plus PostgreSQL.

**Why is the prototype not production-ready?**
We say so ourselves, in writing: (1) vendor integrations are simulated; (2) F-01 —
actor identity is not authenticated (self-asserted role header, High); (3) F-02/F-03/
F-04 — endpoint authorization gaps; (4) F-05 — session expiry written but never
enforced; (5) F-06 — audit integrity is convention-only (mutable tables, no hash
chain); (6) platform gaps — no security headers, no rate limiting beyond OTP,
demo-scaled backoff, untested PostgreSQL port. Verified logic on top of simulated
identity assurance is a prototype, not a production system.

**How would you close F-01, F-02, F-03, F-05, and F-06?**
In the security review's priority order. **F-01:** real authenticated sessions
(Firebase ID token verified server-side with revocation checking, per the documented
adapter sequence), role resolved from the verified session, header path deleted —
the keystone that F-02/F-03/F-04 depend on. **F-02:** bind consent reads/mutations to
the authenticated owner or an admin (object-level authorization, OWASP API #1).
**F-03:** enforce the already-defined `VIEW_ADMIN_DATA` policy action on the admin
read endpoints. **F-05:** check `expiresAt` on every session use, transition stale
sessions to the already-defined `EXPIRED` status, and audit it. **F-06:** append-only
storage or hash chaining for `AuditLog`/`ConsentHistory`, with the authenticated
actor recorded on every row. None requires redesigning the domain layer.

**What is real here, and what is simulated?** *(expect this in some form)*
Real: tier/entitlement derivation, the consent registry with versioning and immutable
history, the OTP lifecycle, the outbox with idempotency/backoff/DLQ/replay, policy
gating, masking, validation, and the audit trail — all against a real database.
Simulated, and labeled in the UI: WhatsApp delivery (Mekari Qontak), Firebase token
exchange, the CBN subscription check, email magic links, and downstream delivery
(mirror rows with outage toggles).

---

## Sources

`competition/technical-evidence.md` · `competition/architecture-explanation.md` ·
`competition/jury-qa.md` · `competition/evidence/captions.md` ·
`docs/competition-demo-script.md` · `docs/security-review.md` ·
`docs/implementation-limitations.md`. Every number in the deck (60/60, 3/3 ×2 runs,
34/34, seed counts) is taken from those executed runs; nothing is estimated.
