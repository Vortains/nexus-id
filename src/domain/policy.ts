/**
 * Decoupled authorization policy (OPA-style, spec skill guidance): a pure
 * function, default-deny. API routes ask the policy; they never inline
 * ad-hoc permission checks for admin actions.
 */
export type ActorRole = "GUEST" | "USER" | "ADMIN" | "SYSTEM";

export type AdminAction =
  | "VERIFY_IDENTITY"
  | "LINK_CBN"
  | "CHANGE_ELIGIBILITY"
  | "REVOKE_SESSION"
  | "REPLAY_DLQ"
  | "TOGGLE_SERVICE"
  | "VIEW_ADMIN_DATA"
  | "PROCESS_SYNC"
  | "MANAGE_SIMULATOR";

export interface PolicyDecision {
  allowed: boolean;
  reason: string;
}

export function authorizeAdminAction(args: {
  role: ActorRole;
  action: AdminAction;
  /** For REVOKE_SESSION: an admin may revoke any session; a user only their own. */
  isOwnResource?: boolean;
}): PolicyDecision {
  if (args.role === "ADMIN" || args.role === "SYSTEM") return { allowed: true, reason: "Administrator role." };
  if (args.action === "REVOKE_SESSION" && args.role === "USER" && args.isOwnResource) {
    return { allowed: true, reason: "Users may revoke their own sessions." };
  }
  return { allowed: false, reason: `Role ${args.role} is not permitted to perform ${args.action}. Default deny.` };
}

/**
 * @deprecated V1 demo helper — NO LONGER USED by any route (V2 / F-01).
 * Actor roles are resolved from the authenticated server-side session in
 * src/server/session.ts. Kept only so historical references in the V1 audit
 * documents remain traceable; do not call this from application code.
 */
export function resolveActorRole(headerValue: string | null | undefined): ActorRole {
  if (headerValue === "ADMIN") return "ADMIN";
  if (headerValue === "USER") return "USER";
  if (headerValue === "SYSTEM") return "SYSTEM";
  return "GUEST";
}
