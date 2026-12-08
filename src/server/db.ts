import { PrismaClient as SqlitePrismaClient } from "@prisma/client";
import { PrismaClient as PgPrismaClient } from "../../generated/pg-client";

/**
 * Database binding (V6, Phase 1 / ADR-0013).
 *
 * PostgreSQL is the primary runtime database; SQLite remains the
 * development/test adapter. Both schemas describe the identical data
 * model (prisma/schema.prisma and prisma/schema.postgresql.prisma);
 * this module is the single place that chooses which generated client
 * the application runs on:
 *
 *   1. NEXUS_DB_DRIVER=postgresql|sqlite wins when set.
 *   2. Otherwise the DATABASE_URL scheme decides: postgres:// /
 *      postgresql:// → PostgreSQL, anything else (file:…) → SQLite.
 *
 * The plain-Node processes (OIDC provider, seed, ops scripts) apply the
 * identical rule through lib/prisma-client.mjs, so every process in the
 * topology reads the same source when given the same environment.
 * Strict env profiles (staging/production) additionally REQUIRE the
 * postgresql driver — enforced in lib/env.mjs at startup, so a
 * production process can never silently run on the SQLite file.
 *
 * Pooling: Prisma manages a connection pool per client instance; the
 * size is configurable through the standard `connection_limit` URL
 * parameter (documented in docs/database-schema.md). This module keeps
 * one client per process (globalThis-cached outside production, the
 * standard Prisma pattern).
 */

export type DbDriver = "sqlite" | "postgresql";

export function resolveDbDriver(env: NodeJS.ProcessEnv = process.env): DbDriver {
  const explicit = env.NEXUS_DB_DRIVER;
  if (explicit === "postgresql" || explicit === "sqlite") return explicit;
  const url = env.DATABASE_URL ?? "";
  return url.startsWith("postgres") ? "postgresql" : "sqlite";
}

export const DB_DRIVER: DbDriver = resolveDbDriver();

const globalForPrisma = globalThis as unknown as { prisma?: SqlitePrismaClient };

function createClient(): SqlitePrismaClient {
  const log = process.env.NODE_ENV === "development" ? (["warn", "error"] as const) : (["error"] as const);
  if (DB_DRIVER === "postgresql") {
    // Structurally identical model surface (same schema, other
    // provider); the cast states that contract in one place.
    return new PgPrismaClient({ log: [...log] }) as unknown as SqlitePrismaClient;
  }
  return new SqlitePrismaClient({ log: [...log] });
}

export const prisma: SqlitePrismaClient = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

// SQLite tuning (V3): the app issues concurrent reads (shell/session
// fetches) alongside write-heavy requests (consent revoke with immediate
// sync processing, queue drains). With SQLite's default rollback journal
// a writer blocks readers, and queued operations could time out
// (Prisma P1008) under load — observed in the V3 E2E runs. WAL mode lets
// readers proceed during writes, and a generous busy_timeout makes
// writers wait for the lock instead of failing. Applied once per
// process on a best-effort basis; a failure here must never break the
// app, so errors are swallowed deliberately. PostgreSQL needs no such
// pragmas (MVCC), so this block is SQLite-only.
if (DB_DRIVER === "sqlite") {
  const sqliteTuning = (async () => {
    try {
      await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
      await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 30000;");
    } catch {
      // Best effort only — see comment above.
    }
  })();
  void sqliteTuning;
}
