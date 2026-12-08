# Authentication Flow

## The `AuthProvider` interface

All authentication goes through the `AuthProvider` interface in `src/server/auth.ts`. Callers depend on the interface, not on a specific provider, so a simulated provider in the demo and a real provider in production share the same call sites. See [ADR-0003](adr/0003-mock-auth-adapter-firebase-interface.md).

## Providers

### Guest access

`POST /api/auth/guest` creates an anonymous/guest identity backed by a `GUEST_DEVICE` identity provider. This derives **Tier 0** and only guest entitlements. See [tier-management.md](tier-management.md).

### WhatsApp OTP — `MockWhatsAppOtpProvider`

The demo provider simulates Mekari Qontak WhatsApp delivery. **It is simulated, not connected** to Mekari Qontak.

Flow:

```text
1. POST /api/auth/otp/request   { phone }
2. Server creates an OtpChallenge:
   - code hashed with SHA-256 + phone salt (only codeHash is stored)
   - 5-minute expiry
   - 30-second resend cooldown
   - max 5 verification attempts
   - max 5 requests per 15 minutes per phone
3. POST /api/auth/otp/verify    { phone, code }
   - timing-safe comparison against codeHash
   - on success the challenge is consumed and a session is issued
```

Rules and safeguards:

- Plaintext codes are **never stored and never logged**. Only `codeHash` exists in the database (`OtpChallenge` model).
- Expired, consumed, or attempt-exhausted challenges cannot verify.
- Rate limits (5 requests / 15 min / phone) and the resend cooldown are enforced server-side.
- **Demo mode:** when `NEXUS_DEMO_MODE=true`, the request response returns the code so the UI can display it in a clearly labelled **DEMO ONLY** banner. This exists solely so a presenter can complete the flow without a real WhatsApp message. It must never be enabled outside the demo.

Successful WhatsApp verification creates/uses a `WHATSAPP` identity provider and derives **Tier 1**.

### Email sign-in

`POST /api/auth/email` implements a **simulated magic link** flow. It exercises the same identity-provider and session machinery with an `EMAIL` provider and derives **Tier 1**. No real email is sent in the prototype.

### CBN sign-in / linking

`POST /api/auth/cbn` and the account `link-cbn` route attach a CBN identity / customer relationship. The subscription check itself is server-side and simulated — see [tier-management.md](tier-management.md) for the `CBN-` + 8 digits rule. Linking alone does not grant Tier 2; server verification does.

## Firebase adapter — production shape, not configured

`FirebaseAuthAdapter` in `src/server/auth.ts` is a **production-shaped stub**. Without `FIREBASE_*` environment variables it throws a clear not-configured error rather than silently falling back to mock behaviour.

The documented production sequence it is shaped for:

```text
1. WhatsApp OTP provider verifies the phone factor
2. NEXUS-ID backend verifies that result server-side
3. Firebase Admin mints a custom token
4. Client calls signInWithCustomToken
5. Client obtains an ID token
6. Backend calls verifyIdToken (with revocation check)
7. NEXUS-ID issues its own app session
```

### Custom Token vs ID Token

These are different artifacts and are never conflated:

- A **custom token** is a server-minted credential used once to sign in.
- An **ID token** is the client-held proof returned after sign-in, verified by the backend.

The `Session` model keeps them separate as `customTokenRef` and `idTokenRef`. In the demo these hold references only — never real token values.

## Sessions

A `Session` records the user, `authMethod` (`GUEST` | `WHATSAPP_OTP` | `EMAIL` | `CBN_ID`), status (`ACTIVE` | `REVOKED` | `EXPIRED`), expiry, the two token references above, and a `claimsSnapshot` (JSON).

The claims snapshot is a **snapshot, not the truth**. Consent truth lives in the central `ConsentRecord` registry. When consent changes, snapshots become stale (`claimsAreStale` in the consent domain), and `POST /api/session/revalidate` refreshes the snapshot from the registry. See [consent-management.md](consent-management.md) and [ADR-0005](adr/0005-consent-central-registry-not-jwt.md).

Sessions can be revoked from account management (`revoke-session`), which emits a `SESSION_REVOKED` sync event.

## Errors

Authentication endpoints validate bodies with strict Zod schemas and return **RFC 9457** problem payloads. Error details and audit entries never contain OTP codes, tokens, or raw PII; phone numbers and emails are masked server-side (`maskPhone` / `maskEmail`) where they appear in admin APIs and logs.

## Simulated vs genuinely integrated

**Genuinely implemented:** the `AuthProvider` interface and call sites, the full OTP challenge lifecycle (hashing, expiry, cooldown, attempt and request limits, timing-safe compare), session issuance/revocation, claims snapshots and revalidation, validation, and error handling.

**Simulated:** WhatsApp message delivery via Mekari Qontak (not connected), email magic-link delivery, and Firebase Auth (adapter stub only — no Firebase project is connected, and no real custom or ID tokens are minted or verified).
