"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createDataClient, type DataClient } from "@/lib/db/client";
import { isMockAuthEnabled, createMockClient, MOCK_USER } from "@/lib/auth/mockAuth";
import { authClient } from "@/lib/auth/client";
import { toAppUser, type AppUser } from "@/lib/auth/types";
import { guardAccountSwitch } from "@/lib/sync/guardAccountSwitch";
import { loadSyncStatus } from "@/lib/sync/persistence";

type AuthContextValue = {
  user: AppUser | null;
  loading: boolean;
  /**
   * The data client (lib/db/client.ts): every cloud read and write goes
   * through it to POST /api/db, scoped to the session user on the server.
   */
  db: DataClient | null;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Test-only mock-auth seam (issue #751). `isMockAuthEnabled()` is false in
  // every production build - it short-circuits on `NODE_ENV === "production"`
  // - so this branch is dead code in production. See lib/auth/mockAuth.ts.
  const [mockEnabled] = useState(() => isMockAuthEnabled());
  const [db] = useState<DataClient>(() => (mockEnabled ? createMockClient() : createDataClient()));
  // When the seam is on, start signed-in immediately with the fake user and
  // no loading flicker - there is no session round-trip to wait on.
  const [user, setUser] = useState<AppUser | null>(mockEnabled ? MOCK_USER : null);
  const [loading, setLoading] = useState(!mockEnabled);

  const onSession = useCallback((next: AppUser | null) => {
    setUser(next);
    setLoading(false);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, db }}>
      {/* The mock seam is fully synchronous: the fake user is already in state. */}
      {!mockEnabled && <SessionSync onSession={onSession} />}
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Follows Better Auth's session (useSession) and reports the signed-in user,
 * with their linked accounts, as an AppUser; null when signed out. Reports
 * again only when the signed-in user changes, not on every session refetch.
 *
 * A user is reported only once this device is ready for them. If it holds another
 * account's data, that is archived and cleared first, and the page then reloads:
 * what is on screen, and in memory, was built from the other account's cards. If
 * it cannot be cleared, nobody is signed in here, and the next load tries again.
 */
function SessionSync({ onSession }: { onSession: (user: AppUser | null) => void }) {
  const { data, isPending } = authClient.useSession();
  const sessionUser = data?.user ?? null;
  const latest = useRef(sessionUser);
  useEffect(() => {
    latest.current = sessionUser;
  });
  const userId = sessionUser?.id ?? null;
  // Whose data this page was built from; null for a guest's.
  const [ownerAtLoad] = useState(() => loadSyncStatus().ownerUserId);
  const pageOwner = useRef(ownerAtLoad);

  useEffect(() => {
    if (isPending) return;
    const current = latest.current;
    if (!current) {
      onSession(null);
      return;
    }
    let cancelled = false;
    authClient
      .listAccounts()
      .then(({ data: accounts }) => accounts ?? [])
      .catch(() => [])
      .then(async (accounts) => {
        if (cancelled) return;
        const ready = await guardAccountSwitch(current.id);
        if (cancelled) return;
        if (!ready) {
          onSession(null);
          return;
        }
        if (pageOwner.current !== null && pageOwner.current !== current.id) {
          window.location.reload();
          return;
        }
        pageOwner.current = current.id;
        onSession(toAppUser(current, accounts));
      });
    return () => {
      cancelled = true;
    };
  }, [isPending, userId, onSession]);

  return null;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
