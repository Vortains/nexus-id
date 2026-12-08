/**
 * OIDC negative-path integration tests (V4 continuation, Phase 4 gaps).
 *
 * Companion to tests/integration/oidc.integration.test.ts — that file
 * covers discovery/JWKS, redirect-URI rejection, implicit refusal, wrong
 * PKCE verifier, state/nonce mismatch, tampered ID-token signature,
 * expired access tokens, and refresh-token replay. This file closes the
 * remaining negative cases from the V4 continuation checklist, against
 * the same REAL provider (oidc/provider.mjs) driven over HTTP:
 *
 *   - authorization-code REPLAY (a code exchanges exactly once);
 *   - invalid AUDIENCE (an ID token issued to one client fails audience
 *     validation for another client; a code issued to one client cannot
 *     be exchanged by another client);
 *   - token REVOCATION (RFC 7009): a revoked access token is rejected at
 *     userinfo and a revoked refresh token can no longer refresh;
 *   - LOGOUT: RP-initiated logout ends the IdP session — a subsequent
 *     prompt=none request fails with login_required instead of silently
 *     issuing a code;
 *   - federated SESSION EXPIRATION / REVOCATION on the NEXUS-ID side:
 *     an expired or revoked NEXUS-ID session no longer satisfies the
 *     provider's login step, so the flow detours to the auth portal
 *     exactly like an unauthenticated user.
 *
 * Fixtures mirror the sibling suite: real Session rows (SHA-256 token
 * hash) presented as the `nexus-session` cookie. Nothing is mocked.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes } from "crypto";
import type { Server } from "http";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { createOidcServer, ensureDemoJwk } from "../../oidc/provider.mjs";
import { OIDC_CLIENTS } from "../../oidc/clients.config.mjs";
import { prisma } from "../../src/server/db";

const ISSUER = "http://localhost:4197";
const CLIENT = OIDC_CLIENTS.find((c) => c.client_id === "dramahits-app")!;
const OTHER = OIDC_CLIENTS.find((c) => c.client_id === "pasargames-app")!;
const REDIRECT_URI = `http://localhost:${CLIENT.port}${CLIENT.redirectPath}`;
const OTHER_REDIRECT_URI = `http://localhost:${OTHER.port}${OTHER.redirectPath}`;
const BASIC = Buffer.from(`${CLIENT.client_id}:${CLIENT.client_secret}`).toString("base64");
const OTHER_BASIC = Buffer.from(`${OTHER.client_id}:${OTHER.client_secret}`).toString("base64");

let server: Server;
const createdUserIds: string[] = [];

// --- fixtures ---------------------------------------------------------------

async function makeUser(opts: { sessionStatus?: string; sessionExpiresAt?: Date } = {}) {
  const stamp = `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  const email = `oidc-neg.${stamp}@example.id`;
  const user = await prisma.user.create({
    data: { displayName: "OIDC Negative Test User", identityStatus: "VERIFIED", role: "USER", email },
  });
  createdUserIds.push(user.id);
  await prisma.identityProvider.create({
    data: { userId: user.id, type: "EMAIL", externalId: email, verified: true },
  });
  for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
    await prisma.consentRecord.create({
      data: { userId: user.id, purpose, status: "NOT_SET", version: 1 },
    });
  }
  const rawToken = randomBytes(32).toString("hex");
  await prisma.session.create({
    data: {
      userId: user.id,
      authMethod: "EMAIL",
      tokenHash: createHash("sha256").update(rawToken).digest("hex"),
      claimsSnapshot: "{}",
      status: opts.sessionStatus ?? "ACTIVE",
      expiresAt: opts.sessionExpiresAt ?? new Date(Date.now() + 3600_000),
    },
  });
  return { user, email, nexusCookie: `nexus-session=${rawToken}` };
}

// --- HTTP cookie-jar walker (mirrors the sibling suite) ----------------------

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
  opts: { scope?: string } = {},
): Promise<FlowResult> {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(8).toString("hex");
  const nonce = randomBytes(8).toString("hex");
  const authUrl =
    `${ISSUER}/auth?client_id=${CLIENT.client_id}` +
    `&response_type=code` +
    `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&scope=${encodeURIComponent(opts.scope ?? "openid profile email entitlements offline_access")}` +
    `&state=${state}&nonce=${nonce}&code_challenge=${challenge}&code_challenge_method=S256&prompt=consent`;

  let url = authUrl;
  for (let hop = 0; hop < 10; hop++) {
    const res = await jar.go(url);
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      const next = new URL(location, ISSUER);
      if (next.origin === `http://localhost:${CLIENT.port}`) {
        return { callbackUrl: next, verifier, state, nonce };
      }
      url = next.toString();
      continue;
    }
    if (res.status === 200 && url.includes("/interaction/")) {
      const uid = new URL(url).pathname.split("/")[2];
      const body = new URLSearchParams();
      body.append("optional_scope", "offline_access");
      const confirm = await jar.go(`${ISSUER}/interaction/${uid}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      const loc = confirm.headers.get("location");
      if (!loc) throw new Error(`Consent confirm did not redirect (status ${confirm.status})`);
      url = new URL(loc, ISSUER).toString();
      continue;
    }
    throw new Error(`Flow stalled at ${url} with status ${res.status}`);
  }
  throw new Error("Flow exceeded hop limit");
}

async function exchangeCode(code: string, verifier: string, basic = BASIC, redirectUri = REDIRECT_URI) {
  const res = await fetch(`${ISSUER}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${basic}` },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }).toString(),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function refresh(refreshToken: string) {
  const res = await fetch(`${ISSUER}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${BASIC}` },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }).toString(),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function userinfo(accessToken: string) {
  const res = await fetch(`${ISSUER}/me`, { headers: { authorization: `Bearer ${accessToken}` } });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function revoke(token: string, hint: string) {
  const res = await fetch(`${ISSUER}/token/revocation`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${BASIC}` },
    body: new URLSearchParams({ token, token_type_hint: hint }).toString(),
  });
  return res.status;
}

/** Drive a full flow and exchange the code; returns the token response. */
async function flowTokens(jar: Jar) {
  const flow = await runFlow(jar);
  const code = flow.callbackUrl.searchParams.get("code")!;
  const { status, body } = await exchangeCode(code, flow.verifier);
  expect(status).toBe(200);
  return body;
}

// --- lifecycle ----------------------------------------------------------------

beforeAll(async () => {
  const jwk = ensureDemoJwk();
  server = createOidcServer({ issuer: ISSUER, prisma, jwk }).server;
  await new Promise<void>((resolve) => server.listen(4197, resolve));
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const userId of createdUserIds) {
    await prisma.session.deleteMany({ where: { userId } });
    await prisma.consentRecord.deleteMany({ where: { userId } });
    await prisma.identityProvider.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  }
});

// --- tests --------------------------------------------------------------------

describe("authorization code replay", () => {
  it("exchanges a code exactly once; the replayed exchange fails", async () => {
    const { nexusCookie } = await makeUser();
    const jar = new Jar(nexusCookie);
    const flow = await runFlow(jar);
    const code = flow.callbackUrl.searchParams.get("code")!;

    const first = await exchangeCode(code, flow.verifier);
    expect(first.status).toBe(200);
    expect(first.body.access_token).toBeTruthy();

    // Replay: same code, same verifier, same client — must be refused.
    const replay = await exchangeCode(code, flow.verifier);
    expect(replay.status).toBe(400);
    expect(replay.body.error).toBe("invalid_grant");
    expect(replay.body.access_token).toBeUndefined();
  });
});

describe("invalid audience / cross-client binding", () => {
  it("an ID token issued to one client fails audience validation for another client", async () => {
    const { nexusCookie, user } = await makeUser();
    const jar = new Jar(nexusCookie);
    const body = await flowTokens(jar);
    const idToken = body.id_token as string;

    const jwks = createRemoteJWKSet(new URL(`${ISSUER}/jwks`));
    // Positive control: the token validates for its own audience.
    const ok = await jwtVerify(idToken, jwks, { issuer: ISSUER, audience: CLIENT.client_id });
    expect(ok.payload.sub).toBe(user.id);

    // The same token presented as if issued to PasarGames must fail the
    // audience check — this is the validation every relying party runs.
    await expect(
      jwtVerify(idToken, jwks, { issuer: ISSUER, audience: OTHER.client_id }),
    ).rejects.toThrow(/aud|claim/i);
  });

  it("a code issued to one client cannot be exchanged by another client", async () => {
    const { nexusCookie } = await makeUser();
    const jar = new Jar(nexusCookie);
    const flow = await runFlow(jar);
    const code = flow.callbackUrl.searchParams.get("code")!;

    // PasarGames presents DramaHits' code with its own credentials and
    // its own redirect URI: the code is bound to the issuing client.
    const cross = await exchangeCode(code, flow.verifier, OTHER_BASIC, OTHER_REDIRECT_URI);
    expect(cross.status).toBe(400);
    expect(cross.body.access_token).toBeUndefined();

    // The failed cross-client attempt must not consume the code for its
    // rightful owner.
    const own = await exchangeCode(code, flow.verifier);
    expect(own.status).toBe(200);
  });
});

describe("token revocation (RFC 7009)", () => {
  it("the discovery document advertises a revocation endpoint", async () => {
    const doc = (await (await fetch(`${ISSUER}/.well-known/openid-configuration`)).json()) as Record<string, unknown>;
    expect(doc.revocation_endpoint).toBe(`${ISSUER}/token/revocation`);
  });

  it("a revoked access token is rejected at userinfo and reports inactive at introspection", async () => {
    const { nexusCookie } = await makeUser();
    const jar = new Jar(nexusCookie);
    const body = await flowTokens(jar);
    const accessToken = body.access_token as string;

    const introspect = async () => {
      const res = await fetch(`${ISSUER}/token/introspection`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${BASIC}` },
        body: new URLSearchParams({ token: accessToken }).toString(),
      });
      return (await res.json()) as Record<string, unknown>;
    };

    expect((await userinfo(accessToken)).status).toBe(200);
    expect((await introspect()).active).toBe(true);
    expect(await revoke(accessToken, "access_token")).toBe(200);
    expect((await userinfo(accessToken)).status).toBe(401);
    expect((await introspect()).active).toBe(false);
  });

  it("a revoked refresh token can no longer mint access tokens", async () => {
    const { nexusCookie } = await makeUser();
    const jar = new Jar(nexusCookie);
    const body = await flowTokens(jar);
    const refreshToken = body.refresh_token as string;
    expect(refreshToken).toBeTruthy();

    expect(await revoke(refreshToken, "refresh_token")).toBe(200);
    const after = await refresh(refreshToken);
    expect(after.status).toBe(400);
    expect(after.body.error).toBe("invalid_grant");
  });
});

describe("logout — RP-initiated end of the IdP session", () => {
  it("after end-session, prompt=none fails with login_required instead of silently issuing a code", async () => {
    const { nexusCookie } = await makeUser();
    const jar = new Jar(nexusCookie);
    const body = await flowTokens(jar);
    const idToken = body.id_token as string;

    const promptNoneUrl = (state: string) =>
      `${ISSUER}/auth?client_id=${CLIENT.client_id}&response_type=code` +
      `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=openid` +
      `&state=${state}&nonce=${randomBytes(8).toString("hex")}` +
      `&code_challenge=${createHash("sha256").update(randomBytes(32).toString("base64url")).digest("base64url")}` +
      `&code_challenge_method=S256&prompt=none`;

    // Control: with the IdP session alive, prompt=none completes silently
    // (redirect straight to the client callback with a code, no login).
    const alive = await jar.go(promptNoneUrl("alive-state"));
    expect(alive.status).toBe(303);
    const aliveLoc = new URL(alive.headers.get("location")!);
    expect(aliveLoc.origin).toBe(`http://localhost:${CLIENT.port}`);
    expect(aliveLoc.searchParams.get("code")).toBeTruthy();
    expect(aliveLoc.searchParams.get("error")).toBeNull();

    // RP-initiated logout at the provider's end-session endpoint. The
    // provider first renders its built-in confirmation page; its
    // "Yes, sign me out" button submits the form WITH logout=yes (the
    // "No, stay signed in" button submits without it, which only
    // revokes this client's grant and keeps the session — a distinction
    // the library makes deliberately and this test must respect).
    const endUrl =
      `${ISSUER}/session/end?id_token_hint=${encodeURIComponent(idToken)}` +
      `&post_logout_redirect_uri=${encodeURIComponent(`http://localhost:${CLIENT.port}/`)}`;
    let res = await jar.go(endUrl);
    if (res.status === 200) {
      const html = await res.text();
      const action = /<form[^>]*action="([^"]+)"/i.exec(html)?.[1] ?? "/session/end";
      const fields = new URLSearchParams();
      for (const tag of html.match(/<input[^>]*type="hidden"[^>]*>/gi) ?? []) {
        const name = /name="([^"]+)"/i.exec(tag)?.[1];
        const value = /value="([^"]*)"/i.exec(tag)?.[1] ?? "";
        if (name) fields.set(name, value.replace(/&amp;/g, "&"));
      }
      fields.set("logout", "yes"); // the "Yes, sign me out" button's contribution
      res = await jar.go(new URL(action, ISSUER).toString(), {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: fields.toString(),
      });
    }
    // Logout completes by redirecting to the registered post-logout URI.
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location")!).origin).toBe(`http://localhost:${CLIENT.port}`);

    // The IdP session is gone: prompt=none must now ERROR back to the
    // client with login_required rather than issuing a code silently.
    const gone = await jar.go(promptNoneUrl("gone-state"));
    expect(gone.status).toBe(303);
    const goneLoc = new URL(gone.headers.get("location")!);
    expect(goneLoc.origin).toBe(`http://localhost:${CLIENT.port}`);
    expect(goneLoc.searchParams.get("error")).toBe("login_required");
    expect(goneLoc.searchParams.get("code")).toBeNull();
  });
});

describe("federated session expiration and revocation (NEXUS-ID side)", () => {
  async function expectPortalDetour(jar: Jar) {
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
  }

  it("an EXPIRED NEXUS-ID session no longer satisfies the provider login step", async () => {
    const { nexusCookie } = await makeUser({ sessionExpiresAt: new Date(Date.now() - 60_000) });
    await expectPortalDetour(new Jar(nexusCookie));
  });

  it("a REVOKED NEXUS-ID session no longer satisfies the provider login step", async () => {
    const { nexusCookie } = await makeUser({ sessionStatus: "REVOKED" });
    await expectPortalDetour(new Jar(nexusCookie));
  });
});
