import { LiveProduct } from "@/components/LiveProduct";
import { SectionHeader } from "@/components/ui";
import { resolveCoreConfig } from "@/lib/core-config";
import { probedServices, type ServiceId } from "@/data/services";

export const metadata = { title: "Live Product — NEXUS-ID Competition Experience" };

// The core mode is a property of the deployment environment, so it is
// resolved per request on the server: the very first HTML already carries
// the honest mode (e.g. NOT CONNECTED on a public deployment) instead of
// briefly rendering local-mode links before the client status fetch lands.
export const dynamic = "force-dynamic";

const emptyBases = Object.fromEntries(
  probedServices.map((s) => [s.id, ""]),
) as Record<ServiceId, string>;

export default function LivePage() {
  const core = resolveCoreConfig();
  return (
    <div>
      <SectionHeader
        kicker="Section C · Live Product Experience"
        title="The actual application, not a showcase of it"
        intro="On the competition machine, everything below is the real NEXUS-ID system — the admin console, the consumer portal, the federation clients, the operations dashboard — probed server-side and launched for real. On this public deployment the core is not exposed, so instead you get the interactive public demo of the same application: the same modules, rules, and flows, running on synthetic demonstration data."
      />
      <LiveProduct
        initialMode={core.mode}
        initialBases={core.mode === "local" ? core.bases : emptyBases}
      />
    </div>
  );
}
