import type { ConsentPurpose, ConsentStatus } from "./types";
import { ESSENTIAL_PURPOSES } from "./types";

export interface ConsentState {
  purpose: ConsentPurpose;
  status: ConsentStatus;
  version: number;
}

export type ConsentAction = "GRANT" | "REVOKE";

export interface ConsentTransition {
  from: ConsentStatus;
  to: ConsentStatus;
  /** Whether active sessions now hold stale claims for this purpose. */
  sessionsBecomeStale: boolean;
  /** Whether a synchronization event must be emitted (outbox). */
  emitSyncEvent: boolean;
  syncEventType: "CONSENT_UPDATED" | "CONSENT_REVOKED";
}

/**
 * Consent state machine. The central ConsentRecord is the source of truth;
 * JWT/session claims are only a snapshot taken at issuance and become stale
 * the moment consent changes (see sessionsBecomeStale).
 */
export function transitionConsent(current: ConsentState, action: ConsentAction): ConsentTransition {
  const to: ConsentStatus = action === "GRANT" ? "GRANTED" : "REVOKED";
  if (current.status === to) {
    // Idempotent no-op: re-applying the same state changes nothing, emits nothing.
    return { from: current.status, to, sessionsBecomeStale: false, emitSyncEvent: false, syncEventType: action === "GRANT" ? "CONSENT_UPDATED" : "CONSENT_REVOKED" };
  }
  return {
    from: current.status,
    to,
    sessionsBecomeStale: true,
    emitSyncEvent: true,
    syncEventType: action === "GRANT" ? "CONSENT_UPDATED" : "CONSENT_REVOKED",
  };
}

export function isEssential(purpose: ConsentPurpose): boolean {
  return ESSENTIAL_PURPOSES.includes(purpose);
}

/**
 * Scenario D rule (spec section 10): when consent cannot be verified
 * (consent service unavailable), marketing processing must fail CLOSED,
 * while unrelated transaction processing continues — and payment integrity
 * controls themselves never fail open.
 */
export function marketingProcessingAllowed(args: {
  consentStatus: ConsentStatus | null; // null = could not be verified
  consentServiceAvailable: boolean;
}): boolean {
  if (!args.consentServiceAvailable) return false;
  return args.consentStatus === "GRANTED";
}

export interface PaymentIntegrityChecks {
  authenticationEnforced: boolean;
  paymentVerificationEnforced: boolean;
  fraudControlsEnforced: boolean;
  orderIntegrityEnforced: boolean;
}

/** Payments never fail open, regardless of consent/marketing state. */
export function evaluateTransactionAllowed(args: {
  authenticated: boolean;
  paymentVerified: boolean;
  fraudCheckPassed: boolean;
  orderIntegrityOk: boolean;
}): { allowed: boolean; checks: PaymentIntegrityChecks } {
  const checks: PaymentIntegrityChecks = {
    authenticationEnforced: true,
    paymentVerificationEnforced: true,
    fraudControlsEnforced: true,
    orderIntegrityEnforced: true,
  };
  const allowed = args.authenticated && args.paymentVerified && args.fraudCheckPassed && args.orderIntegrityOk;
  return { allowed, checks };
}

/** Compare a session's claim snapshot against central consent truth. */
export function claimsAreStale(
  snapshot: Partial<Record<ConsentPurpose, ConsentStatus>>,
  central: Partial<Record<ConsentPurpose, ConsentStatus>>,
): boolean {
  return (Object.keys(central) as ConsentPurpose[]).some((p) => snapshot[p] !== central[p]);
}
