/**
 * Type declarations for the OIDC provider module (oidc/provider.mjs),
 * so the TypeScript test suite can import it without weakening checks.
 */
import type { Server } from "http";
import type { PrismaClient } from "@prisma/client";

export interface OidcServerOptions {
  issuer: string;
  prisma: PrismaClient;
  jwk?: Record<string, unknown>;
  /** V6: full key set in provider order (KeyStore.providerJwks()). */
  jwks?: Record<string, unknown>[];
  /** V6: oidc-provider adapter factory (e.g. the Prisma adapter). */
  adapterFactory?: (model: string) => unknown;
  ttlOverrides?: Record<string, number>;
  clockTolerance?: number;
}

export declare function ensureDemoJwk(): Record<string, unknown>;
export declare function createOidcServer(options: OidcServerOptions): { provider: unknown; server: Server };
