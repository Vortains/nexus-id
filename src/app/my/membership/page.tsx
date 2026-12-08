"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { NotSignedIn } from "@/components/consumer-shell";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorState, LoadingState } from "@/components/ui/states";

interface MeUserEntitlement { code: string; label: string; service: string; grantedBy: string }
interface OverviewData {
  user: {
    id: string; displayName: string; tier: number; identityStatus: string;
    entitlements: MeUserEntitlement[];
  };
  tier: { tier: number; nextTier: number | null; requirements: { key: string; label: string; satisfied: boolean }[] };
}

interface TierDef {
  tier: number;
  name: string;
  tagline: string;
  benefits: { code: string; label: string }[];
}

const TIERS: TierDef[] = [
  {
    tier: 0,
    name: "Guest",
    tagline: "Browse the ecosystem without an account.",
    benefits: [
      { code: "BASIC_BROWSING", label: "Basic browsing across DramaHits, PasarGames.id, and diCBN" },
    ],
  },
  {
    tier: 1,
    name: "Public Account",
    tagline: "A verified WhatsApp or email identity unlocks a personal account.",
    benefits: [
      { code: "BASIC_BROWSING", label: "Basic browsing across DramaHits, PasarGames.id, and diCBN" },
      { code: "WATCHLIST", label: "Personal watchlist on DramaHits" },
      { code: "GAME_UID_LINK", label: "Game UID linking on PasarGames.id" },
      { code: "TX_HISTORY", label: "Transaction history" },
      { code: "LOYALTY", label: "Loyalty points and rewards" },
    ],
  },
  {
    tier: 2,
    name: "CBN Fiber Customer",
    tagline: "A server-verified, active CBN fiber subscription unlocks the full ecosystem.",
    benefits: [
      { code: "BASIC_BROWSING", label: "Basic browsing across DramaHits, PasarGames.id, and diCBN" },
      { code: "WATCHLIST", label: "Personal watchlist on DramaHits" },
      { code: "GAME_UID_LINK", label: "Game UID linking on PasarGames.id" },
      { code: "TX_HISTORY", label: "Transaction history" },
      { code: "LOYALTY", label: "Loyalty points and rewards" },
      { code: "CROSS_PLATFORM_SSO", label: "Cross-platform single sign-on" },
      { code: "DRAMAHITS_VIP", label: "DramaHits VIP access" },
      { code: "PASARGAMES_EXCLUSIVE", label: "PasarGames.id exclusive offers" },
      { code: "SPEED_BOOST_50", label: "50 Mbps speed boost on diCBN fiber" },
    ],
  },
];

export default function MyMembershipPage() {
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

  const activeCodes = new Set(data?.user.entitlements.map((e) => e.code) ?? []);
  // Prefer the server-provided label for an active entitlement when present.
  const activeLabel = (code: string, fallback: string) =>
    data?.user.entitlements.find((e) => e.code === code)?.label ?? fallback;
  const currentTier = data?.tier.tier ?? currentUser.tier;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">Membership &amp; Benefits</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">What each NEXUS-ID tier unlocks across the ecosystem, and what you need for the next one.</p>
      </div>

      <div role="note" className="rounded-lg border border-navy-100 bg-white px-4 py-3 text-sm text-slate-600 shadow-sm">
        Your tier is derived automatically by the server from your verified identity and CBN subscription. It cannot be set manually.
      </div>

      {error && !data ? <Card><ErrorState message={error} onRetry={load} /></Card> : null}
      {error && data ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {!data && !error ? <Card><LoadingState label="Loading your membership..." /></Card> : null}

      {data ? (
        <>
          <div className="grid gap-6 lg:grid-cols-3">
            {TIERS.map((t) => {
              const isCurrent = t.tier === currentTier;
              return (
                <Card key={t.tier} className={isCurrent ? "border-accent-500 ring-2 ring-accent-100" : ""}>
                  <CardHeader
                    title={`Tier ${t.tier} — ${t.name}`}
                    subtitle={t.tagline}
                    action={isCurrent ? <Badge tone="green">Your current tier</Badge> : undefined}
                  />
                  <CardBody>
                    <ul className="space-y-2 text-sm">
                      {t.benefits.map((b) => {
                        const active = activeCodes.has(b.code);
                        return (
                          <li key={b.code} className="flex items-start justify-between gap-3">
                            <span className={active ? "text-navy-900" : "text-slate-500"}>
                              <span aria-hidden className={active ? "text-emerald-600" : "text-slate-300"}>{active ? "✓" : "○"}</span>{" "}
                              {activeLabel(b.code, b.label)}
                            </span>
                            {active ? <Badge tone="green">Active</Badge> : <Badge tone="slate">Locked</Badge>}
                          </li>
                        );
                      })}
                    </ul>
                  </CardBody>
                </Card>
              );
            })}
          </div>

          <Card>
            <CardHeader
              title={data.tier.nextTier !== null ? `Requirements to unlock Tier ${data.tier.nextTier}` : "Highest tier reached"}
              subtitle={data.tier.nextTier !== null ? "Checked by the server against your verified identity" : "You already hold every tier the ecosystem offers"}
            />
            <CardBody>
              {data.tier.nextTier !== null ? (
                <ul className="space-y-2 text-sm">
                  {data.tier.requirements.map((r) => (
                    <li key={r.key} className="flex items-start gap-2">
                      <span aria-hidden className={r.satisfied ? "text-emerald-600" : "text-slate-400"}>{r.satisfied ? "✓" : "○"}</span>
                      <span className={r.satisfied ? "text-navy-900" : "text-slate-600"}>
                        {r.label}
                        {r.satisfied ? <span className="sr-only"> (satisfied)</span> : <span className="sr-only"> (pending)</span>}
                        {r.satisfied ? <Badge tone="green">Done</Badge> : <> <Badge tone="amber">Pending</Badge></>}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-600">Tier 2 is the highest tier. Keep your CBN subscription active and server-verified to keep these benefits — if the CBN relationship is suspended, the server automatically returns the account to Tier 1.</p>
              )}
              <p className="mt-4 border-t border-navy-50 pt-3 text-xs text-slate-500">
                Entitlements marked Active above come from the live entitlement set on your account, not from this explainer. If a benefit is not in that set, it is not granted — regardless of what any page or session snapshot claims.
              </p>
            </CardBody>
          </Card>
        </>
      ) : null}
    </div>
  );
}
