/**
 * Guided Demo Mode: the 11-step judge walkthrough.
 *
 * Steps deep-link to REAL routes of the existing application. Nothing in
 * this walkthrough simulates a transaction or an authentication: steps
 * that need the live topology show live service status and tell the
 * judge exactly what to do by hand.
 */
import { APP_BASE, DICBN_BASE, DRAMAHITS_BASE, IDP_BASE, PASARGAMES_BASE } from "./services";

export interface DemoStep {
  id: number;
  title: string;
  goal: string;
  instructions: string[];
  observe: string;
  links: { label: string; href: string }[];
  needsTopology: boolean;
  internalRoute?: string;
}

export const demoSteps: DemoStep[] = [
  {
    id: 1,
    title: "The fragmentation problem",
    goal: "Understand what breaks when every service keeps its own identity, membership, and consent.",
    instructions: [
      "Read the Executive Overview: three services, three copies of the same person, three membership decisions that can drift apart.",
      "Note the core design rule: identity status, customer relationship, and entitlement are separate concepts, and the tier is always derived — never assigned by a client.",
    ],
    observe: "The problem statement and the positioning: Competition Demo Ready — Not Production Ready. The honesty framing is part of the product.",
    links: [{ label: "Executive Overview", href: "/" }],
    needsTopology: false,
    internalRoute: "/",
  },
  {
    id: 2,
    title: "Open the architecture",
    goal: "See how one central authority replaces the duplicated decisions.",
    instructions: [
      "Open the Interactive Architecture Explorer.",
      "Click the OIDC Provider, then NEXUS-ID Core, then the Consent & Entitlement services. Watch which flows light up for each selection.",
      "Click the Vendor Transports component and note the SIMULATED boundary — the transports are simulations; the mechanics behind them are real.",
    ],
    observe: "Every entitlement in the ecosystem is derived in exactly one place at read time. There is no per-service membership state to desynchronize.",
    links: [{ label: "Architecture Explorer", href: "/architecture" }],
    needsTopology: false,
    internalRoute: "/architecture",
  },
  {
    id: 3,
    title: "Start authentication via DramaHits",
    goal: "Begin a real federated login from a client application.",
    instructions: [
      "Make sure the topology is running (status indicators on the Live Product page, or the status line in this step).",
      "Open the DramaHits client and choose to sign in. You are redirected to the NEXUS-ID authentication portal — the client never sees a password.",
      "Sign in at the portal (in the development-profile demo, the demo account switcher on /auth issues a real server session; an OTP flow also works).",
      "You land back on DramaHits via the OIDC callback, with identity, tier, and entitlements rendered from the provider's responses.",
    ],
    observe: "The redirect chain: client → provider → portal login → provider → client callback. Authorization Code + PKCE S256, state and nonce validated, ID token verified against JWKS.",
    links: [
      { label: "DramaHits client", href: `${DRAMAHITS_BASE}/` },
      { label: "NEXUS-ID auth portal", href: `${APP_BASE}/auth` },
    ],
    needsTopology: true,
  },
  {
    id: 4,
    title: "SSO to PasarGames.id and diCBN",
    goal: "Prove single sign-on across independent clients.",
    instructions: [
      "Without signing out, open PasarGames.id. You arrive already signed in — no password prompt.",
      "Open diCBN the same way. Same identity, same tier, same entitlements.",
      "Compare the three clients: each renders what NEXUS-ID returned; none of them stores an editable membership state.",
    ],
    observe: "SSO works because the session cookie is host-scoped and cookies are not port-bound, so the provider on :4100 reads the session created via the first client.",
    links: [
      { label: "PasarGames.id client", href: `${PASARGAMES_BASE}/` },
      { label: "diCBN client", href: `${DICBN_BASE}/` },
    ],
    needsTopology: true,
  },
  {
    id: 5,
    title: "Open the consumer portal",
    goal: "See the account holder's own view of the same central identity.",
    instructions: [
      "Open My NEXUS-ID and walk the sections: overview, profile, connected accounts, privacy, security & sessions, membership.",
      "Try to imagine attacking it: there is no user-ID parameter anywhere — every page is scoped to your own session.",
    ],
    observe: "Profile edits use a strict allowlist: submitting role, tier, or verification fields is rejected with 422. Duplicate identity linking to another account returns 409.",
    links: [
      { label: "My NEXUS-ID", href: `${APP_BASE}/my` },
      { label: "Membership & benefits", href: `${APP_BASE}/my/membership` },
    ],
    needsTopology: true,
  },
  {
    id: 6,
    title: "Manage consent",
    goal: "Change a central consent decision and watch it take effect.",
    instructions: [
      "In the consumer portal's Privacy & Consent section (or the admin Consent Hub), revoke Marketing Communication.",
      "Return to a client application and refresh: the marketing status follows the central registry, because claims are recomputed live at userinfo — the already-issued access token does not protect the old decision.",
    ],
    observe: "Marketing fails closed (DISABLED_FAIL_CLOSED) while unrelated transaction controls keep working under their own integrity rules. Consent history is append-only and hash-chained.",
    links: [
      { label: "Privacy & consent", href: `${APP_BASE}/my/privacy` },
      { label: "Consent Hub (admin)", href: `${APP_BASE}/consent` },
    ],
    needsTopology: true,
  },
  {
    id: 7,
    title: "Centralized entitlement decisions",
    goal: "Change the customer relationship and see one derivation update every surface.",
    instructions: [
      "Link a CBN identity and have the relationship verified ACTIVE (server-side check): the account becomes Tier 2.",
      "Check the portal, the ecosystem view, and all three clients — Tier 2 entitlements appear everywhere at once.",
      "Now suspend the CBN relationship. Tier 2 entitlements disappear everywhere at once. Nothing was edited in any client.",
    ],
    observe: "One derivation, many readers. This is the anti-desync property the whole system is built around.",
    links: [
      { label: "Ecosystem view", href: `${APP_BASE}/ecosystem` },
      { label: "Connected accounts", href: `${APP_BASE}/my/accounts` },
    ],
    needsTopology: true,
  },
  {
    id: 8,
    title: "Inspect the audit records",
    goal: "Verify that what just happened is recorded — and tamper-evident.",
    instructions: [
      "Open the Architecture & Audit Log (admin session required). Find the consent change and the tier transition you just caused.",
      "Run the in-app chain verification: both the audit chain and the consent-history chain should verify.",
      "Recall from the Security Center: an independent verifier also checks the chains against Ed25519-signed checkpoints stored outside the database.",
    ],
    observe: "Audit rows are hash-chained (seq / prevHash / entryHash) and PII-masked. The full-recompute tamper test is in the Evidence Center.",
    links: [
      { label: "Audit Log", href: `${APP_BASE}/audit` },
      { label: "Chain integrity API", href: `${APP_BASE}/api/audit/integrity` },
    ],
    needsTopology: true,
  },
  {
    id: 9,
    title: "Revocation & denied access",
    goal: "End the session and prove the system says no.",
    instructions: [
      "In the consumer portal's Security section, revoke the session (or revoke all other sessions).",
      "Try to continue using the revoked session — authenticated pages and APIs reject it (401).",
      "For the federation angle: token revocation and introspection are real endpoints; a revoked access token fails userinfo and introspects as inactive.",
    ],
    observe: "Revocation verifies ownership against the authenticated actor (F-04), expiry is enforced on every request (F-05), and provider-side revocation survives a provider restart (F-11 + durability evidence).",
    links: [
      { label: "Security & sessions", href: `${APP_BASE}/my/security` },
      { label: "Provider discovery", href: `${IDP_BASE}/.well-known/openid-configuration` },
    ],
    needsTopology: true,
  },
  {
    id: 10,
    title: "Operations dashboard",
    goal: "See the system watch itself.",
    instructions: [
      "Open /ops (admin session required). Every number is probed or counted live: five-service health, database status, session counts, sync/DLQ state, chain status, simulator modes, recent structured errors.",
      "Optionally, open the Integration Simulator and force an UNAVAILABLE mode on an integration, then repeat an OTP request to watch the flow degrade honestly.",
    ],
    observe: "Health is liveness; readiness proves the database. Logs are structured JSON with correlation IDs and structural credential redaction — the redaction was proven by scanning real journey logs for the actual OTP and tokens.",
    links: [
      { label: "Operations dashboard", href: `${APP_BASE}/ops` },
      { label: "Integration Simulator", href: `${APP_BASE}/simulator` },
    ],
    needsTopology: true,
  },
  {
    id: 11,
    title: "Evidence & limitations",
    goal: "Close the loop: check the claims against the record, including what is NOT verified.",
    instructions: [
      "Open the Evidence & Verification Center and trace any number on this page back to its source document.",
      "Finish with the Technical Limitations section. The list of NOT VERIFIED items — vendor transports, KMS/HSM, Docker, npm audit, external anchor storage — is part of the deliverable, not a footnote.",
    ],
    observe: "Final positioning, unchanged since the audit: Competition Demo Ready — Not Production Ready. Every remaining blocker is an external-access problem, named one by one.",
    links: [
      { label: "Evidence Center", href: "/evidence" },
      { label: "Technical Limitations", href: "/limitations" },
    ],
    needsTopology: false,
    internalRoute: "/evidence",
  },
];
