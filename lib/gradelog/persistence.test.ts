import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  loadGradeLog,
  appendGradeEntry,
  saveGradeLog,
  mergeGradeLogAtomic,
  invalidateGradeLogCache,
  pruneGradeLog,
  computeGradeTotals,
  todayGradeSequence,
  trimToQuota,
  LS_QUOTA_BYTES,
  GRADE_LOG_APPENDED_EVENT,
  GRADE_LOG_CHANGED_EVENT,
  isCloudPushHeld,
  releaseCloudPushHold,
  removeGradeEntry,
  type GradeLogEntry,
} from "./persistence";
import { mergeGradeLog } from "@/lib/sync/gradeLog";
import { __resetForTests, isIdbAvailable } from "@/lib/idb/db";

// fake-indexeddb/auto is installed by vitest.setup.node.ts.

// Reset the IDB database between tests to avoid state leaking.
async function resetIdb() {
  // Close the open DB connection first so deleteDatabase doesn't get blocked.
  await __resetForTests();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase("poke-memory");
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

describe("loadGradeLog (IDB-backed)", () => {
  beforeEach(async () => {
    await resetIdb();
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: () => true,
    });
    vi.stubGlobal("CustomEvent", class extends Event {
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        super(type);
        this.detail = init?.detail;
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns [] when key is absent", async () => {
    expect(await loadGradeLog()).toEqual([]);
  });

  it("returns valid entries after appending", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" });
    await appendGradeEntry({ date: "2026-05-09", grade: 1, cardType: "evolution" });
    const log = await loadGradeLog();
    expect(log).toHaveLength(2);
    expect(log[0].grade).toBe(4);
    expect(log[1].grade).toBe(1);
  });

  it("returns entries with subjectKey set when provided", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name", subjectKey: "42" });
    const log = await loadGradeLog();
    expect(log[0].subjectKey).toBe("42");
  });

  it("does not set subjectKey when not provided", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" });
    const log = await loadGradeLog();
    expect(log[0].subjectKey).toBeUndefined();
  });
});

describe("appendGradeEntry (IDB-backed)", () => {
  beforeEach(async () => {
    await resetIdb();
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: () => true,
    });
    vi.stubGlobal("CustomEvent", class extends Event {
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        super(type);
        this.detail = init?.detail;
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("appends to an empty log", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" });
    const log = await loadGradeLog();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ date: "2026-05-09", grade: 4, cardType: "name" });
    expect(typeof log[0].occurredAt).toBe("number");
  });

  it("persists subjectKey when provided", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name", subjectKey: "7" });
    const log = await loadGradeLog();
    expect(log[0].subjectKey).toBe("7");
  });

  it("does not set subjectKey when not provided", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" });
    const log = await loadGradeLog();
    expect(log[0].subjectKey).toBeUndefined();
  });

  // --- migration 033: learningStep / stepStartedAt ---

  it("persists learningStep and stepStartedAt when an in-learning card is graded", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 1, cardType: "name", learningStep: 0, stepStartedAt: 1_000_000 });
    const log = await loadGradeLog();
    expect(log[0].learningStep).toBe(0);
    expect(log[0].stepStartedAt).toBe(1_000_000);
  });

  it("persists learningStep: null and stepStartedAt: null for a graduated card", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name", learningStep: null, stepStartedAt: null });
    const log = await loadGradeLog();
    expect(log[0].learningStep).toBeNull();
    expect(log[0].stepStartedAt).toBeNull();
  });

  it("does not set learningStep or stepStartedAt when neither is provided (legacy call site)", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" });
    const log = await loadGradeLog();
    expect(log[0].learningStep).toBeUndefined();
    expect(log[0].stepStartedAt).toBeUndefined();
  });

  it("rejects stored entries with a non-number learningStep", async () => {
    // Force a bad JSON blob directly into IDB to verify isStoredEntryShape rejects it.
    const { openAppDb } = await import("@/lib/idb/db");
    const db = await openAppDb();
    const badEntry = [{ date: "2026-05-09", grade: 4, cardType: "name", occurredAt: 9999, learningStep: "bad" }];
    await db.put("kv", JSON.stringify(badEntry), "poke-memory:grade-log:v1");
    const log = await loadGradeLog();
    expect(log).toEqual([]); // shape invalid → parseGradeLog returns []
  });

  it("accepts stored entries with learningStep: null (graduated card persisted to IDB)", async () => {
    const { openAppDb } = await import("@/lib/idb/db");
    const db = await openAppDb();
    const entry = [{ date: "2026-05-09", grade: 4, cardType: "name", occurredAt: 8888, learningStep: null, stepStartedAt: null }];
    await db.put("kv", JSON.stringify(entry), "poke-memory:grade-log:v1");
    const log = await loadGradeLog();
    expect(log).toHaveLength(1);
    expect(log[0].learningStep).toBeNull();
    expect(log[0].stepStartedAt).toBeNull();
  });

  it("appends to an existing log without overwriting prior entries", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" });
    await appendGradeEntry({ date: "2026-05-09", grade: 1, cardType: "name" });
    expect(await loadGradeLog()).toHaveLength(2);
  });

  it("is a no-op when window is undefined (SSR guard)", async () => {
    vi.unstubAllGlobals();
    await expect(
      appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" })
    ).resolves.toBeNull();
  });

  it("retains entries older than 365 days on the IDB path", async () => {
    // Seed old entries directly into IDB, then append a new one.
    // The IDB path must not prune by date - full history is kept.
    const { openAppDb } = await import("@/lib/idb/db");
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: () => true,
    });
    const db = await openAppDb();
    const oldEntries: GradeLogEntry[] = [
      { date: "2024-05-08", grade: 4, cardType: "name", occurredAt: 1000 },
      { date: "2025-05-09", grade: 2, cardType: "name", occurredAt: 2000 },
    ];
    await db.put("kv", JSON.stringify(oldEntries), "poke-memory:grade-log:v1");

    await appendGradeEntry({ date: "2026-05-09", grade: 5, cardType: "evolution" });
    const log = await loadGradeLog();
    // Both old entries are retained - no date-based prune on the IDB path.
    expect(log.some((e) => e.date === "2024-05-08")).toBe(true);
    expect(log.some((e) => e.date === "2025-05-09")).toBe(true);
    expect(log.some((e) => e.date === "2026-05-09")).toBe(true);
    expect(log).toHaveLength(3);
  });
});

// #1978 review fix: GRADE_LOG_CHANGED_EVENT is the single choke point
// lib/timeline/useSpeciesMasteryDate.ts listens on to invalidate its
// module-level replay cache. Every writer in this module - append, save
// (bulk overwrite from a cloud pull/merge), and remove (undo) - must fire it.
describe("GRADE_LOG_CHANGED_EVENT", () => {
  let dispatched: string[];

  beforeEach(async () => {
    await resetIdb();
    dispatched = [];
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: (e: Event) => {
        dispatched.push(e.type);
        return true;
      },
    });
    vi.stubGlobal("CustomEvent", class extends Event {
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        super(type);
        this.detail = init?.detail;
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fires on appendGradeEntry", async () => {
    const { GRADE_LOG_CHANGED_EVENT } = await import("./persistence");
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" });
    expect(dispatched).toContain(GRADE_LOG_CHANGED_EVENT);
  });

  it("fires on saveGradeLog (the bulk-overwrite path used by cloud pull/merge)", async () => {
    const { GRADE_LOG_CHANGED_EVENT, saveGradeLog } = await import("./persistence");
    await saveGradeLog([
      { date: "2026-05-09", grade: 4, cardType: "name", occurredAt: 1 },
    ]);
    expect(dispatched).toContain(GRADE_LOG_CHANGED_EVENT);
  });

  it("fires on removeGradeEntry (the undo path)", async () => {
    const { GRADE_LOG_CHANGED_EVENT, removeGradeEntry } = await import("./persistence");
    const entry = await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" });
    dispatched = [];
    await removeGradeEntry(entry!.occurredAt);
    expect(dispatched).toContain(GRADE_LOG_CHANGED_EVENT);
  });
});

describe("pruneGradeLog", () => {
  const log: GradeLogEntry[] = [
    { date: "2026-04-01", grade: 4, cardType: "name", occurredAt: 1 },
    { date: "2026-04-20", grade: 2, cardType: "name", occurredAt: 2 },
    { date: "2026-05-09", grade: 5, cardType: "evolution", occurredAt: 3 },
  ];

  it("retains entries within the cutoff window", () => {
    const pruned = pruneGradeLog(log, 30, "2026-05-09");
    expect(pruned.map((e) => e.date)).toEqual(["2026-04-20", "2026-05-09"]);
  });

  it("retains only today's entry when keepDays is 0", () => {
    const pruned = pruneGradeLog(log, 0, "2026-05-09");
    expect(pruned).toHaveLength(1);
    expect(pruned[0].date).toBe("2026-05-09");
  });

  it("retains everything when keepDays is large", () => {
    const pruned = pruneGradeLog(log, 365, "2026-05-09");
    expect(pruned).toHaveLength(3);
  });

  it("returns [] for an empty log", () => {
    expect(pruneGradeLog([], 30, "2026-05-09")).toEqual([]);
  });
});

describe("trimToQuota", () => {
  function makeEntry(date: string, i: number): GradeLogEntry {
    return { date, grade: 4, cardType: "name", occurredAt: i };
  }

  it("returns the log unchanged when it fits within the quota", () => {
    const log = [makeEntry("2026-05-09", 1), makeEntry("2026-05-09", 2)];
    expect(trimToQuota(log, LS_QUOTA_BYTES)).toEqual(log);
  });

  it("trims oldest entries when the log exceeds the quota", () => {
    // Build a log large enough to exceed a tiny quota.
    const smallQuota = 100; // bytes
    const log: GradeLogEntry[] = Array.from({ length: 200 }, (_, i) =>
      makeEntry("2026-05-09", i),
    );
    const trimmed = trimToQuota(log, smallQuota);
    expect(trimmed.length).toBeLessThan(log.length);
    // Oldest entries (lowest occurredAt / lowest index) are dropped first.
    expect(trimmed[0].occurredAt).toBeGreaterThan(log[0].occurredAt);
  });

  it("never trims below LS_MIN_KEEP_ENTRIES (100) entries", () => {
    // Even with a quota of 0, at least 100 entries are kept.
    const log: GradeLogEntry[] = Array.from({ length: 200 }, (_, i) =>
      makeEntry("2026-05-09", i),
    );
    const trimmed = trimToQuota(log, 0);
    expect(trimmed).toHaveLength(100);
  });

  it("returns the full log when it is shorter than LS_MIN_KEEP_ENTRIES", () => {
    const log: GradeLogEntry[] = Array.from({ length: 50 }, (_, i) =>
      makeEntry("2026-05-09", i),
    );
    const trimmed = trimToQuota(log, 0);
    expect(trimmed).toHaveLength(50);
  });
});

describe("computeGradeTotals", () => {
  it("returns zeros for an empty log", () => {
    expect(computeGradeTotals([])).toEqual({ 1: 0, 2: 0, 4: 0, 5: 0 });
  });

  it("counts each grade correctly", () => {
    const log: GradeLogEntry[] = [
      { date: "2026-05-09", grade: 1, cardType: "name", occurredAt: 1 },
      { date: "2026-05-09", grade: 1, cardType: "name", occurredAt: 2 },
      { date: "2026-05-09", grade: 4, cardType: "evolution", occurredAt: 3 },
      { date: "2026-05-09", grade: 5, cardType: "name", occurredAt: 4 },
    ];
    expect(computeGradeTotals(log)).toEqual({ 1: 2, 2: 0, 4: 1, 5: 1 });
  });
});

describe("todayGradeSequence", () => {
  it("returns [] for an empty log", () => {
    expect(todayGradeSequence([], "2026-05-09")).toEqual([]);
  });

  it("returns [] when no entry matches today", () => {
    const log: GradeLogEntry[] = [
      { date: "2026-05-08", grade: 4, cardType: "name", occurredAt: 1 },
    ];
    expect(todayGradeSequence(log, "2026-05-09")).toEqual([]);
  });

  it("returns only today's grades in occurredAt order", () => {
    const log: GradeLogEntry[] = [
      { date: "2026-05-08", grade: 1, cardType: "name", occurredAt: 10 },
      { date: "2026-05-09", grade: 5, cardType: "name", occurredAt: 30 },
      { date: "2026-05-09", grade: 4, cardType: "reverse", occurredAt: 20 },
      { date: "2026-05-10", grade: 2, cardType: "name", occurredAt: 40 },
    ];
    expect(todayGradeSequence(log, "2026-05-09")).toEqual([4, 5]);
  });

  it("sorts by occurredAt even when the log array is out of order", () => {
    // Sync merges can leave the log array in any order; the sequence must
    // still reflect grade order via occurredAt.
    const log: GradeLogEntry[] = [
      { date: "2026-05-09", grade: 5, cardType: "name", occurredAt: 300 },
      { date: "2026-05-09", grade: 1, cardType: "name", occurredAt: 100 },
      { date: "2026-05-09", grade: 4, cardType: "name", occurredAt: 200 },
    ];
    expect(todayGradeSequence(log, "2026-05-09")).toEqual([1, 4, 5]);
  });
});

// #2052: an undoable grade's cloud push is HELD until commit. The hold set is
// what AutoSyncOnChange consults; it must be armed before the event fires and
// cleared by every exit path (undo removal, commit release).
describe("cloud-push hold (#2052)", () => {
  let heldAtDispatch: Record<string, boolean>;

  beforeEach(async () => {
    await resetIdb();
    heldAtDispatch = {};
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: (e: Event) => {
        const detail = (e as unknown as { detail?: GradeLogEntry }).detail;
        heldAtDispatch[e.type] = detail ? isCloudPushHeld(detail.occurredAt) : false;
        return true;
      },
    });
    vi.stubGlobal("CustomEvent", class extends Event {
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        super(type);
        this.detail = init?.detail;
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("marks the entry held BEFORE the append event fires, and still fires it", async () => {
    const entry = await appendGradeEntry(
      { date: "2026-05-09", grade: 4, cardType: "name" },
      { holdCloudPush: true },
    );
    expect(isCloudPushHeld(entry!.occurredAt)).toBe(true);
    expect(heldAtDispatch[GRADE_LOG_APPENDED_EVENT]).toBe(true);
    // Local readers (sidebar, stats) still see it.
    expect(await loadGradeLog()).toHaveLength(1);
    // Holds are keyed by the millisecond, and the next test can start in the same one.
    releaseCloudPushHold(entry!.occurredAt);
  });

  it("does not hold by default (KnownPokemonQuiz, guests keep the immediate push)", async () => {
    const entry = await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" });
    expect(isCloudPushHeld(entry!.occurredAt)).toBe(false);
    expect(heldAtDispatch[GRADE_LOG_APPENDED_EVENT]).toBe(false);
  });

  it("removeGradeEntry (undo) clears the hold", async () => {
    const entry = await appendGradeEntry(
      { date: "2026-05-09", grade: 4, cardType: "name" },
      { holdCloudPush: true },
    );
    await removeGradeEntry(entry!.occurredAt);
    expect(isCloudPushHeld(entry!.occurredAt)).toBe(false);
    expect(await loadGradeLog()).toHaveLength(0);
  });

  it("releaseCloudPushHold (commit) clears the hold, is idempotent, and keeps the entry", async () => {
    const entry = await appendGradeEntry(
      { date: "2026-05-09", grade: 4, cardType: "name" },
      { holdCloudPush: true },
    );
    releaseCloudPushHold(entry!.occurredAt);
    releaseCloudPushHold(entry!.occurredAt);
    expect(isCloudPushHeld(entry!.occurredAt)).toBe(false);
    expect(await loadGradeLog()).toHaveLength(1);
  });
});

describe("in-memory grade log cache", () => {
  let storageListeners: Array<(e: StorageEvent) => void>;

  beforeEach(async () => {
    await resetIdb();
    storageListeners = [];
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: () => true,
      addEventListener: (type: string, fn: (e: StorageEvent) => void) => {
        if (type === "storage") storageListeners.push(fn);
      },
    });
    vi.stubGlobal("CustomEvent", class extends Event {
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        super(type);
        this.detail = init?.detail;
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("serves repeated loadGradeLog calls from memory and invalidates on cross-tab storage events", async () => {
    const dbMod = await import("@/lib/idb/db");
    const getSpy = vi.spyOn(dbMod, "idbGet");

    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name" });
    getSpy.mockClear();

    // Multiple reads hit the in-memory cache (0 IDB reads).
    const first = await loadGradeLog();
    const second = await loadGradeLog();
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(getSpy).not.toHaveBeenCalled();

    // Mutating returned array does not corrupt the cache.
    first.push({ date: "2026-05-09", grade: 1, cardType: "name", occurredAt: 999 });
    expect(await loadGradeLog()).toHaveLength(1);

    // Cross-tab storage event invalidates cache and forces a fresh IDB read.
    for (const listener of storageListeners) {
      listener({ key: "poke-memory:grade-log:v1" } as StorageEvent);
    }
    const third = await loadGradeLog();
    expect(third).toHaveLength(1);
    expect(getSpy).toHaveBeenCalledTimes(1);
    getSpy.mockRestore();
  });

  it("never clobbers another tab's IDB write during appendGradeEntry even when read cache is stale and no storage event fired", async () => {
    // Tab A appends entry 1 and warms its in-memory read cache.
    const first = await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name", subjectKey: "1" });
    expect(await loadGradeLog()).toHaveLength(1);

    // Simulate Tab B writing entry 2 directly to IndexedDB (no storage event!).
    const { openAppDb, STORE_KV } = await import("@/lib/idb/db");
    const db = await openAppDb();
    const tabBEntry: GradeLogEntry = {
      date: "2026-05-09",
      grade: 5,
      cardType: "name",
      subjectKey: "25",
      occurredAt: (first?.occurredAt ?? 0) + 10,
    };
    await db.put(STORE_KV, JSON.stringify([first, tabBEntry]), "poke-memory:grade-log:v1");

    // Tab A appends entry 3 without ever seeing a storage event.
    // Atomic readwrite IDB transaction must read fresh IDB state and keep Tab B's entry.
    await appendGradeEntry({ date: "2026-05-09", grade: 2, cardType: "name", subjectKey: "7" });

    const finalLog = await loadGradeLog();
    expect(finalLog).toHaveLength(3);
    expect(finalLog.map((e) => e.subjectKey)).toEqual(["1", "25", "7"]);
  });

  it("serialises concurrent same-tab appendGradeEntry calls without dropping entries", async () => {
    const [a, b, c] = await Promise.all([
      appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name", subjectKey: "1" }),
      appendGradeEntry({ date: "2026-05-09", grade: 5, cardType: "name", subjectKey: "4" }),
      appendGradeEntry({ date: "2026-05-09", grade: 2, cardType: "name", subjectKey: "7" }),
    ]);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(c).not.toBeNull();

    const finalLog = await loadGradeLog();
    expect(finalLog).toHaveLength(3);
    expect(finalLog.map((e) => e.subjectKey)).toEqual(["1", "4", "7"]);
  });

  it("preserves an overlapping in-flight appendGradeEntry when mergeGradeLogAtomic adds a cloud-only entry", async () => {
    let clock = 1_750_000_000_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => {
      clock += 100;
      return clock;
    });
    try {
      // Seed initial entry and warm the in-memory read cache.
      const initial = await appendGradeEntry({
        date: "2026-05-09",
        grade: 4,
        cardType: "name",
        subjectKey: "1",
      });
      expect(await loadGradeLog()).toHaveLength(1);

      const cloudOnly: GradeLogEntry = {
        date: "2026-05-08",
        grade: 5,
        cardType: "name",
        subjectKey: "150",
        occurredAt: (initial?.occurredAt ?? 1000) - 5000,
      };

      // Start a local append AND a cloud merge concurrently while the cache still
      // holds only [initial]. The merge must read fresh IDB contents inside the
      // serialised readwrite transaction so neither entry is lost.
      const [appended, mergeResult] = await Promise.all([
        appendGradeEntry({
          date: "2026-05-09",
          grade: 2,
          cardType: "name",
          subjectKey: "25",
        }),
        mergeGradeLogAtomic((current) => mergeGradeLog(current, [cloudOnly])),
      ]);

      expect(appended).not.toBeNull();
      expect(mergeResult).not.toBeNull();
      expect(mergeResult?.changed).toBe(true);
      // The merge transaction saw the just-committed local append as part of its
      // fresh pre-merge snapshot (not the stale pre-append cache).
      expect(mergeResult?.localLog.map((e) => e.subjectKey)).toEqual(["1", "25"]);

      const finalLog = await loadGradeLog();
      expect(finalLog.map((e) => e.subjectKey)).toEqual(["150", "1", "25"]);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("preserves a cross-tab IDB write when mergeGradeLogAtomic runs with a stale read cache", async () => {
    const first = await appendGradeEntry({
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "1",
    });
    expect(await loadGradeLog()).toHaveLength(1);

    // Tab B writes directly to IDB with no storage or BroadcastChannel event.
    const { openAppDb, STORE_KV } = await import("@/lib/idb/db");
    const db = await openAppDb();
    const tabBEntry: GradeLogEntry = {
      date: "2026-05-09",
      grade: 5,
      cardType: "name",
      subjectKey: "25",
      occurredAt: (first?.occurredAt ?? 0) + 10,
    };
    await db.put(STORE_KV, JSON.stringify([first, tabBEntry]), "poke-memory:grade-log:v1");

    const cloudOnly: GradeLogEntry = {
      date: "2026-05-08",
      grade: 2,
      cardType: "name",
      subjectKey: "7",
      occurredAt: (first?.occurredAt ?? 1000) - 2000,
    };

    const result = await mergeGradeLogAtomic((current) => mergeGradeLog(current, [cloudOnly]));
    expect(result?.changed).toBe(true);
    expect(result?.localLog.map((e) => e.subjectKey)).toEqual(["1", "25"]);

    const finalLog = await loadGradeLog();
    expect(finalLog.map((e) => e.subjectKey)).toEqual(["7", "1", "25"]);
  });

  it("does not emit GRADE_LOG_CHANGED_EVENT when mergeGradeLogAtomic adds no new entries", async () => {
    const dispatched: string[] = [];
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      dispatchEvent: (e: Event) => {
        dispatched.push(e.type);
        return true;
      },
      addEventListener: () => {},
    });

    const existing = await appendGradeEntry({
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "1",
    });
    dispatched.length = 0;

    const result = await mergeGradeLogAtomic((current) =>
      mergeGradeLog(current, existing ? [existing] : []),
    );
    expect(result?.changed).toBe(false);
    expect(dispatched).not.toContain(GRADE_LOG_CHANGED_EVENT);
  });
});

describe("IndexedDB write failure fallback and reload recovery (#2336)", () => {
  const KEY = "poke-memory:grade-log:v1";
  let lsStore: Map<string, string>;
  let dispatched: string[];
  let failLsSetItem: boolean;

  function installWindowStub() {
    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: {
        getItem: (k: string) => lsStore.get(k) ?? null,
        setItem: (k: string, v: string) => {
          if (failLsSetItem) {
            throw new DOMException("Quota exceeded", "QuotaExceededError");
          }
          lsStore.set(k, v);
        },
        removeItem: (k: string) => {
          lsStore.delete(k);
        },
      },
      dispatchEvent: (e: Event) => {
        dispatched.push(e.type);
        return true;
      },
      addEventListener: () => {},
    });
    vi.stubGlobal("CustomEvent", class extends Event {
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        super(type);
        this.detail = init?.detail;
      }
    });
  }

  beforeEach(async () => {
    await resetIdb();
    invalidateGradeLogCache();
    lsStore = new Map();
    dispatched = [];
    failLsSetItem = false;
    installWindowStub();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("keeps both the prior IDB entry and the new grade on the same page and after reload when IDBObjectStore.put fails", async () => {
    let clock = 1_750_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => {
      clock += 100;
      return clock;
    });

    const first = await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name", subjectKey: "1" });
    expect(first).not.toBeNull();
    expect(lsStore.get(KEY)).toBeUndefined();

    // Force a single IDB write failure on the second append (exact #2336 scenario).
    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });

    const second = await appendGradeEntry({ date: "2026-05-09", grade: 2, cardType: "name", subjectKey: "25" });
    putSpy.mockRestore();

    expect(second).not.toBeNull();
    expect(isIdbAvailable(KEY)).toBe(false);
    expect(lsStore.get(KEY)).toBeDefined();

    // Same page must see BOTH prior IDB history and the newly appended entry.
    const samePage = await loadGradeLog();
    expect(samePage.map((e) => e.subjectKey)).toEqual(["1", "25"]);

    // Simulate page reload: IDB comes back on and in-memory read cache resets.
    await __resetForTests();
    invalidateGradeLogCache();
    expect(isIdbAvailable(KEY)).toBe(true);

    // After reload, both entries must still be present.
    const afterReload = await loadGradeLog();
    expect(afterReload.map((e) => e.subjectKey)).toEqual(["1", "25"]);

    // Next IDB write reconciles the fallback copy into IDB and clears localStorage.
    const third = await appendGradeEntry({ date: "2026-05-09", grade: 5, cardType: "name", subjectKey: "7" });
    expect(third).not.toBeNull();
    expect(lsStore.get(KEY)).toBeUndefined();

    await __resetForTests();
    invalidateGradeLogCache();
    const afterHeal = await loadGradeLog();
    expect(afterHeal.map((e) => e.subjectKey)).toEqual(["1", "25", "7"]);
  });

  it("tells the caller (returns null and emits no events) when both IDB and localStorage writes fail", async () => {
    await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name", subjectKey: "1" });
    dispatched = [];
    failLsSetItem = true;

    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });

    const failed = await appendGradeEntry({ date: "2026-05-09", grade: 1, cardType: "name", subjectKey: "4" });
    putSpy.mockRestore();

    expect(failed).toBeNull();
    expect(dispatched).not.toContain(GRADE_LOG_APPENDED_EVENT);
    expect(dispatched).not.toContain(GRADE_LOG_CHANGED_EVENT);
  });

  it("preserves prior IDB entries and does not resurrect an undone grade after reload when removeGradeEntry hits an IDB write failure", async () => {
    let clock = 1_750_000_010_000;
    vi.spyOn(Date, "now").mockImplementation(() => {
      clock += 100;
      return clock;
    });

    const first = await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name", subjectKey: "1" });
    const second = await appendGradeEntry({ date: "2026-05-09", grade: 2, cardType: "name", subjectKey: "25" });
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();

    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });

    await removeGradeEntry(second!.occurredAt);
    putSpy.mockRestore();

    invalidateGradeLogCache();
    const samePage = await loadGradeLog();
    expect(samePage.map((e) => e.subjectKey)).toEqual(["1"]);

    // Simulate reload: IDB comes back on with stale [1, 25], while localStorage
    // holds the failed-undo fallback. The undone grade ("25") MUST NOT return.
    await __resetForTests();
    invalidateGradeLogCache();
    const afterReload = await loadGradeLog();
    expect(afterReload.map((e) => e.subjectKey)).toEqual(["1"]);

    // Next IDB write heals IDB without "25" and clears the fallback copy.
    const third = await appendGradeEntry({ date: "2026-05-09", grade: 5, cardType: "name", subjectKey: "7" });
    expect(third).not.toBeNull();
    expect(lsStore.get(KEY)).toBeUndefined();

    await __resetForTests();
    invalidateGradeLogCache();
    const afterHeal = await loadGradeLog();
    expect(afterHeal.map((e) => e.subjectKey)).toEqual(["1", "7"]);
  });

  it("does not erase a concurrent second-tab localStorage fallback append made between snapshot and IDB commit", async () => {
    let clock = 1_750_000_015_000;
    vi.spyOn(Date, "now").mockImplementation(() => {
      clock += 100;
      return clock;
    });

    // Entry 1 is already committed to IDB.
    const first = await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name", subjectKey: "1" });
    expect(first).not.toBeNull();

    // Entry 2 sits in localStorage fallback from an earlier fallback write.
    const priorFallbackEntry: GradeLogEntry = {
      date: "2026-05-09",
      grade: 2,
      cardType: "name",
      subjectKey: "25",
      occurredAt: clock + 50,
    };
    lsStore.set(KEY, JSON.stringify([priorFallbackEntry]));

    // Entry 3 will be appended to localStorage by a second tab AFTER Tab 1 reads
    // its snapshot inside the IDB transaction but BEFORE Tab 1 commits and checks
    // whether to clear localStorage.
    const secondTabEntry: GradeLogEntry = {
      date: "2026-05-09",
      grade: 5,
      cardType: "name",
      subjectKey: "150",
      occurredAt: clock + 250,
    };

    const origPut = IDBObjectStore.prototype.put;
    const putSpy = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementationOnce(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
        // Simulate Tab 2 appending to localStorage fallback before Tab 1 commits.
        lsStore.set(KEY, JSON.stringify([priorFallbackEntry, secondTabEntry]));
        return origPut.apply(this, args);
      });

    const tab1Entry = await appendGradeEntry({ date: "2026-05-09", grade: 4, cardType: "name", subjectKey: "7" });
    putSpy.mockRestore();
    expect(tab1Entry).not.toBeNull();

    // Tab 1 must NOT have wiped the newer localStorage fallback written by Tab 2.
    expect(lsStore.get(KEY)).toBeDefined();

    // Both same-page read and post-reload read must include Tab 2's concurrent entry.
    const samePage = await loadGradeLog();
    expect(samePage.map((e) => e.subjectKey)).toEqual(["1", "25", "7", "150"]);

    await __resetForTests();
    invalidateGradeLogCache();
    const afterReload = await loadGradeLog();
    expect(afterReload.map((e) => e.subjectKey)).toEqual(["1", "25", "7", "150"]);
  });

  it("preserves both tab A's committed append and tab B's concurrent append to an authoritative fallback across reload (#2336)", async () => {
    let clock = 1_750_000_018_000;
    vi.spyOn(Date, "now").mockImplementation(() => {
      clock += 100;
      return clock;
    });

    const e1: GradeLogEntry = {
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "1",
      occurredAt: 1_750_000_017_000,
    };
    const e2Stale: GradeLogEntry = {
      date: "2026-05-09",
      grade: 2,
      cardType: "name",
      subjectKey: "25",
      occurredAt: 1_750_000_017_100,
    };

    // IDB starts with [e1, e2Stale], then a shrinking saveGradeLog([e1]) fails
    // IDB and leaves an authoritative fallback in localStorage.
    await saveGradeLog([e1, e2Stale]);
    const failSaveSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });
    await saveGradeLog([e1]);
    failSaveSpy.mockRestore();

    // Reload Tab A so IDB is healthy again while localStorage holds the
    // authoritative fallback { entries: [e1], authoritative: true }.
    await __resetForTests();
    invalidateGradeLogCache();
    const authFallbackRaw = lsStore.get(KEY);
    expect(authFallbackRaw).toBeDefined();
    const authFallbackParsed = JSON.parse(authFallbackRaw!) as {
      v: number;
      entries: GradeLogEntry[];
      tombstones: number[];
      authoritative: boolean;
      replacementId?: string;
    };
    expect(authFallbackParsed.authoritative).toBe(true);

    // Tab B (running in fallback mode) appends e4 to that authoritative fallback
    // WHILE Tab A's appendGradeEntry(e3) IDB commit is in flight.
    const tabBEntry: GradeLogEntry = {
      date: "2026-05-09",
      grade: 5,
      cardType: "name",
      subjectKey: "150",
      occurredAt: clock + 50,
    };

    const origPut = IDBObjectStore.prototype.put;
    const putSpy = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementationOnce(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
        // Simulate Tab B appending to the authoritative fallback mid-commit.
        lsStore.set(
          KEY,
          JSON.stringify({
            ...authFallbackParsed,
            entries: [...authFallbackParsed.entries, tabBEntry],
          }),
        );
        return origPut.apply(this, args);
      });

    const tabAEntry = await appendGradeEntry({
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "7",
    });
    putSpy.mockRestore();
    expect(tabAEntry).not.toBeNull();

    // Same-page read MUST preserve e1, Tab A's committed append ("7"), and
    // Tab B's concurrent fallback append ("150"), while keeping stale "25" gone.
    const samePage = await loadGradeLog();
    expect(samePage.map((e) => e.subjectKey)).toEqual(["1", "150", "7"]);

    // Reload MUST NOT replace IDB with Tab B's authoritative fallback and lose "7".
    await __resetForTests();
    invalidateGradeLogCache();
    const afterReload = await loadGradeLog();
    expect(afterReload.map((e) => e.subjectKey)).toEqual(["1", "150", "7"]);

    // A subsequent IDB write after reload must also keep all three entries.
    const afterWrite = await appendGradeEntry({
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "4",
    });
    expect(afterWrite).not.toBeNull();
    await __resetForTests();
    invalidateGradeLogCache();
    const finalLog = await loadGradeLog();
    expect(finalLog.map((e) => e.subjectKey)).toEqual(["1", "150", "7", "4"]);
  });

  it("downgrades to a merged non-authoritative fallback if the follow-up IDB reconcile fails after a concurrent authoritative append (#2336)", async () => {
    let clock = 1_750_000_019_000;
    vi.spyOn(Date, "now").mockImplementation(() => {
      clock += 100;
      return clock;
    });

    const e1: GradeLogEntry = {
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "1",
      occurredAt: 1_750_000_018_000,
    };
    const e2Stale: GradeLogEntry = {
      date: "2026-05-09",
      grade: 2,
      cardType: "name",
      subjectKey: "25",
      occurredAt: 1_750_000_018_100,
    };

    await saveGradeLog([e1, e2Stale]);
    const failSaveSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });
    await saveGradeLog([e1]);
    failSaveSpy.mockRestore();

    await __resetForTests();
    invalidateGradeLogCache();
    const authFallbackParsed = JSON.parse(lsStore.get(KEY)!) as {
      v: number;
      entries: GradeLogEntry[];
      tombstones: number[];
      authoritative: boolean;
      replacementId?: string;
    };

    const tabBEntry: GradeLogEntry = {
      date: "2026-05-09",
      grade: 5,
      cardType: "name",
      subjectKey: "150",
      occurredAt: clock + 50,
    };

    const origPut = IDBObjectStore.prototype.put;
    const putSpy = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementationOnce(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
        // Tab B appends to authoritative fallback while Tab A's first commit is in flight.
        lsStore.set(
          KEY,
          JSON.stringify({
            ...authFallbackParsed,
            entries: [...authFallbackParsed.entries, tabBEntry],
          }),
        );
        return origPut.apply(this, args);
      })
      .mockImplementationOnce(() => {
        // Follow-up reconcile IDB write fails.
        throw new DOMException("Simulated follow-up IDB failure", "UnknownError");
      });

    const tabAEntry = await appendGradeEntry({
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "7",
    });
    putSpy.mockRestore();
    expect(tabAEntry).not.toBeNull();

    // Even after the follow-up IDB write failed, reload must preserve both "7" and "150".
    await __resetForTests();
    invalidateGradeLogCache();
    const afterReload = await loadGradeLog();
    expect(afterReload.map((e) => e.subjectKey)).toEqual(["1", "150", "7"]);
  });

  it("durably reconciles append and undo across reload even when concurrent authoritative writes exhaust all three retries (#2336)", async () => {
    let clock = 1_750_000_021_000;
    vi.spyOn(Date, "now").mockImplementation(() => {
      clock += 100;
      return clock;
    });

    const e1: GradeLogEntry = {
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "1",
      occurredAt: 1_750_000_020_000,
    };
    const e2Stale: GradeLogEntry = {
      date: "2026-05-09",
      grade: 2,
      cardType: "name",
      subjectKey: "25",
      occurredAt: 1_750_000_020_100,
    };

    // Part A: appendGradeEntry with concurrent authoritative writes during initial commit + all 3 retries.
    await saveGradeLog([e1, e2Stale]);
    const failSaveSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });
    await saveGradeLog([e1]);
    failSaveSpy.mockRestore();

    await __resetForTests();
    invalidateGradeLogCache();
    const authBase = JSON.parse(lsStore.get(KEY)!) as {
      v: number;
      entries: GradeLogEntry[];
      tombstones: number[];
      authoritative: boolean;
      replacementId?: string;
    };

    const tabBSubjects = ["150", "151", "152", "153"];
    let putIdx = 0;
    const accumulatedTabB: GradeLogEntry[] = [...authBase.entries];
    const origPut = IDBObjectStore.prototype.put;
    const putSpy = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
        if (putIdx < tabBSubjects.length) {
          accumulatedTabB.push({
            date: "2026-05-09",
            grade: 5,
            cardType: "name",
            subjectKey: tabBSubjects[putIdx]!,
            occurredAt: 1_750_000_022_000 + putIdx * 10,
          });
          putIdx += 1;
          lsStore.set(KEY, JSON.stringify({ ...authBase, entries: [...accumulatedTabB] }));
        }
        return origPut.apply(this, args);
      });

    const tabAEntry = await appendGradeEntry({
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "7",
    });
    putSpy.mockRestore();
    expect(tabAEntry).not.toBeNull();
    expect(putIdx).toBe(4);

    await __resetForTests();
    invalidateGradeLogCache();
    const afterAppendReload = await loadGradeLog();
    expect(afterAppendReload.map((e) => e.subjectKey)).toEqual(["1", "7", "150", "151", "152", "153"]);

    // Part B: removeGradeEntry (undo) with concurrent authoritative writes exhausting all 3 retries.
    await resetIdb();
    invalidateGradeLogCache();
    lsStore.clear();
    await saveGradeLog([e1, e2Stale]);
    const failSaveSpy2 = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });
    await saveGradeLog([e1]);
    failSaveSpy2.mockRestore();

    await __resetForTests();
    invalidateGradeLogCache();
    const authBaseUndo = JSON.parse(lsStore.get(KEY)!) as typeof authBase;
    let undoPutIdx = 0;
    const accumulatedUndoTabB: GradeLogEntry[] = [...authBaseUndo.entries];
    const undoPutSpy = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
        if (undoPutIdx < tabBSubjects.length) {
          accumulatedUndoTabB.push({
            date: "2026-05-09",
            grade: 5,
            cardType: "name",
            subjectKey: tabBSubjects[undoPutIdx]!,
            occurredAt: 1_750_000_023_000 + undoPutIdx * 10,
          });
          undoPutIdx += 1;
          lsStore.set(KEY, JSON.stringify({ ...authBaseUndo, entries: [...accumulatedUndoTabB] }));
        }
        return origPut.apply(this, args);
      });

    await removeGradeEntry(e1.occurredAt);
    undoPutSpy.mockRestore();
    expect(undoPutIdx).toBe(4);

    await __resetForTests();
    invalidateGradeLogCache();
    const afterUndoReload = await loadGradeLog();
    expect(afterUndoReload.map((e) => e.subjectKey)).toEqual(["150", "151", "152", "153"]);
  });

  it("preserves Tab A undo when Tab B appends to an ordinary non-authoritative fallback during put (#2336)", async () => {
    const e1: GradeLogEntry = {
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "1",
      occurredAt: 1_750_000_023_700,
    };
    const e150: GradeLogEntry = {
      date: "2026-05-09",
      grade: 5,
      cardType: "name",
      subjectKey: "150",
      occurredAt: 1_750_000_023_800,
    };

    // Seed IDB with [1] and an ordinary (plain JSON array, non-authoritative)
    // localStorage fallback [1].
    await saveGradeLog([e1]);
    lsStore.set(KEY, JSON.stringify([e1]));
    invalidateGradeLogCache();

    const origPut = IDBObjectStore.prototype.put;
    const putSpy = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementationOnce(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
        // Tab B appends 150 onto the ordinary fallback [1] while Tab A's undo put is in flight.
        lsStore.set(KEY, JSON.stringify([e1, e150]));
        return origPut.apply(this, args);
      });

    await removeGradeEntry(e1.occurredAt);
    putSpy.mockRestore();

    // Reload MUST preserve Tab A's deletion of 1 and Tab B's append of 150 -> [150].
    await __resetForTests();
    invalidateGradeLogCache();
    const afterReload = await loadGradeLog();
    expect(afterReload.map((e) => e.subjectKey)).toEqual(["150"]);

    // Also verify retry exhaustion on ordinary fallback: Tab B keeps appending
    // onto [1] across all 4 puts so the post-loop fallback save must record the
    // tombstone and strip 1.
    await resetIdb();
    invalidateGradeLogCache();
    lsStore.clear();
    await saveGradeLog([e1]);
    lsStore.set(KEY, JSON.stringify([e1]));
    invalidateGradeLogCache();

    const extraSubjects = ["150", "151", "152", "153"];
    let idx = 0;
    const ordinaryEntries: GradeLogEntry[] = [e1];
    const exhaustSpy = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
        if (idx < extraSubjects.length) {
          ordinaryEntries.push({
            date: "2026-05-09",
            grade: 5,
            cardType: "name",
            subjectKey: extraSubjects[idx]!,
            occurredAt: 1_750_000_023_900 + idx * 10,
          });
          idx += 1;
          lsStore.set(KEY, JSON.stringify([...ordinaryEntries]));
        }
        return origPut.apply(this, args);
      });

    await removeGradeEntry(e1.occurredAt);
    exhaustSpy.mockRestore();
    expect(idx).toBe(4);

    await __resetForTests();
    invalidateGradeLogCache();
    const afterExhaustReload = await loadGradeLog();
    expect(afterExhaustReload.map((e) => e.subjectKey)).toEqual(["150", "151", "152", "153"]);
  });

  it("preserves mid-failure appends and tombstones and returns explicit failure when fallback save fails (#2336)", async () => {
    let clock = 1_750_000_024_000;
    vi.spyOn(Date, "now").mockImplementation(() => {
      clock += 100;
      return clock;
    });

    const e1: GradeLogEntry = {
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "1",
      occurredAt: 1_750_000_023_500,
    };
    const e2Stale: GradeLogEntry = {
      date: "2026-05-09",
      grade: 2,
      cardType: "name",
      subjectKey: "25",
      occurredAt: 1_750_000_023_600,
    };

    await saveGradeLog([e1, e2Stale]);
    const failSaveSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });
    await saveGradeLog([e1]);
    failSaveSpy.mockRestore();

    await __resetForTests();
    invalidateGradeLogCache();
    const authBase = JSON.parse(lsStore.get(KEY)!) as {
      v: number;
      entries: GradeLogEntry[];
      tombstones: number[];
      authoritative: boolean;
      replacementId?: string;
    };

    const tabBFirst: GradeLogEntry = {
      date: "2026-05-09",
      grade: 5,
      cardType: "name",
      subjectKey: "150",
      occurredAt: clock + 50,
    };
    const tabBMidFailure: GradeLogEntry = {
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "151",
      occurredAt: clock + 150,
    };

    const origPut = IDBObjectStore.prototype.put;
    const putSpy = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementationOnce(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
        // Initial commit: Tab B appends "150" to authoritative fallback.
        lsStore.set(
          KEY,
          JSON.stringify({ ...authBase, entries: [...authBase.entries, tabBFirst] }),
        );
        return origPut.apply(this, args);
      })
      .mockImplementationOnce(() => {
        // Mid-failure: before throwing, Tab B removes "150" (tombstone) and appends "151".
        lsStore.set(
          KEY,
          JSON.stringify({
            ...authBase,
            entries: [...authBase.entries, tabBMidFailure],
            tombstones: [tabBFirst.occurredAt],
          }),
        );
        throw new DOMException("Simulated follow-up IDB failure", "UnknownError");
      });

    const tabAEntry = await appendGradeEntry({
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "7",
    });
    putSpy.mockRestore();
    expect(tabAEntry).not.toBeNull();

    // Reload MUST keep e1, Tab A's "7", and Tab B's mid-failure "151", while
    // honouring Tab B's mid-failure tombstone so "150" stays deleted.
    await __resetForTests();
    invalidateGradeLogCache();
    const afterReload = await loadGradeLog();
    expect(afterReload.map((e) => e.subjectKey)).toEqual(["1", "7", "151"]);

    // Now test explicit failure when follow-up IDB fails AND localStorage fallback save fails.
    await resetIdb();
    invalidateGradeLogCache();
    lsStore.clear();
    dispatched = [];
    await saveGradeLog([e1, e2Stale]);
    const failSaveSpy2 = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });
    await saveGradeLog([e1]);
    failSaveSpy2.mockRestore();

    await __resetForTests();
    invalidateGradeLogCache();
    dispatched = [];
    const authBase2 = JSON.parse(lsStore.get(KEY)!) as typeof authBase;
    const putSpy2 = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementationOnce(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
        lsStore.set(
          KEY,
          JSON.stringify({ ...authBase2, entries: [...authBase2.entries, tabBFirst] }),
        );
        return origPut.apply(this, args);
      })
      .mockImplementationOnce(() => {
        failLsSetItem = true;
        throw new DOMException("Simulated follow-up IDB failure", "UnknownError");
      });

    const failed = await appendGradeEntry({
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "7",
    });
    putSpy2.mockRestore();

    expect(failed).toBeNull();
    expect(dispatched).not.toContain(GRADE_LOG_APPENDED_EVENT);
    expect(dispatched).not.toContain(GRADE_LOG_CHANGED_EVENT);
  });

  it("does not resurrect removed entries after reload when a shrinking saveGradeLog hits an IDB write failure", async () => {
    const first: GradeLogEntry = {
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "1",
      occurredAt: 1_750_000_025_000,
    };
    const second: GradeLogEntry = {
      date: "2026-05-09",
      grade: 2,
      cardType: "name",
      subjectKey: "25",
      occurredAt: 1_750_000_025_100,
    };

    await saveGradeLog([first, second]);

    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });
    await saveGradeLog([first]);
    putSpy.mockRestore();

    await __resetForTests();
    invalidateGradeLogCache();
    const afterReload = await loadGradeLog();
    expect(afterReload.map((e) => e.subjectKey)).toEqual(["1"]);
  });

  it("falls back to localStorage on saveGradeLog when idbSet fails silently, and survives reload", async () => {
    const initial: GradeLogEntry = {
      date: "2026-05-09",
      grade: 4,
      cardType: "name",
      subjectKey: "1",
      occurredAt: 1_750_000_020_000,
    };
    const added: GradeLogEntry = {
      date: "2026-05-09",
      grade: 5,
      cardType: "name",
      subjectKey: "150",
      occurredAt: 1_750_000_020_100,
    };

    await saveGradeLog([initial]);
    expect(lsStore.get(KEY)).toBeUndefined();

    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });

    await saveGradeLog([initial, added]);
    putSpy.mockRestore();

    expect(isIdbAvailable(KEY)).toBe(false);
    expect(lsStore.get(KEY)).toBeDefined();

    invalidateGradeLogCache();
    expect((await loadGradeLog()).map((e) => e.subjectKey)).toEqual(["1", "150"]);

    // Survives reload when IDB is back on.
    await __resetForTests();
    invalidateGradeLogCache();
    expect((await loadGradeLog()).map((e) => e.subjectKey)).toEqual(["1", "150"]);

    // Subsequent successful IDB saveGradeLog clears the localStorage fallback copy.
    await saveGradeLog([initial, added]);
    expect(lsStore.get(KEY)).toBeUndefined();
  });

  it("does not emit GRADE_LOG_CHANGED_EVENT when saveGradeLog fails in both IDB and localStorage", async () => {
    failLsSetItem = true;
    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("Simulated IDB put failure", "UnknownError");
    });

    await saveGradeLog([
      { date: "2026-05-09", grade: 4, cardType: "name", subjectKey: "1", occurredAt: 1_750_000_030_000 },
    ]);
    putSpy.mockRestore();

    expect(dispatched).not.toContain(GRADE_LOG_CHANGED_EVENT);
  });
});
