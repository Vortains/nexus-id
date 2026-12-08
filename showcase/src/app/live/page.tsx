import { LiveProduct } from "@/components/LiveProduct";
import { SectionHeader } from "@/components/ui";
import { resolveCoreConfig } from "@/lib/core-config";

export const metadata = { title: "Live Product — NEXUS-ID Competition Experience" };

// The core mode is a property of the deployment environment, so it is
// resolved per request on the server: the very first HTML already carries
// the honest mode (e.g. NOT CONNECTED on a public deployment) instead of
// briefly rendering local-mode links before the client status fetch lands.
export const dynamic = "force-dynamic";

export default function LivePage() {
  const core = resolveCoreConfig();
  return (
    <div>
      <SectionHeader
        kicker="Section C · Live Product Experience"
        title="The actual application, not a showcase of it"
        intro="Everything below is the real NEXUS-ID system: the admin console, the consumer portal, the federation clients, the operations dashboard. Status is probed server-side from this showcase; links open the real routes in a new tab. There are no embedded mockups — if a service is down, you will see exactly that, plus how to start it."
      />
      <LiveProduct initialMode={core.mode} initialBases={core.bases} />
    </div>
  );
}
