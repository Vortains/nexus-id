"use client";

import { useEffect, useState } from "react";
import { TIER_LABELS, deriveTier } from "@/data/demo-app";
import { DEMO_MODULES, isModuleId, type ModuleId } from "./modules";
import { DemoProvider, useDemo } from "./DemoProvider";
import { AdminConsole, DemoBadge } from "./AdminConsole";
import { ConsumerPortal } from "./ConsumerPortal";
import { ConsentHub } from "./ConsentHub";
import { EcosystemView } from "./EcosystemView";
import { AuditOps } from "./AuditOps";
import { IntegrationSimulator } from "./IntegrationSimulator";
import { OidcProviderDemo } from "./OidcProviderDemo";
import { ClientDemo } from "./ClientDemo";

function ShellInner() {
  const [module, setModule] = useState<ModuleId>("portal");
  const { users, user, setUserId, sso } = useDemo();

  // Deep links: /explore#consent opens the Consent Hub, etc. The hash is
  // read after mount (the page itself is statically rendered) and kept in
  // sync as the visitor switches modules.
  useEffect(() => {
    const fromHash = window.location.hash.replace("#", "");
    if (isModuleId(fromHash)) setModule(fromHash);
  }, []);

  const selectModule = (id: ModuleId) => {
    setModule(id);
    window.history.replaceState(null, "", `#${id}`);
  };

  return (
    <div>
      <div
        className="rounded-lg border border-amber/50 bg-ink-900 p-4"
        role="note"
        data-testid="demo-banner"
      >
        <p className="text-sm font-semibold text-amber">
          PUBLIC DEMO — interactive simulation with isolated demonstration data.
        </p>
        <p className="mt-1 text-sm leading-relaxed text-slate-400">
          These modules reproduce the real NEXUS-ID application&apos;s interfaces and rules (derived tiers,
          central consent, fail-closed decisions, federated SSO, sync with retries and a dead-letter queue,
          hash-chained audit). Nothing here connects to the real application, its databases, or its keys;
          authentication is simulated and labeled, and vendor integrations remain simulated. The production
          readiness status is unchanged:{" "}
          <strong className="text-slate-200">Competition Demo Ready — Not Production Ready</strong>.
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-ink-900 px-4 py-3">
        <label className="text-sm text-slate-300" htmlFor="demo-user-picker">
          Sample account:
        </label>
        <select
          id="demo-user-picker"
          value={user.id}
          onChange={(e) => setUserId(e.target.value)}
          className="rounded-md border border-line bg-ink-950 px-2.5 py-1.5 text-sm text-slate-100"
        >
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} — {TIER_LABELS[deriveTier(u)]}
            </option>
          ))}
        </select>
        <span className="font-mono text-[11px] text-slate-500">
          derived tier: {deriveTier(user)} · cbn: {user.cbn} · identity: {user.identity}
        </span>
        <span className="ml-auto">
          <DemoBadge>{sso.active ? "Demo session active" : "No demo session"}</DemoBadge>
        </span>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Application modules">
        {DEMO_MODULES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={module === m.id}
            onClick={() => selectModule(m.id)}
            data-testid={`module-tab-${m.id}`}
            className={`rounded-md px-3.5 py-2 text-sm font-medium ${
              module === m.id
                ? "bg-accent-dim text-white"
                : "border border-line text-slate-200 hover:bg-ink-800"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="mt-4">
        {module === "admin" ? <AdminConsole /> : null}
        {module === "portal" ? <ConsumerPortal /> : null}
        {module === "consent" ? <ConsentHub /> : null}
        {module === "ecosystem" ? <EcosystemView /> : null}
        {module === "audit" ? <AuditOps /> : null}
        {module === "simulator" ? <IntegrationSimulator /> : null}
        {module === "oidc" ? <OidcProviderDemo /> : null}
        {module === "dicbn" || module === "dramahits" || module === "pasargames" ? (
          <ClientDemo serviceId={module} />
        ) : null}
      </div>

      <p className="mt-4 text-[13px] leading-relaxed text-slate-500">
        State in this demo lives only in your browser tab and resets on reload. To run the real application,
        use the Live Product page next to the core topology on the competition machine.
      </p>
    </div>
  );
}

export function DemoShell() {
  return (
    <DemoProvider>
      <ShellInner />
    </DemoProvider>
  );
}
