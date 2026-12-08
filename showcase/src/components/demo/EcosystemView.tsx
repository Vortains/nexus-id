"use client";

import { TIER_LABELS, demoServices, deriveTier, entitlementFor } from "@/data/demo-app";
import { useDemo } from "./DemoProvider";
import { DemoBadge } from "./AdminConsole";

/** Ecosystem View — one identity, three services, centrally derived state. */
export function EcosystemView() {
  const { user, consents, sso } = useDemo();
  const tier = deriveTier(user);
  const myConsents = consents[user.id];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        {demoServices.map((s) => (
          <article key={s.id} className="rounded-lg border border-line bg-ink-900 p-5" data-testid={`eco-${s.id}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-100">{s.name}</h3>
              <DemoBadge>Demo</DemoBadge>
            </div>
            <p className="mt-1 text-[13px] text-slate-500">{s.kind}</p>
            <dl className="mt-3 space-y-2 text-sm">
              <div>
                <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Identity</dt>
                <dd className="text-slate-200">{user.name}</dd>
              </div>
              <div>
                <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Derived tier</dt>
                <dd className="text-slate-200">{TIER_LABELS[tier]}</dd>
              </div>
              <div>
                <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Entitlement</dt>
                <dd className="text-slate-200">{entitlementFor(tier, s.id)}</dd>
              </div>
              <div>
                <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Marketing claim</dt>
                <dd className={myConsents.MARKETING_COMMUNICATION ? "text-mint" : "text-rose"}>
                  {myConsents.MARKETING_COMMUNICATION ? "present (consent granted)" : "absent (consent revoked/ungranted)"}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Session</dt>
                <dd className="text-slate-200">
                  {sso.active && sso.userId === user.id ? "Demo SSO session active" : "No demo session"}
                </dd>
              </div>
            </dl>
          </article>
        ))}
      </div>

      <section className="rounded-lg border border-line bg-ink-900 p-5" aria-label="Entitlement by tier">
        <h3 className="text-base font-semibold text-slate-100">What each tier receives, per service</h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-line font-mono text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">Service</th>
                <th className="py-2 pr-3">Tier 0 · Guest</th>
                <th className="py-2 pr-3">Tier 1 · Public</th>
                <th className="py-2">Tier 2 · CBN Fiber</th>
              </tr>
            </thead>
            <tbody>
              {demoServices.map((s) => (
                <tr key={s.id} className="border-b border-line/50 text-slate-300">
                  <td className="py-2.5 pr-3 font-medium text-slate-100">{s.name}</td>
                  <td className="py-2.5 pr-3">{entitlementFor(0, s.id)}</td>
                  <td className="py-2.5 pr-3">{entitlementFor(1, s.id)}</td>
                  <td className="py-2.5">{entitlementFor(2, s.id)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-slate-500">
          Change the sample account&apos;s CBN relationship in My NEXUS-ID → Membership & Benefits and this
          view recomputes everywhere at once — there is no per-service membership copy to fall out of sync.
        </p>
      </section>
    </div>
  );
}
