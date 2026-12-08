# Anti-Desync: Outbox Sync, Idempotency, and the Dead-Letter Queue

## The problem

NEXUS-ID is the source of truth for identity, consent, tier, and entitlements — but DramaHits, PasarGames.id, and diCBN each hold their own view of that state. If a consent revocation or tier change is applied centrally and a downstream update is lost, the systems **desync**: for example, a user keeps receiving marketing after revoking marketing consent.

The Anti-Desync Control Center (`/sync`) makes that pipeline visible and operable. The mechanism is a transactional-style **outbox** of `SyncEvent`s. See [ADR-0004](adr/0004-outbox-sync-idempotency-dlq.md).

## Outbox events

State changes (consent granted/revoked, profile linked, tier changed, session revoked, entitlements updated) write `SyncEvent` rows of type:

`CONSENT_UPDATED` | `CONSENT_REVOKED` | `PROFILE_LINKED` | `TIER_CHANGED` | `SESSION_REVOKED` | `ENTITLEMENT_UPDATED`

Each event targets one downstream service. Target mapping lives in `src/server/services.ts`. Downstream services are:

| Target | Represents |
|---|---|
| `DRAMAHITS` | DramaHits |
| `PASARGAMES` | PasarGames.id |
| `DICBN_MARKETING` | diCBN marketing |
| `DICBN_TRANSACTIONS` | diCBN transactions |

Event payloads are JSON and contain **no PII and no secrets**.

## Idempotency

Every event carries a unique `idempotencyKey`:

```text
sha256(type : user : target : purpose : version)
```

Processing decisions live in `decideProcessing` in `src/domain/sync.ts`:

- If the event is already `PROCESSED`, or its idempotency key has already been seen, processing is a **duplicate** — it is acknowledged without re-applying the change.
- This makes retries and replays safe: delivering the same event twice produces the same downstream state once.

## Processing, retry, and backoff

```text
POST /api/sync/process   process pending events
GET  /api/sync           list events and state
POST /api/sync/services  toggle downstream availability
POST /api/sync/simulate  simulate scenarios / failures
POST /api/sync/replay    replay a dead-lettered event (policy-gated)
```

- On **success**, the event becomes `PROCESSED` and the downstream service's mirror state (`DownstreamService.lastAppliedEvent`, `lastConsentState`) is updated.
- On **failure** (for example, the target service is toggled unavailable), the event returns to `PENDING` with a scheduled `nextRetryAt`.
- **Backoff** is exponential: base **2 seconds (demo-scaled)**, `2^(attempt-1)` plus deterministic jitter. The base is deliberately small so a presenter can watch retries happen live. **A production schedule would use minutes, not seconds.**
- After **3 attempts** (`maxAttempts = 3`), the event becomes **`DEAD_LETTER`** with the failure reason recorded in `lastError`.

## Replay

An admin can **replay** a dead-lettered event. Replay resets it to `PENDING` with `attempts = 0` so it can be processed again — typically after the downstream service is restored. Replay is **policy-gated** (`src/domain/policy.ts`, default deny); it is not available to ordinary users.

## Fail-closed scenarios (Scenario D)

Availability and consent interact deliberately:

- `marketingProcessingAllowed` **fails closed**: if the consent service is unavailable, or consent is not `GRANTED`, marketing processing is not allowed. An outage can never turn into accidental marketing to a user whose consent is unknown or revoked.
- `evaluateTransactionAllowed` keeps **authentication, payment verification, fraud checks, and order integrity enforced at all times**. These controls are never fail-open.

## Demo sequence

The control center is designed around a live failure demo: revoke marketing consent, watch the sync event appear, toggle a DramaHits outage, watch retries with backoff, see the event dead-letter after 3 attempts, restore the service, and replay the event to `PROCESSED`. The full script is in [demo-script.md](demo-script.md).

Seed data supports this immediately: 7 sync events in mixed states, including one `DEAD_LETTER`, and 4 downstream services.

## Simulated vs genuinely integrated

**Genuinely implemented:** the outbox model, idempotency keys and duplicate detection, processing decisions, exponential backoff, the 3-attempt dead-letter rule, policy-gated replay, availability toggles, mirror-state updates, and the fail-closed Scenario D checks — all against the real database.

**Simulated:** the downstream services themselves. DramaHits, PasarGames.id, and diCBN are represented by `DownstreamService` rows and mirror state in this prototype; no real external delivery, network call, or downstream database exists. Delivery "failure" is simulated by the availability toggle, not by a real outage.
