"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, fmtDate } from "@/lib/api";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState, ErrorState, SkeletonCards } from "@/components/ui/states";

interface DashboardData {
  stats: {
    totalAccounts: number; guestAccounts: number; tier1Accounts: number; tier2Accounts: number;
    whatsappVerified: number; activeConsents: number; revokedConsents: number;
    syncSuccessRate: number; syncFailedEvents: number; syncPendingEvents: number; dlqEvents: number;
  };
  observability: {
    sessionsActive: number; sessionsExpired: number; sessionsRevoked: number;
    authEvents24h: number; authFailures24h: number; consentChanges24h: number;
    tierTransitions: number; retryEvents: number;
    auditChainValid: boolean; auditRowsChecked: number;
  };
  integrationHealth: { id: string; label: string; mode: string; lastOutcome: string | null; lastCallAt: string | null; simulated: boolean }[];
  distribution: { label: string; value: number }[];
  recentAuth: ActivityRow[];
  recentConsent: ActivityRow[];
  recentTierTransitions: ActivityRow[];
  timeline: ActivityRow[];
  services: { id: string; label: string; available: boolean; lastConsentState: string | null }[];
}

interface ActivityRow {
  id: string; eventType: string; detail: string; createdAt: string; status: string; userDisplayName: string | null;
}

function StatCard({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <Card>
      <CardBody>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className="mt-1.5 text-3xl font-bold text-navy-900">{value}</p>
        {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
      </CardBody>
    </Card>
  );
}

function ActivityList({ rows, emptyTitle }: { rows: ActivityRow[]; emptyTitle: string }) {
  if (rows.length === 0) return <EmptyState title={emptyTitle} detail="Activity will appear here as the demo is used." />;
  return (
    <ul className="divide-y divide-navy-50">
      {rows.map((r) => (
        <li key={r.id} className="px-5 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-navy-900">{r.eventType.replace(/_/g, " ")}</p>
            <StatusBadge status={r.status} />
          </div>
          <p className="mt-0.5 text-xs text-slate-600">{r.detail}</p>
          <p className="mt-0.5 text-[11px] text-slate-400">{r.userDisplayName ? `${r.userDisplayName} · ` : ""}{fmtDate(r.createdAt)}</p>
        </li>
      ))}
    </ul>
  );
}

export default function OverviewPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<DashboardData>("/api/dashboard").then(setData).catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => { load(); }, [load]);

  if (error) {
    return (
      <div className="space-y-6">
        <PageTitle />
        <Card><ErrorState message={error} onRetry={load} /></Card>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="space-y-6">
        <PageTitle />
        <SkeletonCards count={10} />
      </div>
    );
  }

  const s = data.stats;
  const maxDist = Math.max(1, ...data.distribution.map((d) => d.value));
  return (
    <div className="space-y-6">
      <PageTitle />
      <section aria-label="Key statistics" className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Total registered accounts" value={s.totalAccounts} hint="All rows in the identity database" />
        <StatCard label="Guest accounts" value={s.guestAccounts} hint="Tier 0, pseudonymous device ids" />
        <StatCard label="Tier 1 accounts" value={s.tier1Accounts} hint="Registered WhatsApp or email" />
        <StatCard label="Tier 2 CBN subscribers" value={s.tier2Accounts} hint="Server-verified active CBN relationship" />
        <StatCard label="Verified WhatsApp" value={s.whatsappVerified} hint="Verified WhatsApp providers" />
        <StatCard label="Active consent records" value={s.activeConsents} hint="Currently GRANTED purposes" />
        <StatCard label="Revoked consent records" value={s.revokedConsents} hint="Currently REVOKED purposes" />
        <StatCard label="Sync success rate" value={`${s.syncSuccessRate}%`} hint="Processed events over all events" />
        <StatCard label="Failed sync events" value={s.syncFailedEvents} hint={`${s.syncPendingEvents} pending, ${s.dlqEvents} in DLQ`} />
        <StatCard label="Pending sync events" value={s.syncPendingEvents} hint="Waiting in the event queue" />
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Account distribution" subtitle="Derived live from user, provider, and relationship records" />
          <CardBody className="space-y-4">
            {data.distribution.map((d) => (
              <div key={d.label}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="font-medium text-navy-900">{d.label}</span>
                  <span className="text-slate-500">{d.value} accounts</span>
                </div>
                <div className="h-2.5 rounded-full bg-navy-50" role="img" aria-label={`${d.label}: ${d.value} accounts`}>
                  <div className="h-2.5 rounded-full bg-accent-600" style={{ width: `${(d.value / maxDist) * 100}%` }} />
                </div>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Synchronization health" subtitle="Downstream mirrors of the central identity records" action={<Link href="/sync" className="text-xs font-medium text-accent-700 hover:underline">Open control center</Link>} />
          <ul className="divide-y divide-navy-50">
            {data.services.map((svc) => (
              <li key={svc.id} className="flex items-center justify-between px-5 py-3">
                <div>
                  <p className="text-sm font-medium text-navy-900">{svc.label}</p>
                  <p className="text-xs text-slate-500">Mirror state: {svc.lastConsentState ?? "UNKNOWN"}</p>
                </div>
                <Badge tone={svc.available ? "green" : "red"}>{svc.available ? "AVAILABLE" : "UNAVAILABLE"}</Badge>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="System activity timeline" subtitle="Latest audit events across all modules" />
          <div className="max-h-96 overflow-y-auto">
            <ActivityList rows={data.timeline} emptyTitle="No audit activity yet" />
          </div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Recent authentication activity" subtitle="Guest, OTP, email, and CBN sign-ins" />
          <ActivityList rows={data.recentAuth} emptyTitle="No authentication activity yet" />
        </Card>
        <Card>
          <CardHeader title="Recent consent changes" subtitle="Grants and revocations in the central consent registry" />
          <ActivityList rows={data.recentConsent} emptyTitle="No consent changes yet" />
        </Card>
      </div>

      <section aria-label="System observability" className="space-y-4">
        <h2 className="text-lg font-semibold text-navy-950">System observability <span className="text-sm font-normal text-slate-500">(V2 — all values computed from live application state)</span></h2>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
          <StatCard label="Active sessions" value={data.observability.sessionsActive} hint="Unexpired, not revoked" />
          <StatCard label="Expired sessions" value={data.observability.sessionsExpired} hint="Expiry enforced per request (F-05)" />
          <StatCard label="Revoked sessions" value={data.observability.sessionsRevoked} hint="Sign-outs and admin revocations" />
          <StatCard label="Auth events (24h)" value={data.observability.authEvents24h} hint={`${data.observability.authFailures24h} failed in the same window`} />
          <StatCard label="Consent changes (24h)" value={data.observability.consentChanges24h} hint="Grants + revocations" />
          <StatCard label="Tier transitions" value={data.observability.tierTransitions} hint="All recorded tier changes" />
          <StatCard label="Events in retry" value={data.observability.retryEvents} hint="Pending with at least one attempt" />
          <StatCard label="DLQ events" value={s.dlqEvents} hint="Exhausted retries, awaiting replay" />
          <StatCard label="Audit hash chain" value={data.observability.auditChainValid ? "INTACT" : "BROKEN"} hint={`${data.observability.auditRowsChecked} rows verified on load`} />
        </div>
        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader title="Integration health" subtitle="Simulated vendor integrations — mode and last simulated call outcome" action={<Link href="/simulator" className="text-xs font-medium text-accent-700 hover:underline">Open simulator</Link>} />
            <ul className="divide-y divide-navy-50">
              {data.integrationHealth.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-navy-900">{i.label}</p>
                    <p className="text-xs text-slate-500">Last outcome: {i.lastOutcome ?? "no calls yet"}{i.lastCallAt ? ` · ${fmtDate(i.lastCallAt)}` : ""}</p>
                  </div>
                  <Badge tone={i.mode === "NORMAL" ? "green" : "red"}>{i.mode.replace(/_/g, " ")}</Badge>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Recent tier transitions" subtitle="Derived tier changes recorded in the audit trail" />
            <ActivityList rows={data.recentTierTransitions} emptyTitle="No tier transitions yet" />
          </Card>
        </div>
      </section>
    </div>
  );
}

function PageTitle() {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-navy-950">Identity Overview</h1>
      <p className="mt-1 text-sm text-slate-500">Every figure on this page is computed from the shared NEXUS-ID database. Nothing is hardcoded.</p>
    </div>
  );
}
