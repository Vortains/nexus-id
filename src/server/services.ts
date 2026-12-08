import { randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { assertTier2ActivationAllowed, deriveEntitlements, deriveTier } from "@/domain/entitlement";
import { simulatedCbnSubscriptionCheck } from "@/domain/cbn";
import { badRequest, DomainError, notFound, problem } from "@/domain/errors";
import { claimsAreStale, transitionConsent } from "@/domain/consent";
import { decideProcessing, makeIdempotencyKey, replayEvent, SYNC_MAX_ATTEMPTS } from "@/domain/sync";
import { maskEmail, maskPhone } from "@/domain/masking";
import {
  auditEntryHash, consentEntryHash, verifyChain, GENESIS_HASH, type ChainVerification,
} from "@/domain/hashchain";
import { generateSessionToken, hashSessionToken, SESSION_TTL_MS } from "./session";
import { integrationForTargetService, newCorrelationId, simulateCall } from "./simulator";
import type {
  ConsentPurpose, ConsentStatus, DownstreamService, IdentitySnapshot,
  RelationshipSnapshot, SyncEventType,
} from "@/domain/types";

/** True when an insert lost the race for the next chain position (V3). */
function isSeqConflict(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/**
 * Chain-append serialization (V6, F-12). The V3 guard (unique seq +
 * retry, no backoff) was sufficient on SQLite, whose busy-timeout
 * serializes writers for us. On PostgreSQL, N parallel appends retry
 * in lockstep — all re-read the same head, all but one conflict again —
 * and 10 attempts can be exhausted (observed in the V6 Phase 1
 * PG-bound regression: 20 parallel audit() appends, one P2002 escaped).
 * The application process is the only writer of both chains in this
 * topology, so appends are serialized per chain within the process;
 * the unique-seq retry remains as the cross-process safety net, with
 * more attempts and a small jittered backoff.
 */
const chainTails = new Map<string, Promise<unknown>>();

function serializeChainAppend<T>(chain: string, fn: () => Promise<T>): Promise<T> {
  const tail = chainTails.get(chain) ?? Promise.resolve();
  const run = tail.then(fn, fn);
  chainTails.set(chain, run.then(
    () => undefined,
    () => undefined,
  ));
  return run;
}

async function seqRetryBackoff(attempt: number): Promise<void> {
  const ms = Math.min(5 + attempt * 5, 50) + Math.floor(Math.random() * 10);
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Append-only audit write with hash chaining (V2, F-06). Each row commits to
 * its own content and the previous row's hash; there is intentionally no
 * update or delete path for AuditLog anywhere in the codebase.
 *
 * V3 concurrency fix: appends read the chain head and then insert, which is
 * not atomic — two requests appending at the same moment (e.g. a page POST
 * racing the shell's session-revalidation write) could both claim the same
 * seq and leave a gap. seq is UNIQUE in the schema, so the loser now gets
 * a P2002 and retries against the new head; the chain cannot fork or gap
 * from concurrent appends.
 */
export async function audit(eventType: string, opts: {
  userId?: string | null; actor?: string; status?: string; detail?: string;
} = {}): Promise<void> {
  await serializeChainAppend("audit", async () => {
    for (let attempt = 0; ; attempt++) {
      const last = await prisma.auditLog.findFirst({ orderBy: { seq: "desc" }, select: { seq: true, entryHash: true } });
      const seq = (last?.seq ?? 0) + 1;
      const prevHash = last?.entryHash || GENESIS_HASH;
      const createdAt = new Date();
      const fields = {
        seq, eventType, userId: opts.userId ?? null,
        actor: opts.actor ?? "SYSTEM", status: opts.status ?? "SUCCESS",
        detail: opts.detail ?? "", createdAt,
      };
      try {
        await prisma.auditLog.create({
          data: { ...fields, prevHash, entryHash: auditEntryHash(fields, prevHash) },
        });
        return;
      } catch (err) {
        if (attempt < 29 && isSeqConflict(err)) {
          await seqRetryBackoff(attempt);
          continue;
        }
        throw err;
      }
    }
  });
}

/** Verify the full AuditLog hash chain (F-06 tamper evidence). */
export async function verifyAuditChain(): Promise<ChainVerification> {
  const rows = await prisma.auditLog.findMany({ orderBy: { seq: "asc" } });
  return verifyChain(rows, (row, prev) => auditEntryHash({
    seq: row.seq, eventType: row.eventType, userId: row.userId, actor: row.actor,
    status: row.status, detail: row.detail, createdAt: row.createdAt,
  }, prev));
}

/** Verify the full ConsentHistory hash chain (F-06 tamper evidence). */
export async function verifyConsentChain(): Promise<ChainVerification> {
  const rows = await prisma.consentHistory.findMany({ orderBy: { seq: "asc" } });
  return verifyChain(rows, (row, prev) => consentEntryHash({
    seq: row.seq, consentRecordId: row.consentRecordId, userId: row.userId, purpose: row.purpose,
    fromStatus: row.fromStatus, toStatus: row.toStatus, version: row.version, actor: row.actor,
    createdAt: row.createdAt,
  }, prev));
}

export const userInclude = {
  providers: true,
  relationships: true,
  entitlements: { where: { active: true } },
  consents: true,
  sessions: { orderBy: { createdAt: "desc" as const }, take: 5 },
} as const;

export type FullUser = Awaited<ReturnType<typeof loadUser>>;
export async function loadUser(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, include: userInclude });
}

export function identityOf(user: NonNullable<FullUser>): IdentitySnapshot {
  return { identityStatus: user.identityStatus as IdentitySnapshot["identityStatus"], providers: user.providers.map((p) => p.type as IdentitySnapshot["providers"][number]) };
}

export function relationshipOf(user: NonNullable<FullUser>): RelationshipSnapshot {
  const rel = user.relationships[0];
  if (!rel) return { type: "NONE", status: "TERMINATED", verifiedByServer: false };
  return {
    type: rel.type as RelationshipSnapshot["type"],
    status: rel.status as RelationshipSnapshot["status"],
    verifiedByServer: rel.verifiedByServer,
  };
}

export function serializeUser(user: NonNullable<FullUser>, mask = true) {
  const identity = identityOf(user);
  const relationship = relationshipOf(user);
  const tier = deriveTier(identity, relationship);
  const activeSession = user.sessions.find((s) => s.status === "ACTIVE") ?? null;
  const consentSummary = Object.fromEntries(user.consents.map((c) => [c.purpose, c.status]));
  return {
    id: user.id,
    displayName: user.displayName,
    phone: mask ? maskPhone(user.phone) : user.phone,
    email: mask ? maskEmail(user.email) : user.email,
    identityStatus: user.identityStatus,
    role: user.role,
    tier,
    providers: user.providers.map((p) => ({ type: p.type, verified: p.verified, externalIdMasked: p.type === "WHATSAPP" ? maskPhone(p.externalId) : p.type === "EMAIL" ? maskEmail(p.externalId) : p.externalId })),
    cbnCustomer: relationship.type === "CBN_FIBER"
      ? { status: relationship.status, verifiedByServer: relationship.verifiedByServer, externalRef: user.relationships[0]?.externalRef ?? null }
      : null,
    consentSummary,
    entitlements: deriveEntitlements(identity, relationship),
    createdAt: user.createdAt,
    lastActivityAt: user.lastActivityAt,
    activeSession: activeSession ? { id: activeSession.id, authMethod: activeSession.authMethod, createdAt: activeSession.createdAt, expiresAt: activeSession.expiresAt } : null,
  };
}

/** Recompute stored entitlement rows from the derived entitlement set. */
export async function syncEntitlementRows(userId: string): Promise<void> {
  const user = await loadUser(userId);
  if (!user) return;
  const derived = deriveEntitlements(identityOf(user), relationshipOf(user));
  const codes = derived.map((e) => e.code);
  await prisma.serviceEntitlement.updateMany({ where: { userId, code: { notIn: codes } }, data: { active: false } });
  for (const e of derived) {
    await prisma.serviceEntitlement.upsert({
      where: { userId_code: { userId, code: e.code } },
      create: { userId, code: e.code, label: e.label, service: e.service, grantedBy: e.grantedBy, active: true },
      update: { active: true, label: e.label, service: e.service, grantedBy: e.grantedBy },
    });
  }
}

const CONSENT_TARGETS: DownstreamService[] = ["DRAMAHITS", "PASARGAMES", "DICBN_MARKETING"];
const ALL_TARGETS: DownstreamService[] = ["DRAMAHITS", "PASARGAMES", "DICBN_MARKETING", "DICBN_TRANSACTIONS"];

export function targetsFor(type: SyncEventType, purpose?: ConsentPurpose): DownstreamService[] {
  if (type === "CONSENT_UPDATED" || type === "CONSENT_REVOKED") {
    return purpose === "MARKETING_COMMUNICATION" ? ["DICBN_MARKETING", "DRAMAHITS"] : CONSENT_TARGETS;
  }
  if (type === "PROFILE_LINKED") return ["DRAMAHITS", "PASARGAMES"];
  return ALL_TARGETS;
}

/** Outbox-style event creation. Idempotency key includes the consent version / state version so a duplicate change cannot create a duplicate event. */
export async function emitSyncEvents(args: {
  userId: string; type: SyncEventType; purpose?: ConsentPurpose; version: number; payload?: Record<string, unknown>;
}): Promise<number> {
  let created = 0;
  // One correlation id per emission batch: the same id is stamped on every
  // event in the batch and on the simulator call-log entries made when those
  // events are delivered, so a change can be traced end to end (V2 Phase 3).
  const correlationId = newCorrelationId("evt");
  for (const target of targetsFor(args.type, args.purpose)) {
    const key = makeIdempotencyKey([args.type, args.userId, target, args.purpose ?? "-", String(args.version)]);
    const existing = await prisma.syncEvent.findUnique({ where: { idempotencyKey: key } });
    if (existing) continue; // idempotent: duplicate emission is a no-op
    try {
      await prisma.syncEvent.create({
        data: {
          idempotencyKey: key, type: args.type, userId: args.userId, targetService: target, correlationId,
          payload: JSON.stringify({ purpose: args.purpose, version: args.version, ...(args.payload ?? {}) }),
          status: "PENDING", maxAttempts: SYNC_MAX_ATTEMPTS,
        },
      });
    } catch (err) {
      // V6 (F-13): the find-then-create above is not atomic — two
      // concurrent emitters can both pass the check, and the loser's
      // create hits the idempotencyKey unique constraint. That IS the
      // duplicate the check was looking for, so it is the same no-op,
      // not a 500. Observed in the V6 PG load test (1/60 consent
      // toggles) before this guard.
      if (isSeqConflict(err)) continue;
      throw err;
    }
    created++;
  }
  if (created > 0) {
    await audit("SYNC_EVENT_CREATED", { userId: args.userId, detail: `${created} sync event(s) created for ${args.type}.` });
  }
  return created;
}

export async function applyConsentChange(args: {
  userId: string; purpose: ConsentPurpose; action: "GRANT" | "REVOKE"; actor: string;
}) {
  const record = await prisma.consentRecord.upsert({
    where: { userId_purpose: { userId: args.userId, purpose: args.purpose } },
    create: { userId: args.userId, purpose: args.purpose, status: "NOT_SET", version: 1 },
    update: {},
  });
  const transition = transitionConsent(
    { purpose: args.purpose, status: record.status as ConsentStatus, version: record.version },
    args.action,
  );
  if (!transition.emitSyncEvent) {
    return { record, changed: false, transition };
  }
  const newVersion = record.version + 1;
  const updated = await prisma.consentRecord.update({
    where: { id: record.id },
    data: { status: transition.to, version: newVersion },
  });
  // Immutable history: rows are only ever inserted, never updated or deleted
  // by the API — and each insert extends the hash chain (V2, F-06). Same
  // concurrency guard as audit(): in-process serialization (V6, F-12)
  // plus the unique-seq retry as the cross-process net.
  await serializeChainAppend("consent", async () => {
    for (let attempt = 0; ; attempt++) {
      const lastHist = await prisma.consentHistory.findFirst({ orderBy: { seq: "desc" }, select: { seq: true, entryHash: true } });
      const histSeq = (lastHist?.seq ?? 0) + 1;
      const histPrev = lastHist?.entryHash || GENESIS_HASH;
      const histCreatedAt = new Date();
      const histFields = {
        seq: histSeq, consentRecordId: record.id, userId: args.userId, purpose: args.purpose,
        fromStatus: transition.from, toStatus: transition.to, version: newVersion, actor: args.actor,
        createdAt: histCreatedAt,
      };
      try {
        await prisma.consentHistory.create({
          data: { ...histFields, prevHash: histPrev, entryHash: consentEntryHash(histFields, histPrev) },
        });
        return;
      } catch (err) {
        if (attempt < 29 && isSeqConflict(err)) {
          await seqRetryBackoff(attempt);
          continue;
        }
        throw err;
      }
    }
  });
  await prisma.user.update({ where: { id: args.userId }, data: { lastActivityAt: new Date() } });
  await audit(args.action === "REVOKE" ? "CONSENT_REVOKED" : "CONSENT_UPDATED", {
    userId: args.userId, actor: args.actor,
    detail: `Consent ${args.purpose}: ${transition.from} -> ${transition.to} (v${newVersion}). Sessions holding older claims are now stale.`,
  });
  const eventsCreated = await emitSyncEvents({
    userId: args.userId,
    type: transition.syncEventType,
    purpose: args.purpose,
    version: newVersion,
    payload: { status: transition.to },
  });
  return { record: updated, changed: true, transition, eventsCreated };
}

/**
 * Issue a server-side session (V2, F-01). Returns the session row plus the
 * RAW opaque token exactly once — only its SHA-256 hash is stored. Callers
 * hand the raw token to the client via the HttpOnly session cookie.
 */
export async function createSession(userId: string, authMethod: string, userAgent?: string | null) {
  const consents = await prisma.consentRecord.findMany({ where: { userId } });
  const snapshot: Record<string, string> = {};
  for (const c of consents) snapshot[c.purpose] = c.status;
  const token = generateSessionToken();
  const session = await prisma.session.create({
    data: {
      userId, authMethod, userAgent: userAgent ? userAgent.slice(0, 300) : null,
      claimsSnapshot: JSON.stringify(snapshot),
      tokenHash: hashSessionToken(token),
      // V4 (F-09): opaque references from a CSPRNG (V2/V3 used Math.random).
      customTokenRef: `demo-custom-token-ref-${randomBytes(12).toString("hex")}`,
      idTokenRef: `demo-id-token-ref-${randomBytes(12).toString("hex")}`,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
  });
  await audit("SESSION_CREATED", { userId, detail: `Session created via ${authMethod}. Claims snapshot taken from central consent records.` });
  return { session, token };
}

export async function sessionStaleness(userId: string) {
  const session = await prisma.session.findFirst({ where: { userId, status: "ACTIVE" }, orderBy: { createdAt: "desc" } });
  if (!session) return { session: null, stale: false, snapshot: {}, central: {} };
  const consents = await prisma.consentRecord.findMany({ where: { userId } });
  const central: Record<string, string> = {};
  for (const c of consents) central[c.purpose] = c.status;
  const snapshot = JSON.parse(session.claimsSnapshot) as Record<ConsentPurpose, ConsentStatus>;
  const stale = claimsAreStale(snapshot, central as Record<ConsentPurpose, ConsentStatus>);
  return { session, stale, snapshot, central };
}

export async function processSyncEvent(eventId: string) {
  const event = await prisma.syncEvent.findUnique({ where: { id: eventId } });
  if (!event) return null;
  const service = await prisma.downstreamService.findUnique({ where: { id: event.targetService } });
  const processed = await prisma.syncEvent.findMany({ where: { status: "PROCESSED" }, select: { idempotencyKey: true } });
  const seenKeys = new Set(processed.map((e) => e.idempotencyKey));
  const alreadyDone = event.status === "PROCESSED" || seenKeys.has(event.idempotencyKey) || event.status === "DEAD_LETTER";
  // Delivery goes through the Integration Simulator (V2 Phase 3): the target
  // service's availability toggle AND its simulator mode both shape the
  // outcome, and every attempt is written to the simulation call log under
  // the event's correlation id. Duplicate/dead-letter events short-circuit
  // before any vendor call, exactly as before.
  let simOutcome: "SUCCESS" | "TIMEOUT" | "UNAVAILABLE" | "INVALID_RESPONSE" = "SUCCESS";
  if (!alreadyDone && service?.available) {
    const call = await simulateCall({
      integrationId: integrationForTargetService(event.targetService),
      operation: "DELIVER_EVENT",
      correlationId: event.correlationId ?? undefined,
      requestSummary: `Deliver ${event.type} event ${event.id.slice(0, 8)}… to ${event.targetService} (attempt ${event.attempts + 1}).`,
      responseSummary: undefined,
    });
    simOutcome = call.outcome;
  }
  const effectiveAvailable = (service?.available ?? false) && simOutcome === "SUCCESS";
  const failureReason = !service
    ? "Unknown downstream service."
    : !service.available
      ? `${service.label} unavailable (simulated outage).`
      : simOutcome === "TIMEOUT"
        ? `${service.label} delivery timed out (simulator TIMEOUT mode).`
        : simOutcome === "INVALID_RESPONSE"
          ? `${service.label} returned an invalid response (simulator INVALID_RESPONSE mode); delivery treated as failed.`
          : `${service.label} unavailable (simulator UNAVAILABLE mode).`;
  const decision = decideProcessing(
    { idempotencyKey: event.idempotencyKey, status: event.status as never, attempts: event.attempts },
    { downstreamAvailable: effectiveAvailable, seenKeys, failureReason },
  );

  if (decision.outcome === "PROCESSED") {
    const updated = await prisma.syncEvent.update({
      where: { id: eventId },
      data: { status: "PROCESSED", attempts: event.attempts + 1, processedAt: new Date(), lastError: null, nextRetryAt: null },
    });
    await prisma.downstreamService.update({
      where: { id: event.targetService },
      data: { lastAppliedEvent: event.id, lastConsentState: "IN_SYNC" },
    });
    await audit("SYNC_EVENT_PROCESSED", { userId: event.userId, detail: `Event ${event.id} (${event.type}) applied to ${event.targetService}.` });
    return { event: updated, decision };
  }
  if (decision.outcome === "RETRY_SCHEDULED") {
    const updated = await prisma.syncEvent.update({
      where: { id: eventId },
      data: {
        status: "PENDING", attempts: event.attempts + 1,
        lastError: failureReason,
        nextRetryAt: new Date(Date.now() + decision.nextRetryInSeconds * 1000),
      },
    });
    await audit("SYNC_EVENT_FAILED", { userId: event.userId, status: "FAILURE", detail: `Event ${event.id} failed; retry ${updated.attempts} scheduled in ${decision.nextRetryInSeconds}s (exponential backoff).` });
    return { event: updated, decision };
  }
  if (decision.outcome === "DEAD_LETTER") {
    const updated = await prisma.syncEvent.update({
      where: { id: eventId },
      data: { status: "DEAD_LETTER", attempts: event.status === "DEAD_LETTER" ? event.attempts : event.attempts + 1, lastError: decision.reason, nextRetryAt: null },
    });
    if (event.status !== "DEAD_LETTER") {
      await audit("SYNC_EVENT_DLQ", { userId: event.userId, status: "FAILURE", detail: `Event ${event.id} moved to DLQ: ${decision.reason}` });
    }
    return { event: updated, decision };
  }
  return { event, decision }; // DUPLICATE: no state change, no double-apply
}

/**
 * V3: shared CBN identity linking with SERVER-SIDE subscription verification.
 * Extracted from the admin console route so the consumer portal's
 * self-service link flow (/api/me/link/cbn) runs exactly the same
 * verification, duplicate check, entitlement sync, and audit as the admin
 * flow — one implementation, two authorized callers (ADMIN acting on any
 * account, or the account owner acting on their own). The client only
 * submits the customer id; it can never assert the verification result.
 * Simulator fault modes are honored identically: TIMEOUT/UNAVAILABLE abort
 * with 503 before anything is written; INVALID_RESPONSE fails closed.
 */
export async function performCbnLink(args: { userId: string; cbnId: string; actor: string }) {
  const user = await loadUser(args.userId);
  if (!user) throw notFound("USER_NOT_FOUND", "User not found.");

  const sim = await simulateCall({
    integrationId: "CBN_VERIFICATION",
    operation: "VERIFY_SUBSCRIPTION",
    requestSummary: `Verify subscription status for CBN customer ${args.cbnId} (simulated diCBN core).`,
  });
  if (sim.outcome === "TIMEOUT" || sim.outcome === "UNAVAILABLE") {
    throw new DomainError(problem(503, `SIMULATED_CBN_${sim.outcome}`, "CBN Verification Unavailable",
      "The simulated CBN core system did not answer (Integration Simulator fault mode). No link was created. Restore CBN verification to NORMAL mode and retry."));
  }
  const rawCheck = simulatedCbnSubscriptionCheck(args.cbnId);
  const check = sim.outcome === "INVALID_RESPONSE"
    ? { active: false, reason: "Simulated CBN core returned an invalid response; treated as NOT verified (fail closed)." }
    : rawCheck;
  const existingProvider = await prisma.identityProvider.findUnique({
    where: { type_externalId: { type: "CBN_ID", externalId: args.cbnId } },
  });
  if (existingProvider && existingProvider.userId !== args.userId) {
    throw badRequest("CBN_ALREADY_LINKED", "This CBN ID is already linked to another NEXUS-ID account.");
  }
  if (!existingProvider) {
    await prisma.identityProvider.create({
      data: { userId: args.userId, type: "CBN_ID", externalId: args.cbnId, verified: check.active },
    });
  } else if (existingProvider.verified !== check.active) {
    await prisma.identityProvider.update({ where: { id: existingProvider.id }, data: { verified: check.active } });
  }
  await prisma.customerRelationship.upsert({
    where: { id: user.relationships[0]?.id ?? "nonexistent" },
    create: {
      userId: args.userId, type: "CBN_FIBER",
      status: check.active ? "ACTIVE" : "PENDING_VERIFICATION",
      externalRef: args.cbnId, verifiedByServer: check.active,
      verifiedAt: check.active ? new Date() : null,
    },
    update: {
      status: check.active ? "ACTIVE" : "PENDING_VERIFICATION",
      externalRef: args.cbnId, verifiedByServer: check.active,
      verifiedAt: check.active ? new Date() : null,
    },
  });
  await audit("ACCOUNT_LINKED", {
    userId: args.userId, actor: args.actor,
    status: check.active ? "SUCCESS" : "FAILURE",
    detail: `CBN account link attempted. Server-side verification: ${check.reason}`,
  });
  await syncEntitlementRows(args.userId);
  const refreshed = await loadUser(args.userId);
  if (!refreshed) throw notFound("USER_NOT_FOUND", "User not found.");
  const tierBefore = deriveTier(identityOf(user), relationshipOf(user));
  const tierAfter = deriveTier(identityOf(refreshed), relationshipOf(refreshed));
  if (check.active) {
    const gate = assertTier2ActivationAllowed(identityOf(refreshed), relationshipOf(refreshed));
    if (!gate.ok) throw badRequest("TIER2_NOT_ALLOWED", gate.reason);
    await emitSyncEvents({ userId: args.userId, type: "TIER_CHANGED", version: Date.now() % 100000, payload: { tierFrom: tierBefore, tierTo: tierAfter, cbnVerified: true } });
    if (tierAfter !== tierBefore) {
      await audit("TIER_TRANSITION", { userId: args.userId, detail: `Tier changed ${tierBefore} -> ${tierAfter} after server-verified CBN subscription.` });
    }
  }
  return { user: refreshed, verification: check, tier: tierAfter };
}

/**
 * V3: what the account still needs for the next tier, computed from the
 * account's actual state. Used by the consumer Membership page — the client
 * renders this list; it cannot edit any of the underlying facts.
 */
export function nextTierRequirements(user: NonNullable<FullUser>): { tier: number; nextTier: number | null; requirements: { key: string; label: string; satisfied: boolean }[] } {
  const identity = identityOf(user);
  const relationship = relationshipOf(user);
  const tier = deriveTier(identity, relationship);
  if (tier === 0) {
    return {
      tier, nextTier: 1,
      requirements: [
        { key: "REGISTER", label: "Verify a WhatsApp number or an email address to register a public account", satisfied: false },
      ],
    };
  }
  if (tier === 1) {
    const hasCbn = relationship.type === "CBN_FIBER";
    return {
      tier, nextTier: 2,
      requirements: [
        { key: "LINK_CBN", label: "Link your CBN customer ID", satisfied: hasCbn },
        { key: "CBN_ACTIVE", label: "CBN fiber subscription ACTIVE (verified server-side)", satisfied: hasCbn && relationship.status === "ACTIVE" && relationship.verifiedByServer },
      ],
    };
  }
  return { tier, nextTier: null, requirements: [] };
}

/** Deterministic PasarGames game UID, derived from the account id. It is an
 *  identifier display value, not a credential and not stored state. */
export function gameUidFor(userId: string): string {
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  return `PG-${(h % 90000000 + 10000000).toString()}`;
}

const SIMULATED_PURCHASE_CATALOG = [
  { item: "Drama Pass — 30 days", amountIdr: 49000 },
  { item: "Mobile Legends — 86 Diamonds", amountIdr: 22000 },
  { item: "Game Pass Monthly", amountIdr: 79000 },
  { item: "DramaHits Premium Add-on", amountIdr: 29000 },
];

/**
 * V3: the ecosystem view. Every membership fact in it comes from the SAME
 * central derivation the admin console uses (deriveTier /
 * deriveEntitlements over identity + relationship) — there is no
 * per-service membership state anywhere. Called at read time, so an
 * eligibility change (e.g. CBN SUSPENDED) is reflected in all three
 * service views on the next read (Phase 3 consistency scenario).
 */
export async function buildEcosystemView(user: NonNullable<FullUser>) {
  const identity = identityOf(user);
  const relationship = relationshipOf(user);
  const tier = deriveTier(identity, relationship);
  const entitlements = deriveEntitlements(identity, relationship);
  const has = (code: string) => entitlements.some((e) => e.code === code);
  const rel = user.relationships[0] ?? null;

  const watchlist = has("WATCHLIST")
    ? (await prisma.watchlistItem.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } })).map((w) => ({ id: w.id, title: w.title }))
    : [];

  // Simulated purchase history: generated deterministically from the account
  // id so it is stable across reads, and only shown when the derived
  // TX_HISTORY entitlement is active. PasarGames.id is NOT connected; the
  // UI labels this data SIMULATED.
  let seedNum = 0;
  for (let i = 0; i < user.id.length; i++) seedNum = (seedNum * 33 + user.id.charCodeAt(i)) >>> 0;
  const purchases = has("TX_HISTORY")
    ? [0, 1].map((i) => {
        const entry = SIMULATED_PURCHASE_CATALOG[(seedNum + i * 2) % SIMULATED_PURCHASE_CATALOG.length];
        return { item: entry.item, amountIdr: entry.amountIdr, simulated: true as const };
      })
    : [];

  return {
    tier,
    identity: {
      userId: user.id,
      displayName: user.displayName,
      identityStatus: user.identityStatus,
      providers: user.providers.map((p) => p.type),
    },
    dicbn: {
      customerStatus: rel ? rel.status : "NOT_LINKED",
      externalRef: rel?.externalRef ?? null,
      verifiedByServer: rel?.verifiedByServer ?? false,
      verifiedAt: rel?.verifiedAt ?? null,
      speedBoostActive: has("SPEED_BOOST_50"),
      ssoEligible: tier >= 1,
      simulated: true as const,
    },
    dramahits: {
      vipActive: has("DRAMAHITS_VIP"),
      watchlistEnabled: has("WATCHLIST"),
      watchlist,
      simulated: true as const,
    },
    pasargames: {
      gameUid: has("GAME_UID_LINK") ? gameUidFor(user.id) : null,
      exclusiveBenefitsActive: has("PASARGAMES_EXCLUSIVE"),
      gamePassEligible: has("PASARGAMES_EXCLUSIVE"),
      purchases,
      simulated: true as const,
    },
    entitlements,
  };
}

export async function replaySyncEvent(eventId: string) {
  const event = await prisma.syncEvent.findUnique({ where: { id: eventId } });
  if (!event) return null;
  const replayed = replayEvent({ idempotencyKey: event.idempotencyKey, status: event.status as never, attempts: event.attempts });
  const updated = await prisma.syncEvent.update({
    where: { id: eventId },
    data: { status: replayed.status, attempts: replayed.attempts, lastError: null, nextRetryAt: null },
  });
  await audit("SYNC_EVENT_REPLAYED", { userId: event.userId, actor: "ADMIN", detail: `DLQ event ${event.id} replayed by administrator.` });
  return updated;
}
