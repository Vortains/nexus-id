"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface ConsentItem {
  purpose: string; title: string; description: string; essential: boolean;
  status: string; version: number; updatedAt: string | null;
  history: HistoryRow[];
}
interface HistoryRow { id: string; purpose: string; fromStatus: string; toStatus: string; version: number; actor: string; createdAt: string }
interface ConsentData {
  userId: string;
  consents: ConsentItem[];
  history: HistoryRow[];
  sessionClaims: { stale: boolean; snapshot: Record<string, string>; central: Record<string, string> } | null;
}
interface AccountRow { id: string; displayName: string; tier: number }

export default function ConsentPage() {
  const { currentUser, bumpRefresh } = useDemo();
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [userId, setUserId] = useState<string>("");
  const [data, setData] = useState<ConsentData | null>(null);
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const userTouchedRef = useRef(false);

  // Default to the signed-in session user once the demo context has restored
  // it (that restore lands after first render, so this effect re-runs when
  // currentUser arrives). A manual selection in the dropdown is never
  // overridden. V2: the account list is ADMIN-only — a non-admin owner gets
  // a 403 there and falls back to managing ONLY their own consent, which is
  // exactly what the server-side ownership check allows.
  useEffect(() => {
    api<{ users: AccountRow[] }>("/api/accounts")
      .then((r) => {
        const registered = r.users.filter((u) => u.tier >= 1);
        setAccounts(registered);
        setUserId((prev) => {
          if (userTouchedRef.current && prev) return prev;
          const preferred = currentUser?.id && registered.some((u) => u.id === currentUser.id) ? currentUser.id : "";
          return preferred || prev || registered[0]?.id || "";
        });
      })
      .catch(() => {
        if (currentUser) {
          const own: AccountRow[] = [{ id: currentUser.id, displayName: currentUser.displayName, tier: currentUser.tier }];
          setAccounts(own);
          setUserId((prev) => (userTouchedRef.current && prev ? prev : currentUser.id));
        }
      });
  }, [currentUser]);

  const loadSeqRef = useRef(0);
  const load = useCallback(() => {
    if (!userId) return;
    // Sequence guard: when loads for different users race (e.g. the session
    // user default lands while the account list is still loading), a slower
    // earlier response must never overwrite the current user's records.
    const seq = ++loadSeqRef.current;
    setError(null);
    // Never render (or save against) the previously selected user's records
    // while the newly selected user's records are in flight.
    setData(null);
    setDraft({});
    api<ConsentData>(`/api/consent?userId=${userId}`)
      .then((r) => {
        if (loadSeqRef.current !== seq) return; // stale response for another user
        setData(r);
        setDraft(Object.fromEntries(r.consents.map((c) => [c.purpose, c.status === "GRANTED"])));
      })
      .catch((e: Error) => { if (loadSeqRef.current === seq) setError(e.message); });
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<string>) => {
    setBusy(true); setError(null); setNotice(null);
    try { setNotice(await fn()); load(); bumpRefresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Request failed."); }
    finally { setBusy(false); }
  };

  const saveChanges = () => act(async () => {
    const changed: string[] = [];
    for (const c of data?.consents ?? []) {
      const want = draft[c.purpose] ?? false;
      if (want !== (c.status === "GRANTED")) {
        const res = await api<{ eventsCreated: number }>(want ? "/api/consent" : "/api/consent/revoke", {
          method: "POST",
          body: JSON.stringify(want ? { userId, purpose: c.purpose, granted: true } : { userId, purpose: c.purpose }),
        });
        changed.push(`${c.title} (${res.eventsCreated} sync event(s))`);
      }
    }
    return changed.length ? `Saved. Updated: ${changed.join(", ")}. Synchronization events were emitted to downstream services.` : "No changes to save.";
  });

  const [pendingRevoke, setPendingRevoke] = useState<{ purpose: string; title: string } | null>(null);

  const revokePurpose = (purpose: string, title: string) => act(async () => {
    const res = await api<{ eventsCreated: number; processed: { targetService: string; outcome: string }[] }>("/api/consent/revoke", {
      method: "POST", body: JSON.stringify({ userId, purpose, processImmediately: true }),
    });
    const processed = res.processed.map((p) => `${p.targetService}: ${p.outcome}`).join(", ");
    return `${title} revoked in the central registry. ${res.eventsCreated} sync event(s) created${processed ? `; processed: ${processed}` : ""}. Existing session claims are now stale until revalidated.`;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">Granular Consent Hub</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          One central registry is the source of truth for consent. Session and token claims are snapshots only.
          Essential account functionality is clearly separated from optional marketing consent.
        </p>
      </div>

      <Card>
        <CardBody className="flex flex-wrap items-end gap-4">
          <div className="min-w-64 flex-1">
            <label htmlFor="consent-user" className="mb-1.5 block text-sm font-medium text-navy-900">Manage consent for</label>
            <Select id="consent-user" value={userId} onChange={(e) => { userTouchedRef.current = true; setUserId(e.target.value); }} className="w-full" aria-label="Select user">
              {accounts.map((u) => (
                <option key={u.id} value={u.id}>{u.displayName} (Tier {u.tier})</option>
              ))}
            </Select>
          </div>
          {data?.sessionClaims ? (
            <div className="flex items-center gap-2 pb-1">
              <span className="text-xs text-slate-500">Active session claims:</span>
              {data.sessionClaims.stale ? <Badge tone="amber">STALE — revalidate in Authentication</Badge> : <Badge tone="green">IN SYNC</Badge>}
            </div>
          ) : null}
        </CardBody>
      </Card>

      {error ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {notice ? <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}

      {!data && !error ? <Card><LoadingState label="Loading consent records..." /></Card> : null}
      {error && !data ? <Card><ErrorState message={error} onRetry={load} /></Card> : null}

      {data ? (
        <>
          <div className="grid gap-6 lg:grid-cols-3">
            {data.consents.map((c) => (
              <Card key={c.purpose}>
                <CardHeader
                  title={c.title}
                  subtitle={c.essential ? "Essential account functionality" : "Optional"}
                  action={c.essential ? <Badge tone="navy">ESSENTIAL</Badge> : <Badge tone="blue">OPTIONAL</Badge>}
                />
                <CardBody className="space-y-4">
                  <p className="text-sm text-slate-600">{c.description}</p>
                  <div className="flex items-center justify-between">
                    <StatusBadge status={c.status} />
                    <span className="text-xs text-slate-400">v{c.version} · {fmtDate(c.updatedAt)}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-navy-50 pt-3">
                    <span className="text-sm font-medium text-navy-900" id={`label-${c.purpose}`}>{draft[c.purpose] ? "Granted" : "Not granted"}</span>
                    <Switch
                      id={`switch-${c.purpose}`}
                      label={`${c.title} consent`}
                      checked={draft[c.purpose] ?? false}
                      onCheckedChange={(next) => { userTouchedRef.current = true; setDraft((d) => ({ ...d, [c.purpose]: next })); }}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button variant="danger" disabled={busy || c.status !== "GRANTED"} onClick={() => setPendingRevoke({ purpose: c.purpose, title: c.title })}>
                      Revoke
                    </Button>
                    <Button variant="ghost" disabled={c.history.length === 0} onClick={() => setShowHistory((v) => !v)}>
                      View Consent History
                    </Button>
                  </div>
                  {c.history.length > 0 ? (
                    <ul className="space-y-1 border-t border-navy-50 pt-3 text-xs text-slate-500">
                      {c.history.slice(0, 3).map((h) => (
                        <li key={h.id}>{h.fromStatus} → {h.toStatus} · v{h.version} · by {h.actor} · {fmtDate(h.createdAt)}</li>
                      ))}
                    </ul>
                  ) : <p className="border-t border-navy-50 pt-3 text-xs text-slate-400">No history yet for this purpose.</p>}
                </CardBody>
              </Card>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={saveChanges} disabled={busy} data-testid="consent-save">Save Changes</Button>
            <Button variant="secondary" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
              {showHistory ? "Hide full history" : "View Consent History"}
            </Button>
            <p className="text-xs text-slate-500">Saving writes the central record, appends immutable history, and emits a synchronization event. Revoke runs as an explicit backend operation and processes downstream immediately in this demo.</p>
          </div>

          {showHistory ? (
            <Card>
              <CardHeader title="Consent history" subtitle="Immutable records. History rows are never edited or deleted." />
              {data.history.length === 0 ? <EmptyState title="No consent history" /> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-navy-100 text-xs uppercase tracking-wide text-slate-500">
                        <th scope="col" className="px-5 py-3">Purpose</th>
                        <th scope="col" className="px-5 py-3">Change</th>
                        <th scope="col" className="px-5 py-3">Version</th>
                        <th scope="col" className="px-5 py-3">Actor</th>
                        <th scope="col" className="px-5 py-3">When</th>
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
            </Card>
          ) : null}

          <ConfirmDialog
            open={!!pendingRevoke}
            title={`Revoke ${pendingRevoke?.title ?? "consent"}?`}
            body="The central consent record becomes REVOKED immediately, an immutable history row is appended, and sync events notify downstream services. Existing session claims go stale until revalidated. This is the enforcement point — not the browser."
            confirmLabel="Revoke consent"
            busy={busy}
            onConfirm={() => { const p = pendingRevoke; setPendingRevoke(null); if (p) void revokePurpose(p.purpose, p.title); }}
            onCancel={() => setPendingRevoke(null)}
          />

          <Card>
            <CardHeader title="Demonstration scenario: revoke marketing consent" subtitle="The exact flow the evaluation panel can walk through" />
            <CardBody>
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-600">
                <li>Enable Marketing Communication above and Save Changes. A session claims snapshot holds GRANTED.</li>
                <li>Click Revoke on Marketing Communication. The central record becomes REVOKED.</li>
                <li>Sync events are created and processed; downstream marketing services receive the new status (see Synchronization).</li>
                <li>The session badge above turns STALE. Revalidate it in the Authentication portal to refresh claims.</li>
              </ol>
            </CardBody>
          </Card>
        </>
      ) : null}
    </div>
  );
}
