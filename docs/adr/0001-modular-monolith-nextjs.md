# ADR-0001: Modular monolith on Next.js

## Status

Accepted

## Context

NEXUS-ID must demonstrate a shared identity layer — authentication, consent, account linking, entitlements, and downstream sync — for DramaHits, PasarGames.id, and diCBN, as a Business Case Competition prototype. It needs a UI for six sections, an API surface, testable business rules, and a codebase a judging panel can run and read in one sitting.

Splitting this into microservices would multiply deployment, configuration, and failure modes without adding anything the prototype needs to prove. Conversely, an unstructured single-tier app would bury the identity rules inside framework code, making them hard to test and hard to explain.

## Decision

Build a **modular monolith** on **Next.js 14 (App Router) with React 18 and TypeScript (strict)**:

- `src/domain` — framework-free pure TypeScript containing all business rules (types, entitlement, consent, otp, sync, policy, cbn, masking, errors with RFC 9457 problem payloads).
- `src/server` — infrastructure-facing code: `db.ts` (Prisma singleton), `services.ts`, `auth.ts`, `http.ts`.
- `src/app` — pages and API routes, which validate input (strict Zod schemas) and delegate to the layers below.

Modules communicate through function calls and explicit interfaces (notably `AuthProvider`), not through network hops.

## Consequences

**Positive**

- One `npm install`, one database setup, one `npm run dev` — the whole system runs at `http://localhost:3000`.
- Domain rules are unit-testable with Vitest without a server, database, or network.
- Module boundaries are real (domain imports no framework code), so a module could later be extracted into a service without rewriting its rules.
- A single deployable keeps the demo reliable — there is no inter-service networking to fail on stage.

**Negative / trade-offs**

- The monolith scales as one unit; per-module independent scaling is not available. Acceptable for a prototype, and the domain/server split keeps a later extraction path open.
- Discipline is required to keep framework code out of `src/domain`; nothing technical prevents a careless import, so the boundary is enforced by convention and code review.
- Simulated external systems (WhatsApp, Firebase, diCBN, downstream services) live behind adapters and mirror state inside the same process, rather than exercising real network integration.
