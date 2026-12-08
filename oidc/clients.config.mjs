/**
 * OIDC client registry for the V4 federation demo.
 *
 * Three SIMULATED client applications, each independently registered with
 * its own client_id, secret, redirect URIs, and origin (port). Secrets are
 * read from the environment (DICBN_CLIENT_SECRET, DRAMAHITS_CLIENT_SECRET,
 * PASARGAMES_CLIENT_SECRET) with clearly-labeled DEV-ONLY fallbacks so the
 * demo runs out of the box — in production every secret would live in a
 * secrets manager, be unique per environment, and never be committed.
 *
 * This module is the single registry consumed by BOTH the provider (to
 * validate clients) and the client apps (to know their own credentials).
 * Sharing a registry file is a demo convenience; the clients remain
 * independent applications with independent sessions and validation.
 */

export const ISSUER = process.env.OIDC_ISSUER ?? "http://localhost:4100";

const devSecret = (envName, fallback) => process.env[envName] ?? fallback;

export const OIDC_CLIENTS = [
  {
    client_id: "dicbn-app",
    client_secret: devSecret("DICBN_CLIENT_SECRET", "dev-only-dicbn-secret-change-me"),
    appName: "diCBN",
    tagline: "Fiber broadband customer portal",
    port: 4101,
    brand: "#0b5fa5",
    redirectPath: "/callback",
    blurb: "Subscription status, Speed Boost and membership recognition for CBN fiber customers.",
  },
  {
    client_id: "dramahits-app",
    client_secret: devSecret("DRAMAHITS_CLIENT_SECRET", "dev-only-dramahits-secret-change-me"),
    appName: "DramaHits",
    tagline: "Streaming, with VIP recognition",
    port: 4102,
    brand: "#7c3aed",
    redirectPath: "/callback",
    blurb: "Watchlist and DramaHits VIP entitlement, recognized from your NEXUS-ID identity.",
  },
  {
    client_id: "pasargames-app",
    client_secret: devSecret("PASARGAMES_CLIENT_SECRET", "dev-only-pasargames-secret-change-me"),
    appName: "PasarGames.id",
    tagline: "Games marketplace & Game Pass",
    port: 4103,
    brand: "#047857",
    redirectPath: "/callback",
    blurb: "Game UID, purchase history and Game Pass eligibility from your NEXUS-ID identity.",
  },
];

export function clientOrigin(client) {
  return `http://localhost:${client.port}`;
}

const SECRET_ENV_BY_CLIENT = {
  "dicbn-app": "DICBN_CLIENT_SECRET",
  "dramahits-app": "DRAMAHITS_CLIENT_SECRET",
  "pasargames-app": "PASARGAMES_CLIENT_SECRET",
};
const DEV_FALLBACK_BY_CLIENT = {
  "dicbn-app": "dev-only-dicbn-secret-change-me",
  "dramahits-app": "dev-only-dramahits-secret-change-me",
  "pasargames-app": "dev-only-pasargames-secret-change-me",
};

/**
 * V5 secret separation: a client *process* resolves its credential from
 * ONLY its own environment variable (DICBN_CLIENT_SECRET for diCBN, etc.)
 * — it never reads the other clients' variables. The provider, which must
 * validate all three, uses the full OIDC_CLIENTS registry above.
 */
export function ownClientDef(clientId) {
  const base = OIDC_CLIENTS.find((c) => c.client_id === clientId);
  if (!base) throw new Error(`Unknown OIDC client id "${clientId}"`);
  const envName = SECRET_ENV_BY_CLIENT[clientId];
  return { ...base, client_secret: process.env[envName] ?? DEV_FALLBACK_BY_CLIENT[clientId] };
}

/** Provider-side client metadata (oidc-provider shape). */
export function providerClientMetadata(client) {
  const origin = clientOrigin(client);
  return {
    client_id: client.client_id,
    client_secret: client.client_secret,
    client_name: `${client.appName} (SIMULATED client application)`,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    redirect_uris: [`${origin}${client.redirectPath}`],
    post_logout_redirect_uris: [`${origin}/`],
    token_endpoint_auth_method: "client_secret_basic",
    scope: "openid profile email entitlements marketing offline_access",
  };
}
