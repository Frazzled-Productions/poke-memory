/**
 * A different account signs in on a device that holds someone else's data.
 *
 * Runs the real AuthProvider, account guard, archive and storage; only Better
 * Auth's client is faked. Whatever reads this device once `user` appears stands
 * for the sign-in page, the pull and Practice: none of them may find the
 * previous account's cards. e2e/auth-real.spec.ts runs the same story in a browser.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { useEffect, useSyncExternalStore } from "react";
import { AuthProvider, useAuth } from "@/lib/auth/AuthContext";
import { __resetForTests, idbGet } from "@/lib/idb/db";
import { SEED_POKEMON } from "@/lib/pokemon/seed";
import { loadSession, saveSession } from "@/lib/review/persistence";
import { buildSession, DEFAULT_LIMITS } from "@/lib/review/session";
import { KEY_GRADE_LOG, KEY_PENDING_GRADE_QUEUE, KEY_REVIEW_SESSION, userArchiveKey } from "@/lib/storage/keys";
import { loadSyncStatus, saveSyncStatus } from "@/lib/sync/persistence";

// A Better Auth session that can change while the page is open.
const session = vi.hoisted(() => {
  type State = { data: { user: Record<string, unknown> } | null; isPending: boolean };
  let state: State = { data: null, isPending: false };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    signIn: (id: string) => {
      state = { data: { user: { id, name: id, createdAt: "2026-01-01T00:00:00.000Z" } }, isPending: false };
      listeners.forEach((l) => l());
    },
  };
});
vi.mock("@/lib/auth/client", () => ({
  authClient: {
    useSession: () => useSyncExternalStore(session.subscribe, session.get, session.get),
    listAccounts: async () => ({ data: [] }),
  },
}));

const reload = vi.fn();

/** Records, each time a user appears, the cards the app could read then. */
const seen: { user: string; reps: number[]; queue: string | null }[] = [];
function App() {
  const { user } = useAuth();
  const id = user?.id;
  useEffect(() => {
    if (!id) return;
    const queue = localStorage.getItem(KEY_PENDING_GRADE_QUEUE);
    void loadSession().then((s) =>
      seen.push({ user: id, reps: (s?.cards ?? []).map((c) => c.state.reps).filter((r) => r > 0), queue }),
    );
  }, [id]);
  return null;
}

const load = () => {
  render(
    <AuthProvider>
      <App />
    </AuthProvider>,
  );
};

beforeEach(async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("location", { ...window.location, reload });
  reload.mockReset();
  seen.length = 0;
  localStorage.clear();
  await __resetForTests();
  const cards = buildSession(SEED_POKEMON.slice(0, 2), []);
  cards[0].state = { ...cards[0].state, reps: 7, firstSeen: "2026-01-01", lastReview: "2026-01-01" };
  await saveSession({ cards, limits: DEFAULT_LIMITS });
  localStorage.setItem(KEY_PENDING_GRADE_QUEUE, "[1]");
  saveSyncStatus({ ...loadSyncStatus(), ownerUserId: "ann" });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const storedCards = async () => {
  await __resetForTests();
  return idbGet(KEY_REVIEW_SESSION);
};

const archivedCards = () =>
  (JSON.parse(localStorage.getItem(userArchiveKey("ann")) ?? "{}") as { idb?: Record<string, string> }).idb?.[
    KEY_REVIEW_SESSION
  ];

describe("a second account signs in", () => {
  it("is shown to no part of the app before the first account's data has gone, then reloads", async () => {
    session.signIn("bob");
    load();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());

    // What was on screen was built from Ann's data, so Bob appears after a reload.
    expect(seen).toEqual([]);
    expect(await storedCards()).toBeNull();
    expect(localStorage.getItem(KEY_PENDING_GRADE_QUEUE)).toBeNull();
    expect(loadSyncStatus().ownerUserId).toBe("bob");
    expect(archivedCards()).toContain('"reps":7');
  });

  it("appears at once on the next load, with nothing of the first account's", async () => {
    session.signIn("bob");
    load();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    cleanup();
    await __resetForTests();
    load();
    await waitFor(() => expect(seen).toEqual([{ user: "bob", reps: [], queue: null }]));
    expect(reload).toHaveBeenCalledOnce();
  });

  it("also reloads a second tab, where another tab has already made the switch", async () => {
    session.signIn("ann");
    load();
    await waitFor(() => expect(seen).toEqual([{ user: "ann", reps: [7], queue: "[1]" }]));

    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: "bob" });
    act(() => session.signIn("bob"));
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(seen).toHaveLength(1);
  });

  it("clears and archives the cards even when one read fails first", async () => {
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(() => {
      throw new DOMException("once", "UnknownError");
    });
    session.signIn("bob");
    load();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(await storedCards()).toBeNull();
    expect(archivedCards()).toContain('"reps":7');
  });

  it("stays signed out, keeping everything, while the cards cannot be cleared", async () => {
    const refuse = vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(() => {
      throw new DOMException("no", "UnknownError");
    });
    session.signIn("bob");
    load();
    await waitFor(() => expect(refuse).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));

    expect(seen).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
    expect(loadSyncStatus().ownerUserId).toBe("ann");
    expect(localStorage.getItem(KEY_PENDING_GRADE_QUEUE)).toBe("[1]");
    expect(await storedCards()).toContain('"reps":7');
  });
});

describe("no switch", () => {
  it.each([
    ["the same account", "ann"],
    ["a guest's device", null],
  ])("keeps the data and does not reload for %s", async (_name, owner) => {
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: owner });
    session.signIn("ann");
    load();
    await waitFor(() => expect(seen).toEqual([{ user: "ann", reps: [7], queue: "[1]" }]));
    expect(reload).not.toHaveBeenCalled();
    expect(await idbGet(KEY_GRADE_LOG)).toBeNull();
  });
});
