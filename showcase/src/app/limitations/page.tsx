import { limitations, POSITIONING } from "@/data/evidence";
import { FindingBadge, SectionHeader, SourceTag } from "@/components/ui";

export const metadata = { title: "Technical Limitations — NEXUS-ID Competition Experience" };

export default function LimitationsPage() {
  return (
    <div>
      <SectionHeader
        kicker="Section F · Technical Limitations"
        title="What is not verified, and why"
        intro="Transparency is a deliverable of this project, not a disclaimer. Each item below names what could not be executed or proven in the sandbox, what was done instead, and the document that records it. Nothing in this list is an untested application behavior — the blockers are external-access problems."
      />

      <div className="mb-8 rounded-lg border border-amber/50 bg-ink-900 p-5">
        <p className="font-mono text-sm text-amber">{POSITIONING}</p>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          The system is not labeled production-ready anywhere in this showcase,
          in the product, or in the evidence package. Production readiness is
          blocked by the items below — beginning with real vendor integrations,
          which no amount of sandbox engineering can substitute for.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {limitations.map((l) => (
          <article key={l.id} className="rounded-lg border border-line bg-ink-900 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-slate-100">{l.title}</h2>
              {l.status === "Operational requirement" ? (
                <span className="inline-flex rounded-full border border-slate-500 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                  OPERATIONAL REQUIREMENT
                </span>
              ) : (
                <FindingBadge status={l.status === "NOT VERIFIED" ? "Not Verified" : "Accepted Risk"} />
              )}
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">{l.detail}</p>
            <SourceTag source={l.source} />
          </article>
        ))}
      </div>

      <section className="mt-10 rounded-lg border border-line bg-ink-900 p-5">
        <h2 className="text-[15px] font-semibold text-slate-100">Security status summary</h2>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-400">
          <li>
            <span className="text-mint">F-01 through F-14: Verified</span> — each closed
            by a passing, relevant test, on both database bindings where applicable.
          </li>
          <li>
            <span className="text-amber">F-15: Addressed</span> — per-database anchor
            logs separated and each independently verified.
          </li>
          <li>
            <span className="text-slate-200">OIDC payload persistence: Accepted Risk</span>{" "}
            — documented in the security register with its reasoning.
          </li>
          <li>
            No finding is Open, and no finding was closed by re-labeling: the
            High finding from the V1 audit (F-01) was closed by replacing the
            actor model, not by renaming it.
          </li>
        </ul>
      </section>
    </div>
  );
}
