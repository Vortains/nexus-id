"use client";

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

        {notConnected || (!status.loading && status.checkedAt && !status.allUp) ? (
          <div className="mt-4 rounded-md border border-amber/40 bg-ink-850 p-4" role="note">
            {notConnected ? (
              <>
                <p className="text-sm font-medium text-amber">
                  NOT CONNECTED — this showcase is running on a public deployment.
                </p>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">
                  The NEXUS-ID core runs on the local competition topology and is
                  not exposed publicly, so no core service can be reached from
                  here and none is claimed to be running. The launch links below
                  are disabled on this deployment — they are never pointed at a
                  visitor&apos;s own machine. To explore the real application, run
                  this showcase next to the core on the competition machine.
                </p>
                <pre className="mt-3 overflow-x-auto rounded bg-ink-950 px-3 py-2 font-mono text-[13px] text-slate-200">
                  cd ~/workspace/nexus-id && {START_COMMAND}
                </pre>
              </>
            ) : (
              <>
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
              </>
            )}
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
                {card.links.map((l) =>
                  notConnected ? (
                    <span
                      key={l.path + l.label}
                      aria-disabled="true"
                      title="Not connected on this public deployment — the core runs on the local competition topology."
                      className="cursor-not-allowed rounded-md border border-line px-3 py-1.5 text-[13px] text-slate-500 opacity-60"
                    >
                      {l.label} — not connected
                    </span>
                  ) : (
                    <a
                      key={l.path + l.label}
                      href={`${base}${l.path}`}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-md border border-line px-3 py-1.5 text-[13px] text-slate-100 transition-colors hover:border-accent/60 hover:bg-ink-800"
                    >
                      {l.label} ↗
                    </a>
                  ),
                )}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
