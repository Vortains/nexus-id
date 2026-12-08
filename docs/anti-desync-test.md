# Anti-Desync Test — Executed Evidence

**Date:** 2026-12-08 (Asia/Jakarta) · **Target:** production build (`next start`, port 3200), freshly seeded database · **Method:** scripted API calls against the real outbox processor (`processSyncEvent` / `decideProcessing`). All Rule 4 scenarios passed. Domain-level behavior is additionally covered by `tests/unit/sync.test.ts` (11 tests, passing).

## Scenarios executed and observed results

| Scenario | Execution | Observed result |
|---|---|---|
| Successful delivery | Process a `CONSENT_REVOKED` event targeted at `DICBN_MARKETING` (service available) | Outcome `PROCESSED`; event `status: PROCESSED`, `processedAt` set; downstream mirror `lastAppliedEvent` updated |
| Duplicate delivery / idempotent processing | Process the **same** event a second time | Outcome `DUPLICATE`; attempts unchanged (1), status remains `PROCESSED`, no double-apply. Emission is also idempotent: `emitSyncEvents` skips an already-existing idempotency key (`SyncEvent.idempotencyKey` is `@unique`) |
| Temporary failure | Mark `DRAMAHITS` unavailable (admin), process a fresh `CONSENT_UPDATED` event | Outcome `RETRY_SCHEDULED`, attempts 1, `nextRetryAt` ≈ **+2 s**, `lastError` records the outage |
| Retry with exponential backoff | Process the same event again while the outage continues | Outcome `RETRY_SCHEDULED`, attempts 2, `nextRetryAt` ≈ **+4 s** — the delay doubled (base 2 s × 2^(n−1) + deterministic jitter, `src/domain/backoff.ts`) |
| Retry exhaustion → DLQ transfer | Process a third time (max attempts = 3) | Outcome `DEAD_LETTER`; event `status: DEAD_LETTER`, attempts 3, failure reason preserved in `lastError` ("DramaHits unavailable (simulated outage)."); audit rows `SYNC_EVENT_FAILED` ×2 and `SYNC_EVENT_DLQ` written |
| Unauthorized DLQ replay rejected | `POST /api/sync/replay` with **no** admin role | **403 `POLICY_DENIED`** (default-deny policy, action `REPLAY_DLQ`) |
| Recovery after service restoration | Restore `DRAMAHITS` (admin toggle), then authorized replay with `processAfterReplay: true` | Replay resets the event to `PENDING` with attempts 0; immediate processing returns `PROCESSED`; audit row `SYNC_EVENT_REPLAYED` written |
| Isolation of failures | During the DramaHits outage, process the sibling event targeted at `DICBN_MARKETING` (available) | Outcome `PROCESSED` — one service's outage does not block independent targets |
| Consent service unavailable (Scenario D) | `POST /api/sync/simulate` with marketing consent revoked/unverifiable | Marketing processing `DISABLED_FAIL_CLOSED`; transaction flow still evaluated on authentication + payment verification + fraud + order-integrity controls, which never fail open |

## Design notes confirmed by the run

- Events are an **outbox**: state changes (consent, tier, session) write `SyncEvent` rows in the same request path; delivery is a separate, repeatable step (ADR-0004).
- Backoff delays are demo-scaled (2 s base). The production schedule is documented in `docs/anti-desync.md`.
- DLQ inspection is available in the Synchronization UI (event detail shows attempts, `lastError`, idempotency key) and replay is admin-gated both in the UI and at the API.

## Known limitations observed

- `DownstreamService.lastConsentState` is set to the constant `"IN_SYNC"` on success rather than the actual mirrored state (finding F-12, Low) — delivery is proven, mirrored content is only carried in the event payload.
- `POST /api/sync/process` itself has no actor check (F-08, Low); processing cannot forge state, it only applies the decision function.
