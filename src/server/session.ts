import { createHash, randomBytes } from "crypto";
import { prisma } from "./db";
import { audit } from "./services";
import { forbidden, unauthorized } from "@/domain/errors";
import { authorizeAdminAction, type ActorRole, type AdminAction } from "@/domain/policy";
// @ts-ignore — plain-JS shared module with a sibling .d.mts declaration
import { isStrict, resolveProfile } from "../../lib/env.mjs";

/**
 * V2 actor resolution (closes F-01, F-04, F-05).
 *
 * Authentication and authorization are separate steps:
 *  1. AUTHENTICATION — `resolveActor` identifies WHO is calling, exclusively
 *     from a server-issued session. The client presents an opaque token in
 *     the HttpOnly `nexus-session` cookie (or an `Authorization: Bearer`
 *     header for API clients/scripts). Only the token's SHA-256 hash is
 *     stored, so a database leak does not leak usable credentials.
 *  2. AUTHORIZATION — routes pass the resolved actor to the policy function
 *     (`authorizeAdminAction`) or to explicit ownership checks. The actor's
 *     role comes from the account record in the database, never from the
 *     request. Client-supplied role headers (the old `x-nexus-role`) are
 *     ignored entirely.
 *
 * Session expiry is enforced here, on every authenticated request (F-05):
 * an ACTIVE session past its `expiresAt` is transitioned to EXPIRED, audited,
 * and rejected.
 */

export const SESSION_COOKIE = "nexus-session";
export const SESSION_TTL_MS = 12 * 3600_000;

export interface Actor {
  userId: string;
  role: ActorRole; // USER | ADMIN for account holders; resolved from the DB record
  sessionId: string;
  authMethod: string;
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function sessionCookieOptions(maxAgeSeconds = SESSION_TTL_MS / 1000) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
    // Demo runs over http://localhost; production behind HTTPS must set this.
    // Final Security Cleanup (ADR-0016, F-14): the Secure flag follows
    // the CANONICAL profile, not a raw NODE_ENV read — NODE_ENV is set
    // to "production" by Next.js even under the development demo
    // profile, which previously made this flag depend on when it was
    // evaluated. Strict profile (staging/production) → Secure, unless
    // demo mode is on (localhost demo over plain HTTP).
    secure: isStrict(resolveProfile(process.env) ?? "development") && process.env.NEXUS_DEMO_MODE !== "true",
  };
}

/** Extract the presented session token from cookie or Bearer header. */
export function presentedToken(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) {
    const t = auth.slice("Bearer ".length).trim();
    if (t) return t;
  }
  const cookie = req.headers.get("cookie");
  if (cookie) {
    for (const part of cookie.split(";")) {
      const [name, ...rest] = part.trim().split("=");
      if (name === SESSION_COOKIE) {
        const value = rest.join("=").trim();
        if (value) return decodeURIComponent(value);
      }
    }
  }
  return null;
}

/**
 * Resolve the authenticated actor for a request, or null when there is no
 * valid session. Enforces expiry and revocation as a side effect of lookup.
 */
export async function resolveActor(req: Request): Promise<Actor | null> {
  const token = presentedToken(req);
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: { select: { id: true, role: true } } },
  });
  if (!session) return null;
  if (session.status === "REVOKED") return null;
  if (session.status === "ACTIVE" && session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.update({ where: { id: session.id }, data: { status: "EXPIRED" } });
    await audit("SESSION_EXPIRED", {
      userId: session.userId, actor: "SYSTEM", status: "INFO",
      detail: "Session reached its expiry and was transitioned to EXPIRED on an authenticated request.",
    });
    return null;
  }
  if (session.status !== "ACTIVE") return null;
  const role: ActorRole = session.user.role === "ADMIN" ? "ADMIN" : "USER";
  return { userId: session.user.id, role, sessionId: session.id, authMethod: session.authMethod };
}

/** Require an authenticated actor (401 when absent/expired/revoked). */
export async function requireActor(req: Request): Promise<Actor> {
  const actor = await resolveActor(req);
  if (!actor) throw unauthorized("AUTHENTICATION_REQUIRED", "A valid session is required. Sign in first; expired and revoked sessions are not accepted.");
  return actor;
}

/** Require an authenticated actor allowed to perform an admin action (401/403). */
export async function requireAdmin(req: Request, action: AdminAction): Promise<Actor> {
  const actor = await requireActor(req);
  const decision = authorizeAdminAction({ role: actor.role, action });
  if (!decision.allowed) throw forbidden("POLICY_DENIED", decision.reason);
  return actor;
}

/** Require the actor to own the target account or be an ADMIN (F-02/F-04). */
export async function requireOwnerOrAdmin(req: Request, targetUserId: string): Promise<Actor> {
  const actor = await requireActor(req);
  if (actor.role !== "ADMIN" && actor.userId !== targetUserId) {
    throw forbidden("OWNERSHIP_DENIED", "You can only access or modify your own account. Administrators may act on any account.");
  }
  return actor;
}
