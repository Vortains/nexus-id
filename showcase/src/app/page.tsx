import Link from "next/link";
import { POSITIONING, headlineMetrics, simulatedComponents } from "@/data/evidence";
import { SourceTag } from "@/components/ui";
import { resolveCoreConfig } from "@/lib/core-config";

// The hero's application link depends on the deployment's core mode, so
// it is resolved per request on the server (see live/page.tsx): on a
// public deployment the button renders disabled instead of pointing at
// a visitor's own localhost.
export const dynamic = "force-dynamic";

const differentiators = [
  {
    title: "One registry, zero duplicated decisions",
    body: "Identity, consent, and entitlements live in exactly one place. Services never keep their own membership copy, so there is nothing to drift out of sync — the anti-desync property is architectural, not procedural.",
  },
  {
    title: "Real federation, not a mock login",
    body: "A standards-aligned OIDC provider (Authorization Code + PKCE S256, RS256/JWKS, refresh rotation with family revocation on replay, RFC 7009/7662) with three independent clients and genuine cross-client SSO. Provider state is durable across restarts.",
  },
  {
    title: "Tiers are derived, never assigned",
    body: "Guest → Public Account → CBN Fiber Customer is computed server-side from identity status and the verified CBN customer relationship. No client, token, or header can assert a tier or a role.",
  },
  {
    title: "Consent that fails closed",
    body: "The central registry overrides token snapshots: claims are recomputed live, revocation takes effect on already-issued tokens, and marketing is disabled when consent is revoked or cannot be verified.",
  },
  {
    title: "Tamper-evident by construction",
    body: "Hash-chained audit and consent history, anchored to Ed25519-signed checkpoints stored outside the database and checked by an independent verifier that catches even full-chain recomputation.",
  },
  {
    title: "Honesty as an engineering control",
    body: "Simulated integrations are labeled in the product itself; unverifiable claims are recorded as NOT VERIFIED in the evidence package. The demo surface is structurally excluded from the production build.",
  },
];

const services = [
  {
    name: "diCBN",
    role: "Internet service provider",
    note: "Its verified customer relationship is the source of Tier 2 — and suspending it removes Tier 2 everywhere at once.",
  },
  {
    name: "DramaHits",
    role: "Streaming service",
    note: "The usual starting point of the federated journey: sign in once here, arrive signed in everywhere else.",
  },
  {
    name: "PasarGames.id",
    role: "Games marketplace",
    note: "Reads the same identity and entitlements; its credentials cannot redeem another client's authorization code.",
  },
];

export default function OverviewPage() {
  const core = resolveCoreConfig();
  const notConnected = core.mode === "not-connected";
  return (
    <div>
      {/* Hero */}
      <section className="border-b border-line pb-10">
        <p className="mb-3 font-mono text-xs uppercase tracking-[0.2em] text-accent">
          Centralized Identity · Consent · Entitlements
        </p>
        <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-slate-50 sm:text-5xl">
          One identity for the whole DIGDAYA NEXUS ecosystem.
        </h1>
        <p className="mt-5 max-w-3xl text-[16px] leading-relaxed text-slate-400">
          NEXUS-ID is a centralized identity management platform for diCBN,
          DramaHits, and PasarGames.id: one identity registry, one consent
          registry, and one derived entitlement model, with federated sign-on
          through a real OpenID Connect provider. This site is the competition
          experience — explore the architecture, inspect the evidence, then open
          the actual application and use it.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <span className="inline-flex rounded-full border border-amber/50 px-3 py-1.5 font-mono text-xs text-amber">
            {POSITIONING}
          </span>
          <Link
            href="/guided"
            className="rounded-md bg-accent-dim px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent hover:text-ink-950"
          >
            Start the guided demo
          </Link>
          <Link
            href="/live"
            className="rounded-md border border-line px-4 py-2 text-sm text-slate-200 transition-colors hover:bg-ink-800"
          >
            Open the live product
          </Link>
          {notConnected ? (
            <span
              aria-disabled="true"
              title="Not connected on this public deployment — the core runs on the local competition topology."
              className="cursor-not-allowed rounded-md border border-line px-4 py-2 text-sm text-slate-500 opacity-60"
            >
              NEXUS-ID application — not connected
            </span>
          ) : (
            <a
              href={core.bases.app}
              target="_blank"
              rel="noreferrer"
              className="rounded-md border border-line px-4 py-2 text-sm text-slate-200 transition-colors hover:bg-ink-800"
            >
              NEXUS-ID application ↗
            </a>
          )}
        </div>
      </section>

      {/* Problem */}
      <section className="grid gap-8 py-10 lg:grid-cols-2">
        <div>
          <h2 className="text-xl font-semibold text-slate-50">The fragmentation problem</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-slate-400">
            When each service keeps its own accounts, the same person becomes
            three partial records: three passwords, three membership decisions,
            three consent states. A customer upgrades their internet plan and
            the streaming service does not know; they revoke marketing consent
            in one app and keep receiving messages from another; a suspended
            subscription still unlocks benefits somewhere because a copy of the
            old decision survived.
          </p>
          <p className="mt-3 text-[15px] leading-relaxed text-slate-400">
            None of that is a user-interface problem. It is what happens when
            identity, customer relationship, and entitlement are stored as
            per-service copies instead of being decided once, centrally, and
            read everywhere.
          </p>
        </div>
        <div>
          <h2 className="text-xl font-semibold text-slate-50">Why centralization matters</h2>
          <ul className="mt-3 space-y-3 text-[15px] leading-relaxed text-slate-400">
            <li>
              <span className="text-slate-200">Consent with one source of truth.</span>{" "}
              Three independent purposes — SSO Authentication, Profile Linking,
              Marketing Communication — recorded once, versioned, with immutable
              history. A revocation is a fact, not a request other services may
              eventually honor.
            </li>
            <li>
              <span className="text-slate-200">Entitlements derived at read time.</span>{" "}
              Tier 0 Guest, Tier 1 Public Account, Tier 2 CBN Fiber Customer are
              computed from identity status and the verified CBN relationship at
              the moment they are read. There is no stored copy to go stale.
            </li>
            <li>
              <span className="text-slate-200">Synchronization that admits failure.</span>{" "}
              Consent changes propagate through an idempotent outbox with
              exponential backoff, a dead-letter queue, and authorized replay —
              and marketing fails closed while delivery is uncertain.
            </li>
          </ul>
        </div>
      </section>

      {/* Three services */}
      <section className="border-t border-line py-10">
        <h2 className="text-xl font-semibold text-slate-50">Three services, one identity</h2>
        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {services.map((s) => (
            <article key={s.name} className="rounded-lg border border-line bg-ink-900 p-5">
              <h3 className="text-base font-semibold text-slate-100">{s.name}</h3>
              <p className="mt-1 font-mono text-[11px] uppercase tracking-wider text-slate-500">{s.role}</p>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">{s.note}</p>
            </article>
          ))}
        </div>
        <p className="mt-4 text-sm text-slate-500">
          Each service also runs as an independent OIDC client application
          (ports 4101–4103) in the live topology — open them from the{" "}
          <Link href="/live" className="text-accent underline underline-offset-2">
            Live Product
          </Link>{" "}
          page.
        </p>
      </section>

      {/* Differentiators */}
      <section className="border-t border-line py-10">
        <h2 className="text-xl font-semibold text-slate-50">Technical differentiators</h2>
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {differentiators.map((d) => (
            <article key={d.title} className="rounded-lg border border-line bg-ink-900 p-5">
              <h3 className="text-[15px] font-semibold text-slate-100">{d.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{d.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Verified snapshot */}
      <section className="border-t border-line py-10">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-xl font-semibold text-slate-50">Competition-demo readiness, in numbers</h2>
          <Link href="/evidence" className="text-sm text-accent underline underline-offset-2">
            Full evidence center →
          </Link>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {headlineMetrics.slice(0, 4).map((m) => (
            <article key={m.id} className="rounded-lg border border-line bg-ink-900 p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{m.label}</p>
              <p className="mt-2 text-2xl font-semibold text-slate-50">{m.value}</p>
              <SourceTag source={m.source} />
            </article>
          ))}
        </div>
        <p className="mt-4 max-w-3xl text-sm leading-relaxed text-slate-500">
          Every figure is quoted from an executed run in the final evidence
          package — and the same package lists what could not be verified:
          real vendor integrations, KMS/HSM custody, Docker, npm audit, and
          external anchor storage are NOT VERIFIED. Read them in{" "}
          <Link href="/limitations" className="text-accent underline underline-offset-2">
            Technical Limitations
          </Link>
          .
        </p>
      </section>

      {/* Simulated honesty */}
      <section className="border-t border-line py-10">
        <h2 className="text-xl font-semibold text-slate-50">What is simulated — said plainly</h2>
        <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-slate-400">
          NEXUS-ID does not rebuild the three services, and its vendor
          transports are simulations behind real seams. The federation
          protocol, OTP lifecycle, consent mechanics, and delivery pipeline
          are implemented and tested; the transports have never carried a real
          message.
        </p>
        <div className="mt-5 overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-ink-800 text-slate-300">
              <tr>
                <th className="px-4 py-3 font-medium">Component</th>
                <th className="px-4 py-3 font-medium">Simulation</th>
                <th className="px-4 py-3 font-medium">Real seam behind it</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-ink-900 text-slate-400">
              {simulatedComponents.map((c) => (
                <tr key={c.name}>
                  <td className="px-4 py-3 text-slate-200">{c.name}</td>
                  <td className="px-4 py-3">{c.simulation}</td>
                  <td className="px-4 py-3">{c.realSeam}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
