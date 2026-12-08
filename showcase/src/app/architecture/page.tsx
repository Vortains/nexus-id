import { ArchitectureExplorer } from "@/components/ArchitectureExplorer";
import { SectionHeader } from "@/components/ui";

export const metadata = { title: "Architecture Explorer — NEXUS-ID Competition Experience" };

export default function ArchitecturePage() {
  return (
    <div>
      <SectionHeader
        kicker="Section B · Interactive Architecture Explorer"
        title="One authority, three services, no copies"
        intro="This is a working model of the system, not a poster. Select a component to inspect its responsibility, its trust boundary, and the data flows it participates in. Authentication is decided at the provider and the core; authorization decisions — consent and entitlements — are derived centrally and read live by every client."
      />
      <ArchitectureExplorer />
    </div>
  );
}
