"use client";

import { useMemo, useState } from "react";
import { claimsFor, demoServices, deriveTier, syntheticHash, type DemoServiceId } from "@/data/demo-app";
import { useDemo } from "./DemoProvider";
import { DemoBadge } from "./AdminConsole";

type Step = "request" | "consent" | "code" | "tokens";

/**
 * Module 3 — OIDC Provider (demo representation of the real provider's
 * Authorization Code + PKCE S256 flow, with synthetic values throughout).
 */
export function OidcProviderDemo() {
  const { user, consents, signIn } = useDemo();
  const [clientId, setClientId] = useState<DemoServiceId>("dramahits");
  const [wantProfile, setWantProfile] = useState(true);
  const [wantMarketing, setWantMarketing] = useState(true);
  const [step, setStep] = useState<Step>("request");

  const client = demoServices.find((s) => s.id === clientId) ?? demoServices[0];
  const myConsents = consents[user.id];
  const tier = deriveTier(user);
  const code = useMemo(() => `demo-code-${syntheticHash(`code-${user.id}-${clientId}`).slice(0, 24)}`, [user.id, clientId]);
  const accessToken = useMemo(() => `demo-at-${syntheticHash(`at-${user.id}-${clientId}`).slice(0, 32)}`, [user.id, clientId]);

  const claims = useMemo<Record<string, unknown>>(() => {
    const c: Record<string, unknown> = { ...claimsFor(user, myConsents), aud: client.clientId };
    if (!wantProfile) {
      delete c.name;
      delete c.email;
      delete c.email_verified;
    }
    if (!wantMarketing) delete c["nexus:marketing_opt_in"];
    return c;
  }, [user, myConsents, client.clientId, wantProfile, wantMarketing]);

  const marketingDropped = wantMarketing && !myConsents.MARKETING_COMMUNICATION;
  const ssoBlocked = tier === 0 || !myConsents.SSO_AUTHENTICATION;

  const steps: { id: Step; label: string }[] = [
    { id: "request", label: "1 · Authorization request" },
    { id: "consent", label: "2 · Consent" },
    { id: "code", label: "3 · Authorization code" },
    { id: "tokens", label: "4 · Tokens & claims" },
  ];

  return (
    <div className="rounded-lg border border-line bg-ink-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-slate-100">Authorization Code Flow + PKCE S256</h3>
        <DemoBadge>Scenario 7 · Synthetic values</DemoBadge>
      </div>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
        The real provider runs on the local competition topology (issuer on port 4100, RS256/JWKS, refresh
        rotation with replay detection). This module reproduces its flow step by step with synthetic codes
        and tokens — no real token is issued here.
      </p>

      <ol className="mt-4 flex flex-wrap gap-2" aria-label="OIDC flow steps">
        {steps.map((s) => (
          <li
            key={s.id}
            aria-current={step === s.id ? "step" : undefined}
            className={`rounded-full border px-3 py-1 font-mono text-[11px] ${
              step === s.id ? "border-accent/60 text-accent" : "border-line text-slate-400"
            }`}
          >
            {s.label}
          </li>
        ))}
      </ol>

      {step === "request" ? (
        <div className="mt-5 grid gap-4 md:grid-cols-2" data-testid="oidc-step-request">
          <div className="rounded-md border border-line bg-ink-850 p-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Client application</p>
            <div className="mt-2 space-y-2">
              {demoServices.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm text-slate-200">
                  <input
                    type="radio"
                    name="oidc-client"
                    checked={clientId === s.id}
                    onChange={() => setClientId(s.id)}
                    className="accent-sky-400"
                  />
                  {s.name} <span className="font-mono text-[11px] text-slate-500">{s.clientId}</span>
                </label>
              ))}
            </div>
            <p className="mt-3 font-mono text-[11px] uppercase tracking-wider text-slate-500">Requested scopes</p>
            <div className="mt-2 space-y-2 text-sm text-slate-200">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked readOnly className="accent-sky-400" /> openid (required)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={wantProfile}
                  onChange={(e) => setWantProfile(e.target.checked)}
                  className="accent-sky-400"
                />{" "}
                profile
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={wantMarketing}
                  onChange={(e) => setWantMarketing(e.target.checked)}
                  className="accent-sky-400"
                />{" "}
                nexus:marketing
              </label>
            </div>
            <button
              type="button"
              disabled={ssoBlocked}
              onClick={() => setStep("consent")}
              className="mt-4 rounded-md bg-accent-dim px-4 py-2 text-sm font-medium text-white hover:bg-accent hover:text-ink-950 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Send authorization request (DEMO)
            </button>
            {ssoBlocked ? (
              <p className="mt-2 text-[13px] text-rose">
                Blocked: {tier === 0 ? "a Guest (Tier 0) has no identity to federate" : "SSO Authentication consent is revoked for this account"} —
                the provider refuses before any code exists. Switch account or re-grant consent in My NEXUS-ID.
              </p>
            ) : null}
          </div>
          <div className="rounded-md border border-line bg-ink-850 p-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Request (illustrative)</p>
            <pre className="mt-2 overflow-x-auto font-mono text-[12px] leading-relaxed text-slate-300">
{`GET /authorize?response_type=code
  &client_id=${client.clientId}
  &redirect_uri=<client callback>
  &scope=openid${wantProfile ? " profile" : ""}${wantMarketing ? " nexus:marketing" : ""}
  &state=demo-state-7f3a
  &nonce=demo-nonce-91bc
  &code_challenge=<S256 of verifier>
  &code_challenge_method=S256`}
            </pre>
            <p className="mt-2 text-[13px] text-slate-500">
              Exact redirect-URI matching, state and nonce validation, and a 60-second single-use code are
              enforced by the real provider; here they are shown, not executed.
            </p>
          </div>
        </div>
      ) : null}

      {step === "consent" ? (
        <div className="mt-5 rounded-md border border-line bg-ink-850 p-4" data-testid="oidc-step-consent">
          <p className="text-sm text-slate-200">
            <strong>{client.name}</strong> asks to sign in as <strong>{user.name}</strong> and to receive:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-300">
            <li>Your NEXUS-ID identity (sub, tier, identity status) — always</li>
            {wantProfile ? <li>Profile fields — {myConsents.PROFILE_LINKING ? "permitted by your Profile Linking consent" : "withheld: Profile Linking consent is not granted"}</li> : null}
            {wantMarketing ? (
              <li>
                Marketing opt-in claim —{" "}
                {marketingDropped ? (
                  <span className="text-rose">dropped by the provider: your Marketing Communication consent is revoked, so this scope is refused server-side even though the client asked</span>
                ) : (
                  "permitted by your Marketing Communication consent"
                )}
              </li>
            ) : null}
          </ul>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => {
                signIn(clientId);
                setStep("code");
              }}
              className="rounded-md bg-accent-dim px-4 py-2 text-sm font-medium text-white hover:bg-accent hover:text-ink-950"
            >
              Approve (DEMO)
            </button>
            <button
              type="button"
              onClick={() => setStep("request")}
              className="rounded-md border border-line px-4 py-2 text-sm text-slate-200 hover:bg-ink-800"
            >
              Back
            </button>
          </div>
        </div>
      ) : null}

      {step === "code" ? (
        <div className="mt-5 rounded-md border border-line bg-ink-850 p-4" data-testid="oidc-step-code">
          <p className="text-sm text-slate-200">The client is redirected back with a single-use code:</p>
          <p className="mt-2 break-all rounded bg-ink-950 px-3 py-2 font-mono text-[13px] text-slate-200">
            code={code} <span className="text-amber">(SYNTHETIC — demo value, not a real code)</span>
          </p>
          <p className="mt-2 text-[13px] text-slate-500">
            In the real provider the code lives 60 seconds, is bound to the PKCE challenge and the exact
            redirect URI, and replaying it is detected and rejected.
          </p>
          <button
            type="button"
            onClick={() => setStep("tokens")}
            className="mt-3 rounded-md bg-accent-dim px-4 py-2 text-sm font-medium text-white hover:bg-accent hover:text-ink-950"
          >
            Exchange code for tokens (DEMO)
          </button>
        </div>
      ) : null}

      {step === "tokens" ? (
        <div className="mt-5 grid gap-4 md:grid-cols-2" data-testid="oidc-step-tokens">
          <div className="rounded-md border border-line bg-ink-850 p-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">ID token claims (synthetic)</p>
            <pre className="mt-2 overflow-x-auto font-mono text-[12px] leading-relaxed text-slate-200">
              {JSON.stringify(claims, null, 2)}
            </pre>
          </div>
          <div className="rounded-md border border-line bg-ink-850 p-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Tokens (synthetic)</p>
            <p className="mt-2 break-all font-mono text-[12px] text-slate-300">
              access_token: {accessToken} <span className="text-amber">(SYNTHETIC)</span>
            </p>
            <p className="mt-2 break-all font-mono text-[12px] text-slate-300">
              refresh_token: demo-rt-{syntheticHash(`rt-${user.id}`).slice(0, 24)} <span className="text-amber">(SYNTHETIC)</span>
            </p>
            <p className="mt-3 text-[13px] leading-relaxed text-slate-500">
              Claims are read live from the central registry in the real system: revoke marketing consent in
              My NEXUS-ID, then re-run this flow — the marketing claim disappears. Refresh tokens rotate on
              every use in the real provider, with family revocation on replay.
            </p>
            <button
              type="button"
              onClick={() => setStep("request")}
              className="mt-3 rounded-md border border-line px-4 py-2 text-sm text-slate-200 hover:bg-ink-800"
            >
              Run the flow again
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
