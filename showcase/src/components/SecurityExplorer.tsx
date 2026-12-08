"use client";

import { useState } from "react";
import { securityControls } from "@/data/security";

export function SecurityExplorer() {
  const [selectedId, setSelectedId] = useState<string>(securityControls[0].id);
  const selected = securityControls.find((c) => c.id === selectedId) ?? securityControls[0];

  return (
    <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
      <div className="space-y-2" role="group" aria-label="Security controls">
        {securityControls.map((c) => {
          const active = c.id === selectedId;
          return (
            <button
              key={c.id}
              type="button"
              data-testid={`control-${c.id}`}
              aria-pressed={active}
              onClick={() => setSelectedId(c.id)}
              className={`w-full rounded-lg border p-3.5 text-left transition-colors ${
                active
                  ? "border-accent bg-ink-700"
                  : "border-line bg-ink-900 hover:bg-ink-850"
              }`}
            >
              <span className="block text-sm font-medium text-slate-100">{c.name}</span>
              <span className="mt-0.5 block font-mono text-[11px] uppercase tracking-wider text-slate-500">
                {c.category}
              </span>
            </button>
          );
        })}
      </div>

      <article
        className="h-fit rounded-lg border border-line bg-ink-900 p-6 lg:sticky lg:top-24"
        aria-live="polite"
        data-testid="control-inspector"
      >
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent">
          {selected.category}
        </p>
        <h2 className="mt-1 text-xl font-semibold text-slate-50">{selected.name}</h2>

        <h3 className="mt-5 font-mono text-[11px] uppercase tracking-wider text-slate-500">Purpose</h3>
        <p className="mt-1 text-[15px] leading-relaxed text-slate-300">{selected.purpose}</p>

        <h3 className="mt-5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
          How it works here
        </h3>
        <p className="mt-1 text-[15px] leading-relaxed text-slate-300">{selected.howItWorks}</p>

        <h3 className="mt-5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
          Evidence
        </h3>
        <p className="mt-1 rounded-md border border-line bg-ink-850 p-3 text-sm leading-relaxed text-slate-300">
          {selected.evidence}
        </p>
      </article>
    </div>
  );
}
