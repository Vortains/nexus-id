"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { NotSignedIn } from "@/components/consumer-shell";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface MeProvider { type: string; verified: boolean; externalIdMasked: string }
interface MeUser {
  id: string; displayName: string; phone: string | null; email: string | null;
  identityStatus: string; role: string; tier: number;
  providers: MeProvider[];
  cbnCustomer: { status: string; verifiedByServer: boolean; externalRef: string } | null;
  consentSummary: Record<string, string>;
  entitlements: { code: string; label: string; service: string; grantedBy: string }[];
  createdAt: string; lastActivityAt: string | null;
  activeSession: { id: string; authMethod: string; createdAt: string; expiresAt: string } | null;
}

type ProviderType = "WHATSAPP" | "EMAIL" | "CBN_ID" | "GUEST_DEVICE";

export default function MyAccountsPage() {
  const { currentUser, refreshSession, bumpRefresh } = useDemo();
  const [user, setUser] = useState<MeUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // WhatsApp link flow
  const [waPhone, setWaPhone] = useState("");
  const [waCode, setWaCode] = useState("");
  const [waDemoCode, setWaDemoCode] = useState<string | null>(null);
  const [waStage, setWaStage] = useState<"idle" | "requested">("idle");

  // Email / CBN link flows
  const [email, setEmail] = useState("");
  const [emailStage, setEmailStage] = useState<"idle" | "requested">("idle");
  const [emailDemoToken, setEmailDemoToken] = useState<string | null>(null);
  const [emailToken, setEmailToken] = useState("");
  const [cbnId, setCbnId] = useState("");
  const [cbnResult, setCbnResult] = useState<{ active: boolean; reason: string } | null>(null);

  const [pendingUnlink, setPendingUnlink] = useState<{ type: ProviderType; label: string } | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<{ user: MeUser }>("/api/me/profile")
      .then((r) => setUser(r.user))
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => { if (currentUser) load(); }, [currentUser, load]);

  if (!currentUser) return <NotSignedIn />;

  const provider = (type: ProviderType) => user?.providers.find((p) => p.type === type);
  const guest = provider("GUEST_DEVICE");
  const whatsapp = provider("WHATSAPP");
  const emailProvider = provider("EMAIL");
  const cbn = provider("CBN_ID");

  const afterMutation = (message: string) => {
    setNotice(message);
    load();
    refreshSession();
    bumpRefresh();
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Request failed."); }
    finally { setBusy(false); }
  };

  const sendCode = () => run(async () => {
    const res = await api<{ demoCode: string | null; expiresInSeconds: number }>("/api/auth/otp/request", {
      method: "POST", body: JSON.stringify({ phone: waPhone }),
    });
    setWaDemoCode(res.demoCode);
    setWaStage("requested");
    setNotice(`Verification code sent. It expires in ${Math.round(res.expiresInSeconds / 60)} minutes.`);
  });

  const verifyAndLink = () => run(async () => {
    const res = await api<{ user: MeUser; tier: number; alreadyLinked: boolean }>("/api/me/link/whatsapp", {
      method: "POST", body: JSON.stringify({ phone: waPhone, code: waCode }),
    });
    setWaStage("idle"); setWaCode(""); setWaDemoCode(null);
    afterMutation(res.alreadyLinked ? "WhatsApp was already linked to your account." : `WhatsApp linked. You are now Tier ${res.tier}.`);
  });

  // V4 (F-07): linking is two steps — request a single-use verification
  // token (delivery simulated), then consume it to complete the link.
  const linkEmail = () => run(async () => {
    const res = await api<{ tokenIssued?: boolean; alreadyLinked?: boolean; demoToken: string | null; expiresInSeconds?: number }>("/api/me/link/email", {
      method: "POST", body: JSON.stringify({ email }),
    });
    if (res.alreadyLinked) {
      afterMutation("That email was already linked to your account.");
      return;
    }
    setEmailDemoToken(res.demoToken);
    setEmailToken("");
    setEmailStage("requested");
    setNotice("Verification link issued (delivery simulated). Open it within 15 minutes to complete the link — it is single-use.");
  });

  const verifyLinkEmail = (tokenOverride?: string) => run(async () => {
    const res = await api<{ user: MeUser; tier: number; alreadyLinked: boolean; simulated: boolean }>("/api/me/link/email/verify", {
      method: "POST", body: JSON.stringify({ email, token: tokenOverride ?? emailToken }),
    });
    setEmail(""); setEmailToken(""); setEmailDemoToken(null); setEmailStage("idle");
    afterMutation(res.alreadyLinked ? "That email was already linked to your account." : `Email verified and linked. You are now Tier ${res.tier}.`);
  });

  const linkCbn = () => run(async () => {
    const res = await api<{ user: MeUser; verification: { active: boolean; reason: string }; tier: number }>("/api/me/link/cbn", {
      method: "POST", body: JSON.stringify({ cbnId }),
    });
    setCbnResult(res.verification);
    setCbnId("");
    afterMutation(res.verification.active
      ? `CBN ID linked and verified by the server. Tier 2 unlocked — you are now Tier ${res.tier}.`
      : `CBN ID linked. ${res.verification.reason}`);
  });

  const doUnlink = () => {
    const target = pendingUnlink;
    if (!target) return;
    void run(async () => {
      const res = await api<{ user: MeUser; tier: number; unlinked: string }>("/api/me/unlink", {
        method: "POST", body: JSON.stringify({ providerType: target.type }),
      });
      setPendingUnlink(null);
      if (target.type === "CBN_ID") setCbnResult(null);
      afterMutation(`${target.label} unlinked. You are now Tier ${res.tier}.`);
    });
  };

  const statusFor = (p: MeProvider | undefined) => (
    p ? (
      <span className="flex items-center gap-2">
        <Badge tone="green">Linked</Badge>
        {p.verified ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Not verified</Badge>}
      </span>
    ) : <Badge tone="slate">Not linked</Badge>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">Connected Accounts</h1>
        <p className="mt-1 text-sm text-slate-500">Link additional sign-in methods to this one identity. Linking more verified providers can raise your tier.</p>
      </div>

      {notice ? <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}
      {error && user ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {error && !user ? <Card><ErrorState message={error} onRetry={load} /></Card> : null}
      {!user && !error ? <Card><LoadingState label="Loading connected accounts..." /></Card> : null}

      {user ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-3">
            <Card>
              <CardHeader title="WhatsApp" subtitle="Phone-based sign-in via OTP" action={statusFor(whatsapp)} />
              <CardBody className="space-y-4">
                {whatsapp ? (
                  <>
                    <p className="text-sm text-slate-600">Linked number: <span className="font-medium text-navy-900">{whatsapp.externalIdMasked}</span></p>
                    <Button variant="danger" disabled={busy} onClick={() => setPendingUnlink({ type: "WHATSAPP", label: "WhatsApp" })}>Unlink</Button>
                  </>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="link-wa-phone">WhatsApp phone number</Label>
                      <Input id="link-wa-phone" value={waPhone} onChange={(e) => setWaPhone(e.target.value)} autoComplete="tel" placeholder="0812 3456 7890" />
                    </div>
                    {waStage === "idle" ? (
                      <Button onClick={sendCode} disabled={busy || !waPhone.trim()}>Send code</Button>
                    ) : (
                      <div className="space-y-3">
                        {waDemoCode ? (
                          <p className="rounded-md bg-navy-900 px-3 py-2 font-mono text-sm text-white">
                            DEMO ONLY — code: {waDemoCode}
                          </p>
                        ) : null}
                        <div>
                          <Label htmlFor="link-wa-code">Verification code</Label>
                          <Input id="link-wa-code" value={waCode} onChange={(e) => setWaCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button onClick={verifyAndLink} disabled={busy || waCode.length !== 6}>Verify &amp; link</Button>
                          <Button variant="secondary" onClick={sendCode} disabled={busy}>Resend code</Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Email" subtitle="Magic-link sign-in" action={statusFor(emailProvider)} />
              <CardBody className="space-y-4">
                {emailProvider ? (
                  <>
                    <p className="text-sm text-slate-600">Linked email: <span className="font-medium text-navy-900">{emailProvider.externalIdMasked}</span></p>
                    <Button variant="danger" disabled={busy} onClick={() => setPendingUnlink({ type: "EMAIL", label: "Email" })}>Unlink</Button>
                  </>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="link-email">Email address</Label>
                      <Input id="link-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.id" />
                    </div>
                    <p className="text-xs text-slate-500">Delivery is simulated in this demo — no email is actually sent. The link itself is real: single-use, expiring, and required before the address counts as verified (V4, F-07).</p>
                    <Button onClick={linkEmail} disabled={busy || !email.trim()}>Link email</Button>
                    {emailStage === "requested" ? (
                      <div className="space-y-3 rounded-md border border-navy-100 bg-navy-50/50 px-3 py-3">
                        {emailDemoToken ? (
                          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2" data-testid="demo-email-token">
                            <p className="text-xs font-semibold text-red-800">DEMO ONLY — simulated mailbox delivery</p>
                            <p className="mt-1 break-all font-mono text-[11px] text-red-900">{emailDemoToken}</p>
                          </div>
                        ) : null}
                        <div>
                          <Label htmlFor="link-email-token">Verification token (from the email link)</Label>
                          <Input id="link-email-token" value={emailToken} onChange={(e) => setEmailToken(e.target.value)} placeholder="Paste the token from the link" autoComplete="one-time-code" />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {emailDemoToken ? (
                            <Button onClick={() => verifyLinkEmail(emailDemoToken)} disabled={busy} data-testid="email-open-link">Open the magic link (simulated)</Button>
                          ) : null}
                          <Button variant="secondary" onClick={() => verifyLinkEmail()} disabled={busy || emailToken.trim().length < 16}>Verify pasted token</Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="CBN ID" subtitle="diCBN fiber customer identity" action={statusFor(cbn)} />
              <CardBody className="space-y-4">
                {cbn ? (
                  <>
                    <p className="text-sm text-slate-600">Linked CBN ID: <span className="font-mono text-xs font-medium text-navy-900">{cbn.externalIdMasked}</span></p>
                    {user.cbnCustomer ? (
                      <p className="text-xs text-slate-500">Customer status: {user.cbnCustomer.status} · {user.cbnCustomer.verifiedByServer ? "Verified by server" : "Not server-verified"}</p>
                    ) : null}
                    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      Unlinking CBN also terminates the CBN customer relationship on this identity and removes your Tier 2 benefits.
                    </p>
                    <Button variant="danger" disabled={busy} onClick={() => setPendingUnlink({ type: "CBN_ID", label: "CBN ID" })}>Unlink</Button>
                  </>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="link-cbn-id">CBN customer ID</Label>
                      <Input id="link-cbn-id" value={cbnId} onChange={(e) => setCbnId(e.target.value)} placeholder="CBN-12345678" />
                    </div>
                    <p className="text-xs text-slate-500">The server verifies the subscription status itself — the browser cannot claim a verified CBN relationship.</p>
                    <Button onClick={linkCbn} disabled={busy || !cbnId.trim()}>Link CBN ID</Button>
                    {cbnResult ? (
                      <div role="status" className={`rounded-md px-3 py-2 text-xs ${cbnResult.active ? "border border-emerald-200 bg-emerald-50 text-emerald-800" : "border border-amber-200 bg-amber-50 text-amber-900"}`}>
                        <p>{cbnResult.reason}</p>
                        {cbnResult.active ? <p className="mt-1 font-medium">Tier 2 unlocked — CBN Fiber Customer benefits are now active.</p> : null}
                      </div>
                    ) : null}
                  </div>
                )}
              </CardBody>
            </Card>
          </div>

          {guest ? (
            <Card>
              <CardHeader title="Guest device" subtitle="Pseudonymous device identifier from guest browsing" action={statusFor(guest)} />
              <CardBody className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600">Device: <span className="font-medium text-navy-900">{guest.externalIdMasked}</span></p>
                <Button variant="danger" disabled={busy} onClick={() => setPendingUnlink({ type: "GUEST_DEVICE", label: "Guest device" })}>Unlink</Button>
              </CardBody>
            </Card>
          ) : null}

          <p className="text-xs text-slate-500">You cannot unlink your last remaining sign-in method — the server rejects that request so you are never locked out of your own account.</p>
        </div>
      ) : null}

      <ConfirmDialog
        open={!!pendingUnlink}
        title={`Unlink ${pendingUnlink?.label ?? "provider"}?`}
        body={pendingUnlink?.type === "CBN_ID"
          ? "This provider will be removed from your identity. Unlinking CBN also terminates the CBN customer relationship on this identity and removes your Tier 2 benefits, which the server recalculates immediately."
          : "This provider will be removed from your identity and can no longer be used to sign in. Your tier is recalculated by the server immediately. You can link it again later."}
        confirmLabel="Unlink"
        busy={busy}
        onConfirm={doUnlink}
        onCancel={() => setPendingUnlink(null)}
      />
    </div>
  );
}
