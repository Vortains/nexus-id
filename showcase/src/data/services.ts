/**
 * Live Product Experience data: the real NEXUS-ID topology.
 *
 * Ports and routes were verified against the repository in the Step-0
 * audit (scripts/run-all.mjs probes; src/app page inventory). Every link
 * target below is a route that exists in the core application.
 */

export const APP_BASE = "http://localhost:3100";
export const IDP_BASE = "http://localhost:4100";
export const DICBN_BASE = "http://localhost:4101";
export const DRAMAHITS_BASE = "http://localhost:4102";
export const PASARGAMES_BASE = "http://localhost:4103";

export type ServiceId = "app" | "idp" | "dicbn" | "dramahits" | "pasargames";

export interface ProbedService {
  id: ServiceId;
  name: string;
  role: string;
  baseUrl: string;
  /** Server-side probe target (never called from the browser directly). */
  healthUrl: string;
}

export const probedServices: ProbedService[] = [
  { id: "app", name: "NEXUS-ID Application", role: "Identity console, consumer portal, ecosystem, ops", baseUrl: APP_BASE, healthUrl: `${APP_BASE}/api/health` },
  { id: "idp", name: "OIDC Provider", role: "Federated sign-on issuer", baseUrl: IDP_BASE, healthUrl: `${IDP_BASE}/health` },
  { id: "dicbn", name: "diCBN Client", role: "Simulated OIDC client application", baseUrl: DICBN_BASE, healthUrl: `${DICBN_BASE}/health` },
  { id: "dramahits", name: "DramaHits Client", role: "Simulated OIDC client application", baseUrl: DRAMAHITS_BASE, healthUrl: `${DRAMAHITS_BASE}/health` },
  { id: "pasargames", name: "PasarGames.id Client", role: "Simulated OIDC client application", baseUrl: PASARGAMES_BASE, healthUrl: `${PASARGAMES_BASE}/health` },
];

export type ServiceStatus = "up" | "down";

/**
 * How this showcase instance relates to the core topology:
 * - "local": the core is expected on this machine (competition topology);
 *   services are probed and launch links point at the resolved base URLs.
 * - "not-connected": a public deployment (e.g. Vercel) with no core base
 *   URLs configured. The core is never probed at a meaningless address and
 *   never claimed to be running; launch links are disabled, not faked.
 */
export type CoreMode = "local" | "not-connected";

export interface ServiceStatusEntry {
  id: ServiceId;
  status: ServiceStatus;
  httpStatus: number | null;
  latencyMs: number | null;
}

export interface StatusResponse {
  checkedAt: string;
  services: ServiceStatusEntry[];
  /** Deployment mode resolved server-side; absent in older payloads. */
  mode?: CoreMode;
  /** Base URL per service as resolved server-side (defaults: localhost). */
  bases?: Record<ServiceId, string>;
}

export interface LaunchLink {
  label: string;
  path: string;
  note?: string;
}

export interface LaunchCard {
  id: string;
  service: ServiceId;
  title: string;
  description: string;
  links: LaunchLink[];
  requiresAdmin?: boolean;
}

export const launchCards: LaunchCard[] = [
  {
    id: "admin-console",
    service: "app",
    title: "Admin Identity Management Console",
    description:
      "The operator's view of the central registry: accounts across all three tiers, identity verification, CBN linking, session revocation, and the overview dashboard whose statistics are derived from live application state.",
    requiresAdmin: true,
    links: [
      { label: "Overview dashboard", path: "/" },
      { label: "Accounts & tiers", path: "/accounts" },
      { label: "Authentication portal", path: "/auth", note: "Demo switcher lives here in development profile" },
    ],
  },
  {
    id: "consumer-portal",
    service: "app",
    title: "My NEXUS-ID — Consumer Portal",
    description:
      "The account holder's own surface: personal overview, profile, connected accounts, privacy & consent, security & sessions, and membership & benefits. Every page is scoped to the signed-in session — there is no user-ID parameter to tamper with.",
    links: [
      { label: "Portal overview", path: "/my" },
      { label: "Profile", path: "/my/profile" },
      { label: "Connected accounts", path: "/my/accounts" },
      { label: "Privacy & consent", path: "/my/privacy" },
      { label: "Security & sessions", path: "/my/security" },
      { label: "Membership & benefits", path: "/my/membership" },
    ],
  },
  {
    id: "consent-sync",
    service: "app",
    title: "Consent Hub & Anti-Desync Center",
    description:
      "The central consent registry and the synchronization machinery behind it: outbox events, retries with backoff, the dead-letter queue, and authorized replay. Revoke marketing here and watch the effect propagate to the clients.",
    requiresAdmin: true,
    links: [
      { label: "Granular Consent Hub", path: "/consent" },
      { label: "Anti-Desync Control Center", path: "/sync" },
    ],
  },
  {
    id: "ecosystem",
    service: "app",
    title: "Ecosystem View",
    description:
      "diCBN, DramaHits, and PasarGames.id as the user experiences them — three services reading one identity and one set of centrally derived entitlements. Suspend the CBN relationship and Tier 2 disappears here and in every client at once.",
    links: [{ label: "Open /ecosystem", path: "/ecosystem" }],
  },
  {
    id: "audit-ops",
    service: "app",
    title: "Audit Log & Operations Dashboard",
    description:
      "The hash-chained audit trail with in-app chain verification, plus the live /ops dashboard: five-service health, session counts, sync and DLQ state, chain status, simulator modes, and recent structured errors — all probed or counted live.",
    requiresAdmin: true,
    links: [
      { label: "Architecture & Audit Log", path: "/audit" },
      { label: "Operations dashboard", path: "/ops" },
      { label: "Architecture page", path: "/architecture" },
    ],
  },
  {
    id: "simulator",
    service: "app",
    title: "Integration Simulator",
    description:
      "The labeled simulation boundary. Force TIMEOUT, UNAVAILABLE, or INVALID_RESPONSE modes on the six simulated integrations and observe real OTP, CBN, and downstream flows react — with request/response inspection and correlation IDs.",
    requiresAdmin: true,
    links: [{ label: "Open the simulator", path: "/simulator" }],
  },
  {
    id: "idp",
    service: "idp",
    title: "OIDC Provider",
    description:
      "The real identity provider. Its discovery document is the contract every client follows: authorization, token, userinfo, JWKS, revocation, and introspection endpoints, RS256 signing, PKCE S256 only.",
    links: [
      { label: "Discovery document", path: "/.well-known/openid-configuration" },
      { label: "JWKS", path: "/jwks" },
    ],
  },
  {
    id: "client-dramahits",
    service: "dramahits",
    title: "DramaHits (OIDC client)",
    description:
      "Start the federated journey here: sign in through NEXUS-ID and land back with identity, tier, entitlements, and marketing status rendered from the provider's responses. Simulated client application; the protocol is real.",
    links: [{ label: "Open DramaHits", path: "/" }],
  },
  {
    id: "client-pasargames",
    service: "pasargames",
    title: "PasarGames.id (OIDC client)",
    description:
      "Open this after DramaHits: you arrive already signed in. That silent SSO — no password, no second login — is the federation working, not a mockup.",
    links: [{ label: "Open PasarGames.id", path: "/" }],
  },
  {
    id: "client-dicbn",
    service: "dicbn",
    title: "diCBN (OIDC client)",
    description:
      "The third SSO leg, and the service whose customer relationship drives Tier 2. Same identity, same entitlements, same consent decisions as the other two clients.",
    links: [{ label: "Open diCBN", path: "/" }],
  },
];

export const START_COMMAND = "node scripts/run-all.mjs";
export const START_INSTRUCTION =
  "From the core repository root (~/workspace/nexus-id), start the full five-process topology. The orchestrator validates the canonical environment profile, starts every process, and reports READY only when all five health probes pass.";
