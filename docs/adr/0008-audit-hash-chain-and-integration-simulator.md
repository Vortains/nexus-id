# ADR-0008: Audit hash chain (F-06) and the Integration Simulator

## Status

Accepted (V2, 2026-12-08).

## Context

Two V1 gaps motivated this ADR:

1. **F-06 (Medium):** `AuditLog` and `ConsentHistory` integrity was
   convention-only — ordinary mutable tables, so a post-hoc edit was
   undetectable.
2. The simulated vendor integrations were scattered: availability toggles
   on `DownstreamService`, a deterministic CBN rule, and a mock OTP
   provider, with no unified way to inject failures (timeout, invalid
   response), inspect individual calls, or correlate a user-visible change
   with the simulated vendor calls it caused.

## Decision

### Hash-chained append-only logs

- `AuditLog` and `ConsentHistory` gain `seq`, `prevHash`, and `entryHash`
  columns. Every insert (only via `audit()` in `src/server/services.ts`
  and the consent-history insert in `applyConsentChange`) computes
  `entryHash = SHA-256(prevHash | canonical(content))` where `seq` is a
  monotonic sequence and the first row chains from `"GENESIS"`
  (`src/domain/hashchain.ts`).
- There is **no update or delete path** for these tables anywhere in the
  application code. `GET /api/audit/integrity` (ADMIN) recomputes both
  chains and reports the first broken row; the Audit UI shows the status.
- `AuditLog.userId` is a **plain column, not a foreign key**. The first
  implementation used `onDelete: SetNull`; the V2 regression suite caught
  that deleting a user silently rewrote their audit rows (userId → null)
  and broke the chain. An audit trail must survive account deletion
  unchanged, so the relation was removed. (ConsentHistory keeps its
  record FK; its `userId` was already a plain column.)

This is **tamper-evidence, not tamper-proofing**: an attacker with full
database write access could rewrite the entire chain. Production would
anchor the head hash externally (WORM storage, a transparency log, or a
second system). The chain raises the bar from "undetectable single-row
edit" to "must rewrite everything, consistently, including the anchor".

### Integration Simulator

- Two tables: `IntegrationConfig` (one row per simulated integration:
  WHATSAPP_OTP, FIREBASE_AUTH, CBN_VERIFICATION, DICBN, DRAMAHITS,
  PASARGAMES; mode NORMAL | TIMEOUT | UNAVAILABLE | INVALID_RESPONSE) and
  `SimulationCallLog` (one row per simulated call: operation, correlation
  id, mode, outcome, simulated duration class, request/response
  summaries — never secrets or raw PII).
- A single server module (`src/server/simulator.ts`) mediates every
  simulated call: the OTP provider, the CBN check, the Firebase token
  step, and downstream delivery (inside `processSyncEvent`) all consult
  it and log through it. Fault modes change real flow outcomes: an OTP
  request in TIMEOUT mode is rejected with 503; a CBN check in
  INVALID_RESPONSE mode counts as **not verified** (fail closed); a
  delivery whose integration is not NORMAL fails and follows the normal
  retry/DLQ path. Setting NORMAL again is the recovery action and is
  audited.
- `SyncEvent.correlationId` ties an outbox event to the simulator call-log
  entries produced when it is delivered, so a consent change can be
  traced from UI action → event → simulated vendor calls.
- The `/simulator` page (ADMIN session required) exposes mode controls,
  probe calls, and the inspection log. Everything is labeled SIMULATED;
  the simulator generates its own outputs and never fabricates a real
  vendor response.

## Consequences

**Positive**

- F-06 is closed: tampering with either log is detected and located by
  row, verified by unit tests (pure chain functions) and integration
  tests (edit → detected → restore → valid).
- Failure handling for every simulated integration can be demonstrated
  and tested end to end (timeout → failure path; recovery → success),
  including the previously untestable "invalid vendor response" case.
- Observability improves: the Overview dashboard reads integration
  health and audit-chain status from the same live state.

**Negative / trade-offs**

- `audit()` now does a read-before-write (last seq/hash), serializing
  audit writes; fine at demo scale, a production chain would use a
  dedicated append service or database sequence with locking.
- Simulator modes are global per integration (not per-user), which is
  the right granularity for a presenter-driven demo but not for load or
  chaos testing.
- The hash chain does not by itself provide non-repudiation: actor
  identity on rows is now the authenticated session's role (V2), but
  legal-grade attribution still needs the production identity stack.
