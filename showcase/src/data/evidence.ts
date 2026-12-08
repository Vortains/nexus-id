/**
 * Structured evidence data for the NEXUS-ID Competition Experience.
 *
 * Every figure in this module is quoted verbatim from an executed run
 * recorded in a source document in the repository. The authoritative
 * source is `competition/final-evidence-package.md`; each entry carries
 * its own `{ document, section }` reference so anything rendered on
 * screen can be traced back to the document it came from.
 *
 * If a figure changes, update it here — and only here — after the
 * underlying source document changes. Never edit a number in a page.
 */

export interface SourceRef {
  /** Repository-relative path of the source document. */
  document: string;
  /** Section heading or table inside that document. */
  section: string;
}

export interface SourcedMetric {
  id: string;
  label: string;
  value: string;
  detail?: string;
  source: SourceRef;
}

export type FindingStatus =
  | "Verified"
  | "Addressed"
  | "Accepted Risk"
  | "Not Verified"
  | "Open";

export interface SecurityFinding {
  id: string;
  title: string;
  severity: "High" | "Medium" | "Low" | "Info";
  status: FindingStatus;
  closure: string;
  source: SourceRef;
}

export interface LoadTestRow {
  scenario: string;
  requests: number;
  concurrency: number;
  sqliteP95Ms: number;
  pgP95Ms: number;
  sqliteErrorRate: string;
  pgErrorRate: string;
  sqliteRps: number;
  pgRps: number;
  source: SourceRef;
}

export interface Limitation {
  id: string;
  title: string;
  status: "NOT VERIFIED" | "Accepted Risk" | "Operational requirement";
  detail: string;
  source: SourceRef;
}

/** The positioning string. The system is never labeled production-ready. */
export const POSITIONING = "Competition Demo Ready — Not Production Ready";

export const EVIDENCE_PACKAGE: SourceRef = {
  document: "competition/final-evidence-package.md",
  section: "§1 Executive summary — Current verified figures",
};

const CHANGELOG_CLEANUP: SourceRef = {
  document: "docs/v6-changelog.md",
  section: "Final Security Cleanup addendum",
};

const SECURITY_REVIEW: SourceRef = {
  document: "docs/security-review.md",
  section: "Finding register F-01–F-15 (cleanup addendum)",
};

const LOAD_REPORT: SourceRef = {
  document: "docs/load-testing-report.md",
  section: "V6 re-run — PostgreSQL-primary topology",
};

const V6_AUDIT: SourceRef = {
  document: "docs/final-technical-audit-v6.md",
  section: "V6 final audit",
};

/* ------------------------------------------------------------------ */
/* Headline verification results                                       */
/* ------------------------------------------------------------------ */

export const headlineMetrics: SourcedMetric[] = [
  {
    id: "vitest-default",
    label: "Vitest — default environment",
    value: "205 passed · 9 skipped",
    detail: "27 test files; +15 env-canonical tests added by the Final Security Cleanup, none removed",
    source: CHANGELOG_CLEANUP,
  },
  {
    id: "vitest-pg",
    label: "Vitest — PostgreSQL modes",
    value: "214/214",
    detail: "PostgreSQL suites enabled and full application regression on the PostgreSQL binding",
    source: CHANGELOG_CLEANUP,
  },
  {
    id: "playwright-sqlite",
    label: "Playwright E2E — SQLite binding",
    value: "13/13",
    detail: "Includes the 16-step final federated journey in one continuous browser session",
    source: CHANGELOG_CLEANUP,
  },
  {
    id: "playwright-pg",
    label: "Playwright E2E — PostgreSQL binding",
    value: "13/13",
    detail: "Same suite, application bound to PostgreSQL as primary runtime database",
    source: CHANGELOG_CLEANUP,
  },
  {
    id: "build-production",
    label: "Production build (build:production)",
    value: "60 routes",
    detail: "Demo API routes structurally excluded and the demo switcher compiled to null components",
    source: CHANGELOG_CLEANUP,
  },
  {
    id: "build-standard",
    label: "Standard build",
    value: "62 routes",
    detail: "16 pages / 45 API routes; the standard build is what the competition demo runs",
    source: V6_AUDIT,
  },
  {
    id: "typecheck-lint",
    label: "Typecheck & lint",
    value: "Clean",
    detail: "TypeScript strict typecheck and ESLint both pass with no findings",
    source: CHANGELOG_CLEANUP,
  },
  {
    id: "failure-injection",
    label: "Failure injection (V6)",
    value: "10/10 PASS",
    detail:
      "Cleanup re-run: 9 PASS / 1 FINDING / 0 FAIL — the FINDING is the pre-existing, documented bare-`next start` instrumentation behavior; the enforced `server.mjs` entry passes its equivalent check",
    source: V6_AUDIT,
  },
];

/* ------------------------------------------------------------------ */
/* Verification areas (Evidence Center detail blocks)                  */
/* ------------------------------------------------------------------ */

export interface VerificationArea {
  id: string;
  title: string;
  status: "Verified" | "NOT VERIFIED";
  summary: string;
  evidence: string[];
  source: SourceRef;
}

export const verificationAreas: VerificationArea[] = [
  {
    id: "pg-durability",
    title: "PostgreSQL as primary runtime database",
    status: "Verified",
    summary:
      "PostgreSQL 16.16 is the primary runtime database (ADR-0013). The full application regression — not only the data-model suites — runs green on the PostgreSQL binding.",
    evidence: [
      "Vitest PostgreSQL modes: 214/214 (PG suites + app-on-PostgreSQL)",
      "PostgreSQL suites: 6/6 (3 concurrency + 3 transaction-rollback)",
      "Concurrent consent writes, audit-chain appends, and OTP requests pass on PostgreSQL",
    ],
    source: { document: "competition/final-evidence-package.md", section: "§6 Test evidence" },
  },
  {
    id: "oidc-persistence",
    title: "OIDC provider state durability",
    status: "Verified",
    summary:
      "Provider state (authorization codes, grants, refresh-token families, revocations) is persisted through a Prisma adapter (ADR-0014) instead of process memory, so a provider restart loses nothing.",
    evidence: [
      "Durability suite: 4/4 at instance level",
      "Process-level SIGKILL/restart run: 5/5 — refresh rotation still works, replay of the pre-kill token still revokes the family",
      "Revocation survives restart (RFC 7009 + RFC 7662 introspection, F-11)",
    ],
    source: { document: "docs/v6-changelog.md", section: "Phase 2 / Phase 9 records" },
  },
  {
    id: "key-rotation",
    title: "Signing-key rotation",
    status: "Verified",
    summary:
      "A KeyStore abstraction with a rotation CLI manages the RS256 signing keys. Rotation is rehearsed and tested end to end; the JWKS endpoint publishes public components only.",
    evidence: [
      "Tokens signed before rotation still verify after rotation via JWKS",
      "Retiring the old key ends its tokens; new tokens carry the new kid",
      "Log scan greps for the actual private-key fragment across all logs — absent",
    ],
    source: { document: "docs/final-technical-audit-v6.md", section: "Phase 4 — Key management" },
  },
  {
    id: "hash-chain",
    title: "Hash-chained audit with signed checkpoints",
    status: "Verified",
    summary:
      "AuditLog and ConsentHistory are SHA-256 hash-chained and anchored to Ed25519-signed checkpoints stored outside the database, checked by an independent verifier that reimplements both hash walks and imports no application chain code.",
    evidence: [
      "Anchor suite: 3/3, including full-chain-recomputation tamper detection",
      "Decisive test: history rewritten AND the whole chain recomputed (the app's own check passes) — the independent verifier still fails on head agreement",
      "Both databases anchored; verifiers exit 0 at AT_CHECKPOINT",
    ],
    source: { document: "docs/v6-changelog.md", section: "Phase 5 record" },
  },
  {
    id: "backup-restore",
    title: "Backup & restore",
    status: "Verified",
    summary:
      "PostgreSQL backup and restore were executed and the restored database's hash chains were cryptographically re-verified — timings were measured, never claimed as RPO/RTO.",
    evidence: [
      "Restore into a separate database on the V6 16-table schema, including OidcPayload",
      "Restored hash chains verified: audit 24/24, consent history 12/12 (V5 proof; re-proven on the V6 schema)",
      "SQLite backup/restore path also proven for the dev/test adapter",
    ],
    source: { document: "competition/final-evidence-package.md", section: "§10 Verified vs NOT VERIFIED" },
  },
  {
    id: "reliability",
    title: "Reliability & failure injection",
    status: "Verified",
    summary:
      "Failure behavior was injected and observed on the real five-process topology: processes degrade and recover correctly instead of failing silently.",
    evidence: [
      "Failure-injection suite: 10/10 PASS (V6); cleanup re-run 9 PASS / 1 documented FINDING / 0 FAIL",
      "Database restart: app readiness 503 while health stayed 200, then recovery to 200 with no process restarts",
      "Connection-pool exhaustion (connection_limit=2, 24 concurrent heavy requests): all 200",
      "Graceful shutdown: orchestrator SIGTERM → all five children exit 0, ports released",
    ],
    source: LOAD_REPORT,
  },
  {
    id: "demo-isolation",
    title: "Production demo-surface isolation",
    status: "Verified",
    summary:
      "Demo surfaces are gated at runtime by the canonical profile (ADR-0015/0016) and structurally excluded from the production build — not merely hidden in the UI.",
    evidence: [
      "Demo-isolation negative suite: 6/6 under APP_ENV=production, including query-parameter and header activation attempts and the ADMIN account",
      "Production build: 60 routes vs 62 standard; demo routes never compiled; bundle greps for demo surfaces, secrets, and private-key material all zero",
      "Live probes against the production artifact return 404 for demo endpoints, even with demo query params/headers",
    ],
    source: { document: "competition/final-cleanup-addendum.md", section: "Demo switcher removal" },
  },
];

/* ------------------------------------------------------------------ */
/* Security findings register                                          */
/* ------------------------------------------------------------------ */

export const securityFindings: SecurityFinding[] = [
  { id: "F-01", title: "Header-asserted actor role (x-nexus-role)", severity: "High", status: "Verified", closure: "Header path deleted (ADR-0007); actors are resolved from server-issued sessions only. Forged-header tests green on both database bindings.", source: SECURITY_REVIEW },
  { id: "F-02", title: "Consent ownership (BOLA)", severity: "Medium", status: "Verified", closure: "Owner-or-admin enforcement on consent reads and mutations; a cross-account attempt returns 403 with no state change.", source: SECURITY_REVIEW },
  { id: "F-03", title: "Admin endpoint authentication", severity: "Medium", status: "Verified", closure: "Admin reads require an authenticated ADMIN session (401/403/200 matrix); the demo-isolation suite proves no demo path mints an admin session under a strict profile.", source: SECURITY_REVIEW },
  { id: "F-04", title: "Session-revocation ownership", severity: "Medium", status: "Verified", closure: "Revocation verifies ownership against the authenticated actor, not a client-supplied claim.", source: SECURITY_REVIEW },
  { id: "F-05", title: "Session expiry enforcement", severity: "Medium", status: "Verified", closure: "Expiry is enforced on every authenticated request; expired sessions transition to EXPIRED (audited) and are rejected with 401.", source: SECURITY_REVIEW },
  { id: "F-06", title: "Audit / consent-history integrity", severity: "Medium", status: "Verified", closure: "SHA-256 hash chains (ADR-0008) plus Ed25519-signed external checkpoints and an independent verifier (V6).", source: SECURITY_REVIEW },
  { id: "F-07", title: "Email ownership verification", severity: "Medium", status: "Verified", closure: "Mechanics verified: single-use 256-bit tokens, HMAC digest stored, 15-minute TTL, atomic consumption. The delivery transport remains simulated — the vendor integration itself is NOT VERIFIED.", source: SECURITY_REVIEW },
  { id: "F-08", title: "Admin / sync endpoint authorization", severity: "Low", status: "Verified", closure: "sync/process requires ADMIN; session revalidation requires owner-or-admin.", source: SECURITY_REVIEW },
  { id: "F-09", title: "PII-derived token references", severity: "Low", status: "Verified", closure: "All PII-derived references replaced with CSPRNG opaque values; remaining Math.random uses are simulator/retry jitter only.", source: SECURITY_REVIEW },
  { id: "F-10", title: "OTP hashing", severity: "Low", status: "Verified", closure: "OTP challenges store HMAC-SHA-256(code) keyed by a server secret, compared with timingSafeEqual.", source: SECURITY_REVIEW },
  { id: "F-11", title: "OIDC revocation / introspection endpoints", severity: "Low", status: "Verified", closure: "RFC 7009 revocation and RFC 7662 introspection enabled (oidc-provider v9 ships them off by default); advertised in discovery; revocation survives provider restart.", source: SECURITY_REVIEW },
  { id: "F-12", title: "Hash-chain append retry exhaustion on PostgreSQL", severity: "Medium", status: "Verified", closure: "Found by the PG-bound regression in V6. Fixed with per-chain in-process append serialization plus jittered retries; the previously failing test passes on PostgreSQL.", source: SECURITY_REVIEW },
  { id: "F-13", title: "Outbox idempotency race → HTTP 500", severity: "Medium", status: "Verified", closure: "Found by the V6 load run. A unique-constraint hit on the idempotency key is now treated as the intended duplicate no-op; consent-write errors returned to 0% on re-run.", source: SECURITY_REVIEW },
  { id: "F-14", title: "Profile-derivation timing (startup vs runtime)", severity: "Low", status: "Verified", closure: "Fixed in the Final Security Cleanup (ADR-0016): one canonical resolution pinned at startup (NEXUS_PROFILE) for all five processes; 15 new tests plus live startup-failure checks.", source: SECURITY_REVIEW },
  { id: "F-15", title: "Anchor logs are per-database", severity: "Low", status: "Addressed", closure: "Anchor CLIs accept --anchors-dir; the delivered state keeps anchors/ (SQLite) and anchors-pg/ (PostgreSQL) separate, each independently verified.", source: SECURITY_REVIEW },
  { id: "RISK-01", title: "OIDC payload storage in the primary database", severity: "Info", status: "Accepted Risk", closure: "The Prisma adapter stores provider-serialized payloads (including refresh-token material) in the primary database — inherent to the library's persistence design. The database is already the trust boundary; payloads are never logged.", source: SECURITY_REVIEW },
];

/* ------------------------------------------------------------------ */
/* Load test — V5 SQLite vs V6 PostgreSQL, identical parameters        */
/* ------------------------------------------------------------------ */

export const loadTestRows: LoadTestRow[] = [
  { scenario: "OTP request (write)", requests: 120, concurrency: 5, sqliteP95Ms: 3485, pgP95Ms: 63, sqliteErrorRate: "2.5%", pgErrorRate: "0%", sqliteRps: 5.6, pgRps: 130.1, source: LOAD_REPORT },
  { scenario: "Consent write toggle", requests: 60, concurrency: 5, sqliteP95Ms: 5032, pgP95Ms: 134, sqliteErrorRate: "6.7%", pgErrorRate: "0%", sqliteRps: 4.7, pgRps: 61.5, source: LOAD_REPORT },
  { scenario: "OIDC discovery", requests: 300, concurrency: 10, sqliteP95Ms: 28, pgP95Ms: 49, sqliteErrorRate: "0%", pgErrorRate: "0%", sqliteRps: 1393.9, pgRps: 1250.3, source: LOAD_REPORT },
  { scenario: "OIDC JWKS", requests: 300, concurrency: 10, sqliteP95Ms: 6, pgP95Ms: 5, sqliteErrorRate: "0%", pgErrorRate: "0%", sqliteRps: 2648.3, pgRps: 2892.2, source: LOAD_REPORT },
  { scenario: "App health", requests: 300, concurrency: 10, sqliteP95Ms: 75, pgP95Ms: 73, sqliteErrorRate: "0%", pgErrorRate: "0%", sqliteRps: 276.1, pgRps: 266.6, source: LOAD_REPORT },
  { scenario: "Session validation", requests: 300, concurrency: 10, sqliteP95Ms: 79, pgP95Ms: 90, sqliteErrorRate: "0%", pgErrorRate: "0%", sqliteRps: 193.5, pgRps: 168.8, source: LOAD_REPORT },
  { scenario: "Ecosystem entitlements", requests: 200, concurrency: 10, sqliteP95Ms: 70, pgP95Ms: 95, sqliteErrorRate: "0%", pgErrorRate: "0%", sqliteRps: 235.9, pgRps: 152.6, source: LOAD_REPORT },
  { scenario: "Consent read", requests: 200, concurrency: 10, sqliteP95Ms: 96, pgP95Ms: 76, sqliteErrorRate: "0%", pgErrorRate: "0%", sqliteRps: 187.7, pgRps: 194.2, source: LOAD_REPORT },
  { scenario: "Admin dashboard", requests: 200, concurrency: 10, sqliteP95Ms: 309, pgP95Ms: 392, sqliteErrorRate: "0%", pgErrorRate: "0%", sqliteRps: 36.7, pgRps: 34.5, source: LOAD_REPORT },
];

export const loadTestNote =
  "Identical script, scenarios, request counts, and concurrency (scripts/load-test.mjs) on a 1.5-shared-CPU sandbox. Finding V5-M9 (the SQLite single-writer ceiling) is closed by measurement: write p95 improved ~55× (OTP) and ~38× (consent) with error rates at zero. Read paths are within sandbox noise. These are sandbox measurements, not production capacity claims.";

/* ------------------------------------------------------------------ */
/* Production build inventory                                          */
/* ------------------------------------------------------------------ */

export const buildInventory: SourcedMetric[] = [
  {
    id: "inv-standard",
    label: "Standard build",
    value: "62 routes",
    detail: "16 pages / 45 API routes, including the two demo API routes (runtime-gated)",
    source: { document: "docs/v6-changelog.md", section: "Final Security Cleanup addendum — build inspection" },
  },
  {
    id: "inv-production",
    label: "Production build (build:production)",
    value: "60 routes",
    detail: "/api/auth/demo-accounts and /api/auth/demo-login are never compiled; the demo switcher module is replaced by null components",
    source: { document: "docs/v6-changelog.md", section: "Final Security Cleanup addendum — build inspection" },
  },
  {
    id: "inv-greps",
    label: "Bundle inspection",
    value: "0 hits",
    detail: "Greps of the production bundle for demo surfaces, embedded secrets, and private-key material all return zero",
    source: { document: "docs/security-review.md", section: "Cleanup addendum — production build inspection" },
  },
];

/* ------------------------------------------------------------------ */
/* Technical limitations (Section F — mandatory transparency)          */
/* ------------------------------------------------------------------ */

export const limitations: Limitation[] = [
  {
    id: "lim-vendors",
    title: "Vendor integrations are simulated",
    status: "NOT VERIFIED",
    detail:
      "WhatsApp OTP delivery (Mekari Qontak), Firebase Auth, the CBN core subscription API, email delivery, and downstream services are simulated and labeled SIMULATED in the product. No real vendor message, token, or core-system call has ever occurred. Production contracts are documented (docs/integration-contracts.md §10); no vendor credentials exist.",
    source: { document: "competition/final-evidence-package.md", section: "§9 Production readiness assessment" },
  },
  {
    id: "lim-kms",
    title: "KMS/HSM key custody",
    status: "NOT VERIFIED",
    detail:
      "OIDC signing keys are demo-managed files (mode 0600, git-ignored). The KeyStore abstraction and rotation procedure exist and are tested, but no KMS or HSM was reachable in the sandbox, so managed key custody is not verified.",
    source: { document: "competition/final-evidence-package.md", section: "§9 Production readiness assessment" },
  },
  {
    id: "lim-docker",
    title: "Docker runtime",
    status: "NOT VERIFIED",
    detail:
      "No Docker binary exists in the sandbox. The Dockerfile and compose file were statically revised and YAML-parse validated only — no container has ever been built or run.",
    source: { document: "competition/final-evidence-package.md", section: "§10 Verified vs NOT VERIFIED" },
  },
  {
    id: "lim-npm-audit",
    title: "Dependency vulnerability scan (npm audit)",
    status: "NOT VERIFIED",
    detail:
      "npm audit is blocked by the sandbox egress policy (403 policy_denied, attempted in V5 and again in V6). What was verified instead: lockfile integrity hashes on 653/654 packages, every direct dependency at its wanted version, no deprecated or unused top-level packages found.",
    source: { document: "competition/final-evidence-package.md", section: "§9 Production readiness assessment" },
  },
  {
    id: "lim-anchor-storage",
    title: "Immutable external anchor storage",
    status: "NOT VERIFIED",
    detail:
      "Signed hash-chain checkpoints live in local anchors/ and anchors-pg/ directories on the same host. The external WORM / object-lock / transparency-log target and deployment procedure are documented, but until deployed, anchoring detects database-side rewriting only while the checkpoint file survives.",
    source: { document: "competition/final-evidence-package.md", section: "§9 Production readiness assessment" },
  },
  {
    id: "lim-email",
    title: "Email delivery transport",
    status: "NOT VERIFIED",
    detail:
      "Email ownership verification mechanics are real and verified (F-07: single-use 256-bit tokens, HMAC digest stored, 15-minute TTL, atomic consumption). The delivery transport itself is simulated — no email has ever been sent by a real provider.",
    source: { document: "docs/security-review.md", section: "F-07 closure" },
  },
  {
    id: "lim-oidc-payload",
    title: "OIDC payloads stored in the primary database",
    status: "Accepted Risk",
    detail:
      "The durable OIDC adapter stores provider-serialized payloads — including refresh-token material — in the primary database. This is inherent to oidc-provider's persistence design; the database is already the system's trust boundary, and payloads are never logged.",
    source: { document: "docs/security-review.md", section: "Accepted Risk register" },
  },
  {
    id: "lim-entrypoint",
    title: "Production must start via server.mjs",
    status: "Operational requirement",
    detail:
      "Bare `next start` has a documented instrumentation quirk (a validation throw may be logged while the server keeps serving). The enforced production entrypoint is server.mjs (`npm run start`), which validates the canonical profile before opening a port and exits 1 on invalid configuration.",
    source: { document: "competition/final-evidence-package.md", section: "§11 Known limitations" },
  },
  {
    id: "lim-webhooks",
    title: "Webhook signature & replay protection",
    status: "NOT VERIFIED",
    detail:
      "Webhook signature and replay protection exist only as a designed contract (docs/integration-contracts.md), not as implemented code — there was no natural seam in the simulated integration code, and no insecure placeholder was shipped.",
    source: { document: "competition/final-evidence-package.md", section: "§11 Known limitations" },
  },
];

/** Simulated components, labeled as such wherever they appear. */
export interface SimulatedComponent {
  name: string;
  simulation: string;
  realSeam: string;
  source: SourceRef;
}

export const simulatedComponents: SimulatedComponent[] = [
  {
    name: "WhatsApp OTP delivery (Mekari Qontak)",
    simulation: "Mock provider; the demo code is shown under a DEMO ONLY banner in development profile",
    realSeam: "The OTP lifecycle is real: CSPRNG 6-digit codes, HMAC-SHA-256 storage, 5 attempts, 5-minute TTL, cooldown and rate caps",
    source: { document: "competition/final-evidence-package.md", section: "§3 Architecture in brief — Simulated components" },
  },
  {
    name: "Firebase Auth",
    simulation: "Adapter stub that refuses with a not-configured error without FIREBASE_* credentials",
    realSeam: "Documented Custom Token → ID Token sequence; the two token types are kept as separate references",
    source: { document: "competition/final-evidence-package.md", section: "§3 Architecture in brief — Simulated components" },
  },
  {
    name: "CBN subscription check",
    simulation: "Deterministic server-side rule standing in for the CBN core API",
    realSeam: "Server-side-only check inside an admin-gated route; the tier is derived from the result, never client-assigned",
    source: { document: "competition/final-evidence-package.md", section: "§3 Architecture in brief — Simulated components" },
  },
  {
    name: "Email delivery",
    simulation: "Simulated transport",
    realSeam: "Verification mechanics are real: 256-bit single-use tokens, HMAC digest stored, 15-minute TTL, atomic consumption",
    source: { document: "competition/final-evidence-package.md", section: "§3 Architecture in brief — Simulated components" },
  },
  {
    name: "OIDC client applications (diCBN, DramaHits, PasarGames.id)",
    simulation: "Simulated client applications standing in for the real services",
    realSeam: "Real openid-client flows against the real oidc-provider instance — the federation protocol is not simulated",
    source: { document: "competition/final-evidence-package.md", section: "§3 Architecture in brief — Simulated components" },
  },
];
