# Database Schema

## Overview

The data model is defined in `prisma/schema.prisma` using **Prisma 5** over a **SQLite** file database (see [ADR-0002](adr/0002-prisma-sqlite-demo-database.md)).

A deliberate portability choice: **Prisma enums are not used.** Status and type fields are stored as strings, and the allowed values are the string unions in `src/domain/types.ts`, enforced by the domain layer and by Zod schemas. The same schema therefore stays portable to PostgreSQL without enum migration friction.

Seed data (`prisma/seed.mjs`) uses realistic Indonesian demo data: 12 users (3 guests; Tier 1 and Tier 2 mixes, including one SUSPENDED CBN relationship that derives Tier 1), consents and history, sessions, 7 sync events in mixed states including one `DEAD_LETTER`, 12 audit rows, and 4 downstream services.

## Entity-relationship diagram

```mermaid
erDiagram
    User ||--o{ IdentityProvider : "has"
    User ||--o{ CustomerRelationship : "has"
    User ||--o{ ServiceEntitlement : "has"
    User ||--o{ ConsentRecord : "has"
    ConsentRecord ||--o{ ConsentHistory : "records"
    User ||--o{ Session : "has"
    User ||--o{ SyncEvent : "emits"
    User ||--o{ AuditLog : "appears in"
    DownstreamService ||--o{ SyncEvent : "is target of (by code)"

    User {
        string id PK
        string displayName
        string phone UK
        string email UK
        string identityStatus
        datetime createdAt
        datetime lastActivityAt
    }
    IdentityProvider {
        string id PK
        string userId FK
        string type
        string externalId
        boolean verified
        datetime createdAt
    }
    CustomerRelationship {
        string id PK
        string userId FK
        string type
        string status
        string externalRef
        boolean verifiedByServer
        datetime verifiedAt
        datetime createdAt
        datetime updatedAt
    }
    ServiceEntitlement {
        string id PK
        string userId FK
        string code
        string label
        string service
        string grantedBy
        boolean active
        datetime createdAt
    }
    ConsentRecord {
        string id PK
        string userId FK
        string purpose
        string status
        int version
        datetime createdAt
        datetime updatedAt
    }
    ConsentHistory {
        string id PK
        string consentRecordId FK
        string userId
        string purpose
        string fromStatus
        string toStatus
        int version
        string actor
        datetime createdAt
    }
    Session {
        string id PK
        string userId FK
        string status
        string authMethod
        string claimsSnapshot
        string customTokenRef
        string idTokenRef
        datetime createdAt
        datetime expiresAt
        datetime revokedAt
    }
    SyncEvent {
        string id PK
        string idempotencyKey UK
        string type
        string userId FK
        string targetService
        string payload
        string status
        int attempts
        int maxAttempts
        datetime nextRetryAt
        string lastError
        datetime createdAt
        datetime updatedAt
        datetime processedAt
    }
    DownstreamService {
        string id PK
        string label
        boolean available
        string lastAppliedEvent
        string lastConsentState
        datetime updatedAt
    }
    AuditLog {
        string id PK
        string eventType
        string userId FK
        string actor
        string status
        string detail
        datetime createdAt
    }
    OtpChallenge {
        string id PK
        string phone
        string codeHash
        int attempts
        int requestCount
        datetime expiresAt
        datetime resendAvailableAt
        boolean consumed
        datetime createdAt
        datetime updatedAt
    }
```

Note: `SyncEvent.targetService` references a `DownstreamService` by its code (`DRAMAHITS`, `PASARGAMES`, `DICBN_MARKETING`, `DICBN_TRANSACTIONS`) rather than by a Prisma relation, and `OtpChallenge` is keyed by phone rather than by a user relation — an OTP can be requested before a user/session exists.

## Per-entity field tables

### User

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `displayName` | String | |
| `phone` | String? | Unique |
| `email` | String? | Unique |
| `identityStatus` | String | `ANONYMOUS` \| `REGISTERED` \| `VERIFIED`, default `ANONYMOUS` |
| `createdAt` | DateTime | Default `now()` |
| `lastActivityAt` | DateTime | Default `now()` |

Tier is **not** a column on User — it is derived. See [tier-management.md](tier-management.md).

### IdentityProvider

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `userId` | String | FK → User, cascade delete |
| `type` | String | `GUEST_DEVICE` \| `WHATSAPP` \| `EMAIL` \| `CBN_ID` |
| `externalId` | String | Phone, email, CBN customer id, or pseudonymous device id |
| `verified` | Boolean | Default `false` |
| `createdAt` | DateTime | Default `now()` |

Unique constraint: `@@unique([type, externalId])`. Indexed on `userId`.

### CustomerRelationship

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `userId` | String | FK → User, cascade delete |
| `type` | String | `NONE` \| `CBN_FIBER`, default `CBN_FIBER` |
| `status` | String | `PENDING_VERIFICATION` \| `ACTIVE` \| `SUSPENDED` \| `TERMINATED`, default `PENDING_VERIFICATION` |
| `externalRef` | String? | CBN customer number (not a credential) |
| `verifiedByServer` | Boolean | Default `false`; set only by server verification |
| `verifiedAt` | DateTime? | |
| `createdAt` / `updatedAt` | DateTime | |

### ServiceEntitlement

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `userId` | String | FK → User, cascade delete |
| `code` | String | e.g. `BASE`, `WATCHLIST`, `DRAMAHITS_VIP`, `SPEED_BOOST_50` |
| `label` | String | Human-readable label |
| `service` | String | Owning service |
| `grantedBy` | String | `GUEST_ACCESS` \| `PUBLIC_ACCOUNT` \| `CBN_SUBSCRIPTION` |
| `active` | Boolean | Default `true` |
| `createdAt` | DateTime | Default `now()` |

Unique constraint: `@@unique([userId, code])`.

### ConsentRecord

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `userId` | String | FK → User, cascade delete |
| `purpose` | String | `SSO_AUTHENTICATION` \| `PROFILE_LINKING` \| `MARKETING_COMMUNICATION` |
| `status` | String | `GRANTED` \| `REVOKED` \| `NOT_SET`, default `NOT_SET` |
| `version` | Int | Default 1; bumped on every change |
| `createdAt` / `updatedAt` | DateTime | |

Unique constraint: `@@unique([userId, purpose])`. This is the consent single source of truth.

### ConsentHistory

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `consentRecordId` | String | FK → ConsentRecord, cascade delete |
| `userId` | String | Denormalized for querying by user |
| `purpose` | String | Purpose at time of change |
| `fromStatus` | String | Previous status |
| `toStatus` | String | New status |
| `version` | Int | Version after the change |
| `actor` | String | Default `USER` |
| `createdAt` | DateTime | Default `now()` |

Append-only: rows are created by consent changes and never updated by them.

### Session

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `userId` | String | FK → User, cascade delete |
| `status` | String | `ACTIVE` \| `REVOKED` \| `EXPIRED`, default `ACTIVE` |
| `authMethod` | String | `GUEST` \| `WHATSAPP_OTP` \| `EMAIL` \| `CBN_ID` |
| `claimsSnapshot` | String | JSON snapshot of consent claims at issuance; **not** the source of truth |
| `customTokenRef` | String? | Demo reference only, never a real token |
| `idTokenRef` | String? | Demo reference only, never a real token |
| `createdAt` | DateTime | Default `now()` |
| `expiresAt` | DateTime | |
| `revokedAt` | DateTime? | |

### SyncEvent

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `idempotencyKey` | String | **Unique**; `sha256(type:user:target:purpose:version)` |
| `type` | String | `CONSENT_UPDATED` \| `CONSENT_REVOKED` \| `PROFILE_LINKED` \| `TIER_CHANGED` \| `SESSION_REVOKED` \| `ENTITLEMENT_UPDATED` |
| `userId` | String? | FK → User, `SetNull` on delete |
| `targetService` | String | `DRAMAHITS` \| `PASARGAMES` \| `DICBN_MARKETING` \| `DICBN_TRANSACTIONS` |
| `payload` | String | JSON, no PII, no secrets |
| `status` | String | `PENDING` \| `PROCESSING` \| `PROCESSED` \| `FAILED` \| `DEAD_LETTER`, default `PENDING` |
| `attempts` | Int | Default 0 |
| `maxAttempts` | Int | Default 3 |
| `nextRetryAt` | DateTime? | Set on failure by backoff calculation |
| `lastError` | String? | Failure / dead-letter reason |
| `createdAt` / `updatedAt` | DateTime | |
| `processedAt` | DateTime? | |

Indexed on `status` and `userId`.

### DownstreamService

| Field | Type | Notes |
|---|---|---|
| `id` | String | Primary key = service code (`DRAMAHITS`, `PASARGAMES`, `DICBN_MARKETING`, `DICBN_TRANSACTIONS`) |
| `label` | String | Human-readable label |
| `available` | Boolean | Default `true`; toggled from `/sync` to simulate outages |
| `lastAppliedEvent` | String? | Last sync event applied to the mirror |
| `lastConsentState` | String? | Mirrored consent/entitlement state shown in the sync UI |
| `updatedAt` | DateTime | |

### AuditLog

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `eventType` | String | Indexed |
| `userId` | String? | *(V2)* Plain attribution column — deliberately **not** a foreign key, so deleting a user can never rewrite audit rows (see ADR-0008) |
| `actor` | String | `USER` \| `ADMIN` \| `SYSTEM`, default `USER`; since V2 this is the authenticated session's role |
| `status` | String | `SUCCESS` \| `FAILURE` \| `INFO`, default `SUCCESS` |
| `detail` | String | Never contains OTP codes, tokens, or raw PII |
| `seq` / `prevHash` / `entryHash` | Int / String | *(V2, F-06)* Hash chain: `entryHash = SHA-256(prevHash \| canonical content)`; append-only, verified by `/api/audit/integrity` |
| `createdAt` | DateTime | Default `now()`, indexed |

*V2 also adds:* `User.role` (`USER` | `ADMIN`), `Session.tokenHash` (SHA-256 of the opaque session token; the raw token is never stored) and `Session.authMethod` incl. `DEMO_SWITCHER`, `ConsentHistory.seq/prevHash/entryHash` (same chain treatment), `SyncEvent.correlationId`, and two simulator tables — `IntegrationConfig` (per-integration fault mode) and `SimulationCallLog` (per-call inspection log: operation, correlation id, mode, outcome, simulated duration class, payload summaries). See ADR-0007 and ADR-0008.

*V3 also adds:* `Session.userAgent` (nullable; captured at issuance for the consumer Security & Sessions device view — display metadata only, never an auth input) and one content table, `WatchlistItem` (`userId`, `title`, `service`, `createdAt`) holding DramaHits watchlist titles. The watchlist is user **content**, not membership state: reads are gated by the derived `WATCHLIST` entitlement, and no per-service membership/VIP state is stored anywhere. See ADR-0009.

### OtpChallenge

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | Primary key |
| `phone` | String | Indexed |
| `codeHash` | String | SHA-256 hash of the code with phone salt — the plaintext code is never stored |
| `attempts` | Int | Default 0; max 5 verification attempts |
| `requestCount` | Int | Default 1; rate limit 5 requests per 15 minutes per phone |
| `expiresAt` | DateTime | 5 minutes after creation |
| `resendAvailableAt` | DateTime | 30-second resend cooldown |
| `consumed` | Boolean | Default `false`; set on successful verification |
| `createdAt` / `updatedAt` | DateTime | |

### OidcPayload (V6)

Durable OIDC provider state, written only through the provider's
adapter interface (`oidc/prisma-adapter.mjs`, ADR-0014).

| Field | Type | Notes |
|---|---|---|
| `model` + `id` | String | Composite primary key — the oidc-provider model name (Session, AccessToken, RefreshToken, AuthorizationCode, Grant, Interaction, …) and the payload's id |
| `payload` | String (SQLite) / Json (PostgreSQL) | The provider-serialized payload as JSON text; identical serialization on both drivers |
| `grantId` | String? | Indexed; `revokeByGrantId` deletes by this column (refresh-token family revocation) |
| `userCode` / `uid` | String? | Indexed; the adapter's secondary lookups |
| `expiresAt` | DateTime? | From the adapter contract's `expiresIn`; honored on every read, expired rows pruned lazily |

## Which database runs where (V6, ADR-0013)

The model above is identical in `prisma/schema.prisma` (SQLite) and
`prisma/schema.postgresql.prisma` (PostgreSQL). **PostgreSQL is the
primary runtime database**; the binding is chosen by `DATABASE_URL`
scheme or `NEXUS_DB_DRIVER` in `src/server/db.ts` /
`lib/prisma-client.mjs`, and strict profiles require PostgreSQL.
SQLite remains the development/test adapter. PostgreSQL migrations:
`prisma/migrations-postgresql/0001_init`, `0002_oidc_payload`.
Connection pooling: Prisma's per-process pool (`connection_limit`
DATABASE_URL parameter); PgBouncer is documented for production but
not deployed in the sandbox.

## Simulated vs genuinely integrated

**Genuinely implemented:** the full schema above runs against real
SQLite AND PostgreSQL databases via Prisma (the full test regression
passes on both bindings), with the stated unique constraints,
indexes, and cascade behaviours, seeded by `prisma/seed.mjs`.

**Simulated:** the data's external referents. `DownstreamService` rows are mirrors, not real services; `customTokenRef` / `idTokenRef` are references, not real Firebase tokens; and the CBN `externalRef` is checked by a deterministic demo rule, not by diCBN.
