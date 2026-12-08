/**
 * NEXUS-ID as an OpenID Connect Provider (V4, Phase 2).
 *
 * Built on `oidc-provider` (panva/node-oidc-provider) — a maintained,
 * certification-tested OIDC implementation — NOT hand-rolled protocol
 * primitives (see docs/adr/0010 for the evaluation). Configuration is
 * deliberately restrictive:
 *
 *  - Authorization Code Flow ONLY (response_types: ["code"] per client).
 *  - PKCE required for every client, and oidc-provider v9 verifies S256
 *    only (a `plain` challenge can never complete).
 *  - Exact redirect URI matching (the library never does prefix matching).
 *  - RS256 ID tokens, JWKS published at /jwks, discovery at
 *    /.well-known/openid-configuration.
 *  - Short token lifetimes (access/ID token 10 minutes, code 60 seconds).
 *  - Refresh tokens rotate on every use; replaying a consumed refresh
 *    token revokes the whole grant family (library behaviour, tested).
 *
 * Authentication is NOT re-implemented here: the login interaction
 * resolves the EXISTING NEXUS-ID session cookie (opaque token, SHA-256
 * hash stored server-side — the V2 model) against the same database. With
 * no valid session, the browser is sent to the NEXUS-ID auth portal to
 * authenticate there, then returns to resume the interaction. The IdP's
 * own SSO session (oidc-provider's, 30-minute TTL) is what lets the
 * second and third client sign in without re-entering credentials.
 *
 * Claims are consent-aware and read LIVE from the central registry on
 * every issuance and every userinfo call (findAccount → claims):
 *  - `entitlements` scope → centrally derived tier + entitlement codes.
 *    The derivation below mirrors src/domain/entitlement.ts (the IdP is a
 *    separate process and cannot import the app's TypeScript; the rules
 *    are small, stable, and covered end-to-end by the federation tests).
 *  - `marketing` scope → marketing claims are present ONLY while the
 *    central MARKETING_COMMUNICATION consent is GRANTED. Revocation takes
 *    effect at the processing boundary: the next userinfo call omits them,
 *    even for a previously issued access token. ID tokens are
 *    point-in-time snapshots by design (documented limitation).
 */

import { createHash } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { generateKeyPairSync } from "crypto";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import Provider from "oidc-provider";
import { OIDC_CLIENTS, providerClientMetadata } from "./clients.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const KEYS_FILE = path.join(here, "keys", "jwks.json");

export const APP_ORIGIN = process.env.NEXUS_APP_ORIGIN ?? "http://localhost:3100";

/**
 * Demo signing key management: an RSA keypair generated once and persisted
 * as a JWK under oidc/keys/ (never logged, excluded from the app bundle).
 * Production would use a KMS/HSM with rotation; a single static demo key
 * is documented as such in ADR-0010.
 */
export function ensureDemoJwk() {
  if (existsSync(KEYS_FILE)) {
    return JSON.parse(readFileSync(KEYS_FILE, "utf8"));
  }
  mkdirSync(path.dirname(KEYS_FILE), { recursive: true });
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = privateKey.export({ format: "jwk" });
  jwk.kid = "nexus-id-demo-rs256-1";
  jwk.use = "sig";
  jwk.alg = "RS256";
  writeFileSync(KEYS_FILE, JSON.stringify(jwk, null, 2), { mode: 0o600 });
  return jwk;
}

// --- Central derivation (mirror of src/domain/entitlement.ts) -------------

const TIER1_CODES = ["WATCHLIST", "GAME_UID_LINK", "TX_HISTORY", "LOYALTY"];
const TIER2_CODES = ["CROSS_PLATFORM_SSO", "DRAMAHITS_VIP", "PASARGAMES_EXCLUSIVE", "SPEED_BOOST_50"];

export function deriveTierAndEntitlements(user) {
  const registered = user.providers.some((p) => p.type === "WHATSAPP" || p.type === "EMAIL");
  const rel = user.relationships[0];
  const tier2 = Boolean(
    registered && rel?.type === "CBN_FIBER" && rel.status === "ACTIVE" && rel.verifiedByServer,
  );
  const tier = !registered ? 0 : tier2 ? 2 : 1;
  const entitlements = [
    "BASIC_BROWSING",
    ...(tier >= 1 ? TIER1_CODES : []),
    ...(tier === 2 ? TIER2_CODES : []),
  ];
  return { tier, entitlements };
}

// --- NEXUS-ID session resolution (the V2 model, read-only here) -----------

function parseCookies(header) {
  const out = {};
  for (const part of (header ?? "").split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

async function resolveNexusSession(prisma, req) {
  const token = parseCookies(req.headers.cookie)["nexus-session"];
  if (!token) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const session = await prisma.session.findUnique({ where: { tokenHash } });
  if (!session || session.status !== "ACTIVE") return null;
  if (session.expiresAt.getTime() <= Date.now()) return null;
  return session;
}

// --- Provider factory -------------------------------------------------------

export function createOidcProvider({ issuer, prisma, jwk, jwks, adapterFactory, ttlOverrides = {}, clockTolerance }) {
  const provider = new Provider(issuer, {
    ...(clockTolerance !== undefined ? { clockTolerance } : {}),
    clients: OIDC_CLIENTS.map(providerClientMetadata),
    // V6 (Phase 4): keys come from the KeyStore abstraction
    // (oidc/key-store.mjs). `jwks` (array, dual-key rollover window)
    // takes precedence; the single-`jwk` form remains for tests.
    jwks: { keys: jwks ?? [jwk ?? ensureDemoJwk()] },
    // V6 (Phase 2, ADR-0014): when an adapter factory is supplied, ALL
    // protocol state (codes, tokens, grants, sessions, interactions) is
    // persisted through oidc-provider's documented adapter interface
    // instead of living in this process's memory. start.mjs always
    // supplies the Prisma adapter; in-process tests that omit it keep
    // the library's MemoryAdapter.
    ...(adapterFactory ? { adapter: adapterFactory } : {}),
    scopes: ["openid", "offline_access", "profile", "email", "entitlements", "marketing"],
    claims: {
      profile: ["name"],
      email: ["email", "email_verified"],
      entitlements: ["nexus_tier", "nexus_identity_status", "nexus_entitlements"],
      marketing: ["marketing_opt_in", "marketing_consent_version"],
    },
    pkce: { required: () => true },
    // Rotate on EVERY refresh (stricter than the library default of
    // rotating only after 70% of the token lifetime). Combined with the
    // library's grant-family revocation on reuse of a consumed token,
    // this is the replay-detection posture required for the demo.
    rotateRefreshToken: () => true,
    features: {
      devInteractions: { enabled: false },
      // RFC 7009 revocation and RFC 7662 introspection are DISABLED by
      // default in oidc-provider v9; the V4 continuation requires both:
      // clients must be able to revoke tokens, and relying parties (and
      // the negative-path tests) verify token state at introspection
      // instead of trusting cached userinfo. Enabled 2026-12-08 (V4
      // continuation) — before this, /token/revocation did not exist.
      revocation: { enabled: true },
      introspection: { enabled: true },
    },
    interactions: {
      url: (ctx, interaction) => `/interaction/${interaction.uid}`,
    },
    ttl: {
      AuthorizationCode: 60,
      AccessToken: 600, // 10 minutes
      IdToken: 600, // 10 minutes
      RefreshToken: 7 * 24 * 3600,
      Interaction: 600,
      Grant: 7 * 24 * 3600,
      Session: 1800, // 30-minute IdP SSO window (documented limitation)
      ...ttlOverrides, // test seam (e.g. a 1-second access token)
    },
    cookies: {
      // Demo cookie signing keys (env-overridable). Never log these.
      keys: (process.env.OIDC_COOKIE_KEYS ?? "nexus-id-dev-cookie-key-1,nexus-id-dev-cookie-key-2").split(","),
    },
    findAccount: async (ctx, id) => {
      const user = await prisma.user.findUnique({
        where: { id },
        include: { providers: true, relationships: true },
      });
      if (!user) throw new Error(`NEXUS-ID account ${id} no longer exists.`);
      return {
        accountId: user.id,
        async claims(use, scope) {
          const scopes = new Set(typeof scope === "string" ? scope.split(" ") : [...scope]);
          const out = { sub: user.id };
          if (scopes.has("profile")) out.name = user.displayName;
          if (scopes.has("email") && user.email) {
            out.email = user.email;
            out.email_verified = Boolean(user.providers.find((p) => p.type === "EMAIL")?.verified);
          }
          if (scopes.has("entitlements")) {
            const { tier, entitlements } = deriveTierAndEntitlements(user);
            out.nexus_tier = tier;
            out.nexus_identity_status = user.identityStatus;
            out.nexus_entitlements = entitlements;
          }
          if (scopes.has("marketing")) {
            // Read LIVE from the central consent registry on every call:
            // revocation is effective at this processing boundary.
            const consent = await prisma.consentRecord.findUnique({
              where: { userId_purpose: { userId: user.id, purpose: "MARKETING_COMMUNICATION" } },
            });
            if (consent?.status === "GRANTED") {
              out.marketing_opt_in = true;
              out.marketing_consent_version = consent.version;
            }
          }
          return out;
        },
      };
    },
    renderError(ctx, out, error) {
      ctx.type = "html";
      ctx.body = `<!doctype html><html><head><title>NEXUS-ID — authorization error</title></head>
<body style="font-family:system-ui;margin:3rem;max-width:40rem">
<h1>Authorization error</h1>
<p>The authorization request could not be completed.</p>
<pre style="background:#f1f5f9;padding:1rem;white-space:pre-wrap">${escapeHtml(error?.error_description ?? error?.message ?? "unknown error")}</pre>
<p><a href="${APP_ORIGIN}/auth">Return to the NEXUS-ID portal</a></p>
</body></html>`;
    },
  });
  return provider;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// --- Interaction (login + consent) HTTP handling ----------------------------

const SCOPE_DESCRIPTIONS = {
  openid: ["Sign you in", "Essential — proves who you are to the application."],
  profile: ["Your name", "Essential sign-in profile information."],
  email: ["Your email address", "Essential sign-in profile information."],
  entitlements: ["Your membership tier & entitlements", "Essential — centrally derived by NEXUS-ID; the application cannot edit these."],
  offline_access: ["Stay signed in (refresh token)", "Optional — lets the application refresh your access without sending you back here. Tokens rotate on every use."],
  marketing: ["Marketing communication claims", "Optional — tells the application whether you currently allow marketing communication, read live from your central consent."],
};

function pageShell(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)} — NEXUS-ID</title>
<meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#0a1633;margin:0;padding:2rem 1rem">
<main style="max-width:34rem;margin:2rem auto;background:#fff;border-radius:12px;padding:2rem;box-shadow:0 10px 40px rgba(0,0,0,.35)">
<div style="font-weight:800;letter-spacing:.08em;color:#0a1633;font-size:.8rem">NEXUS-ID · IDENTITY PROVIDER</div>
${body}
</main></body></html>`;
}

async function handleInteraction(provider, prisma, issuer, req, res) {
  // Path shapes: /interaction/:uid, /interaction/:uid/confirm, /interaction/:uid/abort
  const uid = new URL(req.url, issuer).pathname.split("/")[2];
  const details = await provider.interactionDetails(req, res);
  const { prompt, params, session } = details;

  if (req.method === "POST" && new URL(req.url, issuer).pathname.endsWith("/abort")) {
    const url = await provider.interactionResult(req, res, {
      error: "access_denied",
      error_description: "The user denied the authorization request at NEXUS-ID.",
    }, { mergeWithLastSubmission: false });
    res.writeHead(303, { location: url });
    return res.end();
  }

  if (prompt.name === "login") {
    const nexusSession = await resolveNexusSession(prisma, req);
    if (!nexusSession) {
      // Not authenticated at NEXUS-ID yet: hand the browser to the portal.
      // The session cookie the portal issues is host-scoped to localhost,
      // so it will be presented here when the browser returns.
      const returnTo = `${issuer}/interaction/${uid}`;
      res.writeHead(303, { location: `${APP_ORIGIN}/auth?return_to=${encodeURIComponent(returnTo)}` });
      return res.end();
    }
    const url = await provider.interactionResult(req, res, {
      login: { accountId: nexusSession.userId },
    }, { mergeWithLastSubmission: false });
    res.writeHead(303, { location: url });
    return res.end();
  }

  if (prompt.name === "consent") {
    const clientMeta = OIDC_CLIENTS.find((c) => c.client_id === params.client_id);
    const clientName = clientMeta?.appName ?? params.client_id;
    const accountId = session?.accountId;
    const user = accountId
      ? await prisma.user.findUnique({ where: { id: accountId }, include: { providers: true, relationships: true } })
      : null;
    const marketingConsent = accountId
      ? await prisma.consentRecord.findUnique({
          where: { userId_purpose: { userId: accountId, purpose: "MARKETING_COMMUNICATION" } },
        })
      : null;
    const marketingGranted = marketingConsent?.status === "GRANTED";
    const requested = String(params.scope ?? "").split(" ").filter(Boolean);
    const missing = details.prompt.details.missingOIDCScope ?? requested;

    if (req.method === "POST") {
      const form = new URLSearchParams(await readBody(req));
      const acceptedOptional = new Set(form.getAll("optional_scope"));
      let grant = session?.grantId ? await provider.Grant.find(session.grantId) : undefined;
      if (!grant) {
        grant = new provider.Grant({ accountId, clientId: params.client_id });
      }
      const essential = missing.filter((s) => s !== "marketing" && s !== "offline_access");
      const accepted = [
        ...essential,
        ...missing.filter((s) => {
          if (!acceptedOptional.has(s)) return false;
          // Server-side gate (not just a disabled checkbox in the UI):
          // the marketing scope can only enter a grant while the central
          // Marketing Communication consent is GRANTED.
          if (s === "marketing") return marketingGranted;
          return s === "offline_access";
        }),
      ];
      if (accepted.length > 0) grant.addOIDCScope(accepted.join(" "));
      // Every other requested scope is recorded as REJECTED on the grant:
      // the provider's consent check is satisfied by scopes being
      // "encountered" (granted or rejected). Without this, a scope the
      // user declined — or one gated off by central consent — would
      // re-prompt forever instead of completing without that scope.
      const rejected = missing.filter((s) => !accepted.includes(s));
      if (rejected.length > 0) grant.rejectOIDCScope(rejected.join(" "));
      const missingClaims = details.prompt.details.missingOIDCClaims ?? [];
      if (missingClaims.length > 0) grant.addOIDCClaims(missingClaims);
      const grantId = await grant.save();
      const url = await provider.interactionResult(req, res, { consent: { grantId } }, { mergeWithLastSubmission: false });
      res.writeHead(303, { location: url });
      return res.end();
    }

    const scopeRow = (scope, optional) => {
      const [label, description] = SCOPE_DESCRIPTIONS[scope] ?? [scope, ""];
      const isMarketing = scope === "marketing";
      const disabled = isMarketing && !marketingGranted;
      const control = optional
        ? `<input type="checkbox" name="optional_scope" value="${escapeHtml(scope)}" data-testid="consent-scope-${escapeHtml(scope)}" ${disabled ? "disabled" : "checked"} style="margin-top:.2rem">`
        : `<span title="Essential" style="color:#047857;font-weight:700">✓</span>`;
      return `<label style="display:flex;gap:.6rem;padding:.55rem 0;border-bottom:1px solid #e2e8f0;align-items:flex-start">
        ${control}
        <span><strong>${escapeHtml(label)}</strong> <code style="color:#64748b;font-size:.8em">${escapeHtml(scope)}</code><br>
        <span style="color:#475569;font-size:.9em">${escapeHtml(description)}</span>
        ${disabled ? `<br><span style="color:#b45309;font-size:.85em">Unavailable: your central Marketing Communication consent is currently ${escapeHtml(marketingConsent?.status ?? "NOT_SET")}. You can change it any time in My NEXUS-ID → Privacy &amp; Consent; claims follow the central record, never this page.</span>` : ""}
        </span></label>`;
    };
    const rows = requested.map((s) => scopeRow(s, s === "marketing" || s === "offline_access")).join("");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(pageShell("Authorize application", `
      <h1 style="margin:.4rem 0">Authorize ${escapeHtml(clientName)}</h1>
      <p style="color:#475569">${escapeHtml(clientName)} (SIMULATED client application) wants to sign you in with NEXUS-ID
      ${user ? `as <strong>${escapeHtml(user.displayName)}</strong>` : ""}. NEXUS-ID — not the application — decides
      your tier and entitlements, and reads your consent live from the central registry.</p>
      <form method="post" action="/interaction/${escapeHtml(uid)}/confirm">
        ${rows}
        <div style="display:flex;gap:.6rem;margin-top:1.2rem">
          <button type="submit" data-testid="consent-approve" style="background:#0a1633;color:#fff;border:0;border-radius:8px;padding:.6rem 1.2rem;font-weight:600;cursor:pointer">Approve</button>
        </div>
      </form>
      <form method="post" action="/interaction/${escapeHtml(uid)}" style="margin-top:.6rem">
        <input type="hidden" name="_abort" value="1">
        <button type="submit" formaction="/interaction/${escapeHtml(uid)}/abort" style="background:#fff;color:#b91c1c;border:1px solid #fecaca;border-radius:8px;padding:.6rem 1.2rem;font-weight:600;cursor:pointer">Deny</button>
      </form>`));
  }

  res.writeHead(400, { "content-type": "text/html; charset=utf-8" });
  return res.end(pageShell("Unsupported interaction", `<h1>Unsupported interaction</h1><p>Prompt: ${escapeHtml(prompt.name)}</p>`));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * HTTP front controller: /interaction/* is ours (login + consent UX);
 * everything else is the OIDC provider itself.
 */
export function createOidcServer({ issuer, prisma, jwk, jwks, adapterFactory, ttlOverrides, clockTolerance }) {
  const provider = createOidcProvider({ issuer, prisma, jwk, jwks, adapterFactory, ttlOverrides, clockTolerance });
  const callback = provider.callback();
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, issuer);
      // V5 operational endpoints (not part of the OIDC protocol surface):
      // /health is liveness (process up), /ready additionally proves the
      // shared NEXUS-ID database answers — the provider must not accept
      // authorization traffic it cannot resolve sessions against.
      if (url.pathname === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ status: "ok", service: "nexus-id-idp", issuer }));
      }
      if (url.pathname === "/ready") {
        try {
          await prisma.$queryRaw`SELECT 1`;
          res.writeHead(200, { "content-type": "application/json" });
          return res.end(JSON.stringify({ status: "ready", service: "nexus-id-idp", checks: { database: "ok" } }));
        } catch {
          res.writeHead(503, { "content-type": "application/json" });
          return res.end(JSON.stringify({ status: "not_ready", service: "nexus-id-idp", checks: { database: "error" } }));
        }
      }
      if (url.pathname.startsWith("/interaction/")) {
        // /interaction/:uid and /interaction/:uid/confirm and /abort all
        // resolve the same interaction; the confirm POST lands on
        // /interaction/:uid/confirm — normalize to the uid segment.
        await handleInteraction(provider, prisma, issuer, req, res);
        return;
      }
      await callback(req, res);
    } catch (err) {
      if (res.headersSent) return;
      const isSessionGone = err?.name === "SessionNotFound" || /interaction session/.test(err?.message ?? "");
      res.writeHead(isSessionGone ? 400 : 500, { "content-type": "text/html; charset=utf-8" });
      res.end(pageShell("Authorization error", `
        <h1>${isSessionGone ? "This authorization session has expired" : "Something went wrong"}</h1>
        <p>${isSessionGone
          ? "Authorization requests are short-lived. Please start the sign-in again from the application."
          : escapeHtml(err?.message ?? "unknown error")}</p>
        <p><a href="${APP_ORIGIN}/auth">Return to the NEXUS-ID portal</a></p>`));
    }
  });
  return { provider, server };
}
