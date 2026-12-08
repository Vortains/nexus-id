import { prisma } from "@/server/db";
import { ok, problemResponse } from "@/server/http";
import { loadUser, serializeUser, verifyAuditChain } from "@/server/services";
import { deriveTier } from "@/domain/entitlement";
import { INTEGRATION_LABELS } from "@/server/simulator";
import { SIMULATED_INTEGRATIONS } from "@/domain/types";

export const dynamic = "force-dynamic";

/** All dashboard statistics are computed from the database on every request. Nothing is hardcoded. */
export async function GET() {
  try {
    const users = await prisma.user.findMany({ include: { providers: true, relationships: true, consents: true } });
    let guests = 0, tier1 = 0, tier2 = 0, whatsappVerified = 0;
    for (const u of users) {
      const tier = deriveTier(
        { identityStatus: u.identityStatus as never, providers: u.providers.map((p) => p.type as never) },
        u.relationships[0]
          ? { type: u.relationships[0].type as never, status: u.relationships[0].status as never, verifiedByServer: u.relationships[0].verifiedByServer }
          : { type: "NONE" as const, status: "TERMINATED" as const, verifiedByServer: false },
      );
      if (tier === 0) guests++;
      else if (tier === 1) tier1++;
      else tier2++;
      if (u.providers.some((p) => p.type === "WHATSAPP" && p.verified)) whatsappVerified++;
    }
    const consentGranted = await prisma.consentRecord.count({ where: { status: "GRANTED" } });
    const consentRevoked = await prisma.consentRecord.count({ where: { status: "REVOKED" } });
    const syncTotal = await prisma.syncEvent.count();
    const syncProcessed = await prisma.syncEvent.count({ where: { status: "PROCESSED" } });
    const syncFailed = await prisma.syncEvent.count({ where: { status: { in: ["FAILED", "DEAD_LETTER"] } } });
    const syncPending = await prisma.syncEvent.count({ where: { status: { in: ["PENDING", "PROCESSING"] } } });
    const dlq = await prisma.syncEvent.count({ where: { status: "DEAD_LETTER" } });

    // --- V2 Phase 4 observability: sessions, activity windows, simulator health.
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 24 * 3600_000);
    const sessionsActive = await prisma.session.count({ where: { status: "ACTIVE", expiresAt: { gt: now } } });
    const sessionsExpired = (await prisma.session.count({ where: { status: "EXPIRED" } }))
      + (await prisma.session.count({ where: { status: "ACTIVE", expiresAt: { lte: now } } }));
    const sessionsRevoked = await prisma.session.count({ where: { status: "REVOKED" } });
    const authEvents24h = await prisma.auditLog.count({ where: { eventType: { startsWith: "AUTH_" }, createdAt: { gte: dayAgo } } });
    const authFailures24h = await prisma.auditLog.count({ where: { eventType: { startsWith: "AUTH_" }, status: "FAILURE", createdAt: { gte: dayAgo } } });
    const consentChanges24h = await prisma.auditLog.count({ where: { eventType: { in: ["CONSENT_UPDATED", "CONSENT_REVOKED"] }, createdAt: { gte: dayAgo } } });
    const tierTransitions = await prisma.auditLog.count({ where: { eventType: "TIER_TRANSITION" } });
    const retryEvents = await prisma.syncEvent.count({ where: { status: "PENDING", attempts: { gt: 0 } } });
    const recentTierTransitions = await prisma.auditLog.findMany({
      where: { eventType: "TIER_TRANSITION" }, orderBy: { createdAt: "desc" }, take: 6,
    });
    const simConfigs = await prisma.integrationConfig.findMany();
    const simLastCalls = await prisma.simulationCallLog.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
    const integrationHealth = SIMULATED_INTEGRATIONS.map((id) => {
      const cfg = simConfigs.find((c) => c.id === id);
      const last = simLastCalls.find((c) => c.integrationId === id) ?? null;
      return {
        id, label: INTEGRATION_LABELS[id], mode: cfg?.mode ?? "NORMAL",
        lastOutcome: last?.outcome ?? null, lastCallAt: last?.createdAt ?? null, simulated: true,
      };
    });
    const chain = await verifyAuditChain();

    const recentAuth = await prisma.auditLog.findMany({
      where: { eventType: { startsWith: "AUTH_" } },
      orderBy: { createdAt: "desc" }, take: 6,
    });
    const recentConsent = await prisma.auditLog.findMany({
      where: { eventType: { in: ["CONSENT_UPDATED", "CONSENT_REVOKED"] } },
      orderBy: { createdAt: "desc" }, take: 6,
    });
    const timeline = await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 10 });
    const services = await prisma.downstreamService.findMany({ orderBy: { id: "asc" } });

    // Attach display names for recent activity (masked context only).
    const nameFor = async (userId: string | null) => {
      if (!userId) return null;
      const u = await loadUser(userId);
      return u ? serializeUser(u).displayName : null;
    };
    const withNames = async (rows: typeof timeline) =>
      Promise.all(rows.map(async (r) => ({ ...r, userDisplayName: await nameFor(r.userId) })));

    return ok({
      stats: {
        totalAccounts: users.length,
        guestAccounts: guests,
        tier1Accounts: tier1,
        tier2Accounts: tier2,
        whatsappVerified,
        activeConsents: consentGranted,
        revokedConsents: consentRevoked,
        syncSuccessRate: syncTotal === 0 ? 100 : Math.round((syncProcessed / syncTotal) * 1000) / 10,
        syncFailedEvents: syncFailed,
        syncPendingEvents: syncPending,
        dlqEvents: dlq,
      },
      distribution: [
        { label: "Guest (Tier 0)", value: guests },
        { label: "Public (Tier 1)", value: tier1 },
        { label: "CBN Subscriber (Tier 2)", value: tier2 },
      ],
      observability: {
        sessionsActive, sessionsExpired, sessionsRevoked,
        authEvents24h, authFailures24h, consentChanges24h,
        tierTransitions, retryEvents,
        auditChainValid: chain.valid, auditRowsChecked: chain.checked,
      },
      integrationHealth,
      recentAuth: await withNames(recentAuth),
      recentConsent: await withNames(recentConsent),
      recentTierTransitions: await withNames(recentTierTransitions),
      timeline: await withNames(timeline),
      services,
    });
  } catch (err) {
    return problemResponse(err);
  }
}
