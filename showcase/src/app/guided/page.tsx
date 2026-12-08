import { GuidedDemo } from "@/components/GuidedDemo";
import { SectionHeader } from "@/components/ui";

export const metadata = { title: "Guided Demo — NEXUS-ID Competition Experience" };

export default function GuidedPage() {
  return (
    <div>
      <SectionHeader
        kicker="Section G · Guided Demo Mode"
        title="Eleven steps, all of them real"
        intro="This walkthrough drives the actual system: real redirects, real sessions, real consent changes, real revocations. Where a step needs the live topology, the step checks service status first and tells you how to start it — it never simulates a login or a transaction on your behalf. Demo sign-in uses the development-profile demo switcher on the application's /auth page, which issues a genuine server session."
      />
      <GuidedDemo />
    </div>
  );
}
