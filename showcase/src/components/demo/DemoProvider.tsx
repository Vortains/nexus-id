"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import {
  demoUsers,
  initialConsents,
  seedAuditEvents,
  syntheticHash,
  type ConsentPurpose,
  type ConsentState,
  type DemoAuditEvent,
  type DemoServiceId,
  type DemoUser,
} from "@/data/demo-app";

/**
 * Shared in-browser state for the PUBLIC DEMO. Everything lives in React
 * state on the visitor's device: nothing is sent to or stored in the real
 * NEXUS-ID core, and reloading the page resets the demo to its seed state.
 */

interface SsoState {
  active: boolean;
  via: DemoServiceId | null;
  userId: string | null;
}

interface DemoContextValue {
  users: DemoUser[];
  user: DemoUser;
  setUserId: (id: string) => void;
  consents: ConsentState;
  toggleConsent: (purpose: ConsentPurpose) => void;
  sso: SsoState;
  signIn: (via: DemoServiceId) => void;
  signOut: () => void;
  audit: DemoAuditEvent[];
}

const DemoContext = createContext<DemoContextValue | null>(null);

function cloneConsents(): ConsentState {
  return Object.fromEntries(
    Object.entries(initialConsents).map(([k, v]) => [k, { ...v }]),
  ) as ConsentState;
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const [userId, setUserIdState] = useState("demo-sari");
  const [consents, setConsents] = useState<ConsentState>(cloneConsents);
  const [sso, setSso] = useState<SsoState>({ active: false, via: null, userId: null });
  const [audit, setAudit] = useState<DemoAuditEvent[]>(seedAuditEvents);

  const appendAudit = useCallback((actor: string, action: string, detail: string) => {
    setAudit((prev) => {
      const seq = prev.length + 1;
      return [
        ...prev,
        {
          seq,
          time: new Date().toLocaleTimeString("en-GB"),
          actor,
          action,
          detail,
          hash: syntheticHash(`demo-audit-live-${seq}-${action}-${detail}`),
        },
      ];
    });
  }, []);

  const setUserId = useCallback((id: string) => setUserIdState(id), []);

  const toggleConsent = useCallback(
    (purpose: ConsentPurpose) => {
      setConsents((prev) => ({
        ...prev,
        [userId]: { ...prev[userId], [purpose]: !prev[userId][purpose] },
      }));
      appendAudit(
        userId,
        consents[userId][purpose] ? "CONSENT_REVOKED" : "CONSENT_GRANTED",
        `${purpose} ${consents[userId][purpose] ? "revoked" : "granted"} in the demo registry — decisions update immediately (demo)`,
      );
    },
    [appendAudit, consents, userId],
  );

  const signIn = useCallback(
    (via: DemoServiceId) => {
      setSso({ active: true, via, userId });
      appendAudit(userId, "SSO_SIGN_IN", `Federated sign-in completed via ${via} (demo, simulated authentication)`);
    },
    [appendAudit, userId],
  );

  const signOut = useCallback(() => {
    setSso({ active: false, via: null, userId: null });
    appendAudit(userId, "SSO_SIGN_OUT", "Federated session ended at the provider — all demo clients signed out (demo)");
  }, [appendAudit, userId]);

  const value = useMemo<DemoContextValue>(() => {
    const user = demoUsers.find((u) => u.id === userId) ?? demoUsers[1];
    return { users: demoUsers, user, setUserId, consents, toggleConsent, sso, signIn, signOut, audit };
  }, [userId, setUserId, consents, toggleConsent, sso, signIn, signOut, audit]);

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemo(): DemoContextValue {
  const ctx = useContext(DemoContext);
  if (!ctx) throw new Error("useDemo must be used inside DemoProvider");
  return ctx;
}
