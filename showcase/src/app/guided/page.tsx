import { GuidedDemo } from "@/components/GuidedDemo";
import { SectionHeader } from "@/components/ui";
import { resolveCoreConfig } from "@/lib/core-config";
import { probedServices, type ServiceId } from "@/data/services";

export const metadata = { title: "Guided Demo — NEXUS-ID Competition Experience" };

// See live/page.tsx: the deployment's core mode is resolved per request on
// the server so step links are correct (or honestly disabled) in the
// first HTML, before any client-side status fetch.
export const dynamic = "force-dynamic";

const emptyBases = Object.fromEntries(
  probedServices.map((s) => [s.id, ""]),
) as Record<ServiceId, string>;

export default function GuidedPage() {
  const core = resolveCoreConfig();
  return (
    <div>
      <SectionHeader
        kicker="Section G · Guided Demo Mode"
        title="Eleven steps, all of them real"
        intro="This walkthrough drives the actual system: real redirects, real sessions, real consent changes, real revocations. Where a step needs the live topology, the step checks service status first and tells you how to start it — it never simulates a login or a transaction on your behalf. Demo sign-in uses the development-profile demo switcher on the application's /auth page, which issues a genuine server session."
      />
      <GuidedDemo
        initialMode={core.mode}
        initialBases={core.mode === "local" ? core.bases : emptyBases}
      />
    </div>
  );
}
