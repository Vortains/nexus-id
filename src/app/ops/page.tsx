"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";

interface ServiceRow { key: string; name: string; status: string; latencyMs: number; detail: string }
interface OpsData {
  generatedAt: string;
  services: ServiceRow[];
  database: { status: string; kind: string };
  sessions: { active: number; expired: number };
  syncQueue: { pending: number; deadLetter: number };
  auditIntegrity: { auditChainValid: boolean; auditRows: number; consentChainValid: boolean; consentRows: number };
  integrations: { id: string; mode: string }[];
  http: {
    totals: { requests: number; errors: number };
    latencyMs: { p50: number; p95: number; p99: number };
    recentErrors: { ts: string; route: string; code: string; status: number }[];
  };
}

function statusTone(status: string): "green" | "red" | "amber" | "navy" {
  if (status === "ok") return "green";
  if (status === "unreachable" || status === "error") return "red";
  return "amber";
}

export default function OpsPage() {
  const [data, setData] = useState<OpsData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<OpsData>("/api/ops/status").then(setData).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-navy-900">Operations</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Live operational state of the demo topology — every value below is probed or counted from the
            running processes and the database at request time (V5 observability). Nothing here is a
            placeholder: a service that is down shows as down.
          </p>
        </div>
        <Button onClick={load} variant="secondary">Refresh</Button>
      </div>

      {error ? <ErrorState message={error} onRetry={load} /> : null}
      {!data && !error ? <LoadingState label="Probing services…" /> : null}

      {data ? (
        <>
          <Card>
            <CardHeader title="Service health" subtitle={`Probed at ${fmtDate(data.generatedAt)} · app and database are this process; provider and clients are probed over HTTP`} />
            <CardBody>
              <ul className="divide-y divide-navy-50">
                {data.services.map((s) => (
                  <li key={s.key} className="flex flex-wrap items-center gap-3 py-2.5">
                    <Badge tone={statusTone(s.status)}>{s.status.toUpperCase()}</Badge>
                    <span className="min-w-44 font-medium text-navy-900">{s.name}</span>
                    <span className="text-sm text-slate-500">{s.detail}</span>
                    {s.key !== "app" ? <span className="ml-auto text-xs text-slate-400">{s.latencyMs} ms probe</span> : null}
                  </li>
                ))}
                <li className="flex flex-wrap items-center gap-3 py-2.5">
                  <Badge tone={statusTone(data.database.status)}>{data.database.status.toUpperCase()}</Badge>
                  <span className="min-w-44 font-medium text-navy-900">Database</span>
                  <span className="text-sm text-slate-500">{data.database.kind}</span>
                </li>
              </ul>
            </CardBody>
          </Card>

          <div className="grid gap-6 md:grid-cols-3">
            <Card>
              <CardHeader title="Sessions & sync queue" subtitle="Counted from the database" />
              <CardBody>
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between"><dt className="text-slate-500">Active sessions</dt><dd className="font-semibold text-navy-900">{data.sessions.active}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Expired sessions</dt><dd className="font-semibold text-navy-900">{data.sessions.expired}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Sync events pending</dt><dd className="font-semibold text-navy-900">{data.syncQueue.pending}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Dead-letter events</dt><dd className="font-semibold text-navy-900">{data.syncQueue.deadLetter}</dd></div>
                </dl>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Audit integrity" subtitle="Hash chains verified on this request" />
              <CardBody>
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between"><dt className="text-slate-500">Audit chain</dt><dd><Badge tone={data.auditIntegrity.auditChainValid ? "green" : "red"}>{data.auditIntegrity.auditChainValid ? "CHAIN INTACT" : "CHAIN BROKEN"}</Badge></dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Audit rows checked</dt><dd className="font-semibold text-navy-900">{data.auditIntegrity.auditRows}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Consent chain</dt><dd><Badge tone={data.auditIntegrity.consentChainValid ? "green" : "red"}>{data.auditIntegrity.consentChainValid ? "CHAIN INTACT" : "CHAIN BROKEN"}</Badge></dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Consent rows checked</dt><dd className="font-semibold text-navy-900">{data.auditIntegrity.consentRows}</dd></div>
                </dl>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="HTTP (this process, since start)" subtitle="Counters from the shared response seam" />
              <CardBody>
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between"><dt className="text-slate-500">Requests</dt><dd className="font-semibold text-navy-900">{data.http.totals.requests}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Errors (4xx/5xx)</dt><dd className="font-semibold text-navy-900">{data.http.totals.errors}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Latency p50 / p95 / p99</dt><dd className="font-semibold text-navy-900">{data.http.latencyMs.p50} / {data.http.latencyMs.p95} / {data.http.latencyMs.p99} ms</dd></div>
                </dl>
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Integration simulator modes" subtitle="Fault-injection state that downstream processing currently obeys" />
            <CardBody>
              {data.integrations.length === 0 ? <EmptyState title="No integration configuration found." /> : (
                <ul className="flex flex-wrap gap-2">
                  {data.integrations.map((i) => (
                    <li key={i.id}><Badge tone={i.mode === "NORMAL" ? "green" : "amber"}>{i.id}: {i.mode}</Badge></li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Recent API errors" subtitle="Structured error records (problem codes only — no request data, no credentials)" />
            <CardBody>
              {data.http.recentErrors.length === 0 ? <EmptyState title="No API errors recorded since this process started." /> : (
                <ul className="divide-y divide-navy-50">
                  {data.http.recentErrors.map((e, idx) => (
                    <li key={idx} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                      <Badge tone="red">{e.status}</Badge>
                      <code className="font-mono text-xs text-navy-900">{e.code}</code>
                      <span className="font-mono text-xs text-slate-500">{e.route}</span>
                      <span className="ml-auto text-xs text-slate-400">{fmtDate(e.ts)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </>
      ) : null}
    </div>
  );
}
