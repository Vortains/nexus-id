import Link from "next/link";
import { SecurityExplorer } from "@/components/SecurityExplorer";
import { SectionHeader } from "@/components/ui";
import { limitations } from "@/data/evidence";

export const metadata = { title: "Security & Trust Center — NEXUS-ID Competition Experience" };

export default function SecurityPage() {
  const securityLimits = limitations.filter((l) =>
    ["lim-kms", "lim-anchor-storage", "lim-oidc-payload", "lim-entrypoint"].includes(l.id),
  );

  return (
    <div>
      <SectionHeader
        kicker="Section D · Security & Trust Center"
        title="Controls you can inspect, not slogans"
        intro="Select a control to see what it is for, how it is implemented in this system, and which test or finding evidences it. The register behind this page (F-01–F-15) is in the Evidence Center; the limits of these controls are stated at the bottom of this page, not hidden from it."
      />
      <SecurityExplorer />

      <section className="mt-12 border-t border-line pt-8">
        <h2 className="text-lg font-semibold text-slate-50">Limits & accepted risks of this control set</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {securityLimits.map((l) => (
            <article key={l.id} className="rounded-lg border border-line bg-ink-900 p-5">
              <p className="font-mono text-[11px] text-amber">{l.status}</p>
              <h3 className="mt-1 text-[15px] font-semibold text-slate-100">{l.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{l.detail}</p>
            </article>
          ))}
        </div>
        <p className="mt-4 text-sm text-slate-500">
          The full transparency list is in{" "}
          <Link href="/limitations" className="text-accent underline underline-offset-2">
            Technical Limitations
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
