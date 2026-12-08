"use client";

import { useMemo, useState } from "react";
import {
  archComponents,
  archFlows,
  flowsFor,
  neighborsOf,
  type ArchComponent,
} from "@/data/architecture";
import { KindBadge } from "@/components/ui";

const layers: { id: ArchComponent["layer"]; label: string }[] = [
  { id: "clients", label: "Relying parties — independent OIDC clients" },
  { id: "federation", label: "Federation" },
  { id: "core", label: "NEXUS-ID authority" },
  { id: "data", label: "Data" },
];

export function ArchitectureExplorer() {
  const [selectedId, setSelectedId] = useState<string>("nexus-core");
  const selected = archComponents.find((c) => c.id === selectedId) ?? archComponents[0];
  const neighbors = useMemo(() => new Set(neighborsOf(selectedId)), [selectedId]);
  const flows = useMemo(() => flowsFor(selectedId), [selectedId]);

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
      {/* Diagram */}
      <div className="space-y-4" role="group" aria-label="Architecture components">
        {layers.map((layer) => (
          <div key={layer.id}>
            <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-500">
              {layer.label}
            </p>
            <div
              className={`grid gap-3 ${
                layer.id === "clients"
                  ? "sm:grid-cols-3"
                  : layer.id === "core"
                    ? "sm:grid-cols-2"
                    : "grid-cols-1"
              }`}
            >
              {archComponents
                .filter((c) => c.layer === layer.id)
                .map((c) => {
                  const isSelected = c.id === selectedId;
                  const isNeighbor = neighbors.has(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-testid={`arch-node-${c.id}`}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedId(c.id)}
                      className={`rounded-lg border p-4 text-left transition-all ${
                        isSelected
                          ? "border-accent bg-ink-700 shadow-[0_0_0_1px_#38bdf8]"
                          : isNeighbor
                            ? "border-accent/50 bg-ink-850"
                            : "border-line bg-ink-900 opacity-70 hover:opacity-100"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-100">{c.short}</span>
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            c.kind === "verified" ? "bg-mint" : "bg-amber"
                          }`}
                          title={c.kind === "verified" ? "Implemented & verified" : "Simulated transport"}
                        />
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-slate-400">
                        {c.kind === "verified" ? "Implemented · verified" : "Simulated transport · labeled"}
                      </span>
                    </button>
                  );
                })}
            </div>
            {layer.id !== "data" ? (
              <div className="flex justify-center py-1 text-slate-600" aria-hidden>
                ↕
              </div>
            ) : null}
          </div>
        ))}
        <p className="text-xs leading-relaxed text-slate-500">
          Select any component to inspect it. The selected component is outlined;
          components it exchanges data with stay lit, the rest dim. Green dot =
          implemented and verified; amber dot = simulated transport, labeled as
          such in the product itself.
        </p>
      </div>

      {/* Inspector */}
      <aside
        className="h-fit rounded-lg border border-line bg-ink-900 p-5 xl:sticky xl:top-24"
        aria-live="polite"
        data-testid="arch-inspector"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-slate-50">{selected.name}</h2>
          <KindBadge kind={selected.kind} />
        </div>

        <h3 className="mt-5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
          Responsibility
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-slate-300">{selected.responsibility}</p>

        <h3 className="mt-5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
          Trust boundary
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-slate-300">{selected.boundary}</p>

        <h3 className="mt-5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
          Key facts
        </h3>
        <ul className="mt-1 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-400">
          {selected.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>

        <h3 className="mt-5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
          Data flows ({flows.length})
        </h3>
        <div className="mt-2 space-y-3">
          {flows.map((f) => {
            const outbound = f.from === selectedId;
            const other = archComponents.find((c) => c.id === (outbound ? f.to : f.from));
            return (
              <div key={f.id} className="rounded-md border border-line bg-ink-850 p-3">
                <p className="text-[13px] font-medium text-slate-200">
                  {outbound ? "→" : "←"} {other?.short} · {f.label}
                  {f.kind === "simulated" ? (
                    <span className="ml-2 font-mono text-[10px] text-amber">SIMULATED</span>
                  ) : null}
                </p>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-400">{f.description}</p>
              </div>
            );
          })}
          {flows.length === 0 ? (
            <p className="text-sm text-slate-500">No direct flows modeled for this component.</p>
          ) : null}
        </div>

        <p className="mt-5 border-t border-line pt-3 text-xs leading-relaxed text-slate-500">
          Why centralization prevents duplicated membership decisions: the
          flows above show every client reading identity and entitlements from
          the same authority. No flow carries a membership copy into a client —
          there is nothing at the edges to drift.
        </p>
        <p className="mt-2 font-mono text-[11px] text-slate-600">
          Model: {archComponents.length} components · {archFlows.length} flows · source:
          docs/architecture.md; competition/final-evidence-package.md §3
        </p>
      </aside>
    </div>
  );
}
