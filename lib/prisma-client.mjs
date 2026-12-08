/**
 * Shared Prisma client factory for the plain-Node processes (OIDC
 * provider, seed, ops scripts) — the .mjs twin of src/server/db.ts
 * (V6, Phase 1 / ADR-0013).
 *
 * Driver selection (identical rules in both implementations):
 *   1. NEXUS_DB_DRIVER=postgresql|sqlite wins when set.
 *   2. Otherwise the DATABASE_URL scheme decides: postgres:// /
 *      postgresql:// → the PostgreSQL client (generated from
 *      prisma/schema.postgresql.prisma into generated/pg-client);
 *      anything else (file:…) → the SQLite client (@prisma/client).
 *
 * PostgreSQL is the primary runtime database; SQLite remains the
 * development/test adapter. Strict env profiles (staging/production)
 * additionally REQUIRE the postgresql driver — enforced in
 * lib/env.mjs, not here, so this factory stays usable by tests.
 */

import { PrismaClient as SqlitePrismaClient } from "@prisma/client";
import { PrismaClient as PgPrismaClient } from "../generated/pg-client/index.js";

export function resolveDbDriver(env = process.env) {
  const explicit = env.NEXUS_DB_DRIVER;
  if (explicit === "postgresql" || explicit === "sqlite") return explicit;
  const url = env.DATABASE_URL ?? "";
  return url.startsWith("postgres") ? "postgresql" : "sqlite";
}

export function createPrismaClient(env = process.env, options = {}) {
  const driver = resolveDbDriver(env);
  const Client = driver === "postgresql" ? PgPrismaClient : SqlitePrismaClient;
  const client = new Client(options);
  client.$nexusDriver = driver;
  return client;
}
