"use client";

import { useCallback, useEffect, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { NotSignedIn } from "@/components/consumer-shell";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";

interface EcosystemData {
  tier: number;
  identity: {
    userId: string;
    displayName: string;
    identityStatus: string;
    providers: string[];
  };
  dicbn: {
    customerStatus: string;
    externalRef: string | null;
    verifiedByServer: boolean;
    verifiedAt: string | null;
    speedBoostActive: boolean;
    ssoEligible: boolean;
    simulated: true;
  };
  dramahits: {
    vipActive: boolean;
    watchlistEnabled: boolean;
    watchlist: { id: string; title: string }[];
    simulated: true;
  };
  pasargames: {
    gameUid: string | null;
    exclusiveBenefitsActive: boolean;
    gamePassEligible: boolean;
    purchases: { item: string; amountIdr: number; simulated: boolean }[];
    simulated: true;
  };
  entitlements: { code: string; label: string; service: string; grantedBy: string }[];
}

function fmtIdr(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function tierTone(tier: number): string {
  if (tier === 2) return "green";
  if (tier === 1) return "blue";
  return "slate";
}

function tierLabel(tier: number): string {
  if (tier === 2) return "Tier 2 · CBN Subscriber";
  if (tier === 1) return "Tier 1 · Registered";
  return "Tier 0 · Guest";
}

function dramaAccessMessage(tier: number): string {
  if (tier >= 2) return "Full access: your Tier 2 identity unlocks the complete DramaHits VIP catalog.";
  if (tier === 1) return "Tier 1 access: watchlist and viewing preferences are enabled. The VIP catalog requires Tier 2.";
  return "Basic browsing only: sign up to Tier 1 to unlock the watchlist and viewing preferences.";
}

function gamePassReason(data: EcosystemData): string {
  if (!data.pasargames.gameUid) {
    return "No Game UID yet — link a registered account first, and Tier 2 (active, server-verified CBN) grants the PASARGAMES_EXCLUSIVE entitlement.";
  }
  if (!data.pasargames.exclusiveBenefitsActive) {
    return "The PASARGAMES_EXCLUSIVE entitlement is not active — it is granted by an active, server-verified CBN relationship (Tier 2).";
  }
  return "Game Pass is not eligible for this identity right now.";
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</span>
      <span className="flex items-center gap-2 text-sm text-navy-900">{children}</span>
    </div>
  );
}

function ServiceNav() {
  return (
    <nav aria-label="Ecosystem services" className="flex flex-wrap gap-2">
      <a
        href="#dicbn"
        className="rounded-md border border-sky-200 bg-sky-50 px-3.5 py-2 text-sm font-medium text-sky-900 transition-colors hover:bg-sky-100"
      >
        Open diCBN
      </a>
      <a
        href="#dramahits"
        className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-medium text-rose-900 transition-colors hover:bg-rose-100"
      >
        Open DramaHits
      </a>
      <a
        href="#pasargames"
        className="rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-900 transition-colors hover:bg-emerald-100"
      >
        Open PasarGames.id
      </a>
    </nav>
  );
}

function PageTitle() {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-navy-950">DIGDAYA Ecosystem</h1>
      <p className="mt-1 max-w-3xl text-sm text-slate-500">
        diCBN, DramaHits, and PasarGames.id all read the same NEXUS-ID identity and its centrally
        derived entitlements. Nothing is stored per service — each service view below is computed
        from the single central identity record.
      </p>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-6">
      <PageTitle />
      <div role="status" aria-label="Loading ecosystem state" className="space-y-6">
        <Card>
          <CardBody className="flex items-center gap-4">
            <Skeleton className="h-12 w-12 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <Skeleton className="h-9 w-28" />
          </CardBody>
        </Card>
        {["diCBN", "DramaHits", "PasarGames.id"].map((label) => (
          <Card key={label}>
            <CardHeader title={label} subtitle="Loading service state…" />
            <CardBody className="space-y-3">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-3/5" />
            </CardBody>
          </Card>
        ))}
      </div>
    </div>
  );
}

export default function EcosystemPage() {
  const { currentUser, refreshSession } = useDemo();
  const [data, setData] = useState<EcosystemData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [ssoNotice, setSsoNotice] = useState(false);

  const load = useCallback(() => {
    setError(null);
    setRefreshing(true);
    api<EcosystemData>("/api/me/ecosystem")
      .then((d) => {
        setData(d);
        refreshSession();
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setRefreshing(false));
    // refreshSession is stable enough for this demo page; including it would
    // retrigger the fetch whenever the session context re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (currentUser) load();
  }, [currentUser, load]);

  if (!currentUser) return <NotSignedIn />;

  if (error && !data) {
    return (
      <div className="space-y-6">
        <PageTitle />
        <Card>
          <ErrorState message={error} onRetry={load} />
        </Card>
      </div>
    );
  }
  if (!data) return <LoadingSkeleton />;

  const { identity, dicbn, dramahits, pasargames } = data;
  const initial = (identity.displayName.trim().charAt(0) || "N").toUpperCase();

  return (
    <div className="space-y-6">
      <PageTitle />

      {/* Pinned identity-continuity bar: stays visible while moving between services. */}
      <div className="sticky top-4 z-10">
        <Card className="border-navy-200 shadow-md">
          <CardBody>
            <div className="flex flex-wrap items-center gap-4">
              <span
                aria-hidden
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-navy-800 text-lg font-bold text-white"
              >
                {initial}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-base font-semibold text-navy-950">{identity.displayName}</p>
                  <StatusBadge status={identity.identityStatus} />
                  <Badge tone={tierTone(data.tier)}>{tierLabel(data.tier)}</Badge>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  Same signed-in identity in every service — no separate logins.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Providers</span>
                  {identity.providers.length > 0 ? (
                    identity.providers.map((p) => (
                      <Badge key={p} tone="slate">
                        {p}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-slate-500">No linked providers</span>
                  )}
                </div>
              </div>
              <div className="flex flex-col items-start gap-2 sm:items-end">
                <Button variant="secondary" onClick={load} disabled={refreshing}>
                  {refreshing ? "Refreshing…" : "Refresh state"}
                </Button>
                <p className="max-w-xs text-[11px] leading-snug text-slate-500 sm:text-right">
                  State is derived at read time: if your tier drops — for example when a CBN
                  relationship is suspended — every service below reflects it immediately on refresh.
                </p>
              </div>
            </div>
            {error ? (
              <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                Refresh failed: {error} Showing the last loaded state.{" "}
                <button onClick={load} className="font-medium underline">
                  Retry
                </button>
              </p>
            ) : null}
          </CardBody>
        </Card>
      </div>

      <ServiceNav />

      {/* ── 1. diCBN ─────────────────────────────────────────────── */}
      <section id="dicbn" aria-label="diCBN" className="scroll-mt-32">
        <Card className="overflow-hidden">
          <div className="h-1.5 bg-sky-500" aria-hidden />
          <CardHeader
            title="diCBN"
            subtitle="Internet service — your CBN customer relationship, verified centrally by NEXUS-ID"
            action={<Badge tone="amber">SIMULATED SERVICE</Badge>}
          />
          <CardBody className="space-y-2">
            <div className="divide-y divide-navy-50">
              <DetailRow label="CBN customer status">
                <StatusBadge status={dicbn.customerStatus} />
              </DetailRow>
              <DetailRow label="Customer ID">
                {dicbn.externalRef ? (
                  <span className="font-mono text-[13px]">{dicbn.externalRef}</span>
                ) : (
                  <span className="text-slate-500">Not linked</span>
                )}
              </DetailRow>
              <DetailRow label="Server verification">
                {dicbn.verifiedByServer ? (
                  <>
                    <Badge tone="green">Server verified</Badge>
                    <span className="text-xs text-slate-500">{fmtDate(dicbn.verifiedAt)}</span>
                  </>
                ) : (
                  <Badge tone="slate">Not server-verified</Badge>
                )}
              </DetailRow>
            </div>

            {dicbn.speedBoostActive ? (
              <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2.5 text-sm font-medium text-sky-900">
                +50 Mbps Speed Boost ACTIVE — granted by your Tier 2 CBN entitlement.
              </p>
            ) : (
              <p className="rounded-md border border-navy-100 bg-navy-50/60 px-3 py-2.5 text-sm text-slate-600">
                Speed Boost inactive — the +50 Mbps boost requires Tier 2: an active, server-verified
                CBN customer relationship.
              </p>
            )}

            {dicbn.customerStatus === "SUSPENDED" ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                Your CBN relationship is suspended, so Tier 2 entitlements are withdrawn centrally —
                DramaHits VIP and PasarGames exclusive benefits below are already off.
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 pt-2">
              {dicbn.ssoEligible ? (
                <Button onClick={() => setSsoNotice(true)}>Continue with NEXUS-ID SSO</Button>
              ) : null}
              <a
                href="#dramahits"
                className="inline-flex items-center justify-center rounded-md border border-navy-200 bg-white px-3.5 py-2 text-sm font-medium text-navy-900 transition-colors hover:bg-navy-50"
              >
                Open DramaHits
              </a>
              <a
                href="#pasargames"
                className="inline-flex items-center justify-center rounded-md border border-navy-200 bg-white px-3.5 py-2 text-sm font-medium text-navy-900 transition-colors hover:bg-navy-50"
              >
                Open PasarGames.id
              </a>
            </div>
            {dicbn.ssoEligible ? (
              ssoNotice ? (
                <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900">
                  SSO: you are already signed in as {identity.displayName} — no second login needed.
                  The same NEXUS-ID session carries across every DIGDAYA service.
                </p>
              ) : null
            ) : (
              <p className="text-sm text-slate-600">
                SSO is not available yet: Tier 1 registration (a verified WhatsApp or email provider)
                is required before single sign-on can carry this identity into the other services.
              </p>
            )}
          </CardBody>
        </Card>
      </section>

      {/* ── 2. DramaHits ─────────────────────────────────────────── */}
      <section id="dramahits" aria-label="DramaHits" className="scroll-mt-32">
        <Card className="overflow-hidden">
          <div className="h-1.5 bg-rose-500" aria-hidden />
          <CardHeader
            title="DramaHits"
            subtitle="Streaming — profile, VIP access, and watchlist derived from your NEXUS-ID tier"
            action={<Badge tone="amber">SIMULATED SERVICE</Badge>}
          />
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span
                aria-hidden
                className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-100 text-sm font-bold text-rose-800"
              >
                {initial}
              </span>
              <p className="text-sm font-medium text-navy-900">{identity.displayName}</p>
              <Badge tone={tierTone(data.tier)}>{tierLabel(data.tier)}</Badge>
            </div>

            {dramahits.vipActive ? (
              <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-900">
                DramaHits VIP — active (Tier 2 entitlement)
              </p>
            ) : (
              <p className="rounded-md border border-navy-100 bg-navy-50/60 px-3 py-2.5 text-sm text-slate-600">
                VIP locked — requires Tier 2 (an active, server-verified CBN relationship).
              </p>
            )}

            <p className="text-sm text-slate-600">{dramaAccessMessage(data.tier)}</p>

            <div>
              <h3 className="text-sm font-semibold text-navy-900">Watchlist</h3>
              {dramahits.watchlistEnabled ? (
                dramahits.watchlist.length > 0 ? (
                  <ul className="mt-2 divide-y divide-navy-50 rounded-md border border-navy-100">
                    {dramahits.watchlist.map((item) => (
                      <li key={item.id} className="flex items-center justify-between px-3 py-2.5">
                        <span className="text-sm text-navy-900">{item.title}</span>
                        {dramahits.vipActive ? <Badge tone="green">VIP</Badge> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState title="Your watchlist is empty" detail="Titles you save while browsing DramaHits will appear here." />
                )
              ) : (
                <EmptyState
                  title="Watchlist locked"
                  detail="Tier 1 registration unlocks the watchlist — register a verified WhatsApp or email provider to enable it."
                />
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href="#dicbn"
                className="inline-flex items-center justify-center rounded-md border border-navy-200 bg-white px-3.5 py-2 text-sm font-medium text-navy-900 transition-colors hover:bg-navy-50"
              >
                Open diCBN
              </a>
              <a
                href="#pasargames"
                className="inline-flex items-center justify-center rounded-md border border-navy-200 bg-white px-3.5 py-2 text-sm font-medium text-navy-900 transition-colors hover:bg-navy-50"
              >
                Open PasarGames.id
              </a>
            </div>
          </CardBody>
        </Card>
      </section>

      {/* ── 3. PasarGames.id ─────────────────────────────────────── */}
      <section id="pasargames" aria-label="PasarGames.id" className="scroll-mt-32">
        <Card className="overflow-hidden">
          <div className="h-1.5 bg-emerald-500" aria-hidden />
          <CardHeader
            title="PasarGames.id"
            subtitle="Gaming — Game UID, Game Pass eligibility, and exclusive benefits from the same identity"
            action={<Badge tone="amber">SIMULATED SERVICE</Badge>}
          />
          <CardBody className="space-y-2">
            <div className="divide-y divide-navy-50">
              <DetailRow label="Game UID">
                {pasargames.gameUid ? (
                  <span className="font-mono text-[13px]">{pasargames.gameUid}</span>
                ) : (
                  <span className="text-slate-500">Link a registered account to receive a Game UID</span>
                )}
              </DetailRow>
              <DetailRow label="Exclusive benefits">
                {pasargames.exclusiveBenefitsActive ? (
                  <Badge tone="green">ACTIVE</Badge>
                ) : (
                  <Badge tone="slate">INACTIVE</Badge>
                )}
              </DetailRow>
            </div>

            {pasargames.gamePassEligible ? (
              <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-900">
                Game Pass eligible — granted via the PASARGAMES_EXCLUSIVE entitlement from your
                Tier 2 CBN relationship.
              </p>
            ) : (
              <p className="rounded-md border border-navy-100 bg-navy-50/60 px-3 py-2.5 text-sm text-slate-600">
                Not eligible for Game Pass. {gamePassReason(data)}
              </p>
            )}

            {!pasargames.exclusiveBenefitsActive ? (
              <p className="text-sm text-slate-600">
                Exclusive benefits are inactive — they switch on automatically when the
                PASARGAMES_EXCLUSIVE entitlement is granted centrally (Tier 2).
              </p>
            ) : null}

            <div className="pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-navy-900">Purchase history</h3>
                <Badge tone="amber">Simulated purchase history — PasarGames.id is not connected</Badge>
              </div>
              {pasargames.purchases.length > 0 ? (
                <ul className="mt-2 divide-y divide-navy-50 rounded-md border border-navy-100">
                  {pasargames.purchases.map((purchase, i) => (
                    <li
                      key={`${purchase.item}-${i}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                    >
                      <span className="flex items-center gap-2 text-sm text-navy-900">
                        {purchase.item}
                        {purchase.simulated ? <Badge tone="slate">Simulated</Badge> : null}
                      </span>
                      <span className="text-sm font-medium text-navy-900">{fmtIdr(purchase.amountIdr)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  title="No simulated purchases yet"
                  detail="Simulated purchase history — PasarGames.id is not connected, so no real transactions exist."
                />
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <a
                href="#dicbn"
                className="inline-flex items-center justify-center rounded-md border border-navy-200 bg-white px-3.5 py-2 text-sm font-medium text-navy-900 transition-colors hover:bg-navy-50"
              >
                Open diCBN
              </a>
              <a
                href="#dramahits"
                className="inline-flex items-center justify-center rounded-md border border-navy-200 bg-white px-3.5 py-2 text-sm font-medium text-navy-900 transition-colors hover:bg-navy-50"
              >
                Open DramaHits
              </a>
            </div>
          </CardBody>
        </Card>
      </section>

      {/* ── Derived entitlements ─────────────────────────────────── */}
      <Card>
        <CardHeader
          title="Derived entitlements (single source)"
          subtitle="Computed centrally from identity + customer relationship at read time — no per-service copies"
        />
        {data.entitlements.length > 0 ? (
          <ul className="divide-y divide-navy-50">
            {data.entitlements.map((ent) => (
              <li key={ent.code} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div>
                  <p className="text-sm font-medium text-navy-900">{ent.label}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">{ent.code}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="navy">{ent.service}</Badge>
                  <span className="text-xs text-slate-500">Granted by {ent.grantedBy}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No entitlements derived yet"
            detail="Entitlements appear here as your identity tier and linked relationships grant them — Tier 1 unlocks basic service access, Tier 2 unlocks VIP and exclusive benefits."
          />
        )}
      </Card>
    </div>
  );
}
