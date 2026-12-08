/** Type declarations for oidc/clients.config.mjs (see that file). */

export interface OidcClientDef {
  client_id: string;
  appName: string;
  tagline: string;
  blurb: string;
  brand: string;
  port: number;
  redirectPath: string;
  client_secret: string;
}

export declare const ISSUER: string;
export declare const OIDC_CLIENTS: OidcClientDef[];
export declare function clientOrigin(client: OidcClientDef): string;
export declare function providerClientMetadata(client: OidcClientDef): Record<string, unknown>;
