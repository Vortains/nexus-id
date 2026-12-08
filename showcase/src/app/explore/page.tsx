import { DemoShell } from "@/components/demo/DemoShell";
import { SectionHeader } from "@/components/ui";

export const metadata = { title: "Explore the Application — NEXUS-ID Competition Experience" };

export default function ExplorePage() {
  return (
    <div>
      <SectionHeader
        kicker="Explore the Application · Public Demo"
        title="The application, explorable in your browser"
        intro="Six modules of the real NEXUS-ID system — the admin console, the My NEXUS-ID consumer portal, the OIDC provider, and the three federated clients — reproduced as an interactive public demo with isolated demonstration data. Change consent, derive tiers, run the federation flow, and watch the same rules the production design enforces respond immediately. Everything simulated is labeled DEMO; the real application itself runs on the competition topology (see Live Product)."
      />
      <DemoShell />
    </div>
  );
}
