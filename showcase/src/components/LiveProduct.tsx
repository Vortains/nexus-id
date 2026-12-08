"use client";

import Link from "next/link";
import {
  launchCards,
  probedServices,
  START_COMMAND,
  START_INSTRUCTION,
  type CoreMode,
  type ServiceId,
} from "@/data/services";
import { useServiceStatus } from "@/components/useServiceStatus";
import { StatusPill } from "@/components/ui";
import { DEMO_MODULES } from "@/components/demo/modules";

/**
 * Public deployments (mode "not-connected") do not show the local
 * topology at all: no internal addresses, no dead launch buttons.
 * Instead the interactive PUBLIC DEMO modules are offered — they are
 * the public form of the same application — and the real core is
 * stated plainly as not included in the public demo.
 */
function PublicDemoInvite() {
  return (
    <div data-testid="public-demo-invite">
      <section className="rounded-lg border border-amber/50 bg-ink-900 p-5" aria-label="Public demo">
        <p className="text-sm font-semibold text-amber">PUBLIC DEMO AVAILABLE</p>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-400">
          The full NEXUS-ID application is explorable right here as an interactive public demo with
          synthetic demonstration data — admin console, consumer portal, consent hub, OIDC provider, and the
          three federated clients. The real core services run on the competition machine and are{" "}
          <strong className="text-slate-200">not included in the public demo</strong>; nothing about them is
          claimed to be running here.
        </p>
      </section>
      <section className="mt-4 grid gap-4 md:grid-cols-2" aria-label="Public demo modules">
        {DEMO_MODULES.map((m) => (
          <Link
            key={m.id}
            href={`/explore#${m.id}`}
            className="group rounded-lg border border-line bg-ink-900 p-5 transition-colors hover:border-accent/60"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-slate-100">{m.label}</h3>
              <span className="inline-flex rounded-full border border-mint/40 px-2.5 py-1 font-mono text-[11px] text-mint">
                DEMO AVAILABLE
              </span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">{m.blurb}</p>
            <p className="mt-3 text-sm font-medium text-accent">Open the demo module →</p>
          </Link>
        ))}
      </section>
    </div>
  );
}

export function LiveProduct({
  initialMode,
  initialBases,
}: {
  initialMode?: CoreMode;
  initialBases?: Record<ServiceId, string>;
} = {}) {
  const status = useServiceStatus(
    15000,
    initialMode && initialBases ? { mode: initialMode, bases: initialBases } : undefined,
  );
  const notConnected = status.mode === "not-connected";

  if (notConnected) {
    return <PublicDemoInvite />;
  }

  return (
    <div>
      {/* Topology status strip */}
      <section
        className="mb-8 rounded-lg border border-line bg-ink-900 p-5"
        aria-label="Live topology status"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-100">Topology status</h2>
          <div className="flex items-center gap-3">
            {status.checkedAt ? (
              <span className="font-mono text-[11px] text-slate-500">
                probed {new Date(status.checkedAt).toLocaleTimeString()} · refreshes every 15 s
              </span>
            ) : null}
            <button
              type="button"
              onClick={status.refresh}
              className="rounded-md border border-line px-3 py-1.5 text-xs text-slate-200 hover:bg-ink-800"
            >
              Re-check now
            </button>
          </div>
        </div>

        {status.loading && !status.checkedAt ? (
          <p className="mt-4 text-sm text-slate-400" role="status">
            Probing the five services server-side…
          </p>
        ) : status.error && !status.checkedAt ? (
          <p className="mt-4 text-sm text-rose" role="alert">
            The status check itself failed ({status.error}). The launch links below
            still point at the real services; whether they answer depends on
            whether the topology is running.
          </p>
        ) : (
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {probedServices.map((s) => (
              <li
                key={s.id}
                className="rounded-md border border-line bg-ink-850 p-3"
                data-testid={`service-status-${s.id}`}
              >
                <p className="text-[13px] font-medium text-slate-200">{s.name}</p>
                <p className="mt-0.5 text-xs text-slate-500">{s.role}</p>
                <div className="mt-2">
                  <StatusPill status={status.byId[s.id] ?? "unknown"} />
                </div>
                <p className="mt-2 font-mono text-[11px] text-slate-500">{status.bases[s.id] ?? s.baseUrl}</p>
              </li>
            ))}
          </ul>
        )}

        {!status.loading && status.checkedAt && !status.allUp ? (
          <div className="mt-4 rounded-md border border-amber/40 bg-ink-850 p-4" role="note">
            <p className="text-sm font-medium text-amber">
              {status.anyUp
                ? "Part of the topology is not running."
                : "The NEXUS-ID topology is not running right now."}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-slate-400">{START_INSTRUCTION}</p>
            <pre className="mt-3 overflow-x-auto rounded bg-ink-950 px-3 py-2 font-mono text-[13px] text-slate-200">
              cd ~/workspace/nexus-id && {START_COMMAND}
            </pre>
            <p className="mt-2 text-[13px] text-slate-500">
              Nothing on this page is a substitute for the real application: when
              a service is down, its links simply will not answer. Start the
              topology and use Re-check.
            </p>
          </div>
        ) : null}
      </section>

      {/* Launch cards */}
      <section className="grid gap-4 md:grid-cols-2" aria-label="Launch the real application">
        {launchCards.map((card) => {
          const svcStatus = status.byId[card.service];
          const base = status.bases[card.service];
          return (
            <article
              key={card.id}
              className="flex flex-col rounded-lg border border-line bg-ink-900 p-5"
              data-testid={`launch-card-${card.id}`}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-slate-100">{card.title}</h3>
                <StatusPill status={status.loading && !status.checkedAt ? "loading" : (svcStatus ?? "unknown")} />
              </div>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-400">{card.description}</p>
              {card.requiresAdmin ? (
                <p className="mt-2 font-mono text-[11px] text-slate-500">
                  Requires an authenticated ADMIN session in the application (demo:
                  sign in via the switcher on /auth under a development profile).
                </p>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                {card.links.map((l) => (
                  <a
                    key={l.path + l.label}
                    href={`${base}${l.path}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-md border border-line px-3 py-1.5 text-[13px] text-slate-100 transition-colors hover:border-accent/60 hover:bg-ink-800"
                  >
                    {l.label} ↗
                  </a>
                ))}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
