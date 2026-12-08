# Secrets rotation guide (V5)

Every secret in NEXUS-ID, where it lives, and how to rotate it. Values
are NEVER printed in logs (verified by scripts/scan-logs.mjs) and never
committed: `.env` is git-ignored, `.env.example` contains placeholders
only. In strict profiles (staging/production) startup refuses published
DEV-ONLY values and secrets shorter than 32 characters (HMAC secrets) —
see ADR-0012.

| Secret | Used by | Env var | Storage |
|---|---|---|---|
| OTP HMAC key | app (OTP challenge digests) | `OTP_HMAC_SECRET` | env / secret manager |
| Email verification HMAC key | app (link-verification token digests) | `EMAIL_VERIFICATION_SECRET` | env / secret manager |
| Session cookie signing keys | OIDC provider (its internal cookies) | `OIDC_COOKIE_KEYS` (comma-separated, first = current) | env / secret manager |
| OIDC client secret — diCBN | provider + diCBN client only | `DICBN_CLIENT_SECRET` | env / secret manager |
| OIDC client secret — DramaHits | provider + DramaHits client only | `DRAMAHITS_CLIENT_SECRET` | env / secret manager |
| OIDC client secret — PasarGames | provider + PasarGames client only | `PASARGAMES_CLIENT_SECRET` | env / secret manager |
| RS256 signing key (PRIVATE) | OIDC provider only | file `oidc/keys/jwks.json` (path overridable via `OIDC_JWKS_PATH`) | encrypted backup, 0600 |

## OTP HMAC secret (`OTP_HMAC_SECRET`)

Effect of rotation: all outstanding OTP challenges become unverifiable
(their stored digests were keyed with the old secret) — users simply
request a new code. There is no dual-key window for OTP digests by
design: challenge TTL is 5 minutes, so the blast radius is one TTL.

1. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
2. Set the new value in the app's environment.
3. Restart the app (`server.mjs` validates length ≥ 32 in strict profiles).
4. Announce/observe: OTP requests continue; verifies of pre-rotation
   codes fail with the generic invalid-code response (fail-closed).

## Email verification secret (`EMAIL_VERIFICATION_SECRET`)

Same procedure and same semantics: outstanding verification links
(15-minute TTL, single-use) die at rotation; users request a fresh
link. Rotate on the same schedule as the OTP secret.

## OIDC client secrets (one per client)

Each client authenticates to the token endpoint with its own secret.
Rotation is per client and does not affect the other two:

1. Generate a new secret (≥ 32 chars).
2. Update the secret in BOTH places: the provider's environment and
   that client's environment (each client process reads only its own
   variable — V5 per-client separation).
3. Restart the provider, then that client. In-flight authorization
   codes (10-minute TTL) issued before the restart are lost because
   provider protocol state is in-memory (documented limitation);
   schedule rotations in a low-traffic window.
4. Verify: run the federation Playwright spec
   (`npx playwright test tests/e2e/federation.spec.ts`) against the
   restarted topology.

There is no dual-secret acceptance window in oidc-provider's static
client registration; rotation is a coordinated restart, not a rolling
overlap. For the competition prototype this is acceptable and stated
plainly; a production deployment would front the provider with a
client-credentials store supporting overlap.

## RS256 signing key (OIDC provider)

The provider signs ID/access tokens with the private key in
`oidc/keys/jwks.json`. The corresponding PUBLIC components are the only
thing ever served, at the JWKS endpoint (`jwks_uri` from discovery);
the private key is never sent to clients, never logged, and the file is
git-ignored. Verified in V4/V5: the integration suite fetches JWKS and
verifies signatures with the public key only, and the log scan checks
for private-key markers.

### Rotation with a dual-key rollover window

oidc-provider publishes every key in the configured JWKS; relying
parties pick the key by `kid`. Rollover:

1. Generate a new RSA key pair; assign a NEW `kid`.
2. Append the new key (public + private) to `oidc/keys/jwks.json`
   alongside the existing key. Restart the provider. JWKS now serves
   BOTH public keys; existing tokens still verify everywhere.
3. New tokens are signed with the first key in the set — put the NEW
   key first so issuance switches immediately.
4. Wait at least the longest token lifetime (access token 1 h, ID
   token 1 h, refresh tokens rotate but are opaque to clients) — for
   this prototype, 24 h is a conservative window.
5. Remove the old key from the file; restart the provider. JWKS now
   serves only the new public key.
6. Back up the new file (encrypted, access-controlled) and destroy the
   old backup per policy. A lost signing key = all sessions/tokens
   unverifiable; a leaked one = forgeable tokens until removed from
   JWKS and all verifiers refresh.

### Backup of the signing key

The key file is part of the backup set (docs/backup-recovery.md):
copy `oidc/keys/jwks.json` into the same encrypted backup as the
database dumps, with 0600 permissions, and record the current `kid` in
the backup manifest. Restoring = placing the file back before starting
the provider; the provider refuses to generate a fresh demo key when
`APP_ENV` is staging/production, so a missing key fails loudly instead
of silently rotating identity.
