"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { NotSignedIn } from "@/components/consumer-shell";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { ErrorState, LoadingState } from "@/components/ui/states";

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

const PROVIDER_LABELS: Record<string, string> = {
  GUEST_DEVICE: "Guest device", WHATSAPP: "WhatsApp", EMAIL: "Email", CBN_ID: "CBN ID",
};

export default function MyProfilePage() {
  const { currentUser, refreshSession, bumpRefresh } = useDemo();
  const [user, setUser] = useState<MeUser | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api<{ user: MeUser }>("/api/me/profile")
      .then((r) => { setUser(r.user); setDisplayName(r.user.displayName); })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => { if (currentUser) load(); }, [currentUser, load]);

  if (!currentUser) return <NotSignedIn />;

  const emailProvider = user?.providers.find((p) => p.type === "EMAIL");
  const phoneProvider = user?.providers.find((p) => p.type === "WHATSAPP");

  const save = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await api<{ user: MeUser }>("/api/me/profile", {
        method: "PATCH", body: JSON.stringify({ displayName: displayName.trim() }),
      });
      setUser(res.user);
      setDisplayName(res.user.displayName);
      setNotice("Profile saved. Your display name has been updated.");
      refreshSession();
      bumpRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your profile.");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">My Profile</h1>
        <p className="mt-1 text-sm text-slate-500">The details attached to your NEXUS-ID. Only your display name can be changed here.</p>
      </div>

      {notice ? <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}
      {error && user ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {error && !user ? <Card><ErrorState message={error} onRetry={load} /></Card> : null}
      {!user && !error ? <Card><LoadingState label="Loading your profile..." /></Card> : null}

      {user ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Edit profile" subtitle="Your display name is shown across diCBN, DramaHits, and PasarGames.id" />
            <CardBody className="space-y-4">
              <form
                onSubmit={(e) => { e.preventDefault(); void save(); }}
                className="space-y-4"
              >
                <div>
                  <Label htmlFor="profile-display-name">Display name</Label>
                  <Input
                    id="profile-display-name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    autoComplete="name"
                    placeholder="Your name"
                  />
                </div>
                <Button type="submit" disabled={busy || !displayName.trim() || displayName.trim() === user.displayName}>
                  {busy ? "Saving…" : "Save"}
                </Button>
              </form>
              <div className="rounded-md border border-navy-100 bg-navy-50/60 px-3 py-2 text-xs text-slate-600">
                Your tier, role, and verification status are managed by the server from your verified identity and CBN subscription. They cannot be edited here — any attempt to submit them is rejected by the server.
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Account record" subtitle="Read-only details verified by the server" />
            <CardBody className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Email</span>
                <span className="flex items-center gap-2 text-navy-900">
                  {user.email ?? "Not provided"}
                  {user.email && emailProvider?.verified ? <Badge tone="green">Verified</Badge> : null}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Phone</span>
                <span className="flex items-center gap-2 text-navy-900">
                  {user.phone ?? "Not provided"}
                  {user.phone && phoneProvider?.verified ? <Badge tone="green">Verified</Badge> : null}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">CBN customer identity</span>
                {user.cbnCustomer ? (
                  <span className="flex items-center gap-2 text-navy-900">
                    <span className="font-mono text-xs">{user.cbnCustomer.externalRef}</span>
                    <StatusBadge status={user.cbnCustomer.status} />
                  </span>
                ) : <span className="text-navy-900">Not linked</span>}
              </div>
              {user.cbnCustomer ? (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-500">CBN verified by server</span>
                  {user.cbnCustomer.verifiedByServer ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Not verified</Badge>}
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Account status</span>
                <StatusBadge status={user.identityStatus} />
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Role</span>
                <Badge tone={user.role === "ADMIN" ? "amber" : "navy"}>{user.role}</Badge>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Tier</span>
                <Badge tone={user.tier === 2 ? "green" : user.tier === 1 ? "blue" : "slate"}>Tier {user.tier}</Badge>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Member since</span>
                <span className="text-navy-900">{fmtDate(user.createdAt)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Last activity</span>
                <span className="text-navy-900">{fmtDate(user.lastActivityAt)}</span>
              </div>
            </CardBody>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader title="Linked providers" subtitle="Sign-in methods attached to this identity" />
            <CardBody>
              {user.providers.length === 0 ? (
                <p className="text-sm text-slate-500">No providers linked yet.</p>
              ) : (
                <ul className="divide-y divide-navy-50">
                  {user.providers.map((p) => (
                    <li key={p.type} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="text-sm font-medium text-navy-900">{PROVIDER_LABELS[p.type] ?? p.type.replace(/_/g, " ")}</p>
                        <p className="text-xs text-slate-500">{p.externalIdMasked}</p>
                      </div>
                      {p.verified ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Not verified</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
