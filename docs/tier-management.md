# Tier Management

## Principle: tier is derived, never assigned by the client

A user's tier is **computed** by `deriveTier` in `src/domain/entitlement.ts` from two inputs:

1. The user's **identity providers** (`IdentityProvider` rows).
2. The user's **`CustomerRelationship`** with CBN.

There is no "set tier" operation, and no API accepts a tier from the client. In particular, the client can **never** set `verifiedByServer` — that flag is only set by the server-side verification path.

## The three tiers

| Tier | Name | Requirement |
|---|---|---|
| 0 | Guest | `GUEST_DEVICE` identity provider only |
| 1 | Registered | A verified `WHATSAPP` or `EMAIL` identity provider |
| 2 | Verified CBN customer | Tier 1 **plus** a `CBN_FIBER` `CustomerRelationship` with status `ACTIVE` **and** `verifiedByServer = true` |

All three Tier 2 conditions are required. A CBN relationship that is `PENDING_VERIFICATION`, `SUSPENDED`, or `TERMINATED` does not derive Tier 2 — the seed data includes a SUSPENDED CBN relationship that correctly derives **Tier 1**, which is a useful case to show in the demo.

## Entitlements

Entitlements are derived **separately** from tier by `deriveEntitlements`, producing `ServiceEntitlement` rows (unique per user + code):

| Level | Entitlement codes |
|---|---|
| Base | `BASE` |
| Tier 1 adds | `WATCHLIST`, `GAME_UID_LINK`, `TX_HISTORY`, `LOYALTY` |
| Tier 2 adds | `CROSS_PLATFORM_SSO`, `DRAMAHITS_VIP`, `PASARGAMES_EXCLUSIVE`, `SPEED_BOOST_50` |

Keeping tier derivation and entitlement derivation as separate functions means a tier change and the entitlements that follow from it can be reasoned about — and tested — independently. Entitlement changes emit `ENTITLEMENT_UPDATED` sync events; tier changes emit `TIER_CHANGED`.

## Server-side CBN verification (simulated)

The verification logic lives in `src/domain/cbn.ts` and runs **only on the server**:

- **ID format:** `CBN-` followed by **8 digits** (for example `CBN-88001236`).
- **Demo subscription rule:** an **even final digit** means the subscription is active; an odd final digit means it is not.
- On a passing check, the `CustomerRelationship` becomes `ACTIVE` with `verifiedByServer = true` and a `verifiedAt` timestamp.
- On a failing check, the relationship does not become active and the user stays at Tier 1.

Worked examples for the demo:

- `CBN-88001236` — final digit 6 (even) → active → Tier 2 after linking from a Tier 1 account.
- A `CBN-…5` ID — final digit 5 (odd) → not active → the account **stays Tier 1**.

This deterministic rule replaces a real diCBN lookup in the prototype. It preserves the important architectural property — **the decision is made server-side and the client cannot influence `verifiedByServer`** — without needing a live diCBN integration.

## Account management surface

The Three-Tier Account Management section (`/accounts`) exposes, through the accounts API routes:

- Accounts list and detail.
- `accounts/[id]/verify-identity` — identity verification.
- `link-cbn` — link a CBN customer number (followed by server verification).
- `eligibility` — derived tier/entitlement eligibility for an account.
- `revoke-session` — revoke a session (emits a `SESSION_REVOKED` sync event).

Admin actions here are policy-gated by `src/domain/policy.ts` (default deny; roles `GUEST` / `USER` / `ADMIN` / `SYSTEM`). Since V2 the actor role is resolved from the server-issued session (ADR-0007) — the V1 `x-nexus-role` header path was removed (F-01). Admin API responses mask PII server-side (`maskPhone` / `maskEmail`).

## Simulated vs genuinely integrated

**Genuinely implemented:** tier derivation, entitlement derivation, the requirement that all Tier 2 conditions hold, the SUSPENDED-derives-Tier-1 behaviour, policy gating, PII masking, and sync event emission on tier/entitlement changes.

**Simulated:** the CBN subscription check itself. The even/odd final-digit rule in `src/domain/cbn.ts` is a deterministic stand-in for a real diCBN server-side verification API, which is not connected in this prototype.
