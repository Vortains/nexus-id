# NEXUS-ID — Architecture Explanation

> **SUPERSEDED — 2026-12-08.** This document describes the V1 architecture
> (SQLite as the database, the `x-nexus-role` header asserted actor, F-01 open)
> and is preserved here only as a historical record. The current evidence
> document is [`final-evidence-package.md`](final-evidence-package.md) — use
> that for the competition. Do not quote figures from below this notice.

**For the evaluation panel.** This document explains the architecture of the working
prototype in the order a request flows through it. It describes the implementation
as it exists in `~/workspace/nexus-id` — a **modular monolith** on Next.js 14
(App Router) with React 18, TypeScript (strict), Prisma 5 over SQLite, strict Zod
validation, Vitest, and Playwright (ADR-0001). Simulated components are marked
**SIMULATED** wherever they appear; everything not so marked runs for real inside
the application.

## Architecture at a glance

```mermaid
flowchart LR
    User(["User / Presenter"]) --> Portal["NEXUS-ID Portal — Next.js 14<br/>pages: Overview, Auth, Consent,<br/>Accounts, Sync, Audit, Architecture"]
    Portal --> API["API Routes<br/>strict Zod validation · RFC 9457 errors"]
    API --> Domain["Domain Layer — pure TypeScript<br/>entitlement · consent · otp · sync<br/>policy · cbn · masking"]
    API --> AuthProv["AuthProvider interface"]
    AuthProv --> MockWA["WhatsApp OTP provider<br/>SIMULATED — Mekari Qontak NOT connected"]
    AuthProv --> Firebase["Firebase Auth Adapter<br/>SIMULATED — stub, not configured"]
    API --> CBN["CBN subscription check<br/>SIMULATED — deterministic server-side rule"]
    Domain --> DB[("SQLite via Prisma — SSOT<br/>User · IdentityProvider · Relationship<br/>Entitlement · ConsentRecord · History<br/>Session · SyncEvent · AuditLog")]
    DB --> Outbox["Sync Outbox — SyncEvent rows<br/>idempotency keys · exponential backoff<br/>dead-letter queue · admin replay"]
    Outbox --> M1["DramaHits mirror<br/>SIMULATED downstream"]
    Outbox --> M2["PasarGames.id mirror<br/>SIMULATED downstream"]
    Outbox --> M3["diCBN Marketing mirror<br/>SIMULATED downstream"]
    Outbox --> M4["diCBN Transactions mirror<br/>SIMULATED downstream"]
```

Internal structure mirrors the diagram: `src/app` (pages and API routes) delegates
to `src/server` (orchestration, adapters, Prisma singleton) and `src/domain`
(framework-free rules). The domain layer imports no framework code, which is why
every rule below is unit-tested without a server or database.

## 1. User access and authentication

Four sign-in paths converge on **one identity**: Guest (Tier 0, pseudonymous device
ID, no personal data), WhatsApp OTP (Tier 1), Email (Tier 1), and CBN ID (Tier 2
path). All providers sit behind a single `AuthProvider` interface
(`src/server/auth.ts`) so a real provider replaces an adapter, not the application.

The WhatsApp flow is designed the way production would run it: OTP provider →
NEXUS-ID backend verification → Firebase Admin **Custom Token** →
`signInWithCustomToken()` → Firebase **ID Token** → application session. The two
tokens are separate concepts and are stored as separate references
(`customTokenRef`, `idTokenRef`) on the Session record — a Custom Token is never
treated as an ID Token.

What is real here: the OTP lifecycle — CSPRNG 6-digit codes, hash-only storage,
5-minute expiry, 30-second resend cooldown, max 5 attempts, 5 requests per
15 minutes per phone, timing-safe comparison, codes never logged.

> **SIMULATED:** WhatsApp delivery (mock provider — **Mekari Qontak is not
> connected**; in demo mode the code is displayed under a DEMO ONLY banner because
> no real provider exists here), the email magic link, and Firebase itself
> (`FirebaseAuthAdapter` is a production-shaped stub that **refuses with a clear
> not-configured error** when `FIREBASE_*` credentials are absent — it never
> silently pretends to log anyone in).

## 2. NEXUS-ID identity core

The center of the system is a single `User` aggregate. Each way a person can prove
who they are is an `IdentityProvider` row attached to that user (WhatsApp, email,
CBN ID, guest device), so linking a new method enriches the same identity instead
of creating a parallel account. A `Session` is a database record carrying a
snapshot of the user's consent claims at issuance time — explicitly a snapshot,
never the truth itself (see §3).

Because identity is centralized, the Overview dashboard's statistics are computed
from this one database (`/api/dashboard`) — account counts, consent totals, and
sync health are queries, not constants, and they move the moment any module changes
data.

## 3. Consent Hub and central consent records

Consent is where centralization matters most, and it is the subject of ADR-0005:
**consent truth lives in a central registry, never in JWT claims.** A token that
carries "marketing: GRANTED" keeps asserting it until expiry, even after the user
revokes — so NEXUS-ID stores consent in `ConsentRecord` rows, one per user +
purpose, for three independent purposes:

- **SSO Authentication** (essential),
- **Profile Linking** (optional),
- **Marketing Communication** (optional).

Every change runs through a pure state machine (`transitionConsent`,
`src/domain/consent.ts`): the record's `version` bumps, an append-only
`ConsentHistory` row is written, and outbox sync events are emitted (§5).
Revocation is a dedicated endpoint (`POST /api/consent/revoke`), not a side effect
of saving a form. Re-applying the same state is an idempotent no-op.

Sessions interoperate with the registry without overriding it: `claimsAreStale`
detects when a session's snapshot diverges from the registry, the UI shows a STALE
badge, `POST /api/session/revalidate` re-copies truth into the snapshot, and —
critically — processing-time decisions (such as whether marketing may run) read
the **registry**, so a stale snapshot can never resurrect a revoked consent. This
was executed end-to-end in the audit: after revocation, the snapshot still said
GRANTED, was flagged stale, and marketing processing was blocked
(`docs/consent-revocation-test.md`).

## 4. Identity, relationship, and entitlement separation

Three concepts that are often collapsed into one "account type" field are modeled
as three separate things:

- **Identity status** — who the user is and how they verified (anonymous guest →
  verified account).
- **Customer relationship** — the commercial link to diCBN (`CustomerRelationship`:
  e.g. `CBN_FIBER`, in states such as ACTIVE or SUSPENDED, with a
  `verifiedByServer` flag only the server can set).
- **Service entitlements** — what the user may actually use (`ServiceEntitlement`
  rows: DramaHits VIP, PasarGames benefits, cross-platform SSO, Speed Boost
  +50 Mbps, …).

**Tier is derived, never stored as a client-editable value.** `deriveTier` /
`deriveEntitlements` (`src/domain/entitlement.ts`) compute Tier 0/1/2 from the
three inputs, and stored entitlement rows are recomputed after every relevant
change. Tier 2 requires all of: a registered identity, an ACTIVE CBN_FIBER
relationship, and `verifiedByServer === true` — and the verification flag can only
be produced by the server-side subscription check inside an admin-gated route.
Consequences verified live: a SUSPENDED relationship immediately derives Tier 1
with Tier 2 entitlements removed, and a client that submits `verifiedByServer` in
a request body is rejected with 422 by the strict Zod schema.

> **SIMULATED:** the subscription check itself — a deterministic rule in
> `src/domain/cbn.ts` (`CBN-` + 8 digits; even final digit = active subscription).
> The *placement* of the check (server-side only, behind policy, feeding a derived
> tier) is the real architecture; the diCBN core-system API behind it is not
> connected.

## 5. Event synchronization and anti-desync

Downstream services keep their own view of identity data, so a central change must
propagate reliably without ever being applied twice. NEXUS-ID uses an **outbox**
(ADR-0004): the same request path that changes state also writes `SyncEvent` rows
— types `CONSENT_UPDATED`, `CONSENT_REVOKED`, `PROFILE_LINKED`, `TIER_CHANGED`,
`SESSION_REVOKED`, `ENTITLEMENT_UPDATED` — targeted at DramaHits, PasarGames,
diCBN Marketing, or diCBN Transactions. Delivery is a separate, repeatable step.

- **Idempotency:** each event carries `sha256(type:user:target:purpose:version)` as
  a unique key. Re-emission of an existing key is skipped; processing an
  already-`PROCESSED` event returns `DUPLICATE` with no state change.
- **Retry with exponential backoff:** a failed delivery returns the event to
  PENDING with `nextRetryAt` = base 2 s × 2^(attempt−1) + deterministic jitter
  (demo-scaled; a production schedule in minutes is documented in
  `docs/anti-desync.md`).
- **Dead-letter queue:** after 3 attempts the event becomes `DEAD_LETTER` with the
  failure reason preserved; an admin can inspect it and **replay** it — replay is
  policy-gated (403 without the admin role, verified live) and resets the event to
  PENDING.
- **Fail-closed rules (Scenario D):** when consent cannot be verified as GRANTED,
  marketing processing is `DISABLED_FAIL_CLOSED`. Transaction evaluation is a
  separate control that **never fails open**: it always requires authentication,
  payment verification, fraud, and order-integrity checks, independent of consent
  state.

Every step of this pipeline — success, duplicate, backoff, exhaustion, DLQ,
unauthorized replay, authorized replay after restoration, and failure isolation
between targets — was executed against the production build in the audit
(`docs/anti-desync-test.md`).

## 6. Downstream services

DramaHits, PasarGames.id, and diCBN (Marketing and Transactions) are the consumers
of everything above: they receive consent, profile-linking, tier, and session
changes as outbox events and apply them to their local view. The central registry
remains the single source of truth; downstream state is a **mirror** that converges
through the event pipeline, and the Synchronization page exposes each mirror's
state and availability.

> **SIMULATED:** the downstream services themselves. In this prototype each one is
> a `DownstreamService` mirror row in the same database, with an availability
> toggle used to simulate outages. "Delivery" means applying an event to the
> mirror — transport-level concerns (network timeouts, partial responses, the
> downstream's own idempotent handlers) are modeled by the design, not exercised
> against real systems.

## 7. Security and audit layer

Cross-cutting controls, all implemented inside the monolith:

- **Policy:** an OPA-style, default-deny policy function (`src/domain/policy.ts`)
  with roles GUEST / USER / ADMIN / SYSTEM gates every administrative mutation;
  negative tests (403 responses) are part of the audit evidence.
- **Validation:** every API body passes a strict Zod schema (unknown fields are
  rejected — this is what blocks client-supplied `verifiedByServer`); errors are
  RFC 9457 problem payloads that do not leak internals.
- **Data protection:** PII is masked server-side in admin surfaces
  (`maskPhone`/`maskEmail`); guest IDs are pseudonymous hashes; OTP codes exist
  only as hashes; audit details and sync payloads carry no PII by construction.
- **Audit:** an `AuditLog` row is written for authentication, account, consent,
  session, synchronization, DLQ, and administrative events — the full demo journey
  is reconstructable from the log, as the audit's 14-event-type trail shows.

**Stated plainly, because the panel should hear it from us:** the demo's actor
role arrives via an `x-nexus-role` header — anyone can *assert* ADMIN (finding
F-01, High, by-design for the demo). The policy logic downstream of that header is
correct and verified, but in production the role must be resolved from a verified
session and the header path deleted. Related documented gaps (consent-endpoint
ownership checks F-02, unauthenticated admin reads F-03, unenforced session expiry
F-05, convention-only audit integrity F-06) are detailed with closure paths in
`docs/security-review.md`, `docs/implementation-limitations.md`, and the jury Q&A
in this package (`competition/jury-qa.md`).
