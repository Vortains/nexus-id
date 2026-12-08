"use client";

/**
 * PRODUCTION replacement for demo-switcher.tsx (Final Security
 * Cleanup, Phase 3). scripts/build-production.mjs copies this file
 * over src/components/demo-switcher.tsx for the duration of a
 * production build, then restores the real implementation.
 *
 * It exports the same component names and prop shapes so the pages
 * typecheck unchanged, but renders nothing and contains no demo
 * client code at all: no account fetching, no sign-in calls, no demo
 * strings. Combined with the removal of the demo API routes from the
 * same build, the production artifact has no demo surface — this is
 * structural exclusion at build time, not UI hiding.
 */

// The shared types are redeclared here (not imported from
// ./demo-switcher) because during a production build THIS file
// replaces demo-switcher.tsx — an import would be a self-import.
export interface DemoAccount {
  id: string;
  displayName: string;
  role: string;
  tier: number;
  identityStatus: string;
}

export interface DemoSignInResult {
  user: { id: string; displayName: string; tier: number; identityStatus: string; role: string } | null;
  sessionId: string;
  sequence?: { customTokenRef: string; idTokenRef: string; note: string };
}

interface SwitcherProps {
  busy: boolean;
  currentUserId: string | null;
  run: (fn: () => Promise<void>) => void;
  onSignedIn: (res: DemoSignInResult, message: string) => void;
}

export function DemoAccountSwitcher(_props: SwitcherProps) {
  return null;
}

interface SignInButtonProps {
  userId: string;
  wrap: (fn: () => Promise<string>) => void;
  onSignedIn: (user: NonNullable<DemoSignInResult["user"]>) => string;
}

export function DemoSignInButton(_props: SignInButtonProps) {
  return null;
}
