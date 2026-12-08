import { createHash } from "crypto";
import type { SyncEventStatus } from "./types";

export { SYNC_MAX_ATTEMPTS, SYNC_BASE_DELAY_SECONDS, backoffDelaySeconds } from "./backoff";
import { SYNC_MAX_ATTEMPTS, backoffDelaySeconds } from "./backoff";

export function makeIdempotencyKey(parts: string[]): string {
  return createHash("sha256").update(parts.join(":")).digest("hex").slice(0, 32);
}

export interface SyncEventState {
  idempotencyKey: string;
  status: SyncEventStatus;
  attempts: number;
}

export type ProcessOutcome =
  | { outcome: "PROCESSED"; nextStatus: "PROCESSED" }
  | { outcome: "DUPLICATE"; nextStatus: SyncEventStatus }
  | { outcome: "RETRY_SCHEDULED"; nextStatus: "PENDING"; nextRetryInSeconds: number }
  | { outcome: "DEAD_LETTER"; nextStatus: "DEAD_LETTER"; reason: string };

/**
 * Pure processing decision for one delivery attempt.
 * - Idempotency: an event that is already PROCESSED (same idempotency key seen
 *   in `seenKeys`) is a duplicate and is never applied twice.
 * - Failure with attempts remaining: back to PENDING with a backoff delay.
 * - Failure at max attempts: DEAD_LETTER with the failure reason preserved.
 */
export function decideProcessing(
  event: SyncEventState,
  args: { downstreamAvailable: boolean; seenKeys: Set<string>; failureReason?: string },
): ProcessOutcome {
  if (event.status === "PROCESSED" || args.seenKeys.has(event.idempotencyKey)) {
    return { outcome: "DUPLICATE", nextStatus: event.status === "PROCESSED" ? "PROCESSED" : event.status };
  }
  if (event.status === "DEAD_LETTER") {
    return { outcome: "DEAD_LETTER", nextStatus: "DEAD_LETTER", reason: "Event is in the dead-letter queue and must be replayed explicitly." };
  }
  if (args.downstreamAvailable) return { outcome: "PROCESSED", nextStatus: "PROCESSED" };
  const attemptsUsed = event.attempts + 1;
  if (attemptsUsed >= SYNC_MAX_ATTEMPTS) {
    return {
      outcome: "DEAD_LETTER",
      nextStatus: "DEAD_LETTER",
      reason: args.failureReason ?? "Downstream service unavailable after maximum retry attempts.",
    };
  }
  return {
    outcome: "RETRY_SCHEDULED",
    nextStatus: "PENDING",
    nextRetryInSeconds: backoffDelaySeconds(attemptsUsed, event.idempotencyKey.length),
  };
}

/** DLQ replay resets attempts and returns the event to PENDING. */
export function replayEvent(event: SyncEventState): SyncEventState {
  if (event.status !== "DEAD_LETTER") return event;
  return { ...event, status: "PENDING", attempts: 0 };
}
