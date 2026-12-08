"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";

interface IntegrityData {
  valid: boolean;
  auditChain: { valid: boolean; checked: number; reason: string | null };
  consentChain: { valid: boolean; checked: number; reason: string | null };
  verifiedAt: string;
}

interface LogRow {
  id: string; eventType: string; userId: string | null; userDisplayName: string | null;
  actor: string; status: string; detail: string; createdAt: string;
}

export default function AuditPage() {
  const [logs, setLogs] = useState<LogRow[] | null>(null);
  const [eventTypes, setEventTypes] = useState<string[]>([]);
  const [users, setUsers] = useState<{ id: string; displayName: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState("");
  const [userId, setUserId] = useState("");
  const [status, setStatus] = useState("");
  const [date, setDate] = useState("");
  const [q, setQ] = useState("");
  const [integrity, setIntegrity] = useState<IntegrityData | null>(null);
  const [integrityBusy, setIntegrityBusy] = useState(false);

  const load = useCallback(() => {
    setError(null);
    const qs = new URLSearchParams();
    if (type) qs.set("type", type);
    if (userId) qs.set("userId", userId);
    if (status) qs.set("status", status);
    if (date) qs.set("date", date);
    if (q) qs.set("q", q);
    api<{ logs: LogRow[]; eventTypes: string[] }>(`/api/audit?${qs.toString()}`)
      .then((r) => { setLogs(r.logs); setEventTypes(r.eventTypes); })
      .catch((e: Error) => setError(e.message));
  }, [type, userId, status, date, q]);

  const verifyIntegrity = useCallback(() => {
    setIntegrityBusy(true);
    api<IntegrityData>("/api/audit/integrity")
      .then((r) => { setIntegrity(r); load(); })
      .catch(() => setIntegrity(null))
      .finally(() => setIntegrityBusy(false));
  }, [load]);

  useEffect(() => { verifyIntegrity(); }, [verifyIntegrity]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api<{ users: { id: string; displayName: string }[] }>("/api/accounts").then((r) => setUsers(r.users)).catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">Audit Logs</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Authentication, account, consent, session, synchronization, DLQ, and administrative events.
          Log details never contain OTP codes, tokens, or raw personal data. Requires an ADMIN session.
        </p>
      </div>

      <Card>
        <CardHeader
          title="Log integrity (hash chain)"
          subtitle="Every audit and consent-history row commits to its content and the previous row's hash (V2, F-06). Any post-hoc edit or deletion breaks the chain."
          action={<Button variant="secondary" onClick={verifyIntegrity} disabled={integrityBusy}>{integrityBusy ? "Verifying…" : "Verify integrity"}</Button>}
        />
        <CardBody>
          {integrity ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {integrity.valid ? <Badge tone="green">CHAIN INTACT</Badge> : <Badge tone="red">CHAIN BROKEN</Badge>}
              <span className="text-slate-600">
                Audit log: {integrity.auditChain.checked} rows checked{integrity.auditChain.valid ? "" : ` — ${integrity.auditChain.reason}`}.
                Consent history: {integrity.consentChain.checked} rows checked{integrity.consentChain.valid ? "" : ` — ${integrity.consentChain.reason}`}.
              </span>
              <span className="text-xs text-slate-400">Last verified {fmtDate(integrity.verifiedAt)}</span>
            </div>
          ) : (
            <p className="text-sm text-slate-500">{integrityBusy ? "Verifying hash chain…" : "Integrity status unavailable (an ADMIN session is required)."}</p>
          )}
        </CardBody>
      </Card>

      <Card>
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2 xl:grid-cols-5">
          <div>
            <Label htmlFor="f-type">Event type</Label>
            <Select id="f-type" value={type} onChange={(e) => setType(e.target.value)} className="w-full">
              <option value="">All types</option>
              {eventTypes.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="f-user">User</Label>
            <Select id="f-user" value={userId} onChange={(e) => setUserId(e.target.value)} className="w-full">
              <option value="">All users</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="f-status">Status</Label>
            <Select id="f-status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-full">
              <option value="">All statuses</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="FAILURE">FAILURE</option>
              <option value="INFO">INFO</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="f-date">Date</Label>
            <Input id="f-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="f-q">Search</Label>
            <Input id="f-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Detail or event text…" />
          </div>
          <div className="flex items-end">
            <Button variant="secondary" onClick={() => { setType(""); setUserId(""); setStatus(""); setDate(""); setQ(""); }}>Clear filters</Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Events" subtitle={logs ? `${logs.length} record(s) match the current filters` : "Loading"} />
        {!logs && !error ? <LoadingState label="Loading audit logs..." /> : null}
        {error ? <ErrorState message={error} onRetry={load} /> : null}
        {logs && logs.length === 0 ? <EmptyState title="No audit events match" detail="Adjust the filters or use the demo to generate activity." /> : null}
        {logs && logs.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-navy-100 text-xs uppercase tracking-wide text-slate-500">
                  <th scope="col" className="px-5 py-3">When</th>
                  <th scope="col" className="px-5 py-3">Event type</th>
                  <th scope="col" className="px-5 py-3">User</th>
                  <th scope="col" className="px-5 py-3">Actor</th>
                  <th scope="col" className="px-5 py-3">Status</th>
                  <th scope="col" className="px-5 py-3">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-50">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-navy-50/60">
                    <td className="whitespace-nowrap px-5 py-2.5 text-slate-500">{fmtDate(l.createdAt)}</td>
                    <td className="px-5 py-2.5 font-medium text-navy-900">{l.eventType.replace(/_/g, " ")}</td>
                    <td className="px-5 py-2.5">{l.userDisplayName ?? <span className="text-slate-400">System / anonymous</span>}</td>
                    <td className="px-5 py-2.5">{l.actor}</td>
                    <td className="px-5 py-2.5"><StatusBadge status={l.status} /></td>
                    <td className="px-5 py-2.5 text-slate-600">{l.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
