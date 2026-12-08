"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const links = [
  { href: "/", label: "Overview" },
  { href: "/architecture", label: "Architecture" },
  { href: "/live", label: "Live Product" },
  { href: "/explore", label: "Explore the Application" },
  { href: "/security", label: "Security & Trust" },
  { href: "/evidence", label: "Evidence" },
  { href: "/limitations", label: "Limitations" },
  { href: "/guided", label: "Guided Demo" },
];

export function Nav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <div className="sticky top-0 z-40 border-b border-line bg-ink-950/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-3" onClick={() => setOpen(false)}>
          <span className="flex h-9 w-9 items-center justify-center rounded-md border border-accent/50 bg-ink-800 font-mono text-sm font-bold text-accent">
            N
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold tracking-wide text-slate-50">
              NEXUS-ID
            </span>
            <span className="block text-[11px] uppercase tracking-[0.18em] text-slate-400">
              Competition Experience
            </span>
          </span>
        </Link>

        <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary">
          {links.map((l) => {
            const active = pathname === l.href;
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-md px-3 py-2 text-sm transition-colors ${
                  active
                    ? "bg-ink-700 text-slate-50"
                    : "text-slate-300 hover:bg-ink-800 hover:text-slate-50"
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>

        <button
          type="button"
          className="rounded-md border border-line px-3 py-2 text-sm text-slate-200 lg:hidden"
          aria-expanded={open}
          aria-label="Toggle navigation"
          onClick={() => setOpen((v) => !v)}
        >
          Menu
        </button>
      </div>

      {open ? (
        <nav className="border-t border-line px-4 py-2 lg:hidden" aria-label="Primary mobile">
          {links.map((l) => {
            const active = pathname === l.href;
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                onClick={() => setOpen(false)}
                className={`block rounded-md px-3 py-2 text-sm ${
                  active ? "bg-ink-700 text-slate-50" : "text-slate-300 hover:bg-ink-800"
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
      ) : null}
    </div>
  );
}
