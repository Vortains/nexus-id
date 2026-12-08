# ADR-0014: Durable OIDC provider state via the Prisma adapter (V6)

- Status: Accepted (V6, 2026-12-08)

## Context

Through V5 the OIDC provider (oidc-provider 9.16.1) ran with the
library's default in-memory adapter: authorization interactions, IdP
sessions, authorization codes, access/refresh tokens, grants, and
revocations lived in one process's heap. A provider restart silently
invalidated every in-flight flow and every issued token — acceptable
for a demo, disqualifying for the production-readiness gate V6 exists
to close.

## Decision

Persist ALL provider state through oidc-provider's **documented
adapter interface** — the library's supported persistence mechanism —
implemented in `oidc/prisma-adapter.mjs` against a new `OidcPayload`
model present in both schemas:

- Composite primary key `(model, id)` — concurrent upserts of the same
  payload are race-safe by construction.
- Secondary columns `grantId`, `userCode`, `uid` carry the adapter's
  lookup indexes; `revokeByGrantId` is a single `deleteMany` on
  `grantId`, so refresh-token family revocation is atomic.
- `expiresAt` is set from the adapter contract's `expiresIn` on every
  upsert, honored on every read, and expired rows are pruned lazily on
  access (an expired payload is indistinguishable from an absent one).
- Payloads are stored as serialized JSON text in both schemas (Prisma
  5's SQLite connector lacks the `Json` type; the PostgreSQL `Json`
  column holds the same text), so one adapter code path serves both
  drivers.
- Wiring: `createOidcProvider` accepts an `adapterFactory`;
  `oidc/start.mjs` always supplies the Prisma adapter bound to the
  shared primary database (ADR-0013 binding). In-process unit/
  integration tests that omit the factory keep the library's
  MemoryAdapter, which keeps their semantics explicit.

## Consequences

- Provider restart no longer loses state: in-flight authorization flows
  complete, refresh rotation and family replay detection survive,
  revocations stay revoked. Proven by
  `tests/integration/oidc-durability.integration.test.ts` (fresh
  provider instances against the same database) and by the V6
  process-level reliability runs (docs/v6-changelog.md).
- Multi-instance: any number of provider processes sharing the
  database see the same state (the adapter holds no process-local
  state); adapter-level concurrency is covered in the same suite.
- The protocol itself is untouched — no hand-rolled token handling was
  introduced; the library remains the protocol implementation.
- Cost: one database round-trip per adapter operation. Measured impact
  is included in the V6 load-test comparison
  (docs/load-testing-report.md).
