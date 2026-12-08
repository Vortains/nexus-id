"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmtCountdown, fmtDate } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { NotSignedIn } from "@/components/consumer-shell";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface SessionRow {
  id: string; status: string; authMethod: string; device: string; userAgent: string;
  isCurrent: boolean; createdAt: string; expiresAt: string; expiresInSeconds: number; revokedAt: string | null;
}
interface SessionsData { sessions: SessionRow[]; currentSessionId: string | null }
interface ActivityRow { id: string; eventType: string; status: string; detail: string; createdAt: string; actor: string }
interface OverviewData { activity: ActivityRow[] }

function humanize(value: string): string {
  return value.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export default function MySecurityPage() {
  const { currentUser, signOut, bumpRefresh } = useDemo();
  const [data, setData] = useState<SessionsData | null>(null);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pendingRevoke, setPendingRevoke] = useState<SessionRow | null>(null);
  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(() => {
    setError(null);
    api<SessionsData>("/api/me/sessions")
      .then(setData)
      .catch((e: Error) => setError(e.message));
    api<OverviewData>("/api/me/overview")
      .then((r) => setActivity(r.activity.filter((a) => a.eventType.startsWith("AUTH_") || a.eventType.startsWith("SESSION_"))))
      .catch(() => setActivity([]));
  }, []);

  useEffect(() => { if (currentUser) load(); }, [currentUser, load]);

  if (!currentUser) return <NotSignedIn />;

  const activeOthers = data?.sessions.filter((s) => s.status === "ACTIVE" && !s.isCurrent) ?? [];
  const activeCount = data?.sessions.filter((s) => s.status === "ACTIVE").length ?? 0;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Request failed."); }
    finally { setBusy(false); }
  };

  const doRevokeOne = () => {
    const target = pendingRevoke;
    if (!target) return;
    void run(async () => {
      const res = await api<{ revoked: boolean; wasCurrent: boolean }>("/api/me/sessions/revoke", {
        method: "POST", body: JSON.stringify({ sessionId: target.id }),
      });
      setPendingRevoke(null);
      if (res.wasCurrent) {
        await signOut();
        return;
      }
      setNotice("Session revoked. That device can no longer access your account.");
      load();
      bumpRefresh();
    });
  };

  const doRevokeOthers = () => run(async () => {
    const res = await api<{ revokedCount: number }>("/api/me/sessions/revoke-others", { method: "POST" });
    setConfirmRevokeOthers(false);
    setNotice(`${res.revokedCount} other session(s) revoked. Only this session remains active.`);
    load();
    bumpRefresh();
  });

  const doSignOut = () => run(async () => {
    setConfirmSignOut(false);
    await signOut();
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-950">Security &amp; Sessions</h1>
          <p className="mt-1 text-sm text-slate-500">Every device signed in to your NEXUS-ID, and the authentication activity on your account.</p>
        </div>
        <Button variant="secondary" disabled={busy} onClick={() => setConfirmSignOut(true)}>Sign out</Button>
      </div>

      {notice ? <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}
      {error && data ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {error && !data ? <Card><ErrorState message={error} onRetry={load} /></Card> : null}
      {!data && !error ? <Card><LoadingState label="Loading your sessions..." /></Card> : null}

      {data ? (
        <>
          <Card>
            <CardHeader
              title="Your sessions"
              subtitle={`${activeCount} active session${activeCount === 1 ? "" : "s"}`}
              action={activeOthers.length > 0 ? (
                <Button variant="danger" disabled={busy} onClick={() => setConfirmRevokeOthers(true)}>Revoke all other sessions</Button>
              ) : undefined}
            />
            {data.sessions.length === 0 ? (
              <EmptyState title="No sessions found" detail="Sessions appear here after you sign in." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-navy-100 text-xs uppercase tracking-wide text-slate-500">
                      <th scope="col" className="px-5 py-3">Device</th>
                      <th scope="col" className="px-5 py-3">Auth method</th>
                      <th scope="col" className="px-5 py-3">Created</th>
                      <th scope="col" className="px-5 py-3">Status</th>
                      <th scope="col" className="px-5 py-3">Expires</th>
                      <th scope="col" className="px-5 py-3"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-navy-50">
                    {data.sessions.map((s) => (
                      <tr key={s.id}>
                        <td className="px-5 py-3">
                          <p className="font-medium text-navy-900">{s.device}</p>
                          <p className="max-w-xs truncate text-xs text-slate-400" title={s.userAgent}>{s.userAgent}</p>
                          {s.isCurrent ? <p className="mt-0.5 text-xs font-medium text-accent-700">This device/session</p> : null}
                        </td>
                        <td className="px-5 py-3">{humanize(s.authMethod)}</td>
                        <td className="px-5 py-3 text-slate-500">{fmtDate(s.createdAt)}</td>
                        <td className="px-5 py-3"><StatusBadge status={s.status} /></td>
                        <td className="px-5 py-3 text-slate-500">
                          {s.status === "ACTIVE" ? (
                            <>{fmtDate(s.expiresAt)}<span className="block text-xs">Expires {fmtCountdown(s.expiresAt, nowMs)}</span></>
                          ) : s.revokedAt ? `Revoked ${fmtDate(s.revokedAt)}` : fmtDate(s.expiresAt)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {!s.isCurrent && s.status === "ACTIVE" ? (
                            <Button variant="danger" disabled={busy} onClick={() => setPendingRevoke(s)} aria-label={`Revoke session on ${s.device}`}>Revoke</Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Recent authentication activity" subtitle="Sign-ins and session events on your account" />
            <CardBody>
              {activity.length === 0 ? (
                <p className="text-sm text-slate-500">No authentication activity recorded yet.</p>
              ) : (
                <ul className="divide-y divide-navy-50">
                  {activity.map((a) => (
                    <li key={a.id} className="py-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-medium text-navy-900">{humanize(a.eventType)}</p>
                        <StatusBadge status={a.status} />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">{a.detail}</p>
                      <p className="text-xs text-slate-400">{fmtDate(a.createdAt)} · by {a.actor}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </>
      ) : null}

      <ConfirmDialog
        open={!!pendingRevoke}
        title="Revoke this session?"
        body={`The session on "${pendingRevoke?.device ?? "this device"}" will be revoked on the server immediately and that device will be signed out of your account.`}
        confirmLabel="Revoke session"
        busy={busy}
        onConfirm={doRevokeOne}
        onCancel={() => setPendingRevoke(null)}
      />
      <ConfirmDialog
        open={confirmRevokeOthers}
        title="Revoke all other sessions?"
        body="Every other active session for your account will be revoked on the server. Only this session stays signed in."
        confirmLabel="Revoke all other sessions"
        busy={busy}
        onConfirm={() => void doRevokeOthers()}
        onCancel={() => setConfirmRevokeOthers(false)}
      />
      <ConfirmDialog
        open={confirmSignOut}
        title="Sign out?"
        body="Your current session will be revoked on the server immediately and the session cookie will be cleared."
        confirmLabel="Sign out"
        busy={busy}
        onConfirm={() => void doSignOut()}
        onCancel={() => setConfirmSignOut(false)}
      />
    </div>
  );
}
