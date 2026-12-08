# ADR-0003: Mock auth providers behind an interface shaped for Firebase

## Status

Accepted

## Context

The prototype must demonstrate WhatsApp OTP registration, email sign-in, guest access, and CBN sign-in — but it has no connected Mekari Qontak account, no Firebase project, and no real email delivery. At the same time, the authentication design is part of what is being judged: a demo that hard-codes "pretend login" logic into its routes would demonstrate nothing about how production authentication would actually work.

Two failure modes had to be avoided: (1) auth code that only works because it is fake, with no path to a real provider; and (2) a silent fallback where a missing production configuration quietly behaves like a successful login.

## Decision

Define an **`AuthProvider` interface in `src/server/auth.ts`** and implement providers behind it:

- **`MockWhatsAppOtpProvider`** — Mekari Qontak delivery is **simulated, not connected**, but the OTP lifecycle is genuinely implemented: SHA-256 hash with phone salt (only `codeHash` stored), 5-minute expiry, 30-second resend cooldown, max 5 attempts, 5 requests per 15 minutes per phone, timing-safe comparison, and codes never logged. In demo mode (`NEXUS_DEMO_MODE=true`) the code is returned so the UI can show it in a DEMO ONLY banner.
- **Email sign-in** — a simulated magic link exercising the same interface and session machinery.
- **`FirebaseAuthAdapter`** — a production-shaped stub. Without `FIREBASE_*` environment variables it **throws a clear not-configured error**. It documents and is shaped for the production sequence: WhatsApp OTP provider → NEXUS-ID backend verification → Firebase Admin custom token → `signInWithCustomToken` → ID token → `verifyIdToken` with revocation check → app session. Custom Token and ID Token remain separate concepts, stored as separate references (`customTokenRef`, `idTokenRef`) on the Session.

## Consequences

**Positive**

- The full registration and sign-in UX can be demonstrated end-to-end with no external accounts.
- OTP security properties (hashing, expiry, rate limits, attempt limits, timing-safe compare) are real and unit/integration-tested, even though delivery is simulated.
- Swapping in a real provider changes one adapter, not the routes, services, or domain.
- Misconfiguration is loud: the Firebase adapter errors clearly instead of degrading into mock behaviour.

**Negative / trade-offs**

- No real WhatsApp message, email, or Firebase token is ever produced; delivery deliverability, Firebase behaviour, and provider edge cases are unproven by this prototype.
- Demo mode returning the OTP code is a deliberate, banner-labelled demo convenience that must never be enabled in a real deployment.
- Maintaining a production-shaped stub carries a small cost: its interface must be kept honest as the real integration is designed.
