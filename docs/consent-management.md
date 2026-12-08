# Consent Management

## Principle: a central registry is the single source of truth

Consent state lives in the central `ConsentRecord` registry. It is **never** treated as truth inside a JWT or a session claims snapshot. Tokens and sessions carry a snapshot for convenience; the registry decides. See [ADR-0005](adr/0005-consent-central-registry-not-jwt.md).

## Purposes

| Purpose | Kind | Meaning |
|---|---|---|
| `SSO_AUTHENTICATION` | Essential | Single sign-on authentication across the ecosystem |
| `PROFILE_LINKING` | Optional | Linking profiles/accounts across services |
| `MARKETING_COMMUNICATION` | Optional | Marketing communications |

Each purpose is managed **separately** in the Granular Consent Hub (`/consent`). Granting or revoking one purpose does not change the others.

## Data model

- **`ConsentRecord`** — one row per user + purpose (`@@unique([userId, purpose])`), with `status` (`GRANTED` | `REVOKED` | `NOT_SET`) and a monotonically increasing `version`.
- **`ConsentHistory`** — an **immutable, append-only** record of every transition: from-status, to-status, version, actor, and timestamp. History rows are never updated or deleted as part of a consent change.

Full field tables are in [database-schema.md](database-schema.md).

## Changing consent

```text
POST /api/consent          grant / update a purpose
POST /api/consent/revoke   revoke a purpose (dedicated endpoint)
GET  /api/consent          read current consent state
```

Revocation is a **dedicated endpoint** (`POST /api/consent/revoke`), not a flag on a generic update, so it can be audited, policy-checked, and demonstrated as its own action.

Every change:

1. Is validated with a strict Zod schema.
2. Updates the `ConsentRecord` and **bumps its `version`**.
3. Appends a `ConsentHistory` row.
4. Emits **outbox sync events** so downstream services converge on the new state (see [anti-desync.md](anti-desync.md)).
5. Makes existing **session claims snapshots stale**.
6. Writes an audit log entry (without PII).

## Stale claims and revalidation

A `Session` carries a `claimsSnapshot` taken at issuance. After a consent change, `claimsAreStale` (in the consent domain) reports that the snapshot no longer matches the registry. `POST /api/session/revalidate` refreshes the snapshot from the central registry.

This is the core anti-pattern the design avoids: a long-lived token continuing to assert a consent state — for example, marketing consent — that the user has already revoked.

## Consent and downstream processing

Consent is enforced at processing time, not only at capture time:

- **Marketing (Scenario D):** `marketingProcessingAllowed` **fails closed**. If the consent service is unavailable, or consent is not `GRANTED`, marketing processing is not allowed.
- **Transactions:** `evaluateTransactionAllowed` keeps authentication, payment verification, fraud checks, and order integrity enforced. These are **never fail-open** — a consent or service problem never becomes a reason to skip them.

See [anti-desync.md](anti-desync.md) for how these checks interact with sync and service outages.

## User experience

On `/consent`, each purpose is shown with its current status and version, and can be granted or revoked independently. The demo script grants the three purposes one at a time, then revokes marketing consent to show the sync event, stale-claims flag, and downstream effect. See [demo-script.md](demo-script.md).

## Simulated vs genuinely integrated

**Genuinely implemented:** the central registry, per-purpose records, versioning, append-only history, the dedicated revoke endpoint, outbox event emission, stale-claims detection, session revalidation, and the fail-closed marketing check — all run against the real Prisma/SQLite store.

**Simulated:** the downstream consumers of consent. DramaHits, PasarGames.id, and diCBN are represented by `DownstreamService` mirror state inside this prototype, not by real external services receiving consent updates.
