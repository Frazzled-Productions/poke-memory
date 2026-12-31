/**
 * Red-before-green regression tests and deterministic seeded invariant tests
 * for #2479:
 *   1. A partly restored archive is retried on the next load and never
 *      overwritten when the account switches out again.
 *   2. An unconfirmed pending-grade queue (e.g. after a refused pagehide
 *      beacon) is reconciled against cloud rows on pullAndMerge: confirmed
 *      cards are pruned with zero pushes, and unconfirmed cards are retried.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { guardAccountSwitch } from "@/lib/sync/guardAccountSwitch";
import {
  archiveUserData,
  restoreUserData,
  retryPendingArchiveRestore,
} from "@/lib/storage/userArchive";
import {
  extractAheadArchivedCards,
  isArchiveBlob,
  isCardFurtherOn,
  mergeArchiveBlobs,
  mergeArchiveValue,
  mergePendingQueueCards,
  selectUnsentPendingCards,
  type ArchiveBlob,
} from "@/lib/storage/archiveMerge";
import {
  clearPendingQueueIdbMirror,
  loadPendingQueue,
  savePendingQueue,
  saveSyncStatus,
  loadSyncStatus,
} from "@/lib/sync/persistence";
import { pullAndMerge } from "@/lib/sync/pullAndMerge";
import { saveSession, loadSession } from "@/lib/review/persistence";
import { DEFAULT_LIMITS, type NameReviewCard } from "@/lib/review/session";
import { initialReviewState } from "@/lib/srs/scheduler";
import { __resetForTests, idbGet } from "@/lib/idb/db";
import {
  KEY_GRADE_LOG,
  KEY_PENDING_GRADE_QUEUE,
  KEY_REVIEW_SESSION,
  KEY_SETTINGS,
  KEY_STREAK,
  KEY_SYNC_STATUS,
  userArchiveKey,
} from "@/lib/storage/keys";
import type { DataClient } from "@/lib/db/client";
import { isFurtherOn, toCloudRows, type CloudRow } from "@/lib/sync/cloud";
import { cardPushKey } from "@/lib/sync/heldGrade";
import type { GradeLogEntry } from "@/lib/gradelog/persistence";

const { mockCloudRows, mockPushedCards, mockPushResult } = vi.hoisted(() => ({
  mockCloudRows: { current: [] as CloudRow[] },
  mockPushedCards: { current: [] as unknown[] },
  mockPushResult: { current: "ok" as "ok" | "failed" | "rejected" | "throw" },
}));

vi.mock("@/lib/sync/cloud", async (original) => {
  const actual = await original<typeof import("@/lib/sync/cloud")>();
  return {
    ...actual,
    pullSession: vi.fn(async () => mockCloudRows.current),
    pushSingleCard: vi.fn(async (_client: unknown, _uid: unknown, card: unknown) => {
      mockPushedCards.current.push(card);
      if (mockPushResult.current === "throw") throw new Error("network boom");
      return mockPushResult.current;
    }),
  };
});
vi.mock("@/lib/sync/settings", async (original) => ({
  ...(await original<typeof import("@/lib/sync/settings")>()),
  pullUserSettingsRow: vi.fn(async () => null),
}));
vi.mock("@/lib/sync/streak", async (original) => ({
  ...(await original<typeof import("@/lib/sync/streak")>()),
  pullStreak: vi.fn(async () => null),
}));
vi.mock("@/lib/sync/gradeLog", async (original) => ({
  ...(await original<typeof import("@/lib/sync/gradeLog")>()),
  pullGradeLog: vi.fn(async () => null),
}));
vi.mock("@/lib/sync/pushSubscriptions", async (original) => ({
  ...(await original<typeof import("@/lib/sync/pushSubscriptions")>()),
  pullPushSubscriptionCount: vi.fn(async () => null),
}));
vi.mock("@/lib/pokemon/seed-async", () => ({
  loadSeed: vi.fn(async () => ({ seedPokemon: [], seedEvolutionCards: [] })),
  getSeedIfLoaded: vi.fn(() => null),
}));

const NOW = new Date("2026-05-11T12:00:00Z");
const USER_A = "user-a";
const USER_B = "user-b";

function makeCard(
  id: number,
  reps: number,
  lastReview: string | null = "2026-05-10",
  opts: { lapses?: number; locale?: "en" | "ja"; scheduledDays?: number; firstSeen?: string | null } = {},
): NameReviewCard {
  const base = initialReviewState(NOW);
  const reviewed = lastReview !== null;
  return {
    id,
    speciesId: id,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: `Pokemon-${id}`,
    cardType: "name",
    subjectKey: String(id),
    locale: opts.locale ?? "en",
    name: `pokemon-${id}`,
    spriteUrl: `/sprites/pokemon/${id}.png`,
    types: ["grass"],
    stats: { hp: 45, attack: 49, defense: 49, specialAttack: 65, specialDefense: 65, speed: 45 },
    flavorText: "Test",
    flavorTexts: [],
    evolutionChain: [],
    height: 7,
    weight: 69,
    baseExperience: 64,
    genus: "Seed Pokémon",
    generation: "generation-i",
    captureRate: 45,
    baseHappiness: 50,
    growthRate: "medium-slow",
    habitat: "grassland",
    genderRate: 1,
    isLegendary: false,
    isMythical: false,
    cryUrl: null,
    state: {
      ...base,
      reps,
      lapses: opts.lapses ?? 0,
      stability: reviewed ? 5 : 0,
      difficulty: reviewed ? 5 : 0,
      scheduledDays: opts.scheduledDays ?? (reviewed ? 5 : 0),
      fsrsState: reviewed ? "review" : "new",
      firstSeen: opts.firstSeen !== undefined ? opts.firstSeen : (reviewed ? "2026-05-01" : null),
      lastReview,
    },
  };
}

function makeCloudRow(
  id: number,
  reps: number,
  lastReview = "2026-05-10",
  opts: { lapses?: number; locale?: "en" | "ja"; scheduledDays?: number } = {},
): CloudRow {
  return {
    card_type: "name",
    subject_key: String(id),
    locale: opts.locale ?? "en",
    stability: 5,
    difficulty: 5,
    elapsed_days: 0,
    scheduled_days: opts.scheduledDays ?? 5,
    reps,
    lapses: opts.lapses ?? 0,
    fsrs_state: "review",
    due_date: "2026-05-15",
    last_review: lastReview,
    first_seen: "2026-05-01",
    hidden_since: null,
    seen_in_pasture: false,
    updated_at: "2026-05-10T12:00:00.000Z",
  } as unknown as CloudRow;
}

async function resetIdb() {
  await __resetForTests();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase("poke-memory");
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

function makeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    quotaFailKeys: new Set<string>(),
    getItem(k: string) { return map.get(k) ?? null; },
    setItem(k: string, v: string) {
      if (this.quotaFailKeys.has(k)) throw new DOMException("full", "QuotaExceededError");
      map.set(k, v);
    },
    removeItem(k: string) { map.delete(k); },
    get length() { return map.size; },
    key(i: number) { return Array.from(map.keys())[i] ?? null; },
    clear() { map.clear(); },
  };
}

describe("issue #2479 - partly restored archive and refused beacon retry", () => {
  let ls: ReturnType<typeof makeStorage>;

  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await resetIdb();
    ls = makeStorage();
    mockCloudRows.current = [];
    mockPushedCards.current = [];
    mockPushResult.current = "ok";

    vi.stubGlobal("window", {
      indexedDB: globalThis.indexedDB,
      localStorage: ls,
      dispatchEvent: () => true,
    });
    vi.stubGlobal("localStorage", ls);
    vi.stubGlobal("StorageEvent", class extends Event {
      key: string | null = null;
      storageArea: unknown = null;
      newValue: string | null = null;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("Part 1A: retries a partly restored archive on the next load for the same user and drops it once complete", async () => {
    const unsentCard = makeCard(1, 5);
    ls.setItem(KEY_SYNC_STATUS, JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_B }));
    ls.setItem(
      userArchiveKey(USER_A),
      JSON.stringify({
        v: 1,
        ls: {
          [KEY_SYNC_STATUS]: JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_A }),
          [KEY_SETTINGS]: JSON.stringify({ maxNewPerDay: 15 }),
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([unsentCard]),
        },
        idb: {},
      }),
    );

    ls.quotaFailKeys.add(KEY_PENDING_GRADE_QUEUE);
    expect(await guardAccountSwitch(USER_A)).toBe(true);
    expect(loadPendingQueue()).toEqual([]);
    expect(ls.getItem(userArchiveKey(USER_A))).not.toBeNull();

    ls.quotaFailKeys.clear();
    expect(await guardAccountSwitch(USER_A)).toBe(true);

    expect(loadPendingQueue().map((c) => [c.id, c.state.reps])).toEqual([[1, 5]]);
    expect(ls.getItem(userArchiveKey(USER_A))).toBeNull();
  });

  it("Part 1B: switching out before retry preserves un-restored archived grades instead of overwriting them", async () => {
    const archivedUnsent = makeCard(1, 5);
    const newUnsent = makeCard(4, 2);

    ls.setItem(KEY_SYNC_STATUS, JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_B }));
    ls.setItem(
      userArchiveKey(USER_A),
      JSON.stringify({
        v: 1,
        ls: {
          [KEY_SYNC_STATUS]: JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_A }),
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([archivedUnsent]),
        },
        idb: {},
      }),
    );

    ls.quotaFailKeys.add(KEY_PENDING_GRADE_QUEUE);
    expect(await guardAccountSwitch(USER_A)).toBe(true);
    ls.quotaFailKeys.clear();

    savePendingQueue([newUnsent]);
    expect(await archiveUserData(USER_A)).toBe(true);

    const blob = JSON.parse(ls.getItem(userArchiveKey(USER_A))!) as ArchiveBlob;
    const mergedQueue = JSON.parse(blob.ls[KEY_PENDING_GRADE_QUEUE]) as NameReviewCard[];
    expect(mergedQueue.map((c) => [c.id, c.state.reps]).sort((a, b) => a[0] - b[0])).toEqual([
      [1, 5],
      [4, 2],
    ]);
  });

  it("Part 1C: restoreUserData returns false when writing IDB KEY_PENDING_GRADE_QUEUE fails", async () => {
    ls.setItem(
      userArchiveKey(USER_A),
      JSON.stringify({
        v: 1,
        ls: {},
        idb: {
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([makeCloudRow(1, 5)]),
        },
      }),
    );

    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    expect(await restoreUserData(USER_A)).toBe(false);
  });

  it("Part 1D: retrying a leftover archive never clobbers newer cards graded since the partial restore", async () => {
    const olderCard1 = makeCard(1, 2, "2026-05-09");
    const unsentCard7 = makeCard(7, 4, "2026-05-09");
    const newerCard1 = makeCard(1, 6, "2026-05-11");

    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A });
    await saveSession({ cards: [newerCard1], limits: DEFAULT_LIMITS });

    ls.setItem(
      userArchiveKey(USER_A),
      JSON.stringify({
        v: 1,
        ls: {},
        idb: {
          [KEY_REVIEW_SESSION]: JSON.stringify({
            cards: [olderCard1, unsentCard7],
            limits: DEFAULT_LIMITS,
          }),
        },
      }),
    );

    expect(await guardAccountSwitch(USER_A)).toBe(true);

    const session = (await loadSession())!;
    const byId = new Map(session.cards.map((c) => [c.id, c.state.reps]));
    expect(byId.get(1)).toBe(6);
    expect(byId.get(7)).toBe(4);
    expect(loadPendingQueue().some((c) => c.id === 7 && c.state.reps === 4)).toBe(true);
    expect(ls.getItem(userArchiveKey(USER_A))).toBeNull();
  });

  it("Part 1E: retryPendingArchiveRestore shrinks to only still-failing keys, handles LS fallback, and retries again later", async () => {
    const unsentCard = makeCard(1, 5);
    const sessionCard = makeCard(2, 3);
    ls.setItem(
      userArchiveKey(USER_A),
      JSON.stringify({
        v: 1,
        ls: {
          [KEY_SETTINGS]: JSON.stringify({ maxNewPerDay: 20 }),
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([unsentCard]),
          [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [sessionCard], limits: DEFAULT_LIMITS }),
        },
        idb: {
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([makeCloudRow(1, 5)]),
          [KEY_GRADE_LOG]: JSON.stringify([{ date: "2026-05-10", occurredAt: 1778407200000, cardType: "name", subjectKey: "1", grade: 4 }]),
        },
      }),
    );

    // Fail LS pending queue and IDB puts; LS grade log fallback succeeds, LS settings succeeds.
    ls.quotaFailKeys.add(KEY_PENDING_GRADE_QUEUE);
    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    expect(await retryPendingArchiveRestore(USER_A)).toBe(false);
    expect(ls.getItem(KEY_SETTINGS)).toBe(JSON.stringify({ maxNewPerDay: 20 }));
    expect(ls.getItem(KEY_GRADE_LOG)).toContain("1778407200000");

    // Shrunk archive keeps only the keys that still failed.
    const shrunk = JSON.parse(ls.getItem(userArchiveKey(USER_A))!) as ArchiveBlob;
    expect(shrunk.ls[KEY_SETTINGS]).toBeUndefined();
    expect(shrunk.ls[KEY_PENDING_GRADE_QUEUE]).toBeDefined();
    expect(shrunk.idb[KEY_PENDING_GRADE_QUEUE]).toBeDefined();

    // Free up storage and retry -> completes and drops archive.
    ls.quotaFailKeys.clear();
    putSpy.mockRestore();
    expect(await retryPendingArchiveRestore(USER_A)).toBe(true);
    expect(ls.getItem(userArchiveKey(USER_A))).toBeNull();
    expect(loadPendingQueue().map((c) => c.id).sort((a, b) => a - b)).toEqual([1, 2]);
  });

  it("Part 1F: retryPendingArchiveRestore handles IDB+LS double failure, SSR guard, and dispatch/read errors safely", async () => {
    // Double failure on IDB session (both IDB put and LS fallback throw).
    ls.setItem(
      userArchiveKey(USER_A),
      JSON.stringify({
        v: 1,
        ls: {},
        idb: { [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [makeCard(3, 2)], limits: DEFAULT_LIMITS }) },
      }),
    );
    ls.quotaFailKeys.add(KEY_REVIEW_SESSION);
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(await retryPendingArchiveRestore(USER_A)).toBe(false);

    // Unexpected localStorage throw is non-fatal (when archiveRestorePending hints retry).
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    vi.stubGlobal("window", {
      localStorage: { getItem: () => { throw new Error("SecurityError"); } },
    });
    expect(await retryPendingArchiveRestore(USER_A)).toBe(true);

    // SSR guard returns true.
    vi.stubGlobal("window", undefined);
    expect(await retryPendingArchiveRestore(USER_A)).toBe(true);
  });

  it("Part 1G: retries and merges an IDB-stored leftover archive via the archiveRestorePending hint", async () => {
    const unsentCard = makeCard(9, 4);
    const idbBlob: ArchiveBlob = {
      v: 1,
      ls: { [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([unsentCard]) },
      idb: {},
    };
    const { idbSet } = await import("@/lib/idb/db");
    await idbSet(userArchiveKey(USER_A), JSON.stringify(idbBlob));
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });

    // Switching out before retry must merge the IDB leftover archive into the new archive.
    expect(await archiveUserData(USER_A)).toBe(true);
    const mergedBlob = JSON.parse(ls.getItem(userArchiveKey(USER_A))!) as ArchiveBlob;
    expect(JSON.parse(mergedBlob.ls[KEY_PENDING_GRADE_QUEUE])[0].id).toBe(9);

    // Now test retry when archive lives ONLY in IDB and clears archiveRestorePending on success.
    ls.removeItem(userArchiveKey(USER_A));
    await idbSet(userArchiveKey(USER_A), JSON.stringify(idbBlob));
    expect(await retryPendingArchiveRestore(USER_A)).toBe(true);
    expect(loadPendingQueue().map((c) => c.id)).toEqual([9]);
    expect(loadSyncStatus().archiveRestorePending).toBeUndefined();

    // When hint is stale (no archive in LS or IDB), retry clears the hint cleanly.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    expect(await retryPendingArchiveRestore(USER_A)).toBe(true);
    expect(loadSyncStatus().archiveRestorePending).toBeUndefined();
  });

  it("Part 2A: pullAndMerge retries unconfirmed queued cards when the cloud does not have them (refused beacon)", async () => {
    const gradedCard = makeCard(1, 5, "2026-05-10");
    await saveSession({ cards: [gradedCard], limits: DEFAULT_LIMITS });
    savePendingQueue([gradedCard]);
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, lastPushFailed: true, failedCardCount: 1 });

    mockCloudRows.current = [makeCloudRow(1, 4, "2026-05-09")];

    expect(await pullAndMerge({} as DataClient, USER_A)).toBe("ok");
    expect(mockPushedCards.current).toHaveLength(1);
    expect((mockPushedCards.current[0] as NameReviewCard).id).toBe(1);
    expect((mockPushedCards.current[0] as NameReviewCard).state.reps).toBe(5);
    expect(loadPendingQueue()).toEqual([]);
    expect(loadSyncStatus().lastPushFailed).toBe(false);
  });

  it("Part 2B: pullAndMerge prunes confirmed queued cards with zero pushes when the beacon succeeded", async () => {
    const gradedCard = makeCard(1, 5, "2026-05-10");
    await saveSession({ cards: [gradedCard], limits: DEFAULT_LIMITS });
    savePendingQueue([gradedCard]);
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, lastPushFailed: false });

    mockCloudRows.current = [makeCloudRow(1, 5, "2026-05-10")];

    expect(await pullAndMerge({} as DataClient, USER_A)).toBe("ok");
    expect(mockPushedCards.current).toHaveLength(0);
    expect(loadPendingQueue()).toEqual([]);
  });

  it("Part 2C: pullAndMerge keeps failed cards slimmed in queue, honours structuralSyncError, and respects superuserPaused", async () => {
    const card1 = makeCard(1, 5, "2026-05-10");
    const card2 = makeCard(2, 3, "2026-05-10");
    await saveSession({ cards: [card1, card2], limits: DEFAULT_LIMITS });

    // Superuser write-guard skips reconcile pushes completely.
    savePendingQueue([card1, card2]);
    mockCloudRows.current = [makeCloudRow(1, 5, "2026-05-10")];
    expect(await pullAndMerge({} as DataClient, USER_A, true)).toBe("ok");
    expect(mockPushedCards.current).toHaveLength(0);
    expect(loadPendingQueue()).toHaveLength(2);

    // Structural error slims confirmed card1 out but does not push card2.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, structuralSyncError: "42P10" });
    expect(await pullAndMerge({} as DataClient, USER_A, false)).toBe("ok");
    expect(mockPushedCards.current).toHaveLength(0);
    expect(loadPendingQueue().map((c) => c.id)).toEqual([2]);

    // Transient push failure keeps card2 in the queue for the next retry.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, structuralSyncError: null });
    mockPushResult.current = "failed";
    expect(await pullAndMerge({} as DataClient, USER_A, false)).toBe("ok");
    expect(mockPushedCards.current).toHaveLength(1);
    expect(loadPendingQueue().map((c) => c.id)).toEqual([2]);

    // Thrown push error also retains card2 in the queue without failing pullAndMerge.
    mockPushResult.current = "throw";
    expect(await pullAndMerge({} as DataClient, USER_A, false)).toBe("ok");
    expect(loadPendingQueue().map((c) => c.id)).toEqual([2]);
  });

  it("Part 2D: savePendingQueue({ mirrorIdb: false }) skips IDB and clearPendingQueueIdbMirror removes only the IDB mirror", async () => {
    const card = makeCard(1, 5);
    savePendingQueue([card], { mirrorIdb: false });
    expect(loadPendingQueue()).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 20));
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();

    // Full save writes IDB mirror; clearPendingQueueIdbMirror removes IDB but keeps localStorage.
    savePendingQueue([card]);
    await new Promise((r) => setTimeout(r, 20));
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).not.toBeNull();

    clearPendingQueueIdbMirror();
    await new Promise((r) => setTimeout(r, 20));
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();
    expect(loadPendingQueue()).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Pure core unit edge cases & deterministic seeded property/invariant tests
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("archiveMerge pure core - edge cases and 250-seed invariants", () => {
  const DATES = ["2026-05-08", "2026-05-09", "2026-05-10", "2026-05-11"] as const;

  it("validates ArchiveBlob shapes and handles malformed/legacy merge inputs gracefully", () => {
    expect(isArchiveBlob(null)).toBe(false);
    expect(isArchiveBlob({ v: 2, ls: {}, idb: {} })).toBe(false);
    expect(isArchiveBlob({ v: 1, ls: [], idb: {} })).toBe(false);
    expect(isArchiveBlob({ v: 1, ls: { a: 1 }, idb: {} })).toBe(false);
    expect(isArchiveBlob({ v: 1, ls: { a: "x" }, idb: {} })).toBe(true);

    // Unreviewed card comparisons in isCardFurtherOn.
    const unrev0 = makeCard(1, 0, null, { firstSeen: null });
    const unrevSeen = makeCard(1, 0, null, { firstSeen: "2026-05-10" });
    const unrevReps = makeCard(1, 1, null, { firstSeen: "2026-05-10" });
    const unrevLapse = makeCard(1, 1, null, { lapses: 1, firstSeen: "2026-05-10" });
    const reviewed = makeCard(1, 1, "2026-05-10");
    expect(isCardFurtherOn(reviewed, unrev0)).toBe(true);
    expect(isCardFurtherOn(unrev0, reviewed)).toBe(false);
    expect(isCardFurtherOn(unrevSeen, unrev0)).toBe(true);
    expect(isCardFurtherOn(unrevReps, unrevSeen)).toBe(true);
    expect(isCardFurtherOn(unrevLapse, unrevReps)).toBe(true);

    // Malformed JSON fallback handling for every merge key.
    const validCards = JSON.stringify([makeCard(1, 2)]);
    const validRows = JSON.stringify([makeCloudRow(1, 2)]);
    const validSession = JSON.stringify({ cards: [makeCard(1, 2)], limits: DEFAULT_LIMITS });
    const legacyArraySession = JSON.stringify([makeCard(1, 3)]);
    const validLog = JSON.stringify([{ date: "2026-05-10", occurredAt: 1778407200000, cardType: "name", subjectKey: "1", grade: 4 }]);
    const validStreak = JSON.stringify(["2026-05-10"]);

    expect(mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "ls", "{bad", validCards)).toBe(validCards);
    expect(mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "ls", validCards, "{bad")).toBe(validCards);
    expect(mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "ls", "{}", validCards)).toBe(validCards);
    expect(mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "idb", "{bad", validRows)).toBe(validRows);
    expect(mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "idb", validRows, "{bad")).toBe(validRows);
    expect(mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "idb", "{}", validRows)).toBe(validRows);
    expect(mergeArchiveValue(KEY_REVIEW_SESSION, "idb", "{bad", validSession)).toBe(validSession);
    expect(mergeArchiveValue(KEY_REVIEW_SESSION, "idb", validSession, "{bad")).toBe(validSession);
    expect(mergeArchiveValue(KEY_REVIEW_SESSION, "idb", "{}", validSession)).toBe(validSession);
    expect(JSON.parse(mergeArchiveValue(KEY_REVIEW_SESSION, "idb", legacyArraySession, validSession)).cards[0].state.reps).toBe(3);
    expect(mergeArchiveValue(KEY_GRADE_LOG, "idb", "{bad", validLog)).toBe(validLog);
    expect(mergeArchiveValue(KEY_GRADE_LOG, "idb", validLog, "{bad")).toBe(validLog);
    expect(mergeArchiveValue(KEY_GRADE_LOG, "idb", "{}", validLog)).toBe(validLog);
    expect(mergeArchiveValue(KEY_STREAK, "ls", "{bad", validStreak)).toBe(validStreak);
    expect(mergeArchiveValue(KEY_STREAK, "ls", validStreak, "{bad")).toBe(validStreak);
    expect(mergeArchiveValue(KEY_STREAK, "ls", "{}", validStreak)).toBe(validStreak);

    // extractAheadArchivedCards handles invalid/null gracefully.
    expect(extractAheadArchivedCards("{bad", null)).toEqual([]);
    expect(extractAheadArchivedCards(JSON.stringify({ cards: [makeCard(1, 0, null)], limits: DEFAULT_LIMITS }), null)).toEqual([]);
    expect(extractAheadArchivedCards(validSession, null)).toHaveLength(1);
    expect(mergePendingQueueCards([makeCard(1, 5)], [makeCard(1, 2), makeCard(1, 3)])).toHaveLength(1);
  });

  it("250-seed invariant: mergeArchiveBlobs never loses unsent grades, streak dates, grade log entries, or current scalar settings", () => {
    for (let seed = 1; seed <= 250; seed++) {
      const rng = mulberry32(seed * 6151);

      const randomCards = (): NameReviewCard[] => {
        const out: NameReviewCard[] = [];
        for (let id = 1; id <= 4; id++) {
          if (rng() < 0.6) {
            const reps = 1 + Math.floor(rng() * 8);
            const lapses = Math.floor(rng() * 3);
            const date = DATES[Math.floor(rng() * DATES.length)];
            const locale = rng() < 0.5 ? "en" : "ja";
            out.push(makeCard(id, reps, date, { lapses, locale, scheduledDays: reps }));
          }
        }
        return out;
      };

      const leftQueue = randomCards();
      const curQueue = randomCards();
      const leftSession = randomCards();
      const curSession = randomCards();
      const leftRows = toCloudRows(randomCards());
      const curRows = toCloudRows(randomCards());
      const leftStreak = DATES.filter(() => rng() < 0.5);
      const curStreak = DATES.filter(() => rng() < 0.5);
      const leftLog: GradeLogEntry[] = [
        { date: "2026-05-10", occurredAt: 1778400000000 + Math.floor(rng() * 5) * 3600_000, cardType: "name", subjectKey: "1", grade: 4 },
      ];
      const curLog: GradeLogEntry[] = [
        { date: "2026-05-10", occurredAt: 1778400000000 + Math.floor(rng() * 5) * 3600_000, cardType: "name", subjectKey: "2", grade: 4 },
      ];

      const leftover: ArchiveBlob = {
        v: 1,
        ls: {
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify(leftQueue),
          [KEY_STREAK]: JSON.stringify(leftStreak),
          [KEY_SETTINGS]: JSON.stringify({ maxNewPerDay: 10 }),
          "poke-memory:mt-banner-dismissed:ja": "1",
        },
        idb: {
          [KEY_REVIEW_SESSION]: JSON.stringify({ cards: leftSession, limits: DEFAULT_LIMITS }),
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify(leftRows),
          [KEY_GRADE_LOG]: JSON.stringify(leftLog),
        },
      };

      const current: ArchiveBlob = {
        v: 1,
        ls: {
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify(curQueue),
          [KEY_STREAK]: JSON.stringify(curStreak),
          [KEY_SETTINGS]: JSON.stringify({ maxNewPerDay: 25 }),
        },
        idb: {
          [KEY_REVIEW_SESSION]: JSON.stringify({ cards: curSession, limits: DEFAULT_LIMITS }),
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify(curRows),
          [KEY_GRADE_LOG]: JSON.stringify(curLog),
        },
      };

      const merged = mergeArchiveBlobs(leftover, current);

      // Scalar keys: current wins when present, leftover kept when absent in current.
      expect(merged.ls[KEY_SETTINGS]).toBe(current.ls[KEY_SETTINGS]);
      expect(merged.ls["poke-memory:mt-banner-dismissed:ja"]).toBe("1");

      // Streak union invariant.
      const mergedStreak = new Set(JSON.parse(merged.ls[KEY_STREAK]) as string[]);
      for (const d of [...leftStreak, ...curStreak]) expect(mergedStreak.has(d)).toBe(true);

      // Grade log union invariant.
      const mergedLogTimes = new Set(
        (JSON.parse(merged.idb[KEY_GRADE_LOG]) as GradeLogEntry[]).map((e) => e.occurredAt),
      );
      for (const e of [...leftLog, ...curLog]) expect(mergedLogTimes.has(e.occurredAt)).toBe(true);

      // Pending queue (LS) monotonic preservation invariant: every card from either
      // side is present and no strictly further-on card was dropped.
      const mergedQueue = JSON.parse(merged.ls[KEY_PENDING_GRADE_QUEUE]) as NameReviewCard[];
      const mergedQueueByKey = new Map(mergedQueue.map((c) => [cardPushKey(c), c]));
      for (const c of [...leftQueue, ...curQueue]) {
        const got = mergedQueueByKey.get(cardPushKey(c));
        expect(got).toBeDefined();
        expect(isCardFurtherOn(c, got!)).toBe(false);
      }

      // Pending queue (IDB) monotonic preservation invariant.
      const mergedRows = JSON.parse(merged.idb[KEY_PENDING_GRADE_QUEUE]) as CloudRow[];
      const rowKey = (r: CloudRow) => `${r.card_type}:${r.subject_key}:${r.locale ?? "en"}`;
      const mergedRowsByKey = new Map(mergedRows.map((r) => [rowKey(r), r]));
      for (const r of [...leftRows, ...curRows]) {
        const got = mergedRowsByKey.get(rowKey(r));
        expect(got).toBeDefined();
        expect(isFurtherOn(r, got!)).toBe(false);
      }

      // Session monotonic preservation invariant.
      const mergedSess = (JSON.parse(merged.idb[KEY_REVIEW_SESSION]) as { cards: NameReviewCard[] }).cards;
      const mergedSessByKey = new Map(mergedSess.map((c) => [cardPushKey(c), c]));
      for (const c of [...leftSession, ...curSession]) {
        const got = mergedSessByKey.get(cardPushKey(c));
        expect(got).toBeDefined();
        expect(isCardFurtherOn(c, got!)).toBe(false);
      }
    }
  });

  it("250-seed invariant: selectUnsentPendingCards drops confirmed/held/in-step cards and preserves every unsent grade without duplicates", () => {
    for (let seed = 1; seed <= 250; seed++) {
      const rng = mulberry32(seed * 9973);

      const queued: NameReviewCard[] = [];
      const cloudRows: CloudRow[] = [];
      const heldKeys = new Set<string>();

      for (let id = 1; id <= 6; id++) {
        const locale = rng() < 0.5 ? "en" : "ja";
        // Possibly duplicate entries in queued with different progress.
        const copies = Math.floor(rng() * 3);
        for (let k = 0; k < copies; k++) {
          const inStep = rng() < 0.2;
          const reps = inStep ? 0 : 1 + Math.floor(rng() * 8);
          const date = inStep ? null : DATES[Math.floor(rng() * DATES.length)];
          queued.push(makeCard(id, reps, date, { locale, scheduledDays: reps }));
        }
        if (rng() < 0.2) heldKeys.add(`${id}:${locale}`);
        if (rng() < 0.6) {
          const reps = 1 + Math.floor(rng() * 8);
          const date = DATES[Math.floor(rng() * DATES.length)];
          cloudRows.push(makeCloudRow(id, reps, date, { locale, scheduledDays: reps }));
        }
      }

      const { remaining, confirmedCount } = selectUnsentPendingCards(queued, cloudRows, heldKeys);

      // No duplicates in remaining.
      const remKeys = remaining.map(cardPushKey);
      expect(new Set(remKeys).size).toBe(remKeys.length);

      const cloudByKey = new Map(
        cloudRows.map((r) => [`${r.subject_key}:${r.locale ?? "en"}`, r]),
      );

      // Every remaining card must be sync-safe, not held, and strictly ahead of cloud (or absent).
      for (const c of remaining) {
        expect(c.state.lastReview).not.toBeNull();
        expect(heldKeys.has(cardPushKey(c))).toBe(false);
        const cloud = cloudByKey.get(cardPushKey(c));
        if (cloud) {
          expect(isFurtherOn(toCloudRows([c])[0], cloud)).toBe(true);
        }
      }

      // Every unique sync-safe non-held queued card whose best copy is ahead of cloud MUST be in remaining.
      const bestByKey = new Map<string, NameReviewCard>();
      for (const c of queued) {
        const key = cardPushKey(c);
        const prev = bestByKey.get(key);
        if (!prev || isCardFurtherOn(c, prev)) bestByKey.set(key, c);
      }
      let expectedConfirmed = 0;
      for (const [key, best] of bestByKey) {
        if (best.state.lastReview === null || heldKeys.has(key)) continue;
        const cloud = cloudByKey.get(key);
        const confirmed = cloud !== undefined && !isFurtherOn(toCloudRows([best])[0], cloud);
        if (confirmed) {
          expectedConfirmed++;
          expect(remKeys).not.toContain(key);
        } else {
          expect(remKeys).toContain(key);
        }
      }
      expect(confirmedCount).toBe(expectedConfirmed);
    }
  });
});
