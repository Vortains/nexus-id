// Shared domain types. Status values are string unions enforced at the domain
// layer; Prisma/SQLite stores them as strings (documented in docs/database-schema.md).

export const IDENTITY_STATUSES = ["ANONYMOUS", "REGISTERED", "VERIFIED"] as const;
export type IdentityStatus = (typeof IDENTITY_STATUSES)[number];

export const PROVIDER_TYPES = ["GUEST_DEVICE", "WHATSAPP", "EMAIL", "CBN_ID"] as const;
export type ProviderType = (typeof PROVIDER_TYPES)[number];

export const RELATIONSHIP_TYPES = ["NONE", "CBN_FIBER"] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const RELATIONSHIP_STATUSES = ["PENDING_VERIFICATION", "ACTIVE", "SUSPENDED", "TERMINATED"] as const;
export type RelationshipStatus = (typeof RELATIONSHIP_STATUSES)[number];

export const CONSENT_PURPOSES = ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export const CONSENT_STATUSES = ["GRANTED", "REVOKED", "NOT_SET"] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];

/** Purposes without which the account cannot function at all. Marketing is never essential. */
export const ESSENTIAL_PURPOSES: ConsentPurpose[] = ["SSO_AUTHENTICATION"];

export const SESSION_STATUSES = ["ACTIVE", "REVOKED", "EXPIRED"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const SYNC_EVENT_STATUSES = ["PENDING", "PROCESSING", "PROCESSED", "FAILED", "DEAD_LETTER"] as const;
export type SyncEventStatus = (typeof SYNC_EVENT_STATUSES)[number];

export const SYNC_EVENT_TYPES = [
  "CONSENT_UPDATED",
  "CONSENT_REVOKED",
  "PROFILE_LINKED",
  "TIER_CHANGED",
  "SESSION_REVOKED",
  "ENTITLEMENT_UPDATED",
] as const;
export type SyncEventType = (typeof SYNC_EVENT_TYPES)[number];

export const DOWNSTREAM_SERVICES = ["DRAMAHITS", "PASARGAMES", "DICBN_MARKETING", "DICBN_TRANSACTIONS"] as const;
export type DownstreamService = (typeof DOWNSTREAM_SERVICES)[number];

export const AUDIT_EVENT_TYPES = [
  "AUTH_GUEST", "AUTH_OTP_REQUESTED", "AUTH_OTP_VERIFIED", "AUTH_OTP_FAILED", "AUTH_EMAIL",
  "AUTH_CBN", "ACCOUNT_CREATED", "ACCOUNT_LINKED", "ACCOUNT_UNLINKED", "IDENTITY_VERIFIED", "TIER_TRANSITION", "PROFILE_UPDATED",
  "CONSENT_UPDATED", "CONSENT_REVOKED", "SESSION_CREATED", "SESSION_REVOKED", "SESSION_REVALIDATED",
  "SYNC_EVENT_CREATED", "SYNC_EVENT_PROCESSED", "SYNC_EVENT_FAILED", "SYNC_EVENT_DLQ", "SYNC_EVENT_REPLAYED",
  "ADMIN_ACTION", "SERVICE_TOGGLED",
  // V2 additions
  "AUTH_DEMO_LOGIN", "AUTH_SIGNOUT", "SESSION_EXPIRED", "SIMULATION_MODE_CHANGED", "SIMULATION_CALL",
  "AUDIT_INTEGRITY_VERIFIED", "ACCESS_DENIED",
] as const;
export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

/** Stored account role. Resolved server-side from the account record of the
 *  authenticated session — never from a client-supplied value (V2 / F-01). */
export const USER_ROLES = ["USER", "ADMIN"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** The six simulated vendor integrations controlled by the Integration Simulator (Phase 3). */
export const SIMULATED_INTEGRATIONS = [
  "WHATSAPP_OTP", "FIREBASE_AUTH", "CBN_VERIFICATION", "DICBN", "DRAMAHITS", "PASARGAMES",
] as const;
export type SimulatedIntegration = (typeof SIMULATED_INTEGRATIONS)[number];

/** Failure-injection modes for the simulator. RECOVERED is not a mode: setting
 *  NORMAL after a fault mode is the recovery action and is logged as such. */
export const SIMULATION_MODES = ["NORMAL", "TIMEOUT", "UNAVAILABLE", "INVALID_RESPONSE"] as const;
export type SimulationMode = (typeof SIMULATION_MODES)[number];

export const SIMULATION_OUTCOMES = ["SUCCESS", "TIMEOUT", "UNAVAILABLE", "INVALID_RESPONSE"] as const;
export type SimulationOutcome = (typeof SIMULATION_OUTCOMES)[number];

export type Tier = 0 | 1 | 2;

export interface IdentitySnapshot {
  identityStatus: IdentityStatus;
  providers: ProviderType[];
}

export interface RelationshipSnapshot {
  type: RelationshipType;
  status: RelationshipStatus;
  /** Server-side verification flag. The client can never set this directly. */
  verifiedByServer: boolean;
}

export interface Entitlement {
  code: string;
  label: string;
  service: string;
  grantedBy: "GUEST_ACCESS" | "PUBLIC_ACCOUNT" | "CBN_SUBSCRIPTION";
}
