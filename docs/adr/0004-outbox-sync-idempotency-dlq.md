# ADR-0004: Outbox sync with idempotency keys, backoff, and a dead-letter queue

## Status

Accepted

## Context

NEXUS-ID is the source of truth for consent, tier, entitlements, and sessions, but DramaHits, PasarGames.id, and diCBN each keep their own view. If the central system updates consent and then calls each downstream service inline, any downstream outage or crash mid-fan-out leaves the ecosystem desynchronised — with no record of what was missed and no safe way to retry (a naive retry can double-apply a change).

The prototype's Anti-Desync Control Center exists to make this pipeline explicit, observable, and recoverable, including during a live demo where a downstream outage is simulated on purpose.

## Decision

Use an **outbox-style `SyncEvent` model**:

- State changes write sync events (types: `CONSENT_UPDATED`, `CONSENT_REVOKED`, `PROFILE_LINKED`, `TIER_CHANGED`, `SESSION_REVOKED`, `ENTITLEMENT_UPDATED`) targeting `DRAMAHITS`, `PASARGAMES`, `DICBN_MARKETING`, or `DICBN_TRANSACTIONS` (target mapping in `src/server/services.ts`).
- Each event has an **idempotency key**: `sha256(type:user:target:purpose:version)`, unique in the database.
- Processing logic (`decideProcessing` in `src/domain/sync.ts`): an event already `PROCESSED`, or whose key has already been seen, is a **duplicate** and is not re-applied. Success updates the downstream mirror state.
- Failure returns the event to `PENDING` with **exponential backoff**: base 2 seconds (demo-scaled), `2^(attempt-1)` plus deterministic jitter. A production schedule would use minutes.
- After **3 attempts** (`maxAttempts = 3`) the event becomes **`DEAD_LETTER`** with the reason in `lastError`.
- An admin can **replay** a dead-lettered event, resetting it to `PENDING` with 0 attempts. Replay is policy-gated.
- Related fail-closed rule (Scenario D): `marketingProcessingAllowed` blocks marketing processing when the consent service is unavailable or consent is not `GRANTED`; `evaluateTransactionAllowed` never relaxes authentication, payment verification, fraud, or order-integrity checks.

## Consequences

**Positive**

- No change is silently lost: every fan-out is a durable, inspectable row with status, attempts, and error history.
- Retries and replays are safe by construction, because idempotency keys make duplicate delivery a no-op.
- Failures have a defined terminal state (`DEAD_LETTER`) and a defined recovery action (policy-gated replay), which the demo can show end-to-end: outage → backoff → DLQ → restore → replay → processed.
- The pipeline is unit-testable as pure domain logic (`decideProcessing`).

**Negative / trade-offs**

- Downstream state is **eventually** consistent; there is a window between a central change and its downstream application, which consumers must tolerate (and which the stale-claims and fail-closed rules are designed around).
- The demo-scaled 2-second backoff base is for presentability only and would be far too aggressive in production.
- In this prototype the "downstream" is mirror state (`DownstreamService`) in the same database, not real network delivery — so transport-level concerns (timeouts, partial responses, downstream idempotency support) are modelled, not exercised.
