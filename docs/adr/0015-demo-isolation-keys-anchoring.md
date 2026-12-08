# ADR-0015: Demo-surface isolation, KeyStore, and hash-chain anchoring (V6)

- Status: Accepted (V6, 2026-12-08)

## Context

Three V6 phases share one theme — separating what is demo-grade from
what must hold in production:

1. Demo surfaces (account switcher, on-screen demo OTP code and email
   token) were gated by the single flag `NEXUS_DEMO_MODE`. Startup
   validation already forbade the flag in strict profiles, but the
   runtime gate itself was flag-only: a misconfigured process that
   bypassed startup validation would serve demo surfaces.
2. The OIDC signing key lived in an ad-hoc single-JWK file with no
   rotation story and no abstraction boundary for KMS/HSM.
3. The audit/consent hash chains (F-06) are tamper-evident only
   against partial edits: an attacker with database write access can
   rewrite history AND recompute the whole chain, after which local
   verification passes.

## Decisions

### 1. One profile-aware demo gate (Phase 3)

`lib/env.mjs` exports `isDemoAllowed(env)`: demo surfaces exist ONLY
when `NEXUS_DEMO_MODE=true` AND the resolved profile is non-strict
(development/test). Every demo surface consults it through
`src/server/demo.ts` (`demoSurfacesEnabled()`): the demo-accounts and
demo-login route handlers (404 `DEMO_MODE_OFF` otherwise), the OTP
service's `demoCode`, and the email-verification service's
`demoToken`. Enforcement is at the server seam (route handlers and
domain services), never by hiding UI. The seed script refuses to run
under a strict profile unless the separate break-glass variable
`NEXUS_ALLOW_DEMO_SEED=true` is set. Negative coverage:
`tests/integration/demo-isolation.integration.test.ts` attempts every
demo function from a production profile — including with the flag on,
and via query parameters and headers — and records the rejections;
a control case proves the development profile still works.

### 2. KeyStore abstraction (Phase 4)

`oidc/key-store.mjs` defines the KeyStore interface (`load`,
`signingJwk`, `allJwks`, `providerJwks`, `publicJwks`, `rotate`,
`retire`) with a `FileKeyStore` implementation (v2 on-disk format,
0600, transparent migration of the legacy bare-JWK file). Rotation is
a dual-key rollover: the new key becomes active, the previous key
stays published, and retirement refuses the active key and is only
safe after the documented wait (ID-token TTL 10 min + 15 s clock
tolerance; access tokens are opaque, so they do not extend the
window). One implementation subtlety is recorded for future
maintainers: oidc-provider signs with the FIRST JWKS entry matching
alg/use, so `providerJwks()` returns the active key first — that
ordering is the active-key selection mechanism at the provider seam.
KMS/HSM: only the abstraction and the documented integration path
(docs/key-management.md) exist; no KMS is reachable from this
sandbox, no fake KMS was written, and KMS/HSM support is
**NOT VERIFIED**.

### 3. Signed external checkpoints for the hash chains (Phase 5)

`lib/anchor.mjs` produces checkpoints
`{version, createdAt, chains: {audit: {lastSeq, headHash}, consent:
{...}}, prevCheckpointHash, keyId, signature}` signed with a
dedicated Ed25519 key (separate from the OIDC keys), appended to
`anchors/checkpoints.jsonl` — outside the anchored database.
Checkpoints are themselves hash-linked via `prevCheckpointHash`.
`scripts/verify-anchor.mjs` is an INDEPENDENT verifier: it
reimplements both hash walks without importing the app's chain code,
validates every checkpoint signature and the checkpoint linkage, and
compares the database heads against the latest checkpoint. The
decisive property is proven in
`tests/integration/anchor.integration.test.ts`: after a full
history-rewrite-plus-recompute attack that fools the app's own chain
verification, the independent verifier still fails on head agreement.
External immutable storage (object lock, transparency log) is not
available in the sandbox: the deployment target and procedure are
documented in docs/backup-recovery.md and external anchoring is
**NOT VERIFIED**; the local signed-checkpoint mechanism is implemented
and tested.

## Consequences

- Demo, development, test, and production are separated at runtime by
  profile, with defense in depth: startup validation refuses the
  dangerous combinations, and the runtime gate refuses them again at
  every surface.
- Key rotation becomes an operational procedure
  (scripts/rotate-key.mjs, docs/key-management.md) instead of a file
  edit, and the KMS/HSM migration path is a new KeyStore
  implementation, not a provider change.
- Chain integrity now has an external reference point; the remaining
  gap (getting checkpoints off the same host) is explicit and
  documented rather than implied.
