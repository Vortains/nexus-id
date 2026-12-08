"use client";

import { createContext, useContext, useEffect, useState } from "react";

export interface CurrentUser {
  id: string;
  displayName: string;
  tier: number;
  identityStatus: string;
  role: string;
}

interface SessionInfo {
  id: string;
  status: string;
  authMethod: string;
  createdAt: string;
  expiresAt: string;
  claimsStale: boolean;
}

interface DemoState {
  currentUser: CurrentUser | null;
  setCurrentUser: (u: CurrentUser | null) => void;
  session: SessionInfo | null;
  refreshSession: () => void;
  signOut: () => Promise<void>;
  refreshKey: number;
  bumpRefresh: () => void;
}

const Ctx = createContext<DemoState>({
  currentUser: null,
  setCurrentUser: () => {},
  session: null,
  refreshSession: () => {},
  signOut: async () => {},
  refreshKey: 0,
  bumpRefresh: () => {},
});

interface SessionResponse {
  user: { id: string; displayName: string; tier: number; identityStatus: string; role: string } | null;
  session: SessionInfo;
}

/**
 * V2: the localStorage copy is only a display hint. The source of truth for
 * "who is signed in" is the server session, validated via GET /api/session
 * on mount and after every sign-in/out. If the server says the session is
 * gone, expired, or revoked, the hint is discarded.
 */
export function DemoProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUserState] = useState<CurrentUser | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const setCurrentUser = (u: CurrentUser | null) => {
    setCurrentUserState(u);
    if (!u) setSession(null);
    try {
      if (u) window.localStorage.setItem("nexus-current-user", JSON.stringify(u));
      else window.localStorage.removeItem("nexus-current-user");
    } catch { /* ignore */ }
  };

  const refreshSession = () => {
    fetch("/api/session", { cache: "no-store", credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) { setCurrentUser(null); return null; }
        return (await res.json()) as SessionResponse;
      })
      .then((data) => {
        if (data?.user) {
          setCurrentUserState({
            id: data.user.id, displayName: data.user.displayName, tier: data.user.tier,
            identityStatus: data.user.identityStatus, role: data.user.role,
          });
          setSession(data.session);
          try { window.localStorage.setItem("nexus-current-user", JSON.stringify(data.user)); } catch { /* ignore */ }
        }
      })
      .catch(() => { /* offline / server down: keep the hint, pages show their own errors */ });
  };

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("nexus-current-user");
      if (raw) setCurrentUserState(JSON.parse(raw) as CurrentUser);
    } catch { /* ignore */ }
    refreshSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signOut = async () => {
    try { await fetch("/api/auth/signout", { method: "POST", credentials: "same-origin" }); } catch { /* ignore */ }
    setCurrentUser(null);
    setRefreshKey((k) => k + 1);
  };

  return (
    <Ctx.Provider value={{
      currentUser, setCurrentUser, session, refreshSession, signOut,
      refreshKey, bumpRefresh: () => setRefreshKey((k) => k + 1),
    }}>
      {children}
    </Ctx.Provider>
  );
}

export function useDemo(): DemoState {
  return useContext(Ctx);
}
