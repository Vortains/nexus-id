"use client";

/**
 * DEMO-ONLY UI components (account switcher + sign-in-as button).
 *
 * Final Security Cleanup (Phase 3): every demo-only UI element lives
 * in this ONE module so the production build can exclude it
 * structurally. `npm run build:production` (scripts/build-production.mjs)
 * swaps this file for demo-switcher.production.tsx (null components)
 * and removes the demo API routes before building — the production
 * artifact contains no switcher UI and no demo-login client code.
 * Development / competition builds use this real implementation; the
 * server-side profile gate (src/server/demo.ts) remains the second
 * layer in every build.
 */

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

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

export function DemoAccountSwitcher({ busy, currentUserId, run, onSignedIn }: SwitcherProps) {
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    api<{ accounts: DemoAccount[] }>("/api/auth/demo-accounts")
      .then((r) => setDemoAccounts(r.accounts))
      .catch(() => setDemoAccounts([]));
  }, []);

  const demoLogin = (account: DemoAccount) => run(async () => {
    const res = await api<DemoSignInResult>("/api/auth/demo-login", { method: "POST", body: JSON.stringify({ userId: account.id }) });
    onSignedIn(res, `Signed in as ${account.displayName} via the DEMO account switcher. A real server session was issued; the ${account.role} role comes from the account record, never from the browser.`);
  });

  if (demoAccounts.length === 0) return null;

  return (
    <Card>
      <CardHeader title="Demo account switcher" subtitle="DEMO ONLY — issues a real server session for the selected seeded account" />
      <CardBody className="space-y-3">
        <p className="text-xs text-slate-500">
          V2 removed the self-asserted role header. To present admin flows, sign in as the seeded ADMIN account here:
          the session is real, and the role is read from the account record by the server on every request.
        </p>
        <ul className="divide-y divide-navy-50 rounded-lg border border-navy-100">
          {demoAccounts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
              <div>
                <p className="text-sm font-medium text-navy-900">{a.displayName}</p>
                <p className="text-[11px] text-slate-400">{a.identityStatus} · Tier {a.tier}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={a.role === "ADMIN" ? "amber" : "navy"}>{a.role}</Badge>
                <Button variant="secondary" disabled={busy || currentUserId === a.id} onClick={() => demoLogin(a)} data-testid={`demo-login-${a.role.toLowerCase()}-${a.id.slice(0, 6)}`}>
                  {currentUserId === a.id ? "Signed in" : `Sign in as ${a.displayName.split(" ")[0]}`}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

interface SignInButtonProps {
  userId: string;
  wrap: (fn: () => Promise<string>) => void;
  onSignedIn: (user: NonNullable<DemoSignInResult["user"]>) => string;
}

/** "Sign in as this user (demo)" — the Accounts-page switcher action. */
export function DemoSignInButton({ userId, wrap, onSignedIn }: SignInButtonProps) {
  return (
    <Button
      variant="ghost"
      onClick={() => wrap(async () => {
        const res = await api<DemoSignInResult>("/api/auth/demo-login", { method: "POST", body: JSON.stringify({ userId }) });
        if (res.user) return onSignedIn(res.user);
        return "Demo sign-in did not return a user.";
      })}
    >
      Sign in as this user (demo)
    </Button>
  );
}
