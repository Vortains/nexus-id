"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useDemo } from "@/lib/demo-context";
import { ConsumerShell } from "@/components/consumer-shell";

const NAV = [
  { href: "/", label: "Overview", icon: "M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10" },
  { href: "/auth", label: "Authentication", icon: "M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6l7-3z" },
  { href: "/consent", label: "Consent Management", icon: "M9 12l2 2 4-4m5 2a9 9 0 11-18 0 9 9 0 0118 0z" },
  { href: "/accounts", label: "Account & Tiers", icon: "M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 10-4-4m4 4a4 4 0 01-4-4m4 4v.01" },
  { href: "/sync", label: "Synchronization", icon: "M4 4v6h6M20 20v-6h-6M20 9a8 8 0 00-14-4L4 10m0 5a8 8 0 0014 4l2-5" },
  { href: "/simulator", label: "Integration Simulator", icon: "M9.75 3.104v5.714a2.25 2.25 0 01-.659 1.591L5 14.5M9.75 3.104c-.251.023-.501.05-.75.082m.75-.082a24.301 24.301 0 014.5 0m0 0v5.714c0 .597.237 1.17.659 1.591L19.8 15.3M14.25 3.104c.251.023.501.05.75.082M19.8 15.3l-1.57.393A9.065 9.065 0 0112 15a9.065 9.065 0 00-6.23.693L5 14.5m14.8.8l1.402 1.402c1.232 1.232.65 3.318-1.067 3.611A48.309 48.309 0 0112 21a48.25 48.25 0 01-8.135-.687c-1.718-.293-2.3-2.379-1.067-3.61L5 14.5" },
  { href: "/audit", label: "Audit Logs", icon: "M9 5h11M9 12h11M9 19h11M5 5h.01M5 12h.01M5 19h.01" },
  { href: "/ops", label: "Operations", icon: "M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" },
  { href: "/architecture", label: "Architecture", icon: "M4 5a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm10 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zM4 15a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1v-4zm10 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z" },
];

function Icon({ d }: { d: string }) {
  return (
    <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

interface AuditRow { id: string; eventType: string; detail: string; createdAt: string; status: string }

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { currentUser, signOut } = useDemo();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<AuditRow[]>([]);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ logs: AuditRow[] }>("/api/audit")
      .then((r) => setNotifications(r.logs.filter((l) => l.status === "FAILURE" || l.eventType.includes("DLQ")).slice(0, 6)))
      .catch(() => setNotifications([]));
  }, [pathname]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) { setNotifOpen(false); setProfileOpen(false); }
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);

  const sidebar = (
    <div className="flex h-full flex-col bg-navy-900 text-white">
      <div className="flex items-center gap-3 px-5 pb-4 pt-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-600 font-mono text-lg font-bold" aria-hidden>N</div>
        <div>
          <p className="text-base font-bold tracking-wide">NEXUS-ID</p>
          <p className="text-[11px] uppercase tracking-widest text-accent-300">DIGDAYA NEXUS</p>
        </div>
      </div>
      <div className="px-5 pb-4">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-amber-300">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden /> DEMO ENVIRONMENT
        </span>
      </div>
      <nav aria-label="Primary" className="flex-1 space-y-1 px-3">
        {NAV.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors ${active ? "bg-navy-700 text-white" : "text-navy-100/80 hover:bg-navy-800 hover:text-white"}`}
            >
              <Icon d={item.icon} />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-1 px-3 pb-2">
        <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-navy-300">Consumer experience (V3)</p>
        <Link href="/my" onClick={() => setMobileOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-navy-100/80 hover:bg-navy-800 hover:text-white">
          <Icon d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
          My NEXUS-ID Portal
        </Link>
        <Link href="/ecosystem" onClick={() => setMobileOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-navy-100/80 hover:bg-navy-800 hover:text-white">
          <Icon d="M21 12a9 9 0 11-18 0 9 9 0 0118 0zM3.6 9h16.8M3.6 15h16.8M12 3a15 15 0 010 18M12 3a15 15 0 000 18" />
          Ecosystem Services
        </Link>
      </div>
      <div className="border-t border-navy-700 px-5 py-4 text-xs text-navy-200">
        <p>Centralized identity for</p>
        <p className="mt-1 font-medium text-white">DramaHits · PasarGames.id · diCBN</p>
        <p className="mt-2 text-navy-300">Vendor integrations are simulated in this demo.</p>
      </div>
    </div>
  );

  // V3 zoning: the consumer portal and ecosystem live under their own
  // chrome (ConsumerShell). All hooks above have already run, so this
  // branch is hook-safe.
  if (pathname.startsWith("/my") || pathname.startsWith("/ecosystem")) {
    return <ConsumerShell>{children}</ConsumerShell>;
  }

  return (
    <div className="flex min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{sidebar}</aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-label="Navigation menu">
          <div className="absolute inset-0 bg-navy-950/60" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64">{sidebar}</aside>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-navy-100 bg-white px-4 py-3 sm:px-6">
          <button className="rounded-md p-2 text-navy-800 hover:bg-navy-50 lg:hidden" aria-label="Open navigation menu" onClick={() => setMobileOpen(true)}>
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden><path strokeLinecap="round" d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-navy-900">Identity Management Console</p>
            <p className="hidden text-xs text-slate-500 sm:block">Single source of truth for authentication, consent, tiers, and synchronization</p>
          </div>
          <div className="relative" ref={notifRef}>
            <div className="flex items-center gap-2">
              <button
                className="relative rounded-full p-2 text-navy-800 hover:bg-navy-50"
                aria-label={`Notifications, ${notifications.length} alerts`}
                aria-expanded={notifOpen}
                onClick={() => { setNotifOpen((v) => !v); setProfileOpen(false); }}
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /></svg>
                {notifications.length > 0 ? <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold text-white">{notifications.length}</span> : null}
              </button>
              <button
                className="flex items-center gap-2 rounded-full border border-navy-100 py-1 pl-1 pr-3 hover:bg-navy-50"
                aria-label="User profile menu"
                aria-expanded={profileOpen}
                onClick={() => { setProfileOpen((v) => !v); setNotifOpen(false); }}
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-navy-800 text-xs font-bold text-white" aria-hidden>
                  {(currentUser?.displayName ?? "D").slice(0, 1)}
                </span>
                <span className="hidden text-left sm:block">
                  <span className="block text-xs font-semibold leading-tight text-navy-900">{currentUser?.displayName ?? "Not signed in"}</span>
                  <span className="block text-[11px] leading-tight text-slate-500">{currentUser ? `${currentUser.role} · Tier ${currentUser.tier}` : "Sign in via Authentication"}</span>
                </span>
              </button>
            </div>
            {notifOpen ? (
              <div className="absolute right-0 mt-2 w-80 rounded-lg border border-navy-100 bg-white shadow-lg" role="region" aria-label="Notification center">
                <p className="border-b border-navy-50 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-navy-900">Notification Center</p>
                {notifications.length === 0 ? (
                  <p className="px-4 py-4 text-sm text-slate-500">No failed events or DLQ alerts. Synchronization is healthy.</p>
                ) : notifications.map((n) => (
                  <div key={n.id} className="border-b border-navy-50 px-4 py-2.5 last:border-0">
                    <p className="text-xs font-semibold text-red-700">{n.eventType.replace(/_/g, " ")}</p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{n.detail}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">{fmtDate(n.createdAt)}</p>
                  </div>
                ))}
              </div>
            ) : null}
            {profileOpen ? (
              <div className="absolute right-0 mt-2 w-56 rounded-lg border border-navy-100 bg-white py-1 shadow-lg" role="menu" aria-label="Profile">
                <p className="px-4 py-2 text-xs text-slate-500">{currentUser ? `Signed in as ${currentUser.displayName} (${currentUser.role})` : "Not signed in. Admin pages require an ADMIN session."}</p>
                <Link href="/auth" className="block px-4 py-2 text-sm text-navy-900 hover:bg-navy-50" role="menuitem">Switch demo user</Link>
                {currentUser ? (
                  <button className="block w-full px-4 py-2 text-left text-sm text-red-700 hover:bg-red-50" role="menuitem" onClick={() => { setProfileOpen(false); void signOut(); }}>
                    Sign out (revokes session)
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>
        <footer className="border-t border-navy-100 bg-white px-6 py-3 text-xs text-slate-400">
          NEXUS-ID competition prototype. Authentication providers, CBN verification, and downstream delivery are simulated. No real credentials are stored or transmitted.
        </footer>
      </div>
    </div>
  );
}
