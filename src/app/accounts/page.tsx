"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DemoSignInButton } from "@/components/demo-switcher";

interface AccountRow {
  id: string; displayName: string; phone: string | null; email: string | null;
  identityStatus: string; tier: number; role: string;
  cbnCustomer: { status: string; verifiedByServer: boolean; externalRef: string | null } | null;
  consentSummary: Record<string, string>;
  entitlements: { code: string; label: string; service: string; grantedBy: string }[];
  createdAt: string; lastActivityAt: string;
  activeSession: { id: string; authMethod: string } | null;
}

interface DetailData {
  user: AccountRow;
  sessions: { id: string; status: string; authMethod: string; createdAt: string }[];
  sessionStale: boolean;
}

export default function AccountsPage() {
  const { setCurrentUser, refreshSession } = useDemo();
  const [users, setUsers] = useState<AccountRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailData | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cbnId, setCbnId] = useState("CBN-88001236");
  const [eligibility, setEligibility] = useState("SUSPENDED");
  const [query, setQuery] = useState("");
  const [tierFilter, setTierFilter] = useState("");
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api<{ users: AccountRow[] }>("/api/accounts").then((r) => setUsers(r.users)).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  const loadDetail = useCallback(() => {
    if (!selectedId) { setDetail(null); return; }
    api<DetailData>(`/api/accounts/${selectedId}`).then(setDetail).catch(() => setDetail(null));
  }, [selectedId]);
  useEffect(() => { loadDetail(); }, [loadDetail]);

  const act = async (fn: () => Promise<string>) => {
    setBusy(true); setError(null); setNotice(null);
    try { setNotice(await fn()); load(); loadDetail(); }
    catch (e) { setError(e instanceof Error ? e.message : "Action failed."); }
    finally { setBusy(false); }
  };

  // V2: no role header is sent — the server authorizes from the session.
  const adminPost = (path: string, body?: unknown) =>
    api(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });

  const visibleUsers = (users ?? []).filter((u) => {
    if (tierFilter !== "" && u.tier !== Number(tierFilter)) return false;
    if (query) {
      const q = query.toLowerCase();
      const hay = `${u.displayName} ${u.phone ?? ""} ${u.email ?? ""} ${u.id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">Account &amp; Tiers</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Tier is derived, never assigned by the client. Identity status, customer relationship, and service
          entitlements are separate concepts — Tier 2 exists only when a server-verified CBN relationship is ACTIVE.
          Phone numbers and emails are masked by the server. This console requires an ADMIN session (V2);
          sign in with an ADMIN account in Authentication.
        </p>
      </div>

      {notice ? <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}
      {error ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}

      <div className="grid gap-4 md:grid-cols-3">
        {[
          { tier: "Tier 0 — Guest", text: "Anonymous access, pseudonymous device identifier, basic service access." },
          { tier: "Tier 1 — Public Account", text: "Verified WhatsApp or email identity. Watchlist, game UID, transaction history, loyalty." },
          { tier: "Tier 2 — CBN Fiber Customer", text: "Verified CBN ID plus active subscription. Cross-platform SSO, DramaHits VIP, PasarGames exclusives, Speed Boost +50 Mbps." },
        ].map((t) => (
          <Card key={t.tier}>
            <CardBody>
              <p className="text-sm font-semibold text-navy-900">{t.tier}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">{t.text}</p>
            </CardBody>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="User management" subtitle="Select a user to view details, verify identity, link a CBN account, change eligibility, or revoke sessions" />
        <div className="flex flex-wrap items-end gap-3 border-b border-navy-50 px-5 py-3">
          <div className="min-w-56 flex-1">
            <Label htmlFor="account-search">Search accounts</Label>
            <Input id="account-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, phone, email, or user id…" />
          </div>
          <div>
            <Label htmlFor="account-tier">Tier</Label>
            <Select id="account-tier" value={tierFilter} onChange={(e) => setTierFilter(e.target.value)}>
              <option value="">All tiers</option>
              <option value="0">Tier 0</option>
              <option value="1">Tier 1</option>
              <option value="2">Tier 2</option>
            </Select>
          </div>
          {users ? <p className="pb-2 text-xs text-slate-500">{visibleUsers.length} of {users.length} accounts</p> : null}
        </div>
        {!users && !error ? <SkeletonRows rows={6} /> : null}
        {error && !users ? <ErrorState message={error} onRetry={load} /> : null}
        {users && users.length === 0 ? <EmptyState title="No accounts" detail="Register a guest or WhatsApp account to populate this table." /> : null}
        {users && users.length > 0 && visibleUsers.length === 0 ? <EmptyState title="No accounts match the filters" detail="Clear the search or tier filter to see all accounts." /> : null}
        {users && visibleUsers.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead>
                <tr className="border-b border-navy-100 text-xs uppercase tracking-wide text-slate-500">
                  <th scope="col" className="px-5 py-3">User ID</th>
                  <th scope="col" className="px-5 py-3">Display name</th>
                  <th scope="col" className="px-5 py-3">Phone (masked)</th>
                  <th scope="col" className="px-5 py-3">Email (masked)</th>
                  <th scope="col" className="px-5 py-3">Identity</th>
                  <th scope="col" className="px-5 py-3">Tier</th>
                  <th scope="col" className="px-5 py-3">CBN customer</th>
                  <th scope="col" className="px-5 py-3">Consent</th>
                  <th scope="col" className="px-5 py-3">Created</th>
                  <th scope="col" className="px-5 py-3">Last activity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-50">
                {visibleUsers.map((u) => (
                  <tr
                    key={u.id}
                    onClick={() => setSelectedId(u.id)}
                    aria-selected={selectedId === u.id}
                    className={`cursor-pointer hover:bg-navy-50/60 ${selectedId === u.id ? "bg-accent-50" : ""}`}
                  >
                    <td className="px-5 py-3 font-mono text-xs">{u.id.slice(0, 10)}…</td>
                    <td className="px-5 py-3 font-medium text-navy-900">{u.displayName}</td>
                    <td className="px-5 py-3">{u.phone ?? "—"}</td>
                    <td className="px-5 py-3">{u.email ?? "—"}</td>
                    <td className="px-5 py-3"><StatusBadge status={u.identityStatus} /></td>
                    <td className="px-5 py-3"><Badge tone="navy">Tier {u.tier}</Badge></td>
                    <td className="px-5 py-3">{u.cbnCustomer ? <span className="flex items-center gap-1.5"><StatusBadge status={u.cbnCustomer.status} />{u.cbnCustomer.verifiedByServer ? <span className="text-[11px] text-emerald-700">server-verified</span> : null}</span> : <span className="text-slate-400">None</span>}</td>
                    <td className="px-5 py-3 text-xs">{Object.entries(u.consentSummary).map(([p, s]) => `${p.split("_")[0]}: ${s}`).join(" · ") || "—"}</td>
                    <td className="px-5 py-3 text-slate-500">{fmtDate(u.createdAt)}</td>
                    <td className="px-5 py-3 text-slate-500">{fmtDate(u.lastActivityAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>

      {detail ? (
        <Card>
          <CardHeader
            title={`User details — ${detail.user.displayName}`}
            subtitle={`Derived tier: Tier ${detail.user.tier}. Session claims ${detail.sessionStale ? "are STALE against central consent" : "in sync"}.`}
            action={<DemoSignInButton
              userId={detail.user.id}
              wrap={act}
              onSignedIn={(user) => {
                setCurrentUser({ id: user.id, displayName: user.displayName, tier: user.tier, identityStatus: user.identityStatus, role: user.role });
                refreshSession();
                return `Signed in as ${user.displayName} via the demo switcher (real server session issued).`;
              }}
            />}
          />
          <CardBody className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-sm font-semibold text-navy-900">Entitlements inspector</h3>
                {detail.user.entitlements.length === 0 ? <p className="text-sm text-slate-500">No entitlements.</p> : (
                  <ul className="divide-y divide-navy-50 rounded-lg border border-navy-100">
                    {detail.user.entitlements.map((e) => (
                      <li key={e.code} className="flex items-center justify-between px-3.5 py-2.5">
                        <div>
                          <p className="text-sm font-medium text-navy-900">{e.label}</p>
                          <p className="font-mono text-[11px] text-slate-400">{e.code}</p>
                        </div>
                        <div className="text-right">
                          <Badge tone="blue">{e.service}</Badge>
                          <p className="mt-1 text-[11px] text-slate-400">via {e.grantedBy.replace(/_/g, " ")}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <h3 className="mb-2 mt-5 text-sm font-semibold text-navy-900">Sessions</h3>
                {detail.sessions.length === 0 ? <p className="text-sm text-slate-500">No sessions.</p> : (
                  <ul className="space-y-1 text-sm text-slate-600">
                    {detail.sessions.map((s) => (
                      <li key={s.id} className="flex items-center justify-between">
                        <span>{s.authMethod} · {fmtDate(s.createdAt)}</span>
                        <StatusBadge status={s.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="space-y-5">
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-navy-900">Administrative actions (demo, policy-gated)</h3>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" disabled={busy} onClick={() => act(async () => { await adminPost(`/api/accounts/${detail.user.id}/verify-identity`); return "Identity verified (simulation)."; })}>
                      Verify identity
                    </Button>
                    <Button variant="danger" disabled={busy} onClick={() => setConfirmRevoke(true)}>
                      Revoke session
                    </Button>
                  </div>
                </div>
                <div>
                  <Label htmlFor="link-cbn">Link CBN account (server-side subscription check)</Label>
                  <div className="flex gap-2">
                    <Input id="link-cbn" value={cbnId} onChange={(e) => setCbnId(e.target.value)} placeholder="CBN-88001236" />
                    <Button disabled={busy} onClick={() => act(async () => {
                      const r = await adminPost(`/api/accounts/${detail.user.id}/link-cbn`, { cbnId }) as { verification: { active: boolean; reason: string }; tier: number };
                      return `Server-side CBN check: ${r.verification.reason} Derived tier is now Tier ${r.tier}.`;
                    })}>Link CBN account</Button>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">
                    Simulated CBN core rule: ids <span className="font-mono">CBN-</span> plus 8 digits with an even final digit have an active subscription.
                    Try an odd final digit to see verification fail — the account then stays Tier 1 and the relationship stays PENDING VERIFICATION.
                    The frontend never declares verification itself.
                  </p>
                </div>
                <div>
                  <Label htmlFor="eligibility">Change eligibility (admin demo action)</Label>
                  <div className="flex gap-2">
                    <Select id="eligibility" value={eligibility} onChange={(e) => setEligibility(e.target.value)}>
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="SUSPENDED">SUSPENDED</option>
                      <option value="TERMINATED">TERMINATED</option>
                    </Select>
                    <Button variant="secondary" disabled={busy || !detail.user.cbnCustomer} onClick={() => act(async () => { await adminPost(`/api/accounts/${detail.user.id}/eligibility`, { status: eligibility }); return `Eligibility changed to ${eligibility}. Entitlements were recomputed from the relationship state.`; })}>
                      Apply eligibility
                    </Button>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">Suspending or terminating a CBN relationship removes Tier 2 entitlements automatically, because tier is derived from relationship state.</p>
                </div>
              </div>
            </div>
          </CardBody>
        </Card>
      ) : (
        <Card><EmptyState title="No user selected" detail="Click a row in the table to inspect details, entitlements, and administrative actions." /></Card>
      )}

      <ConfirmDialog
        open={confirmRevoke && !!detail}
        title={`Revoke sessions for ${detail?.user.displayName ?? "this user"}?`}
        body="All active sessions for this account will be revoked on the server immediately, and downstream services will be notified via sync events. This cannot be undone — the user must sign in again."
        confirmLabel="Revoke sessions"
        busy={busy}
        onConfirm={() => { setConfirmRevoke(false); if (detail) void act(async () => { const r = await adminPost(`/api/accounts/${detail.user.id}/revoke-session`) as { revoked: number }; return `${r.revoked} active session(s) revoked.`; }); }}
        onCancel={() => setConfirmRevoke(false)}
      />
    </div>
  );
}
