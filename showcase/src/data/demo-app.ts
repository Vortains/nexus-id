/**
 * PUBLIC DEMO data and derivations.
 *
 * Everything in this module is deterministic demonstration data for the
 * public interactive demo. It is NOT connected to the NEXUS-ID core
 * database (SQLite or PostgreSQL), contains no real user records, no real
 * credentials, and no real tokens. Identifiers, hashes, and token values
 * are synthetic and labeled as such in the UI.
 *
 * The derivations mirror the core application's documented rules:
 * identity status, customer relationship, and entitlement stay separate;
 * tiers are derived, never assigned; consent decisions fail closed.
 */

export type DemoServiceId = "dicbn" | "dramahits" | "pasargames";

export type CbnRelationship = "ACTIVE" | "SUSPENDED" | "NONE";
export type IdentityStatus = "GUEST" | "VERIFIED";

export interface DemoUser {
  id: string;
  name: string;
  role: "ADMIN" | "USER";
  identity: IdentityStatus;
  cbn: CbnRelationship;
  /** Masked, fictional contact details for display only. */
  emailMasked: string;
  phoneMasked: string;
  memberSince: string;
}

export const demoUsers: DemoUser[] = [
  {
    id: "demo-admin",
    name: "Nadia Prameswari (Demo Admin)",
    role: "ADMIN",
    identity: "VERIFIED",
    cbn: "NONE",
    emailMasked: "na***@demo.nexus-id.example",
    phoneMasked: "+62 8** **** 0101",
    memberSince: "2025-01-12",
  },
  {
    id: "demo-sari",
    name: "Sari Wulandari (Demo)",
    role: "USER",
    identity: "VERIFIED",
    cbn: "ACTIVE",
    emailMasked: "sa***@demo.nexus-id.example",
    phoneMasked: "+62 8** **** 0202",
    memberSince: "2025-03-08",
  },
  {
    id: "demo-bima",
    name: "Bima Aditya (Demo)",
    role: "USER",
    identity: "VERIFIED",
    cbn: "NONE",
    emailMasked: "bi***@demo.nexus-id.example",
    phoneMasked: "+62 8** **** 0303",
    memberSince: "2025-06-21",
  },
  {
    id: "demo-rani",
    name: "Rani Kusuma (Demo)",
    role: "USER",
    identity: "VERIFIED",
    cbn: "SUSPENDED",
    emailMasked: "ra***@demo.nexus-id.example",
    phoneMasked: "+62 8** **** 0404",
    memberSince: "2024-11-02",
  },
  {
    id: "demo-guest",
    name: "Guest 7f3a (Demo)",
    role: "USER",
    identity: "GUEST",
    cbn: "NONE",
    emailMasked: "—",
    phoneMasked: "—",
    memberSince: "2025-12-01",
  },
];

/** Tier is always derived from identity + customer relationship. */
export function deriveTier(user: DemoUser): 0 | 1 | 2 {
  if (user.identity === "GUEST") return 0;
  if (user.cbn === "ACTIVE") return 2;
  return 1;
}

export const TIER_LABELS: Record<number, string> = {
  0: "Tier 0 · Guest",
  1: "Tier 1 · Public Account",
  2: "Tier 2 · CBN Fiber Customer",
};

export type ConsentPurpose =
  | "SSO_AUTHENTICATION"
  | "PROFILE_LINKING"
  | "MARKETING_COMMUNICATION";

export const CONSENT_PURPOSES: { id: ConsentPurpose; label: string; blurb: string }[] = [
  {
    id: "SSO_AUTHENTICATION",
    label: "SSO Authentication",
    blurb: "Use this NEXUS-ID identity to sign in to diCBN, DramaHits, and PasarGames.id.",
  },
  {
    id: "PROFILE_LINKING",
    label: "Profile Linking",
    blurb: "Share the verified profile (name, contact) with linked services.",
  },
  {
    id: "MARKETING_COMMUNICATION",
    label: "Marketing Communication",
    blurb: "Receive offers and campaigns. Fails closed: denied whenever this consent is revoked or cannot be verified.",
  },
];

export type ConsentState = Record<string, Record<ConsentPurpose, boolean>>;

export const initialConsents: ConsentState = {
  "demo-admin": { SSO_AUTHENTICATION: true, PROFILE_LINKING: true, MARKETING_COMMUNICATION: false },
  "demo-sari": { SSO_AUTHENTICATION: true, PROFILE_LINKING: true, MARKETING_COMMUNICATION: true },
  "demo-bima": { SSO_AUTHENTICATION: true, PROFILE_LINKING: false, MARKETING_COMMUNICATION: false },
  "demo-rani": { SSO_AUTHENTICATION: true, PROFILE_LINKING: true, MARKETING_COMMUNICATION: false },
  "demo-guest": { SSO_AUTHENTICATION: false, PROFILE_LINKING: false, MARKETING_COMMUNICATION: false },
};

export interface DemoService {
  id: DemoServiceId;
  name: string;
  kind: string;
  clientId: string;
}

export const demoServices: DemoService[] = [
  { id: "dicbn", name: "diCBN", kind: "ISP customer portal (simulated client application)", clientId: "dicbn-demo-client" },
  { id: "dramahits", name: "DramaHits", kind: "Streaming service (simulated client application)", clientId: "dramahits-demo-client" },
  { id: "pasargames", name: "PasarGames.id", kind: "Games marketplace (simulated client application)", clientId: "pasargames-demo-client" },
];

/** Centrally derived entitlement per service — no per-service membership state. */
export function entitlementFor(tier: 0 | 1 | 2, service: DemoServiceId): string {
  const table: Record<DemoServiceId, Record<number, string>> = {
    dicbn: {
      0: "No account access — guest browsing of public pages only",
      1: "Account access; no fiber subscription linked",
      2: "Full fiber account: subscription, invoices, plan changes",
    },
    dramahits: {
      0: "Trailers and free previews only",
      1: "Standard streaming library",
      2: "Premium bundle included with the CBN fiber relationship",
    },
    pasargames: {
      0: "Catalog browsing only; checkout disabled",
      1: "Standard marketplace account",
      2: "Marketplace account with fiber-customer benefits",
    },
  };
  return table[service][tier];
}

export interface AccessDecision {
  allowed: boolean;
  reason: string;
}

/**
 * Fail-closed access decision, mirroring the core rule set: a capability
 * is allowed only when the required consent is currently granted in the
 * central registry. Anything unverifiable or revoked is a denial.
 */
export function accessDecision(args: {
  user: DemoUser;
  consents: Record<ConsentPurpose, boolean>;
  purpose: ConsentPurpose;
}): AccessDecision {
  const tier = deriveTier(args.user);
  if (args.purpose === "SSO_AUTHENTICATION") {
    if (tier === 0) return { allowed: false, reason: "Guests have no sign-in identity to federate (Tier 0)." };
    if (!args.consents.SSO_AUTHENTICATION)
      return { allowed: false, reason: "SSO Authentication consent is revoked — federation is denied, fail-closed." };
    return { allowed: true, reason: "SSO Authentication consent is granted in the central registry." };
  }
  if (args.purpose === "PROFILE_LINKING") {
    if (!args.consents.PROFILE_LINKING)
      return { allowed: false, reason: "Profile Linking consent is not granted — profile fields stay at the provider." };
    return { allowed: true, reason: "Profile Linking consent is granted — verified profile fields may be shared." };
  }
  if (!args.consents.MARKETING_COMMUNICATION)
    return { allowed: false, reason: "Marketing Communication consent is revoked or unverifiable — marketing is denied, fail-closed." };
  return { allowed: true, reason: "Marketing Communication consent is currently granted in the central registry." };
}

/** Synthetic claims an OIDC client would receive for this user right now. */
export function claimsFor(user: DemoUser, consents: Record<ConsentPurpose, boolean>) {
  const tier = deriveTier(user);
  const claims: Record<string, unknown> = {
    iss: "https://demo.nexus-id.example/oidc (synthetic issuer)",
    sub: `demo-sub-${user.id.replace("demo-", "")}`,
    aud: "demo-client",
    iat: 1796700000,
    exp: 1796700600,
    auth_time: 1796699900,
    "nexus:tier": tier,
    "nexus:identity_status": user.identity,
    "nexus:cbn_relationship": user.cbn,
  };
  if (consents.PROFILE_LINKING) {
    claims.name = user.name;
    claims.email = user.emailMasked;
    claims.email_verified = user.identity === "VERIFIED";
  }
  if (consents.MARKETING_COMMUNICATION) {
    claims["nexus:marketing_opt_in"] = true;
  }
  return claims;
}

/** Deterministic synthetic hex (FNV-1a) — demo display only, not cryptography. */
export function syntheticHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < input.length; i++) {
    h1 = Math.imul(h1 ^ input.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + input.charCodeAt(i), 0x85ebca6b) >>> 0;
  }
  return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).repeat(4).slice(0, 64);
}

/* ------------------------------------------------------------------ */
/* Integration Simulator + anti-desync demonstration model             */
/* ------------------------------------------------------------------ */

export type IntegrationMode = "NORMAL" | "TIMEOUT" | "UNAVAILABLE" | "INVALID_RESPONSE";

export const INTEGRATION_MODES: { id: IntegrationMode; label: string; blurb: string }[] = [
  { id: "NORMAL", label: "Normal", blurb: "Vendors respond correctly and on time." },
  { id: "TIMEOUT", label: "Timeout", blurb: "Vendor calls exceed the deadline; bounded retries with backoff apply." },
  { id: "UNAVAILABLE", label: "Unavailable", blurb: "Vendor endpoints are down; operations fail safely and are queued for replay." },
  { id: "INVALID_RESPONSE", label: "Invalid response", blurb: "Vendors return malformed payloads; responses are rejected and treated as unverified (fail-closed)." },
];

export type SyncStatus = "DELIVERED" | "DELIVERED_AFTER_RETRY" | "FAILED" | "DLQ";

export interface SyncOutcome {
  status: SyncStatus;
  attempts: number;
}

/**
 * Deterministic per-service delivery outcome for a consent sync fan-out
 * under a given simulated vendor condition — the anti-desync model:
 * retries are bounded, failures are visible, and poison events land in
 * the dead-letter queue instead of being silently dropped.
 */
export function syncOutcomesFor(mode: IntegrationMode): Record<DemoServiceId, SyncOutcome> {
  switch (mode) {
    case "NORMAL":
      return {
        dicbn: { status: "DELIVERED", attempts: 1 },
        dramahits: { status: "DELIVERED", attempts: 1 },
        pasargames: { status: "DELIVERED", attempts: 1 },
      };
    case "TIMEOUT":
      return {
        dicbn: { status: "DELIVERED_AFTER_RETRY", attempts: 3 },
        dramahits: { status: "DELIVERED_AFTER_RETRY", attempts: 2 },
        pasargames: { status: "FAILED", attempts: 3 },
      };
    case "UNAVAILABLE":
      return {
        dicbn: { status: "FAILED", attempts: 3 },
        dramahits: { status: "FAILED", attempts: 3 },
        pasargames: { status: "DLQ", attempts: 3 },
      };
    case "INVALID_RESPONSE":
      return {
        dicbn: { status: "DLQ", attempts: 1 },
        dramahits: { status: "DELIVERED", attempts: 1 },
        pasargames: { status: "DLQ", attempts: 1 },
      };
  }
}

export interface VendorOutcome {
  ok: boolean;
  title: string;
  detail: string;
}

/** Deterministic outcome of a simulated vendor call under a mode. */
export function vendorOutcome(mode: IntegrationMode, action: "OTP" | "CBN_VERIFY"): VendorOutcome {
  const what = action === "OTP" ? "OTP delivery via the WhatsApp vendor (simulated)" : "CBN subscription verification (simulated)";
  switch (mode) {
    case "NORMAL":
      return { ok: true, title: "Succeeded", detail: `${what} completed. The result is applied to the demo state.` };
    case "TIMEOUT":
      return { ok: false, title: "Timed out", detail: `${what} exceeded its deadline after bounded retries. Nothing was applied; the demo state is unchanged and no success is claimed.` };
    case "UNAVAILABLE":
      return { ok: false, title: "Vendor unavailable", detail: `${what} could not reach the vendor. The operation fails safely and would be queued for replay in the real system.` };
    case "INVALID_RESPONSE":
      return { ok: false, title: "Invalid response rejected", detail: `${what} returned a malformed payload. The response was rejected and treated as unverified — fail-closed, nothing applied.` };
  }
}

export interface DemoAuditEvent {
  seq: number;
  time: string;
  actor: string;
  action: string;
  detail: string;
  hash: string;
}

export const seedAuditEvents: DemoAuditEvent[] = [
  { seq: 1, time: "09:00:04", actor: "system (demo)", action: "IDENTITY_VERIFIED", detail: "Demo identity verification completed for demo-sari", hash: syntheticHash("demo-audit-1") },
  { seq: 2, time: "09:00:05", actor: "demo-sari", action: "CONSENT_GRANTED", detail: "MARKETING_COMMUNICATION granted in the central registry (demo)", hash: syntheticHash("demo-audit-2") },
  { seq: 3, time: "09:01:12", actor: "demo-sari", action: "OIDC_AUTHORIZE", detail: "Authorization Code + PKCE S256 issued for dramahits-demo-client (demo)", hash: syntheticHash("demo-audit-3") },
  { seq: 4, time: "09:02:47", actor: "demo-rani", action: "CBN_RELATIONSHIP_SUSPENDED", detail: "CBN relationship SUSPENDED — derived tier dropped 2 → 1 everywhere (demo)", hash: syntheticHash("demo-audit-4") },
  { seq: 5, time: "09:03:19", actor: "demo-bima", action: "CONSENT_REVOKED", detail: "PROFILE_LINKING revoked — clients stop receiving profile claims (demo)", hash: syntheticHash("demo-audit-5") },
  { seq: 6, time: "09:04:02", actor: "system (demo)", action: "ENTITLEMENT_DERIVED", detail: "Entitlements recomputed centrally; no per-service membership state (demo)", hash: syntheticHash("demo-audit-6") },
];
