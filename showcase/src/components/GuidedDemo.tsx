"use client";

import Link from "next/link";
import { useState } from "react";
import { demoSteps } from "@/data/demo";
import {
  APP_BASE,
  DICBN_BASE,
  DRAMAHITS_BASE,
  IDP_BASE,
  PASARGAMES_BASE,
  START_COMMAND,
  type CoreMode,
  type ServiceId,
} from "@/data/services";
import { useServiceStatus } from "@/components/useServiceStatus";
import { StatusDot } from "@/components/ui";

/** Static base prefixes used in demo-step data, mapped to their service. */
const STATIC_BASES: [string, ServiceId][] = [
  [APP_BASE, "app"],
  [IDP_BASE, "idp"],
  [DICBN_BASE, "dicbn"],
  [DRAMAHITS_BASE, "dramahits"],
  [PASARGAMES_BASE, "pasargames"],
];

export function GuidedDemo({
  initialMode,
  initialBases,
}: {
  initialMode?: CoreMode;
  initialBases?: Record<ServiceId, string>;
} = {}) {
  const [index, setIndex] = useState(0);
  const [completed, setCompleted] = useState<Set<number>>(new Set());
  const step = demoSteps[index];
  const status = useServiceStatus(
    0,
    initialMode && initialBases ? { mode: initialMode, bases: initialBases } : undefined,
  ); // single fetch per mount; no polling in the wizard
  const notConnected = status.mode === "not-connected";

  /** Rewrite a step link's static localhost base to the resolved base. */
  const resolveHref = (href: string): string => {
    for (const [prefix, id] of STATIC_BASES) {
      if (href.startsWith(prefix)) {
        return `${status.bases[id]}${href.slice(prefix.length)}`;
      }
    }
    return href;
  };
  const total = demoSteps.length;
  const progress = Math.round(((index + (completed.has(step.id) ? 1 : 0)) / total) * 100);

  const markDone = () => {
    setCompleted((prev) => new Set(prev).add(step.id));
    if (index < total - 1) setIndex(index + 1);
  };

  return (
    <>
      {notConnected ? (
        <div className="mb-6 rounded-lg border border-amber/50 bg-ink-900 p-4" role="note" data-testid="guided-public-note">
          <p className="text-sm font-semibold text-amber">
            You are on the public deployment — the guided steps below target the real application on the
            competition machine.
          </p>
          <p className="mt-1 text-sm leading-relaxed text-slate-400">
            The same flows are explorable right now in the interactive public demo, with synthetic
            demonstration data and every simulated step labeled.
          </p>
          <Link
            href="/explore"
            className="mt-3 inline-block rounded-md bg-accent-dim px-4 py-2 text-sm font-medium text-white hover:bg-accent hover:text-ink-950"
          >
            Open the interactive demo
          </Link>
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      {/* Step rail */}
      <ol className="space-y-1.5" aria-label="Demo steps">
        {demoSteps.map((s, i) => {
          const active = i === index;
          const done = completed.has(s.id);
          return (
            <li key={s.id}>
              <button
                type="button"
                data-testid={`demo-step-${s.id}`}
                aria-current={active ? "step" : undefined}
                onClick={() => setIndex(i)}
                className={`flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left text-sm transition-colors ${
                  active
                    ? "border-accent bg-ink-700 text-slate-50"
                    : "border-line bg-ink-900 text-slate-300 hover:bg-ink-850"
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] ${
                    done
                      ? "border-mint bg-mint/10 text-mint"
                      : active
                        ? "border-accent text-accent"
                        : "border-slate-600 text-slate-400"
                  }`}
                >
                  {done ? "✓" : s.id}
                </span>
                <span className="leading-snug">{s.title}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* Step panel */}
      <article className="h-fit rounded-lg border border-line bg-ink-900 p-6" data-testid="demo-panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent">
            Step {step.id} of {total}
          </p>
          <div className="h-2 w-40 overflow-hidden rounded-full bg-ink-700" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Walkthrough progress">
            <div className="h-full bg-accent transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>

        <h2 className="mt-2 text-2xl font-semibold text-slate-50">{step.title}</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-slate-300">{step.goal}</p>

        {step.needsTopology ? (
          <div className="mt-4 rounded-md border border-line bg-ink-850 p-3" role="status">
            {status.loading ? (
              <p className="flex items-center gap-2 text-sm text-slate-400">
                <StatusDot status="loading" /> Checking whether the live topology is running…
              </p>
            ) : status.allUp ? (
              <p className="flex items-center gap-2 text-sm text-mint">
                <StatusDot status="up" /> All five services are running. This step uses the real application.
              </p>
            ) : (
              <div className="text-sm leading-relaxed">
                <p className="flex items-center gap-2 text-amber">
                  <StatusDot status="down" />
                  {notConnected
                    ? "This step needs the real application — on this public deployment, use the interactive demo above instead."
                    : status.anyUp
                      ? "Part of the topology is down — this step needs all five services."
                      : "The topology is not running — this step needs the real application."}
                </p>
                <p className="mt-1 text-slate-400">
                  {notConnected
                    ? "Run the core on the competition machine to perform this step for real. This walkthrough never simulates the step for you."
                    : "Start it from the core repository root, then return here. This walkthrough never simulates the step for you."}
                </p>
                <pre className="mt-2 overflow-x-auto rounded bg-ink-950 px-3 py-2 font-mono text-[13px] text-slate-200">
                  cd ~/workspace/nexus-id && {START_COMMAND}
                </pre>
              </div>
            )}
          </div>
        ) : null}

        <h3 className="mt-5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
          What to do
        </h3>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-[15px] leading-relaxed text-slate-300">
          {step.instructions.map((ins) => (
            <li key={ins}>{ins}</li>
          ))}
        </ol>

        <h3 className="mt-5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
          What to observe
        </h3>
        <p className="mt-1 rounded-md border border-line bg-ink-850 p-3 text-sm leading-relaxed text-slate-300">
          {step.observe}
        </p>

        <div className="mt-5 flex flex-wrap gap-2">
          {step.links.map((l) =>
            l.href.startsWith("/") && !l.href.startsWith("//") ? (
              <Link
                key={l.href + l.label}
                href={l.href}
                className="rounded-md bg-accent-dim px-3.5 py-2 text-sm font-medium text-white hover:bg-accent hover:text-ink-950"
              >
                {l.label}
              </Link>
            ) : notConnected ? (
              <span
                key={l.href + l.label}
                aria-disabled="true"
                title="Not part of the public demo — this step runs on the real application on the competition machine."
                className="cursor-not-allowed rounded-md bg-ink-700 px-3.5 py-2 text-sm font-medium text-slate-500 opacity-70"
              >
                {l.label} — use the interactive demo
              </span>
            ) : (
              <a
                key={l.href + l.label}
                href={resolveHref(l.href)}
                target="_blank"
                rel="noreferrer"
                className="rounded-md bg-accent-dim px-3.5 py-2 text-sm font-medium text-white hover:bg-accent hover:text-ink-950"
              >
                {l.label} ↗
              </a>
            ),
          )}
        </div>
        {notConnected && step.needsTopology ? (
          <p className="mt-3 text-[13px] leading-relaxed text-slate-500">
            This step needs the real application. On this public deployment the
            core is not included in the public demo, so its links are disabled rather than pointed
            at your own machine — the walkthrough never simulates the step.
          </p>
        ) : null}

        <div className="mt-6 flex items-center justify-between border-t border-line pt-4">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => setIndex(Math.max(0, index - 1))}
            className="rounded-md border border-line px-4 py-2 text-sm text-slate-200 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-ink-800"
          >
            ← Previous
          </button>
          {index < total - 1 ? (
            <button
              type="button"
              data-testid="demo-next"
              onClick={markDone}
              className="rounded-md border border-accent/60 px-4 py-2 text-sm text-accent hover:bg-ink-800"
            >
              Mark done & continue →
            </button>
          ) : (
            <span className="text-sm text-mint" role="status">
              {completed.size === total
                ? "Walkthrough complete. The evidence — and its limits — are the final word."
                : "Final step — mark the remaining steps done from the step list to complete the walkthrough."}
            </span>
          )}
        </div>
      </article>
      </div>
    </>
  );
}
