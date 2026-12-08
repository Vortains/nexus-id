import { randomBytes } from "crypto";
import { prisma } from "./db";
import { audit } from "./services";
import type { SimulatedIntegration, SimulationMode, SimulationOutcome } from "@/domain/types";

/**
 * Integration Simulator engine (V2 Phase 3).
 *
 * Every vendor integration in this prototype is SIMULATED. This module is
 * the single place that decides how a simulated call behaves: it reads the
 * integration's configured failure-injection mode, records the call in
 * `SimulationCallLog` (request/response summaries + correlation id), and
 * reports the outcome the caller must honor:
 *
 *  - NORMAL           -> the mock adapter behaves as it always did.
 *  - TIMEOUT          -> the call "times out": callers must treat it as a
 *                        failed call (OTP request rejected, delivery failed).
 *  - UNAVAILABLE      -> the vendor is down: same failure handling.
 *  - INVALID_RESPONSE -> the vendor answered with garbage: callers must fail
 *                        CLOSED (e.g. a CBN check counts as NOT verified).
 *
 * `durationMs` is a simulated latency class, not a measured wall-clock time;
 * the UI labels it as such. Nothing here ever contacts a real vendor.
 */

export const INTEGRATION_LABELS: Record<SimulatedIntegration, string> = {
  WHATSAPP_OTP: "WhatsApp OTP provider (Mekari Qontak — simulated)",
  FIREBASE_AUTH: "Firebase authentication adapter (simulated)",
  CBN_VERIFICATION: "CBN subscription verification (simulated diCBN core)",
  DICBN: "diCBN downstream delivery (simulated)",
  DRAMAHITS: "DramaHits downstream delivery (simulated)",
  PASARGAMES: "PasarGames.id downstream delivery (simulated)",
};

/** Simulated latency class per outcome, in ms (display value, not measured). */
const DURATION_CLASS: Record<SimulationOutcome, number> = {
  SUCCESS: 180,
  TIMEOUT: 5000,
  UNAVAILABLE: 60,
  INVALID_RESPONSE: 240,
};

export function newCorrelationId(prefix = "corr"): string {
  return `${prefix}-${randomBytes(6).toString("hex")}`;
}

export async function getSimulationMode(integrationId: SimulatedIntegration): Promise<SimulationMode> {
  const cfg = await prisma.integrationConfig.findUnique({ where: { id: integrationId } });
  const mode = cfg?.mode ?? "NORMAL";
  return (["NORMAL", "TIMEOUT", "UNAVAILABLE", "INVALID_RESPONSE"] as const).includes(mode as SimulationMode)
    ? (mode as SimulationMode)
    : "NORMAL";
}

export async function setSimulationMode(integrationId: SimulatedIntegration, mode: SimulationMode, actor: string): Promise<void> {
  const before = await getSimulationMode(integrationId);
  await prisma.integrationConfig.upsert({
    where: { id: integrationId },
    create: { id: integrationId, label: INTEGRATION_LABELS[integrationId], mode },
    update: { mode },
  });
  await audit("SIMULATION_MODE_CHANGED", {
    actor, status: "INFO",
    detail: `${INTEGRATION_LABELS[integrationId]}: mode ${before} -> ${mode}${mode === "NORMAL" && before !== "NORMAL" ? " (recovery)" : ""}. Simulation control only; no real vendor is involved.`,
  });
}

export interface SimulatedCallResult {
  outcome: SimulationOutcome;
  mode: SimulationMode;
  correlationId: string;
  durationMs: number;
}

/**
 * Record one simulated vendor call and return its outcome. When `mode` is
 * NORMAL the outcome is SUCCESS and the caller proceeds with its mock logic;
 * otherwise the outcome mirrors the injected fault and the caller must apply
 * its failure path.
 */
export async function simulateCall(args: {
  integrationId: SimulatedIntegration;
  operation: string;
  requestSummary: string;
  responseSummary?: string;
  correlationId?: string;
}): Promise<SimulatedCallResult> {
  const mode = await getSimulationMode(args.integrationId);
  const outcome: SimulationOutcome = mode === "NORMAL" ? "SUCCESS" : mode;
  const correlationId = args.correlationId ?? newCorrelationId();
  const durationMs = DURATION_CLASS[outcome] + Math.floor(Math.random() * 40);
  const responseSummary = args.responseSummary ??
    (outcome === "SUCCESS"
      ? "Simulated vendor accepted the request (mock adapter response)."
      : outcome === "TIMEOUT"
        ? "No response within the simulated 5000 ms budget — call aborted as TIMEOUT."
        : outcome === "UNAVAILABLE"
          ? "Simulated vendor endpoint unreachable (service unavailable)."
          : "Simulated vendor returned a malformed payload that failed schema validation.");
  await prisma.simulationCallLog.create({
    data: {
      integrationId: args.integrationId, operation: args.operation, correlationId,
      mode, outcome, durationMs,
      requestSummary: args.requestSummary, responseSummary,
    },
  });
  return { outcome, mode, correlationId, durationMs };
}

/** Map a sync target service to its simulator integration id. */
export function integrationForTargetService(targetService: string): SimulatedIntegration {
  switch (targetService) {
    case "DRAMAHITS": return "DRAMAHITS";
    case "PASARGAMES": return "PASARGAMES";
    default: return "DICBN"; // DICBN_MARKETING + DICBN_TRANSACTIONS
  }
}
