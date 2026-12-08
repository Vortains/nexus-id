"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { SYNC_MAX_ATTEMPTS, backoffDelaySeconds } from "@/domain/backoff";

interface SyncEventRow {
  id: string; idempotencyKey: string; type: string; targetService: string;
  status: string; attempts: number; maxAttempts: number; lastError: string | null;
  createdAt: string; processedAt: string | null; nextRetryAt: string | null;
  payload: Record<string, unknown>;
}
interface ServiceRow { id: string; label: string; available: boolean; lastAppliedEvent: string | null; lastConsentState: string | null }
interface SyncData {
  health: { ssotStatus: string; successRate: number; pending: number; processed: number; failed: number; deadLetter: number; totalAttempts: number; total: number };
  services: ServiceRow[];
  events: SyncEventRow[];
  dlq: SyncEventRow[];
}
interface ScenarioD { consentServiceAvailable: boolean; marketingConsentStatus: string; marketingProcessing: string; transaction: { allowed: boolean; checks: Record<string, boolean>; note: string } }

export default function SyncPage() {
  const [data, setData] = useState<SyncData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scenarioD, setScenarioD] = useState<ScenarioD | null>(null);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [userOptions, setUserOptions] = useState<{ id: string; displayName: string }[]>([]);
  const [scenarioDUser, setScenarioDUser] = useState("");

  const load = useCallback(() => {
    setError(null);
    api<SyncData>("/api/sync").then(setData).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api<{ users: { id: string; displayName: string; tier: number }[] }>("/api/accounts")
      .then((r) => setUserOptions(r.users.filter((u) => u.tier >= 1))).catch(() => {});
  }, []);

  const act = async (fn: () => Promise<string>) => {
    setBusy(true); setError(null); setNotice(null);
    try { setNotice(await fn()); load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Action failed."); }
    finally { setBusy(false); }
  };

  const toggleService = (svc: ServiceRow) => act(async () => {
    await api("/api/sync/services", { method: "POST", body: JSON.stringify({ serviceId: svc.id, available: !svc.available }) });
    return `${svc.label} is now ${!svc.available ? "AVAILABLE" : "UNAVAILABLE"}. ${!svc.available ? "Pending events for it can be processed." : "New processing attempts against it will fail and schedule retries."}`;
  });

  const processAll = () => act(async () => {
    const r = await api<{ results: { outcome: string }[] }>("/api/sync/process", { method: "POST", body: JSON.stringify({}) });
    const counts = r.results.reduce<Record<string, number>>((acc, x) => ({ ...acc, [x.outcome]: (acc[x.outcome] ?? 0) + 1 }), {});
    return r.results.length === 0 ? "No pending events to process." : `Processed queue: ${Object.entries(counts).map(([k, v]) => `${k} x${v}`).join(", ")}.`;
  });

  const processOne = (id: string) => act(async () => {
    const r = await api<{ results: { outcome: string }[] }>("/api/sync/process", { method: "POST", body: JSON.stringify({ eventId: id }) });
    return `Event result: ${r.results[0]?.outcome ?? "no change"}.`;
  });

  const replay = (id: string) => act(async () => {
    const r = await api<{ processResult: { outcome: string } | null }>("/api/sync/replay", {
      method: "POST", body: JSON.stringify({ eventId: id, processAfterReplay: true }),
    });
    return `DLQ event replayed by administrator${r.processResult ? ` and processed: ${r.processResult.outcome}` : ""}.`;
  });

  const runScenarioD = () => act(async () => {
    const r = await api<ScenarioD>("/api/sync/simulate", { method: "POST", body: JSON.stringify({ userId: scenarioDUser || undefined }) });
    setScenarioD(r);
    return "Scenario D evaluated against live service and consent state.";
  });

  const h = data?.health;
  const inspected = data?.events.find((e) => e.id === inspectId) ?? data?.dlq.find((e) => e.id === inspectId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">Anti-Desync Control Center</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          The central registry is the single source of truth (SSOT). Changes travel to downstream services as
          idempotent outbox events with exponential backoff, a maximum of {SYNC_MAX_ATTEMPTS} attempts, and a dead-letter queue.
          Requires an ADMIN session. Delivery also honors the fault modes set in the Integration Simulator.
        </p>
      </div>

      {notice ? <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}
      {error ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {!data && !error ? <Card><LoadingState label="Loading synchronization state..." /></Card> : null}
      {error && !data ? <Card><ErrorState message={error} onRetry={load} /></Card> : null}

      {data && h ? (
        <>
          <section aria-label="Synchronization health" className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
            {[
              ["SSOT health", h.ssotStatus],
              ["Success rate", `${h.successRate}%`],
              ["Pending events", h.pending],
              ["Processed events", h.processed],
              ["Failed / DLQ", `${h.failed} / ${h.deadLetter}`],
              ["Total retry attempts", h.totalAttempts],
            ].map(([label, value]) => (
              <Card key={label as string}>
                <CardBody>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
                  <p className="mt-1.5 text-2xl font-bold text-navy-900">{value}</p>
                </CardBody>
              </Card>
            ))}
          </section>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader title="Downstream services" subtitle="Toggle availability to simulate outages (Scenarios B, C, D)" />
              <ul className="divide-y divide-navy-50">
                {data.services.map((svc) => (
                  <li key={svc.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                    <div>
                      <p className="text-sm font-medium text-navy-900">{svc.label}</p>
                      <p className="text-xs text-slate-500">Mirror: {svc.lastConsentState ?? "UNKNOWN"}{svc.lastAppliedEvent ? ` · last event ${svc.lastAppliedEvent.slice(0, 8)}…` : ""}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={svc.available ? "green" : "red"}>{svc.available ? "AVAILABLE" : "UNAVAILABLE"}</Badge>
                      <Button variant="secondary" disabled={busy} onClick={() => toggleService(svc)} aria-label={`Toggle ${svc.label} availability`}>
                        {svc.available ? "Simulate outage" : "Restore service"}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>

            <Card>
              <CardHeader title="Scenario runner" subtitle="All scenarios run against the real event queue" />
              <CardBody className="space-y-4 text-sm text-slate-600">
                <div>
                  <p className="font-semibold text-navy-900">Scenario A — Normal synchronization</p>
                  <p>Change any consent in the Consent Hub, then process the queue here. Events move to PROCESSED and mirrors update.</p>
                </div>
                <div>
                  <p className="font-semibold text-navy-900">Scenario B — Temporary failure</p>
                  <p>Set a service to outage, process the queue (events go back to PENDING with backoff: attempt 1 waits ~{backoffDelaySeconds(1, 7)}s, attempt 2 ~{backoffDelaySeconds(2, 7)}s), restore the service, process again to succeed.</p>
                </div>
                <div>
                  <p className="font-semibold text-navy-900">Scenario C — Permanent failure</p>
                  <p>Keep a service down and process repeatedly. After {SYNC_MAX_ATTEMPTS} attempts the event lands in the DLQ below with its failure reason, ready for admin inspection and replay.</p>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button onClick={processAll} disabled={busy} data-testid="process-queue">Process pending events</Button>
                </div>
                <div className="border-t border-navy-50 pt-4">
                  <p className="font-semibold text-navy-900">Scenario D — Consent service unavailable</p>
                  <p className="mb-2">Marketing processing fails closed when consent cannot be verified. Transactions continue on their own integrity controls, which never fail open.</p>
                  <div className="flex flex-wrap items-end gap-2">
                    <div>
                      <label htmlFor="scen-d-user" className="mb-1 block text-xs font-medium text-navy-900">User (optional)</label>
                      <Select id="scen-d-user" value={scenarioDUser} onChange={(e) => setScenarioDUser(e.target.value)}>
                        <option value="">Any user</option>
                        {userOptions.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
                      </Select>
                    </div>
                    <Button variant="secondary" disabled={busy} onClick={runScenarioD}>Evaluate Scenario D</Button>
                  </div>
                  {scenarioD ? (
                    <dl className="mt-3 space-y-1.5 rounded-lg bg-navy-50/60 px-3.5 py-3 text-xs">
                      <div className="flex justify-between"><dt className="font-medium">Consent service available</dt><dd>{scenarioD.consentServiceAvailable ? "yes" : "no"}</dd></div>
                      <div className="flex justify-between"><dt className="font-medium">Marketing consent status</dt><dd>{scenarioD.marketingConsentStatus}</dd></div>
                      <div className="flex justify-between"><dt className="font-medium">Marketing processing</dt><dd className="font-semibold">{scenarioD.marketingProcessing}</dd></div>
                      <div className="flex justify-between"><dt className="font-medium">Sample transaction allowed</dt><dd>{scenarioD.transaction.allowed ? "yes" : "no"}</dd></div>
                      {Object.entries(scenarioD.transaction.checks).map(([k, v]) => (
                        <div key={k} className="flex justify-between text-slate-500"><dt>{k.replace(/([A-Z])/g, " $1")}</dt><dd>{v ? "enforced" : "NOT enforced"}</dd></div>
                      ))}
                      <p className="pt-1 text-slate-500">{scenarioD.transaction.note}</p>
                    </dl>
                  ) : null}
                </div>
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Event queue" subtitle="Event ids and timestamps are shown for traceability. Processing is idempotent: an already-processed event is never applied twice." />
            {data.events.length === 0 ? <EmptyState title="No sync events" detail="Change a consent or link an account to generate events." /> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-navy-100 text-xs uppercase tracking-wide text-slate-500">
                      <th scope="col" className="px-5 py-3">Event ID</th>
                      <th scope="col" className="px-5 py-3">Type</th>
                      <th scope="col" className="px-5 py-3">Target</th>
                      <th scope="col" className="px-5 py-3">Status</th>
                      <th scope="col" className="px-5 py-3">Attempts</th>
                      <th scope="col" className="px-5 py-3">Created</th>
                      <th scope="col" className="px-5 py-3">Next retry</th>
                      <th scope="col" className="px-5 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-navy-50">
                    {data.events.map((e) => (
                      <tr key={e.id} className="hover:bg-navy-50/60">
                        <td className="px-5 py-2.5 font-mono text-xs">{e.id.slice(0, 12)}…</td>
                        <td className="px-5 py-2.5 font-medium text-navy-900">{e.type.replace(/_/g, " ")}</td>
                        <td className="px-5 py-2.5">{e.targetService.replace(/_/g, " ")}</td>
                        <td className="px-5 py-2.5"><StatusBadge status={e.status} /></td>
                        <td className="px-5 py-2.5">{e.attempts} / {e.maxAttempts}</td>
                        <td className="px-5 py-2.5 text-slate-500">{fmtDate(e.createdAt)}</td>
                        <td className="px-5 py-2.5 text-slate-500">{e.nextRetryAt ? fmtDate(e.nextRetryAt) : "—"}</td>
                        <td className="px-5 py-2.5">
                          <div className="flex gap-1.5">
                            {e.status === "PENDING" || e.status === "FAILED" ? (
                              <Button variant="secondary" disabled={busy} onClick={() => processOne(e.id)}>Process</Button>
                            ) : null}
                            <Button variant="ghost" onClick={() => setInspectId(e.id)}>Inspect</Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Dead-Letter Queue" subtitle="Events that exhausted retries. An authorized administrator can inspect and replay them." />
            {data.dlq.length === 0 ? <EmptyState title="DLQ is empty" detail="No event has exhausted its retries." /> : (
              <ul className="divide-y divide-navy-50">
                {data.dlq.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div>
                      <p className="text-sm font-medium text-navy-900">{e.type.replace(/_/g, " ")} → {e.targetService.replace(/_/g, " ")}</p>
                      <p className="font-mono text-[11px] text-slate-400">{e.id} · idempotency {e.idempotencyKey.slice(0, 12)}…</p>
                      <p className="mt-0.5 text-xs text-red-700">{e.lastError ?? "Unknown failure"}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="secondary" onClick={() => setInspectId(e.id)}>Inspect</Button>
                      <Button disabled={busy} onClick={() => replay(e.id)}>Replay event</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {inspected ? (
            <Card>
              <CardHeader title="Event inspection" subtitle="Full traceability record for the selected event" action={<Button variant="ghost" onClick={() => setInspectId(null)}>Close</Button>} />
              <CardBody>
                <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                  <div><dt className="text-xs uppercase tracking-wide text-slate-400">Event ID</dt><dd className="font-mono text-xs">{inspected.id}</dd></div>
                  <div><dt className="text-xs uppercase tracking-wide text-slate-400">Idempotency key</dt><dd className="font-mono text-xs">{inspected.idempotencyKey}</dd></div>
                  <div><dt className="text-xs uppercase tracking-wide text-slate-400">Type / Target</dt><dd>{inspected.type} → {inspected.targetService}</dd></div>
                  <div><dt className="text-xs uppercase tracking-wide text-slate-400">Status</dt><dd><StatusBadge status={inspected.status} /></dd></div>
                  <div><dt className="text-xs uppercase tracking-wide text-slate-400">Attempts</dt><dd>{inspected.attempts} / {inspected.maxAttempts}</dd></div>
                  <div><dt className="text-xs uppercase tracking-wide text-slate-400">Created</dt><dd>{fmtDate(inspected.createdAt)}</dd></div>
                  <div><dt className="text-xs uppercase tracking-wide text-slate-400">Processed at</dt><dd>{fmtDate(inspected.processedAt)}</dd></div>
                  <div><dt className="text-xs uppercase tracking-wide text-slate-400">Last error</dt><dd className="text-red-700">{inspected.lastError ?? "—"}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-xs uppercase tracking-wide text-slate-400">Payload (no PII, no secrets)</dt><dd className="mt-1 rounded-md bg-navy-50/70 px-3 py-2 font-mono text-xs">{JSON.stringify(inspected.payload)}</dd></div>
                </dl>
              </CardBody>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
