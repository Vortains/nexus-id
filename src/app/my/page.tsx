"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, fmtDate } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { NotSignedIn } from "@/components/consumer-shell";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { ErrorState, Skeleton } from "@/components/ui/states";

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
interface OverviewData {
  user: MeUser;
  tier: { tier: number; nextTier: number | null; requirements: { key: string; label: string; satisfied: boolean }[] };
  activity: { id: string; eventType: string; status: string; detail: string; createdAt: string; actor: string }[];
  notifications: { id: string; eventType: string; status: string; detail: string; createdAt: string }[];
  sessionsSummary: { active: number; expired: number; revoked: number };
}

const TIER_LABELS: Record<number, string> = { 0: "Guest", 1: "Public Account", 2: "CBN Fiber Customer" };
const PROVIDER_LABELS: Record<string, string> = {
  GUEST_DEVICE: "Guest device", WHATSAPP: "WhatsApp", EMAIL: "Email", CBN_ID: "CBN ID",
};

function humanize(value: string): string {
  return value.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export default function MyOverviewPage() {
  const { currentUser } = useDemo();
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<OverviewData>("/api/me/overview")
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => { if (currentUser) load(); }, [currentUser, load]);

  if (!currentUser) return <NotSignedIn />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">Welcome back, {data?.user.displayName ?? currentUser.displayName}</h1>
        <p className="mt-1 text-sm text-slate-500">Your personal NEXUS-ID overview — identity, tier, linked accounts, and recent activity in one place.</p>
      </div>

      {error && !data ? <Card><ErrorState message={error} onRetry={load} /></Card> : null}
      {error && data ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}

      {!data && !error ? (
        <div role="status" aria-label="Loading overview" className="grid gap-6 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-lg border border-navy-100 bg-white px-5 py-4 shadow-sm">
              <Skeleton className="h-4 w-1/3" /><Skeleton className="mt-3 h-4 w-2/3" /><Skeleton className="mt-2 h-4 w-1/2" />
            </div>
          ))}
        </div>
      ) : null}

      {data ? (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Profile summary" subtitle="Your core identity record" action={<StatusBadge status={data.user.identityStatus} />} />
              <CardBody className="space-y-2 text-sm">
                <div className="flex justify-between gap-4"><span className="text-slate-500">Name</span><span className="font-medium text-navy-900">{data.user.displayName}</span></div>
                <div className="flex justify-between gap-4"><span className="text-slate-500">Identity status</span><StatusBadge status={data.user.identityStatus} /></div>
                <div className="flex justify-between gap-4"><span className="text-slate-500">Member since</span><span className="text-navy-900">{fmtDate(data.user.createdAt)}</span></div>
                <div className="flex justify-between gap-4"><span className="text-slate-500">Phone</span><span className="text-navy-900">{data.user.phone ? "Provided" : "Not provided"}</span></div>
                <div className="flex justify-between gap-4"><span className="text-slate-500">Email</span><span className="text-navy-900">{data.user.email ? "Provided" : "Not provided"}</span></div>
                <div className="flex justify-between gap-4"><span className="text-slate-500">Last activity</span><span className="text-navy-900">{fmtDate(data.user.lastActivityAt)}</span></div>
                <p className="pt-1 text-xs text-slate-500">
                  <Link href="/my/profile" className="font-medium text-accent-700 hover:underline">View and edit your profile</Link>
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Current tier" subtitle="Derived automatically by the server" action={<Badge tone={data.user.tier === 2 ? "green" : data.user.tier === 1 ? "blue" : "slate"}>Tier {data.user.tier}</Badge>} />
              <CardBody className="space-y-3">
                <p className="text-sm text-navy-900"><span className="font-semibold">Tier {data.tier.tier}</span> — {TIER_LABELS[data.tier.tier] ?? "Account"}</p>
                {data.tier.nextTier !== null ? (
                  <>
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Requirements for Tier {data.tier.nextTier}</p>
                    <ul className="space-y-1.5 text-sm">
                      {data.tier.requirements.map((r) => (
                        <li key={r.key} className="flex items-start gap-2">
                          <span aria-hidden className={r.satisfied ? "text-emerald-600" : "text-slate-400"}>{r.satisfied ? "✓" : "○"}</span>
                          <span className={r.satisfied ? "text-navy-900" : "text-slate-600"}>{r.label}{r.satisfied ? <span className="sr-only"> (satisfied)</span> : <span className="sr-only"> (pending)</span>}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="text-sm text-slate-600">You are on the highest tier. All ecosystem benefits are unlocked.</p>
                )}
                <p className="text-xs text-slate-500">
                  <Link href="/my/membership" className="font-medium text-accent-700 hover:underline">See membership &amp; benefits</Link>
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Linked providers" subtitle="Ways you can sign in to this identity" />
              <CardBody>
                {data.user.providers.length === 0 ? (
                  <p className="text-sm text-slate-500">No providers linked yet.</p>
                ) : (
                  <ul className="divide-y divide-navy-50">
                    {data.user.providers.map((p) => (
                      <li key={p.type} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div>
                          <p className="text-sm font-medium text-navy-900">{PROVIDER_LABELS[p.type] ?? humanize(p.type)}</p>
                          <p className="text-xs text-slate-500">{p.externalIdMasked}</p>
                        </div>
                        {p.verified ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Not verified</Badge>}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="pt-2 text-xs text-slate-500">
                  <Link href="/my/accounts" className="font-medium text-accent-700 hover:underline">Manage connected accounts</Link>
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Entitlements" subtitle="Benefits active on this account right now" />
              <CardBody>
                {data.user.entitlements.length === 0 ? (
                  <p className="text-sm text-slate-500">No entitlements are active yet.</p>
                ) : (
                  <ul className="flex flex-wrap gap-2" aria-label="Active entitlements">
                    {data.user.entitlements.map((e) => (
                      <li key={e.code}><Badge tone="blue">{e.label}</Badge></li>
                    ))}
                  </ul>
                )}
                <dl className="mt-3 space-y-1 text-xs text-slate-500">
                  {data.user.entitlements.map((e) => (
                    <div key={`${e.code}-detail`} className="flex justify-between gap-4">
                      <dt className="font-medium text-navy-900">{e.label}</dt>
                      <dd>{e.service} · via {humanize(e.grantedBy)}</dd>
                    </div>
                  ))}
                </dl>
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardBody className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600">
                <span className="font-semibold text-navy-900">{data.sessionsSummary.active}</span> active session{data.sessionsSummary.active === 1 ? "" : "s"}
                {" "}· {data.sessionsSummary.expired} expired · {data.sessionsSummary.revoked} revoked
              </p>
              <Link href="/my/security" className="text-sm font-medium text-accent-700 hover:underline">Review security &amp; sessions</Link>
            </CardBody>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Security notifications" subtitle="Events that may need your attention" />
              <CardBody>
                {data.notifications.length === 0 ? (
                  <p className="text-sm text-slate-500">No security notifications</p>
                ) : (
                  <ul className="divide-y divide-navy-50">
                    {data.notifications.map((n) => (
                      <li key={n.id} className="py-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm font-medium text-navy-900">{humanize(n.eventType)}</p>
                          <StatusBadge status={n.status} />
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">{n.detail}</p>
                        <p className="text-xs text-slate-400">{fmtDate(n.createdAt)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Recent activity" subtitle="Latest events on your account" />
              <CardBody>
                {data.activity.length === 0 ? (
                  <p className="text-sm text-slate-500">No activity recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-navy-50">
                    {data.activity.map((a) => (
                      <li key={a.id} className="py-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm font-medium text-navy-900">{humanize(a.eventType)}</p>
                          <StatusBadge status={a.status} />
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">{a.detail}</p>
                        <p className="text-xs text-slate-400">{fmtDate(a.createdAt)} · by {a.actor}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
