/**
 * Architecture model for the Interactive Architecture Explorer.
 *
 * Components and flows describe the system as documented in
 * docs/architecture.md and competition/final-evidence-package.md §3.
 * `kind: "simulated"` marks components whose transport is a labeled
 * simulation; everything else is implemented and verified.
 */

export type ComponentKind = "verified" | "simulated";

export interface ArchComponent {
  id: string;
  name: string;
  short: string;
  layer: "clients" | "federation" | "core" | "data";
  kind: ComponentKind;
  responsibility: string;
  boundary: string;
  details: string[];
}

export interface ArchFlow {
  id: string;
  from: string;
  to: string;
  direction: string;
  label: string;
  description: string;
  kind: ComponentKind;
}

export const archComponents: ArchComponent[] = [
  {
    id: "dramahits",
    name: "DramaHits Client",
    short: "DramaHits",
    layer: "clients",
    kind: "simulated",
    responsibility:
      "A simulated client application (port 4102) standing in for the DramaHits streaming service. It holds no membership state of its own: it starts the OIDC flow, receives the callback, and renders identity, tier, entitlements, and marketing status exactly as NEXUS-ID returns them.",
    boundary:
      "Untrusted relying party. It can request scopes, but NEXUS-ID decides what enters a grant — the marketing scope is admitted only if central consent is GRANTED at grant time.",
    details: [
      "Real openid-client 6.9.1 Authorization Code flow with PKCE S256, state, and nonce",
      "Own client ID, secret, callback URL, process, and host-only session cookie",
      "Cross-client code binding is enforced: PasarGames credentials cannot redeem a DramaHits code",
    ],
  },
  {
    id: "pasargames",
    name: "PasarGames.id Client",
    short: "PasarGames",
    layer: "clients",
    kind: "simulated",
    responsibility:
      "A simulated client application (port 4103) for the PasarGames.id marketplace. Its role in the federation is to prove single sign-on: a user already authenticated via another client arrives signed in, with entitlements derived centrally.",
    boundary:
      "Untrusted relying party. It never stores or edits entitlement state; every entitlement it displays was computed by NEXUS-ID at read time.",
    details: [
      "SSO leg of the 16-step final journey: no second login after DramaHits",
      "Consent revocation at NEXUS-ID is visible here at the next userinfo read — claims are recomputed live",
    ],
  },
  {
    id: "dicbn",
    name: "diCBN Client",
    short: "diCBN",
    layer: "clients",
    kind: "simulated",
    responsibility:
      "A simulated client application (port 4101) for diCBN, the internet-service side of the ecosystem. It is both an OIDC relying party and the surface where the CBN customer relationship (the Tier 2 source) is represented.",
    boundary:
      "Untrusted relying party for identity; the CBN subscription check itself happens server-side inside NEXUS-ID, never in the client.",
    details: [
      "Completes the third SSO leg of the final journey without re-login",
      "When the CBN relationship becomes SUSPENDED, Tier 2 entitlements disappear here and everywhere else at once — there is one derivation, not three copies",
    ],
  },
  {
    id: "oidc-provider",
    name: "OIDC Provider",
    short: "OIDC Provider :4100",
    layer: "federation",
    kind: "verified",
    responsibility:
      "The real OpenID Connect provider (oidc-provider 9.16.1, issuer http://localhost:4100). It issues authorization codes, ID tokens (RS256), opaque access tokens, and rotating refresh tokens, and serves discovery, JWKS, userinfo, revocation (RFC 7009), and introspection (RFC 7662).",
    boundary:
      "The authentication boundary. Only Authorization Code Flow with PKCE S256 is enabled; the implicit flow is refused. Redirect URIs match exactly; state and nonce are validated; ID-token signatures verify against JWKS.",
    details: [
      "Authorization code TTL 60 s, single-use; access/ID token TTL 10 min; refresh token 7 days with rotation",
      "Replay of a consumed refresh token revokes the entire grant family",
      "State is durable via a Prisma adapter (ADR-0014): restart or SIGKILL loses no codes, grants, or revocations",
      "It reads the same NEXUS-ID session cookie (host-scoped, not port-bound) — that is what makes cross-client SSO work",
    ],
  },
  {
    id: "nexus-core",
    name: "NEXUS-ID Core",
    short: "NEXUS-ID Core :3100",
    layer: "core",
    kind: "verified",
    responsibility:
      "The central identity and policy authority: a modular monolith (Next.js 14 App Router) holding the identity registry, server-side sessions, the three-tier derivation, and the admin console, consumer portal, ecosystem view, and operations dashboard.",
    boundary:
      "The authorization boundary for the whole ecosystem. Actors are resolved from server-issued sessions (F-01); admin surfaces require an authenticated ADMIN session (F-03); every consumer API is scoped to the session's own user ID.",
    details: [
      "Identity status, customer relationship, and entitlement are separate concepts; tiers are derived server-side, never assigned by a client",
      "Tier 0 Guest → Tier 1 Public Account → Tier 2 CBN Fiber Customer (requires server-side CBN verification)",
      "Demo surfaces are structurally excluded from the production build (60 vs 62 routes, ADR-0016)",
    ],
  },
  {
    id: "consent-service",
    name: "Consent & Entitlement Services",
    short: "Consent / Entitlements",
    layer: "core",
    kind: "verified",
    responsibility:
      "The central consent registry — the single source of truth for the three independent purposes (SSO Authentication, Profile Linking, Marketing Communication) — and the entitlement derivation that reads it. Consent history is append-only and hash-chained; synchronization runs through an idempotent outbox with backoff, dead-letter queue, and admin replay.",
    boundary:
      "Policy boundary. Tokens and client state never override the central registry: claims are recomputed live at userinfo, and marketing fails closed (DISABLED_FAIL_CLOSED) when consent is revoked or cannot be verified — while payment/transaction integrity controls remain independently enforced.",
    details: [
      "Consent changes are versioned with immutable history and produce synchronization events",
      "Revoking Marketing Communication marks session claims STALE and blocks marketing immediately",
      "Concurrent consent writes are serialized safely on PostgreSQL (F-12/F-13 fixes)",
    ],
  },
  {
    id: "audit-observability",
    name: "Audit & Observability",
    short: "Audit / Ops",
    layer: "core",
    kind: "verified",
    responsibility:
      "The hash-chained audit trail and consent history, Ed25519-signed external checkpoints with an independent verifier, structured JSON logging with correlation IDs and structural credential redaction, and the live operations dashboard at /ops (health, readiness, metrics, chain status, simulator modes).",
    boundary:
      "Integrity boundary. Audit endpoints require admin sessions; metrics and ops status are ADMIN-only; logs structurally redact credential-shaped values at any depth — proven by a log scan over a real OTP journey.",
    details: [
      "Audit and consent chains: SHA-256 seq/prevHash/entryHash, verifiable in-app and independently",
      "Signed checkpoints live outside the database; full-chain recomputation attacks are detected by the independent verifier",
      "Health is public liveness; readiness proves database availability (503 when the DB is down)",
    ],
  },
  {
    id: "vendor-transports",
    name: "Vendor Transports (simulated)",
    short: "Vendor transports",
    layer: "core",
    kind: "simulated",
    responsibility:
      "The simulated integration boundary: WhatsApp OTP delivery (Mekari Qontak), Firebase Auth, the CBN core subscription API, email delivery, and downstream delivery. Each sits behind an adapter contract with documented production behavior (timeouts, retries, idempotency, error mapping, fail-closed fallbacks).",
    boundary:
      "Simulation boundary — labeled SIMULATED everywhere. The mechanics behind the seam are real (OTP lifecycle, email token mechanics, outbox delivery pipeline); the transports have never carried a real message. Vendor integrations are NOT VERIFIED.",
    details: [
      "The Integration Simulator page can force NORMAL / TIMEOUT / UNAVAILABLE / INVALID_RESPONSE modes that genuinely change OTP, CBN, and downstream flow behavior",
      "Firebase adapter refuses with a not-configured error when credentials are absent — fail-closed by design",
    ],
  },
  {
    id: "postgresql",
    name: "PostgreSQL",
    short: "PostgreSQL 16",
    layer: "data",
    kind: "verified",
    responsibility:
      "The primary runtime database (ADR-0013): identities, sessions, consent registry and history, audit chain, outbox, and the durable OIDC payload store. SQLite remains only as a development/test adapter.",
    boundary:
      "The data trust boundary. Strict environment profiles refuse to start on the SQLite binding; the OIDC payload store (including refresh-token material) lives here, recorded as an Accepted Risk.",
    details: [
      "Migrations 0001_init + 0002_oidc_payload applied from empty; same seed as the demo database",
      "MVCC removed the SQLite single-writer ceiling: OTP write p95 3,485 ms → 63 ms, consent write 5,032 ms → 134 ms, write errors to 0%",
      "Backup/restore proven, with hash chains re-verified on the restored database",
    ],
  },
];

export const archFlows: ArchFlow[] = [
  { id: "f-dh-idp", from: "dramahits", to: "oidc-provider", direction: "Client → Provider", label: "Authorization request", description: "Authorization Code request with PKCE S256 challenge, state, and nonce. The provider detours to the NEXUS-ID login when no session exists, then resumes.", kind: "verified" },
  { id: "f-pg-idp", from: "pasargames", to: "oidc-provider", direction: "Client → Provider", label: "SSO authorization request", description: "Same flow, no credentials asked: the host-scoped session cookie is already present, so authorization completes silently — genuine cross-client SSO.", kind: "verified" },
  { id: "f-dicbn-idp", from: "dicbn", to: "oidc-provider", direction: "Client → Provider", label: "SSO authorization request", description: "The third SSO leg. diCBN receives the same identity and the same centrally derived entitlements as the other clients.", kind: "verified" },
  { id: "f-idp-core", from: "oidc-provider", to: "nexus-core", direction: "Provider → Core", label: "Session resolution & claims", description: "The provider resolves the actor from the NEXUS-ID session record and reads claims live from the central registry at issuance and at userinfo — never from a cached token snapshot.", kind: "verified" },
  { id: "f-core-consent", from: "nexus-core", to: "consent-service", direction: "Core → Policy", label: "Consent & entitlement decisions", description: "Every entitlement the ecosystem shows is derived here at read time. There is no per-service membership copy that could drift — that is how one revocation takes effect everywhere at once.", kind: "verified" },
  { id: "f-core-audit", from: "nexus-core", to: "audit-observability", direction: "Core → Audit", label: "Append-only audit events", description: "Security-relevant actions append to the hash-chained AuditLog; consent changes append to ConsentHistory. Both chains are anchored to signed external checkpoints.", kind: "verified" },
  { id: "f-core-vendor", from: "nexus-core", to: "vendor-transports", direction: "Core → Vendors", label: "OTP / verification / delivery (SIMULATED transport)", description: "OTP delivery, subscription checks, and downstream delivery cross this boundary through adapters. The transport is simulated and labeled; the lifecycle logic behind it is real and tested.", kind: "simulated" },
  { id: "f-core-db", from: "nexus-core", to: "postgresql", direction: "Core → Database", label: "All persistent state", description: "Identities, sessions, consent, audit, outbox, and OIDC payloads persist in PostgreSQL through Prisma. Strict profiles require this binding at startup.", kind: "verified" },
  { id: "f-idp-db", from: "oidc-provider", to: "postgresql", direction: "Provider → Database", label: "Durable provider state", description: "Codes, grants, refresh families, and revocations persist via the Prisma adapter (ADR-0014), so provider state survives restarts and is shared if the provider scales out.", kind: "verified" },
];

export function flowsFor(componentId: string): ArchFlow[] {
  return archFlows.filter((f) => f.from === componentId || f.to === componentId);
}

export function neighborsOf(componentId: string): string[] {
  const ids = new Set<string>();
  for (const f of archFlows) {
    if (f.from === componentId) ids.add(f.to);
    if (f.to === componentId) ids.add(f.from);
  }
  return [...ids];
}
