/**
 * Prisma-backed storage adapter for oidc-provider (V6, Phase 2).
 *
 * `oidc-provider`'s documented persistence mechanism is its adapter
 * interface (the same contract the bundled MemoryAdapter implements:
 * upsert / find / findByUid / findByUserCode / destroy / consume /
 * revokeByGrantId). This adapter stores every protocol payload —
 * AuthorizationCode, AccessToken, RefreshToken, Grant, Session,
 * Interaction, DeviceCode, ClientCredentials, … — in the shared
 * NEXUS-ID database via the `OidcPayload` model, so provider state
 * survives a provider restart and can be shared by multiple provider
 * instances pointed at the same database (ADR-0014). No protocol logic
 * lives here; this is storage only, exactly the library's supported
 * extension point.
 *
 * Semantics mirrored from the library's MemoryAdapter:
 *  - `expiresAt` is honored on every read (expired rows behave as
 *    absent and are pruned lazily on access).
 *  - Grant membership is a column (`grantId`), so `revokeByGrantId`
 *    deletes every member of the grant in one statement — including
 *    across provider instances, because the grant set lives in the DB,
 *    not in one process's memory.
 *  - `consume` stamps `payload.consumed` (epoch seconds) in place; the
 *    provider's replay detection reads it back from `find`, so a
 *    consumed code/refresh token stays consumed across restarts.
 *  - Uniqueness is enforced by the (model, id) primary key: concurrent
 *    upserts of the same id cannot create duplicates.
 */

const GRANTABLE = new Set([
  "AccessToken",
  "AuthorizationCode",
  "RefreshToken",
  "DeviceCode",
  "BackchannelAuthenticationRequest",
  "PreAuthorizedCode",
]);

function epochSecondsNow() {
  return Math.floor(Date.now() / 1000);
}

// Payloads are stored as serialized JSON text in both schemas (the
// SQLite connector has no Json type in Prisma 5; the PostgreSQL Json
// column holds the same text as a JSON string). Parse defensively so a
// natively-object payload (future client change) also reads correctly.
function serializePayload(payload) {
  return JSON.stringify(payload ?? {});
}

function deserializePayload(stored) {
  if (stored === null || stored === undefined) return undefined;
  if (typeof stored === "string") {
    try { return JSON.parse(stored); } catch { return undefined; }
  }
  return stored;
}

export function createPrismaAdapter(prisma) {
  if (!prisma?.oidcPayload) {
    throw new Error("createPrismaAdapter: the provided Prisma client has no OidcPayload model (run prisma generate for the active schema).");
  }

  async function findRow(model, id) {
    const row = await prisma.oidcPayload.findUnique({ where: { model_id: { model, id } } });
    if (!row) return undefined;
    if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
      // Lazy pruning: expired payloads are indistinguishable from absent.
      await prisma.oidcPayload.deleteMany({ where: { model, id } });
      return undefined;
    }
    return deserializePayload(row.payload);
  }

  return function PrismaAdapterFactory(model) {
    return {
      async upsert(id, payload, expiresIn) {
        const expiresAt =
          typeof expiresIn === "number" ? new Date(Date.now() + expiresIn * 1000) : null;
        const data = {
          payload: serializePayload(payload),
          grantId: GRANTABLE.has(model) && payload.grantId ? payload.grantId : null,
          userCode: payload.userCode ?? null,
          uid: payload.uid ?? null,
          expiresAt,
        };
        await prisma.oidcPayload.upsert({
          where: { model_id: { model, id } },
          create: { model, id, ...data },
          update: data,
        });
      },

      async find(id) {
        return findRow(model, id);
      },

      async findByUid(uid) {
        const row = await prisma.oidcPayload.findFirst({
          where: { model, uid },
          orderBy: { updatedAt: "desc" },
        });
        if (!row) return undefined;
        if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
          await prisma.oidcPayload.deleteMany({ where: { model, uid } });
          return undefined;
        }
        return deserializePayload(row.payload);
      },

      async findByUserCode(userCode) {
        const row = await prisma.oidcPayload.findFirst({ where: { model, userCode } });
        if (!row) return undefined;
        if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
          await prisma.oidcPayload.deleteMany({ where: { model, userCode } });
          return undefined;
        }
        return deserializePayload(row.payload);
      },

      async destroy(id) {
        await prisma.oidcPayload.deleteMany({ where: { model, id } });
      },

      async consume(id) {
        const row = await prisma.oidcPayload.findUnique({ where: { model_id: { model, id } } });
        if (!row) return;
        const payload = { ...(deserializePayload(row.payload) ?? {}), consumed: epochSecondsNow() };
        await prisma.oidcPayload.update({
          where: { model_id: { model, id } },
          data: { payload: serializePayload(payload) },
        });
      },

      async revokeByGrantId(grantId) {
        // Every member of the grant, whichever model/instance wrote it.
        await prisma.oidcPayload.deleteMany({ where: { grantId } });
      },
    };
  };
}
