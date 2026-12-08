# Integration Contracts — NEXUS-ID V4

This document describes the boundaries between NEXUS-ID and the systems it
integrates with: what each interface promises, how failures behave, and —
explicitly — what is **implemented**, what is **simulated**, and what is
**designed but not yet implemented**. Simulation is never presented as a
real connection.

Status legend: ✅ implemented and tested · 🟡 simulated implementation
(real interface, fake transport/effect, labeled in the UI) · 📐 contract
designed, implementation pending a real vendor/project.

---

## 1. Integration inventory

| # | Integration | Direction | Status | Code |
|---|---|---|---|---|
| 1 | WhatsApp OTP delivery (Mekari Qontak) | outbound | 🟡 simulated | `MockWhatsAppOtpProvider` in `src/server/auth.ts` |
| 2 | Firebase Auth (custom token → ID token) | outbound | 📐 adapter refuses without credentials | `FirebaseAuthAdapter` in `src/server/auth.ts` |
| 3 | Email magic-link delivery | outbound | 🟡 simulated transport, ✅ real verification | `src/server/email-verification.ts` (V4/F-07) |
| 4 | CBN subscription verification (diCBN core) | outbound | 🟡 simulated | `performCbnLink` in `src/server/services.ts` via the simulator |
| 5 | Downstream delivery to diCBN / DramaHits / PasarGames.id | outbound (outbox) | 🟡 simulated delivery, ✅ real outbox semantics | `processSyncEvent` in `src/server/services.ts` |
| 6 | OIDC federation (NEXUS-ID as provider) | inbound | ✅ implemented (V4) | `oidc/provider.mjs`; clients in `clients/` |
| 7 | Vendor webhooks (e.g. CBN status push) | inbound | 📐 contract below; no endpoint exists yet | — |

Every simulated call passes through the **Integration Simulator**
(`src/server/simulator.ts`), which can inject `TIMEOUT`, `UNAVAILABLE`,
and `INVALID_RESPONSE` faults per integration and writes every call to
the simulation call log. Callers must treat a non-`SUCCESS` outcome
exactly as they would treat the corresponding real vendor fault.

## 2. Authentication provider interface

Implemented in `src/server/auth.ts`:

```ts
interface AuthProvider {
  readonly name: string;
  readonly simulated: boolean;
  requestOtp(phone): Promise<{ ok: true; demoCode?; expiresInSeconds }
                           | { ok: false; error; retryAfterSeconds? }>;
  verifyOtp(phone, code): Promise<{ ok: true; providerUserRef }
                                | { ok: false; error: "INVALID_CODE" | "EXPIRED"
                                          | "TOO_MANY_ATTEMPTS" | "NO_CHALLENGE";
                                    attemptsRemaining? }>;
  createSessionTokens(providerUserRef): Promise<{ customTokenRef; idTokenRef }>;
}
```

Contract points:

- **Delivery and verification are separate.** The WhatsApp provider
  delivers the code; NEXUS-ID verifies it server-side. The Firebase
  adapter never sends or verifies OTPs — it mints/exchanges tokens after
  NEXUS-ID verification. The adapter enforces this by throwing from the
  OTP methods.
- **Challenges are stored as HMAC-SHA-256 digests** keyed by a server
  secret (`OTP_HMAC_SECRET`), compared in constant time
  (V4/F-10, `src/domain/otp.ts`). Plaintext codes are never stored or
  logged; in demo mode the code is returned to the caller **only** so the
  UI can display it labeled DEMO ONLY.
- **Rate limits are part of the contract**: 30 s resend cooldown, at most
  5 challenges per phone per 15 minutes, 5 verification attempts per
  challenge, 5-minute challenge TTL (`decideOtpRequest` / `verifyOtp` in
  `src/domain/otp.ts`).
- **Token references are opaque**: `createSessionTokens` returns
  CSPRNG references (`crypto.randomBytes`), never derived from the phone
  number or any PII (V4/F-09).
- **Failure shape**: provider failures are values, not exceptions, so
  routes can map them to stable API errors. Simulator faults surface as
  `SIMULATED_PROVIDER_<OUTCOME>` and the route fails the request — no
  challenge is created on a failed delivery.

## 3. Email ownership verification (V4, F-07)

`src/domain/email-verification.ts` (policy) and
`src/server/email-verification.ts` (issuance/consumption):

- Tokens are 256-bit CSPRNG values; only an HMAC-SHA-256 digest (keyed by
  `EMAIL_VERIFICATION_SECRET`) is stored, with purpose (`SIGNIN`/`LINK`),
  the email, and — for linking — the owning account id.
- Single-use, 15-minute TTL, superseding: issuing a new token burns prior
  unconsumed tokens for the same email+purpose. Consumption is an atomic
  conditional update (`consumedAt: null`), so concurrent double-spend
  yields exactly one success. Expired tokens are burned on presentation.
- Issuance is rate-limited (30 s cooldown while a token is outstanding;
  at most 5 issuances per email+purpose per 15 minutes).
- Delivery is 🟡 **simulated**: in demo mode the token is returned to the
  UI in a red DEMO ONLY box ("open the magic link"), exactly like the OTP
  pattern. A production deployment replaces only the transport (a real
  mailer behind the same issuance function); the verification mechanics
  do not change.
- Token material never appears in logs or audit details; audit events
  record issuance/consumption metadata only.

## 4. CBN subscription verification interface

Implemented (simulated) in `performCbnLink` (`src/server/services.ts`):

```
verifyCbnSubscription(cbnId) -> { status: ACTIVE | SUSPENDED | NOT_FOUND, verifiedByServer: true }
```

Contract points:

- **Server-side only.** The client submits a CBN customer id and nothing
  else; any client-asserted verification result is rejected (HTTP 422).
  Tier 2 is derived exclusively from this server-side result plus the
  identity record — the "three facts stay separate" rule (identity
  status, customer relationship, entitlement) is enforced here.
- The simulated diCBN core answers from the seeded customer registry
  (`src/domain/cbn.ts`); unknown ids return NOT_FOUND and change nothing.
- Simulator faults abort the link before any write: `TIMEOUT` /
  `UNAVAILABLE` → HTTP 503, `INVALID_RESPONSE` → fail closed.
- Every outcome (link, rejection, suspension-driven downgrade) is
  audit-logged and emits entitlement sync events through the outbox (§5).

## 5. Downstream delivery interface (outbox)

Implemented in `emitSyncEvents` / `processSyncEvent` / `replaySyncEvent`
(`src/server/services.ts`), policy in `src/domain/sync.ts` and
`src/domain/backoff.ts`:

- **Events are facts, written transactionally with the change that caused
  them** (consent change, eligibility change, link/unlink). Each event
  carries: `id`, `userId`, `targetService`, `type`, `payload`,
  `idempotencyKey` (unique per logical delivery), and `correlationId`.
- **Idempotent application**: an event whose idempotency key was already
  processed — or that is already `PROCESSED`/`DEAD_LETTER` — short-circuits
  as `DUPLICATE` before any vendor call. Double delivery never
  double-applies (proven in the audit test-suite, 34/34 checks).
- **Retry with exponential backoff**: `backoffDelaySeconds` =
  base × 2^(attempt−1) + deterministic jitter, demo-scaled base 2 s
  (production schedule in `docs/anti-desync.md`); at most
  `SYNC_MAX_ATTEMPTS = 3` attempts, then the event moves to the
  **dead-letter queue**.
- **DLQ replay is admin-only** and re-enters the same processing path
  (idempotency still applies). Non-admin replay is refused (403).
- **Delivery effect is simulated** 🟡: `processSyncEvent` calls the target
  through the Integration Simulator; availability toggles and fault modes
  shape the outcome, and each attempt is written to the simulation call
  log under the event's correlation id. Replacing the simulator call with
  a real HTTP delivery changes nothing about the outbox semantics.
- **Consent changes are not eventually-consistent for authorization**:
  downstream copies are informational. Authorization reads (including
  OIDC userinfo, §7) consult the central consent registry, so revocation
  is effective at the processing boundary even while a sync event is
  still retrying.

## 6. Webhook authentication & replay protection — 📐 designed, not implemented

No vendor webhook endpoint exists in this codebase yet: all inbound
vendor communication today is either the simulated registry reads above
or the OIDC flows in §7. When a vendor (most likely diCBN, for
subscription-status pushes) is connected, webhooks MUST implement:

1. **Signature verification**: HMAC-SHA-256 over the raw request body
   with a per-vendor secret held in the environment, compared with
   `crypto.timingSafeEqual`. Requests with a missing/invalid signature
   are rejected 401 before any parsing or state change. (This is the
   same primitive already used for OTP and email-token digests.)
2. **Replay window**: a signed timestamp header; requests older than
   5 minutes are rejected. The vendor's event id is stored with a unique
   constraint and processed through the same idempotency machinery as the
   outbox (§5), so a replay inside the window is a safe no-op.
3. **Effect discipline**: a webhook may only *propose* a state change
   (e.g. "CBN relationship SUSPENDED"); NEXUS-ID re-derives tier and
   entitlements centrally and emits its own outbox events. A webhook
   never writes entitlements directly.
4. **Audit**: every accepted webhook writes a hash-chained audit entry
   with the vendor event id and correlation id — never the signature or
   secret.

Implementation status: **contract only**. There is no natural seam to
attach a real vendor webhook to in the simulated codebase — the CBN
registry is read synchronously in-process — so no endpoint was built
rather than shipping an unauthenticated placeholder.

## 7. OIDC federation interface (V4, ✅ implemented)

NEXUS-ID is an OpenID Connect Provider (`oidc/provider.mjs`,
node-oidc-provider) and the three services are relying parties
(`clients/`, openid-client). Full design: ADR-0010.

- Authorization Code Flow + PKCE (S256, required), exact redirect-URI
  matching, `state` + `nonce`, RS256 ID tokens published via JWKS,
  discovery at `/.well-known/openid-configuration`.
- Scopes: `openid profile email entitlements` (essential) vs
  `marketing` / `offline_access` (optional, separately consented at the
  IdP). The `marketing` scope can only enter a grant while the central
  Marketing Communication consent is `GRANTED` — enforced server-side at
  grant time, not just in the consent UI.
- Claims are read live from the central registry on every issuance and
  every userinfo call; see §5 for the revocation boundary. ID tokens are
  point-in-time snapshots (10-minute lifetime); access tokens live
  10 minutes; refresh tokens rotate on every use and replay of a consumed
  token revokes the grant family.
- Clients hold **no** membership state: tier and entitlements arrive only
  inside tokens/userinfo responses.

## 8. Correlation IDs & structured integration logs

- Every simulator call writes a `SimulationCallLog` row: integration,
  operation, outcome, latency, request/response summaries (PII-masked —
  phone numbers appear as `…123`), and a `correlationId`. Outbox delivery
  passes the **event's** correlation id, so one business action can be
  followed from the API route → audit entry → outbox event → delivery
  attempts by a single id.
- Audit entries (`AuditLog`) are append-only and hash-chained
  (`src/domain/hashchain.ts`); consent changes have their own chain
  (`ConsentHistory`). Chain integrity is verifiable at
  `GET /api/audit/integrity`.
- Secrets, OTP codes, email tokens, session tokens, and client secrets
  never appear in any log or audit detail — summaries are written by the
  call sites with that rule, and token values are only ever handled as
  digests outside their single legitimate use.

## 9. Environment & secrets for integrations

See `docs/deployment.md` for the full list. Integration-relevant entries:
`OTP_HMAC_SECRET`, `EMAIL_VERIFICATION_SECRET`, `OIDC_ISSUER`,
`OIDC_COOKIE_KEYS`, `DICBN_CLIENT_SECRET`, `DRAMAHITS_CLIENT_SECRET`,
`PASARGAMES_CLIENT_SECRET`, `NEXUS_DEMO_MODE`. Demo fallbacks exist for
local runs only, are labeled as such in code, and must be replaced by
real secret management (and the demo surfaces removed) before any
non-demo deployment.

---

## 10. Vendor production contracts (V6, Phase 6)

V6 adds the production-facing contract for each vendor: what the real
integration must look like when credentials and vendor sandbox access
exist. **No vendor credentials or official sandbox access exist for
this project; no vendor integration is built or claimed. Every vendor
below is NOT VERIFIED.** The simulator remains the only transport, and
it stays labeled SIMULATED in the UI and in the call log. Timeouts and
retry numbers below are the contract requirements the real adapter
must implement and be tested against — they are requirements, not
measurements.

### 10.1 Mekari Qontak — WhatsApp OTP delivery

- **Contract**: send a 6-digit OTP to a WhatsApp number via the
  Qontak messaging API; delivery status returned synchronously,
  delivery receipts asynchronous.
- **Auth**: vendor API key / OAuth2 client credentials over HTTPS,
  provisioned per environment; never in source or logs.
- **Timeouts**: connect ≤ 2 s, total request ≤ 5 s (OTP UX budget).
- **Retry**: at most 1 retry on 5xx/timeout, only with the same
  idempotency key; never retry on 4xx.
- **Idempotency**: one OTP challenge = one vendor message. The
  challenge row (already single-active per phone, HMAC-hashed code)
  is the idempotency anchor; a resend creates a NEW challenge only
  after the existing cooldown — enforced today by
  `decideOtpRequest`.
- **Error mapping**: vendor 4xx (invalid number) → `OTP_DELIVERY_FAILED`
  surfaced to the user as a generic failure; vendor 5xx/timeout →
  `OTP_PROVIDER_UNAVAILABLE`; both fail CLOSED — no session, no code
  surfacing outside demo mode.
- **Rate limits**: respect vendor quota headers; the local per-phone
  rate limits (cooldown + hourly cap) already bound request rate
  below typical vendor quotas.
- **Observability**: every call logged with correlation ID, latency,
  vendor status — never the code itself (structural rule, enforced by
  the log redaction scan).
- **Fallback**: none that weakens auth. If delivery is down, sign-in
  via OTP is down; email and CBN paths remain. FAIL-CLOSED.

### 10.2 Firebase Auth — custom-token exchange

- **Contract**: backend mints a Firebase custom token (Admin SDK) for
  the verified NEXUS-ID identity; client exchanges it via
  `signInWithCustomToken` for a Firebase ID token; backend verifies
  the ID token before session issuance.
- **Auth**: service-account credentials (Google ADC) on the backend
  only; ID-token verification against Google's JWKS with audience =
  the Firebase project ID.
- **Timeouts**: token verification is local (JWKS cached); custom-token
  minting ≤ 3 s.
- **Retry**: none on minting (a retry could double-mint; the client
  restarts the flow instead). JWKS fetch retries with backoff.
- **Idempotency**: custom tokens are single-exchange by Firebase
  semantics; the NEXUS-ID session is issued exactly once per verified
  ID token presentation.
- **Error mapping**: expired/invalid ID token → 401
  `FIREBASE_TOKEN_INVALID`; project/audience mismatch → 401, audited
  as a security event.
- **Rate limits**: Firebase quotas are per-project; the local OTP and
  session rate limits bound minting volume.
- **Observability**: correlation ID propagated; token values never
  logged (digests only, as today).
- **Fallback**: FAIL-CLOSED. The current `FirebaseAuthAdapter` already
  refuses to operate without credentials rather than simulating
  success — that behavior is the contract.

### 10.3 CBN — identity & subscription verification (diCBN core)

- **Contract**: (a) verify a CBN customer identity presented at
  linking time; (b) verify subscription status server-side before any
  Tier 2 activation; (c) receive status-change notifications
  (ACTIVE → SUSPENDED etc.).
- **Auth**: mutual TLS or signed requests (HMAC over body + timestamp)
  — to be fixed with diCBN; the webhook half of this contract is
  section 6 (designed, not implemented).
- **Timeouts**: verification ≤ 4 s total; it sits on the linking path,
  not on every request (relationship state is cached in the
  CustomerRelationship row and re-verified on change events).
- **Retry**: verification reads are idempotent — up to 2 retries with
  exponential backoff on 5xx/timeout. No retry on a definitive
  "not a customer" answer.
- **Idempotency**: linking is keyed by (userId, provider, externalId)
  with a uniqueness rule — a duplicate link attempt is a 409 today
  and must remain one against the real API.
- **Error mapping**: customer-not-found → link rejected
  (`CBN_NOT_CUSTOMER`); subscription inactive → Tier 2 refused
  (server-side, as today — the client cannot assert verification);
  vendor unavailable → linking fails closed, Tier unchanged.
- **Rate limits**: per the diCBN partner agreement; local linking
  attempts are already rate-limited by the session + audit trail.
- **Observability**: every verification logged with correlation ID and
  outcome; the simulator's fault modes (TIMEOUT / UNAVAILABLE /
  INVALID_RESPONSE) exist precisely to rehearse these paths.
- **Fallback**: FAIL-CLOSED for Tier 2 (money/entitlement path): no
  verification, no upgrade. Downgrades on SUSPENDED apply immediately
  when a verified status change arrives.

### 10.4 Email delivery provider (verification tokens, F-07)

- **Contract**: deliver a single-use verification link/token to an
  email address. The token mechanics (256-bit, HMAC digest at rest,
  15-min TTL, supersession, atomic consumption) are implemented and
  tested today; only the transport is simulated.
- **Auth**: provider API key (e.g. transactional-email service) over
  HTTPS, per-environment.
- **Timeouts**: enqueue ≤ 3 s; delivery itself is asynchronous and
  outside the request path.
- **Retry**: provider-side delivery retries per provider policy; the
  application never re-sends automatically — re-issuance is a user
  action bounded by the existing issuance cooldown + cap.
- **Idempotency**: token issuance supersedes prior unconsumed tokens
  for the same (email, purpose), so a duplicate send can never create
  two live tokens.
- **Error mapping**: hard bounce → issuance reported as failed
  generically (no address-existence oracle beyond what the flow
  already reveals); provider outage → token NOT issued (fail-closed:
  no undelivered live token left behind — issuance and send must be
  ordered send-then-store or store-as-pending in the real adapter).
- **Rate limits**: existing issuance caps (cooldown + hourly cap per
  email/purpose) are the primary control.
- **Observability**: message ID + correlation ID logged; the token
  itself never appears in logs, audit, or the UI outside demo mode.
- **Fallback**: FAIL-CLOSED for email sign-in and email linking (both
  are ownership proofs).

### 10.5 Downstream services — diCBN, DramaHits, PasarGames.id

- **Contract**: NEXUS-ID pushes consent/entitlement changes via the
  outbox (SyncEvent) and the services pull truth via OIDC claims /
  userinfo. Central consent records are the source of truth — a
  service never treats a stale token claim as authoritative for
  marketing consent (proven in the federation suites).
- **Auth**: per-service credentials (OIDC client secrets today;
  mTLS or signed webhooks for push in production).
- **Timeouts**: delivery attempt ≤ 5 s per event.
- **Retry**: exponential backoff (~2 s, ~4 s, …) to the existing
  max-attempts budget, then DLQ — implemented and tested today.
- **Idempotency**: every event carries an idempotency key; receivers
  must deduplicate on it (duplicate delivery is detected without
  double-apply — tested today against the simulated receivers).
- **Error mapping**: receiver 4xx (unknown user) → DLQ with reason;
  5xx/timeout → retry path; poison events never block the queue.
- **Rate limits**: the outbox processor drains sequentially per
  service today; production throughput targets are a per-service
  agreement, not an assumption.
- **Observability**: per-event status, attempts, and DLQ depth are on
  the ops dashboard; correlation IDs link an event to its audit rows.
- **Fallback**: FAIL-CLOSED for consent revocation — a service that
  cannot confirm the current central decision must treat marketing
  consent as NOT granted (proven: revocation blocks marketing even
  while a session snapshot still says GRANTED).

### Vendor status summary (V6)

| Vendor | Interface ready | Transport | Status |
|---|---|---|---|
| Mekari Qontak (WhatsApp OTP) | ✅ `AuthProvider` | simulated | **NOT VERIFIED** |
| Firebase Auth | ✅ adapter (refuses w/o credentials) | none | **NOT VERIFIED** |
| CBN identity/subscription | ✅ domain + simulator | simulated | **NOT VERIFIED** |
| Email delivery | ✅ token mechanics real | simulated | **NOT VERIFIED** |
| Downstream services | ✅ outbox real, receivers simulated | simulated | **NOT VERIFIED** |
