"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, fmtCountdown, fmtDate } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DemoAccountSwitcher } from "@/components/demo-switcher";

type Method = "GUEST" | "WHATSAPP" | "EMAIL" | "CBN";

interface AuthResult {
  user: { id: string; displayName: string; tier: number; identityStatus: string; role: string } | null;
  sessionId: string;
  sequence?: { customTokenRef: string; idTokenRef: string; note: string };
}

interface ClaimsData {
  sessionClaims: { sessionId: string; snapshot: Record<string, string>; central: Record<string, string>; stale: boolean } | null;
}

const SEQUENCE_STEPS = [
  { n: 1, title: "WhatsApp OTP provider", detail: "Mekari Qontak delivers the code. SIMULATED in this demo, not connected." },
  { n: 2, title: "NEXUS-ID backend verification", detail: "Backend verifies the code hash, expiry, attempts, and rate limits." },
  { n: 3, title: "Firebase Admin SDK custom token", detail: "Backend mints a Custom Token. This is NOT an ID token." },
  { n: 4, title: "signInWithCustomToken()", detail: "Client exchanges the Custom Token with Firebase Auth." },
  { n: 5, title: "Firebase ID token", detail: "Firebase returns an ID token, verified server-side with a revocation check." },
  { n: 6, title: "Application session", detail: "NEXUS-ID issues its session with a consent claims snapshot." },
];

export default function AuthPage() {
  const { currentUser, setCurrentUser, session, refreshSession, signOut, bumpRefresh } = useDemo();
  const [method, setMethod] = useState<Method>("WHATSAPP");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<"signout" | "revoke-all" | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // WhatsApp OTP state machine: idle -> codeRequested -> verified
  const [phone, setPhone] = useState("0812 3456 7890");
  const [displayName, setDisplayName] = useState("");
  const [otpStage, setOtpStage] = useState<"idle" | "requested">("idle");
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [otpExpiresAt, setOtpExpiresAt] = useState<number | null>(null);
  const [sequence, setSequence] = useState<{ customTokenRef: string; idTokenRef: string } | null>(null);

  const [email, setEmail] = useState("");
  const [emailName, setEmailName] = useState("");
  const [emailStage, setEmailStage] = useState<"idle" | "requested">("idle");
  const [emailDemoToken, setEmailDemoToken] = useState<string | null>(null);
  const [emailToken, setEmailToken] = useState("");
  const [cbnId, setCbnId] = useState("CBN-88001234");
  const [claims, setClaims] = useState<ClaimsData["sessionClaims"]>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  // 1s ticker for the session/OTP expiry countdowns.
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const loadClaims = useCallback(() => {
    if (!currentUser) { setClaims(null); return; }
    api<ClaimsData>(`/api/consent?userId=${currentUser.id}`).then((r) => setClaims(r.sessionClaims)).catch(() => setClaims(null));
  }, [currentUser]);

  useEffect(() => { loadClaims(); }, [loadClaims]);

  const finishAuth = (res: AuthResult, message: string) => {
    if (res.user) setCurrentUser({ id: res.user.id, displayName: res.user.displayName, tier: res.user.tier, identityStatus: res.user.identityStatus, role: res.user.role });
    if (res.sequence) setSequence({ customTokenRef: res.sequence.customTokenRef, idTokenRef: res.sequence.idTokenRef });
    setNotice(message);
    bumpRefresh();
    refreshSession();
    // V4: federated sign-in hand-off. When the OIDC provider sent the user
    // here to authenticate, it passes return_to pointing back at its own
    // interaction endpoint. Only the configured issuer origin is honored —
    // anything else is ignored (no open redirect).
    const returnTo = new URLSearchParams(window.location.search).get("return_to");
    if (returnTo) {
      try {
        const target = new URL(returnTo);
        const issuer = new URL(process.env.NEXT_PUBLIC_OIDC_ISSUER ?? "http://localhost:4100");
        if (target.origin === issuer.origin) {
          setNotice("Signed in. Returning to the requesting application…");
          window.setTimeout(() => window.location.assign(target.toString()), 600);
        }
      } catch { /* not a URL — ignore */ }
    }
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Request failed."); }
    finally { setBusy(false); }
  };

  const continueAsGuest = () => run(async () => {
    // Pseudonymous device seed from the browser CSPRNG (V4, F-09 hygiene:
    // no Math.random-derived identifiers anywhere).
    const bytes = new Uint8Array(8);
    window.crypto.getRandomValues(bytes);
    const randomSeed = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const seed = window.localStorage.getItem("nexus-device-seed") ?? `device-${randomSeed}`;
    window.localStorage.setItem("nexus-device-seed", seed);
    const res = await api<AuthResult>("/api/auth/guest", { method: "POST", body: JSON.stringify({ deviceSeed: seed }) });
    finishAuth(res, "Guest session started. You are browsing as Tier 0 with a pseudonymous device identifier.");
  });

  const requestOtp = () => run(async () => {
    const res = await api<{ demoCode: string | null; expiresInSeconds: number }>("/api/auth/otp/request", {
      method: "POST", body: JSON.stringify({ phone }),
    });
    setDemoCode(res.demoCode);
    setOtpStage("requested");
    setCooldown(30);
    setOtpExpiresAt(Date.now() + res.expiresInSeconds * 1000);
    setNotice(`OTP requested. It expires in ${Math.round(res.expiresInSeconds / 60)} minutes. Resend is rate-limited with a 30 second cooldown.`);
  });

  const verifyOtp = () => run(async () => {
    const res = await api<AuthResult>("/api/auth/otp/verify", {
      method: "POST", body: JSON.stringify({ phone, code, displayName: displayName || undefined }),
    });
    finishAuth(res, "WhatsApp OTP verified. Account authenticated and session created.");
    setOtpStage("idle"); setCode(""); setOtpExpiresAt(null);
  });

  // V4 (F-07): email sign-in is two steps. Step 1 issues a single-use
  // verification token (delivery simulated); step 2 consumes it — only then
  // does the server create/load the account and issue a session.
  const requestEmailLink = () => run(async () => {
    const res = await api<{ demoToken: string | null; expiresInSeconds: number }>("/api/auth/email/request", {
      method: "POST", body: JSON.stringify({ email }),
    });
    setEmailDemoToken(res.demoToken);
    setEmailToken("");
    setEmailStage("requested");
    setNotice(`Verification link issued. It is single-use and expires in ${Math.round(res.expiresInSeconds / 60)} minutes. Delivery is simulated — in production it would arrive in the mailbox.`);
  });

  const verifyEmailLink = (tokenOverride?: string) => run(async () => {
    const res = await api<AuthResult>("/api/auth/email/verify", {
      method: "POST", body: JSON.stringify({ email, token: tokenOverride ?? emailToken, displayName: emailName || undefined }),
    });
    finishAuth(res, "Email verified: the single-use token was consumed and a session was issued (delivery simulated in this demo).");
    setEmailStage("idle"); setEmailToken(""); setEmailDemoToken(null);
  });

  const signInCbn = () => run(async () => {
    const res = await api<AuthResult>("/api/auth/cbn", { method: "POST", body: JSON.stringify({ cbnId }) });
    finishAuth(res, "Signed in with CBN ID. The server confirmed a verified, active CBN subscription for this account.");
  });

  const revalidate = () => run(async () => {
    if (!currentUser) return;
    const res = await api<{ wasStale: boolean; staleNow: boolean }>("/api/session/revalidate", {
      method: "POST", body: JSON.stringify({ userId: currentUser.id }),
    });
    setNotice(res.wasStale ? "Session revalidated: claims snapshot refreshed from the central consent registry." : "Session claims were already in sync with the central consent registry.");
    loadClaims();
  });

  const doSignOut = () => run(async () => {
    await signOut();
    setConfirmAction(null);
    setClaims(null);
    setNotice("Signed out. Your session was revoked server-side and can no longer be used.");
  });

  const doRevokeAll = () => run(async () => {
    if (!currentUser) return;
    const res = await api<{ revoked: number }>(`/api/accounts/${currentUser.id}/revoke-session`, { method: "POST" });
    setConfirmAction(null);
    setCurrentUser(null);
    setClaims(null);
    refreshSession();
    setNotice(`${res.revoked} session(s) revoked, including the current one. You have been signed out.`);
  });

  const methods: { id: Method; title: string; detail: string }[] = [
    { id: "GUEST", title: "Continue as Guest", detail: "Tier 0. Anonymous, pseudonymous device id." },
    { id: "WHATSAPP", title: "Sign in with WhatsApp", detail: "Tier 1. Simulated OTP via Mekari Qontak (not connected)." },
    { id: "EMAIL", title: "Sign in with Email", detail: "Tier 1. Simulated magic link." },
    { id: "CBN", title: "Continue with CBN ID", detail: "Tier 2. Requires a server-verified active subscription." },
  ];

  const otpExpired = otpStage === "requested" && otpExpiresAt !== null && nowMs > otpExpiresAt;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">Authentication Portal</h1>
        <p className="mt-1 text-sm text-slate-500">Four sign-in paths into one identity. Sessions are issued and resolved server-side; vendor delivery is simulated and labelled as such.</p>
      </div>

      {error ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {notice ? <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}

      <div className="grid gap-6 xl:grid-cols-5">
        <div className="space-y-6 xl:col-span-3">
          <Card>
            <CardHeader title="Choose how to continue" subtitle="Each path creates a real session row in the demo database and sets an HttpOnly session cookie" />
            <CardBody className="space-y-5">
              <div className="grid gap-2 sm:grid-cols-2" role="tablist" aria-label="Authentication methods">
                {methods.map((m) => (
                  <button
                    key={m.id} role="tab" aria-selected={method === m.id}
                    onClick={() => setMethod(m.id)}
                    className={`rounded-lg border px-4 py-3 text-left transition-colors ${method === m.id ? "border-accent-600 bg-accent-50" : "border-navy-100 bg-white hover:bg-navy-50"}`}
                  >
                    <span className="block text-sm font-semibold text-navy-900">{m.title}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">{m.detail}</span>
                  </button>
                ))}
              </div>

              {method === "GUEST" ? (
                <div className="space-y-3">
                  <p className="text-sm text-slate-600">Guest access is anonymous. A pseudonymous device identifier is generated locally and no personal data is collected.</p>
                  <Button onClick={continueAsGuest} disabled={busy} data-testid="guest-continue">Continue as Guest</Button>
                </div>
              ) : null}

              {method === "WHATSAPP" ? (
                <div className="space-y-4">
                  <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    DEMO ONLY: Mekari Qontak is not connected. The OTP is generated by the mock provider and, in demo mode, displayed below so the flow can be walked end to end. Codes are stored only as hashes and never logged. If the WhatsApp provider is in a fault mode in the Integration Simulator, requests fail like a real provider outage.
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="wa-phone">WhatsApp phone number</Label>
                      <Input id="wa-phone" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" placeholder="0812 3456 7890" />
                    </div>
                    <div>
                      <Label htmlFor="wa-name">Display name (new accounts)</Label>
                      <Input id="wa-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" placeholder="Your name" />
                    </div>
                  </div>
                  {otpStage === "idle" ? (
                    <Button onClick={requestOtp} disabled={busy} data-testid="otp-request">Request OTP</Button>
                  ) : (
                    <div className="space-y-3">
                      {demoCode ? (
                        <p className="rounded-md bg-navy-900 px-3 py-2 font-mono text-sm text-white" data-testid="demo-otp">
                          DEMO OTP: {demoCode}
                        </p>
                      ) : null}
                      <div>
                        <Label htmlFor="wa-code">Enter 6-digit OTP</Label>
                        <Input id="wa-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" />
                        <p className="mt-1 text-xs text-slate-500">
                          {otpExpired
                            ? <span className="font-medium text-red-700">This code has expired — request a new one. The server rejects expired codes too.</span>
                            : <>Code expires {otpExpiresAt ? fmtCountdown(otpExpiresAt, nowMs) : "in 5 minutes"}. Try a wrong code to see invalid handling. Maximum 5 attempts.</>}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button onClick={verifyOtp} disabled={busy || code.length !== 6} data-testid="otp-verify">Verify OTP</Button>
                        <Button variant="secondary" onClick={requestOtp} disabled={busy || cooldown > 0}>
                          {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}

              {method === "EMAIL" ? (
                <div className="space-y-4">
                  <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    SIMULATED delivery: no email is sent. The verification itself is real (V4, F-07): a single-use token that expires in 15 minutes must be consumed before any session exists. Replaying it fails.
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="email">Email address</Label>
                      <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.id" />
                    </div>
                    <div>
                      <Label htmlFor="email-name">Display name (new accounts)</Label>
                      <Input id="email-name" value={emailName} onChange={(e) => setEmailName(e.target.value)} placeholder="Your name" />
                    </div>
                  </div>
                  <Button onClick={requestEmailLink} disabled={busy || !email} data-testid="email-request">Email me a sign-in link</Button>
                  {emailStage === "requested" ? (
                    <div className="space-y-3 rounded-md border border-navy-100 bg-navy-50/50 px-3 py-3">
                      {emailDemoToken ? (
                        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2" data-testid="demo-email-token">
                          <p className="text-xs font-semibold text-red-800">DEMO ONLY — simulated mailbox delivery</p>
                          <p className="mt-1 break-all font-mono text-[11px] text-red-900">{emailDemoToken}</p>
                          <p className="mt-1 text-[11px] text-red-700">In production this token would only exist inside the email in your mailbox. It is shown here because delivery is simulated.</p>
                        </div>
                      ) : null}
                      <div>
                        <Label htmlFor="email-token">Verification token (from the email link)</Label>
                        <Input id="email-token" value={emailToken} onChange={(e) => setEmailToken(e.target.value)} placeholder="Paste the token from the link" autoComplete="one-time-code" />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {emailDemoToken ? (
                          <Button onClick={() => verifyEmailLink(emailDemoToken)} disabled={busy} data-testid="email-open-link">Open the magic link (simulated)</Button>
                        ) : null}
                        <Button variant="secondary" onClick={() => verifyEmailLink()} disabled={busy || emailToken.trim().length < 16}>Verify pasted token</Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {method === "CBN" ? (
                <div className="space-y-4">
                  <p className="text-sm text-slate-600">The server checks that this CBN ID is linked to an account with a verified, active CBN subscription. Try <span className="font-mono text-xs">CBN-88001234</span> (linked to a Tier 2 account in the seed data).</p>
                  <div>
                    <Label htmlFor="cbn-id">CBN customer ID</Label>
                    <Input id="cbn-id" value={cbnId} onChange={(e) => setCbnId(e.target.value)} placeholder="CBN-88001234" />
                  </div>
                  <Button onClick={signInCbn} disabled={busy || !cbnId}>Continue with CBN ID</Button>
                </div>
              ) : null}
            </CardBody>
          </Card>

          <DemoAccountSwitcher busy={busy} currentUserId={currentUser?.id ?? null} run={run} onSignedIn={finishAuth} />
        </div>

        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Current session" subtitle="Resolved server-side from your session cookie on every request" />
            <CardBody className="space-y-3">
              {currentUser ? (
                <>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-navy-900">{currentUser.displayName}</p>
                      <p className="text-xs text-slate-500">{currentUser.identityStatus} · Tier {currentUser.tier}</p>
                    </div>
                    <div className="flex gap-1.5">
                      <Badge tone={currentUser.role === "ADMIN" ? "amber" : "navy"}>{currentUser.role}</Badge>
                      <Badge tone="navy">Tier {currentUser.tier}</Badge>
                    </div>
                  </div>
                  {session ? (
                    <dl className="space-y-1.5 rounded-lg bg-navy-50/60 px-3.5 py-3 text-xs" data-testid="session-panel">
                      <div className="flex justify-between"><dt className="font-medium text-navy-900">Session status</dt><dd><StatusBadge status={session.status} /></dd></div>
                      <div className="flex justify-between"><dt className="font-medium text-navy-900">Auth method</dt><dd>{session.authMethod}</dd></div>
                      <div className="flex justify-between"><dt className="font-medium text-navy-900">Issued</dt><dd>{fmtDate(session.createdAt)}</dd></div>
                      <div className="flex justify-between"><dt className="font-medium text-navy-900">Expires</dt><dd>{fmtDate(session.expiresAt)} ({fmtCountdown(session.expiresAt, nowMs)})</dd></div>
                      <p className="pt-1 text-slate-500">Expiry is enforced by the server on every authenticated request; an expired session is transitioned to EXPIRED and rejected.</p>
                    </dl>
                  ) : <p className="text-sm text-slate-500">Validating session with the server…</p>}
                  {claims ? (
                    <div className="space-y-2 text-xs">
                      {Object.keys(claims.central).map((purpose) => (
                        <div key={purpose} className="flex items-center justify-between rounded-md bg-navy-50/60 px-2.5 py-1.5">
                          <span className="font-medium text-navy-900">{purpose.replace(/_/g, " ")}</span>
                          <span className="flex items-center gap-2">
                            <span className="text-slate-500">claims: {claims.snapshot[purpose] ?? "—"}</span>
                            <span aria-hidden>→</span>
                            <span>central: {claims.central[purpose]}</span>
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between pt-1">
                        {claims.stale ? <Badge tone="amber">STALE CLAIMS</Badge> : <Badge tone="green">CLAIMS IN SYNC</Badge>}
                        <Button variant="secondary" onClick={revalidate} disabled={busy}>Revalidate session</Button>
                      </div>
                      <p className="text-slate-500">A JWT or session snapshot is never the source of consent truth. Revalidation refreshes the snapshot from the central registry.</p>
                    </div>
                  ) : <p className="text-sm text-slate-500">No consent records for this user yet.</p>}
                  <div className="flex flex-wrap gap-2 border-t border-navy-50 pt-3">
                    <Button variant="secondary" disabled={busy} onClick={() => setConfirmAction("signout")}>Sign out</Button>
                    <Button variant="danger" disabled={busy} onClick={() => setConfirmAction("revoke-all")}>Revoke all my sessions</Button>
                  </div>
                </>
              ) : (
                <p className="text-sm text-slate-500">No active session. Sign in with any method above. Admin pages (Accounts, Sync, Audit, Simulator) require an ADMIN session.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Authentication sequence" subtitle="Custom Token and ID Token are separate steps" />
            <ol className="space-y-0 px-5 py-4">
              {SEQUENCE_STEPS.map((s, i) => (
                <li key={s.n} className="relative flex gap-3 pb-4 last:pb-0">
                  {i < SEQUENCE_STEPS.length - 1 ? <span className="absolute left-[13px] top-7 h-[calc(100%-24px)] w-px bg-navy-100" aria-hidden /> : null}
                  <span className="z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-800 text-xs font-bold text-white">{s.n}</span>
                  <div>
                    <p className="text-sm font-medium text-navy-900">{s.title}</p>
                    <p className="text-xs text-slate-500">{s.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
            {sequence ? (
              <div className="border-t border-navy-50 px-5 py-3 font-mono text-[11px] text-slate-600">
                <p>Custom Token ref: {sequence.customTokenRef}</p>
                <p>ID Token ref: {sequence.idTokenRef}</p>
                <p className="mt-1 font-sans text-xs text-slate-500">Demo references only. No real tokens are generated, stored, or shown.</p>
              </div>
            ) : null}
          </Card>
        </div>
      </div>
      <p className="text-xs text-slate-400">Firebase status: <StatusBadge status="NOT_SET" /> not configured in this environment. The mock adapter implements the same interface; see docs/authentication-flow.md.</p>

      <ConfirmDialog
        open={confirmAction === "signout"}
        title="Sign out?"
        body="Your current session will be revoked on the server immediately. The session cookie will be cleared and the revoked session can never be used again."
        confirmLabel="Sign out"
        busy={busy}
        onConfirm={doSignOut}
        onCancel={() => setConfirmAction(null)}
      />
      <ConfirmDialog
        open={confirmAction === "revoke-all"}
        title="Revoke all your sessions?"
        body="Every active session for your account — including this one — will be revoked on the server and downstream services will be notified via sync events. You will be signed out."
        confirmLabel="Revoke all sessions"
        busy={busy}
        onConfirm={doRevokeAll}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
