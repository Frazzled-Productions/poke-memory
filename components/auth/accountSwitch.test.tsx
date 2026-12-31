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
import { AccountSwitchErrorBanner } from "@/components/auth/AccountSwitchErrorBanner";
import { renderWithIntl, screen } from "@/components/test-utils/renderWithIntl";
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
    signOut: () => {
      state = { data: null, isPending: false };
      listeners.forEach((l) => l());
    },
    signIn: (id: string) => {
      state = { data: { user: { id, name: id, createdAt: "2026-01-01T00:00:00.000Z" } }, isPending: false };
      listeners.forEach((l) => l());
    },
  };
});
const calls = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/auth/client", () => ({
  authClient: {
    useSession: () => useSyncExternalStore(session.subscribe, session.get, session.get),
    listAccounts: async () => ({ data: [] }),
    revokeSessions: async () => calls.push("revoke"),
    signOut: async () => calls.push("sign out"),
  },
}));

const reload = vi.fn();
// Deterministic completion markers for AuthProvider and App's mount read (#2507):
// `authSettled` flips true as soon as AuthProvider finishes its account-switch
// guard and clears `loading`; `pendingAppRead` tracks App's async loadSession()
// so a simulated page reload (`nextLoad`) never closes IDB mid-read.
let authSettled = false;
let pendingAppRead: Promise<void> = Promise.resolve();

/** Records, each time a user appears, the cards the app could read then. */
const seen: { user: string; reps: number[]; queue: string | null }[] = [];
function App() {
  const { user, loading } = useAuth();
  const id = user?.id;
  useEffect(() => {
    if (!id) return;
    const queue = localStorage.getItem(KEY_PENDING_GRADE_QUEUE);
    const read = loadSession().then((s) => {
      seen.push({ user: id, reps: (s?.cards ?? []).map((c) => c.state.reps).filter((r) => r > 0), queue });
    });
    pendingAppRead = pendingAppRead.then(() => read, () => read);
  }, [id]);
  useEffect(() => {
    if (!loading) authSettled = true;
  }, [loading]);
  return null;
}

const load = () => {
  authSettled = false;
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
  authSettled = false;
  await pendingAppRead;
  localStorage.clear();
  setPageOwner(null);
  await __resetForTests();
  const cards = buildSession(SEED_POKEMON.slice(0, 2), []);
  cards[0].state = { ...cards[0].state, reps: 7, firstSeen: "2026-01-01", lastReview: "2026-01-01" };
  await saveSession({ cards, limits: DEFAULT_LIMITS });
  localStorage.setItem(KEY_PENDING_GRADE_QUEUE, "[1]");
  saveSyncStatus({ ...loadSyncStatus(), ownerUserId: "ann" });
});

afterEach(async () => {
  cleanup();
  await pendingAppRead;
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
    await waitFor(() => expect(authSettled).toBe(true));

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
  await pendingAppRead;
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
    expect(await resetAllProgressEverywhere(client, "ann")).toEqual({ ok: true });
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
    ["cannot be read because IndexedDB does not open", () => {
      vi.spyOn(indexedDB, "open").mockImplementation(() => { throw new DOMException("no", "UnknownError"); });
    }],
    ["cannot be read in full", () => {
      vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(() => { throw new DOMException("no", "UnknownError"); });
    }],
  ])("stops the switch when it %s", async (_name, breakIt) => {
    await __resetForTests();
    breakIt();
    session.signIn("bob");
    load();
    await waitFor(() => expect(authSettled).toBe(true));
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

  it("kept in IndexedDB is not deleted when it could not be read", async () => {
    await idbSet(userArchiveKey("bob"), "bob's unsent work");
    const { guardAccountSwitch } = await import("@/lib/sync/guardAccountSwitch");
    const get = IDBObjectStore.prototype.get;
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, key) {
      if (key === userArchiveKey("bob")) throw new DOMException("no", "UnknownError");
      return get.call(this, key);
    });
    expect(await guardAccountSwitch("bob")).toBe(true);
    vi.restoreAllMocks();
    expect(await idbGet(userArchiveKey("bob"))).toBe("bob's unsent work");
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

describe("reminders on a shared browser", () => {
  const endpoint = "https://fcm.googleapis.com/fcm/send/ann";
  const sent = () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as unknown);

  beforeEach(() => {
    calls.length = 0;
    const subscription = { endpoint, unsubscribe: async () => calls.push("unsubscribe") };
    const registration = { pushManager: { getSubscription: async () => subscription } };
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", class {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
      serviceWorker: { getRegistration: async () => registration },
    }));
    vi.stubGlobal("location", { ...window.location, reload, assign: vi.fn() });
    vi.stubGlobal("fetch", vi.fn(async () => {
      calls.push("delete row");
      return new Response('{"data":null,"error":null}');
    }));
  });

  const signedInAsAnn = async () => {
    session.signIn("ann");
    load();
    await waitFor(() => expect(seen).toHaveLength(1));
  };

  it("stop at sign-out, here and on the server, for this account and this browser only", async () => {
    await signedInAsAnn();
    const { signOut } = await import("@/lib/auth/actions");
    await signOut();
    // The row needs her session, so it goes first.
    expect(calls).toEqual(["delete row", "unsubscribe", "revoke", "sign out"]);
    expect(sent()).toEqual([expect.objectContaining({
      kind: "delete",
      table: "push_subscriptions",
      filters: [
        { column: "user_id", op: "eq", value: "ann" },
        { column: "endpoint", op: "eq", value: endpoint },
      ],
    })]);
  });

  it("do not keep anyone signed in when the network hangs", async () => {
    await signedInAsAnn();
    vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
    const { signOut } = await import("@/lib/auth/actions");
    vi.useFakeTimers();
    try {
      const done = signOut();
      await vi.advanceTimersByTimeAsync(5_000);
      await done;
    } finally {
      vi.useRealTimers();
    }
    expect(calls).toEqual(["unsubscribe", "revoke", "sign out"]);
  });

  it("stop when another account takes over a browser nobody signed out of", async () => {
    session.signIn("bob");
    load();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(calls).toEqual(["unsubscribe"]);
  });

  it("stay when the same account comes back", async () => {
    await signedInAsAnn();
    expect(calls).toEqual([]);
  });
});

describe("a switch cut off halfway", () => {
  /**
   * The page dies at its `n`th write: that one and all later ones are lost.
   * Returns whether it got that far.
   */
  const cutAt = async (n: number) => {
    let writes = 0;
    const dead = () => ++writes > n;
    const ls = { setItem: Storage.prototype.setItem, removeItem: Storage.prototype.removeItem };
    const idb = { put: IDBObjectStore.prototype.put, delete: IDBObjectStore.prototype.delete };
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k, v) {
      if (!dead()) ls.setItem.call(this, k, v);
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, k) {
      if (!dead()) ls.removeItem.call(this, k);
    });
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, v, k) {
      if (dead()) throw new DOMException("page gone", "AbortError");
      return idb.put.call(this, v, k);
    });
    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (this: IDBObjectStore, k) {
      if (dead()) throw new DOMException("page gone", "AbortError");
      return idb.delete.call(this, k);
    });
    const { guardAccountSwitch } = await import("@/lib/sync/guardAccountSwitch");
    await guardAccountSwitch("bob");
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    return writes > n;
  };

  /** Loads the page until it stops reloading, as `id` or as nobody, and reads the device. */
  const settle = async (id: string | null) => {
    if (id) session.signIn(id);
    else session.signOut();
    for (let i = 0; i < 4; i++) {
      reload.mockClear();
      await nextLoad();
      // Wait deterministically for AuthProvider to finish guarding/resuming the
      // switch (either triggering a reload or clearing `loading`), rather than a
      // fixed sleep that races under coverage or parallel CPU load (#2507).
      await waitFor(
        () => expect(reload.mock.calls.length > 0 || authSettled).toBe(true),
        { interval: 5 },
      );
      if (reload.mock.calls.length === 0) break;
    }
    expect(reload).not.toHaveBeenCalled();
    await pendingAppRead;
    const s = await loadSession();
    return {
      owner: loadSyncStatus().ownerUserId,
      reps: (s?.cards ?? []).map((c) => c.state.reps).filter((r) => r > 0),
      queue: localStorage.getItem(KEY_PENDING_GRADE_QUEUE),
    };
  };
  const ann = { owner: "ann", reps: [7], queue: "[1]" };
  const bob = { owner: "bob", reps: [5], queue: "[2]" };

  it.each([
    ["the second account, then the first", ["bob", "ann", "bob"]],
    ["the first account, then the second", ["ann", "bob", "ann"]],
    ["nobody, then the second account", [null, "bob", "ann"]],
  ])("loses nobody's unsent reviews, whichever write it stops at: next comes %s", async (_name, visits) => {
    const start = { ...localStorage };
    const cards = await idbGet(KEY_REVIEW_SESSION);
    let cut = true;
    for (let n = 0; cut; n++) {
      expect(n).toBeLessThan(80);
      cleanup();
      await pendingAppRead;
      await __resetForTests();
      localStorage.clear();
      for (const [k, v] of Object.entries(start)) localStorage.setItem(k, v as string);
      setPageOwner(null);
      await idbSet(KEY_REVIEW_SESSION, cards!);
      // Bob has been here before, and left unsent work of his own.
      localStorage.setItem(userArchiveKey("bob"), JSON.stringify({
        v: 1,
        ls: { [KEY_PENDING_GRADE_QUEUE]: "[2]", "poke-memory:sync-status:v1": '{"ownerUserId":"bob"}' },
        idb: { [KEY_REVIEW_SESSION]: JSON.stringify({ cards: gradedCards(5), limits: DEFAULT_LIMITS }) },
      }));
      cut = await cutAt(n);
      for (const id of visits) {
        const found = await settle(id);
        if (id) expect({ cutAt: n, id, ...found }).toEqual({ cutAt: n, id, ...(id === "ann" ? ann : bob) });
        // Signed out, the device is wholly one person's, never a mixture.
        else expect([ann, bob], `cut at ${n}`).toContainEqual(found);
      }
    }
  }, 60_000);

  it("waits for a slow account switch under load rather than reading IDB mid-switch (#2507)", async () => {
    localStorage.setItem(userArchiveKey("bob"), JSON.stringify({
      v: 1,
      ls: { [KEY_PENDING_GRADE_QUEUE]: "[2]", "poke-memory:sync-status:v1": '{"ownerUserId":"bob"}' },
      idb: { [KEY_REVIEW_SESSION]: JSON.stringify({ cards: gradedCards(5), limits: DEFAULT_LIMITS }) },
    }));
    // Simulate a slow auth/IDB round-trip (> 30 ms, which broke the old fixed sleep).
    const { authClient } = await import("@/lib/auth/client");
    vi.spyOn(authClient, "listAccounts").mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ data: [] } as never), 50)),
    );

    expect(await settle("bob")).toEqual(bob);
    expect(await settle("ann")).toEqual(ann);
  });

  it("lets no other page save while it is unfinished", async () => {
    session.signIn("ann");
    load();
    await waitFor(() => expect(seen).toHaveLength(1));
    localStorage.setItem("poke-memory:account-switch:v1", '{"to":"bob","archived":false}');
    expect(await saveSession({ cards: gradedCards(8), limits: DEFAULT_LIMITS })).toMatchObject({ ok: false });
  });
});

describe("no switch", () => {
  it("does not wait for a hung tab when the device is already theirs", async () => {
    const request = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { locks: { request } }));
    session.signIn("ann");
    load();
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(request).not.toHaveBeenCalled();
  });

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

describe("failed account-switch notice (#2477)", () => {
  const APPROVED_NOTICE =
    "Could not switch accounts on this browser because local storage could not be cleared. Try again, or clear site data in your browser settings.";

  const loadWithBanner = () => {
    authSettled = false;
    return renderWithIntl(
      <AuthProvider>
        <AccountSwitchErrorBanner />
        <App />
      </AuthProvider>,
      { locale: "en" },
    );
  };

  it("shows the approved notice when the previous account's cards cannot be cleared", async () => {
    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(() => {
      throw new DOMException("no", "UnknownError");
    });
    session.signIn("bob");
    loadWithBanner();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(APPROVED_NOTICE);
    expect(seen).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("shows the approved notice when the previous account's data cannot be archived", async () => {
    await __resetForTests();
    vi.spyOn(indexedDB, "open").mockImplementation(() => {
      throw new DOMException("no", "UnknownError");
    });
    session.signIn("bob");
    loadWithBanner();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(APPROVED_NOTICE);
    expect(seen).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("shows the approved notice when a cut-off archived switch fails to clear on reload", async () => {
    localStorage.setItem("poke-memory:account-switch:v1", '{"to":"bob","archived":true}');
    vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(() => {
      throw new DOMException("no", "UnknownError");
    });
    session.signOut();
    loadWithBanner();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(APPROVED_NOTICE);
    expect(reload).not.toHaveBeenCalled();
  });

  it("stays hidden when the switch succeeds, or for the same account, a guest, or signed out", async () => {
    session.signIn("ann");
    loadWithBanner();
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();

    cleanup();
    await __resetForTests();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: null });
    session.signIn("bob");
    loadWithBanner();
    await waitFor(() => expect(seen).toHaveLength(2));
    expect(screen.queryByRole("alert")).toBeNull();

    cleanup();
    await pendingAppRead;
    await __resetForTests();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: "ann" });
    session.signOut();
    loadWithBanner();
    await waitFor(() => expect(authSettled).toBe(true));
    expect(screen.queryByRole("alert")).toBeNull();

    cleanup();
    await __resetForTests();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: "ann" });
    session.signIn("bob");
    loadWithBanner();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears the notice if the session later returns to the device owner or signs out", async () => {
    const refuse = vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(() => {
      throw new DOMException("no", "UnknownError");
    });
    session.signIn("bob");
    loadWithBanner();
    await screen.findByRole("alert");

    refuse.mockRestore();
    act(() => session.signOut());
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
