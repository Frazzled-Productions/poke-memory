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
import {
  KEY_ACCOUNT_SWITCH,
  KEY_PENDING_GRADE_QUEUE,
  KEY_SYNC_STATUS,
} from "@/lib/storage/keys";
import { initialReviewState, nextReview, type ReviewState } from "@/lib/srs/scheduler";

function makeLiveQueueEntry(id: number): {
  id: number;
  cardType: "name";
  subjectKey: string;
  state: ReviewState;
} {
  return {
    id,
    cardType: "name",
    subjectKey: String(id),
    state: {
      ...initialReviewState(new Date("2026-06-01T00:00:00Z")),
      stability: 4.5,
      difficulty: 5.2,
      elapsedDays: 2,
      scheduledDays: 5,
      reps: 1,
      lapses: 0,
      fsrsState: "review",
      dueDate: "2026-06-01",
      lastReview: "2026-05-10",
      firstSeen: "2026-05-01",
    },
  };
}

const LIVE_QUEUE_JSON = JSON.stringify([makeLiveQueueEntry(1)]);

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

  it("shouldDeleteOrphanedQueue treats absent, empty, malformed, empty-state, and array-state mirrors as orphaned and valid queues as live", () => {
    expect(shouldDeleteOrphanedQueue(null)).toBe(true);
    expect(shouldDeleteOrphanedQueue("")).toBe(true);
    expect(shouldDeleteOrphanedQueue("{not-json")).toBe(true);
    expect(shouldDeleteOrphanedQueue("{}")).toBe(true);
    expect(shouldDeleteOrphanedQueue("[]")).toBe(true);
    expect(shouldDeleteOrphanedQueue("[null, {}]")).toBe(true);
    expect(
      shouldDeleteOrphanedQueue(
        JSON.stringify([{ id: 1, cardType: "name", subjectKey: "1", state: {} }]),
      ),
    ).toBe(true);
    expect(
      shouldDeleteOrphanedQueue(
        JSON.stringify([{ id: 1, cardType: "name", subjectKey: "1", state: [] }]),
      ),
    ).toBe(true);
    expect(
      shouldDeleteOrphanedQueue(
        JSON.stringify([{ id: 1, cardType: "name", subjectKey: "1", state: { reps: 1 } }]),
      ),
    ).toBe(true);
    expect(
      shouldDeleteOrphanedQueue(
        JSON.stringify([
          {
            ...makeLiveQueueEntry(1),
            state: { ...makeLiveQueueEntry(1).state, reps: -1 },
          },
        ]),
      ),
    ).toBe(true);

    // Missing required ReviewState fields and invalid ISO dates must be rejected (#2373).
    const base = makeLiveQueueEntry(1);
    const { stability: _s, ...missingStability } = base.state;
    const { difficulty: _d, ...missingDifficulty } = base.state;
    const { elapsedDays: _e, ...missingElapsed } = base.state;
    const { scheduledDays: _sc, ...missingScheduled } = base.state;
    const { seenInPasture: _p, ...missingSeenInPasture } = base.state;
    const malformedEntries = [
      { ...base, cardType: "unknown-type" },
      { ...base, id: "1" },
      { ...base, state: missingStability },
      { ...base, state: missingDifficulty },
      { ...base, state: missingElapsed },
      { ...base, state: missingScheduled },
      { ...base, state: missingSeenInPasture },
      { ...base, state: { ...base.state, stability: -0.5 } },
      { ...base, state: { ...base.state, stability: 0 } },
      { ...base, state: { ...base.state, stability: 0.0001 } },
      { ...base, state: { ...base.state, difficulty: -1 } },
      { ...base, state: { ...base.state, difficulty: 0.5 } },
      { ...base, state: { ...base.state, difficulty: 11 } },
      {
        ...base,
        state: {
          ...initialReviewState(new Date("2026-06-01T00:00:00Z")),
          difficulty: 11,
        },
      },
      {
        ...base,
        state: {
          ...initialReviewState(new Date("2026-06-01T00:00:00Z")),
          stability: 0.0001,
        },
      },
      { ...base, state: { ...base.state, fsrsState: "unknown" } },
      { ...base, state: { ...base.state, dueDate: 123 } },
      { ...base, state: { ...base.state, dueDate: "not-a-date" } },
      { ...base, state: { ...base.state, dueDate: "2026-02-30" } },
      { ...base, state: { ...base.state, lastReview: "not-a-date" } },
      { ...base, state: { ...base.state, firstSeen: "2026-02-29" } },
      { ...base, state: { ...base.state, hiddenSince: "not-a-date" } },
      { ...base, state: { ...base.state, learningStep: -1 } },
      { ...base, state: { ...base.state, stepStartedAt: "123" } },
    ];
    for (const bad of malformedEntries) {
      expect(shouldDeleteOrphanedQueue(JSON.stringify([bad])), JSON.stringify(bad)).toBe(true);
    }

    expect(shouldDeleteOrphanedQueue(LIVE_QUEUE_JSON)).toBe(false);
    // Exact scheduler lower/upper bounds on reviewed cards must be accepted.
    expect(
      shouldDeleteOrphanedQueue(
        JSON.stringify([
          { ...base, state: { ...base.state, stability: 1e-3, difficulty: 1 } },
        ]),
      ),
    ).toBe(false);
    expect(
      shouldDeleteOrphanedQueue(
        JSON.stringify([
          { ...base, state: { ...base.state, stability: 4.5, difficulty: 10 } },
        ]),
      ),
    ).toBe(false);
    // Also accept a freshly initialised ReviewState (0/0), a new card in an
    // Anki learning step (0/0 before graduation), and an in-learning
    // ReviewState with non-null learningStep/stepStartedAt/hiddenSince.
    const now = new Date("2026-06-01T00:00:00Z");
    const initial = initialReviewState(now);
    const inLearningStep = nextReview(initial, 1, now);
    expect(inLearningStep.stability).toBe(0);
    expect(inLearningStep.difficulty).toBe(0);
    expect(inLearningStep.learningStep).toBe(0);
    expect(
      shouldDeleteOrphanedQueue(
        JSON.stringify([{ ...base, state: initial }]),
      ),
    ).toBe(false);
    expect(
      shouldDeleteOrphanedQueue(
        JSON.stringify([{ ...base, state: inLearningStep }]),
      ),
    ).toBe(false);
    expect(
      shouldDeleteOrphanedQueue(
        JSON.stringify([
          {
            ...base,
            state: {
              ...base.state,
              fsrsState: "learning",
              learningStep: 0,
              stepStartedAt: 1_750_000_000_000,
              hiddenSince: "2026-05-15",
            },
          },
        ]),
      ),
    ).toBe(false);
  });

  it("clears orphaned IDB queues when localStorage holds an empty array [], malformed JSON, empty/array state, missing stability/difficulty, or invalid dueDate", async () => {
    const base = makeLiveQueueEntry(1);
    const { stability: _s, ...withoutStability } = base.state;
    const { difficulty: _d, ...withoutDifficulty } = base.state;
    const emptyStateMirror = JSON.stringify([
      { id: 1, cardType: "name", subjectKey: "1", state: {} },
    ]);
    const arrayStateMirror = JSON.stringify([
      { id: 1, cardType: "name", subjectKey: "1", state: [] },
    ]);
    const missingStabilityMirror = JSON.stringify([{ ...base, state: withoutStability }]);
    const missingDifficultyMirror = JSON.stringify([{ ...base, state: withoutDifficulty }]);
    const invalidDueDateMirror = JSON.stringify([
      { ...base, state: { ...base.state, dueDate: "not-a-date" } },
    ]);
    const outOfRangeDifficultyMirror = JSON.stringify([
      { ...base, state: { ...base.state, difficulty: 11 } },
    ]);
    const outOfRangeStabilityMirror = JSON.stringify([
      { ...base, state: { ...base.state, stability: 0.0001 } },
    ]);
    for (const mirror of [
      "[]",
      "{malformed",
      "{}",
      "[null]",
      emptyStateMirror,
      arrayStateMirror,
      missingStabilityMirror,
      missingDifficultyMirror,
      invalidDueDateMirror,
      outOfRangeDifficultyMirror,
      outOfRangeStabilityMirror,
    ]) {
      await __resetForTests();
      stubStorage.clear();
      await clearAllKv();

      await idbSet(KEY_PENDING_GRADE_QUEUE, '[{"user_id":"ann"}]');
      stubStorage.setItem(KEY_PENDING_GRADE_QUEUE, mirror);

      expect(await sweepOrphanedPendingQueueOnce(), `mirror=${mirror}`).toBe(true);
      expect(await idbGet(KEY_PENDING_GRADE_QUEUE), `mirror=${mirror} cleared`).toBeNull();
    }

    // Valid initial and new-card learning zeroes must be treated as live so
    // the sweep preserves the IndexedDB queue rather than deleting it.
    const now = new Date("2026-06-01T00:00:00Z");
    const initialMirror = JSON.stringify([{ ...base, state: initialReviewState(now) }]);
    const learningMirror = JSON.stringify([
      { ...base, state: nextReview(initialReviewState(now), 1, now) },
    ]);
    for (const mirror of [initialMirror, learningMirror]) {
      await __resetForTests();
      stubStorage.clear();
      await clearAllKv();

      await idbSet(KEY_PENDING_GRADE_QUEUE, mirror);
      stubStorage.setItem(KEY_PENDING_GRADE_QUEUE, mirror);

      expect(await sweepOrphanedPendingQueueOnce(), `live zero mirror=${mirror}`).toBe(false);
      expect(await idbGet(KEY_PENDING_GRADE_QUEUE), `live zero mirror preserved`).toBe(mirror);
    }
  });

  it("does not delete a live queue mirrored while the sweep is awaiting IndexedDB", async () => {
    await idbSet(KEY_PENDING_GRADE_QUEUE, '[{"user_id":"ann"}]');
    // Pause inside the readwrite tx's store.get(PENDING_QUEUE_SWEEP_FLAG_KEY)
    // read (second IDBObjectStore.get call, after idbReadKey), mirror a new
    // live queue into localStorage + IDB, then let the sweep continue.
    const origGet = IDBObjectStore.prototype.get;
    let getCount = 0;
    const getSpy = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      getCount += 1;
      if (getCount === 1) {
        // Interleave live queue write while the first DB read is in flight.
        stubStorage.setItem(KEY_PENDING_GRADE_QUEUE, LIVE_QUEUE_JSON);
      }
      return origGet.call(this, key);
    });

    try {
      expect(await sweepOrphanedPendingQueueOnce()).toBe(false);
    } finally {
      getSpy.mockRestore();
    }

    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBe('[{"user_id":"ann"}]');
  });

  it("aborts without deleting or stamping the flag when ownership changes or an account switch starts mid-sweep", async () => {
    stubStorage.setItem(
      KEY_SYNC_STATUS,
      JSON.stringify({ lastSyncedAt: null, ownerUserId: "user-a" }),
    );
    await idbSet(KEY_PENDING_GRADE_QUEUE, '[{"user_id":"user-b"}]');

    const origGet = IDBObjectStore.prototype.get;
    let flipped = false;
    const getSpy = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      if (!flipped) {
        flipped = true;
        // Another tab switches the device to user-b while the sweep is awaiting DB.
        stubStorage.setItem(
          KEY_SYNC_STATUS,
          JSON.stringify({ lastSyncedAt: null, ownerUserId: "user-b" }),
        );
      }
      return origGet.call(this, key);
    });

    try {
      expect(await sweepOrphanedPendingQueueOnce()).toBe(false);
    } finally {
      getSpy.mockRestore();
    }

    // Queue preserved and flag NOT stamped, so a healthy sweep under user-b can still run.
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBe('[{"user_id":"user-b"}]');

    // Also verify an active switch marker blocks the sweep before opening DB.
    stubStorage.setItem(KEY_ACCOUNT_SWITCH, JSON.stringify({ to: "user-c", archived: false }));
    expect(await sweepOrphanedPendingQueueOnce()).toBe(false);
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBe('[{"user_id":"user-b"}]');

    // Once the switch finishes cleanly, the flag was never stamped so the sweep can still run.
    stubStorage.removeItem(KEY_ACCOUNT_SWITCH);
    expect(await sweepOrphanedPendingQueueOnce()).toBe(true);
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();
  });

  it("skips safely without stamping flag when localStorage throws, and handles IDB errors without disabling IDB", async () => {
    await idbSet(KEY_PENDING_GRADE_QUEUE, '[{"user_id":"ann"}]');
    const getSpy = vi.spyOn(stubStorage, "getItem").mockImplementation(() => {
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

  it("emits zero unhandled rejections when putFlag rejects asynchronously and aborts delQueue", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);

    try {
      await idbSet(KEY_PENDING_GRADE_QUEUE, '[{"user_id":"ann"}]');

      // Queue both putFlag and delQueue on the real fake-indexeddb readwrite
      // transaction, then abort the transaction asynchronously in a microtask
      // before fake-indexeddb executes the requests so putFlag rejects
      // asynchronously and aborts delQueue.
      const origPut = IDBObjectStore.prototype.put;
      let abortedPut = false;
      const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
        this: IDBObjectStore,
        value: unknown,
        key?: IDBValidKey,
      ) {
        const req = origPut.call(this, value, key);
        if (!abortedPut && key === PENDING_QUEUE_SWEEP_FLAG_KEY) {
          abortedPut = true;
          const tx = this.transaction;
          queueMicrotask(() => {
            tx.abort();
          });
        }
        return req;
      });

      try {
        expect(await sweepOrphanedPendingQueueOnce()).toBe(false);
      } finally {
        putSpy.mockRestore();
      }

      // Let any aborted request rejection microtasks/macrotasks flush so any
      // unobserved delQueue rejection surfaces via process unhandledRejection.
      await new Promise((r) => setTimeout(r, 20));
      expect(abortedPut).toBe(true);
      expect(unhandled).toEqual([]);
      expect(isIdbAvailable()).toBe(true);

      // Transaction aborted cleanly, so the flag was not stamped and a healthy
      // retry still deletes the orphaned queue.
      expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBe('[{"user_id":"ann"}]');
      expect(await sweepOrphanedPendingQueueOnce()).toBe(true);
      expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("aborts the transaction itself and emits zero unhandled rejections when store.delete throws synchronously after putFlag is queued", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);

    try {
      await idbSet(KEY_PENDING_GRADE_QUEUE, '[{"user_id":"ann"}]');

      const origDelete = IDBObjectStore.prototype.delete;
      let threwDelete = false;
      const delSpy = vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (
        this: IDBObjectStore,
        key: IDBValidKey | IDBKeyRange,
      ) {
        if (!threwDelete && key === KEY_PENDING_GRADE_QUEUE) {
          threwDelete = true;
          // Deliberately do NOT abort this.transaction in the test: production
          // must abort tx itself so putFlag cannot commit alone.
          throw new DOMException("delete failed synchronously", "DataError");
        }
        return origDelete.call(this, key);
      });

      try {
        expect(await sweepOrphanedPendingQueueOnce()).toBe(false);
      } finally {
        delSpy.mockRestore();
      }

      await new Promise((r) => setTimeout(r, 20));
      expect(threwDelete).toBe(true);
      expect(unhandled).toEqual([]);
      expect(isIdbAvailable()).toBe(true);

      // Flag must NOT have been committed alone, and orphaned queue stays until retried.
      const db = await openAppDb();
      expect(await db.get(STORE_KV, PENDING_QUEUE_SWEEP_FLAG_KEY)).toBeUndefined();
      expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBe('[{"user_id":"ann"}]');

      // Subsequent healthy retry must now sweep and delete the orphaned queue.
      expect(await sweepOrphanedPendingQueueOnce()).toBe(true);
      expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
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
        if (hadLsQueue) {
          stubStorage.setItem(
            KEY_PENDING_GRADE_QUEUE,
            JSON.stringify([makeLiveQueueEntry(seed)]),
          );
        }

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
          status: "corrupt", // native boolean true, not a string
        });
        const dbAfter = await openAppDb();
        expect(await dbAfter.get(STORE_KV, PENDING_QUEUE_SWEEP_FLAG_KEY)).toBe(true);
      }

      await new Promise((r) => setTimeout(r, 0));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
