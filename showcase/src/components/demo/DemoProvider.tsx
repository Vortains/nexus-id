"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import {
  demoServices,
  demoUsers,
  initialConsents,
  seedAuditEvents,
  syncOutcomesFor,
  syntheticHash,
  type CbnRelationship,
  type ConsentPurpose,
  type ConsentState,
  type DemoAuditEvent,
  type DemoServiceId,
  type DemoUser,
  type IntegrationMode,
  type SyncStatus,
} from "@/data/demo-app";

/**
 * Shared in-browser state for the PUBLIC DEMO. Everything lives in React
 * state on the visitor's device: nothing is sent to or stored in the real
 * NEXUS-ID core, and reloading the page resets the demo to its seed state.
 */

export interface DemoSyncEvent {
  id: number;
  service: DemoServiceId;
  summary: string;
  status: SyncStatus;
  attempts: number;
}

interface SsoState {
  active: boolean;
  via: DemoServiceId | null;
  userId: string | null;
}

interface DemoContextValue {
  users: DemoUser[];
  user: DemoUser;
  setUserId: (id: string) => void;
  setCbnRelationship: (userId: string, rel: CbnRelationship) => void;
  consents: ConsentState;
  toggleConsentFor: (userId: string, purpose: ConsentPurpose) => void;
  toggleConsent: (purpose: ConsentPurpose) => void;
  sso: SsoState;
  signIn: (via: DemoServiceId) => void;
  signOut: () => void;
  audit: DemoAuditEvent[];
  appendAudit: (actor: string, action: string, detail: string) => void;
  integrationMode: IntegrationMode;
  setIntegrationMode: (mode: IntegrationMode) => void;
  syncEvents: DemoSyncEvent[];
  replayDlq: () => void;
}

const DemoContext = createContext<DemoContextValue | null>(null);

function cloneConsents(): ConsentState {
  return Object.fromEntries(
    Object.entries(initialConsents).map(([k, v]) => [k, { ...v }]),
  ) as ConsentState;
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<DemoUser[]>(demoUsers);
  const [userId, setUserIdState] = useState("demo-sari");
  const [consents, setConsents] = useState<ConsentState>(cloneConsents);
  const [sso, setSso] = useState<SsoState>({ active: false, via: null, userId: null });
  const [audit, setAudit] = useState<DemoAuditEvent[]>(seedAuditEvents);
  const [integrationMode, setIntegrationModeState] = useState<IntegrationMode>("NORMAL");
  const [syncEvents, setSyncEvents] = useState<DemoSyncEvent[]>([]);
  const syncSeq = useRef(0);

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

  const fanOutSync = useCallback(
    (summary: string, mode: IntegrationMode) => {
      const outcomes = syncOutcomesFor(mode);
      setSyncEvents(
        demoServices.map((s) => {
          syncSeq.current += 1;
          return {
            id: syncSeq.current,
            service: s.id,
            summary,
            status: outcomes[s.id].status,
            attempts: outcomes[s.id].attempts,
          };
        }),
      );
    },
    [],
  );

  const setUserId = useCallback((id: string) => setUserIdState(id), []);

  const setCbnRelationship = useCallback(
    (targetId: string, rel: CbnRelationship) => {
      setUsers((prev) => prev.map((u) => (u.id === targetId ? { ...u, cbn: rel } : u)));
      appendAudit(
        "demo-control",
        rel === "ACTIVE" ? "CBN_RELATIONSHIP_VERIFIED" : rel === "SUSPENDED" ? "CBN_RELATIONSHIP_SUSPENDED" : "CBN_RELATIONSHIP_REMOVED",
        `CBN relationship for ${targetId} set to ${rel} (demo control) — the derived tier recomputes everywhere immediately`,
      );
    },
    [appendAudit],
  );

  const toggleConsentFor = useCallback(
    (targetId: string, purpose: ConsentPurpose) => {
      const granted = consents[targetId][purpose];
      setConsents((prev) => ({
        ...prev,
        [targetId]: { ...prev[targetId], [purpose]: !prev[targetId][purpose] },
      }));
      appendAudit(
        targetId,
        granted ? "CONSENT_REVOKED" : "CONSENT_GRANTED",
        `${purpose} ${granted ? "revoked" : "granted"} in the demo registry — decisions and claims update immediately (demo)`,
      );
      fanOutSync(`${purpose} ${granted ? "revoked" : "granted"} for ${targetId}`, integrationMode);
    },
    [appendAudit, consents, fanOutSync, integrationMode],
  );

  const toggleConsent = useCallback(
    (purpose: ConsentPurpose) => toggleConsentFor(userId, purpose),
    [toggleConsentFor, userId],
  );

  const setIntegrationMode = useCallback(
    (mode: IntegrationMode) => {
      setIntegrationModeState(mode);
      appendAudit("demo-control", "INTEGRATION_MODE_CHANGED", `Simulated vendor condition set to ${mode} (demo)`);
    },
    [appendAudit],
  );

  const replayDlq = useCallback(() => {
    setSyncEvents((prev) =>
      prev.map((e) => (e.status === "DLQ" ? { ...e, status: "DELIVERED_AFTER_RETRY" as SyncStatus, attempts: e.attempts + 1 } : e)),
    );
    appendAudit(userId, "DLQ_REPLAYED", "Dead-lettered demo sync events were replayed by an authorized operator action (demo)");
  }, [appendAudit, userId]);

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
    const user = users.find((u) => u.id === userId) ?? users[1];
    return {
      users,
      user,
      setUserId,
      setCbnRelationship,
      consents,
      toggleConsentFor,
      toggleConsent,
      sso,
      signIn,
      signOut,
      audit,
      appendAudit,
      integrationMode,
      setIntegrationMode,
      syncEvents,
      replayDlq,
    };
  }, [users, userId, setUserId, setCbnRelationship, consents, toggleConsentFor, toggleConsent, sso, signIn, signOut, audit, appendAudit, integrationMode, setIntegrationMode, syncEvents, replayDlq]);

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemo(): DemoContextValue {
  const ctx = useContext(DemoContext);
  if (!ctx) throw new Error("useDemo must be used inside DemoProvider");
  return ctx;
}
