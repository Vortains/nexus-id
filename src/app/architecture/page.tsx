import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { MermaidDiagram } from "@/components/mermaid-diagram";

const HIGH_LEVEL = `flowchart LR
  User["User"] --> Portal["NEXUS-ID Portal - Next.js"]
  Portal --> API["API Routes - Zod validated"]
  API --> Domain["Domain Layer - identity, consent, sync, policy"]
  Domain --> DB[("SQLite via Prisma - SSOT")]
  Domain --> Outbox["Sync Outbox - SyncEvent"]
  Outbox --> DH["DramaHits mirror"]
  Outbox --> PG["PasarGames.id mirror"]
  Outbox --> MKT["diCBN Marketing mirror"]
  Outbox --> TX["diCBN Transactions mirror"]
  API --> OTP["WhatsApp OTP Provider - SIMULATED Mekari Qontak"]
  API --> FB["Firebase Auth Adapter - not configured"]
  API --> CBN["CBN Subscription Check - SIMULATED server-side"]`;

const AUTH_SEQUENCE = `sequenceDiagram
  participant U as "User"
  participant P as "NEXUS-ID Portal"
  participant W as "WhatsApp OTP Provider (simulated)"
  participant B as "NEXUS-ID Backend"
  participant F as "Firebase Auth (adapter)"
  U->>P: Enter phone number
  P->>B: Request OTP
  B->>W: Send OTP (simulated)
  W-->>U: 6-digit code (demo display)
  U->>P: Submit code
  P->>B: Verify code hash, expiry, attempts
  B->>F: Mint Custom Token (Admin SDK)
  F-->>P: Custom Token
  P->>F: signInWithCustomToken()
  F-->>P: Firebase ID Token
  P->>B: Present ID Token
  B->>B: verifyIdToken with revocation check
  B-->>P: Application session + claims snapshot`;

const CONSENT_REVOCATION = `sequenceDiagram
  participant U as "User"
  participant H as "Consent Hub"
  participant R as "Central Consent Registry (SSOT)"
  participant O as "Sync Outbox"
  participant M as "diCBN Marketing"
  participant S as "Existing Session"
  U->>H: Revoke marketing consent
  H->>R: Explicit revoke operation
  R->>R: Status REVOKED, version +1, immutable history
  R->>O: Emit CONSENT_REVOKED events (idempotency keys)
  O->>M: Deliver updated status
  M-->>O: Applied
  Note over S: Session claims snapshot still says GRANTED - stale
  U->>H: Revalidate session
  H->>R: Read current central status
  R-->>S: Refreshed claims - REVOKED`;

const EVENT_DLQ = `flowchart TD
  Change["Consent or profile change"] --> Outbox["SyncEvent PENDING - outbox row"]
  Outbox --> Process{"Process event"}
  Process -->|"service available"| Applied["PROCESSED - mirror updated"]
  Process -->|"service unavailable, attempts left"| Retry["PENDING - exponential backoff + jitter"]
  Retry --> Process
  Process -->|"attempts exhausted (3)"| DLQ["DEAD LETTER QUEUE - reason preserved"]
  DLQ --> Inspect["Admin inspects event"]
  Inspect --> Replay["Admin replays - attempts reset"]
  Replay --> Outbox
  Process -->|"already processed key"| Dup["DUPLICATE - ignored, never applied twice"]`;

const TIER_STATE = `stateDiagram-v2
  [*] --> Tier0_Guest
  Tier0_Guest --> Tier1_Public : "WhatsApp or Email verified"
  Tier1_Public --> Tier2_CBN : "CBN relationship ACTIVE and server-verified"
  Tier2_CBN --> Tier1_Public : "CBN relationship SUSPENDED or TERMINATED"
  Tier1_Public --> Tier0_Guest : "All providers removed (not in demo)"
  note right of Tier2_CBN
    Tier is derived from identity status,
    customer relationship, and entitlements.
    The client can never assign Tier 2.
  end note`;

const ER_DIAGRAM = `erDiagram
  User ||--o{ IdentityProvider : "authenticates via"
  User ||--o{ CustomerRelationship : "has"
  User ||--o{ ServiceEntitlement : "holds"
  User ||--o{ ConsentRecord : "owns"
  ConsentRecord ||--o{ ConsentHistory : "immutable history"
  User ||--o{ Session : "has"
  User ||--o{ SyncEvent : "generates"
  User ||--o{ AuditLog : "appears in"`;

const DIAGRAMS: { title: string; subtitle: string; chart: string }[] = [
  { title: "1. High-level NEXUS-ID architecture", subtitle: "Modular monolith. One application, one database as SSOT, outbox events to downstream mirrors.", chart: HIGH_LEVEL },
  { title: "2. Authentication sequence", subtitle: "WhatsApp OTP to application session. Custom Token and ID Token are separate artifacts.", chart: AUTH_SEQUENCE },
  { title: "3. Consent revocation sequence", subtitle: "Central registry first, downstream propagation second, stale session claims until revalidation.", chart: CONSENT_REVOCATION },
  { title: "4. Event queue and DLQ", subtitle: "Idempotent processing, exponential backoff, dead-letter after max attempts, admin replay.", chart: EVENT_DLQ },
  { title: "5. Three-tier account state", subtitle: "Tier is a derived state, driven by identity and customer relationship, never by the client.", chart: TIER_STATE },
  { title: "Data model (entity relationships)", subtitle: "The nine entities from the data model. Full column documentation lives in docs/database-schema.md.", chart: ER_DIAGRAM },
];

export default function ArchitecturePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-950">Architecture</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          NEXUS-ID is a modular monolith: a single Next.js application with a framework-free domain layer,
          Prisma over SQLite for the demo database, and an outbox-style synchronization engine. No microservices
          were introduced for this competition prototype. Decisions are recorded in docs/adr/.
        </p>
      </div>
      {DIAGRAMS.map((d) => (
        <Card key={d.title}>
          <CardHeader title={d.title} subtitle={d.subtitle} />
          <CardBody>
            <MermaidDiagram chart={d.chart} title={d.title} />
          </CardBody>
        </Card>
      ))}
      <Card>
        <CardHeader title="Simulated vs genuinely integrated" subtitle="Stated plainly for the evaluation panel" />
        <CardBody className="grid gap-4 text-sm text-slate-600 md:grid-cols-2">
          <div>
            <p className="font-semibold text-navy-900">Genuinely implemented</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li>Database, API routes, consent registry, and immutable history</li>
              <li>Tier derivation and entitlement computation</li>
              <li>OTP hashing, expiry, cooldown, attempt and rate limits</li>
              <li>Sync engine with idempotency, backoff, DLQ, and replay</li>
              <li>Audit logging, masking, and policy-gated admin actions</li>
            </ul>
          </div>
          <div>
            <p className="font-semibold text-navy-900">Simulated (labelled in the UI)</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li>WhatsApp delivery via Mekari Qontak — mock provider, demo code display</li>
              <li>Firebase custom token exchange — adapter interface, no credentials configured</li>
              <li>CBN subscription verification — deterministic simulated core-system rule</li>
              <li>Downstream delivery — in-database mirrors with availability toggles</li>
              <li>Email magic link delivery</li>
            </ul>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
