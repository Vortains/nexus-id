# Demo Script — NEXUS-ID (16 steps)

A complete presenter walkthrough, from anonymous guest to Tier 2, through a consent revocation and a simulated downstream outage, ending at the audit trail.

> **V2 presenter note (2026-12-08):** authorization is session-based now. Steps that use admin surfaces (`/accounts`, `/sync` processing, `/audit`) require signing in as the seeded ADMIN (**Nadia Prameswari**) through the *demo account switcher* on `/auth` — it issues a real server session (the V1 role header no longer exists). The Consent Hub steps work signed in as the journey user themselves (owners manage their own consent; admins may manage any). Consent revocation now asks for confirmation — click **Revoke consent** in the dialog. Optional V2 beat: on `/simulator`, set WhatsApp OTP to TIMEOUT, request an OTP (it fails with a provider error), set it back to NORMAL, and retry successfully.

**Before you start**

```bash
npm install
npm run db:setup
npm run dev        # http://localhost:3000
```

Demo mode should be on (`NEXUS_DEMO_MODE=true`) so the WhatsApp OTP code is shown in the DEMO ONLY banner — no real WhatsApp message is sent. Keep the CBN IDs below to hand.

**The one-sentence story for the audience:** *One identity for the whole DIGDAYA NEXUS ecosystem — DramaHits, PasarGames.id, and diCBN — where tier is earned and verified by the server, consent is controlled by the user in one place, and every downstream service provably stays in sync.*

---

## Act 1 — Guest to registered (Tier 0 → Tier 1)

### Step 1 — Land on the Identity Overview Dashboard (`/`)

Show the seeded ecosystem: 12 users across tiers, sync health, and downstream services.

> **Talking point:** "This is the operator's view of one identity layer for three products. Everything you'll see me do as a user shows up here and in the audit log."

### Step 2 — Start as a guest (`/auth`)

Choose guest access. A `GUEST_DEVICE` identity is created.

> **Talking point:** "No sign-up wall. A guest gets a real, trackable identity — just the lowest trust level."

### Step 3 — Show Tier 0 and guest entitlements (`/accounts`)

Point out **Tier 0** and the base entitlement only.

> **Talking point:** "Tier is not a label someone assigns. It is *derived* from what identity evidence the account actually has. A device alone derives Tier 0."

### Step 4 — Register with WhatsApp OTP (`/auth`)

Request an OTP, read the code from the **DEMO ONLY** banner, and verify it.

> **Talking points:**
> - "Delivery is simulated — Mekari Qontak is not connected in this prototype — but the OTP lifecycle is real: the code is stored only as a SHA-256 hash with a phone salt, it expires in 5 minutes, resend is cooled down for 30 seconds, and you're limited to 5 attempts and 5 requests per 15 minutes."
> - "The code is never logged and never appears in the audit trail."

### Step 5 — Show Tier 1 and the Tier 1 entitlements (`/accounts`)

The account is now **Tier 1**, with `WATCHLIST`, `GAME_UID_LINK`, `TX_HISTORY`, and `LOYALTY` added on top of `BASE`.

> **Talking point:** "A verified WhatsApp identity derives Tier 1, and entitlements are derived separately from tier — two small, testable rules instead of flags scattered across three products."

## Act 2 — Granular consent

### Step 6 — Open the Granular Consent Hub (`/consent`)

Show the three purposes, all independently controlled: `SSO_AUTHENTICATION` (essential), `PROFILE_LINKING` (optional), `MARKETING_COMMUNICATION` (optional).

> **Talking point:** "Consent is not one 'accept all' switch. Each purpose has its own record, its own status, and its own version."

### Step 7 — Enable SSO authentication

Grant `SSO_AUTHENTICATION`. Note the version bump and the history entry.

### Step 8 — Enable profile linking

Grant `PROFILE_LINKING` separately.

> **Talking point (steps 7–8):** "Each grant is a separate, versioned change with an append-only history row. History is never rewritten — we can always answer 'what did this user consent to, and when did it change?'"

### Step 9 — Enable marketing communication

Grant `MARKETING_COMMUNICATION`.

> **Talking point:** "Hold on to this one — in Act 4 we revoke it, and you'll watch the whole ecosystem react. The source of truth is this central registry, never a token. Tokens only hold a snapshot."

## Act 3 — Linking CBN (Tier 1 → Tier 2)

### Step 10 — Link the CBN account (`/accounts`)

Link CBN ID **`CBN-88001236`**.

> **Talking point:** "Linking is just a claim. The tier only moves if the *server* verifies it — the browser can never set `verifiedByServer`."

### Step 11 — Server verification → Tier 2 + entitlements

Show the account now at **Tier 2**, with `CROSS_PLATFORM_SSO`, `DRAMAHITS_VIP`, `PASARGAMES_EXCLUSIVE`, and `SPEED_BOOST_50` added.

> **Talking points:**
> - "The server-side check passed: the ID is well-formed — `CBN-` plus 8 digits — and in this demo rule an even final digit means an active subscription. 6 is even, so the relationship is ACTIVE and server-verified."
> - "In production this check calls diCBN. Here it's a deterministic simulation — but the architecture point stands: verification is server-side, and Tier 2 needs Tier 1 *plus* an ACTIVE, server-verified CBN relationship."

**Optional failure case (show if time allows):** link a CBN ID ending in an odd digit, e.g. one ending in **5**. Verification fails and the account **stays Tier 1**.

> **Talking point:** "Same form, same user action — different server answer, different tier. That's derivation working as intended. The seed data even includes a SUSPENDED CBN relationship that derives Tier 1 for the same reason."

## Act 4 — Revocation and anti-desync

### Step 12 — Revoke marketing consent (`/consent`)

Revoke `MARKETING_COMMUNICATION` using the dedicated revoke action. Note the version bump, the history entry, and that the session's claims snapshot is now flagged **stale** (revalidatable via session revalidation).

> **Talking point:** "Revocation is a first-class endpoint, not an edit. And notice the stale-claims flag: any token issued earlier still *says* marketing is granted — which is exactly why we never treat a JWT as consent truth."

### Step 13 — Show the sync event (`/sync`)

Open the Anti-Desync Control Center and find the `CONSENT_REVOKED` sync event heading to the downstream targets.

> **Talking point:** "Every consent change writes outbox events — one per downstream service — with an idempotency key built from the change type, user, target, purpose, and consent version. Delivering the same event twice changes state once."

### Step 14 — Simulate a downstream failure

On `/sync`, toggle the **DramaHits outage** (set DramaHits unavailable), then process sync. Watch the event fail, return to `PENDING`, and retry with exponential backoff; after **3 attempts** it lands in the **dead-letter queue** (`DEAD_LETTER`) with its failure reason.

> **Talking points:**
> - "Retries back off exponentially — base 2 seconds here, deliberately demo-scaled so you can watch it. Production would back off in minutes."
> - "Nothing is silently lost. A failed event is visible, reasoned, and replayable — that's the difference between desync and a queue."
> - "And while consent state is uncertain, marketing processing fails *closed*. Authentication, payment verification, fraud, and order-integrity checks are never fail-open."

### Step 15 — Restore the service and replay the DLQ event

Toggle DramaHits back to available, then **replay** the dead-lettered event (an admin, policy-gated action). It resets to `PENDING` with 0 attempts, processes successfully, and the DramaHits mirror state updates.

> **Talking point:** "Replay is policy-gated — an operator action, not something a user session can do. Once the service is back, one replay converges the mirror with the registry. Desync resolved, provably."

## Act 5 — Proof

### Step 16 — Finish on the audit trail (`/audit`)

Walk the audit log from the top: guest creation, OTP registration, the three consent grants, CBN linking and verification, the marketing revocation, the sync failure and dead-lettering, and the replay.

> **Talking points:**
> - "Every step of this demo is here, in order — and notice what's *not* here: no OTP codes, no tokens, no raw phone numbers or emails. PII is masked server-side."
> - "One identity, derived tiers, user-controlled consent, and a sync pipeline that cannot silently drift. That's NEXUS-ID."

**If asked "what's real and what's simulated?"** — be direct: tier/consent/OTP/sync/policy logic and the database are genuinely implemented; WhatsApp delivery (Mekari Qontak), Firebase, the diCBN check, and the downstream services are simulated behind production-shaped interfaces. See the "Simulated vs genuinely integrated" note in each document in `docs/`.

## Act 6 (V3) — The consumer and ecosystem experience

### Step 17 — Become the customer (`/my`)

Sign in as the user you registered in Act 1 (or use the demo switcher) and open **My NEXUS-ID** from the sidebar. Walk the portal: Overview (tier, providers, entitlements, security notifications), My Profile (only the display name is editable — tier, role, and verification are server-owned), Security & Sessions (revoke a session and watch it die everywhere).

> **Talking point:** "The portal has no userId parameter anywhere — it can only ever show the signed-in person's own account. Cross-account access isn't checked; it's unrepresentable."

### Step 18 — Link CBN as the customer (`/my/accounts`)

Link an email, show the duplicate refusal with Dewi's `CBN-88001234`, then link your own even-digit CBN ID. The **server** verifies the subscription through the simulator and Tier 2 unlocks — no admin involved this time.

### Step 19 — One identity, three services (`/ecosystem`)

Open the ecosystem page. The pinned identity bar shows one session across services: diCBN recognizes the ACTIVE relationship and Speed Boost, DramaHits shows VIP + watchlist, PasarGames.id shows the Game UID and Game Pass eligibility.

> **Talking point:** "None of these services stores its own membership flag. Every panel is derived at read time from the same identity and relationship — so they cannot disagree."

### Step 20 — The suspension (`/accounts` → `/ecosystem`)

As ADMIN, set the account's CBN eligibility to **SUSPENDED**. Switch back to the customer, refresh `/ecosystem`: VIP locked, Game Pass ineligible, Speed Boost inactive, portal back at Tier 1.

> **Talking point:** "One central change, every surface consistent on the next read. That's the desync problem from Act 4, solved at the identity layer too."
