"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createDataClient, type DataClient } from "@/lib/db/client";
import { isMockAuthEnabled, createMockClient, MOCK_USER } from "@/lib/auth/mockAuth";
import { authClient } from "@/lib/auth/client";
import { toAppUser, type AppUser } from "@/lib/auth/types";
import { finishAccountSwitch, guardAccountSwitch, whenNoSwitch } from "@/lib/sync/guardAccountSwitch";
import { getPageOwner, pageIsStale, setPageOwner, storedOwner, switchUnderWay } from "@/lib/sync/deviceOwner";
import { KEY_ACCOUNT_SWITCH, KEY_SYNC_STATUS } from "@/lib/storage/keys";

type AuthContextValue = {
  user: AppUser | null;
  loading: boolean;
  /**
   * The data client (lib/db/client.ts): every cloud read and write goes
   * through it to POST /api/db, scoped to the session user on the server.
   */
  db: DataClient | null;
  /**
   * True when an account switch could not archive or clear the previous
   * account's local storage on this browser (#2477).
   */
  accountSwitchFailed: boolean;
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
  const [accountSwitchFailed, setAccountSwitchFailed] = useState(false);

  const onSession = useCallback((next: AppUser | null, switchFailed = false) => {
    setUser(next);
    setAccountSwitchFailed(switchFailed);
    setLoading(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, db, accountSwitchFailed }),
    [user, loading, db, accountSwitchFailed],
  );

  return (
    <AuthContext.Provider value={value}>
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
function SessionSync({
  onSession,
}: {
  onSession: (user: AppUser | null, switchFailed?: boolean) => void;
}) {
  const { data, isPending } = authClient.useSession();
  const sessionUser = data?.user ?? null;
  const latest = useRef(sessionUser);
  useEffect(() => {
    latest.current = sessionUser;
  });
  const userId = sessionUser?.id ?? null;
  // Before any child reads or saves: whose data this page is built from, and
  // whether from a device that a switch, perhaps one cut off, has left half empty.
  const [builtHalfway] = useState(() => {
    if (typeof window === "undefined") return false;
    setPageOwner(storedOwner());
    return switchUnderWay() !== null;
  });

  // Another tab has switched the device to someone else: start again from their data.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if ((e.key !== KEY_SYNC_STATUS && e.key !== KEY_ACCOUNT_SWITCH) || !pageIsStale()) return;
      // Not before the switch has finished restoring what this page would load, and
      // not at all if it could not be made.
      void whenNoSwitch(async () => {
        if (pageIsStale()) window.location.reload();
      });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (isPending) return;
    const current = latest.current;
    let cancelled = false;
    if (!current) {
      if (!builtHalfway) {
        onSession(null);
        return;
      }
      void finishAccountSwitch().then((whole) => {
        if (cancelled) return;
        if (whole) window.location.reload();
        else onSession(null, true);
      });
      return () => {
        cancelled = true;
      };
    }
    authClient
      .listAccounts()
      .then(({ data: accounts }) => accounts ?? [])
      .catch(() => [])
      .then(async (accounts) => {
        if (cancelled) return;
        const ready = await guardAccountSwitch(current.id);
        if (cancelled) return;
        if (!ready) {
          onSession(null, true);
          return;
        }
        const pageOwner = getPageOwner();
        if (builtHalfway || (pageOwner !== null && pageOwner !== current.id)) {
          window.location.reload();
          return;
        }
        setPageOwner(current.id);
        onSession(toAppUser(current, accounts));
      });
    return () => {
      cancelled = true;
    };
  }, [isPending, userId, onSession, builtHalfway]);

  return null;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
