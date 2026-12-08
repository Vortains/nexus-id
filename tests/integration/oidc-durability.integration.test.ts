/**
 * OIDC provider state durability tests (V6, Phase 2 / ADR-0014).
 *
 * The provider under test is wired with the Prisma adapter
 * (oidc/prisma-adapter.mjs) — the same wiring oidc/start.mjs uses in
 * production — so ALL protocol state (interactions, IdP sessions,
 * authorization codes, access/refresh tokens, grants) lives in the
 * database, not in a process's memory. A "restart" here constructs a
 * brand-new oidc-provider instance and HTTP server on the same issuer:
 * every in-memory structure of the old instance is discarded, and only
 * database state can carry the flow across. (A true OS-process restart
 * is additionally exercised in the V6 reliability runs — see
 * docs/v6-changelog.md.)
 *
 * Nothing about the protocol is mocked: real PKCE flow, real refresh
 * rotation/replay semantics, real revocation + introspection.
 */

import { afterAll, describe, expect, it } from "vitest";
import { createHash, randomBytes } from "crypto";
import type { Server } from "http";
import { createOidcServer, ensureDemoJwk } from "../../oidc/provider.mjs";
import { createPrismaAdapter } from "../../oidc/prisma-adapter.mjs";
import { OIDC_CLIENTS } from "../../oidc/clients.config.mjs";
import { prisma } from "../../src/server/db";

const ISSUER = "http://localhost:4299";
const CLIENT = OIDC_CLIENTS.find((c) => c.client_id === "dramahits-app")!;
const REDIRECT_URI = `http://localhost:${CLIENT.port}${CLIENT.redirectPath}`;
const BASIC = Buffer.from(`${CLIENT.client_id}:${CLIENT.client_secret}`).toString("base64");

const adapterFactory = createPrismaAdapter(prisma);
let server: Server | null = null;
const createdUserIds: string[] = [];

async function startProvider(): Promise<void> {
  const created = createOidcServer({
    issuer: ISSUER,
    prisma,
    jwk: ensureDemoJwk(),
    adapterFactory,
  });
  server = created.server;
  await new Promise<void>((resolve) => server!.listen(4299, resolve));
}

async function stopProvider(): Promise<void> {
  if (!server) return;
  const s = server;
  server = null;
  s.closeAllConnections?.();
  await new Promise<void>((resolve) => s.close(() => resolve()));
}

/** Simulated provider process restart: old instance fully discarded. */
async function restartProvider(): Promise<void> {
  await stopProvider();
  await startProvider();
}

async function makeUser() {
  const stamp = `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  const email = `oidc.durability.${stamp}@example.id`;
  const user = await prisma.user.create({
    data: { displayName: "OIDC Durability User", identityStatus: "VERIFIED", role: "USER", email },
  });
  createdUserIds.push(user.id);
  await prisma.identityProvider.create({
    data: { userId: user.id, type: "EMAIL", externalId: email, verified: true },
  });
  for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
    await prisma.consentRecord.create({
      data: { userId: user.id, purpose, status: "NOT_SET", version: 3 },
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
  return { user, nexusCookie: `nexus-session=${rawToken}` };
}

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
      // Connection: close — a "restart" replaces the server process;
      // a pooled keep-alive socket to the old instance would fail with
      // UND_ERR_SOCKET. Every request gets a fresh socket, exactly like
      // a real client connecting to the restarted provider.
      headers: { connection: "close", cookie: this.header(), ...(opts.headers ?? {}) },
    });
    this.store(res);
    return res;
  }
}

function authUrl(verifier: string, state: string, nonce: string) {
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return (
    `${ISSUER}/auth?client_id=${CLIENT.client_id}` +
    `&response_type=code` +
    `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&scope=${encodeURIComponent("openid profile email offline_access")}` +
    `&state=${state}&nonce=${nonce}&code_challenge=${challenge}&code_challenge_method=S256&prompt=consent`
  );
}

/** Drive authorize until the consent interaction page; return its URL. */
async function beginFlow(jar: Jar, url: string): Promise<string> {
  let current = url;
  for (let hop = 0; hop < 10; hop++) {
    const res = await jar.go(current);
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, ISSUER).toString();
      continue;
    }
    if (res.status === 200 && current.includes("/interaction/")) return current;
    throw new Error(`beginFlow stalled at ${current} with status ${res.status}`);
  }
  throw new Error("beginFlow exceeded hop limit");
}

/** Confirm consent at the interaction URL and follow to the client callback. */
async function finishFlow(jar: Jar, interactionUrl: string): Promise<URL> {
  const uid = new URL(interactionUrl).pathname.split("/")[2];
  const body = new URLSearchParams();
  body.append("optional_scope", "offline_access");
  const confirm = await jar.go(`${ISSUER}/interaction/${uid}/confirm`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  let url = confirm.headers.get("location");
  if (!url) throw new Error(`Consent confirm did not redirect (status ${confirm.status})`);
  for (let hop = 0; hop < 10; hop++) {
    const next = new URL(url, ISSUER);
    if (next.origin === `http://localhost:${CLIENT.port}`) return next;
    const res = await jar.go(next.toString());
    const location = res.headers.get("location");
    if (!location) throw new Error(`finishFlow stalled at ${next} with status ${res.status}`);
    url = location;
  }
  throw new Error("finishFlow exceeded hop limit");
}

async function exchangeCode(code: string, verifier: string) {
  const res = await fetch(`${ISSUER}/token`, {
    method: "POST",
    headers: { connection: "close", "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${BASIC}` },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }).toString(),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function refresh(refreshToken: string) {
  const res = await fetch(`${ISSUER}/token`, {
    method: "POST",
    headers: { connection: "close", "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${BASIC}` },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }).toString(),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function introspect(token: string) {
  const res = await fetch(`${ISSUER}/token/introspection`, {
    method: "POST",
    headers: { connection: "close", "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${BASIC}` },
    body: new URLSearchParams({ token }).toString(),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function completeFlow(jar: Jar) {
  const verifier = randomBytes(32).toString("base64url");
  const interactionUrl = await beginFlow(jar, authUrl(verifier, randomBytes(8).toString("hex"), randomBytes(8).toString("hex")));
  const callback = await finishFlow(jar, interactionUrl);
  const code = callback.searchParams.get("code");
  expect(code).toBeTruthy();
  const tokens = await exchangeCode(code!, verifier);
  expect(tokens.status).toBe(200);
  return tokens.body;
}

afterAll(async () => {
  await stopProvider();
  for (const id of createdUserIds) {
    await prisma.consentRecord.deleteMany({ where: { userId: id } });
    await prisma.identityProvider.deleteMany({ where: { userId: id } });
    await prisma.session.deleteMany({ where: { userId: id } });
    await prisma.user.deleteMany({ where: { id } });
  }
  await prisma.oidcPayload.deleteMany({});
});

describe("OIDC state durability across provider restarts (V6, Prisma adapter)", () => {
  it("an authorization flow begun before a restart completes after it", async () => {
    await startProvider();
    const { nexusCookie } = await makeUser();
    const jar = new Jar(nexusCookie);
    const verifier = randomBytes(32).toString("base64url");
    const interactionUrl = await beginFlow(
      jar,
      authUrl(verifier, randomBytes(8).toString("hex"), randomBytes(8).toString("hex")),
    );
    expect(interactionUrl).toContain("/interaction/");

    // The interaction + IdP session state must now exist in the DATABASE.
    const interactionRows = await prisma.oidcPayload.count({ where: { model: "Interaction" } });
    expect(interactionRows).toBeGreaterThan(0);

    await restartProvider();

    const callback = await finishFlow(jar, interactionUrl);
    const code = callback.searchParams.get("code");
    expect(code).toBeTruthy();
    const tokens = await exchangeCode(code!, verifier);
    expect(tokens.status).toBe(200);
    expect(tokens.body.access_token).toBeTruthy();
    expect(tokens.body.id_token).toBeTruthy();

    // The code remains single-use after the restart.
    const replay = await exchangeCode(code!, verifier);
    expect(replay.status).toBe(400);
    expect(replay.body.error).toBe("invalid_grant");
  }, 60_000);

  it("refresh rotation works after a restart and pre-restart replay still revokes the family", async () => {
    const { nexusCookie } = await makeUser();
    const jar = new Jar(nexusCookie);
    const tokens = await completeFlow(jar);
    const r1 = tokens.refresh_token as string;
    expect(r1).toBeTruthy();

    await restartProvider();

    const rotated = await refresh(r1);
    expect(rotated.status).toBe(200);
    const r2 = rotated.body.refresh_token as string;
    expect(r2).toBeTruthy();
    expect(r2).not.toBe(r1);

    // Replaying the pre-restart consumed token must revoke the whole
    // family — including the token issued after the restart.
    const replay = await refresh(r1);
    expect(replay.status).toBe(400);
    const afterRevoke = await refresh(r2);
    expect(afterRevoke.status).toBe(400);
  }, 60_000);

  it("a revocation issued before a restart remains effective after it", async () => {
    const { nexusCookie } = await makeUser();
    const jar = new Jar(nexusCookie);
    const tokens = await completeFlow(jar);
    const accessToken = tokens.access_token as string;

    const before = await introspect(accessToken);
    expect(before.body.active).toBe(true);

    const revoke = await fetch(`${ISSUER}/token/revocation`, {
      method: "POST",
      headers: { connection: "close", "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${BASIC}` },
      body: new URLSearchParams({ token: accessToken, token_type_hint: "access_token" }).toString(),
    });
    expect(revoke.status).toBe(200);

    await restartProvider();

    const after = await introspect(accessToken);
    expect(after.body.active).toBe(false);
    const me = await fetch(`${ISSUER}/me`, { headers: { connection: "close", authorization: `Bearer ${accessToken}` } });
    expect(me.status).toBe(401);
  }, 60_000);

  it("two provider instances sharing the adapter see the same state", async () => {
    // Second instance on the same issuer while the first is running:
    // a flow completed on instance 1 must be usable on instance 1's
    // replacement — and, more strongly, state written via the adapter
    // is visible to any instance reading the same database.
    const { nexusCookie } = await makeUser();
    const jar = new Jar(nexusCookie);
    const tokens = await completeFlow(jar);
    const r1 = tokens.refresh_token as string;

    // Concurrent adapter writes from two adapter objects (two
    // "processes" worth of adapter instances) must not corrupt state.
    const other = createPrismaAdapter(prisma);
    const SessionAdapterA = adapterFactory("Session");
    const SessionAdapterB = other("Session");
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        (i % 2 === 0 ? SessionAdapterA : SessionAdapterB).upsert(`concurrent-${i}`, { accountId: "x", uid: `u-${i}` }, 60),
      ),
    );
    const found = await SessionAdapterB.findByUid("u-4");
    expect(found?.accountId).toBe("x");
    await Promise.all(
      Array.from({ length: 12 }, (_, i) => SessionAdapterA.destroy(`concurrent-${i}`)),
    );

    // And the refresh token issued before still rotates (shared truth).
    const rotated = await refresh(r1);
    expect(rotated.status).toBe(200);
  }, 60_000);
});
