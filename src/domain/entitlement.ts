import type { Entitlement, IdentitySnapshot, RelationshipSnapshot, Tier } from "./types";

/**
 * Tier model (spec section 9): identity status, customer relationship and
 * service entitlement are SEPARATE concepts. Tier is *derived*, never stored
 * as an identity type and never assigned by the client.
 *
 * - Tier 0: anonymous guest (no registered provider).
 * - Tier 1: registered public account (WhatsApp or Email provider present).
 * - Tier 2: Tier 1 + an ACTIVE CBN fiber customer relationship that was
 *   verified server-side.
 */
export function deriveTier(identity: IdentitySnapshot, relationship: RelationshipSnapshot): Tier {
  const registered = identity.providers.some((p) => p === "WHATSAPP" || p === "EMAIL");
  if (!registered) return 0;
  if (isTier2Eligible(identity, relationship)) return 2;
  return 1;
}

export function isTier2Eligible(identity: IdentitySnapshot, relationship: RelationshipSnapshot): boolean {
  const registered = identity.providers.some((p) => p === "WHATSAPP" || p === "EMAIL");
  return (
    registered &&
    relationship.type === "CBN_FIBER" &&
    relationship.status === "ACTIVE" &&
    relationship.verifiedByServer === true
  );
}

const BASE_ENTITLEMENTS: Entitlement[] = [
  { code: "BASIC_BROWSING", label: "Basic access to ecosystem services", service: "ECOSYSTEM", grantedBy: "GUEST_ACCESS" },
];

const TIER1_ENTITLEMENTS: Entitlement[] = [
  { code: "WATCHLIST", label: "DramaHits watchlist and preferences", service: "DRAMAHITS", grantedBy: "PUBLIC_ACCOUNT" },
  { code: "GAME_UID_LINK", label: "PasarGames.id game UID association", service: "PASARGAMES", grantedBy: "PUBLIC_ACCOUNT" },
  { code: "TX_HISTORY", label: "Transaction history", service: "ECOSYSTEM", grantedBy: "PUBLIC_ACCOUNT" },
  { code: "LOYALTY", label: "Loyalty account", service: "ECOSYSTEM", grantedBy: "PUBLIC_ACCOUNT" },
];

const TIER2_ENTITLEMENTS: Entitlement[] = [
  { code: "CROSS_PLATFORM_SSO", label: "Cross-platform SSO", service: "ECOSYSTEM", grantedBy: "CBN_SUBSCRIPTION" },
  { code: "DRAMAHITS_VIP", label: "DramaHits VIP entitlement", service: "DRAMAHITS", grantedBy: "CBN_SUBSCRIPTION" },
  { code: "PASARGAMES_EXCLUSIVE", label: "Exclusive PasarGames.id benefits", service: "PASARGAMES", grantedBy: "CBN_SUBSCRIPTION" },
  { code: "SPEED_BOOST_50", label: "diCBN Speed Boost +50 Mbps", service: "DICBN", grantedBy: "CBN_SUBSCRIPTION" },
];

export function deriveEntitlements(identity: IdentitySnapshot, relationship: RelationshipSnapshot): Entitlement[] {
  const tier = deriveTier(identity, relationship);
  if (tier === 0) return [...BASE_ENTITLEMENTS];
  if (tier === 1) return [...BASE_ENTITLEMENTS, ...TIER1_ENTITLEMENTS];
  return [...BASE_ENTITLEMENTS, ...TIER1_ENTITLEMENTS, ...TIER2_ENTITLEMENTS];
}

/**
 * Guard used by the server before any Tier 2 activation. A client request that
 * merely *claims* an active subscription (verifiedByServer=false) is rejected.
 */
export function assertTier2ActivationAllowed(
  identity: IdentitySnapshot,
  relationship: RelationshipSnapshot,
): { ok: true } | { ok: false; reason: string } {
  if (!identity.providers.some((p) => p === "WHATSAPP" || p === "EMAIL")) {
    return { ok: false, reason: "A registered Tier 1 account is required before Tier 2 activation." };
  }
  if (relationship.type !== "CBN_FIBER") return { ok: false, reason: "No CBN customer relationship exists." };
  if (!relationship.verifiedByServer) {
    return { ok: false, reason: "CBN subscription has not been verified server-side. Client claims are not accepted." };
  }
  if (relationship.status !== "ACTIVE") return { ok: false, reason: "CBN subscription is not ACTIVE." };
  return { ok: true };
}
