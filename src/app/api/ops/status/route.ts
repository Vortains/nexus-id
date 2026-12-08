import { ok, problemResponse } from "@/server/http";
import { prisma } from "@/server/db";
import { metricsSnapshot } from "@/server/metrics";
import { verifyAuditChain, verifyConsentChain } from "@/server/services";
import { requireAdmin } from "@/server/session";

export const dynamic = "force-dynamic";

const ISSUER = process.env.OIDC_ISSUER ?? "http://localhost:4100";
const CLIENTS = [
  { key: "dicbn", name: "diCBN (simulated client)", url: "http://localhost:4101/health" },
  { key: "dramahits", name: "DramaHits (simulated client)", url: "http://localhost:4102/health" },
  { key: "pasargames", name: "PasarGames.id (simulated client)", url: "http://localhost:4103/health" },
];

async function probe(url: string): Promise<{ status: string; latencyMs: number }> {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1200) });
    return { status: res.ok ? "ok" : "error", latencyMs: Date.now() - started };
  } catch {
    return { status: "unreachable", latencyMs: Date.now() - started };
  }
}

/**
 * Operations status aggregate for the /ops dashboard (V5, Phase 4).
 * Every value is live state: process probes against the real provider
 * and client /health endpoints, database counts, hash-chain
 * verification, and the in-process metrics store. Admin-only.
 */
export async function GET(req: Request) {
  try {
    await requireAdmin(req, "VIEW_ADMIN_DATA");
    const [idp, clientProbes, auditChain, consentChain, sessionsActive, sessionsExpired, syncPending, syncDlq, simConfigs] =
      await Promise.all([
        probe(`${ISSUER}/health`),
        Promise.all(CLIENTS.map((c) => probe(c.url))),
        verifyAuditChain(),
        verifyConsentChain(),
        prisma.session.count({ where: { status: "ACTIVE", expiresAt: { gt: new Date() } } }),
        prisma.session.count({ where: { status: "EXPIRED" } }),
        prisma.syncEvent.count({ where: { status: { in: ["PENDING", "PROCESSING"] } } }),
        prisma.syncEvent.count({ where: { status: "DEAD_LETTER" } }),
        prisma.integrationConfig.findMany({ select: { id: true, mode: true } }),
      ]);
    const metrics = metricsSnapshot();
    return ok({
      generatedAt: new Date().toISOString(),
      services: [
        { key: "app", name: "NEXUS-ID app", status: "ok", latencyMs: 0, detail: `uptime ${Math.round(process.uptime())}s · ${Math.round(process.memoryUsage().rss / 1048576)} MB RSS` },
        { key: "idp", name: "OIDC Provider", status: idp.status, latencyMs: idp.latencyMs, detail: ISSUER },
        ...CLIENTS.map((c, i) => ({ key: c.key, name: c.name, status: clientProbes[i].status, latencyMs: clientProbes[i].latencyMs, detail: c.url.replace("/health", "") })),
      ],
      database: { status: "ok", kind: "SQLite (demo runtime) — PostgreSQL verified for the data model only (ADR-0011)" },
      sessions: { active: sessionsActive, expired: sessionsExpired },
      syncQueue: { pending: syncPending, deadLetter: syncDlq },
      auditIntegrity: {
        auditChainValid: auditChain.valid,
        auditRows: auditChain.checked,
        consentChainValid: consentChain.valid,
        consentRows: consentChain.checked,
      },
      integrations: simConfigs,
      http: { totals: metrics.totals, latencyMs: metrics.latencyMs, recentErrors: metrics.recentErrors.slice(0, 8) },
    });
  } catch (err) {
    return problemResponse(err);
  }
}
