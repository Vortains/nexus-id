import { isDemoAllowed } from "../../lib/env.mjs";

/**
 * Demo-surface gate (V6, Phase 3 / ADR-0015).
 *
 * Every demo-only surface in the app — the account switcher endpoints,
 * the on-screen demo OTP code, the demo email-verification token —
 * consults this one function. Demo surfaces exist ONLY when demo mode
 * was explicitly enabled (NEXUS_DEMO_MODE=true) AND the deployment
 * profile is non-strict (development/test). Under staging/production
 * the surfaces are unreachable at the server seam even if the flag is
 * set: the gate is profile-aware, not flag-only, and it is enforced in
 * route handlers and domain services — never by hiding UI elements.
 * Startup validation (lib/env.mjs) additionally refuses to boot a
 * strict profile with demo mode on; this gate is the runtime half of
 * the same boundary. Since the Final Security Cleanup (ADR-0016) both
 * halves read the same PINNED canonical profile, so they cannot
 * disagree within a process (F-14, Verified).
 */
export function demoSurfacesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isDemoAllowed(env);
}
