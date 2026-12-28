/**
 * Deterministic seeded property/invariant tests for lib/idb/db.ts (#2498, #2496).
 *
 * Exercises hundreds of generated sequences of reads, writes, deletes,
 * concurrent localStorage migrations, and injected transaction aborts or
 * upgrade exceptions against two invariants:
 *   1. Zero `unhandledRejection` events ever escape any IndexedDB path.
 *   2. Committed `kv` values are preserved across aborted reads, failed
 *      writes, and racing migrations.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetForTests,
  idbDelete,
  idbGet,
  idbReconnect,
  idbSet,
  idbTryDelete,
  idbTryGet,
  idbTrySet,
  isIdbAvailable,
  migrateFromLocalStorage,
  openAppDb,
} from "@/lib/idb/db";
import { KEY_GRADE_LOG, KEY_REVIEW_SESSION } from "@/lib/storage/keys";
import { createRng } from "@/lib/testing/property";

const OPERATION_SEEDS = Array.from({ length: 200 }, (_, i) => 2498_000 + i);
const UPGRADE_SEEDS = Array.from({ length: 50 }, (_, i) => 2496_000 + i);
const KEYS = ["k1", "k2", "k3"] as const;

async function deleteIdbDatabase(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = globalThis.indexedDB.deleteDatabase("poke-memory");
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

function scheduleReadAborts(
  origTx: typeof IDBDatabase.prototype.transaction,
  modes: readonly ("early" | "late")[],
) {
  let index = 0;
  return vi
    .spyOn(IDBDatabase.prototype, "transaction")
    .mockImplementation(function (this: IDBDatabase, ...args) {
      const tx = origTx.apply(this, args);
      const mode = modes[index++];
      if (mode === "early") {
        queueMicrotask(() => {
          try {
            tx.abort();
          } catch {
            // already ended
          }
        });
      } else if (mode === "late") {
        const origObjectStore = tx.objectStore.bind(tx);
        tx.objectStore = function (name: string) {
          const store = origObjectStore(name);
          const origGet = store.get.bind(store);
          store.get = function (query: IDBValidKey | IDBKeyRange) {
            const req = origGet(query);
            const origAdd = req.addEventListener.bind(req);
            req.addEventListener = function (
              type: string,
              listener: EventListenerOrEventListenerObject,
              options?: boolean | AddEventListenerOptions,
            ) {
              origAdd(type, listener, options);
              if (type === "success") {
                origAdd("success", () => {
                  try {
                    tx.abort();
                  } catch {
                    // already ended
                  }
                });
              }
            } as typeof req.addEventListener;
            return req;
          } as typeof store.get;
          return store;
        } as typeof tx.objectStore;
      }
      return tx;
    });
}

describe("lib/idb/db.ts seeded invariants (#2498, #2496)", () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason);
  };

  beforeEach(() => {
    unhandled.length = 0;
    process.on("unhandledRejection", onUnhandled);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(async () => {
    process.off("unhandledRejection", onUnhandled);
    vi.restoreAllMocks();
    await __resetForTests();
    vi.unstubAllGlobals();
    await deleteIdbDatabase();
  });

  it("emits zero unhandled rejections and preserves committed state across 200 seeded operation sequences", async () => {
    const origTx = IDBDatabase.prototype.transaction;

    for (const seed of OPERATION_SEEDS) {
      const rng = createRng(seed);
      await __resetForTests();
      await deleteIdbDatabase();

      const lsStore = new Map<string, string>();
      vi.stubGlobal("window", {
        indexedDB: globalThis.indexedDB,
        localStorage: {
          getItem: (key: string) => lsStore.get(key) ?? null,
          setItem: (key: string, value: string) => {
            lsStore.set(key, value);
          },
          removeItem: (key: string) => {
            lsStore.delete(key);
          },
        },
        dispatchEvent: () => true,
      });

      const oracle = new Map<string, string>();
      let migrated = false;

      if (rng.bool(0.7)) {
        lsStore.set(KEY_REVIEW_SESSION, `session-${seed}`);
      }
      if (rng.bool(0.5)) {
        lsStore.set(KEY_GRADE_LOG, `log-${seed}`);
      }

      const steps = rng.int(6, 12);
      for (let step = 0; step < steps; step++) {
        const op = rng.int(0, 7);
        const key = rng.pick(KEYS);

        if (op === 0) {
          // Concurrent migration race (2 or 3 overlapping callers).
          const hadSession = lsStore.get(KEY_REVIEW_SESSION) ?? null;
          const hadLog = lsStore.get(KEY_GRADE_LOG) ?? null;
          const callers = rng.int(2, 3);
          await Promise.all(Array.from({ length: callers }, () => migrateFromLocalStorage()));
          if (!migrated) {
            migrated = true;
            if (hadSession !== null) oracle.set(KEY_REVIEW_SESSION, hadSession);
            if (hadLog !== null) oracle.set(KEY_GRADE_LOG, hadLog);
          }
        } else if (op === 1) {
          // Normal, early-aborted, or late-aborted (after get resolves) idbGet.
          const abort = rng.bool(0.5);
          if (abort && isIdbAvailable(key)) {
            await openAppDb();
            const mode = rng.bool(0.5) ? "late" : "early";
            const spy = scheduleReadAborts(origTx, [mode]);
            const got = await idbGet(key);
            spy.mockRestore();
            expect(got, `seed=${seed} step=${step} aborted idbGet (${mode})`).toBeNull();
            expect(isIdbAvailable(key), `seed=${seed} step=${step} key turned off`).toBe(false);
          } else {
            const got = await idbGet(key);
            if (isIdbAvailable(key)) {
              expect(got, `seed=${seed} step=${step} idbGet`).toBe(oracle.get(key) ?? null);
            } else {
              expect(got, `seed=${seed} step=${step} off-key idbGet`).toBeNull();
            }
          }
        } else if (op === 2) {
          // idbTryGet with 0, 1, or 2 sequential readonly transaction aborts (early or late).
          await openAppDb();
          const abortCount = rng.int(0, 2);
          const modes = Array.from({ length: abortCount }, () =>
            rng.bool(0.5) ? ("late" as const) : ("early" as const),
          );
          const spy = abortCount > 0 ? scheduleReadAborts(origTx, modes) : null;
          const res = await idbTryGet(key);
          spy?.mockRestore();
          if (abortCount >= 2) {
            expect(res, `seed=${seed} step=${step} double-aborted idbTryGet`).toEqual({
              status: "failed",
            });
          } else {
            expect(res, `seed=${seed} step=${step} idbTryGet`).toEqual({
              status: "ok",
              value: oracle.get(key) ?? null,
            });
          }
        } else if (op === 3) {
          // idbSet (when key is enabled).
          const val = `v-${seed}-${step}`;
          const enabled = isIdbAvailable(key);
          await idbSet(key, val);
          if (enabled) oracle.set(key, val);
        } else if (op === 4) {
          // idbTrySet (either succeeds or fails on refused put).
          const val = `try-${seed}-${step}`;
          if (rng.bool(0.3)) {
            await openAppDb();
            const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
              throw new DOMException("full", "QuotaExceededError");
            });
            const status = await idbTrySet(key, val);
            spy.mockRestore();
            expect(status, `seed=${seed} step=${step} refused idbTrySet`).toBe("failed");
          } else {
            const status = await idbTrySet(key, val);
            expect(status, `seed=${seed} step=${step} idbTrySet`).toBe("ok");
            oracle.set(key, val);
          }
        } else if (op === 5) {
          // idbDelete.
          const enabled = isIdbAvailable(key);
          await idbDelete(key);
          if (enabled) oracle.delete(key);
        } else if (op === 6) {
          // idbTryDelete (atomic batch delete, normal or aborted mid-batch).
          const batch = [KEYS[0], KEYS[1]];
          if (rng.bool(0.3)) {
            await openAppDb();
            const realDel = IDBObjectStore.prototype.delete;
            const spy = vi
              .spyOn(IDBObjectStore.prototype, "delete")
              .mockImplementation(function (this: IDBObjectStore, k) {
                if (k === KEYS[1]) throw new DOMException("failed", "UnknownError");
                return realDel.call(this, k);
              });
            const ok = await idbTryDelete(batch);
            spy.mockRestore();
            expect(ok, `seed=${seed} step=${step} failed idbTryDelete`).toBe(false);
          } else {
            const ok = await idbTryDelete(batch);
            expect(ok, `seed=${seed} step=${step} idbTryDelete`).toBe(true);
            for (const k of batch) oracle.delete(k);
          }
        } else {
          // Reconnect a key after an aborted read.
          idbReconnect(key);
        }
      }

      // Allow any detached tx.done rejections to surface as unhandledRejection.
      await new Promise((r) => setTimeout(r, 0));
      expect(unhandled.map(String), `seed=${seed} unhandled rejections`).toEqual([]);

      // Verify committed state matches the oracle for every tracked key.
      for (const k of [...KEYS, KEY_REVIEW_SESSION, KEY_GRADE_LOG]) {
        const res = await idbTryGet(k);
        expect(res, `seed=${seed} final state for ${k}`).toEqual({
          status: "ok",
          value: oracle.get(k) ?? null,
        });
      }
    }
  });

  it("emits zero unhandled rejections across 50 seeded openAppDb() upgrade failures and recovers cleanly", async () => {
    for (const seed of UPGRADE_SEEDS) {
      const rng = createRng(seed);
      await __resetForTests();
      await deleteIdbDatabase();

      vi.stubGlobal("window", {
        indexedDB: globalThis.indexedDB,
        localStorage: {
          getItem: () => null,
          setItem: () => {},
          removeItem: () => {},
        },
        dispatchEvent: () => true,
      });

      const failOnCall = rng.int(1, 2); // 1 = kv store, 2 = offline-pack store
      let calls = 0;
      const origCreate = IDBDatabase.prototype.createObjectStore;
      const spy = vi
        .spyOn(IDBDatabase.prototype, "createObjectStore")
        .mockImplementation(function (this: IDBDatabase, ...args) {
          calls += 1;
          if (calls === failOnCall) {
            throw new Error(`simulated upgrade failure seed=${seed} call=${calls}`);
          }
          return origCreate.apply(this, args);
        });

      await expect(openAppDb()).rejects.toThrow();
      spy.mockRestore();

      await new Promise((r) => setTimeout(r, 0));
      expect(unhandled.map(String), `seed=${seed} upgrade unhandled rejections`).toEqual([]);
      expect(isIdbAvailable(), `seed=${seed} idbAvailable after upgrade throw`).toBe(false);

      // Resetting simulates a fresh page load; DB must open and store data cleanly.
      await __resetForTests();
      await deleteIdbDatabase();
      await idbSet("after-recovery", `ok-${seed}`);
      expect(await idbGet("after-recovery")).toBe(`ok-${seed}`);
    }
  });
});
