import type { SourceRef } from "@/data/evidence";
import type { ServiceStatus } from "@/data/services";

/** Small "traceable to" tag rendered under evidence figures. */
export function SourceTag({ source }: { source: SourceRef }) {
  return (
    <p className="mt-1 font-mono text-[11px] leading-relaxed text-slate-500">
      Source: {source.document} — {source.section}
    </p>
  );
}

export function SectionHeader({
  kicker,
  title,
  intro,
}: {
  kicker: string;
  title: string;
  intro?: string;
}) {
  return (
    <header className="mb-8">
      <p className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-accent">{kicker}</p>
      <h1 className="text-3xl font-semibold tracking-tight text-slate-50 sm:text-4xl">{title}</h1>
      {intro ? <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-slate-400">{intro}</p> : null}
    </header>
  );
}

export function StatusDot({ status }: { status: ServiceStatus | "unknown" | "loading" }) {
  const color =
    status === "up"
      ? "bg-mint"
      : status === "down"
        ? "bg-rose"
        : "bg-slate-500 animate-pulse";
  return <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${color}`} aria-hidden />;
}

export function StatusPill({ status }: { status: ServiceStatus | "unknown" | "loading" }) {
  const label = status === "up" ? "RUNNING" : status === "down" ? "NOT RUNNING" : "CHECKING…";
  const styles =
    status === "up"
      ? "border-mint/40 text-mint"
      : status === "down"
        ? "border-rose/40 text-rose"
        : "border-slate-600 text-slate-400";
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 font-mono text-[11px] ${styles}`}>
      <StatusDot status={status} />
      {label}
    </span>
  );
}

export function FindingBadge({ status }: { status: string }) {
  const styles =
    status === "Verified"
      ? "border-mint/40 text-mint"
      : status === "Addressed"
        ? "border-amber/40 text-amber"
        : status === "Accepted Risk"
          ? "border-slate-500 text-slate-300"
          : status === "Not Verified"
            ? "border-rose/40 text-rose"
            : "border-slate-600 text-slate-400";
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[11px] ${styles}`}>
      {status}
    </span>
  );
}

export function KindBadge({ kind }: { kind: "verified" | "simulated" }) {
  return kind === "verified" ? (
    <span className="inline-flex rounded-full border border-mint/40 px-2 py-0.5 font-mono text-[11px] text-mint">
      IMPLEMENTED · VERIFIED
    </span>
  ) : (
    <span className="inline-flex rounded-full border border-amber/40 px-2 py-0.5 font-mono text-[11px] text-amber">
      SIMULATED TRANSPORT
    </span>
  );
}
