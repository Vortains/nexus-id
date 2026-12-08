export type ModuleId =
  | "admin"
  | "portal"
  | "consent"
  | "ecosystem"
  | "audit"
  | "simulator"
  | "oidc"
  | "dicbn"
  | "dramahits"
  | "pasargames";

export const DEMO_MODULES: { id: ModuleId; label: string; blurb: string }[] = [
  { id: "admin", label: "Admin Console", blurb: "Identity management console: accounts, derived tiers, registry statistics." },
  { id: "portal", label: "My NEXUS-ID", blurb: "The consumer portal: profile, membership, privacy & consent, sessions." },
  { id: "consent", label: "Consent Hub & Anti-Desync", blurb: "The central consent registry, sync fan-out, retries, and the dead-letter queue." },
  { id: "ecosystem", label: "Ecosystem View", blurb: "One identity across diCBN, DramaHits, and PasarGames.id — entitlements side by side." },
  { id: "audit", label: "Audit & Operations", blurb: "Demonstration audit records and operational indicators derived from demo state." },
  { id: "simulator", label: "Integration Simulator", blurb: "Simulated vendor conditions — timeout, unavailable, invalid response — and their safe failure behavior." },
  { id: "oidc", label: "OIDC Provider", blurb: "Authorization Code + PKCE flow, consent gating, and synthetic token claims." },
  { id: "dicbn", label: "diCBN Client", blurb: "The ISP portal as a federated client of the shared identity." },
  { id: "dramahits", label: "DramaHits Client", blurb: "The streaming service as a federated client of the shared identity." },
  { id: "pasargames", label: "PasarGames Client", blurb: "The games marketplace as a federated client of the shared identity." },
];

export function isModuleId(value: string): value is ModuleId {
  return DEMO_MODULES.some((m) => m.id === value);
}
