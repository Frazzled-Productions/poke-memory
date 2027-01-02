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
  dropArchive,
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
  pruneAcknowledgedArchiveBlobRaw,
  pruneAcknowledgedCloudRowsRaw,
  selectUnsentPendingCards,
  type ArchiveBlob,
} from "@/lib/storage/archiveMerge";
import {
  clearPendingQueue,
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
import { __resetForTests, idbGet, idbTryPut } from "@/lib/idb/db";
import {
  KEY_ACTIVE_OWNER,
  KEY_GRADE_LOG,
  KEY_PENDING_GRADE_QUEUE,
  KEY_REVIEW_SESSION,
  KEY_SETTINGS,
  KEY_STREAK,
  KEY_SYNC_STATUS,
  userArchiveKey,
} from "@/lib/storage/keys";
import { DB_NAME, DB_VERSION, STORE_KV } from "@/lib/idb/db";
import { setPageOwner, storedOwner } from "@/lib/sync/deviceOwner";
import { replayPendingQueueFromSw } from "@/lib/pwa/swSyncReplay";
import type { DataClient } from "@/lib/db/client";
import { isFurtherOn, toCloudRows, type CloudRow } from "@/lib/sync/cloud";
import { cardPushKey } from "@/lib/sync/heldGrade";
import type { GradeLogEntry } from "@/lib/gradelog/persistence";

const { mockCloudRows, mockPushedCards, mockPushResult, mockPushImpl } = vi.hoisted(() => ({
  mockCloudRows: { current: [] as CloudRow[] },
  mockPushedCards: { current: [] as unknown[] },
  mockPushResult: { current: "ok" as "ok" | "failed" | "rejected" | "throw" },
  mockPushImpl: {
    current: null as null | ((card: NameReviewCard) => Promise<"ok" | "failed" | "rejected">),
  },
}));

vi.mock("@/lib/sync/cloud", async (original) => {
  const actual = await original<typeof import("@/lib/sync/cloud")>();
  return {
    ...actual,
    pullSession: vi.fn(async () => mockCloudRows.current),
    pushSingleCard: vi.fn(async (_client: unknown, _uid: unknown, card: unknown) => {
      mockPushedCards.current.push(card);
      if (mockPushImpl.current) return mockPushImpl.current(card as NameReviewCard);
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

function stubBrowserGlobals(ls: ReturnType<typeof makeStorage>): void {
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
}

async function initRetryHarness(): Promise<ReturnType<typeof makeStorage>> {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await resetIdb();
  const ls = makeStorage();
  mockCloudRows.current = [];
  mockPushedCards.current = [];
  mockPushResult.current = "ok";
  mockPushImpl.current = null;
  stubBrowserGlobals(ls);
  return ls;
}

function useRetryHarness(): () => ReturnType<typeof makeStorage> {
  let ls!: ReturnType<typeof makeStorage>;
  beforeEach(async () => {
    ls = await initRetryHarness();
  });
  afterEach(() => {
    setPageOwner(undefined as unknown as null);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  return () => ls;
}

describe("issue #2479 - partly restored archive and refused beacon retry", () => {
  let ls: ReturnType<typeof makeStorage>;

  beforeEach(async () => {
    ls = await initRetryHarness();
  });

  afterEach(() => {
    setPageOwner(undefined as unknown as null);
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

    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A });
    // Fail LS pending queue and IDB puts; LS settings succeeds while IDB keys fail closed.
    ls.quotaFailKeys.add(KEY_PENDING_GRADE_QUEUE);
    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    expect(await retryPendingArchiveRestore(USER_A)).toBe(false);
    expect(ls.getItem(KEY_SETTINGS)).toBe(JSON.stringify({ maxNewPerDay: 20 }));

    // Shrunk archive keeps only the keys that still failed (LS pending queue + IDB keys).
    const shrunk = JSON.parse(ls.getItem(userArchiveKey(USER_A))!) as ArchiveBlob;
    expect(shrunk.ls[KEY_SETTINGS]).toBeUndefined();
    expect(shrunk.ls[KEY_PENDING_GRADE_QUEUE]).toBeDefined();
    expect(shrunk.idb[KEY_PENDING_GRADE_QUEUE]).toBeDefined();
    expect(shrunk.idb[KEY_GRADE_LOG]).toBeDefined();

    // Free up storage and retry -> completes and drops archive.
    ls.quotaFailKeys.clear();
    putSpy.mockRestore();
    expect(await retryPendingArchiveRestore(USER_A)).toBe(true);
    expect(ls.getItem(userArchiveKey(USER_A))).toBeNull();
    expect(await idbGet(KEY_GRADE_LOG)).toContain("1778407200000");
    expect(loadPendingQueue().map((c) => c.id).sort((a, b) => a - b)).toEqual([1, 2]);
  });

  it("Part 1F: retryPendingArchiveRestore handles no-IDB fallback, double failure, SSR guard, and read errors safely", async () => {
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A });
    // No-IndexedDB browser: session falls back to LS, IDB pending queue stays failed, double failure retains archive.
    vi.stubGlobal("indexedDB", undefined);
    ls.setItem(
      userArchiveKey(USER_A),
      JSON.stringify({
        v: 1,
        ls: {},
        idb: {
          [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [makeCard(3, 2)], limits: DEFAULT_LIMITS }),
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([makeCloudRow(3, 2)]),
        },
      }),
    );
    expect(await retryPendingArchiveRestore(USER_A)).toBe(false);
    expect(ls.getItem(KEY_REVIEW_SESSION)).toContain('"reps":2');

    // Double failure (no IDB + LS quota full) retains archive cleanly.
    ls.quotaFailKeys.add(KEY_REVIEW_SESSION);
    ls.setItem(
      userArchiveKey(USER_A),
      JSON.stringify({
        v: 1,
        ls: {},
        idb: { [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [makeCard(3, 2)], limits: DEFAULT_LIMITS }) },
      }),
    );
    expect(await retryPendingArchiveRestore(USER_A)).toBe(false);

    // Unexpected localStorage throw fails closed (ownership cannot be verified).
    vi.stubGlobal("window", {
      localStorage: { getItem: () => { throw new Error("SecurityError"); } },
    });
    expect(await retryPendingArchiveRestore(USER_A)).toBe(false);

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

describe("issue #2479 - race conditions, read-error fail-closed, and malformed state guards", () => {
  const getLs = useRetryHarness();

  function makeDeferred<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  it("serialises hinted archive retry with account switches via Web Locks and aborts if another tab switches A->B while paused", async () => {
    const ls = getLs();
    const cardA = makeCard(7, 4);
    const cardB = makeCard(2, 9);
    const archiveA: ArchiveBlob = {
      v: 1,
      ls: { [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([cardA]) },
      idb: {
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [cardA], limits: DEFAULT_LIMITS }),
      },
    };
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archiveA));
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });

    // 1. Verify guardAccountSwitch acquires the account-switch Web Lock when hinted.
    const lockNames: string[] = [];
    const releaseLock = makeDeferred<void>();
    vi.stubGlobal("navigator", {
      locks: {
        request: vi.fn(async (name: string, fn: () => Promise<unknown>) => {
          lockNames.push(name);
          await releaseLock.promise;
          return fn();
        }),
      },
    });
    const guardedRetry = guardAccountSwitch(USER_A);
    await Promise.resolve();
    expect(lockNames).toEqual(["poke-memory:account-switch"]);
    // Another tab switches ownership to USER_B while A is waiting on the lock.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B });
    await saveSession({ cards: [cardB], limits: DEFAULT_LIMITS });
    savePendingQueue([cardB]);
    releaseLock.resolve();
    // Because A waited on the lock and rechecked ownership, A must not overwrite B during retry.
    await guardedRetry;

    // 2. Even if retryPendingArchiveRestore(USER_A) is paused mid-IDB-read and another tab switches A->B,
    // resuming A must abort without restoring or queuing A's cards under B.
    vi.unstubAllGlobals();
    stubBrowserGlobals(ls);
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archiveA));
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    await saveSession({ cards: [], limits: DEFAULT_LIMITS });
    ls.removeItem(KEY_PENDING_GRADE_QUEUE);

    const readStarted = makeDeferred<void>();
    const readGate = makeDeferred<void>();
    const origGet = IDBObjectStore.prototype.get;
    let paused = false;
    const getSpy = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, k) {
      const req = origGet.call(this, k);
      if (k === userArchiveKey(USER_A) && !paused) {
        paused = true;
        // Intercept onsuccess to switch device to USER_B right after A reads its archive.
        const origAdd = req.addEventListener.bind(req);
        req.addEventListener = function (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | AddEventListenerOptions,
        ) {
          if (type === "success") {
            return origAdd("success", (ev) => {
              readStarted.resolve();
              void readGate.promise.then(() => {
                if (typeof listener === "function") listener.call(req, ev);
                else listener.handleEvent(ev);
              });
            }, options);
          }
          return origAdd(type, listener, options);
        } as typeof req.addEventListener;
      }
      return req;
    });

    const retryPromise = retryPendingArchiveRestore(USER_A);
    await readStarted.promise;

    // Switch device to USER_B while A is paused after reading its archive.
    getSpy.mockRestore();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B });
    await saveSession({ cards: [cardB], limits: DEFAULT_LIMITS });
    savePendingQueue([cardB]);
    readGate.resolve();

    expect(await retryPromise).toBe(false);
    // USER_B's session and queue must hold ONLY cardB, never A's cardA.
    const sessionB = await loadSession();
    expect(sessionB?.cards.map((c) => c.id)).toEqual([2]);
    expect(loadPendingQueue().map((c) => c.id)).toEqual([2]);
    // USER_A's archive must remain intact in IDB.
    expect(await idbGet(userArchiveKey(USER_A))).not.toBeNull();

    // 3. Switch A->B while A is already inside idbTryUpdate's readwrite transaction
    //    must abort the transaction cleanly and leave B's IDB session intact.
    ls.setItem(userArchiveKey(USER_A), JSON.stringify({ v: 1, ls: {}, idb: archiveA.idb }));
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    await saveSession({ cards: [cardB], limits: DEFAULT_LIMITS });
    const txGate = makeDeferred<void>();
    let txPaused = false;
    const txGetSpy = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, k) {
      const req = origGet.call(this, k);
      if (k === KEY_REVIEW_SESSION && !txPaused) {
        txPaused = true;
        // Switch owner right as the transactional read starts so compute() sees owner lost.
        saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B });
        txGate.resolve();
      }
      return req;
    });
    const txRetry = await retryPendingArchiveRestore(USER_A);
    await txGate.promise;
    txGetSpy.mockRestore();
    expect(txRetry).toBe(false);
    const sessionAfterTxAbort = await loadSession();
    expect(sessionAfterTxAbort?.cards.map((c) => c.id)).toEqual([2]);
  });

  it("preserves concurrently enqueued cards and re-graded revisions (including same-day lapses) during pending pullAndMerge pushes", async () => {
    const card1Old = makeCard(1, 3, "2026-05-10", { scheduledDays: 10, lapses: 0 });
    const card2 = makeCard(2, 4, "2026-05-10", { scheduledDays: 12 });
    const card9New = makeCard(9, 2, "2026-05-11", { scheduledDays: 6 });

    // 1. Concurrent enqueue + partial failure: card1 succeeds, card2 fails, card9 enqueued mid-push.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A });
    await saveSession({ cards: [card1Old, card2], limits: DEFAULT_LIMITS });
    savePendingQueue([card1Old, card2]);
    const push1Started = makeDeferred<void>();
    const push2Started = makeDeferred<void>();
    const push1Gate = makeDeferred<"ok" | "failed">();
    const push2Gate = makeDeferred<"ok" | "failed">();
    mockPushImpl.current = (card) => {
      if (card.id === 1) {
        push1Started.resolve();
        return push1Gate.promise;
      }
      push2Started.resolve();
      return push2Gate.promise;
    };

    const pull1 = pullAndMerge({} as DataClient, USER_A);
    await Promise.all([push1Started.promise, push2Started.promise]);
    // Enqueue card9 while pushes are deterministically in flight.
    savePendingQueue([card1Old, card2, card9New]);
    push1Gate.resolve("ok");
    push2Gate.resolve("failed");
    expect(await pull1).toBe("ok");

    // card1Old acknowledged and removed; card2 (failed) and card9New (concurrently enqueued) preserved.
    expect(loadPendingQueue().map((c) => c.id).sort((a, b) => a - b)).toEqual([2, 9]);

    // 2. Concurrent regrade (same-day lapse with lower scheduledDays): card1Old pushed ok,
    //    but live queue now holds card1Lapse -> must NOT drop card1Lapse!
    const card1Lapse = makeCard(1, 3, "2026-05-10", { scheduledDays: 1, lapses: 1 });
    savePendingQueue([card1Old]);
    const lapseStarted = makeDeferred<void>();
    const lapseGate = makeDeferred<"ok" | "failed">();
    mockPushImpl.current = () => {
      lapseStarted.resolve();
      return lapseGate.promise;
    };

    const pull2 = pullAndMerge({} as DataClient, USER_A);
    await lapseStarted.promise;
    // User re-grades card 1 to Again (lapse) while card1Old push is deterministically in flight.
    savePendingQueue([card1Lapse]);
    lapseGate.resolve("ok");
    expect(await pull2).toBe("ok");

    const afterLapse = loadPendingQueue();
    expect(afterLapse).toHaveLength(1);
    expect(afterLapse[0].state.lapses).toBe(1);
    expect(afterLapse[0].state.scheduledDays).toBe(1);

    // 3. Account switch A->B while push is pending must not clear/overwrite B's queue.
    const cardB = makeCard(50, 5);
    savePendingQueue([card1Old]);
    const switchStarted = makeDeferred<void>();
    const switchGate = makeDeferred<"ok" | "failed">();
    mockPushImpl.current = () => {
      switchStarted.resolve();
      return switchGate.promise;
    };

    const pull3 = pullAndMerge({} as DataClient, USER_A);
    await switchStarted.promise;
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B });
    savePendingQueue([cardB]);
    switchGate.resolve("ok");
    expect(await pull3).toBe("ok");
    expect(loadPendingQueue().map((c) => c.id)).toEqual([50]);
  });

  it("fails closed on IDB archive/key read errors without clearing archiveRestorePending or overwriting newer grades, and checks IDB before archive replacement even without hint", async () => {
    const ls = getLs();
    const newerCard1 = makeCard(1, 10, "2026-05-11", { scheduledDays: 30 });
    const olderCard1 = makeCard(1, 3, "2026-05-09", { scheduledDays: 7 });
    const unsentCard7 = makeCard(7, 6, "2026-05-10", { scheduledDays: 14 });

    // A. Failed IDB read of the archive blob must NOT clear archiveRestorePending.
    const idbArchive: ArchiveBlob = {
      v: 1,
      ls: {},
      idb: {
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [unsentCard7], limits: DEFAULT_LIMITS }),
      },
    };
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(idbArchive));
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });

    const origGet = IDBObjectStore.prototype.get;
    const failArchiveGet = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, k) {
      if (k === userArchiveKey(USER_A)) throw new DOMException("idb read fail", "UnknownError");
      return origGet.call(this, k);
    });
    expect(await retryPendingArchiveRestore(USER_A)).toBe(false);
    expect(loadSyncStatus().archiveRestorePending).toBe(true);
    failArchiveGet.mockRestore();

    // B. Failed IDB read of live KEY_REVIEW_SESSION during retry must NOT overwrite newerCard1 with olderCard1.
    await saveSession({ cards: [newerCard1], limits: DEFAULT_LIMITS });
    const lsArchiveWithOlderSession: ArchiveBlob = {
      v: 1,
      ls: {},
      idb: {
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [olderCard1], limits: DEFAULT_LIMITS }),
      },
    };
    ls.setItem(userArchiveKey(USER_A), JSON.stringify(lsArchiveWithOlderSession));
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });

    const failSessionGet = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, k) {
      if (k === KEY_REVIEW_SESSION) throw new DOMException("session read fail", "UnknownError");
      return origGet.call(this, k);
    });
    expect(await retryPendingArchiveRestore(USER_A)).toBe(false);
    failSessionGet.mockRestore();

    const intactSession = await loadSession();
    expect(intactSession?.cards[0].state.reps).toBe(10);
    expect(ls.getItem(userArchiveKey(USER_A))).not.toBeNull();
    expect(loadSyncStatus().archiveRestorePending).toBe(true);

    // C. archiveUserData checks IDB for a leftover archive even when quota prevented saving archiveRestorePending,
    //    and fails closed if reading that IDB archive fails.
    ls.removeItem(userArchiveKey(USER_A));
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(idbArchive));
    // Notice archiveRestorePending is NOT set (simulating quota preventing saving the hint).
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: undefined });
    expect(loadSyncStatus().archiveRestorePending).toBeUndefined();

    // C1: unreadable IDB archive aborts archiveUserData (returns false).
    const failCheck = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, k) {
      if (k === userArchiveKey(USER_A)) throw new DOMException("unreadable archive", "UnknownError");
      return origGet.call(this, k);
    });
    expect(await archiveUserData(USER_A)).toBe(false);
    failCheck.mockRestore();

    // C2: readable IDB archive is merged even without archiveRestorePending hint!
    expect(await archiveUserData(USER_A)).toBe(true);
    const mergedArchiveRaw = ls.getItem(userArchiveKey(USER_A)) ?? (await idbGet(userArchiveKey(USER_A)));
    expect(mergedArchiveRaw).not.toBeNull();
    const mergedArchive = JSON.parse(mergedArchiveRaw!) as ArchiveBlob;
    const mergedSess = JSON.parse(mergedArchive.idb[KEY_REVIEW_SESSION]) as { cards: NameReviewCard[] };
    expect(mergedSess.cards.map((c) => c.id).sort((a, b) => a - b)).toEqual([1, 7]);
    expect(mergedSess.cards.find((c) => c.id === 7)?.state.reps).toBe(6);
    expect(mergedSess.cards.find((c) => c.id === 1)?.state.reps).toBe(10);
  });

  it("rejects malformed state objects in archiveMerge with independent expected results", () => {
    const validUnreviewed = makeCard(1, 0, null);
    const validReviewed = makeCard(2, 4, "2026-05-10", { scheduledDays: 10 });

    const malformedCards = [
      { id: 1, cardType: "name", subjectKey: "1", state: {} },
      { id: 1, cardType: "name", subjectKey: "1", state: [] },
      {
        id: 1,
        cardType: "name",
        subjectKey: "1",
        state: { reps: "5", lapses: 0, lastReview: "2026-05-10", firstSeen: "2026-05-01", dueDate: "2026-05-15" },
      },
      {
        id: 1,
        cardType: "name",
        subjectKey: "1",
        state: { reps: 5, lapses: 0, lastReview: 12345, firstSeen: null, dueDate: "2026-05-15" },
      },
      {
        id: 1,
        cardType: "name",
        subjectKey: "1",
        state: { reps: 5, lapses: 0, lastReview: null, firstSeen: undefined, dueDate: "2026-05-15" },
      },
    ];

    const currentQueueRaw = JSON.stringify([validUnreviewed]);
    const currentSessionRaw = JSON.stringify({ cards: [validUnreviewed], limits: DEFAULT_LIMITS });

    for (const bad of malformedCards) {
      // Malformed archived queue entry must never beat a valid unreviewed current card.
      const mergedQueue = JSON.parse(
        mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "ls", JSON.stringify([bad]), currentQueueRaw),
      ) as NameReviewCard[];
      expect(mergedQueue).toHaveLength(1);
      expect(mergedQueue[0].id).toBe(1);
      expect(mergedQueue[0].state.reps).toBe(0);
      expect(mergedQueue[0].state.lastReview).toBeNull();

      // Malformed archived session entry must never beat a valid unreviewed current card.
      const mergedSess = JSON.parse(
        mergeArchiveValue(
          KEY_REVIEW_SESSION,
          "idb",
          JSON.stringify({ cards: [bad], limits: DEFAULT_LIMITS }),
          currentSessionRaw,
        ),
      ) as { cards: NameReviewCard[] };
      expect(mergedSess.cards).toHaveLength(1);
      expect(mergedSess.cards[0].id).toBe(1);
      expect(mergedSess.cards[0].state.reps).toBe(0);
      expect(mergedSess.cards[0].state.lastReview).toBeNull();

      // extractAheadArchivedCards must return [] for malformed state objects (never treat undefined !== null as reviewed).
      expect(
        extractAheadArchivedCards(
          JSON.stringify({ cards: [bad], limits: DEFAULT_LIMITS }),
          currentSessionRaw,
        ),
      ).toEqual([]);
    }

    // Mixed array: malformed entry dropped while valid reviewed sibling is kept and merged.
    const mixedMerged = JSON.parse(
      mergeArchiveValue(
        KEY_PENDING_GRADE_QUEUE,
        "ls",
        JSON.stringify([malformedCards[0], validReviewed]),
        currentQueueRaw,
      ),
    ) as NameReviewCard[];
    expect(mixedMerged.map((c) => c.id).sort((a, b) => a - b)).toEqual([1, 2]);
    expect(mixedMerged.find((c) => c.id === 1)?.state.reps).toBe(0);
    expect(mixedMerged.find((c) => c.id === 2)?.state.reps).toBe(4);

    // Validation before early return when live value is absent (currentRaw === null):
    // "{}" must never be returned verbatim for structured monotonic keys.
    expect(mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "ls", "{}", null)).toBe("[]");
    expect(mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "idb", "{}", null)).toBe("[]");
    expect(mergeArchiveValue(KEY_REVIEW_SESSION, "idb", "{}", null)).toBe(
      JSON.stringify({ cards: [], limits: DEFAULT_LIMITS }),
    );
    expect(mergeArchiveValue(KEY_GRADE_LOG, "idb", "{}", null)).toBe("[]");
    expect(mergeArchiveValue(KEY_STREAK, "ls", "{}", null)).toBe("[]");

    // Mixed array with absent live queue must drop malformed entries and keep valid ones.
    const absentMixed = JSON.parse(
      mergeArchiveValue(
        KEY_PENDING_GRADE_QUEUE,
        "ls",
        JSON.stringify([malformedCards[0], validReviewed]),
        null,
      ),
    ) as NameReviewCard[];
    expect(absentMixed.map((c) => c.id)).toEqual([2]);
    expect(absentMixed[0].state.reps).toBe(4);

    // Invalid date strings must NEVER beat a valid unreviewed card in either
    // mergeArchiveValue, extractAheadArchivedCards, or direct isCardFurtherOn.
    const badDateCards = [
      {
        ...validUnreviewed,
        state: { ...validUnreviewed.state, lastReview: "not-a-date", firstSeen: null, dueDate: "2026-05-15" },
      },
      {
        ...validUnreviewed,
        state: { ...validUnreviewed.state, reps: 2, lastReview: "2026-02-31", firstSeen: "2026-02-31", dueDate: "2026-05-15" },
      },
      {
        ...validUnreviewed,
        state: { ...validUnreviewed.state, lastReview: null, firstSeen: "garbage-date", dueDate: "2026-05-15" },
      },
      {
        ...validUnreviewed,
        state: { ...validUnreviewed.state, reps: 3, lastReview: "2026-05-10", firstSeen: "2026-05-01", dueDate: "invalid" },
      },
    ];

    for (const badDate of badDateCards) {
      expect(isCardFurtherOn(badDate, validUnreviewed)).toBe(false);
      const q = JSON.parse(
        mergeArchiveValue(KEY_PENDING_GRADE_QUEUE, "ls", JSON.stringify([badDate]), currentQueueRaw),
      ) as NameReviewCard[];
      expect(q).toHaveLength(1);
      expect(q[0].state.reps).toBe(0);
      expect(q[0].state.lastReview).toBeNull();
      expect(q[0].state.firstSeen).toBeNull();
      expect(
        extractAheadArchivedCards(
          JSON.stringify({ cards: [badDate], limits: DEFAULT_LIMITS }),
          currentSessionRaw,
        ),
      ).toEqual([]);
    }
  });

  it("recovers an IndexedDB-only archive on reload even when exhausted localStorage prevented both queue and hint writes", async () => {
    const ls = getLs();
    const unsentCard = makeCard(11, 5, "2026-05-10", { scheduledDays: 14 });
    const idbOnlyArchive: ArchiveBlob = {
      v: 1,
      ls: {
        [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([unsentCard]),
      },
      idb: {
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [unsentCard], limits: DEFAULT_LIMITS }),
      },
    };
    // Place the archive ONLY in IndexedDB (no localStorage archive copy).
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(idbOnlyArchive));
    ls.removeItem(userArchiveKey(USER_A));
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: undefined });

    // Exhaust localStorage during restoreUserData so BOTH the queue write AND
    // setArchiveRestorePending(true) throw QuotaExceededError.
    const origSetItem = ls.setItem.bind(ls);
    const quotaSpy = vi.spyOn(ls, "setItem").mockImplementation((k: string, v: string) => {
      if (k === KEY_PENDING_GRADE_QUEUE || k === KEY_SYNC_STATUS) {
        throw new DOMException("QuotaExceededError", "QuotaExceededError");
      }
      origSetItem(k, v);
    });

    expect(await restoreUserData(USER_A)).toBe(false);
    quotaSpy.mockRestore();

    // Verify neither localStorage archive nor archiveRestorePending hint exists.
    expect(ls.getItem(userArchiveKey(USER_A))).toBeNull();
    expect(loadSyncStatus().archiveRestorePending).toBeUndefined();
    expect(loadPendingQueue()).toEqual([]);

    // Next reload after storage frees up: guardAccountSwitch must detect the
    // IDB-only archive directly, recover the queue + session, and drop the archive.
    expect(await guardAccountSwitch(USER_A)).toBe(true);
    expect(loadPendingQueue().map((c) => c.id)).toEqual([11]);
    expect(loadPendingQueue()[0].state.reps).toBe(5);
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();
  });

  it("reconciles IDB-only pending row A and ahead session card B into both IDB and localStorage queues before deleting the archive so both survive reload", async () => {
    const ls = getLs();
    const cardA = makeCard(10, 5, "2026-05-10", { scheduledDays: 15 });
    const cardBOld = makeCard(7, 1, "2026-05-08", { scheduledDays: 1 });
    const cardBAhead = makeCard(7, 6, "2026-05-11", { scheduledDays: 20 });

    // Live device has older card B in session and an empty pending queue.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    await saveSession({ cards: [cardBOld], limits: DEFAULT_LIMITS });
    ls.removeItem(KEY_PENDING_GRADE_QUEUE);

    // Archive holds pending row A ONLY in IndexedDB (not in blob.ls) AND ahead session card B.
    const rowA = { ...toCloudRows([cardA])[0], user_id: USER_A };
    const archive: ArchiveBlob = {
      v: 1,
      ls: {},
      idb: {
        [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([rowA]),
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [cardBAhead], limits: DEFAULT_LIMITS }),
      },
    };
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archive));

    expect(await retryPendingArchiveRestore(USER_A)).toBe(true);
    // Flush any stray fire-and-forget microtasks/macrotasks to ensure nothing overwrites IDB after return.
    await new Promise((r) => setTimeout(r, 20));

    // Archive must be deleted only after BOTH stores hold BOTH row A (10) and row B (7).
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();
    expect(ls.getItem(userArchiveKey(USER_A))).toBeNull();

    const lsQueue = loadPendingQueue();
    expect(lsQueue.map((c) => c.subjectKey).sort()).toEqual(["10", "7"]);
    expect(lsQueue.find((c) => c.subjectKey === "10")?.state.reps).toBe(5);
    expect(lsQueue.find((c) => c.subjectKey === "7")?.state.reps).toBe(6);

    const idbQueueRaw = await idbGet(KEY_PENDING_GRADE_QUEUE);
    expect(idbQueueRaw).not.toBeNull();
    const idbQueue = JSON.parse(idbQueueRaw!) as Array<{ subject_key: string; reps: number }>;
    expect(idbQueue.map((r) => r.subject_key).sort()).toEqual(["10", "7"]);
    expect(idbQueue.find((r) => r.subject_key === "10")?.reps).toBe(5);
    expect(idbQueue.find((r) => r.subject_key === "7")?.reps).toBe(6);

    // Simulated reload: pullAndMerge pushes BOTH card 10 and card 7 to cloud.
    mockPushedCards.current = [];
    mockPushResult.current = "ok";
    mockPushImpl.current = null;
    expect(await pullAndMerge({} as DataClient, USER_A)).toBe("ok");
    expect((mockPushedCards.current as NameReviewCard[]).map((c) => c.subjectKey).sort()).toEqual(["10", "7"]);
    expect(loadPendingQueue()).toEqual([]);
  });

  it("initial switch with A only in IDB reconciles A into localStorage when writable and preserves archive when LS is full so B arriving never overwrites A (#2479)", async () => {
    const ls = getLs();
    const cardA = makeCard(10, 5, "2026-05-10", { scheduledDays: 15 });
    const cardB = makeCard(12, 3, "2026-05-11", { scheduledDays: 7 });
    const rowA = { ...toCloudRows([cardA])[0], user_id: USER_A };
    const archiveWithAOnlyInIdb: ArchiveBlob = {
      v: 1,
      ls: {
        [KEY_SYNC_STATUS]: JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_A }),
      },
      idb: {
        [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([rowA]),
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [cardA], limits: DEFAULT_LIMITS }),
      },
    };

    // --- Case 1: localStorage is writable on initial switch from USER_B to USER_A ---
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B });
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archiveWithAOnlyInIdb));

    expect(await guardAccountSwitch(USER_A)).toBe(true);
    // localStorage pending queue must already hold A so when B arrives via
    // loadPendingQueue() -> savePendingQueue([A, B]), A is never overwritten.
    expect(loadPendingQueue().map((c) => c.subjectKey)).toEqual(["10"]);
    expect(loadPendingQueue()[0].state.reps).toBe(5);

    // --- Case 2: localStorage rejects KEY_PENDING_GRADE_QUEUE on initial switch ---
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B });
    ls.removeItem(KEY_PENDING_GRADE_QUEUE);
    ls.removeItem(userArchiveKey(USER_A));
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archiveWithAOnlyInIdb));

    const origSetItem = ls.setItem.bind(ls);
    const quotaSpy = vi.spyOn(ls, "setItem").mockImplementation((k: string, v: string) => {
      if (k === KEY_PENDING_GRADE_QUEUE) {
        throw new DOMException("QuotaExceededError", "QuotaExceededError");
      }
      origSetItem(k, v);
    });

    expect(await guardAccountSwitch(USER_A)).toBe(true);
    quotaSpy.mockRestore();

    // Initial switch archive MUST be preserved (not dropped at guardAccountSwitch.ts:259)
    // because A could not be written to localStorage.
    expect(await idbGet(userArchiveKey(USER_A))).not.toBeNull();

    // Now B arrives and savePendingQueue([cardB]) overwrites IDB at persistence.ts:266.
    savePendingQueue([cardB]);
    await new Promise((r) => setTimeout(r, 20));

    // Next guardAccountSwitch(USER_A) retries the preserved archive and merges BOTH A and B!
    expect(await guardAccountSwitch(USER_A)).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(loadPendingQueue().map((c) => c.subjectKey).sort()).toEqual(["10", "12"]);
    const idbRaw = await idbGet(KEY_PENDING_GRADE_QUEUE);
    const idbRows = JSON.parse(idbRaw!) as Array<{ subject_key: string }>;
    expect(idbRows.map((r) => r.subject_key).sort()).toEqual(["10", "12"]);
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();
  });

  it("initial switch merges both IDB row A (10) and localStorage row B (12) before dropping archive (#2479)", async () => {
    const ls = getLs();
    const cardA = makeCard(10, 5, "2026-05-10", { scheduledDays: 15 });
    const cardB = makeCard(12, 3, "2026-05-11", { scheduledDays: 7 });
    const rowA = { ...toCloudRows([cardA])[0], user_id: USER_A };
    const archiveWithBothStores: ArchiveBlob = {
      v: 1,
      ls: {
        [KEY_SYNC_STATUS]: JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_A }),
        [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([cardB]),
      },
      idb: {
        [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([rowA]),
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [cardA, cardB], limits: DEFAULT_LIMITS }),
      },
    };

    // Case 1: Both stores writable -> both [10, 12] survive in LS and IDB before archive drop.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B });
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archiveWithBothStores));

    expect(await guardAccountSwitch(USER_A)).toBe(true);
    expect(loadPendingQueue().map((c) => c.subjectKey).sort()).toEqual(["10", "12"]);
    const idbRaw = await idbGet(KEY_PENDING_GRADE_QUEUE);
    const idbRows = JSON.parse(idbRaw!) as Array<{ subject_key: string }>;
    expect(idbRows.map((r) => r.subject_key).sort()).toEqual(["10", "12"]);
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();

    // Case 2: Merged IDB mirror write fails -> archive MUST stay intact (not dropped).
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B });
    ls.removeItem(KEY_PENDING_GRADE_QUEUE);
    ls.removeItem(userArchiveKey(USER_A));
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archiveWithBothStores));

    const origPut = IDBObjectStore.prototype.put;
    let queuePuts = 0;
    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (key === KEY_PENDING_GRADE_QUEUE) {
        queuePuts += 1;
        // Fail both attempts of the atomic IDB pending-queue reconciliation write.
        throw new DOMException("Simulated IDB mirror failure", "UnknownError");
      }
      return origPut.call(this, value, key);
    });

    try {
      expect(await guardAccountSwitch(USER_A)).toBe(true);
    } finally {
      putSpy.mockRestore();
    }
    expect(queuePuts).toBeGreaterThanOrEqual(2);
    expect(await idbGet(userArchiveKey(USER_A))).not.toBeNull();
    expect(loadSyncStatus().archiveRestorePending).toBe(true);
  });

  it("retryPendingArchiveRestore reconciles live IDB-only row 10 with ahead archived card 7 into BOTH localStorage and IDB before dropping archive so next savePendingQueue never overwrites 10 (#2479)", async () => {
    const ls = getLs();
    const liveIdbCard10 = makeCard(10, 5, "2026-05-10", { scheduledDays: 15 });
    const archivedCard7 = makeCard(7, 6, "2026-05-11", { scheduledDays: 20 });
    const newCard11 = makeCard(11, 2, "2026-05-11", { scheduledDays: 3 });

    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    await saveSession({ cards: [makeCard(7, 2, "2026-05-08")], limits: DEFAULT_LIMITS });
    // Live device has row 10 ONLY in IndexedDB (localStorage pending queue is empty).
    ls.removeItem(KEY_PENDING_GRADE_QUEUE);
    await idbTryPut(
      KEY_PENDING_GRADE_QUEUE,
      JSON.stringify([{ ...toCloudRows([liveIdbCard10])[0], user_id: USER_A }]),
    );

    // Archive holds ahead session card 7 (no archived pending queue in ls or idb).
    const archive: ArchiveBlob = {
      v: 1,
      ls: {},
      idb: {
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [archivedCard7], limits: DEFAULT_LIMITS }),
      },
    };
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archive));

    expect(await retryPendingArchiveRestore(USER_A)).toBe(true);
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();

    // BOTH localStorage AND IndexedDB must hold both 10 and 7 before the archive dropped.
    expect(loadPendingQueue().map((c) => c.subjectKey).sort()).toEqual(["10", "7"]);
    const idbRawBefore = await idbGet(KEY_PENDING_GRADE_QUEUE);
    expect((JSON.parse(idbRawBefore!) as Array<{ subject_key: string }>).map((r) => r.subject_key).sort()).toEqual([
      "10",
      "7",
    ]);

    // Next persistence.ts:266 savePendingQueue must preserve row 10 alongside 7 and 11!
    savePendingQueue([...loadPendingQueue(), newCard11]);
    await new Promise((r) => setTimeout(r, 20));
    const idbRawAfter = await idbGet(KEY_PENDING_GRADE_QUEUE);
    expect((JSON.parse(idbRawAfter!) as Array<{ subject_key: string }>).map((r) => r.subject_key).sort()).toEqual([
      "10",
      "11",
      "7",
    ]);
  });

  it("retryPendingArchiveRestore preserves owner-filtered live IDB grade 10 in fallback and reduced archive when queue commit fails so enqueuing 11 and retrying keeps [7, 10, 11] across retry and reload (#2479)", async () => {
    const ls = getLs();
    const liveIdbCard10 = makeCard(10, 5, "2026-05-10", { scheduledDays: 15 });
    const foreignCard99 = makeCard(99, 3, "2026-05-10", { scheduledDays: 6 });
    const archivedCard7 = makeCard(7, 6, "2026-05-11", { scheduledDays: 20 });
    const newCard11 = makeCard(11, 2, "2026-05-11", { scheduledDays: 3 });

    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    await saveSession({ cards: [makeCard(7, 2, "2026-05-08")], limits: DEFAULT_LIMITS });
    // Live device has owner grade 10 (plus a foreign USER_B row 99) ONLY in IndexedDB.
    ls.removeItem(KEY_PENDING_GRADE_QUEUE);
    await idbTryPut(
      KEY_PENDING_GRADE_QUEUE,
      JSON.stringify([
        { ...toCloudRows([liveIdbCard10])[0], user_id: USER_A },
        { ...toCloudRows([foreignCard99])[0], user_id: USER_B },
      ]),
    );

    // Archive holds ahead session card 7 (no archived pending queue).
    const archive: ArchiveBlob = {
      v: 1,
      ls: {},
      idb: {
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [archivedCard7], limits: DEFAULT_LIMITS }),
      },
    };
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archive));

    // Fail BOTH attempts of the IDB queue commit AFTER reading live IDB grade 10.
    const origPut = IDBObjectStore.prototype.put;
    let queuePutFailures = 0;
    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (key === KEY_PENDING_GRADE_QUEUE) {
        queuePutFailures += 1;
        throw new DOMException("Simulated queue commit failure", "UnknownError");
      }
      return origPut.call(this, value, key);
    });

    try {
      expect(await retryPendingArchiveRestore(USER_A)).toBe(false);
    } finally {
      putSpy.mockRestore();
    }
    expect(queuePutFailures).toBe(2);

    // Fallback localStorage AND reduced archive must both preserve owner grade 10 alongside 7 (and exclude foreign 99).
    expect(loadPendingQueue().map((c) => c.subjectKey).sort()).toEqual(["10", "7"]);
    const reducedRaw = ls.getItem(userArchiveKey(USER_A)) ?? (await idbGet(userArchiveKey(USER_A)));
    expect(reducedRaw).not.toBeNull();
    const reduced = JSON.parse(reducedRaw!) as ArchiveBlob;
    const reducedIdbRows = JSON.parse(reduced.idb[KEY_PENDING_GRADE_QUEUE]!) as Array<{
      subject_key: string;
      user_id?: string;
    }>;
    expect(reducedIdbRows.map((r) => r.subject_key).sort()).toEqual(["10", "7"]);
    expect(reducedIdbRows.every((r) => r.user_id === USER_A)).toBe(true);

    // Enqueue grade 11 (which merges while archiveRestorePending is set), then
    // also simulate an external overwrite of IDB to only [11] so we prove the
    // reduced archive itself recovers grade 10 alongside 7 and 11.
    savePendingQueue([newCard11]);
    await new Promise((r) => setTimeout(r, 20));
    await idbTryPut(
      KEY_PENDING_GRADE_QUEUE,
      JSON.stringify([{ ...toCloudRows([newCard11])[0], user_id: USER_A }]),
    );
    const overwrittenIdb = JSON.parse((await idbGet(KEY_PENDING_GRADE_QUEUE))!) as Array<{ subject_key: string }>;
    expect(overwrittenIdb.map((r) => r.subject_key)).toEqual(["11"]);

    // Subsequent retry succeeds and recovers ALL THREE grades [7, 10, 11] into both stores before dropping archive.
    expect(await retryPendingArchiveRestore(USER_A)).toBe(true);
    expect(ls.getItem(userArchiveKey(USER_A))).toBeNull();
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();
    expect(loadPendingQueue().map((c) => c.subjectKey).sort()).toEqual(["10", "11", "7"]);
    const recoveredIdb = JSON.parse((await idbGet(KEY_PENDING_GRADE_QUEUE))!) as Array<{ subject_key: string }>;
    expect(recoveredIdb.map((r) => r.subject_key).sort()).toEqual(["10", "11", "7"]);

    // Simulated reload: pullAndMerge pushes ALL THREE grades [7, 10, 11] to cloud.
    mockPushedCards.current = [];
    mockPushResult.current = "ok";
    mockPushImpl.current = null;
    expect(await pullAndMerge({} as DataClient, USER_A)).toBe("ok");
    expect((mockPushedCards.current as NameReviewCard[]).map((c) => c.subjectKey).sort()).toEqual([
      "10",
      "11",
      "7",
    ]);
    expect(loadPendingQueue()).toEqual([]);
  });

  it("prevents savePendingQueue and clearPendingQueue from overwriting unread IDB grade 10 after both queue reads fail so enqueuing 11, retrying, and reloading preserves all three grades [7, 10, 11] (#2479)", async () => {
    const ls = getLs();
    const liveIdbCard10 = makeCard(10, 5, "2026-05-10", { scheduledDays: 15 });
    const archivedCard7 = makeCard(7, 6, "2026-05-11", { scheduledDays: 20 });
    const newCard11 = makeCard(11, 2, "2026-05-11", { scheduledDays: 3 });

    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    await saveSession({ cards: [makeCard(7, 2, "2026-05-08")], limits: DEFAULT_LIMITS });
    // Live device holds grade 10 ONLY in IndexedDB (localStorage pending queue is empty).
    ls.removeItem(KEY_PENDING_GRADE_QUEUE);
    await idbTryPut(
      KEY_PENDING_GRADE_QUEUE,
      JSON.stringify([{ ...toCloudRows([liveIdbCard10])[0], user_id: USER_A }]),
    );

    // Archive holds ahead session card 7 (no archived pending queue).
    const archive: ArchiveBlob = {
      v: 1,
      ls: {},
      idb: {
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [archivedCard7], limits: DEFAULT_LIMITS }),
      },
    };
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archive));

    // Fail BOTH IDB queue READ attempts during initial restore/reconcile.
    const origGet = IDBObjectStore.prototype.get;
    let queueReadFailures = 0;
    const getSpy = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      if (key === KEY_PENDING_GRADE_QUEUE) {
        queueReadFailures += 1;
        throw new DOMException("Simulated queue read failure", "UnknownError");
      }
      return origGet.call(this, key);
    });

    try {
      // guardAccountSwitch still allows normal use while retaining the reduced archive & pending hint.
      expect(await guardAccountSwitch(USER_A)).toBe(true);
    } finally {
      getSpy.mockRestore();
    }
    expect(queueReadFailures).toBe(2);
    expect(loadSyncStatus().archiveRestorePending).toBe(true);

    // Even if clearPendingQueueIdbMirror or clearPendingQueue runs before
    // reconciliation finishes, unread IDB grade 10 must stay intact.
    clearPendingQueueIdbMirror();
    await new Promise((r) => setTimeout(r, 20));
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toContain('"subject_key":"10"');

    const savedLsBeforeClear = loadPendingQueue();
    clearPendingQueue();
    await new Promise((r) => setTimeout(r, 20));
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toContain('"subject_key":"10"');

    // Enqueue grade 11 via persistence.ts:266 while unread IDB grade 10 has not yet been reconciled.
    savePendingQueue([...savedLsBeforeClear, newCard11]);
    await new Promise((r) => setTimeout(r, 20));

    // IDB must NOT have overwritten unread grade 10 with only [7, 11].
    const idbAfterEnqueue = JSON.parse((await idbGet(KEY_PENDING_GRADE_QUEUE))!) as Array<{
      subject_key: string;
    }>;
    expect(idbAfterEnqueue.map((r) => r.subject_key).sort()).toEqual(["10", "11", "7"]);

    // Subsequent retry succeeds, drops archive, clears archiveRestorePending, and reconciles all three into both stores.
    expect(await guardAccountSwitch(USER_A)).toBe(true);
    expect(ls.getItem(userArchiveKey(USER_A))).toBeNull();
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();
    expect(loadSyncStatus().archiveRestorePending).toBeUndefined();
    expect(loadPendingQueue().map((c) => c.subjectKey).sort()).toEqual(["10", "11", "7"]);

    // Simulated reload: pullAndMerge pushes ALL THREE grades [7, 10, 11] to cloud.
    mockPushedCards.current = [];
    mockPushResult.current = "ok";
    mockPushImpl.current = null;
    expect(await pullAndMerge({} as DataClient, USER_A)).toBe("ok");
    expect((mockPushedCards.current as NameReviewCard[]).map((c) => c.subjectKey).sort()).toEqual([
      "10",
      "11",
      "7",
    ]);
    expect(loadPendingQueue()).toEqual([]);
  });

  it("restoreUserData reconciles LS-only archived row 12 into IndexedDB (and keeps archive if IDB write fails) (#2479)", async () => {
    const ls = getLs();
    const card12 = makeCard(12, 4, "2026-05-11", { scheduledDays: 9 });
    const lsOnlyArchive: ArchiveBlob = {
      v: 1,
      ls: {
        [KEY_SYNC_STATUS]: JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_A }),
        [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([card12]),
      },
      idb: {
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [card12], limits: DEFAULT_LIMITS }),
      },
    };

    // Case 1: IDB writable -> row 12 must land in BOTH localStorage AND IndexedDB before archive drop.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B });
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(lsOnlyArchive));

    expect(await guardAccountSwitch(USER_A)).toBe(true);
    expect(loadPendingQueue().map((c) => c.subjectKey)).toEqual(["12"]);
    const idbRaw = await idbGet(KEY_PENDING_GRADE_QUEUE);
    expect(idbRaw, "IDB must not be left empty when localStorage restored row 12").not.toBeNull();
    expect((JSON.parse(idbRaw!) as Array<{ subject_key: string; user_id?: string }>)).toMatchObject([
      { subject_key: "12", user_id: USER_A },
    ]);
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();

    // Case 2: IDB rejects KEY_PENDING_GRADE_QUEUE write -> restoreUserData returns false and archive stays.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B });
    ls.removeItem(KEY_PENDING_GRADE_QUEUE);
    ls.removeItem(userArchiveKey(USER_A));
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(lsOnlyArchive));

    const origPut = IDBObjectStore.prototype.put;
    const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (key === KEY_PENDING_GRADE_QUEUE) {
        throw new DOMException("Simulated IDB failure", "UnknownError");
      }
      return origPut.call(this, value, key);
    });

    try {
      expect(await guardAccountSwitch(USER_A)).toBe(true);
    } finally {
      putSpy.mockRestore();
    }
    expect(await idbGet(userArchiveKey(USER_A))).not.toBeNull();
    expect(loadSyncStatus().archiveRestorePending).toBe(true);

    // Next retry succeeds and reconciles row 12 into IDB before dropping archive.
    expect(await guardAccountSwitch(USER_A)).toBe(true);
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();
    const idbRawAfterRetry = await idbGet(KEY_PENDING_GRADE_QUEUE);
    expect((JSON.parse(idbRawAfterRetry!) as Array<{ subject_key: string }>).map((r) => r.subject_key)).toEqual(["12"]);
  });

  it("treats unknown archive presence (failed archive lookup without restore hint) as merge-only so enqueuing 11 never overwrites live IDB grade 10 and retry recovers [7, 10, 11] (#2479)", async () => {
    const ls = getLs();
    const liveIdbCard10 = makeCard(10, 5, "2026-05-10", { scheduledDays: 15 });
    const archivedCard7 = makeCard(7, 6, "2026-05-11", { scheduledDays: 20 });
    const newCard11 = makeCard(11, 2, "2026-05-11", { scheduledDays: 3 });

    // Owner is USER_A with NO archiveRestorePending hint in localStorage.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A });
    expect(loadSyncStatus().archiveRestorePending).toBeUndefined();
    await saveSession({ cards: [makeCard(7, 2, "2026-05-08")], limits: DEFAULT_LIMITS });

    // Live device holds grade 10 ONLY in IndexedDB; archive holds grade 7 ONLY in IndexedDB.
    ls.removeItem(KEY_PENDING_GRADE_QUEUE);
    ls.removeItem(userArchiveKey(USER_A));
    await idbTryPut(
      KEY_PENDING_GRADE_QUEUE,
      JSON.stringify([{ ...toCloudRows([liveIdbCard10])[0], user_id: USER_A }]),
    );
    const archive: ArchiveBlob = {
      v: 1,
      ls: {},
      idb: {
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [archivedCard7], limits: DEFAULT_LIMITS }),
      },
    };
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archive));

    // Archive lookup fails during guardAccountSwitch(USER_A) -> archive presence is UNKNOWN.
    const origGet = IDBObjectStore.prototype.get;
    const getSpy = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      if (key === userArchiveKey(USER_A)) {
        throw new DOMException("Simulated archive lookup failure", "UnknownError");
      }
      return origGet.call(this, key);
    });

    try {
      expect(await guardAccountSwitch(USER_A)).toBe(true);
    } finally {
      getSpy.mockRestore();
    }

    // Because archive presence was unknown, savePendingQueue([11]) MUST NOT blindly replace live IDB 10.
    savePendingQueue([newCard11]);
    await new Promise((r) => setTimeout(r, 20));
    const idbAfterEnqueue = JSON.parse((await idbGet(KEY_PENDING_GRADE_QUEUE))!) as Array<{
      subject_key: string;
    }>;
    expect(idbAfterEnqueue.map((r) => r.subject_key).sort()).toEqual(["10", "11"]);

    // Subsequent retry succeeds cleanly and recovers ALL THREE grades [7, 10, 11] into both stores.
    expect(await guardAccountSwitch(USER_A)).toBe(true);
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();
    expect(loadSyncStatus().archiveRestorePending).toBeUndefined();
    expect(loadPendingQueue().map((c) => c.subjectKey).sort()).toEqual(["10", "11", "7"]);
    const idbAfterRetry = JSON.parse((await idbGet(KEY_PENDING_GRADE_QUEUE))!) as Array<{
      subject_key: string;
    }>;
    expect(idbAfterRetry.map((r) => r.subject_key).sort()).toEqual(["10", "11", "7"]);

    // Simulated reload pushes ALL THREE grades [7, 10, 11].
    mockPushedCards.current = [];
    mockPushResult.current = "ok";
    mockPushImpl.current = null;
    expect(await pullAndMerge({} as DataClient, USER_A)).toBe("ok");
    expect((mockPushedCards.current as NameReviewCard[]).map((c) => c.subjectKey).sort()).toEqual([
      "10",
      "11",
      "7",
    ]);
    expect(loadPendingQueue()).toEqual([]);
  });

  it("prunes ONLY exact acknowledged revisions 7 and 11 from IndexedDB while preserving unread 10 so retry + empty incremental pull replays ONLY 10 (#2479)", async () => {
    const ls = getLs();
    const liveIdbCard10 = makeCard(10, 5, "2026-05-10", { scheduledDays: 15 });
    const archivedCard7 = makeCard(7, 6, "2026-05-11", { scheduledDays: 20 });
    const newCard11 = makeCard(11, 2, "2026-05-11", { scheduledDays: 3 });

    saveSyncStatus({
      ...loadSyncStatus(),
      ownerUserId: USER_A,
      lastPullAt: "2026-05-10T12:00:00.000Z",
      archiveRestorePending: true,
    });
    await saveSession({ cards: [makeCard(7, 2, "2026-05-08")], limits: DEFAULT_LIMITS });
    ls.removeItem(KEY_PENDING_GRADE_QUEUE);
    await idbTryPut(
      KEY_PENDING_GRADE_QUEUE,
      JSON.stringify([{ ...toCloudRows([liveIdbCard10])[0], user_id: USER_A }]),
    );
    const archive: ArchiveBlob = {
      v: 1,
      ls: {},
      idb: {
        [KEY_REVIEW_SESSION]: JSON.stringify({ cards: [archivedCard7], limits: DEFAULT_LIMITS }),
      },
    };
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify(archive));

    // Fail both IDB queue READS during initial restore so archive restore remains pending.
    const origGet = IDBObjectStore.prototype.get;
    const getSpy = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      if (key === KEY_PENDING_GRADE_QUEUE) {
        throw new DOMException("Simulated queue read failure", "UnknownError");
      }
      return origGet.call(this, key);
    });
    try {
      expect(await guardAccountSwitch(USER_A)).toBe(true);
    } finally {
      getSpy.mockRestore();
    }

    // Enqueue 11 -> LS has [7, 11], IDB merges to [7, 10, 11].
    savePendingQueue([...loadPendingQueue(), newCard11]);
    await new Promise((r) => setTimeout(r, 20));
    const idbBeforeAck = JSON.parse((await idbGet(KEY_PENDING_GRADE_QUEUE))!) as Array<{
      subject_key: string;
    }>;
    expect(idbBeforeAck.map((r) => r.subject_key).sort()).toEqual(["10", "11", "7"]);

    // First pullAndMerge pushes and acknowledges 7 and 11 while archiveRestorePending is still true.
    mockCloudRows.current = [];
    mockPushedCards.current = [];
    mockPushResult.current = "ok";
    mockPushImpl.current = null;
    expect(await pullAndMerge({} as DataClient, USER_A)).toBe("ok");
    expect((mockPushedCards.current as NameReviewCard[]).map((c) => c.subjectKey).sort()).toEqual([
      "11",
      "7",
    ]);
    expect(loadPendingQueue()).toEqual([]);

    // IndexedDB MUST have pruned exact acknowledged revisions 7 and 11 while keeping unread 10 intact!
    const idbAfterAck = JSON.parse((await idbGet(KEY_PENDING_GRADE_QUEUE))!) as Array<{
      subject_key: string;
    }>;
    expect(idbAfterAck.map((r) => r.subject_key)).toEqual(["10"]);

    // Archive restore retry completes, reconciles ONLY 10 into LS + IDB, and drops archive.
    expect(await guardAccountSwitch(USER_A)).toBe(true);
    expect(ls.getItem(userArchiveKey(USER_A))).toBeNull();
    expect(await idbGet(userArchiveKey(USER_A))).toBeNull();
    expect(loadSyncStatus().archiveRestorePending).toBeUndefined();
    expect(loadPendingQueue().map((c) => c.subjectKey)).toEqual(["10"]);

    // Replay pullAndMerge after an empty incremental pull MUST push ONLY 10!
    mockCloudRows.current = [];
    mockPushedCards.current = [];
    expect(await pullAndMerge({} as DataClient, USER_A)).toBe("ok");
    expect((mockPushedCards.current as NameReviewCard[]).map((c) => c.subjectKey)).toEqual(["10"]);
    expect(loadPendingQueue()).toEqual([]);
    expect(await idbGet(KEY_PENDING_GRADE_QUEUE)).toBeNull();
  });

  it("partial acknowledgement prunes ONLY exact owner revisions from IDB and pending archives while preserving unread, re-graded, failed, and same-subject foreign rows until each is individually acknowledged (#2479)", async () => {
    const ls = getLs();
    const card7Ack = makeCard(7, 6, "2026-05-11", { scheduledDays: 20 });
    const card7Newer = makeCard(7, 7, "2026-05-11", { scheduledDays: 24 });
    const card10Unread = makeCard(10, 5, "2026-05-10", { scheduledDays: 15 });
    const card11Ack = makeCard(11, 2, "2026-05-11", { scheduledDays: 3 });
    const card12Failed = makeCard(12, 3, "2026-05-11", { scheduledDays: 5 });
    const foreignCard10 = makeCard(10, 9, "2026-05-11", { scheduledDays: 25 });
    const foreignCard11 = makeCard(11, 2, "2026-05-11", { scheduledDays: 3 });

    // Pure edge cases: null, malformed JSON, empty ack, non-archive blob.
    expect(pruneAcknowledgedCloudRowsRaw(null, [card11Ack], USER_A)).toBeNull();
    expect(pruneAcknowledgedCloudRowsRaw("{bad", [card11Ack], USER_A)).toBeNull();
    expect(pruneAcknowledgedCloudRowsRaw("[]", [], USER_A)).toBeNull();
    expect(pruneAcknowledgedArchiveBlobRaw(null, [card11Ack], USER_A)).toBeNull();
    expect(pruneAcknowledgedArchiveBlobRaw("{bad", [card11Ack], USER_A)).toBeNull();
    expect(pruneAcknowledgedArchiveBlobRaw("{}", [card11Ack], USER_A)).toBeNull();

    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    await idbTryPut(
      KEY_PENDING_GRADE_QUEUE,
      JSON.stringify([
        { ...toCloudRows([card7Newer])[0], user_id: USER_A },
        { ...toCloudRows([card10Unread])[0], user_id: USER_A },
        { ...toCloudRows([card11Ack])[0], user_id: USER_A },
        { ...toCloudRows([foreignCard10])[0], user_id: USER_B },
        { ...toCloudRows([foreignCard11])[0], user_id: USER_B },
      ]),
    );
    ls.setItem(
      userArchiveKey(USER_A),
      JSON.stringify({
        v: 1,
        ls: { [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([card11Ack, card10Unread]) },
        idb: {
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([
            { ...toCloudRows([card11Ack])[0], user_id: USER_A },
          ]),
        },
      } satisfies ArchiveBlob),
    );

    // Partial ack: 7 (reps 6) and 11 (reps 2) acknowledged while 12 stays queued.
    await savePendingQueue([card12Failed], { acknowledged: [card7Ack, card11Ack] });

    const readIdbKeys = async () => {
      const rows = JSON.parse((await idbGet(KEY_PENDING_GRADE_QUEUE))!) as Array<{
        subject_key: string;
        reps: number;
        user_id?: string;
      }>;
      return rows.map((r) => `${r.user_id}:${r.subject_key}:${r.reps}`).sort();
    };

    // Exact USER_A card 11 pruned; BOTH USER_A:10:5 and USER_B:10:9 survive alongside 7:7, 12:3, and USER_B:11:2!
    expect(await readIdbKeys()).toEqual([
      `${USER_A}:10:5`,
      `${USER_A}:12:3`,
      `${USER_A}:7:7`,
      `${USER_B}:10:9`,
      `${USER_B}:11:2`,
    ]);

    // LS archive also pruned exact acknowledged card 11 while keeping card 10 and the archive key intact.
    const lsArchive = JSON.parse(ls.getItem(userArchiveKey(USER_A))!) as ArchiveBlob;
    expect((JSON.parse(lsArchive.ls[KEY_PENDING_GRADE_QUEUE]) as NameReviewCard[]).map((c) => c.subjectKey)).toEqual([
      "10",
    ]);
    expect(JSON.parse(lsArchive.idb[KEY_PENDING_GRADE_QUEUE])).toEqual([]);

    // Individually acknowledging USER_A:10:5 removes ONLY USER_A:10:5 and leaves USER_B:10:9 intact.
    await clearPendingQueue({ acknowledged: [card10Unread] });
    expect(await readIdbKeys()).toEqual([
      `${USER_A}:12:3`,
      `${USER_A}:7:7`,
      `${USER_B}:10:9`,
      `${USER_B}:11:2`,
    ]);

    // Individually acknowledging USER_B:10:9 under USER_B removes ONLY USER_B:10:9 and leaves USER_A rows intact.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B, archiveRestorePending: true });
    await clearPendingQueue({ acknowledged: [foreignCard10] });
    expect(await readIdbKeys()).toEqual([
      `${USER_A}:12:3`,
      `${USER_A}:7:7`,
      `${USER_B}:11:2`,
    ]);
  });

  it("scopes IDB clears and replacement saves to the active owner after archiveRestorePending clears so foreign owner B retains grades 10 and 11 until B syncs (#2479)", async () => {
    const ls = getLs();
    const card7Ack = makeCard(7, 6, "2026-05-11", { scheduledDays: 20 });
    const card7Newer = makeCard(7, 7, "2026-05-11", { scheduledDays: 24 });
    const card10Unread = makeCard(10, 5, "2026-05-10", { scheduledDays: 15 });
    const card11Ack = makeCard(11, 2, "2026-05-11", { scheduledDays: 3 });
    const card12Failed = makeCard(12, 3, "2026-05-11", { scheduledDays: 5 });
    const card13New = makeCard(13, 1, "2026-05-11", { scheduledDays: 2 });
    const foreignCard10 = makeCard(10, 9, "2026-05-11", { scheduledDays: 25 });
    const foreignCard11 = makeCard(11, 2, "2026-05-11", { scheduledDays: 3 });

    const readIdbKeys = async () => {
      const raw = await idbGet(KEY_PENDING_GRADE_QUEUE);
      if (raw === null) return null;
      const rows = JSON.parse(raw) as Array<{
        subject_key: string;
        reps: number;
        user_id?: string;
      }>;
      return rows.map((r) => `${r.user_id}:${r.subject_key}:${r.reps}`).sort();
    };

    // Reproduce exact post-partial-ack state from line 1966.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    await idbTryPut(
      KEY_PENDING_GRADE_QUEUE,
      JSON.stringify([
        { ...toCloudRows([card7Newer])[0], user_id: USER_A },
        { ...toCloudRows([card10Unread])[0], user_id: USER_A },
        { ...toCloudRows([card11Ack])[0], user_id: USER_A },
        { ...toCloudRows([foreignCard10])[0], user_id: USER_B },
        { ...toCloudRows([foreignCard11])[0], user_id: USER_B },
      ]),
    );
    ls.setItem(
      userArchiveKey(USER_A),
      JSON.stringify({
        v: 1,
        ls: { [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([card11Ack, card10Unread]) },
        idb: {
          [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([
            { ...toCloudRows([card11Ack])[0], user_id: USER_A },
          ]),
        },
      } satisfies ArchiveBlob),
    );
    await savePendingQueue([card12Failed], { acknowledged: [card7Ack, card11Ack] });

    // Reset IDB connection (simulating reload), reconcile A via guardAccountSwitch(A),
    // then run pullAndMerge(A) with an empty incremental pull.
    await __resetForTests();
    expect(await guardAccountSwitch(USER_A)).toBe(true);
    expect(loadSyncStatus().archiveRestorePending).toBeUndefined();

    mockCloudRows.current = [];
    mockPushedCards.current = [];
    mockPushResult.current = "ok";
    mockPushImpl.current = null;
    expect(await pullAndMerge({} as DataClient, USER_A)).toBe("ok");

    // Only A's grades 12, 10, and 7 were pushed; clearPendingQueue MUST preserve B's 10 and 11!
    expect((mockPushedCards.current as NameReviewCard[]).map((c) => c.subjectKey).sort()).toEqual([
      "10",
      "12",
      "7",
    ]);
    expect(loadPendingQueue()).toEqual([]);
    expect(await readIdbKeys()).toEqual([
      `${USER_B}:10:9`,
      `${USER_B}:11:2`,
    ]);

    // Replacement savePendingQueue under A (with archiveRestorePending cleared) MUST ALSO preserve B's rows!
    await savePendingQueue([card13New]);
    expect(await readIdbKeys()).toEqual([
      `${USER_A}:13:1`,
      `${USER_B}:10:9`,
      `${USER_B}:11:2`,
    ]);

    // clearPendingQueueIdbMirror under A MUST ALSO drop only A's row and preserve B's rows!
    clearPendingQueueIdbMirror();
    await new Promise((r) => setTimeout(r, 20));
    expect(await readIdbKeys()).toEqual([
      `${USER_B}:10:9`,
      `${USER_B}:11:2`,
    ]);

    // Finally, perform a REAL guardAccountSwitch(USER_B) following the AuthContext.tsx:86,128-139
    // lifecycle: tab starts built for USER_A (`setPageOwner(USER_A)`), switches to USER_B while
    // `pageOwner` is still USER_A, then reloads (`__resetForTests` + `setPageOwner(storedOwner())`
    // + `guardAccountSwitch(USER_B)`). A's archive must never absorb B's rows, and B-only
    // background SW replay MUST push [10, 11] BEFORE foreground sync runs!
    setPageOwner(USER_A);
    expect(await idbGet(KEY_ACTIVE_OWNER)).toBe(USER_A);
    expect(await guardAccountSwitch(USER_B)).toBe(true);
    const archivedA = ls.getItem(userArchiveKey(USER_A)) ?? (await idbGet(userArchiveKey(USER_A)));
    expect(archivedA).not.toBeNull();
    expect(archivedA).not.toContain(USER_B);
    expect(loadPendingQueue().map((c) => c.subjectKey).sort()).toEqual(["10", "11"]);

    // Simulate reload for B (AuthContext.tsx:86,128,136).
    await __resetForTests();
    setPageOwner(storedOwner());
    expect(await guardAccountSwitch(USER_B)).toBe(true);

    const runSwReplay = async (
      fetchImpl: (input: string, init?: RequestInit) => Promise<Response>,
    ) => {
      const rawDb = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        await replayPendingQueueFromSw({
          openIdb: async () => rawDb,
          storeName: STORE_KV,
          queueKey: KEY_PENDING_GRADE_QUEUE,
          activeOwnerKey: KEY_ACTIVE_OWNER,
          fetchImpl,
        });
      } finally {
        rawDb.close();
      }
    };

    // Run SW background replay BEFORE foreground pullAndMerge(USER_B): active owner in IDB
    // MUST be USER_B so SW pushes ONLY B's [10, 11] (not 0 requests due to stale USER_A mirror!).
    const swPosted: Array<{ user_id?: string; subject_key: string }> = [];
    const swFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        cards: Array<{ user_id?: string; subject_key: string }>;
      };
      swPosted.push(...body.cards);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    await runSwReplay(swFetch);
    expect(swFetch).toHaveBeenCalledOnce();
    expect(swPosted.map((c) => `${c.user_id}:${c.subject_key}`).sort()).toEqual([
      `${USER_B}:10`,
      `${USER_B}:11`,
    ]);
    expect(await readIdbKeys()).toBeNull();

    // Also verify same-owner reload repairs a stale KEY_ACTIVE_OWNER mirror before SW replay!
    await idbTryPut(KEY_ACTIVE_OWNER, USER_A);
    await idbTryPut(
      KEY_PENDING_GRADE_QUEUE,
      JSON.stringify([{ ...toCloudRows([foreignCard10])[0], user_id: USER_B }]),
    );
    expect(await guardAccountSwitch(USER_B)).toBe(true);
    expect(await idbGet(KEY_ACTIVE_OWNER)).toBe(USER_B);

    const repairPosted: Array<{ user_id?: string; subject_key: string }> = [];
    await runSwReplay(
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as {
          cards: Array<{ user_id?: string; subject_key: string }>;
        };
        repairPosted.push(...body.cards);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );
    expect(repairPosted.map((c) => `${c.user_id}:${c.subject_key}`)).toEqual([`${USER_B}:10`]);
    expect(await readIdbKeys()).toBeNull();

    // Foreground pullAndMerge(USER_B) afterwards confirms [10, 11] from cloud with zero duplicate pushes.
    mockCloudRows.current = [
      makeCloudRow(10, 9, "2026-05-11", { scheduledDays: 25 }),
      makeCloudRow(11, 2, "2026-05-11", { scheduledDays: 3 }),
    ];
    mockPushedCards.current = [];
    expect(await pullAndMerge({} as DataClient, USER_B)).toBe("ok");
    expect(mockPushedCards.current).toEqual([]);
    expect(loadPendingQueue()).toEqual([]);
    expect(await readIdbKeys()).toBeNull();
  });

  it("rechecks ownership and switch state after mirrorActiveOwnerToIdb and retryPendingArchiveRestore so guardAccountSwitch(A) returns false when B takes over mid-await on both !pending and pending paths (#2479)", async () => {
    const ls = getLs();

    // Path 1 (!pending, guardAccountSwitch.ts:160-161): flip KEY_SYNC_STATUS A -> B at IDBObjectStore.get(KEY_ACTIVE_OWNER).
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A });
    await idbTryPut(KEY_ACTIVE_OWNER, USER_B);
    const origGet = IDBObjectStore.prototype.get;
    let flipped = false;
    const getSpy1 = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      if (key === KEY_ACTIVE_OWNER && !flipped) {
        flipped = true;
        ls.setItem(KEY_SYNC_STATUS, JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_B }));
      }
      return origGet.call(this, key);
    });
    try {
      expect(await guardAccountSwitch(USER_A)).toBe(false);
    } finally {
      getSpy1.mockRestore();
    }
    expect(flipped).toBe(true);
    expect(await idbGet(KEY_ACTIVE_OWNER)).toBe(USER_B);

    // Path 2a (pending, guardAccountSwitch.ts:167-171): flip A -> B at IDBObjectStore.get(KEY_ACTIVE_OWNER) after retryPendingArchiveRestore.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    ls.setItem(userArchiveKey(USER_A), JSON.stringify({ v: 1, ls: {}, idb: {} } satisfies ArchiveBlob));
    await idbTryPut(KEY_ACTIVE_OWNER, USER_B);
    flipped = false;
    const getSpy2 = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      if (key === KEY_ACTIVE_OWNER && !flipped) {
        flipped = true;
        ls.setItem(KEY_SYNC_STATUS, JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_B }));
      }
      return origGet.call(this, key);
    });
    try {
      expect(await guardAccountSwitch(USER_A)).toBe(false);
    } finally {
      getSpy2.mockRestore();
    }
    expect(flipped).toBe(true);
    expect(await idbGet(KEY_ACTIVE_OWNER)).toBe(USER_B);

    // Path 2b (pending, guardAccountSwitch.ts:167-171): flip A -> B during retryPendingArchiveRestore itself before mirrorActiveOwnerToIdb.
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A, archiveRestorePending: true });
    await idbTryPut(userArchiveKey(USER_A), JSON.stringify({ v: 1, ls: {}, idb: {} } satisfies ArchiveBlob));
    await idbTryPut(KEY_ACTIVE_OWNER, USER_B);
    flipped = false;
    const getSpy3 = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      if (key === userArchiveKey(USER_A) && !flipped) {
        flipped = true;
        ls.setItem(KEY_SYNC_STATUS, JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_B }));
      }
      return origGet.call(this, key);
    });
    try {
      expect(await guardAccountSwitch(USER_A)).toBe(false);
    } finally {
      getSpy3.mockRestore();
    }
    expect(flipped).toBe(true);
    expect(await idbGet(KEY_ACTIVE_OWNER)).toBe(USER_B);
  });

  it("without Web Locks, rechecks readiness before dropArchive so a paused A->B tab never deletes a newer B archive created by another tab's B->A switch (#2479)", async () => {
    const ls = getLs();
    vi.stubGlobal("navigator", {}); // No Web Locks.

    const cardB10 = makeCard(10, 4, "2026-05-11", { scheduledDays: 12 });
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A });
    // Pre-existing older B archive so Tab 1's restoreUserData(USER_B) returns restored=true.
    ls.setItem(
      userArchiveKey(USER_B),
      JSON.stringify({ v: 1, ls: {}, idb: {} } satisfies ArchiveBlob),
    );

    // At guardAccountSwitch.ts:283 (inside mirrorActiveOwnerToIdb(USER_B), right after
    // mark(null) cleared KEY_ACCOUNT_SWITCH), simulate another tab without Web Locks
    // enqueuing B10 and completing B -> A (creating a newer B archive with B10 and
    // switching KEY_SYNC_STATUS back to USER_A).
    const origGet = IDBObjectStore.prototype.get;
    let tab2Switched = false;
    const getSpy = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      if (key === KEY_ACTIVE_OWNER && storedOwner() === USER_B && !tab2Switched) {
        tab2Switched = true;
        // Verify switch marker already cleared (mark(null) at line 282).
        expect(ls.getItem("poke-memory:account-switch:v1")).toBeNull();
        // Tab 2 enqueues B10 and finishes B -> A, writing the newer B archive containing B10.
        const newerBArchive: ArchiveBlob = {
          v: 1,
          ls: {
            [KEY_SYNC_STATUS]: JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_B }),
            [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([cardB10]),
          },
          idb: {
            [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([
              { ...toCloudRows([cardB10])[0], user_id: USER_B },
            ]),
          },
        };
        ls.setItem(userArchiveKey(USER_B), JSON.stringify(newerBArchive));
        ls.removeItem(KEY_PENDING_GRADE_QUEUE);
        ls.setItem(KEY_SYNC_STATUS, JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_A }));
      }
      return origGet.call(this, key);
    });

    try {
      expect(await guardAccountSwitch(USER_B)).toBe(false);
    } finally {
      getSpy.mockRestore();
    }
    expect(tab2Switched).toBe(true);

    // Newer B archive with B10 MUST NOT have been dropped by Tab 1; next B sign-in recovers ["10"]!
    const preservedBArchiveRaw = ls.getItem(userArchiveKey(USER_B)) ?? (await idbGet(userArchiveKey(USER_B)));
    expect(preservedBArchiveRaw).not.toBeNull();
    const preservedBArchive = JSON.parse(preservedBArchiveRaw!) as ArchiveBlob;
    expect((JSON.parse(preservedBArchive.ls[KEY_PENDING_GRADE_QUEUE]) as NameReviewCard[]).map((c) => c.subjectKey)).toEqual([
      "10",
    ]);

    expect(await guardAccountSwitch(USER_B)).toBe(true);
    expect(loadPendingQueue().map((c) => c.subjectKey)).toEqual(["10"]);
  });

  it("uses atomic CAS-delete in dropArchive on BOTH switch and retry paths so a newer IDB archive written by another tab before deletion tx creation survives (#2479)", async () => {
    const ls = getLs();
    vi.stubGlobal("navigator", {}); // No Web Locks.

    const cardB10 = makeCard(10, 4, "2026-05-11", { scheduledDays: 12 });
    const newerBArchiveJson = JSON.stringify({
      v: 1,
      ls: {
        [KEY_SYNC_STATUS]: JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_B }),
        [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([cardB10]),
      },
      idb: {
        [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([
          { ...toCloudRows([cardB10])[0], user_id: USER_B },
        ]),
      },
    } satisfies ArchiveBlob);

    const origTx = IDBDatabase.prototype.transaction;
    const origGet = IDBObjectStore.prototype.get;

    // -----------------------------------------------------------------------
    // Path 1: switch (guardAccountSwitch.ts:284-285 -> dropArchive)
    // -----------------------------------------------------------------------
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_A });
    const olderSwitchArchive: ArchiveBlob = {
      v: 1,
      ls: { [KEY_SETTINGS]: JSON.stringify({ maxNewPerDay: 12 }) },
      idb: {},
    };
    await idbTryPut(userArchiveKey(USER_B), JSON.stringify(olderSwitchArchive));
    ls.quotaFailKeys.add(userArchiveKey(USER_B)); // Simulate LS quota exhausted on Tab 2.

    let mirrorReadSeen = false;
    let tab2InjectedOnSwitch = false;
    const getSpy1 = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange,
    ) {
      if (key === KEY_ACTIVE_OWNER && storedOwner() === USER_B) {
        mirrorReadSeen = true;
      }
      return origGet.call(this, key);
    });
    const txSpy1 = vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (
      this: IDBDatabase,
      storeNames: string | Iterable<string>,
      mode?: IDBTransactionMode,
    ) {
      if (mirrorReadSeen && !tab2InjectedOnSwitch && mode === "readwrite") {
        tab2InjectedOnSwitch = true;
        // Tab 2 enqueues B10 and switches B -> A (writing newer B archive to IDB because LS is full).
        const tab2Tx = origTx.call(this, storeNames, "readwrite");
        tab2Tx.objectStore(STORE_KV).put(newerBArchiveJson, userArchiveKey(USER_B));
        ls.removeItem(KEY_PENDING_GRADE_QUEUE);
        ls.setItem(KEY_SYNC_STATUS, JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_A }));
      }
      return origTx.call(this, storeNames, mode);
    });

    try {
      expect(await guardAccountSwitch(USER_B)).toBe(false);
    } finally {
      txSpy1.mockRestore();
      getSpy1.mockRestore();
      ls.quotaFailKeys.clear();
    }
    expect(tab2InjectedOnSwitch).toBe(true);
    // Newer IDB archive with B10 MUST survive Tab 1's dropArchive; next B sign-in recovers ["10"]!
    expect(await idbGet(userArchiveKey(USER_B))).toBe(newerBArchiveJson);
    expect(await guardAccountSwitch(USER_B)).toBe(true);
    expect(loadPendingQueue().map((c) => c.subjectKey)).toEqual(["10"]);

    // -----------------------------------------------------------------------
    // Path 2: retry (userArchive.ts:682-684 -> dropArchive)
    // -----------------------------------------------------------------------
    await resetIdb();
    ls.clear();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B, archiveRestorePending: true });
    const olderRetryArchive: ArchiveBlob = {
      v: 1,
      ls: { [KEY_SETTINGS]: JSON.stringify({ maxNewPerDay: 15 }) },
      idb: {},
    };
    await idbTryPut(userArchiveKey(USER_B), JSON.stringify(olderRetryArchive));
    ls.quotaFailKeys.add(userArchiveKey(USER_B));

    let tab2InjectedOnRetry = false;
    const txSpy2 = vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (
      this: IDBDatabase,
      storeNames: string | Iterable<string>,
      mode?: IDBTransactionMode,
    ) {
      // First readwrite tx inside retryPendingArchiveRestore for an LS-only archive is dropArchive!
      if (!tab2InjectedOnRetry && mode === "readwrite") {
        tab2InjectedOnRetry = true;
        const tab2Tx = origTx.call(this, storeNames, "readwrite");
        tab2Tx.objectStore(STORE_KV).put(newerBArchiveJson, userArchiveKey(USER_B));
        ls.removeItem(KEY_PENDING_GRADE_QUEUE);
        ls.setItem(KEY_SYNC_STATUS, JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_A }));
      }
      return origTx.call(this, storeNames, mode);
    });

    try {
      expect(await retryPendingArchiveRestore(USER_B)).toBe(true);
    } finally {
      txSpy2.mockRestore();
      ls.quotaFailKeys.clear();
    }
    expect(tab2InjectedOnRetry).toBe(true);
    // Newer IDB archive with B10 MUST survive retry's dropArchive; next B sign-in recovers ["10"]!
    expect(await idbGet(userArchiveKey(USER_B))).toBe(newerBArchiveJson);
    expect(await guardAccountSwitch(USER_B)).toBe(true);
    expect(loadPendingQueue().map((c) => c.subjectKey)).toEqual(["10"]);

    // Content-mismatch CAS safety even when ownership still matches USER_B (both IDB and LS),
    // plus fallback standalone dropArchive(userId) without a consumed snapshot.
    await idbTryPut(userArchiveKey(USER_B), newerBArchiveJson);
    ls.setItem(userArchiveKey(USER_B), newerBArchiveJson);
    await dropArchive(USER_B, JSON.stringify(olderRetryArchive));
    expect(await idbGet(userArchiveKey(USER_B))).toBe(newerBArchiveJson);
    expect(ls.getItem(userArchiveKey(USER_B))).toBe(newerBArchiveJson);

    // Ownership-mismatch early exit before touching LS/IDB.
    await dropArchive(USER_A, JSON.stringify(olderRetryArchive));
    expect(await idbGet(userArchiveKey(USER_B))).toBe(newerBArchiveJson);

    // Standalone dropArchive without consumed snapshot removes both stores.
    await dropArchive(USER_B);
    expect(await idbGet(userArchiveKey(USER_B))).toBeNull();
    expect(ls.getItem(userArchiveKey(USER_B))).toBeNull();
  });

  it("rechecks ownership and consumed snapshot across awaits during partial retry replacement and cleanup so a newer localStorage archive with B10 is never wiped (#2479)", async () => {
    const ls = getLs();
    vi.stubGlobal("navigator", {}); // No Web Locks.

    const cardB10 = makeCard(10, 4, "2026-05-11", { scheduledDays: 12 });
    const newerBArchiveJson = JSON.stringify({
      v: 1,
      ls: {
        [KEY_SYNC_STATUS]: JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_B }),
        [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([cardB10]),
      },
      idb: {
        [KEY_PENDING_GRADE_QUEUE]: JSON.stringify([
          { ...toCloudRows([cardB10])[0], user_id: USER_B },
        ]),
      },
    } satisfies ArchiveBlob);

    const origPut = IDBObjectStore.prototype.put;
    const origTx = IDBDatabase.prototype.transaction;

    // -----------------------------------------------------------------------
    // Case 1 (Karasu exact scenario): partial retry hits KEY_SETTINGS + archive
    // quota failures, falls back to IDB, pauses right after the IDB write
    // commits while Tab 2 frees quota and switches B -> A (writing B10 into the
    // new localStorage archive), then resumes cleanup.
    // -----------------------------------------------------------------------
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B, archiveRestorePending: true });
    const initialArchiveJson = JSON.stringify({
      v: 1,
      ls: {
        [KEY_STREAK]: JSON.stringify(["2026-05-10"]),
        [KEY_SETTINGS]: JSON.stringify({ maxNewPerDay: 14 }),
      },
      idb: {},
    } satisfies ArchiveBlob);
    ls.setItem(userArchiveKey(USER_B), initialArchiveJson);
    ls.quotaFailKeys.add(KEY_SETTINGS);
    ls.quotaFailKeys.add(userArchiveKey(USER_B));

    let tab2SwitchedAfterIdbCommit = false;
    const putSpy1 = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      const req = origPut.call(this, value, key);
      if (key === userArchiveKey(USER_B) && !tab2SwitchedAfterIdbCommit) {
        this.transaction.addEventListener("complete", () => {
          tab2SwitchedAfterIdbCommit = true;
          // Free quota and simulate Tab 2 enqueuing B10 and switching B -> A.
          ls.quotaFailKeys.clear();
          ls.setItem(userArchiveKey(USER_B), newerBArchiveJson);
          ls.removeItem(KEY_PENDING_GRADE_QUEUE);
          ls.setItem(KEY_SYNC_STATUS, JSON.stringify({ ...loadSyncStatus(), ownerUserId: USER_A }));
          // Verify B10 is present in the new localStorage archive before Tab 1 resumes.
          expect(ls.getItem(userArchiveKey(USER_B))).toBe(newerBArchiveJson);
          expect(
            (JSON.parse(
              (JSON.parse(ls.getItem(userArchiveKey(USER_B))!) as ArchiveBlob).ls[
                KEY_PENDING_GRADE_QUEUE
              ],
            ) as NameReviewCard[]).map((c) => c.subjectKey),
          ).toEqual(["10"]);
        });
      }
      return req;
    });

    try {
      expect(await retryPendingArchiveRestore(USER_B)).toBe(false);
    } finally {
      putSpy1.mockRestore();
      ls.quotaFailKeys.clear();
    }
    expect(tab2SwitchedAfterIdbCommit).toBe(true);
    // Cleanup MUST NOT wipe Tab 2's newer localStorage archive, and must roll back
    // the stale fallback IDB copy so next B sign-in recovers ["10"] cleanly.
    expect(ls.getItem(userArchiveKey(USER_B))).toBe(newerBArchiveJson);
    expect(await idbGet(userArchiveKey(USER_B))).toBeNull();
    expect(await guardAccountSwitch(USER_B)).toBe(true);
    expect(loadPendingQueue().map((c) => c.subjectKey)).toEqual(["10"]);

    // -----------------------------------------------------------------------
    // Case 2: same-owner snapshot change right after fallback IDB write commits
    // (ownership still USER_B, but localStorage archive was concurrently updated).
    // -----------------------------------------------------------------------
    await resetIdb();
    ls.clear();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B, archiveRestorePending: true });
    ls.setItem(userArchiveKey(USER_B), initialArchiveJson);
    ls.quotaFailKeys.add(KEY_SETTINGS);
    ls.quotaFailKeys.add(userArchiveKey(USER_B));

    let sameOwnerReplacedAfterIdbCommit = false;
    const putSpy2 = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      const req = origPut.call(this, value, key);
      if (key === userArchiveKey(USER_B) && !sameOwnerReplacedAfterIdbCommit) {
        this.transaction.addEventListener("complete", () => {
          sameOwnerReplacedAfterIdbCommit = true;
          ls.quotaFailKeys.clear();
          ls.setItem(userArchiveKey(USER_B), newerBArchiveJson);
        });
      }
      return req;
    });

    try {
      expect(await retryPendingArchiveRestore(USER_B)).toBe(false);
    } finally {
      putSpy2.mockRestore();
      ls.quotaFailKeys.clear();
    }
    expect(sameOwnerReplacedAfterIdbCommit).toBe(true);
    expect(ls.getItem(userArchiveKey(USER_B))).toBe(newerBArchiveJson);
    expect(await idbGet(userArchiveKey(USER_B))).toBeNull();

    // -----------------------------------------------------------------------
    // Case 3: pre-transaction race on fallback IDB partial replacement - Tab 2
    // writes a newer IDB archive with B10 before Tab 1 opens its readwrite tx.
    // -----------------------------------------------------------------------
    await resetIdb();
    ls.clear();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B, archiveRestorePending: true });
    ls.setItem(userArchiveKey(USER_B), initialArchiveJson);
    ls.quotaFailKeys.add(KEY_SETTINGS);
    ls.quotaFailKeys.add(userArchiveKey(USER_B));

    let tab2WroteIdbBeforeFallbackTx = false;
    const txSpy3 = vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (
      this: IDBDatabase,
      storeNames: string | Iterable<string>,
      mode?: IDBTransactionMode,
    ) {
      if (!tab2WroteIdbBeforeFallbackTx && mode === "readwrite") {
        tab2WroteIdbBeforeFallbackTx = true;
        const tab2Tx = origTx.call(this, storeNames, "readwrite");
        tab2Tx.objectStore(STORE_KV).put(newerBArchiveJson, userArchiveKey(USER_B));
      }
      return origTx.call(this, storeNames, mode);
    });

    try {
      expect(await retryPendingArchiveRestore(USER_B)).toBe(false);
    } finally {
      txSpy3.mockRestore();
      ls.quotaFailKeys.clear();
    }
    expect(tab2WroteIdbBeforeFallbackTx).toBe(true);
    expect(await idbGet(userArchiveKey(USER_B))).toBe(newerBArchiveJson);

    // -----------------------------------------------------------------------
    // Case 4: normal partial retry LS->IDB fallback (no concurrent tab) moves
    // the reduced archive to IDB and cleans up the consumed localStorage copy.
    // -----------------------------------------------------------------------
    await resetIdb();
    ls.clear();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B, archiveRestorePending: true });
    ls.setItem(userArchiveKey(USER_B), initialArchiveJson);
    ls.quotaFailKeys.add(KEY_SETTINGS);
    ls.quotaFailKeys.add(userArchiveKey(USER_B));

    try {
      expect(await retryPendingArchiveRestore(USER_B)).toBe(false);
    } finally {
      ls.quotaFailKeys.clear();
    }
    expect(ls.getItem(userArchiveKey(USER_B))).toBeNull();
    const fallbackIdbRaw = await idbGet(userArchiveKey(USER_B));
    expect(fallbackIdbRaw).not.toBeNull();
    const fallbackIdb = JSON.parse(fallbackIdbRaw!) as ArchiveBlob;
    expect(fallbackIdb.ls[KEY_SETTINGS]).toBe(JSON.stringify({ maxNewPerDay: 14 }));
    expect(fallbackIdb.ls[KEY_STREAK]).toBeUndefined();

    // -----------------------------------------------------------------------
    // Case 5: partial retry when consumed archive already lives in IDB
    // (fromIdb=true): normal shrink updates IDB in place, and a concurrent newer
    // IDB archive written before the readwrite tx is never overwritten.
    // -----------------------------------------------------------------------
    await resetIdb();
    ls.clear();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B, archiveRestorePending: true });
    await idbTryPut(userArchiveKey(USER_B), initialArchiveJson);
    ls.quotaFailKeys.add(KEY_SETTINGS);
    try {
      expect(await retryPendingArchiveRestore(USER_B)).toBe(false);
    } finally {
      ls.quotaFailKeys.clear();
    }
    const shrunkFromIdb = JSON.parse((await idbGet(userArchiveKey(USER_B)))!) as ArchiveBlob;
    expect(shrunkFromIdb.ls[KEY_SETTINGS]).toBe(JSON.stringify({ maxNewPerDay: 14 }));
    expect(shrunkFromIdb.ls[KEY_STREAK]).toBeUndefined();
    expect(ls.getItem(userArchiveKey(USER_B))).toBeNull();

    // Now race a newer IDB archive right before the fromIdb=true shrink readwrite tx.
    await resetIdb();
    ls.clear();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B, archiveRestorePending: true });
    await idbTryPut(userArchiveKey(USER_B), initialArchiveJson);
    ls.quotaFailKeys.add(KEY_SETTINGS);
    let tab2WroteNewerBeforeFromIdbShrink = false;
    const txSpy5 = vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (
      this: IDBDatabase,
      storeNames: string | Iterable<string>,
      mode?: IDBTransactionMode,
    ) {
      if (!tab2WroteNewerBeforeFromIdbShrink && mode === "readwrite") {
        tab2WroteNewerBeforeFromIdbShrink = true;
        const tab2Tx = origTx.call(this, storeNames, "readwrite");
        tab2Tx.objectStore(STORE_KV).put(newerBArchiveJson, userArchiveKey(USER_B));
      }
      return origTx.call(this, storeNames, mode);
    });
    try {
      expect(await retryPendingArchiveRestore(USER_B)).toBe(false);
    } finally {
      txSpy5.mockRestore();
      ls.quotaFailKeys.clear();
    }
    expect(tab2WroteNewerBeforeFromIdbShrink).toBe(true);
    expect(await idbGet(userArchiveKey(USER_B))).toBe(newerBArchiveJson);

    // -----------------------------------------------------------------------
    // Case 6: consumed archive in localStorage is replaced by another tab before
    // replacePartialArchive tries ls.setItem -> does not overwrite newer LS archive.
    // -----------------------------------------------------------------------
    await resetIdb();
    ls.clear();
    saveSyncStatus({ ...loadSyncStatus(), ownerUserId: USER_B, archiveRestorePending: true });
    const mixedArchiveJson = JSON.stringify({
      v: 1,
      ls: { [KEY_SETTINGS]: JSON.stringify({ maxNewPerDay: 14 }) },
      idb: { [KEY_GRADE_LOG]: JSON.stringify([{ date: "2026-05-10", occurredAt: 1, cardType: "name", subjectKey: "1", grade: 4 }]) },
    } satisfies ArchiveBlob);
    ls.setItem(userArchiveKey(USER_B), mixedArchiveJson);
    ls.quotaFailKeys.add(KEY_SETTINGS);
    let swappedLsDuringIdbWrite = false;
    const putSpy6 = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      const req = origPut.call(this, value, key);
      if (key === KEY_GRADE_LOG && !swappedLsDuringIdbWrite) {
        swappedLsDuringIdbWrite = true;
        ls.setItem(userArchiveKey(USER_B), newerBArchiveJson);
      }
      return req;
    });
    try {
      expect(await retryPendingArchiveRestore(USER_B)).toBe(false);
    } finally {
      putSpy6.mockRestore();
      ls.quotaFailKeys.clear();
    }
    expect(swappedLsDuringIdbWrite).toBe(true);
    expect(ls.getItem(userArchiveKey(USER_B))).toBe(newerBArchiveJson);
  });
});
