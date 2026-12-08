"use client";

import { useState } from "react";
import { INTEGRATION_MODES, vendorOutcome, type IntegrationMode } from "@/data/demo-app";
import { useDemo } from "./DemoProvider";
import { DemoBadge } from "./AdminConsole";

interface RunResult {
  action: string;
  ok: boolean;
  title: string;
  detail: string;
}

/**
 * Integration Simulator (demo representation). Vendor integrations in
 * NEXUS-ID are simulated; this module reproduces the core simulator's
 * failure modes and the system's safe behavior under each.
 */
export function IntegrationSimulator() {
  const { integrationMode, setIntegrationMode, user, setCbnRelationship, appendAudit } = useDemo();
  const [last, setLast] = useState<RunResult | null>(null);

  const run = (action: "OTP" | "CBN_VERIFY") => {
    const outcome = vendorOutcome(integrationMode, action);
    if (action === "CBN_VERIFY" && outcome.ok && user.cbn !== "ACTIVE") {
      setCbnRelationship(user.id, "ACTIVE");
    }
    appendAudit(
      "demo-simulator",
      action === "OTP" ? "VENDOR_OTP_ATTEMPT" : "VENDOR_CBN_VERIFY_ATTEMPT",
      `${action === "OTP" ? "OTP delivery" : "CBN verification"} under ${integrationMode}: ${outcome.title} (simulated vendor)`,
    );
    setLast({ action: action === "OTP" ? "Send OTP (WhatsApp vendor, simulated)" : "Verify CBN subscription (simulated)", ...outcome });
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-line bg-ink-900 p-5" aria-label="Simulated vendor condition">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-100">Simulated vendor condition</h3>
          <DemoBadge>All vendors simulated</DemoBadge>
        </div>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
          Mekari Qontak (WhatsApp OTP), Firebase, CBN subscription services, email delivery, and downstream
          receivers are <strong className="text-slate-200">simulated integrations</strong> in NEXUS-ID — no
          real vendor is contacted here or in the core prototype. This simulator reproduces how the system
          behaves when a vendor misbehaves.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" role="radiogroup" aria-label="Vendor condition">
          {INTEGRATION_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={integrationMode === m.id}
              onClick={() => setIntegrationMode(m.id)}
              data-testid={`sim-mode-${m.id}`}
              className={`rounded-md border p-3 text-left ${
                integrationMode === m.id ? "border-accent/60 bg-ink-800" : "border-line bg-ink-850 hover:bg-ink-800"
              }`}
            >
              <span className="block text-sm font-semibold text-slate-100">{m.label}</span>
              <span className="mt-0.5 block text-[12px] leading-relaxed text-slate-400">{m.blurb}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-line bg-ink-900 p-5" aria-label="Simulated vendor actions">
        <h3 className="text-base font-semibold text-slate-100">Run a simulated vendor call</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => run("OTP")}
            data-testid="sim-run-otp"
            className="rounded-md bg-accent-dim px-4 py-2 text-sm font-medium text-white hover:bg-accent hover:text-ink-950"
          >
            Send OTP (DEMO)
          </button>
          <button
            type="button"
            onClick={() => run("CBN_VERIFY")}
            data-testid="sim-run-cbn"
            className="rounded-md bg-accent-dim px-4 py-2 text-sm font-medium text-white hover:bg-accent hover:text-ink-950"
          >
            Verify CBN subscription (DEMO)
          </button>
        </div>
        {last ? (
          <div
            className={`mt-4 rounded-md border p-4 ${last.ok ? "border-mint/40" : "border-rose/40"}`}
            data-testid="sim-result"
            role="status"
          >
            <p className={`text-sm font-semibold ${last.ok ? "text-mint" : "text-rose"}`}>
              {last.action}: {last.title}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-slate-300">{last.detail}</p>
            {last.action.startsWith("Verify") && last.ok ? (
              <p className="mt-1 text-sm text-slate-300">
                {user.name}&apos;s CBN relationship is now ACTIVE — check the derived tier across the portal,
                ecosystem, and client modules.
              </p>
            ) : null}
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-500">
            Pick a condition above, then run a call. Under failure conditions nothing is applied and no
            success is claimed — try verifying CBN under Timeout, then under Normal, and watch the tier change
            only on a genuine (simulated) success.
          </p>
        )}
      </section>
    </div>
  );
}
