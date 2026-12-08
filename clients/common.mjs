/**
 * Shared factory for the three SIMULATED NEXUS-ID OIDC client applications
 * (diCBN, DramaHits, PasarGames.id). Each client is an independent Node
 * process on its own origin (port) with its own client_id/secret, its own
 * local session, and its own token validation — the factory only removes
 * triplicated plumbing; no state is shared between clients.
 *
 * Every client is a real OpenID Connect relying party (openid-client v6):
 *  - Authorization Code Flow with PKCE (S256), state, and nonce.
 *  - The ID token is verified by the library against the provider's JWKS
 *    (signature, issuer, audience, expiry, nonce) on every callback.
 *  - Identity, tier, entitlements, and marketing status come ONLY from
 *    NEXUS-ID (ID token claims at sign-in, the userinfo endpoint after).
 *    The client stores tokens and the last userinfo response; it has NO
 *    membership state of its own and nothing membership-shaped to edit.
 *  - "Refresh from NEXUS-ID" re-calls userinfo, so a central consent
 *    revocation is visible here at the next read — the processing
 *    boundary the architecture promises.
 */

import { createServer } from "http";
import { randomBytes } from "crypto";
import * as oidc from "openid-client";
import { ISSUER, clientOrigin } from "../oidc/clients.config.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function parseCookies(header) {
  const out = {};
  for (const part of (header ?? "").split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function createClientApp(clientDef) {
  const origin = clientOrigin(clientDef);
  const redirectUri = `${origin}${clientDef.redirectPath}`;
  const txCookie = `${clientDef.client_id.replace(/-/g, "_")}_tx`;
  const sessionCookie = `${clientDef.client_id.replace(/-/g, "_")}_session`;
  const transactions = new Map(); // txId -> { verifier, state, nonce, createdAt }
  const sessions = new Map(); // sid -> { claims, userinfo, accessToken, refreshToken, idToken, accessExpiresAt }

  let configPromise = null;
  const getConfig = () => {
    if (!configPromise) {
      // V5 reliability fix (audit V5-M4): a discovery attempt made while
      // the provider is down must NOT cache the rejection forever — the
      // client recovers on the next sign-in attempt once the provider is
      // back, without a client restart.
      configPromise = oidc.discovery(new URL(ISSUER), clientDef.client_id, clientDef.client_secret, undefined, {
        execute: [oidc.allowInsecureRequests], // demo issuer is http://localhost
      }).catch((err) => {
        configPromise = null;
        throw err;
      });
    }
    return configPromise;
  };

  const shell = (title, body) => `<!doctype html><html><head><meta charset="utf-8">
<title>${esc(title)} — ${esc(clientDef.appName)}</title><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:system-ui,-apple-system,sans-serif;margin:0;background:#f8fafc;color:#0f172a">
<header style="background:${clientDef.brand};color:#fff;padding:1rem 1.5rem;display:flex;justify-content:space-between;align-items:center">
  <div><strong style="font-size:1.15rem">${esc(clientDef.appName)}</strong> <span style="opacity:.85">· ${esc(clientDef.tagline)}</span></div>
  <span style="background:rgba(255,255,255,.18);padding:.25rem .6rem;border-radius:999px;font-size:.75rem;font-weight:700">SIMULATED CLIENT APPLICATION</span>
</header>
<main style="max-width:56rem;margin:0 auto;padding:1.5rem">${body}</main>
<footer style="max-width:56rem;margin:0 auto;padding:0 1.5rem 2rem;color:#64748b;font-size:.85rem">
  This is a simulated ${esc(clientDef.appName)} built only to demonstrate federated sign-in. It is not the real service and holds no membership state of its own — identity, tier, entitlements and consent status are issued and revoked by NEXUS-ID.
</footer></body></html>`;

  const card = (title, inner) => `<section style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:1.2rem 1.4rem;margin-bottom:1rem">
<h2 style="margin:.1rem 0 .7rem;font-size:1.05rem">${esc(title)}</h2>${inner}</section>`;

  const btn = (label, attrs, primary = true) => `<button ${attrs} style="background:${primary ? clientDef.brand : "#fff"};color:${primary ? "#fff" : "#0f172a"};border:1px solid ${primary ? clientDef.brand : "#cbd5e1"};border-radius:8px;padding:.55rem 1.1rem;font-weight:600;cursor:pointer">${esc(label)}</button>`;

  function landing(notice, error) {
    return shell("Sign in", `
      ${notice ? `<p style="background:#ecfdf5;border:1px solid #a7f3d0;padding:.7rem 1rem;border-radius:8px">${esc(notice)}</p>` : ""}
      ${error ? `<p style="background:#fef2f2;border:1px solid #fecaca;padding:.7rem 1rem;border-radius:8px" role="alert">${esc(error)}</p>` : ""}
      ${card(`Welcome to ${clientDef.appName}`, `
        <p style="color:#475569">${esc(clientDef.blurb)}</p>
        <p style="color:#475569">Sign in once with your NEXUS-ID account. If you are already signed in at NEXUS-ID
        (for example because you just used another DIGDAYA service), you will not be asked for credentials again.</p>
        <form method="get" action="/login">${btn("Sign in with NEXUS-ID", 'type="submit" data-testid="signin"')}</form>`)}`);
  }

  function profile(session, notice, error) {
    const ui = session.userinfo;
    const claims = session.claims;
    const tier = ui.nexus_tier ?? claims.nexus_tier ?? 0;
    const entitlements = ui.nexus_entitlements ?? claims.nexus_entitlements ?? [];
    const marketingIn = ui.marketing_opt_in === true;
    const expiresInS = Math.max(0, Math.round((session.accessExpiresAt - Date.now()) / 1000));
    return shell("Your account", `
      ${notice ? `<p style="background:#ecfdf5;border:1px solid #a7f3d0;padding:.7rem 1rem;border-radius:8px">${esc(notice)}</p>` : ""}
      ${error ? `<p style="background:#fef2f2;border:1px solid #fecaca;padding:.7rem 1rem;border-radius:8px" role="alert">${esc(error)}</p>` : ""}
      ${card("Identity (from NEXUS-ID)", `
        <p style="margin:.2rem 0">Signed in as <strong>${esc(ui.name ?? claims.name ?? "—")}</strong></p>
        <p style="margin:.2rem 0;color:#475569">Email: ${esc(ui.email ?? "—")} ${ui.email ? (ui.email_verified ? "(verified)" : "(not verified)") : ""}</p>
        <p style="margin:.2rem 0;color:#475569">NEXUS-ID subject: <code>${esc(ui.sub)}</code></p>`)}
      ${card("Membership — decided by NEXUS-ID, not by this app", `
        <p style="margin:.2rem 0">Tier: <strong data-testid="tier">Tier ${esc(tier)}</strong> · Identity status: ${esc(ui.nexus_identity_status ?? claims.nexus_identity_status ?? "—")}</p>
        <p style="margin:.4rem 0;color:#475569">Entitlements delivered in your tokens/userinfo:</p>
        <p>${entitlements.map((e) => `<span style="display:inline-block;background:#eef2ff;border:1px solid #c7d2fe;border-radius:999px;padding:.15rem .6rem;margin:.15rem;font-size:.85rem">${esc(e)}</span>`).join(" ") || "<em>none</em>"}</p>
        <p style="color:#64748b;font-size:.9rem">This application cannot grant, edit, or revoke any of these — they are re-derived by NEXUS-ID from your identity and CBN relationship on every read.</p>`)}
      ${card("Marketing communication (optional scope, central consent)", `
        <p data-testid="marketing-status" style="margin:.2rem 0">${marketingIn
          ? `<strong style="color:#047857">OPTED IN</strong> — NEXUS-ID userinfo currently returns marketing claims (central consent v${esc(ui.marketing_consent_version)}).`
          : `<strong style="color:#b45309">NO MARKETING CLAIMS</strong> — NEXUS-ID userinfo returns no marketing claims for this account, so this application must treat it as opted out (fail closed). Either the marketing scope was not approved for this app, or the central Marketing Communication consent is not GRANTED.`}</p>
        <p style="color:#64748b;font-size:.9rem">Essential sign-in scopes (openid, profile, email, entitlements) are separate from this optional marketing scope. Revoke marketing in My NEXUS-ID → Privacy &amp; Consent, then press “Refresh from NEXUS-ID” here: the claim disappears at that processing boundary.</p>`)}
      ${card("Tokens held by this application", `
        <p style="margin:.2rem 0;color:#475569">Access token expires in ~${expiresInS}s (10-minute lifetime). Refresh token: ${session.refreshToken ? "present (rotates on every use; replaying an old one revokes the session family at NEXUS-ID)" : "none"}.</p>
        <div style="display:flex;gap:.6rem;flex-wrap:wrap">
          <form method="post" action="/refresh-userinfo">${btn("Refresh from NEXUS-ID (userinfo)", 'type="submit" data-testid="refresh-userinfo"', false)}</form>
          <form method="post" action="/refresh-tokens">${btn("Rotate refresh token", 'type="submit" data-testid="refresh-tokens"', false)}</form>
          <form method="get" action="/logout">${btn("Sign out", 'type="submit"', false)}</form>
        </div>`)}`);
  }

  async function handle(req, res) {
    const url = new URL(req.url, origin);
    const cookies = parseCookies(req.headers.cookie);
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers });
      res.end(body);
    };
    const redirect = (location, headers = {}) => {
      res.writeHead(303, { location, ...headers });
      res.end();
    };

    // V5 operational endpoint: liveness only (this process holds no
    // database connection; its dependency, the IdP, is exercised by the
    // sign-in flow itself and reported by the app's /api/ops/status).
    if (url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ status: "ok", service: clientDef.client_id, issuer: ISSUER }));
    }

    if (url.pathname === "/") {
      const session = sessions.get(cookies[sessionCookie] ?? "");
      const notice = url.searchParams.get("notice") ?? undefined;
      const error = url.searchParams.get("error") ?? undefined;
      return send(200, session ? profile(session, notice, error) : landing(notice, error));
    }

    if (url.pathname === "/login") {
      const config = await getConfig();
      const verifier = oidc.randomPKCECodeVerifier();
      const challenge = await oidc.calculatePKCECodeChallenge(verifier);
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const txId = randomBytes(16).toString("hex");
      transactions.set(txId, { verifier, state, nonce, createdAt: Date.now() });
      const authUrl = oidc.buildAuthorizationUrl(config, {
        redirect_uri: redirectUri,
        scope: "openid profile email entitlements marketing offline_access",
        // prompt=consent is required for the offline_access scope to be
        // honored (refresh tokens are only issued after explicit consent).
        prompt: "consent",
        state, nonce,
        code_challenge: challenge,
        code_challenge_method: "S256",
      });
      return redirect(authUrl.toString(), {
        "set-cookie": `${txCookie}=${txId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`,
      });
    }

    if (url.pathname === clientDef.redirectPath) {
      const tx = transactions.get(cookies[txCookie] ?? "");
      if (!tx) return redirect(`/?error=${encodeURIComponent("Sign-in transaction expired or missing. Please start again.")}`);
      transactions.delete(cookies[txCookie]);
      try {
        const config = await getConfig();
        const currentUrl = new URL(`${origin}${req.url}`);
        const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
          pkceCodeVerifier: tx.verifier,
          expectedState: tx.state,
          expectedNonce: tx.nonce,
          idTokenExpected: true,
        });
        const claims = tokens.claims();
        const userinfo = await oidc.fetchUserInfo(config, tokens.access_token, claims.sub);
        const sid = randomBytes(24).toString("hex");
        sessions.set(sid, {
          claims, userinfo,
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token ?? null,
          idToken: tokens.id_token,
          accessExpiresAt: Date.now() + (tokens.expires_in ?? 600) * 1000,
        });
        return redirect("/?notice=" + encodeURIComponent(`Signed in via NEXUS-ID. Your ID token was verified against the provider JWKS (issuer, audience, expiry, nonce).`), {
          "set-cookie": `${sessionCookie}=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`,
        });
      } catch (err) {
        return redirect(`/?error=${encodeURIComponent(`Sign-in failed validation: ${err.message}`)}`);
      }
    }

    const session = sessions.get(cookies[sessionCookie] ?? "");
    if (!session) return redirect("/");

    if (url.pathname === "/refresh-userinfo" && req.method === "POST") {
      await readBody(req);
      try {
        const config = await getConfig();
        session.userinfo = await oidc.fetchUserInfo(config, session.accessToken, session.claims.sub);
        return redirect("/?notice=" + encodeURIComponent("Userinfo refreshed from NEXUS-ID. Claims above are the CURRENT central state, not a cached copy."));
      } catch (err) {
        return redirect("/?error=" + encodeURIComponent(`Userinfo refresh failed (${err.message}). The access token may have expired — rotate the refresh token or sign in again.`));
      }
    }

    if (url.pathname === "/refresh-tokens" && req.method === "POST") {
      await readBody(req);
      if (!session.refreshToken) return redirect("/?error=" + encodeURIComponent("No refresh token is held for this session."));
      try {
        const config = await getConfig();
        const tokens = await oidc.refreshTokenGrant(config, session.refreshToken);
        session.accessToken = tokens.access_token;
        session.refreshToken = tokens.refresh_token ?? session.refreshToken;
        if (tokens.id_token) session.idToken = tokens.id_token;
        session.accessExpiresAt = Date.now() + (tokens.expires_in ?? 600) * 1000;
        session.userinfo = await oidc.fetchUserInfo(config, session.accessToken, session.claims.sub);
        return redirect("/?notice=" + encodeURIComponent("Tokens rotated: NEXUS-ID issued a new access token and a NEW refresh token. The previous refresh token is now consumed — replaying it would revoke this session family."));
      } catch (err) {
        sessions.delete(cookies[sessionCookie]);
        return redirect("/?error=" + encodeURIComponent(`Refresh failed and the local session was dropped: ${err.message}`));
      }
    }

    if (url.pathname === "/logout") {
      sessions.delete(cookies[sessionCookie]);
      try {
        const config = await getConfig();
        const endUrl = oidc.buildEndSessionUrl(config, {
          id_token_hint: session.idToken,
          post_logout_redirect_uri: `${origin}/`,
        });
        return redirect(endUrl.toString(), {
          "set-cookie": `${sessionCookie}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
        });
      } catch {
        return redirect("/", { "set-cookie": `${sessionCookie}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0` });
      }
    }

    return send(404, shell("Not found", "<p>Not found.</p>"));
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "text/html; charset=utf-8" });
      }
      res.end(shell("Error", `<p role="alert">${esc(err.message)}</p><p>If NEXUS-ID (the identity provider) is not running, start it with <code>npm run oidc</code>.</p>`));
    });
  });
  return server;
}
