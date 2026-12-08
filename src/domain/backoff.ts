/** Client-safe sync constants and backoff math (no Node imports). */

export const SYNC_MAX_ATTEMPTS = 3;
/** Demo-scaled base delay. Production schedule is documented in docs/anti-desync.md. */
export const SYNC_BASE_DELAY_SECONDS = 2;

/** Exponential backoff with deterministic demo jitter: base * 2^(attempt-1) + jitter. */
export function backoffDelaySeconds(attempt: number, seed = 0): number {
  const base = SYNC_BASE_DELAY_SECONDS * Math.pow(2, Math.max(0, attempt - 1));
  const jitter = ((seed * 2654435761) % 1000) / 1000; // 0..1s deterministic jitter
  return Math.round((base + jitter) * 10) / 10;
}
