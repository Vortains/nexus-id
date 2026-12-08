import {
  buildInventory,
  headlineMetrics,
  loadTestNote,
  loadTestRows,
  securityFindings,
  verificationAreas,
} from "@/data/evidence";
import { FindingBadge, SectionHeader, SourceTag } from "@/components/ui";

export const metadata = { title: "Evidence & Verification Center — NEXUS-ID Competition Experience" };

function fmtMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2).replace(/\.?0+$/, "")} s`.replace(" ", " ") : `${ms} ms`;
}

export default function EvidencePage() {
  return (
    <div>
      <SectionHeader
        kicker="Section E · Evidence & Verification Center"
        title="Every number traceable to its run"
        intro="All figures on this page are rendered from a structured data module in this showcase, and every entry names the source document it was quoted from. The authoritative source is competition/final-evidence-package.md. Nothing here is estimated, rounded, or extrapolated — and what could not be executed is labeled NOT VERIFIED in the Limitations section."
      />

      {/* Headline results */}
      <section aria-label="Test results">
        <h2 className="text-lg font-semibold text-slate-50">Test & build results</h2>
        <div className="mt-4 overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-ink-800 text-slate-300">
              <tr>
                <th className="px-4 py-3 font-medium">Check</th>
                <th className="px-4 py-3 font-medium">Result</th>
                <th className="px-4 py-3 font-medium">Detail</th>
                <th className="px-4 py-3 font-medium">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-ink-900 text-slate-400">
              {headlineMetrics.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3 text-slate-200">{m.label}</td>
                  <td className="px-4 py-3 font-semibold text-slate-50">{m.value}</td>
                  <td className="px-4 py-3">{m.detail ?? "—"}</td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                    {m.source.document}
                    <br />
                    {m.source.section}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Findings board */}
      <section className="mt-12" aria-label="Security findings">
        <h2 className="text-lg font-semibold text-slate-50">Security findings — F-01 to F-15</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
          Status taxonomy: <span className="text-slate-200">Verified</span> = a relevant test
          passes; <span className="text-slate-200">Addressed</span> = code changed with
          evidence short of a full verification test;{" "}
          <span className="text-slate-200">Accepted Risk</span> = documented and consciously
          carried. No finding is Open.
        </p>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {securityFindings.map((f) => (
            <article key={f.id} className="rounded-lg border border-line bg-ink-900 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold text-slate-100">{f.id}</span>
                <span className="text-sm text-slate-200">{f.title}</span>
                <span className="ml-auto flex items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-500">{f.severity}</span>
                  <FindingBadge status={f.status} />
                </span>
              </div>
              <p className="mt-2 text-[13px] leading-relaxed text-slate-400">{f.closure}</p>
              <SourceTag source={f.source} />
            </article>
          ))}
        </div>
      </section>

      {/* Verification areas */}
      <section className="mt-12" aria-label="Verification areas">
        <h2 className="text-lg font-semibold text-slate-50">Verification areas</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {verificationAreas.map((a) => (
            <article key={a.id} className="rounded-lg border border-line bg-ink-900 p-5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[15px] font-semibold text-slate-100">{a.title}</h3>
                <FindingBadge status={a.status} />
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{a.summary}</p>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-400">
                {a.evidence.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
              <SourceTag source={a.source} />
            </article>
          ))}
        </div>
      </section>

      {/* Load test */}
      <section className="mt-12" aria-label="Load testing">
        <h2 className="text-lg font-semibold text-slate-50">
          Load testing — SQLite (V5) vs PostgreSQL (V6)
        </h2>
        <div className="mt-4 overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-ink-800 text-slate-300">
              <tr>
                <th className="px-4 py-3 font-medium">Scenario</th>
                <th className="px-4 py-3 font-medium">Req / Conc</th>
                <th className="px-4 py-3 font-medium">SQLite p95</th>
                <th className="px-4 py-3 font-medium">PostgreSQL p95</th>
                <th className="px-4 py-3 font-medium">Errors</th>
                <th className="px-4 py-3 font-medium">Throughput</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-ink-900 text-slate-400">
              {loadTestRows.map((r) => (
                <tr key={r.scenario}>
                  <td className="px-4 py-3 text-slate-200">{r.scenario}</td>
                  <td className="px-4 py-3 font-mono text-[13px]">
                    {r.requests} / {r.concurrency}
                  </td>
                  <td className="px-4 py-3 font-mono text-[13px]">{fmtMs(r.sqliteP95Ms)}</td>
                  <td className="px-4 py-3 font-mono text-[13px] font-semibold text-slate-100">
                    {fmtMs(r.pgP95Ms)}
                  </td>
                  <td className="px-4 py-3 font-mono text-[13px]">
                    {r.sqliteErrorRate} → {r.pgErrorRate}
                  </td>
                  <td className="px-4 py-3 font-mono text-[13px]">
                    {r.sqliteRps} → {r.pgRps} rps
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 max-w-4xl text-sm leading-relaxed text-slate-400">{loadTestNote}</p>
        <SourceTag source={loadTestRows[0].source} />
        <p className="mt-2 max-w-4xl text-[13px] leading-relaxed text-slate-500">
          Source-discrepancy note, flagged rather than hidden: docs/security-review.md
          once cited the OTP p95 as 74 ms; the primary measurement table in
          docs/load-testing-report.md, the V6 audit, and the V6 changelog all state
          63 ms. The final evidence package uses 63 ms, and so does this page.
        </p>
      </section>

      {/* Build inventory */}
      <section className="mt-12" aria-label="Production build inventory">
        <h2 className="text-lg font-semibold text-slate-50">Production build inventory</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {buildInventory.map((m) => (
            <article key={m.id} className="rounded-lg border border-line bg-ink-900 p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{m.label}</p>
              <p className="mt-2 text-2xl font-semibold text-slate-50">{m.value}</p>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{m.detail}</p>
              <SourceTag source={m.source} />
            </article>
          ))}
        </div>
        <p className="mt-3 max-w-4xl text-sm leading-relaxed text-slate-500">
          Why two numbers: the standard build (62 routes) is the competition demo
          artifact, where demo routes exist but are profile-gated. The production
          build (60 routes) structurally excludes them — the difference is the
          demo attack surface, removed rather than hidden (ADR-0016).
        </p>
      </section>
    </div>
  );
}
