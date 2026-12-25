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
import { __resetForTests, idbDelete, idbGet, idbSet } from "@/lib/idb/db";
import { clearLocalProgress } from "@/lib/storage/reset";
import { SEED_POKEMON } from "@/lib/pokemon/seed";
import { loadSession, replaceSession, saveSession } from "@/lib/review/persistence";
import { buildSession, DEFAULT_LIMITS } from "@/lib/review/session";
import { KEY_GRADE_LOG, KEY_PENDING_GRADE_QUEUE, KEY_REVIEW_SESSION, KEY_SETTINGS, userArchiveKey } from "@/lib/storage/keys";
import type { DataClient } from "@/lib/db/client";
import { loadSyncStatus, savePendingQueue, saveSyncStatus } from "@/lib/sync/persistence";
import { setPageOwner } from "@/lib/sync/deviceOwner";
import { pullAndMerge } from "@/lib/sync/pullAndMerge";
import { DEFAULT_SETTINGS } from "@/lib/settings/persistence";
import { saveSessionAndSettings } from "@/lib/sync/replaceLocal";
import { resetAllProgressEverywhere } from "@/lib/sync/reset";
import { usePerGradeSync } from "@/lib/sync/usePerGradeSync";
import { useSyncOnUnload } from "@/lib/sync/useSyncOnUnload";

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
  setPageOwner(null);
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
    await waitFor(() => expect(reload).toHaveBeenCalled());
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

/** A page load: a new provider, with nothing left in memory. */
const nextLoad = async () => {
  cleanup();
  await __resetForTests();
  load();
};

const gradedCards = (reps: number) => {
  const cards = buildSession(SEED_POKEMON.slice(0, 2), []);
  cards[0].state = { ...cards[0].state, reps, firstSeen: "2026-01-01", lastReview: "2026-01-01" };
  return cards;
};

describe("the device knows whose it is", () => {
  const annThenBob = async () => {
    session.signIn("bob");
    await nextLoad();
    await waitFor(() => expect(reload).toHaveBeenCalled());
    await nextLoad();
    await waitFor(() => expect(seen.some((s) => s.user === "bob")).toBe(true));
    expect(seen.filter((s) => s.user === "bob")).toEqual([{ user: "bob", reps: [], queue: null }]);
    expect(archivedCards()).toContain('"reps":7');
  };

  it("after a progress reset", async () => {
    session.signIn("ann");
    load();
    await waitFor(() => expect(seen).toHaveLength(1));
    const client = { rpc: async () => ({ data: null, error: null, count: null }) } as unknown as DataClient;
    expect(await resetAllProgressEverywhere(client)).toEqual({ ok: true });
    await saveSession({ cards: gradedCards(7), limits: DEFAULT_LIMITS });
    await annThenBob();
  });

  it("after a first pull that fails", async () => {
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: null });
    session.signIn("ann");
    load();
    await waitFor(() => expect(seen).toHaveLength(1));
    const offline = { from: () => { throw new Error("offline"); } } as unknown as DataClient;
    expect(await pullAndMerge(offline, "ann")).toBe("error");
    await annThenBob();
  });

  it("when its owner record cannot be read", async () => {
    localStorage.setItem("poke-memory:sync-status:v1", '{"ownerUserId":"an');
    session.signIn("bob");
    load();
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(seen).toEqual([]);
    expect(await storedCards()).toBeNull();
    expect(localStorage.getItem(userArchiveKey("unreadable"))).toContain("reps");
  });
});

describe("a second tab still open under the first account", () => {
  const beacon = vi.fn<(url: string, body: Blob) => boolean>(() => true);

  /** Practice's own queue and unload hooks, fed by the real provider. */
  function Practice() {
    const { user, db } = useAuth();
    const { flushPending } = usePerGradeSync(db, user?.id ?? null);
    useSyncOnUnload(db, user?.id ?? null, flushPending);
    return <p>{user?.id ?? "nobody"}</p>;
  }

  const openPractice = async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
    beacon.mockClear();
    savePendingQueue(gradedCards(7).slice(0, 1));
    session.signIn("ann");
    const view = render(<AuthProvider><Practice /></AuthProvider>);
    await view.findByText("ann");
  };

  /** What the other tab leaves behind once it has switched to Bob. */
  const switchElsewhere = () => {
    localStorage.clear();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: "bob" });
  };

  it("sends the first account's queue while the device is still theirs", async () => {
    await openPractice();
    window.dispatchEvent(new Event("pagehide"));
    expect(beacon).toHaveBeenCalledOnce();
    const sent = JSON.parse(await beacon.mock.calls[0][1].text()) as { userId?: string; cards: unknown[] };
    expect(sent.cards).toHaveLength(1);
    // The server refuses it if the session is someone else's by then.
    expect(sent.userId).toBe("ann");
  });

  it("neither sends nor stores the queue once the device is the second account's", async () => {
    await openPractice();
    switchElsewhere();
    window.dispatchEvent(new Event("pagehide"));
    expect(beacon).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEY_PENDING_GRADE_QUEUE)).toBeNull();
    expect(loadSyncStatus()).toMatchObject({ ownerUserId: "bob", lastPushAttemptAt: null });
  });

  it("does not save its cards, or call the cloud, over the second account's", async () => {
    await openPractice();
    switchElsewhere();
    const before = JSON.stringify({ ...localStorage });
    expect(await saveSession({ cards: gradedCards(8), limits: DEFAULT_LIMITS })).toMatchObject({ ok: false });
    await idbSet(KEY_GRADE_LOG, "[1]");
    await idbDelete(KEY_REVIEW_SESSION);
    savePendingQueue(gradedCards(8).slice(0, 1));
    await clearLocalProgress();
    expect(await storedCards()).toContain('"reps":7');
    expect(await idbGet(KEY_GRADE_LOG)).toBeNull();
    expect(JSON.stringify({ ...localStorage })).toBe(before);
    vi.mocked(fetch).mockClear();
    const { createDataClient } = await import("@/lib/db/client");
    expect((await createDataClient().rpc("reset_all_progress")).error).not.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not replace the second account's data: Restore from cloud, Keep cloud or a backup", async () => {
    await openPractice();
    switchElsewhere();
    const theirs = JSON.stringify({ ...localStorage });
    const session = { cards: gradedCards(8), limits: DEFAULT_LIMITS };
    expect(await replaceSession(session)).toMatchObject({ ok: false });
    expect(await saveSessionAndSettings(session, DEFAULT_SETTINGS)).toMatchObject({ ok: false });
    expect(await storedCards()).toContain('"reps":7');
    expect(JSON.stringify({ ...localStorage })).toBe(theirs);
  });

  it("does not take the second account's settings with it when such a save fails", async () => {
    await openPractice();
    localStorage.removeItem(KEY_SETTINGS);
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const saving = saveSessionAndSettings({ cards: gradedCards(8), limits: DEFAULT_LIMITS }, DEFAULT_SETTINGS);
    switchElsewhere();
    localStorage.setItem(KEY_SETTINGS, "bob's");
    expect(await saving).toMatchObject({ ok: false });
    expect(localStorage.getItem(KEY_SETTINGS)).toBe("bob's");
  });

  it("reloads as soon as the other tab has switched", async () => {
    await openPractice();
    switchElsewhere();
    window.dispatchEvent(new StorageEvent("storage", { key: "poke-memory:sync-status:v1" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it("does not let a pull that was under way take the device back", async () => {
    await openPractice();
    let answer: (v: unknown) => void = () => {};
    const slow = new Promise((r) => { answer = r; });
    const query: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => slow.then(ok) };
    for (const m of ["select", "eq", "order", "range", "limit", "maybeSingle", "upsert"]) query[m] = () => query;
    const pull = pullAndMerge({ from: () => query } as unknown as DataClient, "ann");
    switchElsewhere();
    answer({ data: [], error: null, count: 0 });
    expect(await pull).toBe("error");
    expect(loadSyncStatus()).toMatchObject({ ownerUserId: "bob", lastPullAt: null });
  });
});

describe("the archive", () => {
  const quota = () =>
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key.startsWith("poke-memory:user-archive:")) throw new DOMException("full", "QuotaExceededError");
      realSet.call(this, key, value);
    });
  const realSet = Storage.prototype.setItem;

  it("goes to IndexedDB when localStorage is full, and comes back from there", async () => {
    quota();
    session.signIn("bob");
    load();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(await storedCards()).toBeNull();

    session.signIn("ann");
    await nextLoad();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    expect(await storedCards()).toContain('"reps":7');
    expect(localStorage.getItem(KEY_PENDING_GRADE_QUEUE)).toBe("[1]");
    expect(await idbGet(userArchiveKey("ann"))).toBeNull();
  });

  it.each([
    ["cannot be written anywhere", () => {
      quota();
      vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    }],
    ["cannot be read in full", () => {
      vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(() => { throw new DOMException("no", "UnknownError"); });
    }],
  ])("stops the switch when it %s", async (_name, breakIt) => {
    breakIt();
    session.signIn("bob");
    load();
    await new Promise((r) => setTimeout(r, 100));
    vi.restoreAllMocks();
    expect(seen).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
    expect(loadSyncStatus().ownerUserId).toBe("ann");
    expect(await storedCards()).toContain('"reps":7');
  });

  it("puts the cards in localStorage when IndexedDB refuses them on the way back", async () => {
    session.signIn("bob");
    load();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => { throw new DOMException("no", "UnknownError"); });
    session.signIn("ann");
    await nextLoad();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    expect(localStorage.getItem(KEY_REVIEW_SESSION)).toContain('"reps":7');
  });

  it("is not overwritten by a second tab switching at the same moment", async () => {
    let tail: Promise<unknown> = Promise.resolve();
    const request = vi.fn((_name: string, run: () => Promise<unknown>) => (tail = tail.then(run)));
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { locks: { request } }));
    const { guardAccountSwitch } = await import("@/lib/sync/guardAccountSwitch");
    expect(await Promise.all([guardAccountSwitch("bob"), guardAccountSwitch("bob")])).toEqual([true, true]);
    expect(archivedCards()).toContain('"reps":7');
    expect(request).toHaveBeenCalledTimes(2);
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
