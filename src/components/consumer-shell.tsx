"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useDemo } from "@/lib/demo-context";
import { Badge } from "@/components/ui/badge";

/**
 * V3 consumer chrome. The portal and ecosystem zones get their own
 * task-focused top navigation instead of the admin console's sidebar, on
 * the same navy/white design system. Three zones stay visually distinct:
 * admin console = dark sidebar; consumer portal = light top bar with the
 * accent identity chip; ecosystem = same portal bar (the ecosystem page
 * adds its own pinned identity-continuity bar and per-service branding).
 */
const NAV = [
  { href: "/my", label: "Overview", exact: true },
  { href: "/my/profile", label: "My Profile" },
  { href: "/my/accounts", label: "Connected Accounts" },
  { href: "/my/privacy", label: "Privacy & Consent" },
  { href: "/my/security", label: "Security & Sessions" },
  { href: "/my/membership", label: "Membership & Benefits" },
  { href: "/ecosystem", label: "Ecosystem Services" },
];

export function NotSignedIn() {
  return (
    <div className="mx-auto max-w-lg rounded-lg border border-navy-100 bg-white px-6 py-10 text-center shadow-sm">
      <h1 className="text-lg font-semibold text-navy-950">Sign in to view your NEXUS-ID</h1>
      <p className="mt-2 text-sm text-slate-600">
        The consumer portal only ever shows your own account, and it needs a session to know which account that is.
      </p>
      <Link
        href="/auth"
        className="mt-5 inline-block rounded-md bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-700"
      >
        Go to sign in
      </Link>
      <p className="mt-3 text-xs text-slate-400">Guest, WhatsApp OTP, email, and CBN ID sign-in are available. Providers are simulated in this demo.</p>
    </div>
  );
}

export function ConsumerShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { currentUser, signOut } = useDemo();

  return (
    <div className="flex min-h-screen flex-col bg-navy-50/60">
      <header className="bg-navy-900 text-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <Link href="/my" className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-600 font-mono text-base font-bold" aria-hidden>N</span>
            <span>
              <span className="block text-sm font-bold tracking-wide">NEXUS-ID</span>
              <span className="block text-[10px] uppercase tracking-widest text-accent-300">My NEXUS-ID · Consumer Portal</span>
            </span>
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden /> DEMO ENVIRONMENT
          </span>
          <div className="ml-auto flex items-center gap-2">
            {currentUser ? (
              <>
                <span className="hidden text-right sm:block">
                  <span className="block text-xs font-semibold leading-tight">{currentUser.displayName}</span>
                  <span className="block text-[11px] leading-tight text-navy-200">{currentUser.identityStatus} · Tier {currentUser.tier}</span>
                </span>
                <Badge tone={currentUser.tier === 2 ? "green" : currentUser.tier === 1 ? "blue" : "slate"}>Tier {currentUser.tier}</Badge>
                {currentUser.role === "ADMIN" ? (
                  <Link href="/" className="rounded-md border border-navy-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800">
                    Admin Console
                  </Link>
                ) : null}
                <button
                  onClick={() => void signOut()}
                  className="rounded-md border border-navy-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-800"
                >
                  Sign out
                </button>
              </>
            ) : (
              <Link href="/auth" className="rounded-md bg-accent-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-700">
                Sign in
              </Link>
            )}
          </div>
        </div>
        <nav aria-label="Consumer portal" className="border-t border-navy-700 bg-navy-800">
          <div className="mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6">
            {NAV.map((item) => {
              const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`whitespace-nowrap px-3 py-2.5 text-sm font-medium transition-colors ${active ? "bg-navy-900 text-white shadow-[inset_0_-2px_0_0] shadow-accent-400" : "text-navy-100/80 hover:bg-navy-700 hover:text-white"}`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>
      <footer className="border-t border-navy-100 bg-white px-6 py-3 text-center text-xs text-slate-400">
        My NEXUS-ID consumer portal. One identity across diCBN, DramaHits, and PasarGames.id. Vendor integrations are simulated; no real credentials are stored or transmitted.
      </footer>
    </div>
  );
}
