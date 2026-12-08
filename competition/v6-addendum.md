# NEXUS-ID — V6 Addendum for the Competition Evidence Package

*What changed since the V5 evidence package, in jury terms. Every
number below comes from an executed run recorded in
`docs/v6-changelog.md`; anything not executed is labeled NOT
VERIFIED.*

## The one-sentence version

V6 took the prototype's remaining "demo-grade" shortcuts — a file
database, in-memory login state, demo switches guarded by a flag,
unanchored audit logs — and replaced each with the production-shaped
mechanism, then re-proved the whole system on the new foundation.

## What a jury member can ask us to show

1. **"Does it survive a restart?"** — Yes, at every level now. The
   identity provider's state (login flows, tokens, revocations) lives
   in PostgreSQL: we killed the provider process mid-demo
   (SIGKILL) and a pre-kill refresh token still rotated correctly
   afterwards, while a replayed token still revoked its whole family.
2. **"Is the database production-shaped?"** — The full test suite
   (199 automated tests + 13 browser journeys) passes with the
   application running on PostgreSQL, not just the demo file. The
   measured effect: OTP writes went from ~3.5 s to ~0.07 s at p95
   under concurrent load, with write errors eliminated.
3. **"Can the demo backdoor leak into production?"** — No. Under a
   production profile, every demo surface (account switcher, on-screen
   codes) returns 404 at the server even if the demo flag is
   accidentally set — proven by a dedicated negative test suite that
   attempts each one, including via URL parameters and headers.
4. **"Can someone rewrite the audit history?"** — The hash chains are
   now anchored to signed checkpoints stored outside the database,
   verified by an independent script. We demonstrated the strongest
   attack — rewriting history AND recomputing the entire chain so the
   app's own check passes — and the external verifier still catches
   it.
5. **"What happens when the signing key must change?"** — Key
   rotation is a rehearsed procedure: tokens signed before rotation
   keep verifying during the rollover window; new tokens use the new
   key; retiring the old key ends its tokens. All demonstrated by
   automated tests.

## Honest limits (unchanged, by design)

- Vendor integrations (WhatsApp OTP via Qontak, Firebase, CBN core,
  email delivery) remain **simulated** — contracts are documented to
  production depth, transports are labeled simulations, and no vendor
  is claimed as integrated.
- Cloud KMS/HSM key custody and Docker deployment are **NOT
  VERIFIED** in our sandbox (no KMS reachable, no Docker available);
  both have documented production paths.
- The system is demo-ready for this competition and architecturally
  production-shaped; it is **not** claimed production-ready.
