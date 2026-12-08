import type { Metadata } from "next";
import "./globals.css";
import { DemoProvider } from "@/lib/demo-context";
import { Shell } from "@/components/shell";

export const metadata: Metadata = {
  title: "NEXUS-ID — Identity Management Prototype",
  description: "Centralized identity, consent, account tiers, and synchronization for the DIGDAYA NEXUS ecosystem. Demo environment.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <DemoProvider>
          <Shell>{children}</Shell>
        </DemoProvider>
      </body>
    </html>
  );
}
