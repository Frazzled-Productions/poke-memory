import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearLocalProgress } from "./reset";
import { idbDelete, idbGet, idbSet, isIdbAvailable, MIGRATION_FLAG_KEY, __resetForTests } from "@/lib/idb/db";
import { KEY_GRADE_LOG, KEY_PENDING_GRADE_QUEUE, KEY_REVIEW_SESSION, KEY_SYNC_STATUS } from "@/lib/storage/keys";
import { storedOwner } from "@/lib/sync/deviceOwner";
import { savePendingQueue } from "@/lib/sync/persistence";
import { deleteAccountEverywhere } from "@/lib/sync/deleteAccount";
import { resetAllProgressEverywhere } from "@/lib/sync/reset";
import type { ReviewableCard } from "@/lib/review/session";

// Node 22+ exposes its own gated localStorage at the global scope which
// hides jsdom's window.localStorage in component tests (see the
// "depending on jsdom's gated localStorage" note in
// components/onboarding/OnboardingHint.test.tsx). Stubbing window here
// gives us a deterministic in-memory localStorage + a real dispatchEvent
// so the StorageEvent assertion works in the node project. The IDB layer
// runs against fake-indexeddb's global polyfill (imported above and via
// vitest.setup.node.ts).

// Real browser localStorage exposes entries both via the Storage methods
// AND as enumerable own properties - `Object.keys(localStorage)` walks the
// stored keys directly. The function under test uses that idiom, so the
// stub must too. A Proxy bridges Map storage to property access.
function makeStubStorage(): Storage {
  const data = new Map<string, string>();
  const api = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => {
      data.set(k, String(v));
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
    clear: () => {
      data.clear();
    },
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    get length() {
      return data.size;
    },
  };
  return new Proxy(api, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && data.has(prop)) {
        return data.get(prop);
      }
      return Reflect.get(target, prop, receiver);
    },
    set(target, prop, value, receiver) {
      if (typeof prop === "string" && !(prop in target)) {
        data.set(prop, String(value));
        return true;
      }
      return Reflect.set(target, prop, value, receiver);
    },
    deleteProperty(target, prop) {
      if (typeof prop === "string" && data.has(prop)) {
        data.delete(prop);
        return true;
      }
      return Reflect.deleteProperty(target, prop);
    },
    ownKeys() {
      return Array.from(data.keys());
    },
    getOwnPropertyDescriptor(target, prop) {
      if (typeof prop === "string" && data.has(prop)) {
        return {
          value: data.get(prop),
          enumerable: true,
          configurable: true,
          writable: true,
        };
      }
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  }) as unknown as Storage;
}

/** Queues one grade through the real write path and waits for its IDB mirror. */
async function seedPendingQueue(): Promise<void> {
  savePendingQueue([
    {
      cardType: "name",
      subjectKey: "1",
      state: { fsrsState: "review", dueDate: "2026-05-08", reps: 1 },
    } as unknown as ReviewableCard,
  ]);
  await vi.waitFor(async () => {
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).not.toBeNull();
  });
}

function makeRpcClient(rpcError: null | object = null) {
  return {
    rpc: vi.fn().mockResolvedValue({ error: rpcError, data: null }),
  } as unknown as import("@/lib/db/client").DataClient;
}

describe("clearLocalProgress", () => {
  const events: Array<{ key: string | null }> = [];
  const stubLocalStorage = makeStubStorage();

  beforeEach(async () => {
    await __resetForTests();
    stubLocalStorage.clear();
    events.length = 0;
    vi.stubGlobal("window", {
      localStorage: stubLocalStorage,
      indexedDB: globalThis.indexedDB,
      dispatchEvent: (e: Event) => {
        events.push({ key: (e as unknown as { key?: string | null }).key ?? null });
        return true;
      },
    });
    // The function reads via the global `localStorage` reference too,
    // because window.localStorage and globalThis.localStorage are the
    // same reference in the browser. Mirror that here.
    vi.stubGlobal("localStorage", stubLocalStorage);
    // StorageEvent isn't a built-in in node - provide a minimal
    // constructor that captures the key, since the function uses
    // `new StorageEvent("storage", { key })`.
    // lib/review/persistence.test.ts has a similar stub that also extends
    // Event and captures storageArea/newValue. The two stubs differ in shape
    // (this one only needs key; that one drives full-reload assertions), so
    // extracting a shared helper would force a lowest-common-denominator
    // interface. Keeping them inline is intentional until a third consumer
    // makes extraction worthwhile.
    vi.stubGlobal("StorageEvent", class {
      key: string | null;
      constructor(_type: string, init: { key?: string | null }) {
        this.key = init.key ?? null;
      }
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    // __resetForTests only closes the connection; drop a queue a test kept on purpose.
    await idbDelete(KEY_PENDING_GRADE_QUEUE);
    await __resetForTests();
  });

  it("removes poke-memory:* localStorage keys while preserving settings:* keys", async () => {
    stubLocalStorage.setItem("poke-memory:streak", "5");
    stubLocalStorage.setItem("poke-memory:scope", '{"axes":[]}');
    stubLocalStorage.setItem("poke-memory:daily-summary:v1", '{"date":"2026-05-15","gradeSequence":[4],"reviewed":1,"newCards":0,"mastered":0}');
    stubLocalStorage.setItem("poke-memory:settings:retention", "0.9");
    stubLocalStorage.setItem("poke-memory:settings:theme", "dark");
    stubLocalStorage.setItem("unrelated:key", "kept");

    await clearLocalProgress();

    expect(stubLocalStorage.getItem("poke-memory:streak")).toBeNull();
    expect(stubLocalStorage.getItem("poke-memory:scope")).toBeNull();
    expect(stubLocalStorage.getItem("poke-memory:daily-summary:v1")).toBeNull();
    expect(stubLocalStorage.getItem("poke-memory:settings:retention")).toBe("0.9");
    expect(stubLocalStorage.getItem("poke-memory:settings:theme")).toBe("dark");
    expect(stubLocalStorage.getItem("unrelated:key")).toBe("kept");
  });

  it("deletes the IDB review-session, grade-log, and migration-flag keys", async () => {
    await idbSet("poke-memory:review-session:v1", '{"cards":[]}');
    await idbSet("poke-memory:grade-log:v1", '[{"grade":4}]');
    // The real migrateFromLocalStorage stores the flag as a native boolean via
    // a transaction in lib/idb/db.ts, but idbSet/idbGet only handle strings - 
    // idbGet returns null for non-string values. We seed a string here so idbGet
    // can verify presence; the production delete path doesn't care about the
    // stored type, so this test exercises the right code path.
    await idbSet("migration_done_v1", "true");
    expect(await idbGet("poke-memory:review-session:v1")).not.toBeNull();
    expect(await idbGet("poke-memory:grade-log:v1")).not.toBeNull();
    expect(await idbGet("migration_done_v1")).not.toBeNull();

    await clearLocalProgress();

    expect(await idbGet("poke-memory:review-session:v1")).toBeNull();
    expect(await idbGet("poke-memory:grade-log:v1")).toBeNull();
    expect(await idbGet("migration_done_v1")).toBeNull();
  });

  it("clearLocalProgress removes the IDB pending-grade queue", async () => {
    await seedPendingQueue();

    await clearLocalProgress();

    expect(stubLocalStorage.getItem(KEY_PENDING_GRADE_QUEUE)).toBeNull();
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();
  });

  it("deleteAccountEverywhere clears the IDB pending-grade queue", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await seedPendingQueue();

    expect(await deleteAccountEverywhere(makeRpcClient(), "ann")).toEqual({ ok: true });

    expect(stubLocalStorage.getItem(KEY_PENDING_GRADE_QUEUE)).toBeNull();
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();
  });

  it("resetAllProgressEverywhere clears the IDB pending-grade queue", async () => {
    await seedPendingQueue();

    expect(await resetAllProgressEverywhere(makeRpcClient(), "ann")).toEqual({ ok: true });

    expect(stubLocalStorage.getItem(KEY_PENDING_GRADE_QUEUE)).toBeNull();
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();
  });

  it("keeps the IDB pending-grade queue when the cloud delete fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await seedPendingQueue();

    await deleteAccountEverywhere(makeRpcClient({ message: "boom" }), "ann");

    expect(stubLocalStorage.getItem(KEY_PENDING_GRADE_QUEUE)).not.toBeNull();
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).not.toBeNull();
  });

  it("keeps the IDB pending-grade queue when the cloud reset fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await seedPendingQueue();

    await resetAllProgressEverywhere(makeRpcClient({ message: "boom" }), "ann");

    expect(stubLocalStorage.getItem(KEY_PENDING_GRADE_QUEUE)).not.toBeNull();
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).not.toBeNull();
  });

  it("preserves poke-memory:user-archive:* keys belonging to other accounts (F56 / #1856)", async () => {
    // Simulate a shared device: user-A has an archived blob, user-B resets their own progress.
    stubLocalStorage.setItem("poke-memory:user-archive:user-a", '{"cards":[]}');
    stubLocalStorage.setItem("poke-memory:streak", "5");

    await clearLocalProgress();

    // The archive key for another user must survive - it is not a progress reset.
    expect(stubLocalStorage.getItem("poke-memory:user-archive:user-a")).toBe('{"cards":[]}');
    // Non-archive progress is still removed.
    expect(stubLocalStorage.getItem("poke-memory:streak")).toBeNull();
  });

  it("dispatches synthetic StorageEvents for both the session and grade-log keys", async () => {
    await clearLocalProgress();
    const keys = events.map((e) => e.key);
    expect(keys).toContain("poke-memory:review-session:v1");
    // The grade-log dispatch is the explicit delete signal - without it, same-
    // tab subscribers that read grade-log independently of the session would
    // not pick up the reset.
    expect(keys).toContain("poke-memory:grade-log:v1");
  });

  describe("reset after an earlier IndexedDB failure (#2337)", () => {
    const failOnce = () => {
      throw new DOMException("forced failure", "UnknownError");
    };

    /** Returns an IDBOpenDBRequest that fails asynchronously, tripping `idbAvailable = false`. */
    function failOpenAsync(): IDBOpenDBRequest {
      const listeners = new Map<string, Array<() => void>>();
      const req = Object.assign(Object.create(IDBOpenDBRequest.prototype), {
        error: new DOMException("open failed", "UnknownError"),
        addEventListener(type: string, fn: () => void) {
          const list = listeners.get(type) ?? [];
          list.push(fn);
          listeners.set(type, list);
        },
        removeEventListener() {},
      }) as IDBOpenDBRequest;
      queueMicrotask(() => {
        for (const fn of listeners.get("error") ?? []) fn();
      });
      return req;
    }

    it("clears IndexedDB progress after an earlier IDBObjectStore.put failure so reload stays empty", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      await idbSet(KEY_REVIEW_SESSION, "A-session");
      await idbSet(KEY_GRADE_LOG, '[{"grade":4}]');
      await idbSet(MIGRATION_FLAG_KEY, "true");
      await idbSet(KEY_PENDING_GRADE_QUEUE, '[{"id":1}]');

      // One forced put failure turns KEY_REVIEW_SESSION off for the page.
      vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(failOnce);
      await idbSet(KEY_REVIEW_SESSION, "B-session");
      expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(false);

      await clearLocalProgress();

      // Simulate a page reload by resetting the IDB module state.
      await __resetForTests();

      expect(await idbGet(KEY_REVIEW_SESSION)).toBeNull();
      expect(await idbGet(KEY_GRADE_LOG)).toBeNull();
      expect(await idbGet(MIGRATION_FLAG_KEY)).toBeNull();
      expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();
    });

    it("clears IndexedDB progress after an earlier IDBObjectStore.get failure", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      await idbSet(KEY_REVIEW_SESSION, "A-session");
      await idbSet(KEY_GRADE_LOG, '[{"grade":4}]');

      vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(failOnce);
      await idbGet(KEY_REVIEW_SESSION);
      expect(isIdbAvailable(KEY_REVIEW_SESSION)).toBe(false);

      await clearLocalProgress();
      await __resetForTests();

      expect(await idbGet(KEY_REVIEW_SESSION)).toBeNull();
      expect(await idbGet(KEY_GRADE_LOG)).toBeNull();
    });

    it("clears IndexedDB progress after an earlier indexedDB.open failure and reconnects IDB", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      await idbSet(KEY_REVIEW_SESSION, "A-session");
      await idbSet(KEY_GRADE_LOG, '[{"grade":4}]');

      // Simulate reload followed by one async open() failure on the new page
      // so `idbAvailable` flips to false globally (not just one key in offKeys).
      await __resetForTests();
      vi.spyOn(globalThis.indexedDB, "open").mockImplementationOnce(failOpenAsync);
      await idbGet(KEY_REVIEW_SESSION);
      expect(isIdbAvailable(KEY_GRADE_LOG)).toBe(false);

      await clearLocalProgress();
      expect(isIdbAvailable(KEY_GRADE_LOG)).toBe(true);

      await __resetForTests();
      expect(await idbGet(KEY_REVIEW_SESSION)).toBeNull();
      expect(await idbGet(KEY_GRADE_LOG)).toBeNull();
    });

    it("retries past a single transient IDBObjectStore.delete failure during reset", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      await idbSet(KEY_REVIEW_SESSION, "A-session");
      await idbSet(KEY_GRADE_LOG, '[{"grade":4}]');

      vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementationOnce(failOnce);
      await clearLocalProgress();

      await __resetForTests();
      expect(await idbGet(KEY_REVIEW_SESSION)).toBeNull();
      expect(await idbGet(KEY_GRADE_LOG)).toBeNull();
    });

    it("still clears localStorage cleanly when indexedDB is absent", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      stubLocalStorage.setItem("poke-memory:streak", "5");
      stubLocalStorage.setItem("poke-memory:settings:theme", "dark");
      vi.stubGlobal("indexedDB", undefined);

      await clearLocalProgress();

      expect(stubLocalStorage.getItem("poke-memory:streak")).toBeNull();
      expect(stubLocalStorage.getItem("poke-memory:settings:theme")).toBe("dark");
    });

    it("preserves ownership and surfaces failure when both IDB deletion attempts fail, followed by reload", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      stubLocalStorage.setItem(
        KEY_SYNC_STATUS,
        JSON.stringify({ lastSyncedAt: null, ownerUserId: "user-a" }),
      );
      stubLocalStorage.setItem("poke-memory:streak", "7");
      await idbSet(KEY_REVIEW_SESSION, "A-session");
      await idbSet(KEY_GRADE_LOG, '[{"grade":4}]');
      await idbSet(MIGRATION_FLAG_KEY, "true");
      await seedPendingQueue();

      // Both attempts inside idbTryDelete fail -> returns false.
      const deleteSpy = vi
        .spyOn(IDBObjectStore.prototype, "delete")
        .mockImplementation(failOnce);
      try {
        await expect(clearLocalProgress()).rejects.toThrow(/local browser data/i);
      } finally {
        deleteSpy.mockRestore();
      }

      // Ownership and localStorage must stay intact and no reset events fired.
      expect(storedOwner()).toBe("user-a");
      expect(stubLocalStorage.getItem("poke-memory:streak")).toBe("7");
      expect(events).toEqual([]);

      // Simulate reload: surviving IDB progress and queued writes remain under
      // user-a rather than orphaned under a cleared owner.
      await __resetForTests();
      expect(storedOwner()).toBe("user-a");
      expect(await idbGet(KEY_REVIEW_SESSION)).toBe("A-session");
      expect(await idbGet(KEY_GRADE_LOG)).toBe('[{"grade":4}]');
      expect(await idbGet(MIGRATION_FLAG_KEY)).toBe("true");
      expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).not.toBeNull();
    });

    it("preserves ownership and surfaces failure when both indexedDB.open attempts fail, followed by reload", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      stubLocalStorage.setItem(
        KEY_SYNC_STATUS,
        JSON.stringify({ lastSyncedAt: null, ownerUserId: "user-a" }),
      );
      await idbSet(KEY_REVIEW_SESSION, "A-session");
      await seedPendingQueue();

      await __resetForTests();
      vi.spyOn(globalThis.indexedDB, "open")
        .mockImplementationOnce(failOpenAsync)
        .mockImplementationOnce(failOpenAsync);

      await expect(clearLocalProgress()).rejects.toThrow(/local browser data/i);
      expect(storedOwner()).toBe("user-a");
      expect(events).toEqual([]);

      await __resetForTests();
      expect(storedOwner()).toBe("user-a");
      expect(await idbGet(KEY_REVIEW_SESSION)).toBe("A-session");
      expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).not.toBeNull();
    });

    it("surfaces local failure from resetAllProgressEverywhere and deleteAccountEverywhere without clearing ownership", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});
      stubLocalStorage.setItem(
        KEY_SYNC_STATUS,
        JSON.stringify({ lastSyncedAt: null, ownerUserId: "ann" }),
      );
      stubLocalStorage.setItem("poke-memory:settings:theme", "dark");
      await idbSet(KEY_REVIEW_SESSION, "ann-session");
      await seedPendingQueue();

      const deleteSpy = vi
        .spyOn(IDBObjectStore.prototype, "delete")
        .mockImplementation(failOnce);
      try {
        expect(await resetAllProgressEverywhere(makeRpcClient(), "ann")).toEqual({
          ok: false,
          reason: "local-reset-failed",
        });
        expect(storedOwner()).toBe("ann");

        expect(await deleteAccountEverywhere(makeRpcClient(), "ann")).toEqual({
          ok: false,
          reason: "local-clear-failed",
        });
      } finally {
        deleteSpy.mockRestore();
      }

      await __resetForTests();
      expect(storedOwner()).toBe("ann");
      expect(stubLocalStorage.getItem("poke-memory:settings:theme")).toBe("dark");
      expect(await idbGet(KEY_REVIEW_SESSION)).toBe("ann-session");
      expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).not.toBeNull();
    });
  });
});
