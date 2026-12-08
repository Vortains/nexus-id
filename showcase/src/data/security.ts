/**
 * Security & Trust Center data: the controls a judge can inspect.
 * Each control names the finding(s) or ADR that evidence it.
 */

export interface SecurityControl {
  id: string;
  name: string;
  category: string;
  purpose: string;
  howItWorks: string;
  evidence: string;
}

export const securityControls: SecurityControl[] = [
  {
    id: "session-resolution",
    name: "Server-side session resolution",
    category: "Authentication",
    purpose: "The server — never the client — decides who a request acts as. This closed the audit's only High finding (F-01).",
    howItWorks:
      "Sign-in flows issue an opaque 256-bit session token; only its SHA-256 hash is stored. resolveActor derives the user ID and role solely from the session record and the stored user role. The old self-asserted x-nexus-role header path was deleted, not deprecated.",
    evidence: "F-01 Verified — forged-header tests green on both database bindings (ADR-0007).",
  },
  {
    id: "httponly-cookies",
    name: "HttpOnly session cookies",
    category: "Authentication",
    purpose: "Session tokens must not be readable by page scripts, so an XSS flaw cannot become a session theft.",
    howItWorks:
      "The raw token travels only in an HttpOnly, host-only cookie (no Domain attribute, so it cannot leak to another host; host-only scoping is also what enables cross-port SSO on the competition machine). The Secure flag follows the canonical environment profile. Bearer tokens are accepted for API clients.",
    evidence: "Verified in the V4 continuation audit — session cookie confirmed host-only; F-05 session-expiry suite green.",
  },
  {
    id: "pkce",
    name: "OIDC Authorization Code + PKCE S256",
    category: "Federation",
    purpose: "Bind each authorization code to the client instance that requested it, so an intercepted code is worthless elsewhere.",
    howItWorks:
      "Only the Authorization Code Flow is enabled, with PKCE S256 mandatory; the implicit flow is refused. Authorization codes live 60 seconds and are single-use; redirect URIs match exactly.",
    evidence: "OIDC integration suite (22 tests against the real provider) — code replay and PKCE failures are covered by the negative suite.",
  },
  {
    id: "state-nonce-signature",
    name: "State, nonce & signature validation",
    category: "Federation",
    purpose: "Prevent login CSRF, token substitution, and replay across clients and grants.",
    howItWorks:
      "Clients validate state and nonce on every callback and verify ID-token signatures against the provider JWKS (RS256). Audience binding is enforced per client: PasarGames credentials reject DramaHits codes and tokens, and a cross-client exchange attempt does not burn the rightful owner's code. Refresh tokens rotate on every use; replaying a consumed one revokes the whole family.",
    evidence: "Federation negative suite (9 tests): code replay, invalid audience, cross-client exchange, revocation, expired/revoked session detours.",
  },
  {
    id: "consent-ownership",
    name: "Consent ownership & central policy",
    category: "Authorization",
    purpose: "A user can change only their own consent, and every service reads the same central decision — no duplicated membership or consent state to desynchronize.",
    howItWorks:
      "Consent endpoints enforce owner-or-admin access (F-02). The registry is the source of truth: the OIDC consent handler re-checks it server-side at grant time, claims are recomputed live at userinfo, and marketing fails closed when consent is revoked or unverifiable.",
    evidence: "F-02 Verified; consent-revocation test document and the 16-step final journey (steps 6–11) prove propagation to all three clients.",
  },
  {
    id: "hash-chain",
    name: "Hash-chained audit records",
    category: "Integrity",
    purpose: "Make silent edits to audit or consent history detectable after the fact.",
    howItWorks:
      "AuditLog and ConsentHistory rows carry a sequence number, the previous row's hash, and their own SHA-256 entry hash. Chains are append-only by construction and verifiable in-app (GET /api/audit/integrity) and by an independent verifier.",
    evidence: "F-06 Verified (ADR-0008) — including the fix for a schema cascade that once rewrote audit rows on user deletion.",
  },
  {
    id: "checkpoints",
    name: "Ed25519 signed checkpoints",
    category: "Integrity",
    purpose: "Detect even an attacker who rewrites the entire history AND recomputes the whole chain — an attack local chain verification cannot see.",
    howItWorks:
      "Periodic checkpoints {chain, lastSeq, headHash, timestamp} are signed with a dedicated Ed25519 key and stored outside the database. An independent verifier (which reimplements both hash walks and imports no app code) checks chain consistency, checkpoint signatures and linkage, and head agreement.",
    evidence: "Anchor suite 3/3, including the full-recompute tamper test; both databases anchored, verifiers exit 0 at AT_CHECKPOINT. External immutable storage itself is NOT VERIFIED.",
  },
  {
    id: "keystore",
    name: "KeyStore & key rotation",
    category: "Key management",
    purpose: "Rotate OIDC signing keys without invalidating live tokens, and keep private key material out of every response and log.",
    howItWorks:
      "A KeyStore abstraction loads keys and selects the active key by kid; JWKS publishes public components only, ordered so the active key signs. Rotation: publish the new key alongside the old, switch signing, retire the old key only after the documented window (ID-token TTL 10 min + tolerance).",
    evidence: "Key-rotation suite: pre-rotation tokens verify post-rotation; retired keys' tokens fail; log scan confirms no private-key fragment in any log. KMS/HSM custody is NOT VERIFIED.",
  },
  {
    id: "canonical-env",
    name: "Canonical environment profile resolution",
    category: "Platform",
    purpose: "Startup validation and runtime gates must never disagree about which profile a process runs — the F-14 defect class.",
    howItWorks:
      "Every entrypoint resolves the profile once at startup and pins it into NEXUS_PROFILE (lib/env.mjs, ADR-0016). The pin is authoritative: later environment mutation — including Next.js setting NODE_ENV=production — cannot change a running process. Unknown APP_ENV values and pin conflicts fail startup in all five processes; orchestrators pass the pin explicitly to children.",
    evidence: "F-14 Verified — 15 env-canonical tests (derivation matrix, pin authority, post-startup mutation, orchestrator/child conflict) plus live startup-failure checks.",
  },
  {
    id: "demo-exclusion",
    name: "Production demo-route exclusion",
    category: "Platform",
    purpose: "Demo conveniences (account switcher, demo login) must not exist in a production artifact at all — gating alone leaves the code reachable if a gate fails.",
    howItWorks:
      "npm run build:production physically excludes the demo-accounts/demo-login routes and compiles a null stub for the switcher module. Under strict profiles the runtime gate is a second layer: demo endpoints return 404 and strict startup refuses demo mode entirely.",
    evidence: "Production build: 60 routes vs 62 standard; bundle greps for demo surfaces/secrets/private keys all zero; live 404 probes even with demo query parameters and headers; negative suite 6/6.",
  },
  {
    id: "otp-email",
    name: "OTP & email verification mechanics",
    category: "Authentication",
    purpose: "Short-lived, single-use proofs of possession for phone and email — without storing anything an attacker can replay or reverse.",
    howItWorks:
      "OTP codes are CSPRNG-generated, stored only as HMAC-SHA-256 digests (timingSafeEqual comparison), with 5 attempts, 5-minute TTL, cooldown, and rate caps. Email verification uses 256-bit single-use tokens of which only the HMAC digest is stored, 15-minute TTL, supersession of older tokens, and atomic consumption — a concurrent double-spend yields exactly one success.",
    evidence: "F-09 and F-10 Verified; F-07 mechanics Verified. Delivery transports (WhatsApp, email) remain simulated — NOT VERIFIED as vendor integrations.",
  },
  {
    id: "admin-authz",
    name: "Admin authorization & data masking",
    category: "Authorization",
    purpose: "Operational power (account management, sync replay, metrics, ops) is limited to authenticated administrators, and personal data is masked even for them.",
    howItWorks:
      "Admin APIs enforce an authenticated ADMIN session (401 unauthenticated, 403 non-admin). Phone numbers, emails, and identifiers are masked server-side in admin views, logs, and audit records; consumer APIs are scoped to the session's own user ID with no client-supplied user parameter.",
    evidence: "F-03 and F-08 Verified — 401/403/200 matrices in the ops and security suites; log-redaction scan passed over a real OTP journey.",
  },
];
