"use client";

import { useState } from "react";
import { CONSENT_PURPOSES, demoServices } from "@/data/demo-app";
import { useDemo } from "./DemoProvider";
import { DemoBadge } from "./AdminConsole";

const STATUS_STYLES: Record<string, string> = {
  DELIVERED: "border-mint/40 text-mint",
  DELIVERED_AFTER_RETRY: "border-mint/40 text-mint",
  FAILED: "border-rose/40 text-rose",
  DLQ: "border-amber/50 text-amber",
};

/** Consent Hub & Anti-Desync Center (demo representation). */
export function ConsentHub() {
  const { users, user, consents, toggleConsentFor, syncEvents, replayDlq, integrationMode } = useDemo();
  const [selectedId, setSelectedId] = useState(user.id);
  const selected = users.find((u) => u.id === selectedId) ?? user;
  const dlqCount = syncEvents.filter((e) => e.status === "DLQ").length;

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-line bg-ink-900 p-5" aria-label="Demo consent registry">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-100">Central consent registry</h3>
          <DemoBadge>Demo data</DemoBadge>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-sm text-slate-300" htmlFor="consent-user-picker">
            Registry subject:
          </label>
          <select
            id="consent-user-picker"
            value={selected.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-md border border-line bg-ink-950 px-2.5 py-1.5 text-sm text-slate-100"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>
        <div className="mt-4 space-y-3">
          {CONSENT_PURPOSES.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-ink-850 p-4"
            >
              <div className="max-w-xl">
                <p className="text-sm font-semibold text-slate-100">{p.label}</p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-slate-400">{p.blurb}</p>
              </div>
              <button
                type="button"
                onClick={() => toggleConsentFor(selected.id, p.id)}
                aria-pressed={consents[selected.id][p.id]}
                data-testid={`hub-toggle-${p.id}`}
                className={`rounded-md px-3.5 py-2 text-sm font-medium ${
                  consents[selected.id][p.id]
                    ? "bg-accent-dim text-white hover:bg-accent hover:text-ink-950"
                    : "border border-line text-slate-300 hover:bg-ink-800"
                }`}
              >
                {consents[selected.id][p.id] ? "Granted — revoke" : "Revoked — grant"}
              </button>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-slate-500">
          This registry is the single source of truth in the real system: tokens and client snapshots never
          override it. Change a consent here, then open any client module — the claims and decisions already
          reflect it.
        </p>
      </section>

      <section className="rounded-lg border border-line bg-ink-900 p-5" aria-label="Demo sync fan-out">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-100">Synchronization fan-out & dead-letter queue</h3>
          <DemoBadge>{`Vendor condition: ${integrationMode}`}</DemoBadge>
        </div>
        {syncEvents.length === 0 ? (
          <p className="mt-3 text-sm leading-relaxed text-slate-400" data-testid="sync-empty">
            No consent change yet in this demo session. Grant or revoke any consent above and the fan-out to
            the three services appears here, with delivery status per service. Set a failure condition in the
            Integration Simulator first to watch retries and the dead-letter queue react.
          </p>
        ) : (
          <>
            <ul className="mt-4 space-y-2" data-testid="sync-events">
              {syncEvents.map((e) => (
                <li
                  key={e.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-ink-850 px-4 py-2.5 text-sm"
                >
                  <span className="text-slate-200">
                    {demoServices.find((s) => s.id === e.service)?.name} — {e.summary}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-slate-500">attempts: {e.attempts}</span>
                    <span className={`inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${STATUS_STYLES[e.status]}`}>
                      {e.status.replaceAll("_", " ")}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {dlqCount > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="text-sm text-amber">
                  {dlqCount} event(s) in the dead-letter queue — visible, never silently dropped.
                </p>
                <button
                  type="button"
                  onClick={replayDlq}
                  data-testid="dlq-replay"
                  className="rounded-md border border-line px-3.5 py-1.5 text-sm text-slate-200 hover:bg-ink-800"
                >
                  Replay DLQ (DEMO)
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
