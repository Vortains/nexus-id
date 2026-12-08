# Key Management — OIDC signing keys (V6, Phase 4)

## Scope

The NEXUS-ID OIDC provider signs ID tokens with RS256. Those signing
keys are the highest-value secrets in the system: whoever holds one
can mint tokens for any account. This document covers their lifecycle.
(OTP/email HMAC secrets are environment-managed — see ADR-0012 and
docs/deployment.md — and the hash-chain anchor key has its own section
in docs/backup-recovery.md.)

## The KeyStore abstraction

All key handling goes through the KeyStore interface in
`oidc/key-store.mjs`:

| Operation | Meaning |
|---|---|
| `load()` | Load the key set; returns `{ keys, activeKid }`. |
| `signingJwk()` | The ACTIVE private key — signs new tokens. |
| `providerJwks()` | Keys in provider order: **active first**, then the rollover window. oidc-provider signs with the first JWKS entry matching alg/use, so this ordering IS the active-key selection at the provider seam. |
| `allJwks()` | Every stored key (insertion order). |
| `publicJwks()` | `{ keys: [...] }` with PUBLIC components only (`kty, kid, use, alg, n, e`) — the only form ever published or logged. |
| `rotate(kid?)` | Generate a new RSA-2048 key, append it, make it active. The previous key STAYS in the set. |
| `retire(kid)` | Remove a non-active key. Refuses the active key outright. |

The provider (`oidc/start.mjs`) loads keys exclusively through this
interface. Nothing else in the codebase reads key files.

## Implementation in this repository: FileKeyStore

- On-disk format v2: `{ "version": 2, "activeKid": "...", "keys": [ … ] }`
  at `oidc/keys/jwks.json`, written with mode `0600`.
- The legacy V4/V5 format (a bare JWK object) is migrated transparently
  on load.
- First boot on an empty store generates a key with the historical kid
  `nexus-id-demo-rs256-1` — development/demo only. Strict profiles
  (staging/production) refuse to start without a PROVISIONED key file
  (lib/env.mjs `validateProviderEnv` with `signingKeyExists`), so a
  production key is never silently auto-generated.
- The private key material exists only in that file and in process
  memory. It never appears in an HTTP response (the `/jwks` endpoint
  serves the provider's public view — covered by test) or in logs (the
  V5 log scan, `scripts/scan-logs.mjs`, covers the key-file content
  patterns via its secret scan of runtime output).

## Rotation procedure

```
npm run rotate-key -- status     # show kids + active kid (public parts only)
npm run rotate-key -- rotate     # new key generated + active; old key retained
# restart the OIDC provider (scripts/run-all.mjs restarts it cleanly)
# WAIT: at least the retirement window (below)
npm run rotate-key -- retire <old-kid>
# restart the OIDC provider again
```

Semantics, proven by `tests/integration/key-rotation.integration.test.ts`:

1. A token signed BEFORE rotation still verifies AFTER rotation,
   because the old key remains in the published JWKS.
2. Tokens issued after rotation carry the NEW `kid`.
3. After retirement + restart, old-key tokens no longer verify;
   new-key tokens still do.

### Retirement window

Retire a key only after every token it could have signed has expired:

- ID tokens are the only signed JWTs: TTL **10 minutes**
  (`ttl.IdToken` in oidc/provider.mjs), plus the provider clock
  tolerance of **15 s**.
- Access tokens are OPAQUE (not JWTs), so the 7-day refresh-token
  lifetime does NOT extend the signing-key window — refresh tokens are
  validated against server-side state, not signatures.

Safe rule: **wait ≥ 15 minutes after the provider restarted with the
new key set before retiring the old key.** (Longer waits are harmless;
the cost of a long rollover window is only a larger JWKS document.)

## Backup & recovery

The key store file is part of the backup set: `scripts/backup-pg.sh` /
`scripts/backup-sqlite.mjs` cover the database; the key file and the
anchor keys are covered by the file-level backup guidance in
docs/backup-recovery.md. Recovery order matters: restore the key store
BEFORE starting the provider, or every previously issued ID token
fails verification and all clients must re-authenticate. Losing the
key store is not data loss, but it is a forced global re-login.

Encryption at rest: the file provider relies on filesystem permissions
(0600) and host disk encryption. That is demo-grade, not
production-grade — see the KMS/HSM section.

## KMS/HSM — production path (NOT VERIFIED)

No cloud KMS or HSM is reachable from this sandbox, so **no KMS/HSM
integration is implemented and none is claimed**. The production path
is a new KeyStore implementation behind the same interface:

- **AWS KMS / GCP Cloud KMS**: keys never leave the KMS; `signingJwk()`
  is replaced by a remote `Sign` call for the active key, and
  `publicJwks()` serves the KMS public keys. oidc-provider accepts
  custom signing via its JWKS configuration only for local keys, so a
  KMS deployment would front the provider with a signing adapter —
  this integration is a deliberate production project, not a config
  flag, and it is **NOT VERIFIED** here.
- **PKCS#11 / HSM**: same shape — the KeyStore implementation holds a
  PKCS#11 session; private keys are non-exportable by construction.
- What IS in place today and carries over unchanged: the interface,
  the rollover semantics, the retirement window, the public-only
  publication rule, and the rotation CLI's operator flow.
