"use client";

import { claimsFor, demoServices, deriveTier, entitlementFor, type DemoServiceId } from "@/data/demo-app";
import { useDemo } from "./DemoProvider";
import { DemoBadge } from "./AdminConsole";

/**
 * Modules 4–6 — the three federated client applications (demo
 * representations). They share one provider session and receive centrally
 * derived entitlements and live consent-aware claims.
 */
export function ClientDemo({ serviceId }: { serviceId: DemoServiceId }) {
  const { user, consents, sso, signIn, signOut } = useDemo();
  const service = demoServices.find((s) => s.id === serviceId) ?? demoServices[0];
  const tier = deriveTier(user);
  const myConsents = consents[user.id];
  const signedInHere = sso.active && sso.userId === user.id;
  const ssoAllowed = tier > 0 && myConsents.SSO_AUTHENTICATION;
  const claims: Record<string, unknown> = { ...claimsFor(user, myConsents), aud: service.clientId };

  return (
    <div className="rounded-lg border border-line bg-ink-900 p-5" data-testid={`client-${serviceId}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-100">{service.name}</h3>
          <p className="text-[13px] text-slate-500">
            {service.kind} · client_id <span className="font-mono">{service.clientId}</span>
          </p>
        </div>
        <DemoBadge>Scenario 5 · Federation</DemoBadge>
      </div>

      {signedInHere ? (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-md border border-line bg-ink-850 p-4">
            <p className="text-sm text-slate-200">
              Signed in as <strong className="text-slate-50">{user.name}</strong>
              {sso.via !== serviceId ? (
                <span className="text-mint"> — session recognized from {demoServices.find((s) => s.id === sso.via)?.name}: no second sign-in (SSO)</span>
              ) : (
                <span className="text-slate-400"> — signed in here first</span>
              )}
            </p>
            <p className="mt-2 text-sm text-slate-300">
              Entitlement here: <span className="text-slate-100">{entitlementFor(tier, serviceId)}</span>
            </p>
            <p className="mt-1 text-[13px] text-slate-500">
              Derived centrally from Tier {tier}; {service.name} stores no membership of its own.
            </p>
            <button
              type="button"
              onClick={signOut}
              className="mt-3 rounded-md border border-line px-3.5 py-2 text-sm text-slate-200 hover:bg-ink-800"
            >
              Sign out everywhere (DEMO)
            </button>
          </div>
          <div className="rounded-md border border-line bg-ink-850 p-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
              Claims this client currently receives (synthetic)
            </p>
            <pre className="mt-2 max-h-64 overflow-auto font-mono text-[12px] leading-relaxed text-slate-200">
              {JSON.stringify(claims, null, 2)}
            </pre>
            <p className="mt-2 text-[13px] text-slate-500">
              Marketing claim present:{" "}
              <strong className={myConsents.MARKETING_COMMUNICATION ? "text-mint" : "text-rose"}>
                {myConsents.MARKETING_COMMUNICATION ? "yes" : "no — consent revoked or never granted"}
              </strong>
              . Revoke it in My NEXUS-ID and this view updates immediately.
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-md border border-line bg-ink-850 p-4">
          <p className="text-sm leading-relaxed text-slate-300">
            Not signed in at {service.name}. In the real ecosystem this button starts an Authorization Code +
            PKCE flow against the NEXUS-ID provider; here it activates the shared demo session so you can
            watch federation and SSO across all three clients. This is simulated authentication, clearly a
            demo — no real credentials are involved.
          </p>
          <button
            type="button"
            disabled={!ssoAllowed}
            onClick={() => signIn(serviceId)}
            data-testid={`client-signin-${serviceId}`}
            className="mt-3 rounded-md bg-accent-dim px-4 py-2 text-sm font-medium text-white hover:bg-accent hover:text-ink-950 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Sign in with NEXUS-ID (DEMO)
          </button>
          {!ssoAllowed ? (
            <p className="mt-2 text-[13px] text-rose">
              {tier === 0
                ? "Guests (Tier 0) cannot federate — pick a verified sample account in the demo header."
                : "SSO Authentication consent is revoked for this account — federation is denied, fail-closed. Re-grant it in My NEXUS-ID."}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
