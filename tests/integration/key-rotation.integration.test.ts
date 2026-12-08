/**
 * Signing-key rotation tests (V6, Phase 4).
 *
 * The provider is started with JWKS loaded through the KeyStore
 * abstraction (FileKeyStore on a temp file — the same implementation
 * oidc/start.mjs uses). The rollover contract under test:
 *   1. a token signed before rotation still verifies after rotation,
 *      because the old key remains in the published JWKS;
 *   2. tokens issued after rotation carry the NEW kid;
 *   3. after the old key is retired and the provider restarted, its
 *      tokens no longer verify, while new-key tokens still do;
 *   4. the JWKS endpoint never exposes private key material.
 */

import { afterAll, describe, expect, it } from "vitest";
import { createHash, createPublicKey, randomBytes, verify as cryptoVerify } from "crypto";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import type { Server } from "http";
import { createOidcServer } from "../../oidc/provider.mjs";
// @ts-ignore — plain-JS module, no declaration file
import { FileKeyStore } from "../../oidc/key-store.mjs";
import { OIDC_CLIENTS } from "../../oidc/clients.config.mjs";
import { prisma } from "../../src/server/db";

const ISSUER = "http://localhost:4297";
const CLIENT = OIDC_CLIENTS.find((c) => c.client_id === "dramahits-app")!;
const REDIRECT_URI = `http://localhost:${CLIENT.port}${CLIENT.redirectPath}`;
const BASIC = Buffer.from(`${CLIENT.client_id}:${CLIENT.client_secret}`).toString("base64");

const dir = mkdtempSync(path.join(tmpdir(), "nexus-rotation-"));
const store = new FileKeyStore(path.join(dir, "jwks.json"));
let server: Server | null = null;
const createdUserIds: string[] = [];

async function startProvider(): Promise<void> {
  const created = createOidcServer({ issuer: ISSUER, prisma, jwks: store.providerJwks() });
  server = created.server;
  await new Promise<void>((resolve) => server!.listen(4297, resolve));
}

async function stopProvider(): Promise<void> {
  if (!server) return;
  const s = server;
  server = null;
  s.closeAllConnections?.();
  await new Promise<void>((resolve) => s.close(() => resolve()));
}

async function makeUser() {
  const stamp = `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  const email = `oidc.rotation.${stamp}@example.id`;
  const user = await prisma.user.create({
    data: { displayName: "Rotation Test User", identityStatus: "VERIFIED", role: "USER", email },
  });
  createdUserIds.push(user.id);
  await prisma.identityProvider.create({
    data: { userId: user.id, type: "EMAIL", externalId: email, verified: true },
  });
  for (const purpose of ["SSO_AUTHENTICATION", "PROFILE_LINKING", "MARKETING_COMMUNICATION"] as const) {
    await prisma.consentRecord.create({ data: { userId: user.id, purpose, status: "NOT_SET", version: 3 } });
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
  return `nexus-session=${rawToken}`;
}

class Jar {
  cookies = new Map<string, string>();
  constructor(nexusCookie: string) {
    const [name, value] = nexusCookie.split("=");
    this.cookies.set(name, value);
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
      headers: { connection: "close", cookie: this.header(), ...(opts.headers ?? {}) },
    });
    this.store(res);
    return res;
  }
}

async function issueIdToken(jar: Jar): Promise<string> {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  let url =
    `${ISSUER}/auth?client_id=${CLIENT.client_id}&response_type=code` +
    `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&scope=${encodeURIComponent("openid profile email")}` +
    `&state=${randomBytes(8).toString("hex")}&nonce=${randomBytes(8).toString("hex")}` +
    `&code_challenge=${challenge}&code_challenge_method=S256&prompt=consent`;
  let callback: URL | null = null;
  for (let hop = 0; hop < 12 && !callback; hop++) {
    const res = await jar.go(url);
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      const next = new URL(location, ISSUER);
      if (next.origin === `http://localhost:${CLIENT.port}`) callback = next;
      else url = next.toString();
      continue;
    }
    if (res.status === 200 && url.includes("/interaction/")) {
      const uid = new URL(url).pathname.split("/")[2];
      const confirm = await jar.go(`${ISSUER}/interaction/${uid}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams().toString(),
      });
      const loc = confirm.headers.get("location");
      if (!loc) throw new Error(`confirm did not redirect (${confirm.status})`);
      url = new URL(loc, ISSUER).toString();
      continue;
    }
    throw new Error(`flow stalled at ${url} (${res.status})`);
  }
  if (!callback) throw new Error("flow never reached the callback");
  const code = callback.searchParams.get("code");
  const tokenRes = await fetch(`${ISSUER}/token`, {
    method: "POST",
    headers: { connection: "close", "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${BASIC}` },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: code!,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }).toString(),
  });
  const body = (await tokenRes.json()) as Record<string, unknown>;
  expect(tokenRes.status).toBe(200);
  return body.id_token as string;
}

function jwtKid(jwt: string): string {
  return (JSON.parse(Buffer.from(jwt.split(".")[0], "base64url").toString()) as { kid: string }).kid;
}

async function verifyAgainstLiveJwks(jwt: string): Promise<boolean> {
  const res = await fetch(`${ISSUER}/jwks`, { headers: { connection: "close" } });
  const jwks = (await res.json()) as { keys: Record<string, unknown>[] };
  const kid = jwtKid(jwt);
  const jwk = jwks.keys.find((k) => k.kid === kid);
  if (!jwk) return false;
  const key = createPublicKey({ key: jwk as never, format: "jwk" });
  const [h, p, s] = jwt.split(".");
  return cryptoVerify("RSA-SHA256", Buffer.from(`${h}.${p}`), key, Buffer.from(s, "base64url"));
}

afterAll(async () => {
  await stopProvider();
  for (const id of createdUserIds) {
    await prisma.consentRecord.deleteMany({ where: { userId: id } });
    await prisma.identityProvider.deleteMany({ where: { userId: id } });
    await prisma.session.deleteMany({ where: { userId: id } });
    await prisma.user.deleteMany({ where: { id } });
  }
});

describe("OIDC signing-key rotation via KeyStore (V6)", () => {
  it("pre-rotation tokens verify post-rotation; post-rotation tokens use the new kid; retired keys stop verifying", async () => {
    const key1 = store.signingJwk();
    await startProvider();
    const jar = new Jar(await makeUser());
    const t1 = await issueIdToken(jar);
    expect(jwtKid(t1)).toBe(key1.kid);
    expect(await verifyAgainstLiveJwks(t1)).toBe(true);

    // Rotate and restart the provider with the rollover key set.
    const key2 = store.rotate();
    expect(key2.kid).not.toBe(key1.kid);
    await stopProvider();
    await startProvider();

    // JWKS publishes BOTH public keys and no private material.
    const jwksRes = await fetch(`${ISSUER}/jwks`, { headers: { connection: "close" } });
    const jwksText = await jwksRes.text();
    const jwks = JSON.parse(jwksText) as { keys: { kid: string }[] };
    expect(jwks.keys.map((k) => k.kid).sort()).toEqual([key1.kid, key2.kid].sort());
    expect(jwksText).not.toMatch(/"d"\s*:/);

    // The pre-rotation token still verifies (rollover window)…
    expect(await verifyAgainstLiveJwks(t1)).toBe(true);
    // …and new tokens are signed with the new kid.
    const t2 = await issueIdToken(jar);
    expect(jwtKid(t2)).toBe(key2.kid);
    expect(await verifyAgainstLiveJwks(t2)).toBe(true);

    // Retire the old key (in production: only after the documented
    // wait — max ID-token lifetime + clock tolerance) and restart.
    store.retire(key1.kid);
    await stopProvider();
    await startProvider();
    expect(await verifyAgainstLiveJwks(t1)).toBe(false);
    expect(await verifyAgainstLiveJwks(t2)).toBe(true);
  }, 90_000);
});
