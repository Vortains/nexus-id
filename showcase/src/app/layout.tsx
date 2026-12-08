import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Nav } from "@/components/Nav";
import { POSITIONING } from "@/data/evidence";
import "./globals.css";

export const metadata: Metadata = {
  title: "NEXUS-ID — Competition Experience",
  description:
    "Interactive competition showcase for NEXUS-ID, the centralized identity, consent, and entitlement platform for the DIGDAYA NEXUS ecosystem. Competition Demo Ready — Not Production Ready.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-ink-950 font-sans antialiased">
        <Nav />
        <main className="mx-auto w-full max-w-7xl px-4 pb-20 pt-8 sm:px-6">{children}</main>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-[13px] text-slate-500 sm:px-6 md:flex-row md:items-center md:justify-between">
            <p>
              NEXUS-ID Competition Experience — a presentation layer over the frozen
              NEXUS-ID prototype. It links to and probes the real application; it
              contains no copy of it.
            </p>
            <p className="font-mono text-xs text-amber">{POSITIONING}</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
