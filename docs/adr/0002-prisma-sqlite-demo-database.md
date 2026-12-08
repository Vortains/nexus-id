# ADR-0002: Prisma with a SQLite file database for the demo

## Status

Accepted

## Context

The prototype needs a real relational store — users, identity providers, customer relationships, entitlements, consent records and history, sessions, sync events, downstream services, audit logs, and OTP challenges, with unique constraints (for example one consent record per user + purpose, one entitlement per user + code, and unique sync idempotency keys). It also needs to run anywhere with zero database provisioning: a judge or presenter should be able to clone, run one setup command, and have a seeded database.

A hosted or server-based database (PostgreSQL, MySQL) would add accounts, credentials, networking, and setup friction that the prototype gains nothing from.

## Decision

Use **Prisma 5** with a **SQLite file database**. `npm run db:setup` runs `prisma generate`, `prisma db push`, and the seed (`prisma/seed.mjs`).

To keep the schema portable to PostgreSQL:

- **Prisma enums are not used.** Status and type fields are stored as strings.
- The allowed values are the string unions in `src/domain/types.ts`, enforced by the domain layer and by Zod schemas at the API boundary.

## Consequences

**Positive**

- Zero-provisioning setup: the database is a file created by `db:setup`, seeded with realistic Indonesian demo data (12 users, consents and history, sessions, 7 sync events including one `DEAD_LETTER`, 12 audit rows, 4 downstream services).
- Real relational guarantees still apply: unique constraints, indexes, and cascade/`SetNull` delete behaviour are enforced by the schema.
- Prisma gives one typed client for all server code, via the singleton in `src/server/db.ts`.
- Migration to PostgreSQL later is a datasource change plus normal Prisma migration work, not a data-model redesign — string statuses avoid enum conversion entirely.

**Negative / trade-offs**

- SQLite is a demo-grade choice: limited concurrent-write throughput and no network access pattern suitable for a multi-instance production deployment.
- `db push` (rather than a migration history) is used for setup simplicity; a production system would adopt versioned Prisma migrations.
- JSON-shaped data (session claims snapshots, sync payloads) is stored in string columns, so it is not queryable with database-native JSON operators under SQLite.
