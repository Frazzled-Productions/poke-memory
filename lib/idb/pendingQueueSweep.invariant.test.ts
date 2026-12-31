import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  idbGet,
  idbSet,
  idbTryGet,
  isIdbAvailable,
  openAppDb,
  PENDING_QUEUE_SWEEP_FLAG_KEY,
  shouldDeleteOrphanedQueue,
  STORE_KV,
  sweepOrphanedPendingQueueOnce,
  __resetForTests,
} from "@/lib/idb/db";
import { KEY_PENDING_GRADE_QUEUE } from "@/lib/storage/keys";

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
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => { data.set(k, String(v)); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => { data.clear(); },
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    get length() { return data.size; },
  };
}

async function clearAllKv(): Promise<void> {
  const db = await openAppDb();
  const tx = db.transaction(STORE_KV, "readwrite");
  await tx.store.clear();
  await tx.done;
}

describe("sweepOrphanedPendingQueueOnce (#2373)", () => {
  const stubStorage = makeStubStorage();

  beforeEach(async () => {
    await __resetForTests();
    stubStorage.clear();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("window", {
      localStorage: stubStorage,
      indexedDB: globalThis.indexedDB,
    });
    vi.stubGlobal("localStorage", stubStorage);
    await clearAllKv();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearAllKv().catch(() => {});
    await __resetForTests();
    vi.unstubAllGlobals();
  });

  it("shouldDeleteOrphanedQueue returns true only when localStorage has no queue", () => {
    expect(shouldDeleteOrphanedQueue(null)).toBe(true);
    expect(shouldDeleteOrphanedQueue("[]")).toBe(false);
    expect(shouldDeleteOrphanedQueue('[{"id":1}]')).toBe(false);
  });

  it("skips safely without stamping flag when localStorage throws, and handles IDB errors without disabling IDB", async () => {
    await idbSet(KEY_PENDING_GRADE_QUEUE, '[{"user_id":"ann"}]');
    const getSpy = vi.spyOn(stubStorage, "getItem").mockImplementationOnce(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    expect(await sweepOrphanedPendingQueueOnce()).toBe(false);
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBe('[{"user_id":"ann"}]');
    getSpy.mockRestore();

    // Transient IDB error during sweep: returns false, does NOT flip idbAvailable off.
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(() => {
      throw new DOMException("transient", "UnknownError");
    });
    expect(await sweepOrphanedPendingQueueOnce()).toBe(false);
    expect(isIdbAvailable()).toBe(true);

    // Next healthy call sweeps cleanly and stamps the flag.
    expect(await sweepOrphanedPendingQueueOnce()).toBe(true);
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();
  });

  it("holds one-time, preservation, and zero-unhandled-rejection invariants across 100 seeds", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);

    try {
      for (let seed = 1; seed <= 100; seed++) {
        const rand = mulberry32(seed);
        await __resetForTests();
        stubStorage.clear();
        await clearAllKv();

        const hadIdbQueue = rand() < 0.75;
        const hadLsQueue = rand() < 0.45;
        const initialIdbValue = `[{"user_id":"ann","seed":${seed}}]`;
        if (hadIdbQueue) await idbSet(KEY_PENDING_GRADE_QUEUE, initialIdbValue);
        if (hadLsQueue) stubStorage.setItem(KEY_PENDING_GRADE_QUEUE, `[{"id":${seed}}]`);

        // Concurrently fire 1..4 upgrade sweep calls (simulates multi-tab race).
        const concurrency = 1 + Math.floor(rand() * 4);
        const results = await Promise.all(
          Array.from({ length: concurrency }, () => sweepOrphanedPendingQueueOnce()),
        );

        if (!hadLsQueue) {
          // Orphaned queue MUST be cleared, and exactly one concurrent caller won the tx.
          expect(results.filter(Boolean).length, `seed=${seed} orphan winner`).toBe(1);
          expect(await idbGet(KEY_PENDING_GRADE_QUEUE), `seed=${seed} orphan cleared`).toBeNull();
        } else {
          // Live queue MUST be preserved intact.
          expect(results.every((r) => r === false), `seed=${seed} live preserved`).toBe(true);
          expect(
            await idbGet(KEY_PENDING_GRADE_QUEUE),
            `seed=${seed} live value`,
          ).toBe(hadIdbQueue ? initialIdbValue : null);
        }

        // Subsequent load after a simulated reload must be an idempotent no-op:
        // even if a new IDB queue exists and localStorage is cleared later, the
        // one-time flag prevents re-sweeping.
        await __resetForTests();
        const laterValue = `[{"user_id":"bob","seed":${seed}}]`;
        await idbSet(KEY_PENDING_GRADE_QUEUE, laterValue);
        stubStorage.removeItem(KEY_PENDING_GRADE_QUEUE);

        expect(await sweepOrphanedPendingQueueOnce(), `seed=${seed} second run`).toBe(false);
        expect(await idbTryGet(KEY_PENDING_GRADE_QUEUE), `seed=${seed} preserved after flag`).toEqual({
          status: "ok",
          value: laterValue,
        });
        expect(await idbTryGet(PENDING_QUEUE_SWEEP_FLAG_KEY)).toEqual({
          status: "ok",
          value: null, // native boolean true, not a string
        });
      }

      await new Promise((r) => setTimeout(r, 0));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
