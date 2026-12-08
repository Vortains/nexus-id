"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { NotSignedIn } from "@/components/consumer-shell";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface HistoryRow { id: string; purpose?: string; fromStatus: string; toStatus: string; version: number; actor: string; createdAt: string }
interface ConsentItem {
  purpose: string; title: string; description: string; essential: boolean;
  status: string; version: number; updatedAt: string | null;
  history: HistoryRow[];
}
interface ConsentData {
  userId: string;
  consents: ConsentItem[];
  history: (HistoryRow & { purpose: string })[];
  sessionClaims: { sessionId: string; snapshot: Record<string, string>; central: Record<string, string>; stale: boolean } | null;
}

const CONSEQUENCES: Record<string, string> = {
  SSO_AUTHENTICATION: "This consent is essential: it is required to use your account at all. Turning it off would sign you out everywhere and disable sign-in across diCBN, DramaHits, and PasarGames.id, so it cannot be switched off here.",
  PROFILE_LINKING: "When granted, services can share your linked profile data — such as your watchlist, game UID, and preferences — across DramaHits, PasarGames.id, and diCBN. Revoking it stops that cross-service profile sharing.",
  MARKETING_COMMUNICATION: "When granted, you may receive promotional messages about offers and content. Revoking stops marketing processing immediately: the central record is updated at once and downstream services are updated via sync events, so marketing must fail closed even if an older session snapshot still says GRANTED.",
};

export default function MyPrivacyPage() {
  const { currentUser, bumpRefresh } = useDemo();
  const [data, setData] = useState<ConsentData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<{ purpose: string; title: string } | null>(null);

  const userId = currentUser?.id ?? "";

  const load = useCallback(() => {
    if (!userId) return;
    setError(null);
    api<ConsentData>(`/api/consent?userId=${userId}`)
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  if (!currentUser) return <NotSignedIn />;

  const grant = async (purpose: string, title: string) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await api<{ changed: boolean; status: string; version: number; eventsCreated: number; sessionStale: boolean }>("/api/consent", {
        method: "POST", body: JSON.stringify({ userId, purpose, granted: true }),
      });
      setNotice(`${title} granted (v${res.version}). ${res.eventsCreated} sync event(s) notified downstream services.`);
      load();
      bumpRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally { setBusy(false); }
  };

  const doRevoke = async () => {
    const target = pendingRevoke;
    if (!target) return;
    setPendingRevoke(null);
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await api<{ changed: boolean; status: string; version: number; eventsCreated: number; processed: unknown; sessionStale: boolean; note: string }>("/api/consent/revoke", {
        method: "POST", body: JSON.stringify({ userId, purpose: target.purpose, processImmediately: true }),
      });
      setNotice(`${target.title} revoked (v${res.version}). ${res.eventsCreated} sync event(s) created and processed immediately. ${res.note ?? ""}`.trim());
      load();
      bumpRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally { setBusy(false); }
  };

  const onToggle = (c: ConsentItem, next: boolean) => {
    if (c.essential) return;
    if (next) void grant(c.purpose, c.title);
    else setPendingRevoke({ purpose: c.purpose, title: c.title });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">Privacy &amp; Consent</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Control what your NEXUS-ID may do with your data. The central consent registry is the source of truth — session claims are only snapshots of it.
        </p>
      </div>

      {notice ? <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}
      {error && data ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {error && !data ? <Card><ErrorState message={error} onRetry={load} /></Card> : null}
      {!data && !error ? <Card><LoadingState label="Loading your consent records..." /></Card> : null}

      {data ? (
        <>
          {data.sessionClaims?.stale ? (
            <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <span className="font-semibold">Your current session claims are stale.</span>{" "}
              The snapshot taken when this session was issued no longer matches the central registry below. Enforcement always reads the central record, and the snapshot refreshes when the session is revalidated or you sign in again.
            </div>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-3">
            {data.consents.map((c) => {
              const granted = c.status === "GRANTED";
              return (
                <Card key={c.purpose}>
                  <CardHeader
                    title={c.title}
                    subtitle={c.essential ? "Essential account functionality" : "Optional"}
                    action={c.essential ? <Badge tone="navy">ESSENTIAL</Badge> : <Badge tone="blue">OPTIONAL</Badge>}
                  />
                  <CardBody className="space-y-4">
                    <p className="text-sm text-slate-600">{c.description}</p>
                    <p className="rounded-md bg-navy-50/60 px-3 py-2 text-xs text-slate-600">
                      {CONSEQUENCES[c.purpose] ?? "Changing this consent updates the central registry immediately and notifies downstream services via sync events."}
                    </p>
                    <div className="flex items-center justify-between">
                      <StatusBadge status={c.status} />
                      <span className="text-xs text-slate-400">v{c.version} · {fmtDate(c.updatedAt)}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-navy-50 pt-3">
                      <span className="text-sm font-medium text-navy-900">{granted ? "Granted" : "Not granted"}</span>
                      <Switch
                        id={`portal-switch-${c.purpose}`}
                        label={`${c.title} consent`}
                        checked={granted}
                        disabled={busy || c.essential}
                        onCheckedChange={(next) => onToggle(c, next)}
                      />
                    </div>
                    {c.essential ? (
                      <p className="text-xs text-slate-500">This consent is essential and cannot be turned off while you use this account.</p>
                    ) : null}
                  </CardBody>
                </Card>
              );
            })}
          </div>

          {data.consents.length === 0 ? (
            <Card><EmptyState title="No consent purposes yet" detail="Consent records appear here once purposes are registered for your account." /></Card>
          ) : null}

          <Card>
            <CardHeader title="Consent history" subtitle="Immutable record of every change. The central registry is the source of truth; session claims are snapshots." />
            {data.history.length === 0 ? (
              <EmptyState title="No consent history" detail="Every grant and revocation will be recorded here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-navy-100 text-xs uppercase tracking-wide text-slate-500">
                      <th scope="col" className="px-5 py-3">Purpose</th>
                      <th scope="col" className="px-5 py-3">Change</th>
                      <th scope="col" className="px-5 py-3">Version</th>
                      <th scope="col" className="px-5 py-3">Actor</th>
                      <th scope="col" className="px-5 py-3">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-navy-50">
                    {data.history.map((h) => (
                      <tr key={h.id}>
                        <td className="px-5 py-2.5 font-medium text-navy-900">{h.purpose.replace(/_/g, " ")}</td>
                        <td className="px-5 py-2.5">{h.fromStatus} → {h.toStatus}</td>
                        <td className="px-5 py-2.5">v{h.version}</td>
                        <td className="px-5 py-2.5">{h.actor}</td>
                        <td className="px-5 py-2.5 text-slate-500">{fmtDate(h.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <CardBody className="border-t border-navy-50">
              <p className="text-xs text-slate-500">
                Note: the central consent registry on the server is the single source of truth. A session carries only a snapshot of these values from when it was issued, which is why a snapshot can be stale — enforcement never relies on the snapshot alone.
              </p>
              <Button variant="secondary" onClick={load} disabled={busy} className="mt-3">Refresh consent records</Button>
            </CardBody>
          </Card>
        </>
      ) : null}

      <ConfirmDialog
        open={!!pendingRevoke}
        title={`Revoke ${pendingRevoke?.title ?? "consent"}?`}
        body="The central consent record becomes REVOKED immediately, an immutable history row is appended, and sync events notify downstream services, which are processed right away. Processing for this purpose must stop — this takes effect even if an older session snapshot still shows GRANTED."
        confirmLabel="Revoke consent"
        busy={busy}
        onConfirm={() => void doRevoke()}
        onCancel={() => setPendingRevoke(null)}
      />
    </div>
  );
}
