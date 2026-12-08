"use client";

import { useDemo } from "./DemoProvider";
import { DemoBadge } from "./AdminConsole";

/** Audit Log & Operations Dashboard (demo representation). */
export function AuditOps() {
  const { audit, syncEvents, integrationMode } = useDemo();

  const delivered = syncEvents.filter((e) => e.status === "DELIVERED" || e.status === "DELIVERED_AFTER_RETRY").length;
  const dlq = syncEvents.filter((e) => e.status === "DLQ").length;
  const syncRate = syncEvents.length === 0 ? "—" : `${Math.round((delivered / syncEvents.length) * 100)}%`;

  const ops = [
    { label: "Sync delivery rate (demo session)", value: syncRate },
    { label: "Events in DLQ", value: String(dlq) },
    { label: "Audit events recorded", value: String(audit.length) },
    { label: "Simulated vendor condition", value: integrationMode },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {ops.map((s) => (
          <div key={s.label} className="rounded-lg border border-line bg-ink-900 p-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{s.label}</p>
            <p className="mt-1 text-2xl font-semibold text-slate-50">{s.value}</p>
            <p className="mt-1 text-[11px] text-slate-500">Derived from the current demo session state.</p>
          </div>
        ))}
      </div>

      <section className="rounded-lg border border-line bg-ink-900 p-5" aria-label="Demo audit log">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-100">Audit log — demonstration records</h3>
          <DemoBadge>Scenario 6</DemoBadge>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm" data-testid="audit-table">
            <thead>
              <tr className="border-b border-line font-mono text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">Seq</th>
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Actor</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Detail</th>
                <th className="py-2">Synthetic hash</th>
              </tr>
            </thead>
            <tbody>
              {audit.map((e) => (
                <tr key={e.seq} className="border-b border-line/50 text-slate-300">
                  <td className="py-2 pr-3 font-mono text-xs">{e.seq}</td>
                  <td className="py-2 pr-3 font-mono text-xs">{e.time}</td>
                  <td className="py-2 pr-3">{e.actor}</td>
                  <td className="py-2 pr-3 font-mono text-xs text-accent">{e.action}</td>
                  <td className="py-2 pr-3 text-[13px]">{e.detail}</td>
                  <td className="py-2 font-mono text-[11px] text-slate-500">{e.hash.slice(0, 16)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-slate-500">
          Every action in this demo — consent changes, tier-affecting relationship changes, demo sign-ins,
          simulator runs — appends a record here in sequence, mirroring the real system&apos;s hash-chained
          audit log. Hashes on this page are synthetic display values, not the real chain.
        </p>
      </section>
    </div>
  );
}
