/**
 * OIDC Provider integration tests (V4, Phase 2/4/7).
 *
 * Runs the REAL provider (oidc/provider.mjs, node-oidc-provider) in-process
 * on dedicated test ports against the seeded demo database, and drives it
 * over HTTP exactly like a relying party would — including through the
 * `openid-client` library for the state/nonce validation cases. Nothing
 * about the protocol is mocked: PKCE, redirect-URI matching, consent,
 * refresh rotation/replay, and consent-aware userinfo are all exercised
 * against the running provider.
 *
 * The NEXUS-ID side of the SSO bridge is the real session model: fixtures
 * create real Session rows (SHA-256 token hash, as production code does)
 * and present the raw token as the `nexus-session` cookie.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, createPublicKey, randomBytes, verify as cryptoVerify } from "crypto";
import type { Server } from "http";
import * as oidcClient from "openid-client";
import { createOidcServer, ensureDemoJwk } from "../../oidc/provider.mjs";
import { OIDC_CLIENTS } from "../../oidc/clients.config.mjs";
import { prisma } from "../../src/server/db";

const ISSUER = "http://localhost:4199";
const SHORT_ISSUER = "http://localhost:4198";
const CLIENT = OIDC_CLIENTS.find((c) => c.client_id === "dramahits-app")!;
const REDIRECT_URI = `http://localhost:${CLIENT.port}${CLIENT.redirectPath}`;
const BASIC = Buffer.from(`${CLIENT.client_id}:${CLIENT.client_secret}`).toString("base64");

let server: Server;
let shortServer: Server;
const createdUserIds: string[] = [];

// --- fixtures ---------------------------------------------------------------

async function makeUser(marketing: "GRANTED" | "NOT_SET") {
  const stamp = `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  const email = `oidc.${stamp}@example.id`;
  const user = await prisma.user.create({
    data: { displayName: "OIDC Test User", identityStatus: "VERIFIED", role: "USER", email },
  });
  createdUserIds.push(user.id);
  await prisma.identityProvider.create({
    data: { userId: user.id, type: "EMAIL", externalId: email, verified: true },
  });
  for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
    await prisma.consentRecord.create({
      data: {
        userId: user.id,
        purpose,
        status: purpose === "MARKETING_COMMUNICATION" ? marketing : "NOT_SET",
        version: 3,
      },
    });
  }
  const rawToken = randomBytes(32).toString("hex");
  await prisma.session.create({
    data: {
      userId: user.id,
      authMethod: "EMAIL",
      tokenHash: createHash("sha256").update(rawToken).digest("hex"),
      claimsSnapshot: "{}",
      expiresAt: new Date(Date.now() + 3600_000),
    },
  });
  return { user, email, nexusCookie: `nexus-session=${rawToken}` };
}

// --- HTTP cookie-jar walker ---------------------------------------------------

class Jar {
  cookies = new Map<string, string>();
  constructor(nexusCookie?: string) {
    if (nexusCookie) {
      const [name, value] = nexusCookie.split("=");
      this.cookies.set(name, value);
    }
  }
  header() {
    return Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
  }
  store(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const idx = pair.indexOf("=");
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      if (value === "" || /expires=Thu, 01 Jan 1970/i.test(c)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  async go(url: string, opts: RequestInit = {}): Promise<Response> {
    const res = await fetch(url, {
      redirect: "manual",
      ...opts,
      headers: { cookie: this.header(), ...(opts.headers ?? {}) },
    });
    this.store(res);
    return res;
  }
}

interface FlowResult {
  callbackUrl: URL;
  verifier: string;
  state: string;
  nonce: string;
}

/** Walk authorize → (login resume) → consent page → confirm → callback. */
async function runFlow(
  jar: Jar,
  opts: {
    issuer?: string;
    scope?: string;
    acceptOptional?: string[];
    redirectUri?: string;
    responseType?: string;
  } = {},
): Promise<FlowResult> {
  const issuer = opts.issuer ?? ISSUER;
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(8).toString("hex");
  const nonce = randomBytes(8).toString("hex");
  const authUrl =
    `${issuer}/auth?client_id=${CLIENT.client_id}` +
    `&response_type=${encodeURIComponent(opts.responseType ?? "code")}` +
    `&redirect_uri=${encodeURIComponent(opts.redirectUri ?? REDIRECT_URI)}` +
    `&scope=${encodeURIComponent(opts.scope ?? "openid profile email entitlements marketing offline_access")}` +
    `&state=${state}&nonce=${nonce}&code_challenge=${challenge}&code_challenge_method=S256&prompt=consent`;

  let url = authUrl;
  for (let hop = 0; hop < 10; hop++) {
    const res = await jar.go(url);
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      const next = new URL(location, issuer);
      if (next.origin === `http://localhost:${CLIENT.port}`) {
        return { callbackUrl: next, verifier, state, nonce };
      }
      url = next.toString();
      continue;
    }
    if (res.status === 200 && url.includes("/interaction/")) {
      // Consent page: POST the confirmation with the chosen optional scopes.
      const uid = new URL(url).pathname.split("/")[2];
      const body = new URLSearchParams();
      for (const s of opts.acceptOptional ?? ["marketing", "offline_access"]) {
        body.append("optional_scope", s);
      }
      const confirm = await jar.go(`${issuer}/interaction/${uid}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      const loc = confirm.headers.get("location");
      if (!loc) throw new Error(`Consent confirm did not redirect (status ${confirm.status})`);
      url = new URL(loc, issuer).toString();
      continue;
    }
    throw new Error(`Flow stalled at ${url} with status ${res.status}`);
  }
  throw new Error("Flow exceeded hop limit");
}

async function exchangeCode(issuer: string, code: string, verifier: string) {
  const res = await fetch(`${issuer}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${BASIC}` },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }).toString(),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function refresh(issuer: string, refreshToken: string) {
  const res = await fetch(`${issuer}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${BASIC}` },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }).toString(),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function userinfo(issuer: string, accessToken: string) {
  const res = await fetch(`${issuer}/me`, { headers: { authorization: `Bearer ${accessToken}` } });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

function decodePayload(jwt: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString()) as Record<string, unknown>;
}

// --- lifecycle ----------------------------------------------------------------

beforeAll(async () => {
  const jwk = ensureDemoJwk();
  server = createOidcServer({ issuer: ISSUER, prisma, jwk }).server;
  await new Promise<void>((resolve) => server.listen(4199, resolve));
  shortServer = createOidcServer({
    issuer: SHORT_ISSUER,
    prisma,
    jwk,
    ttlOverrides: { AccessToken: 1, IdToken: 60 },
    // The library default clock tolerance is 15s, which would mask a
    // 1-second TTL entirely; zero it here so expiry is observable.
    clockTolerance: 0,
  }).server;
  await new Promise<void>((resolve) => shortServer.listen(4198, resolve));
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await new Promise<void>((resolve) => shortServer.close(() => resolve()));
  for (const userId of createdUserIds) {
    await prisma.session.deleteMany({ where: { userId } });
    await prisma.consentRecord.deleteMany({ where: { userId } });
    await prisma.identityProvider.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  }
});

// --- tests --------------------------------------------------------------------

describe("OIDC discovery & JWKS", () => {
  it("publishes a discovery document with S256-only PKCE and the federation endpoints", async () => {
    const res = await fetch(`${ISSUER}/.well-known/openid-configuration`);
    expect(res.status).toBe(200);
    const doc = (await res.json()) as Record<string, unknown>;
    expect(doc.issuer).toBe(ISSUER);
    expect(doc.authorization_endpoint).toBe(`${ISSUER}/auth`);
    expect(doc.token_endpoint).toBe(`${ISSUER}/token`);
    expect(doc.userinfo_endpoint).toBe(`${ISSUER}/me`);
    expect(doc.jwks_uri).toBe(`${ISSUER}/jwks`);
    expect(doc.code_challenge_methods_supported).toEqual(["S256"]);
    expect(doc.response_types_supported as string[]).toContain("code");
  });

  it("publishes the RS256 signing key at the JWKS endpoint", async () => {
    const res = await fetch(`${ISSUER}/jwks`);
    expect(res.status).toBe(200);
    const jwks = (await res.json()) as { keys: Record<string, string>[] };
    expect(jwks.keys).toHaveLength(1);
    expect(jwks.keys[0].kty).toBe("RSA");
    expect(jwks.keys[0].alg).toBe("RS256");
    expect(jwks.keys[0].kid).toBeTruthy();
  });
});

describe("authorization request validation", () => {
  it("rejects an unregistered redirect URI without redirecting to it", async () => {
    const { nexusCookie } = await makeUser("NOT_SET");
    const jar = new Jar(nexusCookie);
    const evil = "http://localhost:4102/evil-callback";
    const res = await jar.go(
      `${ISSUER}/auth?client_id=${CLIENT.client_id}&response_type=code` +
        `&redirect_uri=${encodeURIComponent(evil)}&scope=openid&state=x&nonce=y` +
        `&code_challenge=${createHash("sha256").update("v").digest("base64url")}&code_challenge_method=S256`,
    );
    expect(res.status).toBe(400);
    expect(res.headers.get("location") ?? "").not.toContain("evil-callback");
  });

  it("does not issue tokens for the implicit flow on a registered client", async () => {
    const { nexusCookie } = await makeUser("NOT_SET");
    const jar = new Jar(nexusCookie);
    const flow = await runFlow(jar, { responseType: "id_token", scope: "openid" });
    // The provider errors back to the registered redirect URI (implicit
    // errors travel in the fragment); crucially no id_token and no code
    // is delivered.
    const fragment = new URLSearchParams(flow.callbackUrl.hash.replace(/^#/, ""));
    expect(fragment.get("error")).toBeTruthy();
    expect(fragment.get("id_token")).toBeNull();
    expect(flow.callbackUrl.searchParams.get("code")).toBeNull();
  });

  it("sends an unauthenticated user to the NEXUS-ID auth portal with a return_to", async () => {
    const jar = new Jar(); // no nexus-session cookie
    const res = await jar.go(
      `${ISSUER}/auth?client_id=${CLIENT.client_id}&response_type=code` +
        `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=openid&state=x&nonce=y` +
        `&code_challenge=${createHash("sha256").update("v").digest("base64url")}&code_challenge_method=S256`,
    );
    expect(res.status).toBe(303);
    const interactionUrl = new URL(res.headers.get("location")!, ISSUER).toString();
    const detour = await jar.go(interactionUrl);
    expect(detour.status).toBe(303);
    const portal = new URL(detour.headers.get("location")!);
    expect(portal.origin + portal.pathname).toBe("http://localhost:3100/auth");
    expect(portal.searchParams.get("return_to") ?? "").toContain(`${ISSUER}/interaction/`);
  });
});

describe("authorization code flow, tokens, and userinfo", () => {
  it("completes the flow; the ID token verifies against JWKS with correct iss/aud/nonce", async () => {
    const { nexusCookie, user } = await makeUser("GRANTED");
    const jar = new Jar(nexusCookie);
    const flow = await runFlow(jar);
    const code = flow.callbackUrl.searchParams.get("code");
    expect(code).toBeTruthy();
    expect(flow.callbackUrl.searchParams.get("state")).toBe(flow.state);

    const { status, body } = await exchangeCode(ISSUER, code!, flow.verifier);
    expect(status).toBe(200);
    const idToken = body.id_token as string;
    const payload = decodePayload(idToken);
    expect(payload.iss).toBe(ISSUER);
    expect(payload.aud).toBe(CLIENT.client_id);
    expect(payload.sub).toBe(user.id);
    expect(payload.nonce).toBe(flow.nonce);
    expect((payload.exp as number) - (payload.iat as number)).toBeLessThanOrEqual(600);

    // Manual RS256 verification against the published JWKS.
    const jwks = (await (await fetch(`${ISSUER}/jwks`)).json()) as { keys: Record<string, unknown>[] };
    const key = createPublicKey({ key: jwks.keys[0] as never, format: "jwk" });
    const [h, p, s] = idToken.split(".");
    expect(cryptoVerify("RSA-SHA256", Buffer.from(`${h}.${p}`), key, Buffer.from(s, "base64url"))).toBe(true);
    // A tampered payload must NOT verify.
    const tampered = Buffer.from(JSON.stringify({ ...payload, nexus_tier: 99 })).toString("base64url");
    expect(cryptoVerify("RSA-SHA256", Buffer.from(`${h}.${tampered}`), key, Buffer.from(s, "base64url"))).toBe(false);

    const ui = await userinfo(ISSUER, body.access_token as string);
    expect(ui.status).toBe(200);
    expect(ui.body.sub).toBe(user.id);
    expect(ui.body.name).toBe("OIDC Test User");
    expect(ui.body.nexus_tier).toBe(1);
    expect(ui.body.nexus_entitlements as string[]).toContain("WATCHLIST");
  });

  it("rejects a wrong PKCE code_verifier at the token endpoint", async () => {
    const { nexusCookie } = await makeUser("NOT_SET");
    const jar = new Jar(nexusCookie);
    const flow = await runFlow(jar, { scope: "openid" });
    const code = flow.callbackUrl.searchParams.get("code")!;
    // A well-formed (43+ chars) but WRONG verifier: the challenge bound to
    // the code cannot match it.
    const wrongVerifier = randomBytes(32).toString("base64url");
    expect(wrongVerifier).not.toBe(flow.verifier);
    const { status, body } = await exchangeCode(ISSUER, code, wrongVerifier);
    expect(status).toBe(400);
    expect(body.error).toBe("invalid_grant");
  });

  it("rejects a mismatched state via openid-client validation", async () => {
    const { nexusCookie } = await makeUser("NOT_SET");
    const jar = new Jar(nexusCookie);
    const flow = await runFlow(jar, { scope: "openid" });
    const config = await oidcClient.discovery(new URL(ISSUER), CLIENT.client_id, CLIENT.client_secret, undefined, {
      execute: [oidcClient.allowInsecureRequests],
    });
    const tampered = new URL(flow.callbackUrl.toString());
    tampered.searchParams.set("state", "0000000000000000");
    // The library rejects the response before any token exchange; its
    // message for a state mismatch is "invalid response encountered".
    await expect(
      oidcClient.authorizationCodeGrant(config, tampered, {
        pkceCodeVerifier: flow.verifier,
        expectedState: flow.state,
        expectedNonce: flow.nonce,
        idTokenExpected: true,
      }),
    ).rejects.toThrow(/state|invalid response/i);
  });

  it("rejects a mismatched nonce via openid-client validation", async () => {
    const { nexusCookie } = await makeUser("NOT_SET");
    const jar = new Jar(nexusCookie);
    const flow = await runFlow(jar, { scope: "openid" });
    const config = await oidcClient.discovery(new URL(ISSUER), CLIENT.client_id, CLIENT.client_secret, undefined, {
      execute: [oidcClient.allowInsecureRequests],
    });
    // Rejected during ID-token claim validation ("unexpected JWT claim
    // value encountered" is the library's nonce-mismatch message).
    await expect(
      oidcClient.authorizationCodeGrant(config, new URL(flow.callbackUrl.toString()), {
        pkceCodeVerifier: flow.verifier,
        expectedState: flow.state,
        expectedNonce: "not-the-real-nonce",
        idTokenExpected: true,
      }),
    ).rejects.toThrow(/nonce|unexpected JWT claim/i);
  });

  it("rejects an expired access token at userinfo (short-TTL provider instance)", async () => {
    const { nexusCookie } = await makeUser("NOT_SET");
    const jar = new Jar(nexusCookie);
    const flow = await runFlow(jar, { issuer: SHORT_ISSUER, scope: "openid" });
    const code = flow.callbackUrl.searchParams.get("code")!;
    const { status, body } = await exchangeCode(SHORT_ISSUER, code, flow.verifier);
    expect(status).toBe(200);
    const fresh = await userinfo(SHORT_ISSUER, body.access_token as string);
    expect(fresh.status).toBe(200);
    await new Promise((r) => setTimeout(r, 1300)); // AccessToken TTL is 1s here
    const stale = await userinfo(SHORT_ISSUER, body.access_token as string);
    expect(stale.status).toBe(401);
  }, 20_000);
});

describe("refresh token rotation and replay detection", () => {
  it("rotates on use; replaying the consumed token revokes the whole family", async () => {
    const { nexusCookie } = await makeUser("NOT_SET");
    const jar = new Jar(nexusCookie);
    const flow = await runFlow(jar);
    const code = flow.callbackUrl.searchParams.get("code")!;
    const first = await exchangeCode(ISSUER, code, flow.verifier);
    expect(first.status).toBe(200);
    const originalRt = first.body.refresh_token as string;
    expect(originalRt).toBeTruthy();

    const rotated = await refresh(ISSUER, originalRt);
    expect(rotated.status).toBe(200);
    const rotatedRt = rotated.body.refresh_token as string;
    expect(rotatedRt).toBeTruthy();
    expect(rotatedRt).not.toBe(originalRt);

    // Replay of the consumed token: rejected…
    const replay = await refresh(ISSUER, originalRt);
    expect(replay.status).toBe(400);
    expect(replay.body.error).toBe("invalid_grant");

    // …and the legitimately rotated token is revoked with the family.
    const afterReplay = await refresh(ISSUER, rotatedRt);
    expect(afterReplay.status).toBe(400);
    expect(afterReplay.body.error).toBe("invalid_grant");
  });
});

describe("consent-aware claims (Phase 4)", () => {
  it("userinfo reflects central marketing consent live on the SAME access token", async () => {
    const { nexusCookie, user } = await makeUser("GRANTED");
    const jar = new Jar(nexusCookie);
    const flow = await runFlow(jar);
    const code = flow.callbackUrl.searchParams.get("code")!;
    const { body } = await exchangeCode(ISSUER, code, flow.verifier);
    const accessToken = body.access_token as string;

    const granted = await userinfo(ISSUER, accessToken);
    expect(granted.body.marketing_opt_in).toBe(true);
    expect(granted.body.marketing_consent_version).toBe(3);

    // Central revocation (as the portal/admin would write it).
    await prisma.consentRecord.update({
      where: { userId_purpose: { userId: user.id, purpose: "MARKETING_COMMUNICATION" } },
      data: { status: "REVOKED", version: 4 },
    });
    const revoked = await userinfo(ISSUER, accessToken);
    expect(revoked.status).toBe(200);
    expect(revoked.body.marketing_opt_in).toBeUndefined();
    expect(revoked.body.marketing_consent_version).toBeUndefined();

    // Re-granting centrally makes the claims return on the next read.
    await prisma.consentRecord.update({
      where: { userId_purpose: { userId: user.id, purpose: "MARKETING_COMMUNICATION" } },
      data: { status: "GRANTED", version: 5 },
    });
    const regranted = await userinfo(ISSUER, accessToken);
    expect(regranted.body.marketing_opt_in).toBe(true);
    expect(regranted.body.marketing_consent_version).toBe(5);
  });

  it("never issues marketing claims when central consent is not GRANTED, even if the client asks", async () => {
    const { nexusCookie } = await makeUser("NOT_SET");
    const jar = new Jar(nexusCookie);
    // The user even (tries to) accept the marketing scope on the consent
    // screen; the provider must exclude it because central consent is absent.
    const flow = await runFlow(jar, { acceptOptional: ["marketing", "offline_access"] });
    const code = flow.callbackUrl.searchParams.get("code")!;
    const { body } = await exchangeCode(ISSUER, code, flow.verifier);
    expect((body.scope as string).split(" ")).not.toContain("marketing");
    const ui = await userinfo(ISSUER, body.access_token as string);
    expect(ui.body.marketing_opt_in).toBeUndefined();
  });
});
