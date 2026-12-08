"use client";

import { CONSENT_PURPOSES, TIER_LABELS, deriveTier } from "@/data/demo-app";
import { useDemo } from "./DemoProvider";

export function DemoBadge({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center rounded-full border border-amber/50 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-amber">
      {children}
    </span>
  );
}

/** Module 1 — Admin Console (demo representation of the real console). */
export function AdminConsole() {
  const { users, consents, audit, setUserId } = useDemo();

  const tierCounts = [0, 1, 2].map((t) => users.filter((u) => deriveTier(u) === t).length);
  const activeConsents = users.reduce(
    (n, u) => n + CONSENT_PURPOSES.filter((p) => consents[u.id][p.id]).length,
    0,
  );
  const stats = [
    { label: "Demo accounts", value: String(users.length) },
    { label: "Tier 0 / 1 / 2", value: tierCounts.join(" / ") },
    { label: "Active demo consents", value: String(activeConsents) },
    { label: "Audit events (demo)", value: String(audit.length) },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-lg border border-line bg-ink-900 p-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{s.label}</p>
            <p className="mt-1 text-2xl font-semibold text-slate-50">{s.value}</p>
            <p className="mt-1 text-[11px] text-slate-500">Derived from the demo dataset, never hardcoded.</p>
          </div>
        ))}
      </div>

      <section aria-label="Demo accounts" className="rounded-lg border border-line bg-ink-900 p-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-100">Accounts & derived tiers</h3>
          <DemoBadge>Demo data</DemoBadge>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-line font-mono text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">Account</th>
                <th className="py-2 pr-3">Identity</th>
                <th className="py-2 pr-3">CBN relationship</th>
                <th className="py-2 pr-3">Derived tier</th>
                <th className="py-2">Inspect</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-line/50 text-slate-300">
                  <td className="py-2.5 pr-3">
                    <span className="block font-medium text-slate-100">{u.name}</span>
                    <span className="block font-mono text-[11px] text-slate-500">{u.emailMasked}</span>
                  </td>
                  <td className="py-2.5 pr-3">{u.identity}</td>
                  <td className="py-2.5 pr-3">{u.cbn}</td>
                  <td className="py-2.5 pr-3">{TIER_LABELS[deriveTier(u)]}</td>
                  <td className="py-2.5">
                    <button
                      type="button"
                      onClick={() => setUserId(u.id)}
                      className="rounded-md border border-line px-2.5 py-1 text-xs text-slate-200 hover:bg-ink-800"
                    >
                      View in portal
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-slate-500">
          Tiers are computed from identity status and the verified CBN relationship — the suspended
          relationship (Rani) derives Tier 1, not Tier 2, in every module at once. This mirrors the real
          console; the dataset here is demonstration-only.
        </p>
      </section>

      <section aria-label="Demo audit log" className="rounded-lg border border-line bg-ink-900 p-5">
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
          Actions you take in this demo (consent changes, demo sign-ins) append new records here, the same
          way the real system hash-chains its audit log. Hashes on this page are synthetic display values,
          not the real chain.
        </p>
      </section>
    </div>
  );
}
