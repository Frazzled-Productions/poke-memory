import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearLocalProgress,
  RESET_IDB_KEYS,
  shouldClearLocalStorageKey,
} from "@/lib/storage/reset";
import {
  idbGet,
  idbSet,
  idbDelete,
  isIdbAvailable,
  __resetForTests,
} from "@/lib/idb/db";
import { KEY_GRADE_LOG, KEY_REVIEW_SESSION, KEY_SYNC_STATUS } from "@/lib/storage/keys";

/** Deterministic Mulberry32 PRNG for reproducible property tests. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeStubStorage(): Storage {
  const data = new Map<string, string>();
  const api = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => { data.set(k, String(v)); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => { data.clear(); },
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    get length() { return data.size; },
  };
  return new Proxy(api, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && data.has(prop)) return data.get(prop);
      return Reflect.get(target, prop, receiver);
    },
    ownKeys() { return Array.from(data.keys()); },
    getOwnPropertyDescriptor(target, prop) {
      if (typeof prop === "string" && data.has(prop)) {
        return { value: data.get(prop), enumerable: true, configurable: true, writable: true };
      }
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  }) as unknown as Storage;
}

const PROGRESS_LS_KEYS = [
  "poke-memory:streak",
  "poke-memory:scope",
  "poke-memory:daily-summary:v1",
  "poke-memory:review-session:v1",
  "poke-memory:grade-log:v1",
] as const;

const PRESERVED_LS_KEYS = [
  "poke-memory:settings:theme",
  "poke-memory:settings:retention",
  "poke-memory:user-archive:alice",
  "poke-memory:user-archive:bob",
  "third-party:key",
] as const;

describe("clearLocalProgress seeded invariants after IDB failures (#2337)", () => {
  const stubLocalStorage = makeStubStorage();
  const dispatchedKeys: Array<string | null> = [];
  const failOnce = () => {
    throw new DOMException("injected idb fault", "UnknownError");
  };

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

  beforeEach(async () => {
    await __resetForTests();
    stubLocalStorage.clear();
    dispatchedKeys.length = 0;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("window", {
      localStorage: stubLocalStorage,
      indexedDB: globalThis.indexedDB,
      dispatchEvent: (e: Event) => {
        dispatchedKeys.push((e as unknown as { key?: string | null }).key ?? null);
        return true;
      },
    });
    vi.stubGlobal("localStorage", stubLocalStorage);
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
    await __resetForTests();
  });

  it("shouldClearLocalStorageKey partitions progress, settings, archives, and external keys", () => {
    for (const k of PROGRESS_LS_KEYS) expect(shouldClearLocalStorageKey(k)).toBe(true);
    for (const k of PRESERVED_LS_KEYS) expect(shouldClearLocalStorageKey(k)).toBe(false);
  });

  it("wipes all 4 IDB keys across 100 seeded fault schedules and holds after reload", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);

    try {
      for (let seed = 1; seed <= 100; seed++) {
        const rand = mulberry32(seed);
        await __resetForTests();
        stubLocalStorage.clear();
        dispatchedKeys.length = 0;

        // Seed random subsets of IDB progress keys.
        for (const key of RESET_IDB_KEYS) {
          if (rand() < 0.8) {
            await idbSet(key, `seed-${seed}-${key}`);
          } else {
            await idbDelete(key);
          }
        }

        // Seed random localStorage progress + preserved keys + optional owner.
        const keepOwner = rand() < 0.5;
        const ownerId = keepOwner ? `user-${seed}` : null;
        if (ownerId !== null) {
          stubLocalStorage.setItem(
            KEY_SYNC_STATUS,
            JSON.stringify({ lastSyncedAt: null, ownerUserId: ownerId }),
          );
        }
        for (const k of PROGRESS_LS_KEYS) {
          if (rand() < 0.7) stubLocalStorage.setItem(k, `v-${seed}`);
        }
        const expectedPreserved = new Map<string, string>();
        for (const k of PRESERVED_LS_KEYS) {
          if (rand() < 0.7) {
            const val = `keep-${seed}-${k}`;
            stubLocalStorage.setItem(k, val);
            expectedPreserved.set(k, val);
          }
        }

        // Inject 0..3 random prior IDB failures before reset.
        const faultKind = Math.floor(rand() * 5);
        if (faultKind === 1) {
          // Poison random subset of keys via IDBObjectStore.put.
          for (const key of RESET_IDB_KEYS) {
            if (rand() < 0.6) {
              vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(failOnce);
              await idbSet(key, "poison-write");
            }
          }
        } else if (faultKind === 2) {
          // Poison random subset of keys via IDBObjectStore.get.
          for (const key of RESET_IDB_KEYS) {
            if (rand() < 0.6) {
              vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(failOnce);
              await idbGet(key);
            }
          }
        } else if (faultKind === 3) {
          // Poison entire IDB availability via an async open() rejection after reload.
          await __resetForTests();
          vi.spyOn(globalThis.indexedDB, "open").mockImplementationOnce(failOpenAsync);
          await idbGet(KEY_REVIEW_SESSION);
          expect(isIdbAvailable(KEY_GRADE_LOG)).toBe(false);
        } else if (faultKind === 4) {
          // Inject a single transient delete failure *during* clearLocalProgress.
          vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementationOnce(failOnce);
        }

        await clearLocalProgress({ keepOwner });

        // Same-page checks: all 4 keys reconnected and cleared; events dispatched.
        expect(dispatchedKeys).toContain(KEY_REVIEW_SESSION);
        expect(dispatchedKeys).toContain(KEY_GRADE_LOG);
        for (const key of RESET_IDB_KEYS) {
          expect(isIdbAvailable(key), `seed=${seed} key=${key} reconnected`).toBe(true);
        }

        // Simulate reload and verify nothing resurrected from IndexedDB.
        await __resetForTests();
        for (const key of RESET_IDB_KEYS) {
          expect(await idbGet(key), `seed=${seed} post-reload ${key}`).toBeNull();
        }

        // Verify localStorage progress cleared and settings/archives/owner preserved.
        for (const k of PROGRESS_LS_KEYS) {
          expect(stubLocalStorage.getItem(k), `seed=${seed} cleared ${k}`).toBeNull();
        }
        for (const [k, val] of expectedPreserved) {
          expect(stubLocalStorage.getItem(k), `seed=${seed} preserved ${k}`).toBe(val);
        }
        if (ownerId !== null) {
          const status = JSON.parse(stubLocalStorage.getItem(KEY_SYNC_STATUS) ?? "{}");
          expect(status.ownerUserId, `seed=${seed} kept owner`).toBe(ownerId);
        } else {
          expect(stubLocalStorage.getItem(KEY_SYNC_STATUS)).toBeNull();
        }
      }

      await new Promise((r) => setTimeout(r, 0));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
