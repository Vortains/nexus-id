# ADR-0005: Consent truth lives in a central registry, not in JWT claims

## Status

Accepted

## Context

A common single-sign-on design embeds consent (and other authorisation-relevant claims) in a JWT and lets downstream services trust the token until it expires. That design has a structural flaw for consent: a user who revokes marketing consent keeps "consenting" everywhere their unexpired token is accepted, until expiry or a separate revocation mechanism catches up. For a system whose central promise is granular, user-controlled consent across DramaHits, PasarGames.id, and diCBN, that window is the product failing at its main job.

NEXUS-ID therefore needs a design where revocation takes effect at a single authoritative place, where the current consent state (and its full history) can always be answered, and where downstream processing can check truth at decision time.

## Decision

Make the **`ConsentRecord` registry the single source of truth** for consent:

- One record per user + purpose (`SSO_AUTHENTICATION`, `PROFILE_LINKING`, `MARKETING_COMMUNICATION`), with `status` and a `version` bumped on every change.
- Every change appends an immutable **`ConsentHistory`** row; revocation is a dedicated endpoint (`POST /api/consent/revoke`).
- Changes emit outbox sync events so downstream services converge (see ADR-0004).
- A `Session` may carry a `claimsSnapshot` for convenience, but it is explicitly a **snapshot**: `claimsAreStale` detects divergence from the registry, and `POST /api/session/revalidate` refreshes it.
- Processing-time checks read the registry's truth: marketing processing fails closed when consent cannot be confirmed as `GRANTED`.

**A JWT is never treated as consent truth.**

## Consequences

**Positive**

- Revocation has one authoritative effect point; there is no fleet of unexpired tokens silently overriding the user's decision.
- Consent state is fully auditable: current status, version, and an append-only history per purpose.
- Staleness is explicit and manageable (detect → revalidate) instead of implicit and invisible.
- Downstream enforcement (for example the fail-closed marketing check) can consult truth at processing time rather than trusting issuance-time claims.

**Negative / trade-offs**

- Consumers cannot rely solely on a self-contained token for consent; they need the registry, a revalidation call, or a converged sync mirror — more moving parts than pure JWT verification.
- Session claims snapshots add a concept (and a staleness state) that presenters and future developers must understand; the UI surfaces it deliberately so it is not hidden complexity.
- Central lookups put the registry on the critical path for consent-sensitive decisions, which in production would require appropriate availability and caching design (with fail-closed behaviour where consent is uncertain).
