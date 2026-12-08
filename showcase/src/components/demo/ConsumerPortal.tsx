"use client";

import { useState } from "react";
import {
  CONSENT_PURPOSES,
  TIER_LABELS,
  accessDecision,
  demoServices,
  deriveTier,
  entitlementFor,
  type ConsentPurpose,
} from "@/data/demo-app";
import { useDemo } from "./DemoProvider";
import { DemoBadge } from "./AdminConsole";

type Tab = "profile" | "membership" | "privacy" | "security";

/** Module 2 — My NEXUS-ID consumer portal (demo representation). */
export function ConsumerPortal() {
  const { user, consents, toggleConsent, sso, signOut, setCbnRelationship } = useDemo();
  const [tab, setTab] = useState<Tab>("profile");
  const [decisionPurpose, setDecisionPurpose] = useState<ConsentPurpose>("MARKETING_COMMUNICATION");
  const tier = deriveTier(user);
  const myConsents = consents[user.id];
  const decision = accessDecision({ user, consents: myConsents, purpose: decisionPurpose });

  const tabs: { id: Tab; label: string }[] = [
    { id: "profile", label: "Profile" },
    { id: "membership", label: "Membership & Benefits" },
    { id: "privacy", label: "Privacy & Consent" },
    { id: "security", label: "Security & Sessions" },
  ];

  return (
    <div className="rounded-lg border border-line bg-ink-900">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
            className={`rounded-md px-3 py-1.5 text-sm ${
              tab === t.id ? "bg-ink-700 text-slate-50" : "text-slate-300 hover:bg-ink-800"
            }`}
          >
            {t.label}
          </button>
        ))}
        <span className="ml-auto">
          <DemoBadge>Scenario 1–4</DemoBadge>
        </span>
      </div>

      <div className="p-5">
        {tab === "profile" ? (
          <dl className="grid gap-4 sm:grid-cols-2" data-testid="portal-profile">
            {[
              ["Name", user.name],
              ["Email (masked, fictional)", user.emailMasked],
              ["Phone (masked, fictional)", user.phoneMasked],
              ["Identity status", user.identity],
              ["CBN customer relationship", user.cbn],
              ["Member since", user.memberSince],
              ["Role", user.role],
              ["Derived tier", TIER_LABELS[tier]],
            ].map(([k, v]) => (
              <div key={k} className="rounded-md border border-line bg-ink-850 p-3">
                <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{k}</dt>
                <dd className="mt-1 text-sm font-medium text-slate-100">{v}</dd>
              </div>
            ))}
            <p className="text-[13px] leading-relaxed text-slate-500 sm:col-span-2">
              This is a sample profile from the isolated demo dataset — not a real user record. Switch the
              sample account in the demo header to compare profiles.
            </p>
          </dl>
        ) : null}

        {tab === "membership" ? (
          <div data-testid="portal-membership">
            <p className="text-sm text-slate-300">
              Current derived membership: <strong className="text-slate-50">{TIER_LABELS[tier]}</strong>
            </p>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              {demoServices.map((s) => (
                <div key={s.id} className="rounded-md border border-line bg-ink-850 p-4">
                  <p className="text-sm font-semibold text-slate-100">{s.name}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-slate-400">{entitlementFor(tier, s.id)}</p>
                </div>
              ))}
            </div>
            <p className="mt-4 text-[13px] leading-relaxed text-slate-500">
              Entitlements are derived centrally from the tier — no service keeps its own membership copy.
              Compare Sari (Tier 2), Bima (Tier 1), Rani (suspended → Tier 1), and the Guest (Tier 0) using
              the account switcher above.
            </p>
            <div className="mt-5 rounded-md border border-line bg-ink-850 p-4" data-testid="cbn-control">
              <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
                Demonstration control — CBN customer relationship
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
                In the real system this relationship is verified server-side against CBN (a simulated vendor
                integration). Here you can change the demo state to watch the derived tier — and every
                entitlement above and in the client modules — recompute. You are changing the relationship,
                never the tier directly: tiers cannot be assigned.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {(["NONE", "ACTIVE", "SUSPENDED"] as const).map((rel) => (
                  <button
                    key={rel}
                    type="button"
                    onClick={() => setCbnRelationship(user.id, rel)}
                    aria-pressed={user.cbn === rel}
                    data-testid={`cbn-set-${rel}`}
                    className={`rounded-md px-3.5 py-1.5 text-sm font-medium ${
                      user.cbn === rel
                        ? "bg-accent-dim text-white"
                        : "border border-line text-slate-200 hover:bg-ink-800"
                    }`}
                  >
                    {rel}
                  </button>
                ))}
              </div>
              <p className="mt-2 font-mono text-[11px] text-slate-500">
                current relationship: {user.cbn} → derived tier: {tier}
              </p>
            </div>
          </div>
        ) : null}

        {tab === "privacy" ? (
          <div data-testid="portal-privacy">
            <div className="space-y-3">
              {CONSENT_PURPOSES.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-ink-850 p-4"
                >
                  <div className="max-w-xl">
                    <p className="text-sm font-semibold text-slate-100">{p.label}</p>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-slate-400">{p.blurb}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleConsent(p.id)}
                    aria-pressed={myConsents[p.id]}
                    data-testid={`consent-toggle-${p.id}`}
                    className={`rounded-md px-3.5 py-2 text-sm font-medium ${
                      myConsents[p.id]
                        ? "bg-accent-dim text-white hover:bg-accent hover:text-ink-950"
                        : "border border-line text-slate-300 hover:bg-ink-800"
                    }`}
                  >
                    {myConsents[p.id] ? "Granted — revoke" : "Revoked — grant"}
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-5 rounded-md border border-line bg-ink-850 p-4" data-testid="decision-panel">
              <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
                Access decision preview (demo adapter)
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="text-sm text-slate-300" htmlFor="decision-purpose">
                  Capability:
                </label>
                <select
                  id="decision-purpose"
                  value={decisionPurpose}
                  onChange={(e) => setDecisionPurpose(e.target.value as ConsentPurpose)}
                  className="rounded-md border border-line bg-ink-900 px-2.5 py-1.5 text-sm text-slate-100"
                >
                  {CONSENT_PURPOSES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <span
                  data-testid="decision-result"
                  className={`inline-flex rounded-full border px-3 py-1 font-mono text-xs ${
                    decision.allowed ? "border-mint/40 text-mint" : "border-rose/40 text-rose"
                  }`}
                >
                  {decision.allowed ? "ALLOW" : "DENY (fail-closed)"}
                </span>
              </div>
              <p className="mt-2 text-[13px] leading-relaxed text-slate-400">{decision.reason}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-500">
                Toggle the marketing consent above and watch this decision — and the claims in the client
                modules — change immediately. That is the same fail-closed rule the real registry enforces.
              </p>
            </div>
          </div>
        ) : null}

        {tab === "security" ? (
          <div data-testid="portal-security">
            {sso.active && sso.userId === user.id ? (
              <div className="rounded-md border border-line bg-ink-850 p-4">
                <p className="text-sm text-slate-200">
                  Demo federated session is <strong className="text-mint">active</strong> (signed in via{" "}
                  {sso.via}). This is simulated authentication for demonstration — no real session exists.
                </p>
                <button
                  type="button"
                  onClick={signOut}
                  className="mt-3 rounded-md border border-line px-3.5 py-2 text-sm text-slate-200 hover:bg-ink-800"
                >
                  End demo session everywhere
                </button>
              </div>
            ) : (
              <p className="text-sm leading-relaxed text-slate-400">
                No demo federated session for this account. Use “Sign in with NEXUS-ID (DEMO)” inside any
                client module (diCBN, DramaHits, PasarGames) to start one, then return here — the session is
                shared, exactly like real SSO.
              </p>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
